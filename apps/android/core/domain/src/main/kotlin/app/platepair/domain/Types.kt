package app.platepair.domain

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

const val SCHEMA_VERSION = 1

object ComponentRole {
    const val BASE_UNIT = "base_unit"
    const val FAILED = "failed"
    const val REPLACEMENT = "replacement"
    val ALL = listOf(BASE_UNIT, FAILED, REPLACEMENT)
}

@Serializable
enum class Requiredness {
    @SerialName("issuer_required") ISSUER_REQUIRED,
    @SerialName("issuer_guidance") ISSUER_GUIDANCE,
    @SerialName("product_required") PRODUCT_REQUIRED,
    @SerialName("recommended") RECOMMENDED,
    @SerialName("informational") INFORMATIONAL,
}

@Serializable
enum class RequirementKind {
    @SerialName("field") FIELD,
    @SerialName("photo") PHOTO,
    @SerialName("document") DOCUMENT,
    @SerialName("attestation") ATTESTATION,
    @SerialName("informational") INFORMATIONAL,
}

@Serializable
enum class FieldType {
    @SerialName("text") TEXT,
    @SerialName("serial") SERIAL,
    @SerialName("model") MODEL,
    @SerialName("date") DATE,
    @SerialName("enum") ENUM,
    @SerialName("longtext") LONGTEXT,
    @SerialName("count") COUNT,
}

val EXTRACT_KEYS: List<String> = listOf(
    "manufacturer",
    "model_number",
    "serial_number",
    "part_number",
    "invoice_number",
    "purchase_order",
    "repair_date",
    "install_date",
    "failure_date",
    "line_description",
)

val EVIDENCE_KINDS: List<String> = listOf(
    "unit_plate",
    "compressor_plate",
    "component_photo",
    "invoice",
    "contactor_capacitor",
    "capacitor_top",
    "installation_photo",
    "other",
    "unknown",
)

val QUALITY_FLAGS: List<String> = listOf("glare", "blur", "cropped", "low_light", "occluded", "unknown")

val FIELD_STATES: List<String> = listOf("visible", "unreadable", "ambiguous", "not_visible")

/** Restricted declarative condition: equality on another field's confirmed value only. */
@Serializable
data class Condition(val field: String, val equals: String)

@Serializable
data class SourceRef(val id: String, val title: String, val url: String, val checkedAt: String)

@Serializable
data class EnumValue(val value: String, val label: String)

@Serializable
data class Requirement(
    val id: String,
    val key: String,
    val label: String,
    val kind: RequirementKind,
    val requiredness: Requiredness,
    val description: String,
    val role: String? = null,
    val fieldType: FieldType? = null,
    val extractKey: String? = null,
    val enumValues: List<EnumValue>? = null,
    val condition: Condition? = null,
    val sourceRefId: String? = null,
    val maxCount: Int? = null,
    val maxBytes: Long? = null,
    val allowedMimeTypes: List<String>? = null,
    val expectedKinds: List<String>? = null,
    val privacy: String? = null,
    val portalFileName: String? = null,
)

@Serializable
data class DeadlinePolicy(val basisField: String, val days: Int, val sourceRefId: String, val note: String)

@Serializable
data class ExternalReviewNote(val id: String, val text: String, val sourceRefId: String? = null)

@Serializable
data class ApplicantRoleField(val key: String, val authorizedValue: String)

@Serializable
data class ClaimProfileVersion(
    val id: String,
    val profileId: String,
    val version: Int,
    val issuer: String,
    val label: String,
    val claimType: String,
    val applicantRole: String,
    val origin: String,
    val sourceRefs: List<SourceRef>,
    val requirements: List<Requirement>,
    val deadlinePolicy: DeadlinePolicy? = null,
    val externalReviewNotes: List<ExternalReviewNote>,
    val applicantRoleField: ApplicantRoleField? = null,
    val singlePartField: String? = null,
    val publishedAt: String,
    val publishedBy: String? = null,
    val schemaVersion: Int,
)

@Serializable
data class EvidenceRecord(
    val id: String,
    val requirementId: String,
    val role: String? = null,
    val sha256: String,
    val derivativeHash: String? = null,
    val dhash: String? = null,
    val status: String,
    val inferredKind: String? = null,
    val qualityFlags: List<String>? = null,
    val linkedComponent: String? = null,
    val mime: String,
    val bytes: Long,
)

@Serializable
data class Candidate(
    val value: String,
    val evidenceId: String,
    val observationId: String,
    val state: String,
)

@Serializable
data class FieldRecord(
    val key: String,
    val confirmedValue: String? = null,
    val confirmedBy: String? = null,
    val confirmedAt: String? = null,
    val notApplicable: Boolean? = null,
    val candidates: List<Candidate> = emptyList(),
)

@Serializable
data class ResolutionRecord(
    val findingId: String,
    val resolutionType: String,
    val note: String,
    val resolvedBy: String,
    val resolvedAt: String,
)

@Serializable
enum class Severity {
    @SerialName("blocking") BLOCKING,
    @SerialName("review") REVIEW,
    @SerialName("advisory") ADVISORY,
}

@Serializable
enum class ActionKind {
    @SerialName("capture") CAPTURE,
    @SerialName("retake") RETAKE,
    @SerialName("enter") ENTER,
    @SerialName("confirm") CONFIRM,
    @SerialName("compare") COMPARE,
    @SerialName("review_source") REVIEW_SOURCE,
    @SerialName("new_job") NEW_JOB,
    @SerialName("recompute") RECOMPUTE,
}

@Serializable
data class FindingAction(val kind: ActionKind, val requirementId: String? = null, val label: String)

@Serializable
data class Finding(
    val id: String,
    val ruleId: String,
    val severity: Severity,
    val messageKey: String,
    val args: Map<String, String>,
    val requirementId: String? = null,
    val affectedFieldKeys: List<String>,
    val affectedEvidenceIds: List<String>,
    val action: FindingAction,
    /** Whether a documented human resolution can clear this finding. */
    val resolvable: Boolean,
    val status: String,
    val resolution: ResolutionRecord? = null,
)

data class SharedProjection(val omittedRestrictedKeys: List<String>)

data class ReconcileInput(
    val jobId: String,
    val revision: Int,
    val profile: ClaimProfileVersion,
    val evidence: List<EvidenceRecord>,
    val fields: List<FieldRecord>,
    val resolutions: List<ResolutionRecord>,
    val today: String,
    val reviewedRevision: Int? = null,
    val sharedProjection: SharedProjection? = null,
)

@Serializable
enum class Readiness {
    @SerialName("incomplete") INCOMPLETE,
    @SerialName("needs_correction") NEEDS_CORRECTION,
    @SerialName("ready_for_review") READY_FOR_REVIEW,
    ;

    val wireName: String
        get() = when (this) {
            INCOMPLETE -> "incomplete"
            NEEDS_CORRECTION -> "needs_correction"
            READY_FOR_REVIEW -> "ready_for_review"
        }
}

data class ReconcileResult(
    val findings: List<Finding>,
    val readiness: Readiness,
    val openBlocking: Int,
    val openReview: Int,
    val advisories: Int,
    val revision: Int,
    val dueDate: String?,
)

