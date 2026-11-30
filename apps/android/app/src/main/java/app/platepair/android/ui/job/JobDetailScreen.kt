package app.platepair.android.ui.job

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.platepair.android.ai.ExecutionLocation
import app.platepair.android.ai.displayLabel
import app.platepair.android.data.EvidenceEntity
import app.platepair.android.data.JobSnapshot
import app.platepair.android.data.RunEntity
import app.platepair.android.data.SOURCE_CANDIDATE
import app.platepair.android.data.SOURCE_MANUAL
import app.platepair.android.ui.appContainer
import app.platepair.android.ui.common.PlatePairTopBar
import app.platepair.android.ui.common.SectionCard
import app.platepair.android.ui.common.Tag
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.common.readinessColor
import app.platepair.android.ui.common.readinessLabel
import app.platepair.android.ui.common.severityColor
import app.platepair.android.ui.containerViewModel
import app.platepair.android.ui.theme.Amber
import app.platepair.android.ui.theme.Muted
import app.platepair.android.ui.theme.Teal
import app.platepair.domain.ActionKind
import app.platepair.domain.Finding
import app.platepair.domain.Requirement
import app.platepair.domain.RequirementKind
import app.platepair.domain.Requiredness
import app.platepair.domain.findingMessage
import app.platepair.domain.isMandatory
import app.platepair.domain.severityLabel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

@Composable
fun JobDetailScreen(jobId: String, onBack: () -> Unit, onExport: () -> Unit, onNewJob: () -> Unit) {
    val container = appContainer()
    val vm = containerViewModel(key = jobId) { JobDetailViewModel(jobId, it.repository, it.extraction, it::actorId) }
    val shareVm = containerViewModel(key = "share-$jobId") { ShareViewModel(jobId, it.account, it.syncRepository, it::scheduleShare) }
    val shareState by shareVm.state.collectAsStateWithLifecycle()
    val sharePrompt by shareVm.prompt.collectAsStateWithLifecycle()
    val snapshot by vm.snapshot.collectAsStateWithLifecycle()
    val ui by vm.ui.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val snackbar = remember { SnackbarHostState() }

    var pendingSlot by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingCapturePath by rememberSaveable { mutableStateOf<String?>(null) }
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    var resolving by rememberSaveable { mutableStateOf<String?>(null) }

    val requirementFor = { id: String? -> snapshot?.profile?.requirements?.find { it.id == id } }

    val pickPhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        val req = requirementFor(pendingSlot)
        if (uri != null && req != null) vm.addEvidence(req, uri)
        pendingSlot = null
    }
    val takePhoto = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { saved ->
        val req = requirementFor(pendingSlot)
        val file = pendingCapturePath?.let(::File)
        if (saved && req != null && file != null) {
            vm.addEvidence(req, Uri.fromFile(file), cleanup = file)
        } else {
            file?.delete()
        }
        pendingSlot = null
        pendingCapturePath = null
    }

    fun capture(requirement: Requirement) {
        val file = File(container.captureDir, "${UUID.randomUUID()}.jpg")
        pendingSlot = requirement.id
        pendingCapturePath = file.absolutePath
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        try {
            takePhoto.launch(uri)
        } catch (_: ActivityNotFoundException) {
            pendingSlot = null
            pendingCapturePath = null
        }
    }

    fun choose(requirement: Requirement) {
        pendingSlot = requirement.id
        pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
    }

    LaunchedEffect(ui.message) {
        ui.message?.let {
            snackbar.showSnackbar(it)
            vm.dismissMessage()
        }
    }

    Scaffold(
        topBar = {
            PlatePairTopBar(snapshot?.job?.reference ?: "Job", onBack) {
                TextButton(onClick = onExport, enabled = snapshot != null, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Export") }
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        val s = snapshot ?: return@Scaffold
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item { Summary(s) }
            item { OfficeDecisionBanner(s, shareState.officeReviews) }
            item {
                ShareCard(
                    snapshot = s,
                    state = shareState,
                    onShare = { workspace, submit -> shareVm.open(s, workspace, submit) },
                    onRetry = shareVm::retry,
                )
            }
            if (!vm.aiAvailable) {
                item {
                    SectionCard(Modifier.fillMaxWidth()) {
                        Text("Firebase is not configured for this build. AI reading is off. Capture, field entry, findings and export still work.", color = Amber)
                    }
                }
            }
            item { SectionTitle("Findings") }
            if (s.result.findings.isEmpty()) item { Text("No findings.", color = Muted) }
            items(s.result.findings, key = { it.id }) { finding ->
                FindingCard(
                    finding = finding,
                    snapshot = s,
                    onCapture = ::capture,
                    onEdit = { editing = it },
                    onResolve = { resolving = finding.id },
                    onOpenSource = {
                        s.profile.sourceRefs.firstOrNull()?.let { ref ->
                            try {
                                context.startActivity(Intent(Intent.ACTION_VIEW, ref.url.toUri()))
                            } catch (_: ActivityNotFoundException) {
                                vm.showMessage("No browser is available. Source: ${ref.url}")
                            }
                        }
                    },
                    onNewJob = onNewJob,
                    onExport = onExport,
                )
            }
            item { SectionTitle("Evidence") }
            items(s.profile.requirements.filter { it.kind == RequirementKind.PHOTO || it.kind == RequirementKind.DOCUMENT }, key = { "slot-${it.id}" }) { req ->
                EvidenceSlot(
                    requirement = req,
                    snapshot = s,
                    ui = ui,
                    aiAvailable = vm.aiAvailable,
                    onCapture = { capture(req) },
                    onChoose = { choose(req) },
                    onRead = { vm.read(it.id, secondOpinion = false) },
                    onSecondOpinion = { vm.read(it.id, secondOpinion = true) },
                    onRemove = vm::removeEvidence,
                )
            }
            item { SectionTitle("Fields") }
            items(s.profile.requirements.filter { it.kind == RequirementKind.FIELD || it.kind == RequirementKind.ATTESTATION }, key = { "field-${it.id}" }) { req ->
                FieldRow(
                    requirement = req,
                    snapshot = s,
                    onUseCandidate = { value -> vm.confirmField(req.key, value, SOURCE_CANDIDATE) },
                    onEdit = { editing = req.key },
                    onClear = { vm.clearField(req.key) },
                    onNotApplicable = { vm.markNotApplicable(req.key) },
                    onAttest = { vm.confirmField(req.key, "yes", SOURCE_MANUAL) },
                )
            }
        }

        editing?.let { key ->
            val req = s.profile.requirements.find { it.key == key }
            if (req != null) {
                FieldEditorDialog(
                    requirement = req,
                    initial = s.fields.find { it.key == key }?.confirmedValue.orEmpty(),
                    onDismiss = { editing = null },
                    onSave = { value ->
                        vm.confirmField(key, value, SOURCE_MANUAL)
                        editing = null
                    },
                )
            } else {
                editing = null
            }
        }
        resolving?.let { id ->
            val finding = s.result.findings.find { it.id == id }
            if (finding != null) {
                ResolveDialog(
                    finding = finding,
                    onDismiss = { resolving = null },
                    onSave = { note ->
                        vm.resolve(finding, note)
                        resolving = null
                    },
                )
            } else {
                resolving = null
            }
        }
        sharePrompt?.let { prompt ->
            ShareConsentDialog(
                prompt = prompt,
                labelFor = { key -> s.profile.requirements.find { it.key == key }?.label ?: key },
                onShare = shareVm::confirm,
                onKeepOnDevice = shareVm::dismiss,
            )
        }
        ui.consent?.let { prompt ->
            CloudConsentDialog(prompt = prompt, onAllow = { vm.allowCloud(prompt) }, onKeepOnDevice = vm::keepOnDevice)
        }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
}

@Composable
private fun Summary(s: JobSnapshot) {
    SectionCard(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(s.profile.label, style = MaterialTheme.typography.titleMedium)
            Text(
                readinessLabel(s.result.readiness),
                color = readinessColor(s.result.readiness),
                fontWeight = FontWeight.SemiBold,
            )
            Text("${s.result.openBlocking} must fix, ${s.result.openReview} need review, ${s.result.advisories} advisory", color = Muted)
            s.result.dueDate?.let { Text("Estimated filing date: $it", color = Muted) }
            Text("Revision ${s.job.revision}", style = MaterialTheme.typography.bodySmall, color = Muted)
        }
    }
}

@Composable
private fun FindingCard(
    finding: Finding,
    snapshot: JobSnapshot,
    onCapture: (Requirement) -> Unit,
    onEdit: (String) -> Unit,
    onResolve: () -> Unit,
    onOpenSource: () -> Unit,
    onNewJob: () -> Unit,
    onExport: () -> Unit,
) {
    val requirements = snapshot.profile.requirements
    val target = requirements.find { it.id == finding.action.requirementId }
    val resolved = finding.status == "resolved"
    SectionCard(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Tag(severityLabel(finding.severity), severityColor(finding.severity))
                if (resolved) Tag("Resolved", Teal)
            }
            Text(findingMessage(finding), style = MaterialTheme.typography.bodyMedium)
            finding.resolution?.let { Text("Note: ${it.note}", style = MaterialTheme.typography.bodySmall, color = Muted) }
            if (resolved) return@Column
            val label = finding.action.label
            when {
                finding.action.kind in setOf(ActionKind.CAPTURE, ActionKind.RETAKE) -> {
                    val slot = target?.takeIf { it.kind == RequirementKind.PHOTO || it.kind == RequirementKind.DOCUMENT }
                        ?: target?.role?.let { role -> requirements.find { it.role == role && it.kind == RequirementKind.PHOTO } }
                    if (slot != null) ActionButton(label) { onCapture(slot) }
                }
                finding.action.kind in setOf(ActionKind.ENTER, ActionKind.CONFIRM) && target != null &&
                    (target.kind == RequirementKind.FIELD || target.kind == RequirementKind.ATTESTATION) ->
                    ActionButton(label) { onEdit(target.key) }
                finding.action.kind == ActionKind.NEW_JOB -> ActionButton(label, onNewJob)
                finding.action.kind == ActionKind.RECOMPUTE -> ActionButton(label, onExport)
                finding.ruleId == "R09" -> ActionButton(label, onOpenSource)
            }
            if (finding.resolvable) {
                OutlinedButton(onClick = onResolve, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Record a review note") }
            }
        }
    }
}

@Composable
private fun ActionButton(label: String, onClick: () -> Unit) {
    Button(onClick = onClick, modifier = Modifier.heightIn(min = TouchTarget)) { Text(label) }
}

private fun requirednessLabel(r: Requirement): String = when (r.requiredness) {
    Requiredness.ISSUER_REQUIRED -> "Required by issuer"
    Requiredness.PRODUCT_REQUIRED -> "Required by PlatePair"
    Requiredness.ISSUER_GUIDANCE -> "Issuer guidance"
    Requiredness.RECOMMENDED -> "Recommended"
    Requiredness.INFORMATIONAL -> "Optional"
}

@Composable
private fun EvidenceSlot(
    requirement: Requirement,
    snapshot: JobSnapshot,
    ui: JobDetailUi,
    aiAvailable: Boolean,
    onCapture: () -> Unit,
    onChoose: () -> Unit,
    onRead: (EvidenceEntity) -> Unit,
    onSecondOpinion: (EvidenceEntity) -> Unit,
    onRemove: (EvidenceEntity) -> Unit,
) {
    val present = snapshot.activeEvidence.filter { it.requirementId == requirement.id }
    val busy = requirement.id in ui.busySlots
    SectionCard(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(requirement.label, style = MaterialTheme.typography.titleSmall)
            Text(requirednessLabel(requirement), color = if (isMandatory(requirement)) Amber else Muted, style = MaterialTheme.typography.labelMedium)
            if (requirement.description.isNotEmpty()) Text(requirement.description, style = MaterialTheme.typography.bodySmall, color = Muted)
            present.forEach { evidence ->
                HorizontalDivider()
                EvidenceItem(
                    evidence = evidence,
                    latestRun = snapshot.latestRunFor(evidence.id),
                    busy = evidence.id in ui.busyEvidence,
                    aiAvailable = aiAvailable,
                    cloudAllowed = evidence.sha256 in snapshot.consentedHashes,
                    onRead = { onRead(evidence) },
                    onSecondOpinion = { onSecondOpinion(evidence) },
                    onRemove = { onRemove(evidence) },
                )
            }
            if (busy) CircularProgressIndicator(Modifier.size(32.dp))
            val replace = requirement.maxCount == 1 && present.isNotEmpty()
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = onCapture, enabled = !busy, modifier = Modifier.heightIn(min = TouchTarget)) {
                    Text(if (replace) "Retake photo" else "Take photo")
                }
                OutlinedButton(onClick = onChoose, enabled = !busy, modifier = Modifier.heightIn(min = TouchTarget)) {
                    Text(if (replace) "Choose a different photo" else "Choose photo")
                }
            }
        }
    }
}

@Composable
private fun EvidenceItem(
    evidence: EvidenceEntity,
    latestRun: RunEntity?,
    busy: Boolean,
    aiAvailable: Boolean,
    cloudAllowed: Boolean,
    onRead: () -> Unit,
    onSecondOpinion: () -> Unit,
    onRemove: () -> Unit,
) {
    val thumbnail by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, evidence.derivativeFile) {
        value = withContext(Dispatchers.IO) {
            BitmapFactory.decodeFile(evidence.derivativeFile, BitmapFactory.Options().apply { inSampleSize = 8 })?.asImageBitmap()
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            thumbnail?.let { Image(it, contentDescription = "Evidence photo", modifier = Modifier.size(72.dp), contentScale = ContentScale.Crop) }
            Column {
                Text("SHA-256 ${evidence.sha256.take(12)}", style = MaterialTheme.typography.bodySmall, color = Muted)
                evidence.inferredKind?.let { Text("Looks like: ${it.replace('_', ' ')}", style = MaterialTheme.typography.bodySmall) }
                Text(runSummary(latestRun), style = MaterialTheme.typography.bodySmall, color = Muted)
                if (cloudAllowed) Text("Cloud allowed for this photo", style = MaterialTheme.typography.bodySmall, color = Amber)
            }
        }
        if (busy) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CircularProgressIndicator(Modifier.size(24.dp))
                Text("Reading", color = Muted)
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (aiAvailable) {
                Button(onClick = onRead, enabled = !busy, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Read on device") }
                OutlinedButton(onClick = onSecondOpinion, enabled = !busy, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Cloud second opinion") }
            }
            TextButton(onClick = onRemove, enabled = !busy, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Remove") }
        }
    }
}

private fun runSummary(run: RunEntity?): String {
    if (run == null) return "Not read yet"
    val location = run.executionLocation?.let { runCatching { ExecutionLocation.valueOf(it) }.getOrNull() }
    return when (run.status) {
        "succeeded" -> location?.displayLabel() ?: ExecutionLocation.UNVERIFIED.displayLabel()
        "invalid_output" -> "Last read returned an invalid format. ${(location ?: ExecutionLocation.UNVERIFIED).displayLabel()}"
        "on_device_unavailable" -> "Local AI was unavailable. Nothing was sent."
        else -> "Last read failed"
    }
}

@Composable
private fun FieldRow(
    requirement: Requirement,
    snapshot: JobSnapshot,
    onUseCandidate: (String) -> Unit,
    onEdit: () -> Unit,
    onClear: () -> Unit,
    onNotApplicable: () -> Unit,
    onAttest: () -> Unit,
) {
    val stored = snapshot.fields.find { it.key == requirement.key }
    val activeIds = snapshot.activeEvidence.associateBy { it.id }
    val candidates = snapshot.observations.filter { it.fieldKey == requirement.key && it.evidenceId in activeIds }
    val slotLabels = snapshot.profile.requirements.associate { it.id to it.label }
    val confirmed = stored?.confirmedValue
    SectionCard(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(requirement.label, style = MaterialTheme.typography.titleSmall)
            Row {
                Tag(requirednessLabel(requirement), if (isMandatory(requirement)) Amber else Muted)
                if (requirement.privacy == "restricted") Tag("Restricted", Muted)
            }
            when {
                stored?.notApplicable == true -> Text("Not applicable", color = Muted)
                requirement.kind == RequirementKind.ATTESTATION -> Text(if (confirmed == "yes") "Confirmed" else "Not confirmed", color = if (confirmed == "yes") Teal else Muted)
                confirmed != null -> Text("Confirmed: ${displayValue(requirement, confirmed)}", color = Teal, fontWeight = FontWeight.SemiBold)
                else -> Text("Not confirmed", color = Muted)
            }
            candidates.forEach { c ->
                val source = activeIds[c.evidenceId]?.let { slotLabels[it.requirementId] } ?: "evidence"
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            if (c.state == "visible") "Candidate: ${c.value}" else "Candidate: ${c.state.replace('_', ' ')}",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        Text("From $source", style = MaterialTheme.typography.bodySmall, color = Muted)
                    }
                    if (c.state == "visible" && c.value.isNotBlank() && c.value != confirmed) {
                        OutlinedButton(onClick = { onUseCandidate(c.value) }, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Use this value") }
                    }
                }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (requirement.kind == RequirementKind.ATTESTATION) {
                    if (confirmed != "yes") Button(onClick = onAttest, modifier = Modifier.heightIn(min = TouchTarget)) { Text("I confirm this") }
                } else {
                    OutlinedButton(onClick = onEdit, modifier = Modifier.heightIn(min = TouchTarget)) { Text(if (confirmed == null) "Enter value" else "Edit") }
                }
                if (confirmed != null || stored?.notApplicable == true) {
                    TextButton(onClick = onClear, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Clear") }
                }
                if (!isMandatory(requirement) && stored?.notApplicable != true) {
                    TextButton(onClick = onNotApplicable, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Not applicable") }
                }
            }
        }
    }
}

private fun displayValue(requirement: Requirement, value: String): String =
    requirement.enumValues?.find { it.value == value }?.label ?: value
