package app.platepair.domain

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlin.math.abs
import kotlin.math.floor

private const val NEAR_DUPLICATE_MAX_DISTANCE = 5
private const val DEADLINE_WARNING_DAYS = 7
private val QUALITY_PROBLEM_FLAGS = setOf("glare", "blur", "cropped", "low_light", "occluded")
private val CORRECTION_RULES = setOf("R03", "R04", "R05", "R06", "R07", "R08", "R13", "R14")
private val SEVERITY_ORDER = mapOf(Severity.BLOCKING to 0, Severity.REVIEW to 1, Severity.ADVISORY to 2)

private val DATE_ORDER = listOf(
    "install_date" to "failure_date",
    "startup_date" to "failure_date",
    "failure_date" to "repair_date",
    "install_date" to "repair_date",
)

private class Draft(
    val ruleId: String,
    val severity: Severity,
    val messageKey: String,
    val args: Map<String, String>,
    val subjects: JsonElement,
    val requirementId: String? = null,
    val affectedFieldKeys: List<String> = emptyList(),
    val affectedEvidenceIds: List<String> = emptyList(),
    val action: FindingAction,
    val resolvable: Boolean,
)

/** Builders for subject values so call sites read like the reference object literals. */
private fun obj(vararg entries: Pair<String, Any?>): JsonObject = JsonObject(entries.associate { (k, v) -> k to json(v) })

private fun json(value: Any?): JsonElement = when (value) {
    null -> JsonNull
    is JsonElement -> value
    is String -> JsonPrimitive(value)
    is Int -> JsonPrimitive(value)
    is Long -> JsonPrimitive(value)
    is Boolean -> JsonPrimitive(value)
    is List<*> -> JsonArray(value.map(::json))
    is Condition -> obj("field" to value.field, "equals" to value.equals)
    else -> throw IllegalArgumentException("Unsupported subject value: $value")
}

fun findingId(jobId: String, profileId: String, ruleId: String, subjects: JsonElement): String =
    sha256Hex(canonicalJson(obj("jobId" to jobId, "profileId" to profileId, "ruleId" to ruleId, "subjects" to subjects))).take(24)

private fun confirmedMap(fields: List<FieldRecord>): Map<String, String> {
    val map = LinkedHashMap<String, String>()
    for (f in fields) {
        val value = f.confirmedValue
        if (f.notApplicable != true && value != null && jsTrim(value).isNotEmpty()) map[f.key] = value
    }
    return map
}

private fun action(kind: ActionKind, label: String, requirementId: String? = null) = FindingAction(kind, requirementId, label)

/** JavaScript Math.round: halves round toward positive infinity. */
private fun jsRound(value: Double): Long = floor(value + 0.5).toLong()

fun reconcile(input: ReconcileInput): ReconcileResult {
    val profile = input.profile
    val jobId = input.jobId
    val today = input.today
    val drafts = mutableListOf<Draft>()
    val confirmed = confirmedMap(input.fields)
    val fieldsByKey = input.fields.associateBy { it.key }
    val active = input.evidence.filter { it.status == "active" }
    val requirementById = profile.requirements.associateBy { it.id }
    val requirementOrder = profile.requirements.withIndex().associate { (i, r) -> r.id to i }
    fun evidenceKindOf(e: EvidenceRecord): RequirementKind? = requirementById[e.requirementId]?.kind

    for (req in profile.requirements) {
        val applies = requirementApplies(req, confirmed)
        if (applies == Applies.NO) continue
        if (applies == Applies.UNKNOWN) {
            if (isMandatory(req)) {
                val condition = req.condition!!
                drafts += Draft(
                    ruleId = "R12",
                    severity = Severity.REVIEW,
                    messageKey = "condition_unknown",
                    args = mapOf("requirement" to req.label, "conditionField" to labelFor(profile.requirements, condition.field)),
                    subjects = obj("req" to req.id, "condition" to condition),
                    requirementId = condition.field,
                    affectedFieldKeys = listOf(condition.field),
                    action = action(ActionKind.ENTER, "Enter details", condition.field),
                    resolvable = false,
                )
            }
            continue
        }

        val mandatory = isMandatory(req)
        when (req.kind) {
            RequirementKind.PHOTO, RequirementKind.DOCUMENT -> {
                val present = active.filter { it.requirementId == req.id }
                if (present.isEmpty() && mandatory) {
                    drafts += Draft(
                        ruleId = "R01",
                        severity = Severity.BLOCKING,
                        messageKey = "missing_evidence",
                        args = mapOf("profileName" to profile.label, "requirement" to req.label),
                        subjects = obj("req" to req.id),
                        requirementId = req.id,
                        action = action(ActionKind.CAPTURE, "Capture evidence", req.id),
                        resolvable = false,
                    )
                }
                val maxCount = req.maxCount
                if (maxCount != null && maxCount != 0 && present.size > maxCount) {
                    drafts += Draft(
                        ruleId = "R13",
                        severity = Severity.REVIEW,
                        messageKey = "too_many_files",
                        args = mapOf("requirement" to req.label, "maxCount" to maxCount.toString()),
                        subjects = obj("req" to req.id, "ids" to present.map { it.sha256 }.sorted()),
                        requirementId = req.id,
                        affectedEvidenceIds = present.map { it.id },
                        action = action(ActionKind.REVIEW_SOURCE, "Review evidence", req.id),
                        resolvable = false,
                    )
                }
                val maxBytes = req.maxBytes
                for (e in present) {
                    if (maxBytes != null && maxBytes != 0L && e.bytes > maxBytes) {
                        drafts += Draft(
                            ruleId = "R13",
                            severity = Severity.REVIEW,
                            messageKey = "file_too_large",
                            args = mapOf("requirement" to req.label, "maxMb" to jsRound(maxBytes / 1024.0 / 1024.0).toString()),
                            subjects = obj("req" to req.id, "sha" to e.sha256),
                            requirementId = req.id,
                            affectedEvidenceIds = listOf(e.id),
                            action = action(ActionKind.RETAKE, "Capture again", req.id),
                            resolvable = false,
                        )
                    }
                }
            }

            RequirementKind.ATTESTATION -> {
                if (mandatory && confirmed[req.key] != "yes") {
                    drafts += Draft(
                        ruleId = "R10",
                        severity = Severity.BLOCKING,
                        messageKey = "attestation_missing",
                        args = mapOf("requirement" to req.label),
                        subjects = obj("req" to req.id),
                        requirementId = req.id,
                        affectedFieldKeys = listOf(req.key),
                        action = action(ActionKind.CONFIRM, "Confirm from documents", req.id),
                        resolvable = false,
                    )
                }
            }

            RequirementKind.FIELD -> {
                val record = fieldsByKey[req.key]
                if (record?.notApplicable == true || confirmed.containsKey(req.key)) continue
                val candidates = record?.candidates.orEmpty()
                val readable = candidates.filter { it.state == "visible" && jsTrim(it.value).isNotEmpty() }
                if (!mandatory) {
                    if (req.requiredness == Requiredness.ISSUER_GUIDANCE) {
                        drafts += Draft(
                            ruleId = "R02",
                            severity = Severity.ADVISORY,
                            messageKey = "guidance_field_missing",
                            args = mapOf("requirement" to req.label, "profileName" to profile.label),
                            subjects = obj("req" to req.id, "candidates" to readable.size),
                            requirementId = req.id,
                            affectedFieldKeys = listOf(req.key),
                            action = action(ActionKind.ENTER, "Enter details", req.id),
                            resolvable = false,
                        )
                    }
                    continue
                }
                val unreadable = candidates.isNotEmpty() && readable.isEmpty()
                drafts += Draft(
                    ruleId = "R02",
                    severity = Severity.BLOCKING,
                    messageKey = when {
                        readable.isNotEmpty() -> "field_unconfirmed"
                        unreadable -> "field_unreadable"
                        else -> "missing_field"
                    },
                    args = mapOf("requirement" to req.label, "profileName" to profile.label),
                    subjects = obj("req" to req.id, "candidates" to readable.map { it.value }.sorted(), "unreadable" to unreadable),
                    requirementId = req.id,
                    affectedFieldKeys = listOf(req.key),
                    affectedEvidenceIds = candidates.map { it.evidenceId },
                    action = when {
                        readable.isNotEmpty() -> action(ActionKind.CONFIRM, "Review extracted fields", req.id)
                        unreadable -> action(ActionKind.RETAKE, "Retake photo", req.id)
                        else -> action(ActionKind.ENTER, "Enter details", req.id)
                    },
                    resolvable = false,
                )
            }

            RequirementKind.INFORMATIONAL -> Unit
        }
    }

    // R03 / R05: identical or near-identical files in different evidence slots.
    for (i in active.indices) {
        for (j in i + 1 until active.size) {
            val a = active[i]
            val b = active[j]
            if (a.requirementId == b.requirementId) continue
            val hashesA = listOfNotNull(a.sha256, a.derivativeHash).filter { it.isNotEmpty() }
            val hashesB = listOfNotNull(b.sha256, b.derivativeHash).filter { it.isNotEmpty() }.toSet()
            val (first, second) = listOf(a, b).sortedBy { requirementOrder[it.requirementId] ?: 0 }
            val firstReq = requirementById[first.requirementId]
            val secondReq = requirementById[second.requirementId]
            if (hashesA.any { it in hashesB }) {
                drafts += Draft(
                    ruleId = "R03",
                    severity = Severity.BLOCKING,
                    messageKey = "same_file",
                    args = mapOf("role" to (firstReq?.label ?: first.requirementId), "otherRole" to (secondReq?.label ?: second.requirementId)),
                    subjects = obj("pair" to listOf(a.sha256, b.sha256).sorted(), "reqs" to listOf(a.requirementId, b.requirementId).sorted()),
                    requirementId = second.requirementId,
                    affectedEvidenceIds = listOf(first.id, second.id),
                    action = action(ActionKind.RETAKE, "Capture ${lowerFirst(secondReq?.label ?: "evidence")} again", second.requirementId),
                    resolvable = false,
                )
                continue
            }
            val dhashA = a.dhash
            val dhashB = b.dhash
            if (!dhashA.isNullOrEmpty() && !dhashB.isNullOrEmpty() && !a.role.isNullOrEmpty() && !b.role.isNullOrEmpty() && a.role != b.role) {
                val distance = hammingDistanceHex(dhashA, dhashB)
                if (distance != null && distance <= NEAR_DUPLICATE_MAX_DISTANCE) {
                    drafts += Draft(
                        ruleId = "R05",
                        severity = Severity.REVIEW,
                        messageKey = "near_duplicate",
                        args = mapOf("role" to (firstReq?.label ?: ""), "otherRole" to (secondReq?.label ?: "")),
                        subjects = obj("pair" to listOf(a.sha256, b.sha256).sorted()),
                        requirementId = second.requirementId,
                        affectedEvidenceIds = listOf(first.id, second.id),
                        action = action(ActionKind.COMPARE, "Compare evidence", second.requirementId),
                        resolvable = true,
                    )
                }
            }
        }
    }

    // R04 / R05: failed and replacement identifiers.
    for (idKey in listOf("serial_number", "part_number")) {
        val failedKey = "failed.$idKey"
        val replacementKey = "replacement.$idKey"
        if (!requirementById.containsKey(failedKey) || !requirementById.containsKey(replacementKey)) continue
        val failedConfirmed = confirmed[failedKey]
        val replacementConfirmed = confirmed[replacementKey]
        val label = if (idKey == "serial_number") "serial numbers" else "part numbers"
        if (!failedConfirmed.isNullOrEmpty() && !replacementConfirmed.isNullOrEmpty() && identifiersEqual(failedConfirmed, replacementConfirmed)) {
            drafts += Draft(
                ruleId = "R04",
                severity = Severity.BLOCKING,
                messageKey = "confirmed_identifier_match",
                args = mapOf("identifier" to label),
                subjects = obj("idKey" to idKey, "value" to normalizeIdentifier(failedConfirmed)),
                requirementId = replacementKey,
                affectedFieldKeys = listOf(failedKey, replacementKey),
                affectedEvidenceIds = evidenceForRole(active, ComponentRole.REPLACEMENT) + evidenceForRole(active, ComponentRole.FAILED),
                action = action(ActionKind.RETAKE, "Retake replacement plate", "replacement.plate_photo"),
                resolvable = false,
            )
            continue
        }
        fun shaOf(id: String?): String? = active.find { it.id == id }?.sha256
        val failedValues = valuesFor(fieldsByKey[failedKey], failedConfirmed)
        val replacementValues = valuesFor(fieldsByKey[replacementKey], replacementConfirmed)
        var matched = false
        for (f in failedValues) {
            for (r in replacementValues) {
                if (matched) break
                if (identifiersEqual(f.value, r.value)) {
                    matched = true
                    drafts += Draft(
                        ruleId = "R05",
                        severity = Severity.REVIEW,
                        messageKey = "candidate_identifier_match",
                        args = mapOf("identifier" to label, "value" to f.value),
                        subjects = obj(
                            "idKey" to idKey,
                            "value" to normalizeIdentifier(f.value),
                            "kind" to "equal",
                            "ev" to listOf(shaOf(f.evidenceId), shaOf(r.evidenceId)),
                        ),
                        requirementId = replacementKey,
                        affectedFieldKeys = listOf(failedKey, replacementKey),
                        affectedEvidenceIds = listOfNotNull(f.evidenceId, r.evidenceId).filter { it.isNotEmpty() },
                        action = action(ActionKind.RETAKE, "Retake replacement plate", "replacement.plate_photo"),
                        resolvable = true,
                    )
                } else if (identifiersNear(f.value, r.value)) {
                    matched = true
                    drafts += Draft(
                        ruleId = "R05",
                        severity = Severity.REVIEW,
                        messageKey = "identifier_near_match",
                        args = mapOf("identifier" to label, "failed" to f.value, "replacement" to r.value),
                        subjects = obj(
                            "idKey" to idKey,
                            "values" to listOf(normalizeIdentifier(f.value), normalizeIdentifier(r.value)),
                            "kind" to "near",
                            "ev" to listOf(shaOf(f.evidenceId), shaOf(r.evidenceId)),
                        ),
                        requirementId = replacementKey,
                        affectedFieldKeys = listOf(failedKey, replacementKey),
                        affectedEvidenceIds = listOfNotNull(f.evidenceId, r.evidenceId).filter { it.isNotEmpty() },
                        action = action(ActionKind.COMPARE, "Review both serial numbers", replacementKey),
                        resolvable = true,
                    )
                }
            }
        }
    }

    // R06: model-inferred kind disagrees with the slot. R13: quality problems on required identity photos.
    for (e in active) {
        val req = requirementById[e.requirementId] ?: continue
        val inferred = e.inferredKind
        val expected = req.expectedKinds
        if (!inferred.isNullOrEmpty() && inferred != "unknown" && expected != null && inferred !in expected) {
            drafts += Draft(
                ruleId = "R06",
                severity = Severity.REVIEW,
                messageKey = "kind_mismatch",
                args = mapOf("requirement" to req.label, "inferredKind" to inferred.replace('_', ' ')),
                subjects = obj("sha" to e.sha256, "req" to req.id, "kind" to inferred),
                requirementId = req.id,
                affectedEvidenceIds = listOf(e.id),
                action = action(ActionKind.RETAKE, "Confirm role or capture again", req.id),
                resolvable = true,
            )
        }
        val problems = e.qualityFlags.orEmpty().filter { it in QUALITY_PROBLEM_FLAGS }
        if (problems.isNotEmpty() && !e.role.isNullOrEmpty()) {
            val unconfirmedIds = profile.requirements.filter {
                it.kind == RequirementKind.FIELD && it.role == e.role && isMandatory(it) &&
                    (it.fieldType == FieldType.SERIAL || it.fieldType == FieldType.MODEL) && !confirmed.containsKey(it.key)
            }
            if (unconfirmedIds.isNotEmpty()) {
                drafts += Draft(
                    ruleId = "R13",
                    severity = Severity.REVIEW,
                    messageKey = "quality_problem",
                    args = mapOf("requirement" to req.label, "flags" to problems.joinToString(", ").replace('_', ' ')),
                    subjects = obj("sha" to e.sha256, "problems" to problems),
                    requirementId = req.id,
                    affectedEvidenceIds = listOf(e.id),
                    affectedFieldKeys = unconfirmedIds.map { it.key },
                    action = action(ActionKind.RETAKE, "Retake photo", req.id),
                    resolvable = false,
                )
            }
        }
    }

    // R07: document values conflict with the confirmed value of the field they were linked to.
    for (record in input.fields) {
        val value = confirmed[record.key] ?: continue
        val req = requirementById[record.key]
        for (c in record.candidates) {
            if (c.state != "visible" || jsTrim(c.value).isEmpty()) continue
            val source = active.find { it.id == c.evidenceId } ?: continue
            if (evidenceKindOf(source) != RequirementKind.DOCUMENT) continue
            if (!identifiersEqual(c.value, value)) {
                drafts += Draft(
                    ruleId = "R07",
                    severity = if (req != null && req.requiredness == Requiredness.ISSUER_REQUIRED) Severity.BLOCKING else Severity.REVIEW,
                    messageKey = "document_conflict",
                    args = mapOf("field" to (req?.label ?: record.key), "documentValue" to c.value, "confirmedValue" to value),
                    subjects = obj(
                        "key" to record.key,
                        "doc" to normalizeIdentifier(c.value),
                        "confirmed" to normalizeIdentifier(value),
                        "sha" to source.sha256,
                    ),
                    requirementId = record.key,
                    affectedFieldKeys = listOf(record.key),
                    affectedEvidenceIds = listOf(source.id),
                    action = action(ActionKind.COMPARE, "Compare evidence", record.key),
                    resolvable = true,
                )
            }
        }
    }

    // R08: dates.
    val dateReqs = profile.requirements.filter { it.kind == RequirementKind.FIELD && it.fieldType == FieldType.DATE }
    val validDates = LinkedHashMap<String, String>()
    for (r in dateReqs) {
        val v = confirmed[r.key] ?: continue
        if (!isValidCalendarDate(v)) {
            drafts += dateFinding("invalid_date", r.key, mapOf("field" to r.label, "value" to v), obj("key" to r.key, "v" to v))
            continue
        }
        if (v > today) {
            drafts += dateFinding("future_date", r.key, mapOf("field" to r.label, "value" to v), obj("key" to r.key, "v" to v, "today" to today))
            continue
        }
        validDates[r.key] = v
    }
    for ((earlier, later) in DATE_ORDER) {
        val a = validDates[earlier]
        val b = validDates[later]
        if (a != null && b != null && a > b) {
            drafts += dateFinding(
                "date_order",
                later,
                mapOf("earlier" to labelFor(profile.requirements, earlier), "later" to labelFor(profile.requirements, later)),
                obj("earlier" to earlier, "later" to later, "a" to a, "b" to b),
                listOf(earlier, later),
            )
        }
    }

    // R09: filing window advisory.
    var dueDate: String? = null
    profile.deadlinePolicy?.let { policy ->
        val basis = validDates[policy.basisField] ?: return@let
        val due = addDays(basis, policy.days)
        dueDate = due
        val remaining = daysBetween(today, due)
        if (remaining < 0 || remaining <= DEADLINE_WARNING_DAYS) {
            drafts += Draft(
                ruleId = "R09",
                severity = Severity.ADVISORY,
                messageKey = if (remaining < 0) "deadline_past" else "deadline_near",
                args = mapOf("dueDate" to due, "days" to abs(remaining).toString(), "note" to policy.note),
                subjects = obj("dueDate" to due, "past" to (remaining < 0)),
                affectedFieldKeys = listOf(policy.basisField),
                action = action(ActionKind.REVIEW_SOURCE, "Check issuer instructions"),
                resolvable = false,
            )
        }
    }

    // R11: applicant role.
    profile.applicantRoleField?.let { roleField ->
        val role = confirmed[roleField.key]
        if (!role.isNullOrEmpty() && role != roleField.authorizedValue) {
            drafts += Draft(
                ruleId = "R11",
                severity = Severity.REVIEW,
                messageKey = "applicant_role",
                args = mapOf("issuer" to profile.issuer, "applicantRole" to profile.applicantRole),
                subjects = obj("role" to role),
                requirementId = roleField.key,
                affectedFieldKeys = listOf(roleField.key),
                action = action(ActionKind.REVIEW_SOURCE, "Review applicant role", roleField.key),
                resolvable = true,
            )
        }
    }

    // R12: external review notes.
    for (note in profile.externalReviewNotes) {
        drafts += Draft(
            ruleId = "R12",
            severity = Severity.REVIEW,
            messageKey = "external_review",
            args = mapOf("text" to note.text),
            subjects = obj("note" to note.id),
            action = action(ActionKind.REVIEW_SOURCE, "Review source"),
            resolvable = true,
        )
    }

    // R14: single-part profiles.
    profile.singlePartField?.let { key ->
        val count = confirmed[key]
        if (count != null && jsNumber(count) != 1.0) {
            drafts += Draft(
                ruleId = "R14",
                severity = Severity.BLOCKING,
                messageKey = "single_part",
                args = mapOf("profileName" to profile.label, "count" to count),
                subjects = obj("count" to count),
                requirementId = key,
                affectedFieldKeys = listOf(key),
                action = action(ActionKind.NEW_JOB, "Create a separate job for each part"),
                resolvable = false,
            )
        }
    }

    // R15: shared projection without required restricted fields.
    input.sharedProjection?.let { projection ->
        val omitted = projection.omittedRestrictedKeys.filter { k -> requirementById[k]?.let(::isMandatory) == true }
        if (omitted.isNotEmpty()) {
            drafts += Draft(
                ruleId = "R15",
                severity = Severity.REVIEW,
                messageKey = "shared_projection_incomplete",
                args = mapOf("count" to omitted.size.toString()),
                subjects = obj("omitted" to omitted.sorted()),
                affectedFieldKeys = omitted,
                action = action(ActionKind.REVIEW_SOURCE, "Review shared items"),
                resolvable = true,
            )
        }
    }

    // R16: review made against an older revision.
    val reviewed = input.reviewedRevision
    if (reviewed != null && reviewed != input.revision) {
        drafts += Draft(
            ruleId = "R16",
            severity = Severity.BLOCKING,
            messageKey = "stale_review",
            args = mapOf("reviewed" to reviewed.toString(), "current" to input.revision.toString()),
            subjects = obj("reviewed" to reviewed, "current" to input.revision),
            action = action(ActionKind.RECOMPUTE, "Review the latest revision"),
            resolvable = false,
        )
    }

    val resolutions = input.resolutions.associateBy { it.findingId }
    val seen = HashSet<String>()
    val unsorted = mutableListOf<Finding>()
    for (d in drafts) {
        val id = findingId(jobId, profile.id, d.ruleId, d.subjects)
        if (!seen.add(id)) continue
        val resolution = if (d.resolvable) resolutions[id] else null
        unsorted += Finding(
            id = id,
            ruleId = d.ruleId,
            severity = d.severity,
            messageKey = d.messageKey,
            args = d.args,
            requirementId = d.requirementId,
            affectedFieldKeys = d.affectedFieldKeys,
            affectedEvidenceIds = d.affectedEvidenceIds,
            action = d.action,
            resolvable = d.resolvable,
            status = if (resolution != null) "resolved" else "open",
            resolution = resolution,
        )
    }

    val findings = unsorted.sortedWith { a, b ->
        val s = SEVERITY_ORDER.getValue(a.severity) - SEVERITY_ORDER.getValue(b.severity)
        if (s != 0) return@sortedWith s
        val ra = a.requirementId?.let { requirementOrder[it] ?: 999 } ?: 999
        val rb = b.requirementId?.let { requirementOrder[it] ?: 999 } ?: 999
        if (ra != rb) return@sortedWith ra - rb
        val rule = a.ruleId.compareTo(b.ruleId)
        if (rule != 0) rule else a.id.compareTo(b.id)
    }

    val open = findings.filter { it.status == "open" && it.ruleId != "R16" }
    val openBlocking = open.count { it.severity == Severity.BLOCKING }
    val openReview = open.count { it.severity == Severity.REVIEW }
    val needsCorrection = open.any { it.severity != Severity.ADVISORY && it.ruleId in CORRECTION_RULES }
    val readiness = when {
        needsCorrection -> Readiness.NEEDS_CORRECTION
        openBlocking + openReview > 0 -> Readiness.INCOMPLETE
        else -> Readiness.READY_FOR_REVIEW
    }

    return ReconcileResult(
        findings = findings,
        readiness = readiness,
        openBlocking = openBlocking,
        openReview = openReview,
        advisories = findings.count { it.severity == Severity.ADVISORY },
        revision = input.revision,
        dueDate = dueDate,
    )
}

private fun dateFinding(
    messageKey: String,
    key: String,
    args: Map<String, String>,
    subjects: JsonElement,
    keys: List<String> = listOf(key),
) = Draft(
    ruleId = "R08",
    severity = Severity.BLOCKING,
    messageKey = messageKey,
    args = args,
    subjects = subjects,
    requirementId = key,
    affectedFieldKeys = keys,
    action = FindingAction(ActionKind.ENTER, key, "Correct the date"),
    resolvable = false,
)

private fun lowerFirst(value: String): String =
    if (value.isEmpty()) value else value.substring(0, 1).lowercase() + value.substring(1)

private fun labelFor(requirements: List<Requirement>, key: String): String =
    requirements.find { it.key == key }?.label ?: key

private fun evidenceForRole(active: List<EvidenceRecord>, role: String): List<String> =
    active.filter { it.role == role }.map { it.id }

private class IdentifierValue(val value: String, val evidenceId: String?)

private fun valuesFor(record: FieldRecord?, confirmedValue: String?): List<IdentifierValue> {
    if (!confirmedValue.isNullOrEmpty()) return listOf(IdentifierValue(confirmedValue, null))
    return record?.candidates.orEmpty()
        .filter { it.state == "visible" && jsTrim(it.value).isNotEmpty() }
        .map { IdentifierValue(it.value, it.evidenceId) }
}
