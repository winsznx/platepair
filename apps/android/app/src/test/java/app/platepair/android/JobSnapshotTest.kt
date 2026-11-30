package app.platepair.android

import app.platepair.android.data.EVIDENCE_ACTIVE
import app.platepair.android.data.EVIDENCE_SUPERSEDED
import app.platepair.android.data.EvidenceEntity
import app.platepair.android.data.FieldEntity
import app.platepair.android.data.JobEntity
import app.platepair.android.data.ObservationEntity
import app.platepair.android.data.buildReconcileInput
import app.platepair.android.data.fieldKeysForExtraction
import app.platepair.domain.ARRCO_DISTRIBUTOR_COMPRESSOR
import app.platepair.domain.FERGUSON_COMPRESSOR
import app.platepair.domain.reconcile
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class JobSnapshotTest {
    private val job = JobEntity("job-1", FERGUSON_COMPRESSOR.id, "WO-1", 0, 0, revision = 3, reviewedRevision = null)

    private fun evidence(id: String, slot: String, role: String?, sha: String, status: String = EVIDENCE_ACTIVE) = EvidenceEntity(
        id = id, jobId = job.id, requirementId = slot, role = role, sha256 = sha, derivativeHash = "d$sha", dhash = "",
        status = status, inferredKind = null, qualityFlags = "", mime = "image/jpeg", bytes = 1000,
        originalFile = "", derivativeFile = "", width = 1, height = 1, createdAt = 0,
    )

    private fun observation(id: String, evidenceId: String, key: String, value: String) =
        ObservationEntity(id, job.id, evidenceId, "run", key, "serial_number", value, "visible", null)

    @Test
    fun `extracted identifiers map only to fields of the slot role`() {
        val failedPlate = FERGUSON_COMPRESSOR.requirements.first { it.id == "failed.plate_photo" }
        assertEquals(listOf("failed.serial_number"), fieldKeysForExtraction(FERGUSON_COMPRESSOR, failedPlate, "serial_number"))
        val invoice = FERGUSON_COMPRESSOR.requirements.first { it.id == "invoice_document" }
        assertEquals(listOf("invoice_number"), fieldKeysForExtraction(FERGUSON_COMPRESSOR, invoice, "invoice_number"))
        assertEquals(emptyList<String>(), fieldKeysForExtraction(FERGUSON_COMPRESSOR, invoice, "serial_number"))
        val brazed = ARRCO_DISTRIBUTOR_COMPRESSOR.requirements.first { it.id == "arrco.failed_brazed" }
        assertEquals(listOf("failed.model_number"), fieldKeysForExtraction(ARRCO_DISTRIBUTOR_COMPRESSOR, brazed, "model_number"))
    }

    @Test
    fun `same file in two slots is flagged from stored rows`() {
        val input = buildReconcileInput(
            job, FERGUSON_COMPRESSOR,
            listOf(evidence("e1", "failed.plate_photo", "failed", "aa"), evidence("e2", "replacement.plate_photo", "replacement", "aa")),
            emptyList(), emptyList(), emptyList(), "2026-11-30",
        )
        assertTrue(reconcile(input).findings.any { it.ruleId == "R03" })
    }

    @Test
    fun `candidates from superseded evidence are ignored and confirmed values pass through`() {
        val input = buildReconcileInput(
            job, FERGUSON_COMPRESSOR,
            listOf(
                evidence("old", "failed.plate_photo", "failed", "aa", status = EVIDENCE_SUPERSEDED),
                evidence("e1", "failed.plate_photo", "failed", "bb"),
                evidence("e2", "replacement.plate_photo", "replacement", "cc"),
            ),
            listOf(FieldEntity(job.id, "repair_date", "2026-11-20", "u", 1, false)),
            listOf(
                observation("o1", "old", "failed.serial_number", "SAME123"),
                observation("o2", "e2", "replacement.serial_number", "SAME123"),
            ),
            emptyList(),
            "2026-11-30",
        )
        val result = reconcile(input)
        assertFalse(result.findings.any { it.messageKey == "candidate_identifier_match" })
        assertEquals("2026-12-20", result.dueDate)
        assertEquals(3, result.revision)
    }
}
