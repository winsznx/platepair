package app.platepair.android

import app.platepair.android.data.EvidenceEntity
import app.platepair.android.data.FieldEntity
import app.platepair.android.data.JobEntity
import app.platepair.android.data.buildReconcileInput
import app.platepair.android.sync.LocaleCompare
import app.platepair.android.sync.STATUS_SHARED
import app.platepair.android.sync.STATUS_SUBMITTED
import app.platepair.android.sync.buildProjection
import app.platepair.android.sync.decodeFieldKey
import app.platepair.android.sync.encodeFieldKey
import app.platepair.android.sync.snapshotHash
import app.platepair.android.sync.toFirestoreData
import app.platepair.domain.findProfile
import app.platepair.domain.reconcile
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** Vector and expected values come from apps/web via scripts/generate-share-reference.mjs. */
class ShareProjectionTest {
    private val reference: JsonObject =
        Json.parseToJsonElement(javaClass.getResource("/share-reference.json")!!.readText()).jsonObject
    private val vector = reference.getValue("vector").jsonObject
    private val profile = findProfile(vector.getValue("profileId").jsonPrimitive.content)!!
    private val vectorJob = vector.getValue("job").jsonObject

    private fun job(sharedRevision: Int? = null) = JobEntity(
        id = vectorJob.getValue("id").jsonPrimitive.content,
        profileId = profile.id,
        reference = vectorJob.getValue("jobReference").jsonPrimitive.content,
        createdAt = 0,
        updatedAt = 0,
        revision = vectorJob.getValue("revision").jsonPrimitive.int,
        reviewedRevision = null,
        sharedRevision = sharedRevision,
    )

    private val evidence = vector.getValue("evidence").jsonArray.map { it.jsonObject }.map { e ->
        fun s(k: String) = e.getValue(k).jsonPrimitive.content
        EvidenceEntity(
            id = s("id"), jobId = job().id, requirementId = s("requirementId"), role = s("role"), sha256 = s("sha256"),
            derivativeHash = s("derivativeHash"), dhash = "", status = s("status"), inferredKind = null, qualityFlags = "",
            mime = "image/jpeg", bytes = 1000, originalFile = "/data/private/original.jpg", derivativeFile = "/data/private/derivative.jpg",
            width = 1, height = 1, createdAt = 0,
        )
    }

    private val fields = vector.getValue("fields").jsonArray.map { it.jsonObject }.map { f ->
        FieldEntity(
            jobId = job().id,
            key = f.getValue("key").jsonPrimitive.content,
            confirmedValue = f.getValue("confirmedValue").jsonPrimitive.contentOrNull,
            confirmedBy = "u1",
            confirmedAt = f.getValue("confirmedAt").jsonPrimitive.contentOrNull?.let { Instant.parse(it).toEpochMilli() },
            notApplicable = f.getValue("notApplicable").jsonPrimitive.boolean,
            confirmationSource = f.getValue("confirmationSource").jsonPrimitive.contentOrNull,
        )
    }

    private fun result(j: JobEntity = job()) =
        reconcile(buildReconcileInput(j, profile, evidence, fields, emptyList(), emptyList(), vector.getValue("today").jsonPrimitive.content))

    @Test
    fun `restricted fields are omitted and listed for the consent dialog`() {
        val (projection, omitted) = buildProjection(job(), profile, evidence, fields, result(), submit = true)
        assertEquals(listOf("shipping_name"), omitted)
        assertFalse(projection.fields.keys.any { it.startsWith("shipping") })
        assertFalse(projection.fields.values.any { it.value == "Restricted Person" })
    }

    @Test
    fun `field keys encode dots as double underscores and round trip`() {
        val (projection, _) = buildProjection(job(), profile, evidence, fields, result(), submit = false)
        assertEquals(
            setOf("applicant_role", "replacement_status", "failed__serial_number", "replacement__serial_number", "symptoms"),
            projection.fields.keys,
        )
        assertTrue(projection.fields.keys.none { '.' in it })
        assertEquals("replacement.serial_number", decodeFieldKey(encodeFieldKey("replacement.serial_number")))
        assertEquals("candidate", projection.fields.getValue("replacement__serial_number").source)
        assertTrue(projection.fields.getValue("symptoms").notApplicable)
        assertNull(projection.fields.getValue("symptoms").value)
        assertEquals("Compressor serial number", projection.fields.getValue("failed__serial_number").label)
    }

    @Test
    fun `projection carries revision, base revision, status and fingerprints only`() {
        val first = buildProjection(job(), profile, evidence, fields, result(), submit = true).projection
        assertEquals(7, first.revision)
        assertEquals(0, first.baseRevision)
        assertEquals(STATUS_SUBMITTED, first.status)
        assertEquals(1, first.schemaVersion)
        assertEquals(result().readiness.wireName, first.readiness)
        assertEquals(listOf("b".repeat(64), "a".repeat(64)), first.evidence.map { it.sha256 })
        assertEquals("Replacement compressor rating plate", first.evidence.first().label)
        assertEquals(result().findings.size, first.findings.size)
        assertTrue(first.findings.all { it.message.isNotBlank() && it.severity in setOf("blocking", "review", "advisory") })

        val again = buildProjection(job(sharedRevision = 5), profile, evidence, fields, result(), submit = false).projection
        assertEquals(5, again.baseRevision)
        assertEquals(STATUS_SHARED, again.status)
    }

    @Test
    fun `firestore body uses only keys the security rules allow and never file paths`() {
        val body = buildProjection(job(), profile, evidence, fields, result(), submit = true).projection.toFirestoreData()
        val allowed = setOf(
            "jobReference", "profileId", "revision", "baseRevision", "snapshotHash", "status", "fields", "findings",
            "evidence", "readiness", "schemaVersion",
        )
        assertEquals(allowed, body.keys)
        assertTrue(body["revision"] is Long && body["schemaVersion"] is Long)
        assertFalse(body.toString().contains("/data/private"))
        assertFalse(body.toString().contains("Restricted Person"))
    }

    @Test
    fun `snapshot hash matches the web client for the same job`() {
        assertEquals(reference.getValue("findingIds").jsonArray.map { it.jsonPrimitive.content }, result().findings.map { it.id })
        assertEquals(reference.getValue("snapshotHash").jsonPrimitive.content, snapshotHash(job(), profile, evidence, fields, result()))
        assertEquals(64, buildProjection(job(), profile, evidence, fields, result(), true).projection.snapshotHash.length)
    }

    @Test
    fun `collation matches JavaScript localeCompare`() {
        val expected = reference.getValue("collation").jsonArray.map { it.jsonPrimitive.content }
        assertEquals(expected, expected.reversed().sortedWith(LocaleCompare))
        assertEquals(expected, expected.shuffled(java.util.Random(7)).sortedWith(LocaleCompare))
    }
}
