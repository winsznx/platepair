package app.platepair.android.ai

import com.google.firebase.ai.annotations.Generable
import com.google.firebase.ai.annotations.Guide
import kotlinx.serialization.Serializable

/**
 * Structured output contract for one evidence image. Mirrors EXTRACTION_JSON_SCHEMA in packages/domain.
 * Hybrid and on-device inference require a KSP-generated schema; the raw JSON text is still validated
 * by [app.platepair.domain.parseExtraction] before anything is stored.
 */
@Serializable
@Generable(description = "Visible equipment or document information read from one evidence image")
data class EvidenceExtractionOutput(
    @Guide(
        description = "Label or document kind",
        enumValues = [
            "unit_plate", "compressor_plate", "component_photo", "invoice", "contactor_capacitor",
            "capacitor_top", "installation_photo", "other", "unknown",
        ],
    )
    val kind: String,
    @Guide(description = "Visible fields", maxItems = 16)
    val fields: List<ExtractedFieldOutput>,
    @Guide(description = "Image quality problems: glare, blur, cropped, low_light, occluded or unknown", maxItems = 6)
    val qualityFlags: List<String>,
    @Guide(description = "Short visible supporting notes", maxItems = 3)
    val notes: List<String>? = null,
) {
    companion object
}

@Serializable
@Generable(description = "One field read from the evidence")
data class ExtractedFieldOutput(
    @Guide(
        description = "Field key",
        enumValues = [
            "manufacturer", "model_number", "serial_number", "part_number", "invoice_number",
            "purchase_order", "repair_date", "install_date", "failure_date", "line_description",
        ],
    )
    val key: String,
    @Guide(description = "Exact visible characters, or empty when not readable with certainty")
    val raw: String,
    @Guide(description = "Read state", enumValues = ["visible", "unreadable", "ambiguous", "not_visible"])
    val state: String,
    @Guide(description = "Short visible supporting text")
    val visibleText: String? = null,
) {
    companion object
}
