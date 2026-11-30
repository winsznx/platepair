package app.platepair.android.ai

import android.graphics.Bitmap
import app.platepair.domain.ParseResult
import app.platepair.domain.buildExtractionPrompt
import app.platepair.domain.parseExtraction
import com.google.firebase.Firebase
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.InferenceSource
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.OnDeviceExtension
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.FirebaseAIException
import com.google.firebase.ai.type.FirebaseAIOnDeviceNotAvailableException
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import kotlin.coroutines.cancellation.CancellationException

/** Android hybrid inference has no default cloud model, so it is always named explicitly. */
const val CLOUD_MODEL_NAME = "gemini-3.5-flash-lite"

/** On-device guidance: keep generated output short. */
private const val MAX_OUTPUT_TOKENS = 256

sealed interface ExtractionOutcome {
    val route: InferenceRoute

    data class Success(
        override val route: InferenceRoute,
        val location: ExecutionLocation,
        val parse: ParseResult.Ok,
    ) : ExtractionOutcome

    data class InvalidOutput(
        override val route: InferenceRoute,
        val location: ExecutionLocation,
        val error: String,
    ) : ExtractionOutcome

    /** Local AI could not run this request. Nothing was sent to the cloud. */
    data class OnDeviceUnavailable(override val route: InferenceRoute, val detail: String) : ExtractionOutcome

    data class Failed(override val route: InferenceRoute, val detail: String) : ExtractionOutcome
}

/**
 * Runs one extraction through Firebase AI Logic. Exactly one Bitmap per request.
 * Errors are reported as-is: a request is never retried on a broader route than the one it was given.
 */
class ExtractionService {
    private val models = HashMap<InferenceRoute, GenerativeModel>()

    private fun modelFor(route: InferenceRoute): GenerativeModel = synchronized(models) {
        models.getOrPut(route) {
            Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = CLOUD_MODEL_NAME,
                generationConfig = generationConfig {
                    temperature = 0f
                    maxOutputTokens = MAX_OUTPUT_TOKENS
                },
                onDeviceConfig = OnDeviceConfig(
                    mode = route.inferenceMode(),
                    maxOutputTokens = MAX_OUTPUT_TOKENS,
                    temperature = 0f,
                ),
            )
        }
    }

    /** Status and download hooks for the on-device model. Uses the local-only model so no cloud model is involved. */
    fun onDeviceExtension(): OnDeviceExtension? = modelFor(InferenceRoute.ON_DEVICE_ONLY).onDeviceExtension

    suspend fun extract(route: InferenceRoute, bitmap: Bitmap, slotLabel: String): ExtractionOutcome {
        val prompt = content {
            image(bitmap)
            text(buildExtractionPrompt(slotLabel))
        }
        return try {
            val response = modelFor(route).generateObject(EvidenceExtractionOutput.firebaseAISchema(), prompt)
            val location = executionLocation(response.response.inferenceSource)
            val text = response.response.text
                ?: return ExtractionOutcome.InvalidOutput(route, location, "empty_response")
            when (val parsed = parseExtraction(text)) {
                is ParseResult.Ok -> ExtractionOutcome.Success(route, location, parsed)
                is ParseResult.Error -> ExtractionOutcome.InvalidOutput(route, location, parsed.error)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: FirebaseAIOnDeviceNotAvailableException) {
            ExtractionOutcome.OnDeviceUnavailable(route, e.message ?: "On-device model is not available")
        } catch (e: FirebaseAIException) {
            if (route == InferenceRoute.ON_DEVICE_ONLY) {
                ExtractionOutcome.OnDeviceUnavailable(route, e.message ?: e.javaClass.simpleName)
            } else {
                ExtractionOutcome.Failed(route, e.message ?: e.javaClass.simpleName)
            }
        } catch (e: kotlinx.serialization.SerializationException) {
            ExtractionOutcome.Failed(route, "Response could not be decoded: ${e.message}")
        } catch (e: IllegalStateException) {
            ExtractionOutcome.Failed(route, e.message ?: e.javaClass.simpleName)
        }
    }

    private fun executionLocation(source: InferenceSource?): ExecutionLocation = when (source) {
        InferenceSource.ON_DEVICE -> ExecutionLocation.ON_DEVICE
        InferenceSource.IN_CLOUD -> ExecutionLocation.IN_CLOUD
        else -> ExecutionLocation.UNVERIFIED
    }
}

internal fun InferenceRoute.inferenceMode(): InferenceMode = when (this) {
    InferenceRoute.ON_DEVICE_ONLY -> InferenceMode.ONLY_ON_DEVICE
    InferenceRoute.ON_DEVICE_WITH_CONSENTED_CLOUD_FALLBACK -> InferenceMode.PREFER_ON_DEVICE
    InferenceRoute.CLOUD_SECOND_OPINION -> InferenceMode.ONLY_IN_CLOUD
}
