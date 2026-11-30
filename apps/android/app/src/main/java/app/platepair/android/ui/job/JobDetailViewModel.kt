package app.platepair.android.ui.job

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.platepair.android.ai.ExtractionOutcome
import app.platepair.android.ai.ExtractionService
import app.platepair.android.ai.InferenceRouting
import app.platepair.android.ai.RouteDecision
import app.platepair.android.ai.displayLabel
import app.platepair.android.capture.IngestException
import app.platepair.android.data.EvidenceEntity
import app.platepair.android.data.JobRepository
import app.platepair.android.data.JobSnapshot
import app.platepair.domain.Finding
import app.platepair.domain.Requirement
import app.platepair.domain.cleanText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException

/** Cloud permission request for one evidence item. Shown before anything can leave the device. */
data class ConsentPrompt(val evidenceId: String, val secondOpinion: Boolean, val reason: String?)

data class JobDetailUi(
    val busyEvidence: Set<String> = emptySet(),
    val busySlots: Set<String> = emptySet(),
    val consent: ConsentPrompt? = null,
    val message: String? = null,
)

class JobDetailViewModel(
    private val jobId: String,
    private val repository: JobRepository,
    private val extraction: ExtractionService?,
    private val actor: suspend () -> String,
) : ViewModel() {
    val snapshot: StateFlow<JobSnapshot?> = repository.observeSnapshot(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    private val _ui = MutableStateFlow(JobDetailUi())
    val ui: StateFlow<JobDetailUi> = _ui.asStateFlow()

    val aiAvailable: Boolean get() = extraction != null

    fun dismissMessage() = _ui.update { it.copy(message = null) }

    fun showMessage(text: String) = _ui.update { it.copy(message = text) }

    fun addEvidence(requirement: Requirement, uri: Uri, cleanup: File? = null) {
        viewModelScope.launch {
            _ui.update { it.copy(busySlots = it.busySlots + requirement.id) }
            try {
                repository.addEvidence(jobId, requirement, uri)
            } catch (e: IngestException) {
                _ui.update { it.copy(message = e.message) }
            } catch (e: IOException) {
                _ui.update { it.copy(message = "The image could not be saved: ${e.message}") }
            } catch (e: SecurityException) {
                _ui.update { it.copy(message = "PlatePair no longer has access to that image. Choose it again.") }
            } finally {
                cleanup?.delete()
                _ui.update { it.copy(busySlots = it.busySlots - requirement.id) }
            }
        }
    }

    fun removeEvidence(evidence: EvidenceEntity) {
        viewModelScope.launch { repository.removeEvidence(evidence) }
    }

    /** Local-only unless this exact content hash has cloud consent. A cloud second opinion always needs consent first. */
    fun read(evidenceId: String, secondOpinion: Boolean) {
        val service = extraction ?: run {
            _ui.update { it.copy(message = "Firebase is not configured for this build. AI reading is off.") }
            return
        }
        viewModelScope.launch {
            val current = snapshot.value ?: return@launch
            val evidence = current.activeEvidence.find { it.id == evidenceId } ?: return@launch
            when (val decision = InferenceRouting.decide(evidence.sha256, repository.consentedHashes(), secondOpinion)) {
                RouteDecision.NeedsCloudConsent -> _ui.update { it.copy(consent = ConsentPrompt(evidence.id, secondOpinion = true, reason = null)) }
                is RouteDecision.Run -> run(service, current, evidence, decision)
            }
        }
    }

    private suspend fun run(service: ExtractionService, snapshot: JobSnapshot, evidence: EvidenceEntity, decision: RouteDecision.Run) {
        val slot = snapshot.profile.requirements.find { it.id == evidence.requirementId } ?: return
        _ui.update { it.copy(busyEvidence = it.busyEvidence + evidence.id) }
        try {
            val bitmap = loadBitmap(evidence) ?: run {
                _ui.update { it.copy(message = "The stored image could not be opened.") }
                return
            }
            val startedAt = System.currentTimeMillis()
            val outcome = service.extract(decision.route, bitmap, slot.label)
            bitmap.recycle()
            repository.recordExtraction(snapshot, evidence, outcome, startedAt)
            when (outcome) {
                is ExtractionOutcome.Success -> _ui.update {
                    it.copy(message = "${outcome.location.displayLabel()}. ${outcome.parse.value.fields.count { f -> f.raw != null }} values found. Confirm each one before use.")
                }
                is ExtractionOutcome.InvalidOutput -> _ui.update {
                    it.copy(message = "The AI response did not match the expected format (${outcome.error}). Nothing was saved. ${outcome.location.displayLabel()}.")
                }
                is ExtractionOutcome.OnDeviceUnavailable -> _ui.update {
                    it.copy(consent = ConsentPrompt(evidence.id, secondOpinion = false, reason = "Local AI could not read this image. Nothing was sent anywhere."))
                }
                is ExtractionOutcome.Failed -> _ui.update { it.copy(message = "Reading failed: ${outcome.detail}") }
            }
        } finally {
            _ui.update { it.copy(busyEvidence = it.busyEvidence - evidence.id) }
        }
    }

    fun allowCloud(prompt: ConsentPrompt) {
        _ui.update { it.copy(consent = null) }
        viewModelScope.launch {
            val evidence = snapshot.value?.activeEvidence?.find { it.id == prompt.evidenceId } ?: return@launch
            repository.grantCloudConsent(jobId, evidence.sha256)
            read(evidence.id, prompt.secondOpinion)
        }
    }

    fun keepOnDevice() = _ui.update { it.copy(consent = null) }

    fun confirmField(key: String, value: String, source: String) {
        val clean = cleanText(value, MAX_FIELD_LENGTH)
        if (clean.isEmpty()) return
        viewModelScope.launch { repository.confirmField(jobId, key, clean, actor(), source) }
    }

    fun clearField(key: String) {
        viewModelScope.launch { repository.clearField(jobId, key) }
    }

    fun markNotApplicable(key: String) {
        viewModelScope.launch { repository.markNotApplicable(jobId, key, actor()) }
    }

    fun resolve(finding: Finding, note: String) {
        val clean = cleanText(note, MAX_FIELD_LENGTH)
        if (clean.isEmpty() || !finding.resolvable) return
        viewModelScope.launch { repository.resolveFinding(jobId, finding.id, resolutionTypeFor(finding), clean, actor()) }
    }

    private suspend fun loadBitmap(evidence: EvidenceEntity): Bitmap? = withContext(Dispatchers.IO) {
        BitmapFactory.decodeFile(evidence.derivativeFile)
    }

    companion object {
        const val MAX_FIELD_LENGTH = 400

        fun resolutionTypeFor(finding: Finding): String = when (finding.ruleId) {
            "R05" -> "confirmed_distinct"
            "R06" -> "confirmed_role"
            "R12" -> "external_review_done"
            else -> "acknowledged"
        }
    }
}
