package app.platepair.android

import app.platepair.android.data.MIGRATION_1_2_STATEMENTS
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Keeps the hand-written v1 to v2 migration in sync with the schema Room exports for v2. */
class MigrationSqlTest {
    @Test
    fun `new tables and indices match the exported v2 schema`() {
        val schema = File("schemas/app.platepair.android.data.PlatePairDatabase/2.json")
        assertTrue("Run from the app module so the exported schema is found", schema.isFile)
        val entities = Json.parseToJsonElement(schema.readText()).jsonObject.getValue("database").jsonObject.getValue("entities").jsonArray
        for (entity in entities.map { it.jsonObject }) {
            val table = entity.getValue("tableName").jsonPrimitive.content
            if (table !in setOf("workspaces", "outbox", "office_reviews")) continue
            val create = entity.getValue("createSql").jsonPrimitive.content.replace("\${TABLE_NAME}", table)
            assertTrue("Missing: $create", create in MIGRATION_1_2_STATEMENTS)
            entity["indices"]?.jsonArray?.forEach { index ->
                val sql = index.jsonObject.getValue("createSql").jsonPrimitive.content.replace("\${TABLE_NAME}", table)
                assertTrue("Missing: $sql", sql in MIGRATION_1_2_STATEMENTS)
            }
        }
    }
}
