package app.platepair.android.data

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "jobs")
data class JobEntity(
    @PrimaryKey val id: String,
    val profileId: String,
    val reference: String,
    val createdAt: Long,
    val updatedAt: Long,
    val revision: Int,
    val reviewedRevision: Int?,
    /** none | pending | synced | failed | conflict */
    @ColumnInfo(defaultValue = SYNC_NONE) val syncState: String = SYNC_NONE,
    /** Last revision acknowledged by the workspace. Becomes the next share's baseRevision. */
    val sharedRevision: Int? = null,
    val sharedWorkspaceId: String? = null,
)

@Entity(
    tableName = "evidence",
    foreignKeys = [ForeignKey(entity = JobEntity::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)],
    indices = [Index("jobId")],
)
data class EvidenceEntity(
    @PrimaryKey val id: String,
    val jobId: String,
    val requirementId: String,
    val role: String?,
    val sha256: String,
    val derivativeHash: String,
    val dhash: String,
    /** active | superseded | deleted */
    val status: String,
    val inferredKind: String?,
    /** Comma-separated quality flags from the latest accepted read. */
    val qualityFlags: String,
    val mime: String,
    val bytes: Long,
    val originalFile: String,
    val derivativeFile: String,
    val width: Int,
    val height: Int,
    val createdAt: Long,
)

@Entity(
    tableName = "fields",
    primaryKeys = ["jobId", "key"],
    foreignKeys = [ForeignKey(entity = JobEntity::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)],
)
data class FieldEntity(
    val jobId: String,
    val key: String,
    val confirmedValue: String?,
    val confirmedBy: String?,
    val confirmedAt: Long?,
    val notApplicable: Boolean,
    /** candidate | manual, mirroring the web client's confirmationSource. */
    val confirmationSource: String? = null,
)

@Entity(
    tableName = "runs",
    foreignKeys = [ForeignKey(entity = JobEntity::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)],
    indices = [Index("jobId"), Index("evidenceId")],
)
data class RunEntity(
    @PrimaryKey val id: String,
    val jobId: String,
    val evidenceId: String,
    /** InferenceRoute name requested for this run. */
    val route: String,
    /** ExecutionLocation reported by the SDK, or UNVERIFIED. Null when the run never produced a response. */
    val executionLocation: String?,
    /** succeeded | invalid_output | on_device_unavailable | failed */
    val status: String,
    val detail: String?,
    val promptVersion: String,
    val cloudModel: String,
    val startedAt: Long,
    val finishedAt: Long,
)

@Entity(
    tableName = "observations",
    foreignKeys = [ForeignKey(entity = JobEntity::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)],
    indices = [Index("jobId"), Index("evidenceId"), Index("runId")],
)
data class ObservationEntity(
    @PrimaryKey val id: String,
    val jobId: String,
    val evidenceId: String,
    val runId: String,
    /** Profile field key this observation is a candidate for. */
    val fieldKey: String,
    val extractKey: String,
    val value: String,
    /** visible | unreadable | ambiguous | not_visible */
    val state: String,
    val visibleText: String?,
)

/** Cloud processing consent for one exact evidence content hash. */
@Entity(tableName = "consents")
data class ConsentEntity(
    @PrimaryKey val contentHash: String,
    val jobId: String,
    val grantedAt: Long,
)

@Entity(
    tableName = "resolutions",
    primaryKeys = ["jobId", "findingId"],
    foreignKeys = [ForeignKey(entity = JobEntity::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)],
)
data class ResolutionEntity(
    val jobId: String,
    val findingId: String,
    val resolutionType: String,
    val note: String,
    val resolvedBy: String,
    val resolvedAt: Long,
)

const val SYNC_NONE = "none"
const val SYNC_PENDING = "pending"
const val SYNC_SYNCED = "synced"
const val SYNC_FAILED = "failed"
const val SYNC_CONFLICT = "conflict"

/** A workspace this account joined. Scoped by account so a different sign-in never sees it. */
@Entity(tableName = "workspaces", primaryKeys = ["accountUid", "id"])
data class WorkspaceEntity(
    val accountUid: String,
    val id: String,
    val name: String,
    /** owner | technician | reviewer */
    val role: String,
    val joinedAt: Long,
)

/** Durable share request, written before any network call and drained by ShareWorker. */
@Entity(
    tableName = "outbox",
    foreignKeys = [ForeignKey(entity = JobEntity::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)],
    indices = [Index("jobId"), Index("status")],
)
data class OutboxEntity(
    @PrimaryKey val opId: String,
    val accountUid: String,
    val workspaceId: String,
    val jobId: String,
    val revision: Int,
    val baseRevision: Int,
    /** Approved projection as JSON. Exactly what the user saw in the share dialog. */
    val payloadJson: String,
    val payloadHash: String,
    /** queued | sending | retry | acked | denied | conflict */
    val status: String,
    val attempts: Int,
    val lastError: String?,
    val createdAt: Long,
)

/** An office decision applied to the local job. Keyed so each decision applies at most once. */
@Entity(
    tableName = "office_reviews",
    foreignKeys = [ForeignKey(entity = JobEntity::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)],
    indices = [Index("jobId")],
)
data class OfficeReviewEntity(
    @PrimaryKey val id: String,
    val jobId: String,
    val workspaceId: String,
    val revision: Int,
    val snapshotHash: String,
    /** approved | changes_requested */
    val decision: String,
    val comments: String,
    /** Profile field keys (dots restored), comma separated. Keys never contain commas. */
    val requestedFieldKeys: String,
    val reviewedBy: String,
    val appliedAt: Long,
)
