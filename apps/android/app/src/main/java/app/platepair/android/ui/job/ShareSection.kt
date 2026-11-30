package app.platepair.android.ui.job

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.platepair.android.data.JobSnapshot
import app.platepair.android.data.OfficeReviewEntity
import app.platepair.android.data.OutboxEntity
import app.platepair.android.data.SYNC_CONFLICT
import app.platepair.android.data.SYNC_FAILED
import app.platepair.android.data.SYNC_PENDING
import app.platepair.android.data.SYNC_SYNCED
import app.platepair.android.data.SyncRepository
import app.platepair.android.data.WorkspaceEntity
import app.platepair.android.firebase.AccountService
import app.platepair.android.sync.DECISION_APPROVED
import app.platepair.android.sync.DECISION_CHANGES_REQUESTED
import app.platepair.android.sync.ProjectionResult
import app.platepair.android.sync.buildProjection
import app.platepair.android.ui.common.SectionCard
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.theme.Amber
import app.platepair.android.ui.theme.Muted
import app.platepair.android.ui.theme.Teal
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

private val CAPTURE_ROLES = setOf("owner", "technician")

data class ShareState(
    val uid: String? = null,
    val workspaces: List<WorkspaceEntity> = emptyList(),
    val latestOp: OutboxEntity? = null,
    val officeReviews: List<OfficeReviewEntity> = emptyList(),
)

/** What the user is about to approve. The projection is built once and queued exactly as shown. */
data class SharePrompt(val workspace: WorkspaceEntity, val result: ProjectionResult, val revision: Int)

@OptIn(ExperimentalCoroutinesApi::class)
class ShareViewModel(
    private val jobId: String,
    account: AccountService?,
    private val repository: SyncRepository,
    private val schedule: () -> Unit,
) : ViewModel() {
    val state: StateFlow<ShareState> = (account?.observe() ?: flowOf(null))
        .flatMapLatest { user ->
            val uid = user?.takeIf { it.isRegistered }?.uid
            val workspaces = if (uid == null) flowOf(emptyList()) else repository.observeWorkspaces(uid)
            combine(workspaces, repository.observeLatestOp(jobId), repository.observeOfficeReviews(jobId)) { ws, op, reviews ->
                ShareState(uid, ws, op, reviews)
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ShareState())

    private val _prompt = MutableStateFlow<SharePrompt?>(null)
    val prompt: StateFlow<SharePrompt?> = _prompt.asStateFlow()

    fun open(snapshot: JobSnapshot, workspace: WorkspaceEntity, submit: Boolean) {
        val result = buildProjection(snapshot.job, snapshot.profile, snapshot.evidence, snapshot.fields, snapshot.result, submit)
        _prompt.value = SharePrompt(workspace, result, snapshot.job.revision)
    }

    fun dismiss() {
        _prompt.value = null
    }

    fun confirm() {
        val prompt = _prompt.value ?: return
        val uid = state.value.uid ?: return
        _prompt.value = null
        viewModelScope.launch {
            repository.queueShare(uid, prompt.workspace.id, jobId, prompt.result.projection)
            schedule()
        }
    }

    fun retry() = schedule()
}

private fun syncStatusText(snapshot: JobSnapshot, op: OutboxEntity?): String {
    val job = snapshot.job
    val base = when {
        job.syncState == SYNC_SYNCED && job.sharedRevision == job.revision -> "Revision ${job.revision} is shared."
        job.syncState == SYNC_PENDING -> "Waiting to send. It sends automatically when you are online."
        job.syncState == SYNC_CONFLICT -> SyncRepository.CONFLICT_MESSAGE
        job.syncState == SYNC_FAILED -> "Sharing could not complete. The local copy is safe."
        job.sharedRevision != null -> "Revision ${job.sharedRevision} was shared earlier. The current revision is ${job.revision}."
        else -> "Not shared yet."
    }
    val error = op?.lastError?.takeIf { job.syncState != SYNC_SYNCED && it != base }
    return if (error != null) "$base $error" else base
}

@Composable
fun ShareCard(
    snapshot: JobSnapshot,
    state: ShareState,
    onShare: (WorkspaceEntity, Boolean) -> Unit,
    onRetry: () -> Unit,
) {
    val capture = state.workspaces.filter { it.role in CAPTURE_ROLES }
    if (state.uid == null || capture.isEmpty()) return
    val workspace = capture.find { it.id == snapshot.job.sharedWorkspaceId } ?: capture.first()
    SectionCard(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Share with the office", style = MaterialTheme.typography.titleMedium)
            Text(
                "Send the confirmed, non-restricted fields, findings and photo fingerprints of revision ${snapshot.job.revision} " +
                    "to ${workspace.name}. Photos and restricted customer details stay on this device.",
            )
            Text(syncStatusText(snapshot, state.latestOp), color = Muted, style = MaterialTheme.typography.bodySmall)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { onShare(workspace, true) }, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Send for office review") }
                OutlinedButton(onClick = { onShare(workspace, false) }, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Share without review") }
                if (snapshot.job.syncState == SYNC_PENDING || snapshot.job.syncState == SYNC_FAILED) {
                    TextButton(onClick = onRetry, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Retry sync") }
                }
            }
        }
    }
}

/** Office decision banner, shown like the web job page: corrections until the job is reviewed at its current revision. */
@Composable
fun OfficeDecisionBanner(snapshot: JobSnapshot, reviews: List<OfficeReviewEntity>) {
    val latest = reviews.maxByOrNull { it.appliedAt } ?: return
    val labels = snapshot.profile.requirements.associate { it.key to it.label }
    when {
        latest.decision == DECISION_CHANGES_REQUESTED && snapshot.job.reviewedRevision != snapshot.job.revision -> SectionCard(Modifier.fillMaxWidth()) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Corrections requested by the reviewer.", style = MaterialTheme.typography.titleSmall, color = Amber)
                if (latest.comments.isNotBlank()) Text(latest.comments)
                val keys = latest.requestedFieldKeys.split(',').filter(String::isNotBlank)
                if (keys.isNotEmpty()) Text("Fields to fix: ${keys.joinToString(", ") { labels[it] ?: it }}", color = Muted)
            }
        }
        latest.decision == DECISION_APPROVED && latest.revision == snapshot.job.revision -> SectionCard(Modifier.fillMaxWidth()) {
            Text(
                "The office finished reviewing revision ${latest.revision}. This is an evidence review, not a decision on the warranty claim.",
                color = Teal,
            )
        }
    }
}

@Composable
fun ShareConsentDialog(
    prompt: SharePrompt,
    labelFor: (String) -> String,
    onShare: () -> Unit,
    onKeepOnDevice: () -> Unit,
) {
    val projection = prompt.result.projection
    AlertDialog(
        onDismissRequest = onKeepOnDevice,
        title = { Text("Share with ${prompt.workspace.name}?") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Share the selected evidence and confirmed fields with this workspace? This is separate from cloud AI permission.")
                Text(
                    if (projection.status == "submitted") "Revision ${prompt.revision}, sent for office review." else "Revision ${prompt.revision}, shared for reference.",
                    color = Muted,
                    style = MaterialTheme.typography.bodySmall,
                )
                projection.fields.values.forEach { f ->
                    Text("${f.label}: ${if (f.notApplicable) "n/a" else f.value}", style = MaterialTheme.typography.bodySmall)
                }
                Text("${projection.evidence.size} photo fingerprints (SHA-256 only, no images)", style = MaterialTheme.typography.bodySmall)
                Text("${projection.findings.size} check results", style = MaterialTheme.typography.bodySmall)
                if (prompt.result.omittedRestricted.isNotEmpty()) {
                    Text(
                        "Not shared (restricted): ${prompt.result.omittedRestricted.joinToString(", ") { labelFor(it) }}.",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onShare, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Share selected items") }
        },
        dismissButton = {
            TextButton(onClick = onKeepOnDevice, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Keep on device") }
        },
    )
}
