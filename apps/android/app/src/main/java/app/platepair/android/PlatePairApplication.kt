package app.platepair.android

import android.app.Application
import app.platepair.android.ai.ExtractionService
import app.platepair.android.ai.OnDeviceModelStatusReader
import app.platepair.android.capture.ImageIngest
import app.platepair.android.data.EvidenceFiles
import app.platepair.android.data.JobRepository
import app.platepair.android.data.PlatePairDatabase
import app.platepair.android.export.PacketExporter
import app.platepair.android.firebase.FirebaseBootstrap
import app.platepair.android.firebase.FirebaseState
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File

class PlatePairApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        // App Check is installed inside initialize(), before any AI model can be created.
        val firebase = FirebaseBootstrap.initialize(this)
        container = AppContainer(this, firebase)
    }
}

class AppContainer(app: Application, val firebase: FirebaseState) {
    private val evidenceFiles = EvidenceFiles(File(app.filesDir, "evidence"))
    private val database = PlatePairDatabase.create(app)

    val repository = JobRepository(database, ImageIngest(app.contentResolver, evidenceFiles), evidenceFiles)

    /** Null when Firebase is not configured: inference is then unavailable and nothing is sent anywhere. */
    val extraction: ExtractionService? = if (firebase is FirebaseState.Ready) ExtractionService() else null

    val modelStatus: OnDeviceModelStatusReader? = extraction?.let { service -> OnDeviceModelStatusReader { service.onDeviceExtension() } }

    val exporter = PacketExporter(app)

    val captureDir: File = File(app.cacheDir, "capture").apply { mkdirs() }

    private val actorLock = Mutex()
    private var actor: String? = null

    /** Who confirmed a value: the anonymous Firebase user when sign-in works, otherwise this device. */
    suspend fun actorId(): String = actorLock.withLock {
        actor ?: run {
            val uid = if (firebase is FirebaseState.Ready) FirebaseBootstrap.signInAnonymously() else null
            (uid?.let { "firebase:$it" } ?: LOCAL_ACTOR).also { actor = it }
        }
    }

    private companion object {
        const val LOCAL_ACTOR = "this-device"
    }
}
