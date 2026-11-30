package app.platepair.android.sync

const val DECISION_APPROVED = "approved"
const val DECISION_CHANGES_REQUESTED = "changes_requested"

/** The office reviewer's decision as stored in workspaces/{wid}/jobs/{jid}.review. */
data class SharedReview(
    val decision: String,
    val comments: String,
    val requestedFieldKeys: List<String>,
    val reviewedBy: String,
    val revision: Int,
    val snapshotHash: String,
) {
    /** Local key that makes applying the same decision idempotent. */
    fun localId(jobId: String): String = "shared:$jobId:$revision"
}

enum class DecisionApplication { APPLY, STALE, NONE }

/**
 * Apply an office decision only when it covers the exact local revision and has not been applied before.
 * A decision on an older revision is stale: the technician changed the job after sharing.
 */
fun decideApplication(review: SharedReview?, localRevision: Int?, alreadyApplied: Boolean): DecisionApplication = when {
    review == null || localRevision == null || alreadyApplied -> DecisionApplication.NONE
    review.decision != DECISION_APPROVED && review.decision != DECISION_CHANGES_REQUESTED -> DecisionApplication.NONE
    review.revision != localRevision -> DecisionApplication.STALE
    else -> DecisionApplication.APPLY
}

/** Parses the untrusted `review` map of a shared job document. Returns null for anything malformed. */
fun parseSharedReview(raw: Any?): SharedReview? {
    val map = raw as? Map<*, *> ?: return null
    val decision = map["decision"] as? String ?: return null
    val revision = (map["revision"] as? Number)?.toInt() ?: return null
    return SharedReview(
        decision = decision,
        comments = (map["comments"] as? String).orEmpty().take(1000),
        requestedFieldKeys = (map["requestedFieldKeys"] as? List<*>).orEmpty().filterIsInstance<String>().take(100).map(::decodeFieldKey),
        reviewedBy = map["reviewedBy"] as? String ?: "",
        revision = revision,
        snapshotHash = map["snapshotHash"] as? String ?: "",
    )
}

/** Token from a pasted invitation link (`https://host/join#token`) or a bare token. */
fun inviteTokenFrom(input: String): String {
    val trimmed = input.trim()
    val hash = trimmed.indexOf('#')
    return (if (hash >= 0) trimmed.substring(hash + 1) else trimmed).trim()
}
