package app.platepair.android.data

import app.platepair.domain.Candidate
import app.platepair.domain.ClaimProfileVersion
import app.platepair.domain.EvidenceRecord
import app.platepair.domain.FieldRecord
import app.platepair.domain.ReconcileInput
import app.platepair.domain.ReconcileResult
import app.platepair.domain.Requirement
import app.platepair.domain.RequirementKind
import app.platepair.domain.ResolutionRecord
import app.platepair.domain.reconcile
import java.time.Instant

/** Everything stored for one job, plus the deterministic reconciliation of it. */
data class JobSnapshot(
    val job: JobEntity,
    val profile: ClaimProfileVersion,
    val evidence: List<EvidenceEntity>,
    val fields: List<FieldEntity>,
    val observations: List<ObservationEntity>,
    val runs: List<RunEntity>,
    val resolutions: List<ResolutionEntity>,
    val consentedHashes: Set<String>,
    val result: ReconcileResult,
) {
    val activeEvidence: List<EvidenceEntity> get() = evidence.filter { it.status == EVIDENCE_ACTIVE }

    /** Reviewed means a human marked this exact revision reviewed while nothing was open. */
    val isReviewed: Boolean
        get() = job.reviewedRevision != null && job.reviewedRevision == job.revision &&
            result.readiness == app.platepair.domain.Readiness.READY_FOR_REVIEW

    fun latestRunFor(evidenceId: String): RunEntity? = runs.filter { it.evidenceId == evidenceId }.maxByOrNull { it.finishedAt }
}

const val EVIDENCE_ACTIVE = "active"
const val EVIDENCE_SUPERSEDED = "superseded"
const val EVIDENCE_DELETED = "deleted"

fun buildReconcileInput(
    job: JobEntity,
    profile: ClaimProfileVersion,
    evidence: List<EvidenceEntity>,
    fields: List<FieldEntity>,
    observations: List<ObservationEntity>,
    resolutions: List<ResolutionEntity>,
    today: String,
): ReconcileInput {
    val activeIds = evidence.filter { it.status == EVIDENCE_ACTIVE }.map { it.id }.toSet()
    val fieldByKey = fields.associateBy { it.key }
    val candidatesByKey = observations
        .filter { it.evidenceId in activeIds }
        .groupBy { it.fieldKey }
    val keys = (fieldByKey.keys + candidatesByKey.keys).sorted()
    return ReconcileInput(
        jobId = job.id,
        revision = job.revision,
        profile = profile,
        evidence = evidence.map {
            EvidenceRecord(
                id = it.id,
                requirementId = it.requirementId,
                role = it.role,
                sha256 = it.sha256,
                derivativeHash = it.derivativeHash,
                dhash = it.dhash,
                status = it.status,
                inferredKind = it.inferredKind,
                qualityFlags = it.qualityFlags.split(',').filter(String::isNotBlank),
                mime = it.mime,
                bytes = it.bytes,
            )
        },
        fields = keys.map { key ->
            val stored = fieldByKey[key]
            FieldRecord(
                key = key,
                confirmedValue = stored?.confirmedValue,
                confirmedBy = stored?.confirmedBy,
                confirmedAt = stored?.confirmedAt?.let { Instant.ofEpochMilli(it).toString() },
                notApplicable = stored?.notApplicable,
                candidates = candidatesByKey[key].orEmpty().map { Candidate(it.value, it.evidenceId, it.id, it.state) },
            )
        },
        resolutions = resolutions.map {
            ResolutionRecord(it.findingId, it.resolutionType, it.note, it.resolvedBy, Instant.ofEpochMilli(it.resolvedAt).toString())
        },
        today = today,
        reviewedRevision = job.reviewedRevision,
    )
}

fun reconcileSnapshot(input: ReconcileInput): ReconcileResult = reconcile(input)

/**
 * Profile field keys an extracted identifier may fill for evidence filed under [slot]:
 * fields with the same extract key whose component role matches the slot's role (or both have none).
 */
fun fieldKeysForExtraction(profile: ClaimProfileVersion, slot: Requirement, extractKey: String): List<String> =
    profile.requirements
        .filter { it.kind == RequirementKind.FIELD && it.extractKey == extractKey && it.role == slot.role }
        .map { it.key }
