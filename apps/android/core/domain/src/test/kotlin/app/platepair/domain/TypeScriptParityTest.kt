package app.platepair.domain

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Compares the Kotlin engine against output recorded from packages/domain (TypeScript) for the shared fixtures:
 * finding IDs, order, severity, messages, readiness and counts must be identical so both clients agree.
 * Regenerate src/test/resources/ts-reference-output.json whenever packages/domain changes.
 */
class TypeScriptParityTest {
    private val reference: JsonObject by lazy {
        val text = javaClass.getResource("/ts-reference-output.json")!!.readText()
        Json.parseToJsonElement(text).jsonObject
    }

    private fun JsonElement.str(): String? = if (this is JsonNull) null else jsonPrimitive.content

    @Test
    fun `reconcile output is identical to the TypeScript engine for every fixture`() {
        val byName = Fixtures.all.associateBy { it.name }
        val expected = reference.getValue("reconcile").jsonArray
        assertEquals(Fixtures.all.size, expected.size)
        for (entry in expected) {
            val e = entry.jsonObject
            val name = e.getValue("name").str()!!
            val result = Fixtures.run(byName.getValue(name))
            assertEquals("$name readiness", e.getValue("readiness").str(), result.readiness.wireName)
            assertEquals("$name openBlocking", e.getValue("openBlocking").jsonPrimitive.int, result.openBlocking)
            assertEquals("$name openReview", e.getValue("openReview").jsonPrimitive.int, result.openReview)
            assertEquals("$name advisories", e.getValue("advisories").jsonPrimitive.int, result.advisories)
            assertEquals("$name dueDate", e.getValue("dueDate").str(), result.dueDate)
            val expectedFindings = e.getValue("findings").jsonArray.map { it.jsonObject }
            val actual = result.findings.map {
                listOf(it.id, it.ruleId, severityWire(it.severity), it.messageKey, it.requirementId, findingMessage(it), it.action.label)
            }
            val wanted = expectedFindings.map { f ->
                listOf("id", "ruleId", "severity", "messageKey", "requirementId", "message", "actionLabel").map { f.getValue(it).str() }
            }
            assertEquals("$name findings", wanted, actual)
        }
    }

    @Test
    fun `canonical json and finding id match the TypeScript implementation`() {
        val canon = reference.getValue("canon").jsonObject
        val sample = buildJsonObject {
            put("b", buildJsonArray { add(JsonPrimitive(1)); add(JsonNull); add(JsonPrimitive("x\"\n\u0001é")) })
            put("a", buildJsonObject { put("z", true); put("y", "ü") })
            put("ev", buildJsonArray { add(JsonNull) })
        }
        assertEquals(canon.getValue("sample").str(), canonicalJson(sample))
        val subjects = buildJsonObject {
            put("pair", buildJsonArray { add(JsonPrimitive("b")); add(JsonPrimitive("a")) })
            put("reqs", buildJsonArray { add(JsonPrimitive("x")) })
        }
        assertEquals(canon.getValue("id").str(), findingId("job-1", "p@1", "R03", subjects))
    }

    @Test
    fun `extraction prompt is identical to the TypeScript prompt`() {
        val prompts = reference.getValue("prompts").jsonObject
        assertEquals(prompts.getValue("ferguson_failed_plate").str(), buildExtractionPrompt("Failed compressor rating plate"))
    }

    @Test
    fun `extraction parsing matches the TypeScript validator`() {
        for (case in reference.getValue("parse").jsonArray.map { it.jsonObject }) {
            val input = case.getValue("input").str()!!
            assertEquals("parse of $input", case.getValue("result"), parseExtraction(input).toJson())
        }
    }

    private fun severityWire(severity: Severity) = severity.name.lowercase()

    private fun ParseResult.toJson(): JsonElement = when (this) {
        is ParseResult.Error -> buildJsonObject { put("ok", false); put("error", error) }
        is ParseResult.Ok -> buildJsonObject {
            put("ok", true)
            put("status", status.name.lowercase())
            put("value", buildJsonObject {
                put("kind", value.kind)
                put("fields", JsonArray(value.fields.map { f ->
                    buildJsonObject {
                        put("key", f.key)
                        put("raw", f.raw?.let(::JsonPrimitive) ?: JsonNull)
                        put("state", f.state)
                        put("visibleText", f.visibleText?.let(::JsonPrimitive) ?: JsonNull)
                    }
                }))
                put("qualityFlags", JsonArray(value.qualityFlags.map(::JsonPrimitive)))
                put("notes", JsonArray(value.notes.map(::JsonPrimitive)))
            })
            put("dropped", dropped)
        }
    }
}
