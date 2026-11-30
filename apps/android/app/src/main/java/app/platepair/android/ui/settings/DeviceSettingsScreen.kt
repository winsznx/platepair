package app.platepair.android.ui.settings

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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import app.platepair.android.ai.CLOUD_MODEL_NAME
import app.platepair.android.ai.LocalModelState
import app.platepair.android.ai.LocalModelStatus
import app.platepair.android.ai.ModelDownloadProgress
import app.platepair.android.ai.OnDeviceModelStatusReader
import app.platepair.android.firebase.FirebaseState
import app.platepair.android.ui.common.PlatePairTopBar
import app.platepair.android.ui.common.SectionCard
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.containerViewModel
import app.platepair.android.ui.theme.Muted
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.launch

data class DeviceSettingsState(
    val checking: Boolean = false,
    val status: LocalModelStatus? = null,
    val download: String? = null,
    val downloading: Boolean = false,
)

class DeviceSettingsViewModel(private val reader: OnDeviceModelStatusReader?) : ViewModel() {
    private val _state = MutableStateFlow(DeviceSettingsState())
    val state: StateFlow<DeviceSettingsState> = _state.asStateFlow()
    private var downloadJob: Job? = null

    fun refresh() {
        val source = reader ?: return
        viewModelScope.launch {
            _state.value = _state.value.copy(checking = true)
            _state.value = _state.value.copy(checking = false, status = source.read())
        }
    }

    fun download() {
        val source = reader ?: return
        if (downloadJob?.isActive == true) return
        downloadJob = viewModelScope.launch {
            _state.value = _state.value.copy(downloading = true, download = "Starting download")
            source.download()
                .catch { e -> _state.value = _state.value.copy(download = "Download failed: ${e.message ?: "unknown error"}") }
                .collect { progress ->
                    val text = when (progress) {
                        is ModelDownloadProgress.Started -> "Downloading ${megabytes(progress.bytesToDownload)}"
                        is ModelDownloadProgress.InProgress -> "Downloaded ${megabytes(progress.bytesDownloaded)}"
                        ModelDownloadProgress.Completed -> "Download complete"
                        is ModelDownloadProgress.Failed -> "Download failed: ${progress.detail}"
                    }
                    _state.value = _state.value.copy(download = text)
                }
            _state.value = _state.value.copy(downloading = false, status = source.read())
        }
    }

    private fun megabytes(bytes: Long) = "%.1f MB".format(bytes / 1_048_576.0)
}

@Composable
fun DeviceSettingsScreen(onBack: () -> Unit) {
    val vm = containerViewModel { DeviceSettingsViewModel(it.modelStatus) }
    val firebase = app.platepair.android.ui.appContainer().firebase
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { vm.refresh() }

    Scaffold(topBar = { PlatePairTopBar("Device and AI", onBack) }) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SectionCard(Modifier.fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("On-device model", style = MaterialTheme.typography.titleMedium)
                    if (firebase !is FirebaseState.Ready) {
                        Text("Status: unknown. Firebase is not configured for this build, so the on-device SDK is not running.")
                    } else {
                        val status = state.status
                        Text(
                            when {
                                state.checking && status == null -> "Checking"
                                status == null -> "Status: unknown"
                                else -> "Status: ${describe(status.state)}"
                            },
                        )
                        status?.modelName?.let { Text("Model: $it", color = Muted) }
                        status?.detail?.let { Text(it, color = Muted, style = MaterialTheme.typography.bodySmall) }
                        state.download?.let { Text(it, color = Muted) }
                        OutlinedButton(onClick = vm::refresh, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Check again") }
                        if (status?.state == LocalModelState.DOWNLOADABLE) {
                            Button(onClick = vm::download, enabled = !state.downloading, modifier = Modifier.heightIn(min = TouchTarget)) {
                                Text("Download on-device model")
                            }
                        }
                    }
                }
            }
            SectionCard(Modifier.fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Privacy routing", style = MaterialTheme.typography.titleMedium)
                    Text("Evidence is read on this device only. Nothing is sent to cloud AI unless you allow it for one specific photo.")
                    Text("Cloud model used only with your permission: $CLOUD_MODEL_NAME", color = Muted)
                    Text("Each read shows where it ran, as reported by the Firebase AI Logic SDK.", color = Muted)
                }
            }
            SectionCard(Modifier.fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Firebase", style = MaterialTheme.typography.titleMedium)
                    Text(
                        when (firebase) {
                            is FirebaseState.Ready -> "Configured. App Check: ${firebase.appCheckProvider}."
                            is FirebaseState.NotConfigured -> "Firebase is not configured for this build."
                            is FirebaseState.Failed -> "Firebase failed to start: ${firebase.detail}"
                        },
                    )
                }
            }
        }
    }
}

private fun describe(state: LocalModelState): String = when (state) {
    LocalModelState.AVAILABLE -> "ready on this device"
    LocalModelState.DOWNLOADABLE -> "supported, not downloaded yet"
    LocalModelState.DOWNLOADING -> "downloading"
    LocalModelState.UNAVAILABLE -> "not supported on this device"
    LocalModelState.UNKNOWN -> "unknown"
}
