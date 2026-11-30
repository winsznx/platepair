package app.platepair.domain

private typealias Template = (Map<String, String>) -> String

private fun Map<String, String>.arg(key: String): String = this[key] ?: "undefined"

private fun lower(value: String?): String {
    if (value.isNullOrEmpty()) return ""
    return value.substring(0, 1).lowercase() + value.substring(1)
}

private val TEMPLATES: Map<String, Template> = mapOf(
    "missing_evidence" to { a -> "The ${a.arg("profileName")} profile still needs ${lower(a["requirement"])}." },
    "missing_field" to { a -> "The ${a.arg("profileName")} profile still needs ${lower(a["requirement"])}." },
    "field_unconfirmed" to { a -> "${a.arg("requirement")} was read but is not confirmed yet." },
    "field_unreadable" to { a -> "We could not read ${lower(a["requirement"])} clearly." },
    "guidance_field_missing" to { a -> "${a.arg("requirement")} is listed in the issuer guidance and is still empty." },
    "attestation_missing" to { a -> "Confirm before filing: ${lower(a["requirement"])}." },
    "condition_unknown" to { a -> "Enter ${lower(a["conditionField"])} to know whether ${lower(a["requirement"])} is needed." },
    "same_file" to { a -> "This is the same image already used for ${lower(a["role"])}." },
    "near_duplicate" to { a -> "The ${lower(a["role"])} and ${lower(a["otherRole"])} photographs look nearly identical. Check that they show different parts." },
    "confirmed_identifier_match" to { _ -> "The failed and replacement serial numbers match. Check the replacement rating plate." },
    "candidate_identifier_match" to { a -> "The failed and replacement ${a.arg("identifier")} both read ${a.arg("value")}. Check the replacement rating plate." },
    "identifier_near_match" to { a -> "The failed (${a.arg("failed")}) and replacement (${a.arg("replacement")}) ${a.arg("identifier")} differ by one character. Review both." },
    "kind_mismatch" to { a -> "This image looks like a ${a.arg("inferredKind")}, not ${lower(a["requirement"])}." },
    "quality_problem" to { a -> "The ${lower(a["requirement"])} photo may be hard to read (${a.arg("flags")}). Confirm the identifiers or retake it." },
    "too_many_files" to { a -> "${a.arg("requirement")} accepts ${a.arg("maxCount")} file. Keep one and remove the rest." },
    "file_too_large" to { a -> "${a.arg("requirement")} is larger than the ${a.arg("maxMb")} MB upload limit." },
    "document_conflict" to { a -> "The invoice and rating plate show different ${lower(a["field"])} values (${a.arg("documentValue")} and ${a.arg("confirmedValue")}). Review both sources." },
    "invalid_date" to { a -> "${a.arg("field")} is not a valid calendar date." },
    "future_date" to { a -> "${a.arg("field")} is in the future." },
    "date_order" to { a -> "${a.arg("later")} is earlier than ${lower(a["earlier"])}." },
    "deadline_past" to { a -> "The estimated filing date ${a.arg("dueDate")} has passed. ${a.arg("note")} Check with the issuer." },
    "deadline_near" to { a -> "Estimated filing date ${a.arg("dueDate")}, ${a.arg("days")} days away. ${a.arg("note")}" },
    "applicant_role" to { a -> "${a.arg("issuer")} accepts this claim from: ${lower(a["applicantRole"])}. Hand the packet to an authorized filer." },
    "external_review" to { a -> a["text"] ?: "" },
    "single_part" to { a -> "The ${a.arg("profileName")} profile allows one part per claim. Create a separate job for each part." },
    "shared_projection_incomplete" to { a -> "${a.arg("count")} required restricted items are not shared with the office." },
    "stale_review" to { a -> "The review covered revision ${a.arg("reviewed")}. The job is now at revision ${a.arg("current")}." },
)

fun findingMessage(messageKey: String, args: Map<String, String>): String =
    TEMPLATES[messageKey]?.invoke(args) ?: messageKey

fun findingMessage(finding: Finding): String = findingMessage(finding.messageKey, finding.args)

fun severityLabel(severity: Severity): String = when (severity) {
    Severity.BLOCKING -> "Must fix"
    Severity.REVIEW -> "Needs review"
    Severity.ADVISORY -> "Advisory"
}
