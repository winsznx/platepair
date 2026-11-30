package app.platepair.android.data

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
