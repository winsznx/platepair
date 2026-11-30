package app.platepair.android

import app.platepair.android.ai.InferenceRoute
import app.platepair.android.ai.InferenceRouting
import app.platepair.android.ai.RouteDecision
import app.platepair.android.ai.inferenceMode
import com.google.firebase.ai.InferenceMode
import org.junit.Assert.assertEquals
import org.junit.Test

class InferenceRoutingTest {
    private val hash = "a".repeat(64)

    @Test
    fun `evidence without consent is local only`() {
        assertEquals(RouteDecision.Run(InferenceRoute.ON_DEVICE_ONLY), InferenceRouting.decide(hash, emptySet(), secondOpinion = false))
        assertEquals(InferenceMode.ONLY_ON_DEVICE, InferenceRoute.ON_DEVICE_ONLY.inferenceMode())
    }

    @Test
    fun `consent for a different hash does not apply`() {
        assertEquals(
            RouteDecision.Run(InferenceRoute.ON_DEVICE_ONLY),
            InferenceRouting.decide(hash, setOf("b".repeat(64)), secondOpinion = false),
        )
    }

    @Test
    fun `consent for this exact hash allows cloud fallback`() {
        assertEquals(
            RouteDecision.Run(InferenceRoute.ON_DEVICE_WITH_CONSENTED_CLOUD_FALLBACK),
            InferenceRouting.decide(hash, setOf(hash), secondOpinion = false),
        )
        assertEquals(InferenceMode.PREFER_ON_DEVICE, InferenceRoute.ON_DEVICE_WITH_CONSENTED_CLOUD_FALLBACK.inferenceMode())
    }

    @Test
    fun `second opinion asks for consent first and then runs only in cloud`() {
        assertEquals(RouteDecision.NeedsCloudConsent, InferenceRouting.decide(hash, emptySet(), secondOpinion = true))
        assertEquals(RouteDecision.Run(InferenceRoute.CLOUD_SECOND_OPINION), InferenceRouting.decide(hash, setOf(hash), secondOpinion = true))
        assertEquals(InferenceMode.ONLY_IN_CLOUD, InferenceRoute.CLOUD_SECOND_OPINION.inferenceMode())
    }

    @Test
    fun `an empty hash never matches consent`() {
        assertEquals(RouteDecision.Run(InferenceRoute.ON_DEVICE_ONLY), InferenceRouting.decide("", setOf(""), secondOpinion = false))
    }
}
