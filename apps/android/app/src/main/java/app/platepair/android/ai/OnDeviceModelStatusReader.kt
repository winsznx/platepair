package app.platepair.android.ai

import com.google.firebase.ai.DownloadStatus
import com.google.firebase.ai.OnDeviceExtension
import com.google.firebase.ai.OnDeviceModelStatus
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.map
import kotlin.coroutines.cancellation.CancellationException

enum class LocalModelState { AVAILABLE, DOWNLOADABLE, DOWNLOADING, UNAVAILABLE, UNKNOWN }

data class LocalModelStatus(val state: LocalModelState, val detail: String? = null, val modelName: String? = null)

sealed interface ModelDownloadProgress {
    data class Started(val bytesToDownload: Long) : ModelDownloadProgress
    data class InProgress(val bytesDownloaded: Long) : ModelDownloadProgress
    data object Completed : ModelDownloadProgress
    data class Failed(val detail: String) : ModelDownloadProgress
}

/** Reads on-device model readiness through the model's OnDeviceExtension (Firebase AI Logic over ML Kit and AICore). */
class OnDeviceModelStatusReader(private val extension: () -> OnDeviceExtension?) {
    suspend fun read(): LocalModelStatus {
        val onDevice = extension() ?: return LocalModelStatus(LocalModelState.UNKNOWN, "The on-device extension is not installed in this build.")
        return try {
            val state = when (onDevice.checkStatus()) {
                OnDeviceModelStatus.AVAILABLE -> LocalModelState.AVAILABLE
                OnDeviceModelStatus.DOWNLOADABLE -> LocalModelState.DOWNLOADABLE
                OnDeviceModelStatus.DOWNLOADING -> LocalModelState.DOWNLOADING
                OnDeviceModelStatus.UNAVAILABLE -> LocalModelState.UNAVAILABLE
                else -> LocalModelState.UNKNOWN
            }
            val name = if (state == LocalModelState.AVAILABLE) runCatchingName(onDevice) else null
            LocalModelStatus(state, modelName = name)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            LocalModelStatus(LocalModelState.UNKNOWN, e.message ?: e.javaClass.simpleName)
        }
    }

    private suspend fun runCatchingName(onDevice: OnDeviceExtension): String? = try {
        onDevice.getModelName()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    fun download(): Flow<ModelDownloadProgress> {
        val onDevice = extension() ?: return emptyFlow()
        return onDevice.download().map { status ->
            when (status) {
                is DownloadStatus.DownloadStarted -> ModelDownloadProgress.Started(status.bytesToDownload)
                is DownloadStatus.DownloadInProgress -> ModelDownloadProgress.InProgress(status.totalBytesDownloaded)
                is DownloadStatus.DownloadCompleted -> ModelDownloadProgress.Completed
                is DownloadStatus.DownloadFailed -> ModelDownloadProgress.Failed(status.exception.message ?: "Download failed")
                else -> ModelDownloadProgress.Failed("Unrecognized download status")
            }
        }
    }
}
