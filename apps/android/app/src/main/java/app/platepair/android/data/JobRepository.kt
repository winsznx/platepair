package app.platepair.android.data

import androidx.room.withTransaction
import app.platepair.android.ai.ExtractionOutcome
import app.platepair.android.ai.CLOUD_MODEL_NAME
import app.platepair.android.capture.ImageIngest
import app.platepair.domain.ClaimProfileVersion
import app.platepair.domain.PROMPT_VERSION
import app.platepair.domain.Requirement
import app.platepair.domain.findProfile
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import java.time.LocalDate
import java.util.UUID

const val SOURCE_CANDIDATE = "candidate"
const val SOURCE_MANUAL = "manual"

class JobRepository(
    private val db: PlatePairDatabase,
    private val ingest: ImageIngest,
    private val files: EvidenceFiles,
    private val clock: () -> Long = System::currentTimeMillis,
    private val today: () -> String = { LocalDate.now().toString() },
) {
    private val dao = db.dao()

    fun observeJobs(): Flow<List<JobEntity>> = dao.observeJobs()

    @OptIn(ExperimentalCoroutinesApi::class)
    fun observeSnapshot(jobId: String): Flow<JobSnapshot?> = dao.observeJob(jobId).flatMapLatest { job ->
        val profile = job?.let { findProfile(it.profileId) }
        if (job == null || profile == null) return@flatMapLatest flowOf(null)
        combine(
            dao.observeEvidence(jobId),
            dao.observeFields(jobId),
            dao.observeObservations(jobId),
            dao.observeRuns(jobId),
            combine(dao.observeResolutions(jobId), dao.observeConsents()) { r, c -> r to c },
        ) { evidence, fields, observations, runs, (resolutions, consents) ->
            val input = buildReconcileInput(job, profile, evidence, fields, observations, resolutions, today())
            JobSnapshot(
                job = job,
                profile = profile,
                evidence = evidence,
                fields = fields,
                observations = observations,
                runs = runs,
                resolutions = resolutions,
                consentedHashes = consents.map { it.contentHash }.toSet(),
                result = reconcileSnapshot(input),
            )
        }
    }

    suspend fun createJob(profile: ClaimProfileVersion, reference: String): String {
        val now = clock()
        val id = newId()
        dao.insertJob(JobEntity(id, profile.id, reference, now, now, revision = 1, reviewedRevision = null))
        return id
    }

    /** Files are written and renamed into place first; the database row is committed only after that succeeds. */
    suspend fun addEvidence(jobId: String, requirement: Requirement, uri: android.net.Uri) {
        val evidenceId = newId()
        val image = ingest.ingest(uri, jobId, evidenceId)
        try {
            db.withTransaction {
                if (requirement.maxCount == 1) {
                    dao.evidence(jobId)
                        .filter { it.requirementId == requirement.id && it.status == EVIDENCE_ACTIVE }
                        .forEach { dao.setEvidenceStatus(it.id, EVIDENCE_SUPERSEDED) }
                }
                dao.insertEvidence(
                    EvidenceEntity(
                        id = evidenceId,
                        jobId = jobId,
                        requirementId = requirement.id,
                        role = requirement.role,
                        sha256 = image.sha256,
                        derivativeHash = image.derivativeHash,
                        dhash = image.dhash,
                        status = EVIDENCE_ACTIVE,
                        inferredKind = null,
                        qualityFlags = "",
                        mime = image.mime,
                        bytes = image.bytes,
                        originalFile = image.originalFile.absolutePath,
                        derivativeFile = image.derivativeFile.absolutePath,
                        width = image.width,
                        height = image.height,
                        createdAt = clock(),
                    ),
                )
                dao.bumpRevision(jobId, clock())
            }
        } catch (e: Exception) {
            files.delete(image.originalFile.absolutePath)
            files.delete(image.derivativeFile.absolutePath)
            throw e
        }
    }

    suspend fun removeEvidence(evidence: EvidenceEntity) {
        db.withTransaction {
            dao.setEvidenceStatus(evidence.id, EVIDENCE_DELETED)
            dao.deleteObservationsFor(evidence.id)
            dao.bumpRevision(evidence.jobId, clock())
        }
        files.delete(evidence.originalFile)
        files.delete(evidence.derivativeFile)
    }

    suspend fun recordExtraction(
        snapshot: JobSnapshot,
        evidence: EvidenceEntity,
        outcome: ExtractionOutcome,
        startedAt: Long,
    ) {
        val runId = newId()
        val (status, location, detail) = when (outcome) {
            is ExtractionOutcome.Success -> Triple("succeeded", outcome.location.name, outcome.parse.status.name.lowercase())
            is ExtractionOutcome.InvalidOutput -> Triple("invalid_output", outcome.location.name, outcome.error)
            is ExtractionOutcome.OnDeviceUnavailable -> Triple("on_device_unavailable", null, outcome.detail)
            is ExtractionOutcome.Failed -> Triple("failed", null, outcome.detail)
        }
        val slot = snapshot.profile.requirements.find { it.id == evidence.requirementId }
        db.withTransaction {
            dao.insertRun(
                RunEntity(
                    id = runId,
                    jobId = evidence.jobId,
                    evidenceId = evidence.id,
                    route = outcome.route.name,
                    executionLocation = location,
                    status = status,
                    detail = detail.take(500),
                    promptVersion = PROMPT_VERSION,
                    cloudModel = CLOUD_MODEL_NAME,
                    startedAt = startedAt,
                    finishedAt = clock(),
                ),
            )
            if (outcome is ExtractionOutcome.Success && slot != null) {
                val extraction = outcome.parse.value
                dao.deleteObservationsFor(evidence.id)
                val observations = extraction.fields.flatMap { field ->
                    fieldKeysForExtraction(snapshot.profile, slot, field.key).map { fieldKey ->
                        ObservationEntity(
                            id = newId(),
                            jobId = evidence.jobId,
                            evidenceId = evidence.id,
                            runId = runId,
                            fieldKey = fieldKey,
                            extractKey = field.key,
                            value = field.raw.orEmpty(),
                            state = field.state,
                            visibleText = field.visibleText,
                        )
                    }
                }
                if (observations.isNotEmpty()) dao.insertObservations(observations)
                dao.setEvidenceReading(evidence.id, extraction.kind, extraction.qualityFlags.joinToString(","))
                dao.bumpRevision(evidence.jobId, clock())
            }
        }
    }

    suspend fun confirmField(jobId: String, key: String, value: String, confirmedBy: String, source: String) {
        db.withTransaction {
            dao.upsertField(FieldEntity(jobId, key, value.trim(), confirmedBy, clock(), notApplicable = false, confirmationSource = source))
            dao.bumpRevision(jobId, clock())
        }
    }

    suspend fun clearField(jobId: String, key: String) {
        db.withTransaction {
            dao.upsertField(FieldEntity(jobId, key, null, null, null, notApplicable = false))
            dao.bumpRevision(jobId, clock())
        }
    }

    suspend fun markNotApplicable(jobId: String, key: String, confirmedBy: String) {
        db.withTransaction {
            dao.upsertField(FieldEntity(jobId, key, null, confirmedBy, clock(), notApplicable = true, confirmationSource = SOURCE_MANUAL))
            dao.bumpRevision(jobId, clock())
        }
    }

    suspend fun resolveFinding(jobId: String, findingId: String, resolutionType: String, note: String, resolvedBy: String) {
        db.withTransaction {
            dao.upsertResolution(ResolutionEntity(jobId, findingId, resolutionType, note.trim(), resolvedBy, clock()))
            dao.bumpRevision(jobId, clock())
        }
    }

    suspend fun grantCloudConsent(jobId: String, contentHash: String) {
        dao.insertConsent(ConsentEntity(contentHash, jobId, clock()))
    }

    suspend fun consentedHashes(): Set<String> = dao.consentedHashes().toSet()

    suspend fun markReviewed(jobId: String) = dao.markReviewed(jobId, clock())

    private fun newId(): String = UUID.randomUUID().toString()
}
