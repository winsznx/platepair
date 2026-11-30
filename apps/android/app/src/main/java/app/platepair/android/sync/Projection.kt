package app.platepair.android.sync

import app.platepair.android.data.EVIDENCE_ACTIVE
import app.platepair.android.data.EvidenceEntity
import app.platepair.android.data.FieldEntity
import app.platepair.android.data.JobEntity
import app.platepair.domain.ClaimProfileVersion
import app.platepair.domain.ReconcileResult
import app.platepair.domain.canonicalJson
import app.platepair.domain.findingMessage
import app.platepair.domain.sha256Hex
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

const val PROJECTION_SCHEMA_VERSION = 1
const val STATUS_SHARED = "shared"
const val STATUS_SUBMITTED = "submitted"
private const val MAX_PROJECTION_ITEMS = 100

@Serializable
data class SharedField(val value: String?, val notApplicable: Boolean, val source: String?, val label: String)

@Serializable
data class SharedFinding(val id: String, val ruleId: String, val severity: String, val status: String, val message: String)

@Serializable
data class SharedEvidence(val requirementId: String, val label: String, val sha256: String)

/** The exact document body a technician approves. Mirrors SharedProjection in apps/web/src/sync/share.ts. */
@Serializable
data class SharedProjection(
    val jobReference: String,
    val profileId: String,
    val revision: Int,
    val baseRevision: Int,
    val snapshotHash: String,
    val status: String,
    val fields: Map<String, SharedField>,
    val findings: List<SharedFinding>,
    val evidence: List<SharedEvidence>,
    val readiness: String,
    val schemaVersion: Int = PROJECTION_SCHEMA_VERSION,
)

data class ProjectionResult(val projection: SharedProjection, val omittedRestricted: List<String>)

/** Firestore map keys cannot contain dots, so profile keys travel with '.' encoded as '__'. */
fun encodeFieldKey(key: String): String = key.replace(".", "__")

fun decodeFieldKey(key: String): String = key.replace("__", ".")

private val ISO_MILLIS: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)

/** Same shape as JavaScript Date.prototype.toISOString. */
fun isoMillis(epochMillis: Long): String = ISO_MILLIS.format(Instant.ofEpochMilli(epochMillis))

/**
 * Restricted fields are never included and photos travel as SHA-256 fingerprints only.
 * Nothing is uploaded until the user confirms the exact list this returns.
 */
fun buildProjection(
    job: JobEntity,
    profile: ClaimProfileVersion,
    evidence: List<EvidenceEntity>,
    fields: List<FieldEntity>,
    result: ReconcileResult,
    submit: Boolean,
): ProjectionResult {
    val restricted = profile.requirements.filter { it.privacy == "restricted" }.map { it.key }.toSet()
    val labels = profile.requirements.associate { it.key to it.label }
    val order = profile.requirements.withIndex().associate { (i, r) -> r.key to i }
    val omitted = mutableListOf<String>()
    val shared = LinkedHashMap<String, SharedField>()
    for (f in fields.sortedBy { order[it.key] ?: Int.MAX_VALUE }) {
        if (f.confirmedValue.isNullOrEmpty() && !f.notApplicable) continue
        if (f.key in restricted) {
            omitted += f.key
            continue
        }
        shared[encodeFieldKey(f.key)] = SharedField(
            value = f.confirmedValue,
            notApplicable = f.notApplicable,
            source = f.confirmationSource,
            label = labels[f.key] ?: f.key,
        )
    }
    val requirementLabels = profile.requirements.associate { it.id to it.label }
    return ProjectionResult(
        omittedRestricted = omitted,
        projection = SharedProjection(
            jobReference = job.reference,
            profileId = profile.id,
            revision = job.revision,
            baseRevision = job.sharedRevision ?: 0,
            snapshotHash = snapshotHash(job, profile, evidence, fields, result),
            status = if (submit) STATUS_SUBMITTED else STATUS_SHARED,
            fields = shared,
            findings = result.findings.take(MAX_PROJECTION_ITEMS).map {
                SharedFinding(it.id, it.ruleId, it.severity.name.lowercase(), it.status, findingMessage(it))
            },
            evidence = evidence.filter { it.status == EVIDENCE_ACTIVE }.take(MAX_PROJECTION_ITEMS).map {
                SharedEvidence(it.requirementId, requirementLabels[it.requirementId] ?: it.requirementId, it.sha256)
            },
            readiness = result.readiness.wireName,
        ),
    )
}

/**
 * Canonical content snapshot used to bind a review to what was shared. Same structure and ordering as
 * buildSnapshot in apps/web/src/lib/snapshot.ts.
 */
fun snapshotHash(
    job: JobEntity,
    profile: ClaimProfileVersion,
    evidence: List<EvidenceEntity>,
    fields: List<FieldEntity>,
    result: ReconcileResult,
): String {
    val snapshot = buildJsonObject {
        put("schemaVersion", 1)
        put("jobId", job.id)
        put("jobReference", job.reference)
        put("profileVersion", profile.id)
        put("jobRevision", job.revision)
        put("fields", JsonArray(fields
            .filter { it.confirmedValue != null || it.notApplicable }
            .sortedWith(compareBy(LocaleCompare) { it.key })
            .map { f ->
                buildJsonObject {
                    put("key", f.key)
                    put("value", f.confirmedValue?.let(::JsonPrimitive) ?: JsonNull)
                    put("notApplicable", f.notApplicable)
                    put("source", f.confirmationSource?.let(::JsonPrimitive) ?: JsonNull)
                    put("confirmedAt", f.confirmedAt?.let { JsonPrimitive(isoMillis(it)) } ?: JsonNull)
                }
            }))
        put("evidence", JsonArray(evidence
            .filter { it.status == EVIDENCE_ACTIVE }
            .sortedWith(compareBy(LocaleCompare) { it.id })
            .map { e ->
                buildJsonObject {
                    put("id", e.id)
                    put("requirementId", e.requirementId)
                    put("sha256", e.sha256)
                    put("derivativeHash", e.derivativeHash)
                    put("status", e.status)
                }
            }))
        put("findings", JsonArray(result.findings
            .sortedWith(compareBy(LocaleCompare) { it.id })
            .map { f -> buildJsonObject { put("id", f.id); put("ruleId", f.ruleId); put("status", f.status) } }))
    }
    return sha256Hex(canonicalJson(snapshot))
}

/** Firestore document body without the server-set fields (sharedBy, sharedAt, review), which the sender adds. */
fun SharedProjection.toFirestoreData(): Map<String, Any?> = linkedMapOf(
    "jobReference" to jobReference,
    "profileId" to profileId,
    "revision" to revision.toLong(),
    "baseRevision" to baseRevision.toLong(),
    "snapshotHash" to snapshotHash,
    "status" to status,
    "fields" to fields.mapValues { (_, f) ->
        mapOf("value" to f.value, "notApplicable" to f.notApplicable, "source" to f.source, "label" to f.label)
    },
    "findings" to findings.map {
        mapOf("id" to it.id, "ruleId" to it.ruleId, "severity" to it.severity, "status" to it.status, "message" to it.message)
    },
    "evidence" to evidence.map { mapOf("requirementId" to it.requirementId, "label" to it.label, "sha256" to it.sha256) },
    "readiness" to readiness,
    "schemaVersion" to schemaVersion.toLong(),
)
