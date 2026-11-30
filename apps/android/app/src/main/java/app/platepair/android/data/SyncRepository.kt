package app.platepair.android.data

import androidx.room.withTransaction
import app.platepair.android.sync.DECISION_APPROVED
import app.platepair.android.sync.DecisionApplication
import app.platepair.android.sync.SharedProjection
import app.platepair.android.sync.SharedReview
import app.platepair.android.sync.decideApplication
import app.platepair.domain.sha256Hex
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.json.Json
import java.util.UUID

const val OP_QUEUED = "queued"
const val OP_SENDING = "sending"
const val OP_RETRY = "retry"
const val OP_ACKED = "acked"
const val OP_DENIED = "denied"
const val OP_CONFLICT = "conflict"

/** Local side of workspace sharing: joined workspaces, the durable share outbox and applied office decisions. */
class SyncRepository(private val db: PlatePairDatabase, private val clock: () -> Long = System::currentTimeMillis) {
    private val dao = db.dao()
    private val json = Json { encodeDefaults = true }

    fun observeWorkspaces(accountUid: String): Flow<List<WorkspaceEntity>> = dao.observeWorkspaces(accountUid)

    fun observeLatestOp(jobId: String): Flow<OutboxEntity?> = dao.observeLatestOp(jobId)

    fun observeOfficeReviews(jobId: String): Flow<List<OfficeReviewEntity>> = dao.observeOfficeReviews(jobId)

    suspend fun saveWorkspace(workspace: WorkspaceEntity) = dao.upsertWorkspace(workspace)

    /** Written before any network call. A newer approval replaces any share of the same job still waiting to send. */
    suspend fun queueShare(accountUid: String, workspaceId: String, jobId: String, projection: SharedProjection) {
        val payload = json.encodeToString(SharedProjection.serializer(), projection)
        db.withTransaction {
            dao.supersedePendingOps(jobId, OP_DENIED, "Replaced by a newer share")
            dao.insertOp(
                OutboxEntity(
                    opId = UUID.randomUUID().toString(),
                    accountUid = accountUid,
                    workspaceId = workspaceId,
                    jobId = jobId,
                    revision = projection.revision,
                    baseRevision = projection.baseRevision,
                    payloadJson = payload,
                    payloadHash = sha256Hex(payload),
                    status = OP_QUEUED,
                    attempts = 0,
                    lastError = null,
                    createdAt = clock(),
                ),
            )
            dao.setSyncState(jobId, SYNC_PENDING)
        }
    }

    fun decodePayload(op: OutboxEntity): SharedProjection = json.decodeFromString(SharedProjection.serializer(), op.payloadJson)

    suspend fun sendableOps(accountUid: String): List<OutboxEntity> = dao.sendableOps(accountUid)

    suspend fun hasSendableOps(): Boolean = dao.sendableCount() > 0

    suspend fun job(jobId: String): JobEntity? = dao.job(jobId)

    suspend fun markSending(op: OutboxEntity): Int {
        val attempts = op.attempts + 1
        dao.updateOp(op.opId, OP_SENDING, attempts, null)
        return attempts
    }

    suspend fun markAcked(op: OutboxEntity, attempts: Int) = db.withTransaction {
        dao.updateOp(op.opId, OP_ACKED, attempts, null)
        dao.markShared(op.jobId, SYNC_SYNCED, op.revision, op.workspaceId)
    }

    suspend fun markOp(op: OutboxEntity, attempts: Int, status: String, jobSyncState: String, error: String) = db.withTransaction {
        dao.updateOp(op.opId, status, attempts, error)
        dao.setSyncState(op.jobId, jobSyncState)
    }

    suspend fun dropStale(op: OutboxEntity, jobExists: Boolean) = db.withTransaction {
        dao.updateOp(op.opId, OP_DENIED, op.attempts, STALE_SHARE_MESSAGE)
        if (jobExists) dao.setSyncState(op.jobId, SYNC_FAILED)
    }

    /** Applies an office decision to the local job only when it covers the exact local revision. */
    suspend fun applyRemoteDecision(workspaceId: String, jobId: String, review: SharedReview?): DecisionApplication =
        db.withTransaction {
            val job = dao.job(jobId)
            val id = review?.localId(jobId)
            val outcome = decideApplication(review, job?.revision, alreadyApplied = id != null && dao.officeReviewExists(id))
            if (outcome == DecisionApplication.APPLY && review != null && job != null && id != null) {
                dao.insertOfficeReview(
                    OfficeReviewEntity(
                        id = id,
                        jobId = jobId,
                        workspaceId = workspaceId,
                        revision = review.revision,
                        snapshotHash = review.snapshotHash,
                        decision = review.decision,
                        comments = review.comments,
                        requestedFieldKeys = review.requestedFieldKeys.joinToString(","),
                        reviewedBy = review.reviewedBy,
                        appliedAt = clock(),
                    ),
                )
                if (review.decision == DECISION_APPROVED) dao.markReviewedAt(jobId, review.revision, clock())
            }
            outcome
        }

    companion object {
        const val STALE_SHARE_MESSAGE = "The job changed after you approved sharing. Share again."
        const val CONFLICT_MESSAGE = "This job changed on another device. Compare revisions before continuing."
    }
}
