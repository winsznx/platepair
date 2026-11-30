package app.platepair.android.ui.export

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import app.platepair.android.data.JobRepository
import app.platepair.android.data.JobSnapshot
import app.platepair.android.export.ExportedPacket
import app.platepair.android.export.PACKET_DISCLAIMER
import app.platepair.android.export.PacketExporter
import app.platepair.android.ui.common.PlatePairTopBar
import app.platepair.android.ui.common.SectionCard
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.common.readinessColor
import app.platepair.android.ui.common.readinessLabel
import app.platepair.android.ui.containerViewModel
import app.platepair.android.ui.theme.Muted
import app.platepair.android.ui.theme.Red
import app.platepair.domain.Readiness
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException

data class ExportUi(val working: Boolean = false, val packet: ExportedPacket? = null, val message: String? = null)

class ExportViewModel(
    private val jobId: String,
    private val repository: JobRepository,
    private val exporter: PacketExporter,
) : ViewModel() {
    val snapshot: StateFlow<JobSnapshot?> = repository.observeSnapshot(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)
    private val _ui = MutableStateFlow(ExportUi())
    val ui: StateFlow<ExportUi> = _ui.asStateFlow()

    fun markReviewed() {
        val s = snapshot.value ?: return
        if (s.result.readiness != Readiness.READY_FOR_REVIEW) return
        viewModelScope.launch {
            repository.markReviewed(jobId)
            _ui.update { it.copy(packet = null) }
        }
    }

    fun export() {
        val s = snapshot.value ?: return
        viewModelScope.launch {
            _ui.update { it.copy(working = true, message = null) }
            try {
                val packet = exporter.export(s)
                _ui.update { it.copy(working = false, packet = packet) }
            } catch (e: IOException) {
                _ui.update { it.copy(working = false, message = "The packet could not be written: ${e.message}") }
            }
        }
    }

    fun saveTo(uri: Uri, contentResolver: android.content.ContentResolver) {
        val packet = _ui.value.packet ?: return
        viewModelScope.launch {
            val message = withContext(Dispatchers.IO) {
                try {
                    val out = contentResolver.openOutputStream(uri) ?: return@withContext "The destination could not be opened."
                    out.use { stream -> packet.zip.inputStream().use { it.copyTo(stream) } }
                    "Saved ${packet.fileName}"
                } catch (e: IOException) {
                    "Saving failed: ${e.message}"
                }
            }
            _ui.update { it.copy(message = message) }
        }
    }

    fun showMessage(text: String) = _ui.update { it.copy(message = text) }
}

@Composable
fun ExportScreen(jobId: String, onBack: () -> Unit) {
    val vm = containerViewModel(key = "export-$jobId") { ExportViewModel(jobId, it.repository, it.exporter) }
    val snapshot by vm.snapshot.collectAsStateWithLifecycle()
    val ui by vm.ui.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri != null) vm.saveTo(uri, context.contentResolver)
    }

    Scaffold(topBar = { PlatePairTopBar("Export packet", onBack) }) { padding ->
        val s = snapshot ?: return@Scaffold
        val ready = s.result.readiness == Readiness.READY_FOR_REVIEW
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SectionCard(Modifier.fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(s.profile.label, style = MaterialTheme.typography.titleMedium)
                    Text(readinessLabel(s.result.readiness), color = readinessColor(s.result.readiness), fontWeight = FontWeight.SemiBold)
                    Text("${s.result.openBlocking} must fix, ${s.result.openReview} need review", color = Muted)
                    if (s.isReviewed) {
                        Text("Revision ${s.job.revision} is marked reviewed. The packet is exported without the DRAFT mark.")
                    } else {
                        Text("Packets are marked DRAFT until every open item is cleared and you mark this revision reviewed.", color = Red)
                    }
                    Text(PACKET_DISCLAIMER, style = MaterialTheme.typography.bodySmall, color = Muted)
                }
            }
            if (!s.isReviewed) {
                OutlinedButton(
                    onClick = vm::markReviewed,
                    enabled = ready,
                    modifier = Modifier.fillMaxWidth().heightIn(min = TouchTarget),
                ) { Text("Mark revision ${s.job.revision} reviewed") }
            }
            Button(onClick = vm::export, enabled = !ui.working, modifier = Modifier.fillMaxWidth().heightIn(min = TouchTarget)) {
                Text(if (ui.working) "Creating packet" else "Create packet")
            }
            ui.packet?.let { packet ->
                SectionCard(Modifier.fillMaxWidth()) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(packet.fileName, style = MaterialTheme.typography.titleSmall)
                        Text("${packet.entries} files: PDF summary, JSON record, evidence images and a SHA-256 manifest.", color = Muted)
                        Button(
                            onClick = {
                                val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", packet.zip)
                                val send = Intent(Intent.ACTION_SEND).apply {
                                    type = "application/zip"
                                    putExtra(Intent.EXTRA_STREAM, uri)
                                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                }
                                try {
                                    context.startActivity(Intent.createChooser(send, "Share packet"))
                                } catch (_: ActivityNotFoundException) {
                                    vm.showMessage("No app on this device can receive the packet. Use Save to device.")
                                }
                            },
                            modifier = Modifier.fillMaxWidth().heightIn(min = TouchTarget),
                        ) { Text("Share packet") }
                        OutlinedButton(
                            onClick = { save.launch(packet.fileName) },
                            modifier = Modifier.fillMaxWidth().heightIn(min = TouchTarget),
                        ) { Text("Save to device") }
                    }
                }
            }
            ui.message?.let { Text(it, color = Muted) }
        }
    }
}
