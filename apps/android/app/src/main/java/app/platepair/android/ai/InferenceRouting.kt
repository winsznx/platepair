package app.platepair.android.ai

/**
 * Where one extraction request may run. Evidence is restricted by default, so the only way a request
 * reaches the cloud is a per-content-hash consent or an explicit second opinion request.
 */
enum class InferenceRoute {
    /** No consent on file for this content hash. Never leaves the device. */
    ON_DEVICE_ONLY,

    /** The user allowed cloud processing for this exact content hash if local AI is unavailable. */
    ON_DEVICE_WITH_CONSENTED_CLOUD_FALLBACK,

    /** The user explicitly asked for a cloud second opinion and has consent on file for this content hash. */
    CLOUD_SECOND_OPINION,
}

sealed interface RouteDecision {
    data class Run(val route: InferenceRoute) : RouteDecision

    /** Cloud was requested but this content hash has no consent; ask before sending anything. */
    data object NeedsCloudConsent : RouteDecision
}

object InferenceRouting {
    fun decide(contentHash: String, cloudConsentedHashes: Set<String>, secondOpinion: Boolean): RouteDecision {
        val consented = contentHash.isNotEmpty() && contentHash in cloudConsentedHashes
        return when {
            secondOpinion && consented -> RouteDecision.Run(InferenceRoute.CLOUD_SECOND_OPINION)
            secondOpinion -> RouteDecision.NeedsCloudConsent
            consented -> RouteDecision.Run(InferenceRoute.ON_DEVICE_WITH_CONSENTED_CLOUD_FALLBACK)
            else -> RouteDecision.Run(InferenceRoute.ON_DEVICE_ONLY)
        }
    }
}

/** What the SDK reported about where a response was produced. Never derived from network state. */
enum class ExecutionLocation { ON_DEVICE, IN_CLOUD, UNVERIFIED }

fun ExecutionLocation.displayLabel(): String = when (this) {
    ExecutionLocation.ON_DEVICE -> "Read on this device"
    ExecutionLocation.IN_CLOUD -> "Read in the cloud"
    ExecutionLocation.UNVERIFIED -> "Execution location could not be verified"
}
