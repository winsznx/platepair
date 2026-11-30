package app.platepair.android.sync

import android.util.Log
import app.platepair.android.data.WorkspaceEntity
import app.platepair.domain.sha256Hex
import com.google.firebase.Firebase
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Source
import com.google.firebase.firestore.firestore
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeout

class SyncError(val code: Code, message: String) : Exception(message) {
    enum class Code { DENIED, OFFLINE, INVALID, EXPIRED, NOT_REGISTERED, UNKNOWN }
}

/** Same user-facing classification as classify() in apps/web/src/sync/share.ts. */
internal fun classify(error: Throwable): SyncError = when {
    error is SyncError -> error
    error is FirebaseFirestoreException -> when (error.code) {
        FirebaseFirestoreException.Code.PERMISSION_DENIED ->
            SyncError(SyncError.Code.DENIED, "You do not have permission for this change, or it changed on another device.")
        FirebaseFirestoreException.Code.UNAVAILABLE, FirebaseFirestoreException.Code.DEADLINE_EXCEEDED ->
            SyncError(SyncError.Code.OFFLINE, "Sharing could not complete. The local copy is safe.")
        FirebaseFirestoreException.Code.NOT_FOUND -> SyncError(SyncError.Code.INVALID, "This item no longer exists.")
        else -> SyncError(SyncError.Code.UNKNOWN, "Sharing could not complete. The local copy is safe.")
    }
    error is kotlinx.coroutines.TimeoutCancellationException ->
        SyncError(SyncError.Code.OFFLINE, "Sharing could not complete. The local copy is safe.")
    else -> SyncError(SyncError.Code.UNKNOWN, "Sharing could not complete. The local copy is safe.")
}

data class SharedJobUpdate(val jobId: String, val review: SharedReview?)

/** Firestore side of workspace sharing. Only projections are written: never images, never restricted fields. */
class WorkspaceSync(private val firestore: FirebaseFirestore = Firebase.firestore) {

    /** token -> SHA-256 hex -> invites/{hash}; membership and invite consumption are written in one batch. */
    suspend fun acceptInvite(uid: String, token: String, now: Long): WorkspaceEntity {
        val id = sha256Hex(token.trim())
        val invite = try {
            withTimeout(NETWORK_TIMEOUT_MS) { firestore.collection("invites").document(id).get(Source.SERVER).await() }
        } catch (e: FirebaseFirestoreException) {
            throw classify(e)
        } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
            throw classify(e)
        }
        if (!invite.exists()) throw SyncError(SyncError.Code.INVALID, "This invitation is not valid.")
        val workspaceId = invite.getString("workspaceId") ?: throw SyncError(SyncError.Code.INVALID, "This invitation is not valid.")
        val role = invite.getString("role")?.takeIf { it == "technician" || it == "reviewer" }
            ?: throw SyncError(SyncError.Code.INVALID, "This invitation is not valid.")
        if (invite.getString("usedBy") != null) throw SyncError(SyncError.Code.EXPIRED, "This invitation has already been used.")
        val expiresAt = invite.getTimestamp("expiresAt") ?: throw SyncError(SyncError.Code.INVALID, "This invitation is not valid.")
        if (expiresAt.toDate().time < now) throw SyncError(SyncError.Code.EXPIRED, "This invitation has expired. Ask the owner for a new one.")

        val batch = firestore.batch()
        batch.set(
            firestore.collection("workspaces").document(workspaceId).collection("members").document(uid),
            mapOf("role" to role, "joinedAt" to FieldValue.serverTimestamp(), "inviteId" to id),
        )
        batch.update(firestore.collection("invites").document(id), "usedBy", uid)
        try {
            withTimeout(NETWORK_TIMEOUT_MS) { batch.commit().await() }
        } catch (e: FirebaseFirestoreException) {
            throw classify(e)
        } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
            throw classify(e)
        }
        return WorkspaceEntity(
            accountUid = uid,
            id = workspaceId,
            name = invite.getString("workspaceName")?.take(80) ?: "Workspace",
            role = role,
            joinedAt = now,
        )
    }

    /** Writes the approved projection to workspaces/{wid}/jobs/{jobId}. Throws SyncError on failure. */
    suspend fun sendShare(workspaceId: String, jobId: String, uid: String, projection: SharedProjection) {
        val body = projection.toFirestoreData() + mapOf(
            "sharedBy" to uid,
            "sharedAt" to FieldValue.serverTimestamp(),
            "review" to null,
        )
        try {
            withTimeout(NETWORK_TIMEOUT_MS) { sharedJob(workspaceId, jobId).set(body).await() }
        } catch (e: FirebaseFirestoreException) {
            throw classify(e)
        } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
            throw classify(e)
        }
    }

    /**
     * After a denied write, checks whether the server already holds exactly this projection (an earlier attempt
     * that timed out locally but reached the server). Anything else is a real conflict.
     */
    suspend fun serverHasProjection(workspaceId: String, jobId: String, uid: String, projection: SharedProjection): Boolean = try {
        val doc = withTimeout(NETWORK_TIMEOUT_MS) { sharedJob(workspaceId, jobId).get(Source.SERVER).await() }
        doc.exists() &&
            doc.getString("sharedBy") == uid &&
            doc.getLong("revision") == projection.revision.toLong() &&
            doc.getString("snapshotHash") == projection.snapshotHash
    } catch (e: FirebaseFirestoreException) {
        Log.w(TAG, "Could not read back shared job", e)
        false
    } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
        Log.w(TAG, "Timed out reading back shared job", e)
        false
    }

    /** Jobs this user shared to a workspace, with any office review attached. */
    fun watchMyShared(workspaceId: String, uid: String): Flow<List<SharedJobUpdate>> = callbackFlow {
        val registration = firestore.collection("workspaces").document(workspaceId).collection("jobs")
            .whereEqualTo("sharedBy", uid)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    Log.w(TAG, "Shared job listener stopped: ${classify(error).code}")
                    close()
                    return@addSnapshotListener
                }
                val docs = snapshot?.documents.orEmpty().map { SharedJobUpdate(it.id, parseSharedReview(it.get("review"))) }
                trySend(docs)
            }
        awaitClose { registration.remove() }
    }

    private fun sharedJob(workspaceId: String, jobId: String) =
        firestore.collection("workspaces").document(workspaceId).collection("jobs").document(jobId)

    private companion object {
        const val TAG = "WorkspaceSync"
        const val NETWORK_TIMEOUT_MS = 30_000L
    }
}
