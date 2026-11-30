package app.platepair.android.export

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import androidx.core.graphics.withRotation
import app.platepair.android.ai.ExecutionLocation
import app.platepair.android.ai.displayLabel
import app.platepair.android.data.EvidenceEntity
import app.platepair.android.data.JobSnapshot
import app.platepair.domain.RequirementKind
import app.platepair.domain.findingMessage
import app.platepair.domain.severityLabel
import app.platepair.domain.sha256Hex
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.time.Instant
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

data class ExportedPacket(val zip: File, val fileName: String, val draft: Boolean, val entries: Int)

const val PACKET_DISCLAIMER =
    "PlatePair checks that evidence is complete and consistent. It does not decide coverage. The issuer reviews every claim."

/** Builds a local packet: PDF summary, JSON record, evidence derivatives and a SHA-256 manifest, zipped. */
class PacketExporter(private val context: Context) {
    private val json = Json { prettyPrint = true }

    fun exportDir(): File = File(context.cacheDir, "exports").apply { mkdirs() }

    suspend fun export(snapshot: JobSnapshot): ExportedPacket = withContext(Dispatchers.IO) {
        val draft = !snapshot.isReviewed
        val generatedAt = Instant.now().toString()
        val entries = LinkedHashMap<String, ByteArray>()

        val evidenceNames = evidenceEntryNames(snapshot)
        for ((evidence, name) in evidenceNames) entries[name] = File(evidence.derivativeFile).readBytes()
        entries["packet.json"] = json.encodeToString(JsonObject.serializer(), packetJson(snapshot, draft, generatedAt, evidenceNames)).toByteArray()
        entries["packet.pdf"] = PacketPdf(snapshot, draft, generatedAt, evidenceNames).render()

        val manifest = buildJsonObject {
            put("generatedAt", generatedAt)
            put("jobId", snapshot.job.id)
            put("revision", snapshot.job.revision)
            put("status", if (draft) "draft" else "reviewed")
            put("files", buildJsonArray {
                entries.forEach { (name, bytes) ->
                    add(buildJsonObject {
                        put("path", name)
                        put("bytes", bytes.size)
                        put("sha256", sha256Hex(bytes))
                    })
                }
            })
        }
        entries["manifest.json"] = json.encodeToString(JsonObject.serializer(), manifest).toByteArray()

        val safeRef = snapshot.job.reference.replace(Regex("[^A-Za-z0-9_-]+"), "-").trim('-').ifEmpty { "job" }.take(40)
        val fileName = "platepair-$safeRef-r${snapshot.job.revision}${if (draft) "-draft" else ""}.zip"
        val target = File(exportDir(), fileName)
        val temp = File.createTempFile(".packet", ".tmp", exportDir())
        ZipOutputStream(temp.outputStream()).use { zip ->
            entries.forEach { (name, bytes) ->
                zip.putNextEntry(ZipEntry(name))
                zip.write(bytes)
                zip.closeEntry()
            }
        }
        Files.move(temp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        ExportedPacket(target, fileName, draft, entries.size)
    }

    private fun evidenceEntryNames(snapshot: JobSnapshot): List<Pair<EvidenceEntity, String>> {
        val counters = HashMap<String, Int>()
        return snapshot.profile.requirements.flatMap { req ->
            snapshot.activeEvidence.filter { it.requirementId == req.id }.map { e ->
                val n = counters.merge(req.id, 1, Int::plus)!!
                val base = req.portalFileName ?: req.id.replace('.', '-')
                e to "evidence/$base${if (n > 1) "-$n" else ""}.jpg"
            }
        }
    }

    private fun packetJson(
        snapshot: JobSnapshot,
        draft: Boolean,
        generatedAt: String,
        evidenceFiles: List<Pair<EvidenceEntity, String>>,
    ): JsonObject {
        val fieldsByKey = snapshot.fields.associateBy { it.key }
        val result = snapshot.result
        return buildJsonObject {
            put("schemaVersion", 1)
            put("generatedAt", generatedAt)
            put("status", if (draft) "draft" else "reviewed")
            put("disclaimer", PACKET_DISCLAIMER)
            put("job", buildJsonObject {
                put("id", snapshot.job.id)
                put("reference", snapshot.job.reference)
                put("revision", snapshot.job.revision)
                put("reviewedRevision", snapshot.job.reviewedRevision?.let(::JsonPrimitive) ?: JsonNull)
            })
            put("profile", buildJsonObject {
                put("id", snapshot.profile.id)
                put("issuer", snapshot.profile.issuer)
                put("label", snapshot.profile.label)
                put("sources", JsonArray(snapshot.profile.sourceRefs.map { s ->
                    buildJsonObject { put("title", s.title); put("url", s.url); put("checkedAt", s.checkedAt) }
                }))
            })
            put("readiness", result.readiness.wireName)
            put("estimatedDueDate", result.dueDate?.let(::JsonPrimitive) ?: JsonNull)
            put("fields", JsonArray(snapshot.profile.requirements
                .filter { it.kind == RequirementKind.FIELD || it.kind == RequirementKind.ATTESTATION }
                .map { req ->
                    val stored = fieldsByKey[req.key]
                    buildJsonObject {
                        put("key", req.key)
                        put("label", req.label)
                        put("requiredness", req.requiredness.name.lowercase())
                        put("value", stored?.confirmedValue?.let(::JsonPrimitive) ?: JsonNull)
                        put("notApplicable", stored?.notApplicable == true)
                        put("restricted", req.privacy == "restricted")
                    }
                }))
            put("evidence", JsonArray(evidenceFiles.map { (e, path) ->
                buildJsonObject {
                    put("id", e.id)
                    put("requirementId", e.requirementId)
                    put("file", path)
                    put("originalSha256", e.sha256)
                    put("derivativeSha256", e.derivativeHash)
                    put("originalMime", e.mime)
                    put("originalBytes", e.bytes)
                    put("inferredKind", e.inferredKind?.let(::JsonPrimitive) ?: JsonNull)
                }
            }))
            put("findings", JsonArray(result.findings.map { f ->
                buildJsonObject {
                    put("id", f.id)
                    put("ruleId", f.ruleId)
                    put("severity", f.severity.name.lowercase())
                    put("status", f.status)
                    put("message", findingMessage(f))
                    put("action", f.action.label)
                    f.resolution?.let { r -> put("resolution", buildJsonObject { put("type", r.resolutionType); put("note", r.note) }) }
                }
            }))
            put("reads", JsonArray(snapshot.runs.map { run ->
                buildJsonObject {
                    put("evidenceId", run.evidenceId)
                    put("route", run.route)
                    put("status", run.status)
                    put("executionLocation", run.executionLocation?.let(::JsonPrimitive) ?: JsonNull)
                    put("promptVersion", run.promptVersion)
                    put("finishedAt", Instant.ofEpochMilli(run.finishedAt).toString())
                }
            }))
        }
    }
}

/** Letter-size PDF summary drawn with android.graphics.pdf.PdfDocument. */
private class PacketPdf(
    private val snapshot: JobSnapshot,
    private val draft: Boolean,
    private val generatedAt: String,
    private val evidence: List<Pair<EvidenceEntity, String>>,
) {
    private val pageWidth = 612
    private val pageHeight = 792
    private val margin = 48f
    private val document = PdfDocument()
    private var page: PdfDocument.Page? = null
    private var y = margin
    private var pageNumber = 0

    private val title = Paint().apply { color = INK; textSize = 18f; typeface = Typeface.DEFAULT_BOLD; isAntiAlias = true }
    private val heading = Paint().apply { color = TEAL; textSize = 13f; typeface = Typeface.DEFAULT_BOLD; isAntiAlias = true }
    private val body = Paint().apply { color = INK; textSize = 10f; isAntiAlias = true }
    private val muted = Paint().apply { color = Color.rgb(80, 96, 96); textSize = 9f; isAntiAlias = true }
    private val watermark = Paint().apply {
        color = Color.argb(48, 0xB4, 0x23, 0x18); textSize = 120f; typeface = Typeface.DEFAULT_BOLD; isAntiAlias = true
        textAlign = Paint.Align.CENTER
    }

    fun render(): ByteArray {
        newPage()
        text(snapshot.profile.label, title, 24f)
        text("Job ${snapshot.job.reference}  |  revision ${snapshot.job.revision}  |  generated $generatedAt", muted)
        text(if (draft) "Status: DRAFT. Not marked reviewed for this revision." else "Status: reviewed at revision ${snapshot.job.reviewedRevision}", body)
        text("Readiness: ${snapshot.result.readiness.wireName.replace('_', ' ')}", body)
        snapshot.result.dueDate?.let { text("Estimated filing date: $it", body) }
        wrap(PACKET_DISCLAIMER, muted)

        section("Fields")
        val stored = snapshot.fields.associateBy { it.key }
        snapshot.profile.requirements.filter { it.kind == RequirementKind.FIELD || it.kind == RequirementKind.ATTESTATION }.forEach { req ->
            val field = stored[req.key]
            val value = when {
                field?.notApplicable == true -> "Not applicable"
                field?.confirmedValue != null -> field.confirmedValue
                else -> "Not confirmed"
            }
            wrap("${req.label}: $value", body)
        }

        section("Findings")
        if (snapshot.result.findings.isEmpty()) text("No findings.", body)
        snapshot.result.findings.forEach { f ->
            val status = if (f.status == "resolved") " (resolved)" else ""
            wrap("${severityLabel(f.severity)}$status: ${findingMessage(f)} Next step: ${f.action.label}.", body)
        }

        section("Reads")
        if (snapshot.runs.isEmpty()) text("No AI reads were run for this job.", body)
        snapshot.runs.sortedBy { it.finishedAt }.forEach { run ->
            val location = run.executionLocation?.let { runCatching { ExecutionLocation.valueOf(it) }.getOrNull() }
            wrap("${run.status.replace('_', ' ')}: ${location?.displayLabel() ?: "No response"} (${run.promptVersion})", muted)
        }

        section("Evidence")
        val labels = snapshot.profile.requirements.associate { it.id to it.label }
        evidence.forEach { (e, name) ->
            ensure(240f)
            text("${labels[e.requirementId] ?: e.requirementId}  ($name)", body)
            text("SHA-256 ${e.sha256}", muted)
            drawImage(File(e.derivativeFile))
        }

        finishPage()
        val out = ByteArrayOutputStream()
        document.writeTo(out)
        document.close()
        return out.toByteArray()
    }

    private fun newPage() {
        pageNumber++
        val p = document.startPage(PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNumber).create())
        if (draft) {
            p.canvas.withRotation(-35f, pageWidth / 2f, pageHeight / 2f) {
                drawText("DRAFT", pageWidth / 2f, pageHeight / 2f, watermark)
            }
        }
        page = p
        y = margin
    }

    private fun finishPage() {
        page?.let {
            it.canvas.drawText("PlatePair packet  |  page $pageNumber", margin, pageHeight - 24f, muted)
            document.finishPage(it)
        }
        page = null
    }

    private fun ensure(height: Float) {
        if (y + height > pageHeight - margin) {
            finishPage()
            newPage()
        }
    }

    private fun section(name: String) {
        ensure(40f)
        y += 10f
        text(name, heading, 18f)
    }

    private fun text(value: String, paint: Paint, lineHeight: Float = paint.textSize + 5f) {
        ensure(lineHeight)
        y += lineHeight
        page!!.canvas.drawText(value, margin, y, paint)
    }

    private fun wrap(value: String, paint: Paint) {
        val maxWidth = pageWidth - margin * 2
        var line = StringBuilder()
        for (word in value.split(' ')) {
            val candidate = if (line.isEmpty()) word else "$line $word"
            if (paint.measureText(candidate) > maxWidth && line.isNotEmpty()) {
                text(line.toString(), paint)
                line = StringBuilder(word)
            } else {
                line = StringBuilder(candidate)
            }
        }
        if (line.isNotEmpty()) text(line.toString(), paint)
    }

    private fun drawImage(file: File) {
        val bitmap: Bitmap = BitmapFactory.decodeFile(file.absolutePath, BitmapFactory.Options().apply { inSampleSize = 4 }) ?: return
        val maxW = pageWidth - margin * 2
        val maxH = 200f
        val scale = minOf(maxW / bitmap.width, maxH / bitmap.height)
        val w = (bitmap.width * scale).toInt()
        val h = (bitmap.height * scale).toInt()
        ensure(h + 8f)
        y += 6f
        page!!.canvas.drawBitmap(bitmap, null, Rect(margin.toInt(), y.toInt(), margin.toInt() + w, y.toInt() + h), null)
        y += h + 4f
        bitmap.recycle()
    }

    private companion object {
        val INK = Color.rgb(0x14, 0x2B, 0x2B)
        val TEAL = Color.rgb(0x14, 0x69, 0x5D)
    }
}
