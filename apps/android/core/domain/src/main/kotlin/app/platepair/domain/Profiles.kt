package app.platepair.domain

import app.platepair.domain.FieldType.COUNT
import app.platepair.domain.FieldType.DATE
import app.platepair.domain.FieldType.ENUM
import app.platepair.domain.FieldType.LONGTEXT
import app.platepair.domain.FieldType.MODEL
import app.platepair.domain.FieldType.SERIAL
import app.platepair.domain.Requiredness.INFORMATIONAL
import app.platepair.domain.Requiredness.ISSUER_GUIDANCE
import app.platepair.domain.Requiredness.ISSUER_REQUIRED
import app.platepair.domain.Requiredness.PRODUCT_REQUIRED
import app.platepair.domain.Requiredness.RECOMMENDED

private const val CHECKED = "2026-11-30"
private val IMAGE_MIME = listOf("image/jpeg", "image/png")
private val DOC_MIME = listOf("image/jpeg", "image/png", "application/pdf")
private const val PLATE_DESCRIPTION = "Photograph the entire rating plate. Keep the model and serial number in focus."
private const val RESTRICTED_NOTE = "Restricted by default. Kept on this device unless you share it."
private const val TEN_MB = 10L * 1024 * 1024

private fun field(
    key: String,
    label: String,
    requiredness: Requiredness,
    fieldType: FieldType = FieldType.TEXT,
    role: String? = null,
    extractKey: String? = null,
    sourceRefId: String? = null,
    description: String = "",
    enumValues: List<EnumValue>? = null,
    condition: Condition? = null,
    privacy: String? = null,
) = Requirement(
    id = key,
    key = key,
    label = label,
    kind = RequirementKind.FIELD,
    requiredness = requiredness,
    fieldType = fieldType,
    description = description,
    role = role,
    extractKey = extractKey,
    sourceRefId = sourceRefId,
    enumValues = enumValues,
    condition = condition,
    privacy = privacy,
)

private fun photo(
    key: String,
    label: String,
    requiredness: Requiredness,
    expectedKinds: List<String>,
    role: String? = null,
    sourceRefId: String? = null,
    description: String = PLATE_DESCRIPTION,
    maxBytes: Long? = null,
    portalFileName: String? = null,
) = Requirement(
    id = key,
    key = key,
    label = label,
    kind = RequirementKind.PHOTO,
    requiredness = requiredness,
    maxCount = 1,
    allowedMimeTypes = IMAGE_MIME,
    description = description,
    role = role,
    sourceRefId = sourceRefId,
    expectedKinds = expectedKinds,
    maxBytes = maxBytes,
    portalFileName = portalFileName,
)

private fun attestation(
    key: String,
    label: String,
    requiredness: Requiredness,
    sourceRefId: String,
    description: String,
    condition: Condition? = null,
) = Requirement(
    id = key,
    key = key,
    label = label,
    kind = RequirementKind.ATTESTATION,
    requiredness = requiredness,
    sourceRefId = sourceRefId,
    description = description,
    condition = condition,
)

val FERGUSON_COMPRESSOR = ClaimProfileVersion(
    id = "ferguson-hvac-compressor@1",
    profileId = "ferguson-hvac-compressor",
    version = 1,
    issuer = "Ferguson",
    label = "Ferguson HVAC compressor replacement",
    claimType = "compressor_replacement",
    applicantRole = "Contractor purchasing the replacement part through Ferguson",
    origin = "builtin",
    sourceRefs = listOf(
        SourceRef(
            id = "S01",
            title = "Ferguson HVAC warranty information",
            url = "https://www.ferguson.com/content/customer-support/warranty-information/hvac-warranty/",
            checkedAt = CHECKED,
        ),
    ),
    deadlinePolicy = DeadlinePolicy(
        basisField = "repair_date",
        days = 30,
        sourceRefId = "S01",
        note = "Published guidance asks for claims within 30 days of the repair date.",
    ),
    externalReviewNotes = listOf(
        ExternalReviewNote(
            id = "ferguson-form-fields",
            text = "Field requiredness was taken from the public guidance page. Confirm mandatory fields, failure codes and the 7 MB total upload limit in the Ferguson claim form before filing.",
            sourceRefId = "S01",
        ),
    ),
    requirements = listOf(
        field(
            "claim_variant", "Claim variant", PRODUCT_REQUIRED,
            fieldType = ENUM,
            enumValues = listOf(
                EnumValue("compressor", "Compressor replacement"),
                EnumValue("unit", "Full unit exchange"),
            ),
            description = "Full unit exchanges need prior authorization from Ferguson.",
        ),
        photo(
            "failed.plate_photo", "Failed compressor rating plate", ISSUER_REQUIRED,
            role = ComponentRole.FAILED,
            sourceRefId = "S01",
            expectedKinds = listOf("compressor_plate", "unit_plate"),
            portalFileName = "01-failed-compressor-plate",
        ),
        photo(
            "replacement.plate_photo", "Replacement compressor rating plate", ISSUER_REQUIRED,
            role = ComponentRole.REPLACEMENT,
            sourceRefId = "S01",
            expectedKinds = listOf("compressor_plate", "unit_plate"),
            portalFileName = "02-replacement-compressor-plate",
        ),
        photo(
            "base_unit.plate_photo", "Equipment rating plate", RECOMMENDED,
            role = ComponentRole.BASE_UNIT,
            expectedKinds = listOf("unit_plate"),
            description = "PlatePair recommendation: a photo of the base unit plate backs up the unit serial number.",
        ),
        Requirement(
            id = "invoice_document",
            key = "invoice_document",
            label = "Ferguson invoice for the replacement part",
            kind = RequirementKind.DOCUMENT,
            requiredness = ISSUER_REQUIRED,
            maxCount = 3,
            allowedMimeTypes = DOC_MIME,
            expectedKinds = listOf("invoice"),
            sourceRefId = "S01",
            description = "A Ferguson invoice is required for all claims.",
            portalFileName = "03-ferguson-invoice",
        ),
        field("base_unit.model_number", "Unit model number", ISSUER_GUIDANCE, role = ComponentRole.BASE_UNIT, fieldType = MODEL, extractKey = "model_number", sourceRefId = "S01"),
        field("base_unit.serial_number", "Unit serial number", ISSUER_REQUIRED, role = ComponentRole.BASE_UNIT, fieldType = SERIAL, extractKey = "serial_number", sourceRefId = "S01", description = "A valid serial number must be included."),
        field("failed.model_number", "Failed compressor model number", PRODUCT_REQUIRED, role = ComponentRole.FAILED, fieldType = MODEL, extractKey = "model_number"),
        field("failed.serial_number", "Failed compressor serial number", ISSUER_REQUIRED, role = ComponentRole.FAILED, fieldType = SERIAL, extractKey = "serial_number", sourceRefId = "S01"),
        field("replacement.model_number", "Replacement compressor model number", PRODUCT_REQUIRED, role = ComponentRole.REPLACEMENT, fieldType = MODEL, extractKey = "model_number"),
        field("replacement.serial_number", "Replacement compressor serial number", ISSUER_REQUIRED, role = ComponentRole.REPLACEMENT, fieldType = SERIAL, extractKey = "serial_number", sourceRefId = "S01"),
        field("invoice_number", "Ferguson invoice number of replacement part", ISSUER_REQUIRED, extractKey = "invoice_number", sourceRefId = "S01"),
        field("install_date", "Install date", ISSUER_GUIDANCE, fieldType = DATE, extractKey = "install_date", sourceRefId = "S01"),
        field("failure_date", "Failure date", ISSUER_GUIDANCE, fieldType = DATE, extractKey = "failure_date", sourceRefId = "S01"),
        field("repair_date", "Repair date", ISSUER_REQUIRED, fieldType = DATE, extractKey = "repair_date", sourceRefId = "S01"),
        field("homeowner_name", "Homeowner name", ISSUER_REQUIRED, privacy = "restricted", sourceRefId = "S01", description = RESTRICTED_NOTE),
        field("homeowner_address", "Homeowner address", ISSUER_REQUIRED, privacy = "restricted", fieldType = LONGTEXT, sourceRefId = "S01", description = RESTRICTED_NOTE),
        field(
            "authorization_reference", "Authorization or case number", ISSUER_REQUIRED,
            condition = Condition(field = "claim_variant", equals = "unit"),
            sourceRefId = "S01",
            description = "Prior authorization is required for all unit exchanges.",
        ),
        field("service_notes", "Explanation of service performed", RECOMMENDED, fieldType = LONGTEXT),
        attestation(
            "attest.repair_completed", "The repair is complete", ISSUER_REQUIRED,
            sourceRefId = "S01",
            description = "The repair must be completed before submitting the claim.",
        ),
        attestation(
            "attest.purchased_through_ferguson", "The replacement part was purchased through Ferguson", ISSUER_REQUIRED,
            sourceRefId = "S01",
            description = "Confirm from the invoice, not from memory.",
        ),
        attestation(
            "attest.prior_authorization", "Ferguson authorized this unit exchange before it was performed", ISSUER_REQUIRED,
            condition = Condition(field = "claim_variant", equals = "unit"),
            sourceRefId = "S01",
            description = "Without valid authorization no unit exchange claim will be filed.",
        ),
    ),
    publishedAt = "${CHECKED}T00:00:00.000Z",
    schemaVersion = SCHEMA_VERSION,
)

private val RETURN_REASONS = listOf("Will Not Start", "Will Not Pump", "Open Winding", "Grinding", "High Amps", "Noise", "Other")

val ARRCO_DISTRIBUTOR_COMPRESSOR = ClaimProfileVersion(
    id = "arrco-distributor-compressor@1",
    profileId = "arrco-distributor-compressor",
    version = 1,
    issuer = "ARRCO",
    label = "ARRCO authorized distributor compressor claim",
    claimType = "compressor_replacement",
    applicantRole = "ARRCO authorized distributor only",
    origin = "builtin",
    sourceRefs = listOf(
        SourceRef(id = "S02", title = "ARRCO distributor warranty claim form", url = "https://arrcoair.com/warranty-distributor/", checkedAt = CHECKED),
    ),
    applicantRoleField = ApplicantRoleField(key = "applicant_role", authorizedValue = "authorized_distributor"),
    externalReviewNotes = listOf(
        ExternalReviewNote(
            id = "arrco-installer-path",
            text = "Installers use a separate ARRCO form. This profile prepares evidence for an authorized distributor to file.",
            sourceRefId = "S02",
        ),
    ),
    requirements = listOf(
        field(
            "applicant_role", "Who will file this claim", ISSUER_REQUIRED,
            fieldType = ENUM,
            sourceRefId = "S02",
            enumValues = listOf(
                EnumValue("authorized_distributor", "I am an ARRCO authorized distributor"),
                EnumValue("preparing_for_distributor", "I am preparing this for an authorized distributor"),
            ),
            description = "The form is intended for ARRCO authorized distributors only.",
        ),
        photo(
            "arrco.contactor_capacitor", "Contactor and capacitor in one picture", ISSUER_REQUIRED,
            maxBytes = TEN_MB,
            sourceRefId = "S02",
            expectedKinds = listOf("contactor_capacitor", "component_photo", "installation_photo"),
            description = "One photo showing the contactor and capacitor together. Do not touch live components.",
            portalFileName = "01-contactor-and-capacitor",
        ),
        photo(
            "arrco.capacitor_top", "Top of the capacitor", ISSUER_REQUIRED,
            maxBytes = TEN_MB,
            sourceRefId = "S02",
            expectedKinds = listOf("capacitor_top", "component_photo"),
            description = "Photograph the top of the capacitor.",
            portalFileName = "02-capacitor-top",
        ),
        photo(
            "arrco.failed_brazed", "Failed compressor brazed into the system", ISSUER_REQUIRED,
            role = ComponentRole.FAILED,
            maxBytes = TEN_MB,
            sourceRefId = "S02",
            expectedKinds = listOf("installation_photo", "component_photo", "compressor_plate"),
            description = "Photograph the failed compressor while it is still brazed into the system.",
            portalFileName = "03-failed-compressor-brazed",
        ),
        photo(
            "failed.plate_photo", "Failed compressor rating plate", RECOMMENDED,
            role = ComponentRole.FAILED,
            expectedKinds = listOf("compressor_plate"),
            description = "PlatePair recommendation for identity proof. Not one of the three ARRCO uploads.",
        ),
        photo(
            "replacement.plate_photo", "Replacement compressor rating plate", RECOMMENDED,
            role = ComponentRole.REPLACEMENT,
            expectedKinds = listOf("compressor_plate"),
            description = "PlatePair recommendation for identity proof. Not one of the three ARRCO uploads.",
        ),
        field(
            "replacement_status", "Is a replacement compressor needed?", ISSUER_REQUIRED,
            fieldType = ENUM,
            sourceRefId = "S02",
            enumValues = listOf(
                EnumValue("replacement_needed", "Yes, a replacement is needed"),
                EnumValue("already_processed", "No, ARRCO already processed this claim"),
            ),
        ),
        field("purchase_order", "Purchase order number", ISSUER_REQUIRED, extractKey = "purchase_order", sourceRefId = "S02"),
        field("failed.serial_number", "Compressor serial number", ISSUER_REQUIRED, role = ComponentRole.FAILED, fieldType = SERIAL, extractKey = "serial_number", sourceRefId = "S02"),
        field("failed.model_number", "Failed compressor model number", RECOMMENDED, role = ComponentRole.FAILED, fieldType = MODEL, extractKey = "model_number"),
        field("install_date", "Date compressor originally installed", ISSUER_REQUIRED, fieldType = DATE, extractKey = "install_date", sourceRefId = "S02"),
        field("failure_date", "Date compressor failed", ISSUER_REQUIRED, fieldType = DATE, extractKey = "failure_date", sourceRefId = "S02"),
        field(
            "return_reason", "Reason for return", ISSUER_REQUIRED,
            fieldType = ENUM,
            sourceRefId = "S02",
            enumValues = RETURN_REASONS.map { EnumValue(it, it) },
        ),
        field("symptoms", "Detail of symptoms", INFORMATIONAL, fieldType = LONGTEXT, sourceRefId = "S02"),
        field("shipping_name", "Ship replacement to: name", ISSUER_REQUIRED, privacy = "restricted", sourceRefId = "S02"),
        field("shipping_address", "Ship replacement to: address", ISSUER_REQUIRED, privacy = "restricted", fieldType = LONGTEXT, sourceRefId = "S02"),
        field("distributor_company", "Distributor company name", ISSUER_REQUIRED, sourceRefId = "S02"),
        field("distributor_address", "Distributor company address", ISSUER_REQUIRED, fieldType = LONGTEXT, sourceRefId = "S02"),
        field("distributor_phone", "Distributor company phone", ISSUER_REQUIRED, sourceRefId = "S02"),
        field("distributor_contact_name", "Distributor contact name", ISSUER_REQUIRED, privacy = "restricted", sourceRefId = "S02"),
        field("distributor_contact_email", "Distributor contact email", ISSUER_REQUIRED, privacy = "restricted", sourceRefId = "S02"),
        field("replacement.model_number", "Replacement compressor model number", ISSUER_REQUIRED, role = ComponentRole.REPLACEMENT, fieldType = MODEL, extractKey = "model_number", sourceRefId = "S02"),
        field("replacement.serial_number", "Replacement compressor serial number", ISSUER_REQUIRED, role = ComponentRole.REPLACEMENT, fieldType = SERIAL, extractKey = "serial_number", sourceRefId = "S02"),
        field("additional_notes", "Additional notes", INFORMATIONAL, fieldType = LONGTEXT, sourceRefId = "S02"),
    ),
    publishedAt = "${CHECKED}T00:00:00.000Z",
    schemaVersion = SCHEMA_VERSION,
)

val SOLAIR_SINGLE_PART = ClaimProfileVersion(
    id = "solair-compressor-single-part@1",
    profileId = "solair-compressor-single-part",
    version = 1,
    issuer = "Solair",
    label = "Solair compressor claim, single part",
    claimType = "compressor_replacement",
    applicantRole = "Distributor or dealer filing a Solair warranty claim",
    origin = "builtin",
    sourceRefs = listOf(
        SourceRef(id = "S03", title = "Solair warranty claim form", url = "https://www.solairhvac.com/index.php/warranty-and-returns/warranty?view=form", checkedAt = CHECKED),
    ),
    singlePartField = "failed_part_count",
    deadlinePolicy = DeadlinePolicy(
        basisField = "failure_date",
        days = 90,
        sourceRefId = "S03",
        note = "The form asks for the completed claim within 90 days from the date of failure.",
    ),
    externalReviewNotes = listOf(
        ExternalReviewNote(
            id = "solair-wb07-1",
            text = "For compressor warranties Solair refers to bulletin WB07-1. Read the bulletin and confirm its requirements before filing.",
            sourceRefId = "S03",
        ),
        ExternalReviewNote(
            id = "solair-required-markers",
            text = "The Solair form marks no individual field as required and states that complete data are required. PlatePair treats the listed claim fields as required.",
            sourceRefId = "S03",
        ),
    ),
    requirements = listOf(
        field("filing_date", "Filing date", ISSUER_GUIDANCE, fieldType = DATE, sourceRefId = "S03"),
        field("return_material_tag", "Return material tag", INFORMATIONAL, sourceRefId = "S03", description = "Include if Solair issued one."),
        field("customer_reference", "Customer reference number", INFORMATIONAL, sourceRefId = "S03"),
        field("customer_name", "Customer name", ISSUER_GUIDANCE, privacy = "restricted", sourceRefId = "S03"),
        field("customer_email", "Customer email address", ISSUER_GUIDANCE, privacy = "restricted", sourceRefId = "S03"),
        field("distributor_name", "Distributor name", ISSUER_GUIDANCE, sourceRefId = "S03"),
        field("distributor_number", "Distributor number", ISSUER_GUIDANCE, sourceRefId = "S03"),
        field("dealer_name", "Dealer name", ISSUER_GUIDANCE, sourceRefId = "S03"),
        field("base_unit.model_number", "Unit model number", ISSUER_REQUIRED, role = ComponentRole.BASE_UNIT, fieldType = MODEL, extractKey = "model_number", sourceRefId = "S03", description = "Model and serial numbers are required and must be correct."),
        field("base_unit.serial_number", "Unit serial number", ISSUER_REQUIRED, role = ComponentRole.BASE_UNIT, fieldType = SERIAL, extractKey = "serial_number", sourceRefId = "S03", description = "Invalid or incomplete serial numbers stop the claim process."),
        field("startup_date", "Start up date", ISSUER_GUIDANCE, fieldType = DATE, extractKey = "install_date", sourceRefId = "S03"),
        field("failure_date", "Failure date", ISSUER_GUIDANCE, fieldType = DATE, extractKey = "failure_date", sourceRefId = "S03"),
        field("repair_date", "Repaired date", ISSUER_GUIDANCE, fieldType = DATE, extractKey = "repair_date", sourceRefId = "S03"),
        field(
            "failed_part_count", "Number of failed parts on this claim", ISSUER_REQUIRED,
            fieldType = COUNT,
            sourceRefId = "S03",
            description = "Enter only one part per claim form.",
        ),
        field("failed.part_number", "Failed part number", ISSUER_GUIDANCE, role = ComponentRole.FAILED, extractKey = "part_number", sourceRefId = "S03"),
        field("failed.description", "Failed part description", ISSUER_GUIDANCE, role = ComponentRole.FAILED, sourceRefId = "S03"),
        field("failed.serial_number", "Failed part serial number", ISSUER_REQUIRED, role = ComponentRole.FAILED, fieldType = SERIAL, extractKey = "serial_number", sourceRefId = "S03"),
        field("failure_explanation", "Explanation of failure", ISSUER_GUIDANCE, fieldType = LONGTEXT, sourceRefId = "S03", description = "Describe the failure specifically. Do not write only \"defective\"."),
        field("replacement.part_number", "Replacement part number", ISSUER_GUIDANCE, role = ComponentRole.REPLACEMENT, extractKey = "part_number", sourceRefId = "S03"),
        field("replacement.description", "Replacement part description", ISSUER_GUIDANCE, role = ComponentRole.REPLACEMENT, sourceRefId = "S03"),
        field("replacement.serial_number", "Replacement part serial number", ISSUER_REQUIRED, role = ComponentRole.REPLACEMENT, fieldType = SERIAL, extractKey = "serial_number", sourceRefId = "S03"),
        photo("base_unit.plate_photo", "Equipment rating plate", RECOMMENDED, role = ComponentRole.BASE_UNIT, expectedKinds = listOf("unit_plate"), description = "PlatePair recommendation: backs up the unit model and serial number."),
        photo("failed.plate_photo", "Failed compressor rating plate", RECOMMENDED, role = ComponentRole.FAILED, expectedKinds = listOf("compressor_plate"), description = "PlatePair recommendation for identity proof."),
        photo("replacement.plate_photo", "Replacement compressor rating plate", RECOMMENDED, role = ComponentRole.REPLACEMENT, expectedKinds = listOf("compressor_plate"), description = "PlatePair recommendation for identity proof."),
        attestation(
            "attest.failed_part_retained", "The failed part is being kept until Solair gives instructions", ISSUER_GUIDANCE,
            sourceRefId = "S03",
            description = "The failed part must be kept until credit is received or otherwise directed.",
        ),
    ),
    publishedAt = "${CHECKED}T00:00:00.000Z",
    schemaVersion = SCHEMA_VERSION,
)

val BUILTIN_PROFILES: List<ClaimProfileVersion> = listOf(
    FERGUSON_COMPRESSOR,
    ARRCO_DISTRIBUTOR_COMPRESSOR,
    SOLAIR_SINGLE_PART,
)

fun findProfile(id: String, custom: List<ClaimProfileVersion> = emptyList()): ClaimProfileVersion? =
    (BUILTIN_PROFILES + custom).find { it.id == id }

enum class Applies { YES, NO, UNKNOWN }

/** Requirements whose declarative condition holds (or that have none). Unknown condition values return UNKNOWN. */
fun requirementApplies(requirement: Requirement, confirmed: Map<String, String>): Applies {
    val condition = requirement.condition ?: return Applies.YES
    val value = confirmed[condition.field]
    if (value.isNullOrEmpty()) return Applies.UNKNOWN
    return if (value == condition.equals) Applies.YES else Applies.NO
}

fun isMandatory(requirement: Requirement): Boolean =
    requirement.requiredness == ISSUER_REQUIRED || requirement.requiredness == PRODUCT_REQUIRED
