package app.platepair.android

import app.platepair.android.sync.DECISION_APPROVED
import app.platepair.android.sync.DECISION_CHANGES_REQUESTED
import app.platepair.android.sync.DecisionApplication
import app.platepair.android.sync.SharedReview
import app.platepair.android.sync.decideApplication
import app.platepair.android.sync.inviteTokenFrom
import app.platepair.android.sync.parseSharedReview
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RemoteDecisionTest {
    private fun review(decision: String = DECISION_APPROVED, revision: Int = 4) =
        SharedReview(decision, "Check the plate", listOf("failed.serial_number"), "reviewer", revision, "h".repeat(64))

    @Test
    fun `decision applies only to the exact local revision`() {
        assertEquals(DecisionApplication.APPLY, decideApplication(review(revision = 4), localRevision = 4, alreadyApplied = false))
        assertEquals(DecisionApplication.APPLY, decideApplication(review(DECISION_CHANGES_REQUESTED, 4), 4, false))
        assertEquals(DecisionApplication.STALE, decideApplication(review(revision = 3), localRevision = 4, alreadyApplied = false))
        assertEquals(DecisionApplication.STALE, decideApplication(review(revision = 5), localRevision = 4, alreadyApplied = false))
    }

    @Test
    fun `missing, unknown, duplicate or unmatched decisions do nothing`() {
        assertEquals(DecisionApplication.NONE, decideApplication(null, 4, false))
        assertEquals(DecisionApplication.NONE, decideApplication(review(), null, false))
        assertEquals(DecisionApplication.NONE, decideApplication(review(), 4, alreadyApplied = true))
        assertEquals(DecisionApplication.NONE, decideApplication(review(decision = "submitted"), 4, false))
    }

    @Test
    fun `review map from Firestore is parsed defensively and field keys are decoded`() {
        val parsed = parseSharedReview(
            mapOf(
                "decision" to "changes_requested",
                "comments" to "Retake the replacement plate",
                "requestedFieldKeys" to listOf("replacement__serial_number", 7),
                "reviewedBy" to "r1",
                "revision" to 3L,
                "snapshotHash" to "x",
            ),
        )!!
        assertEquals(DECISION_CHANGES_REQUESTED, parsed.decision)
        assertEquals(3, parsed.revision)
        assertEquals(listOf("replacement.serial_number"), parsed.requestedFieldKeys)
        assertEquals("shared:job-1:3", parsed.localId("job-1"))
        assertNull(parseSharedReview(null))
        assertNull(parseSharedReview(mapOf("decision" to "approved")))
        assertNull(parseSharedReview("approved"))
    }

    @Test
    fun `invitation token is taken from the link fragment`() {
        assertEquals("abc_DEF-123", inviteTokenFrom(" https://platepair.app/join#abc_DEF-123 "))
        assertEquals("abc", inviteTokenFrom("abc"))
        assertEquals("", inviteTokenFrom("https://platepair.app/join#"))
    }
}
