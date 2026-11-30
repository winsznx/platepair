package app.platepair.domain

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

@Serializable
internal data class FixtureExpect(
    val readiness: String? = null,
    val mustInclude: List<String> = emptyList(),
    val mustExclude: List<String> = emptyList(),
    val dueDate: String? = null,
)

@Serializable
internal data class Fixture(
    val name: String,
    val profileId: String,
    val today: String,
    val revision: Int? = null,
    val reviewedRevision: Int? = null,
    val evidence: List<EvidenceRecord>,
    val fields: List<FieldRecord>,
    val expect: FixtureExpect,
)

@Serializable
internal data class FixtureFile(val schemaVersion: Int, val fixtures: List<Fixture>)

internal object Fixtures {
    private val json = Json { ignoreUnknownKeys = false }

    val file: File = File(
        System.getProperty("platepair.fixtures")
            ?: error("platepair.fixtures system property is not set; run through Gradle"),
    )

    val all: List<Fixture> by lazy { json.decodeFromString(FixtureFile.serializer(), file.readText()).fixtures }

    fun run(f: Fixture, resolutions: List<ResolutionRecord> = emptyList()): ReconcileResult {
        val profile = findProfile(f.profileId) ?: error("Unknown profile ${f.profileId}")
        return reconcile(
            ReconcileInput(
                jobId = "job-${f.name}",
                revision = f.revision ?: 1,
                reviewedRevision = f.reviewedRevision,
                profile = profile,
                evidence = f.evidence,
                fields = f.fields,
                resolutions = resolutions,
                today = f.today,
            ),
        )
    }
}

class ReconcileFixturesTest {
    private fun tags(result: ReconcileResult) = result.findings.map { "${it.ruleId}:${it.messageKey}" }

    @Test
    fun `shared fixture file is present and non-empty`() {
        assertTrue("Missing ${Fixtures.file}", Fixtures.file.isFile)
        assertTrue(Fixtures.all.isNotEmpty())
    }

    @Test
    fun `every golden fixture matches its expectations`() {
        val failures = mutableListOf<String>()
        for (f in Fixtures.all) {
            val result = Fixtures.run(f)
            val found = tags(result)
            f.expect.readiness?.let { if (result.readiness.wireName != it) failures += "${f.name}: readiness ${result.readiness.wireName} != $it" }
            for (t in f.expect.mustInclude) if (t !in found) failures += "${f.name}: missing $t in $found"
            for (t in f.expect.mustExclude) {
                if (found.any { it == t || it.startsWith("$t:") }) failures += "${f.name}: unexpected $t in $found"
            }
            f.expect.dueDate?.let { if (result.dueDate != it) failures += "${f.name}: dueDate ${result.dueDate} != $it" }
            for (finding in result.findings) {
                val message = findingMessage(finding)
                if (message.contains("undefined") || message.contains('{') || message.contains('}')) {
                    failures += "${f.name}: bad message '$message'"
                }
            }
        }
        assertTrue(failures.joinToString("\n"), failures.isEmpty())
    }

    @Test
    fun `engine is deterministic and ids are independent of input ordering`() {
        val fixture = Fixtures.all.first { it.name == "ferguson_candidate_serial_match" }
        assertEquals(Fixtures.run(fixture), Fixtures.run(fixture))
        val reversed = fixture.copy(evidence = fixture.evidence.reversed(), fields = fixture.fields.reversed())
        assertEquals(
            Fixtures.run(fixture).findings.map { it.id }.sorted(),
            Fixtures.run(reversed).findings.map { it.id }.sorted(),
        )
    }

    @Test
    fun `documented resolution clears a review finding but not a blocking one`() {
        val fixture = Fixtures.all.first { it.name == "ferguson_candidate_serial_match" }
        val first = Fixtures.run(fixture)
        val review = first.findings.first { it.ruleId == "R05" }
        val blocker = first.findings.first { it.ruleId == "R01" }
        val resolved = Fixtures.run(
            fixture,
            listOf(
                ResolutionRecord(review.id, "confirmed_distinct", "Checked plates", "u1", "2026-11-30T00:00:00.000Z"),
                ResolutionRecord(blocker.id, "acknowledged", "ignore", "u1", "2026-11-30T00:00:00.000Z"),
            ),
        )
        assertEquals("resolved", resolved.findings.first { it.id == review.id }.status)
        assertEquals("open", resolved.findings.first { it.id == blocker.id }.status)
        assertNotNull(resolved.findings.first { it.id == review.id }.resolution)
    }
}
