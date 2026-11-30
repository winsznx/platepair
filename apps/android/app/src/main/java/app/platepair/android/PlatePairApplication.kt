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
import android.content.Context
import app.platepair.android.data.SyncRepository
import app.platepair.android.firebase.AccountService
import app.platepair.android.sync.ShareWorker
import app.platepair.android.sync.WorkspaceSync
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.launch

class PlatePairApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        // App Check is installed inside initialize(), before any AI model can be created.
        val firebase = FirebaseBootstrap.initialize(this)
        container = AppContainer(this, firebase)
        container.startSharing(this)
    }
}

class AppContainer(private val app: Application, val firebase: FirebaseState) {
    private val evidenceFiles = EvidenceFiles(File(app.filesDir, "evidence"))
    private val database = PlatePairDatabase.create(app)

    val repository = JobRepository(database, ImageIngest(app.contentResolver, evidenceFiles), evidenceFiles)

    val syncRepository = SyncRepository(database)

    /** Null when Firebase is not configured: accounts and workspace sharing are then unavailable. */
    val account: AccountService? = if (firebase is FirebaseState.Ready) AccountService() else null

    val workspaceSync: WorkspaceSync? = if (firebase is FirebaseState.Ready) WorkspaceSync() else null

    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** Null when Firebase is not configured: inference is then unavailable and nothing is sent anywhere. */
    val extraction: ExtractionService? = if (firebase is FirebaseState.Ready) ExtractionService() else null

    val modelStatus: OnDeviceModelStatusReader? = extraction?.let { service -> OnDeviceModelStatusReader { service.onDeviceExtension() } }

    val exporter = PacketExporter(app)

    val captureDir: File = File(app.cacheDir, "capture").apply { mkdirs() }

    private val actorLock = Mutex()

    /** Who confirmed a value: the current Firebase user (anonymous if nobody signed in), otherwise this device. */
    suspend fun actorId(): String = actorLock.withLock {
        val uid = if (firebase is FirebaseState.Ready) FirebaseBootstrap.signInAnonymously() else null
        uid?.let { "firebase:$it" } ?: LOCAL_ACTOR
    }

    /** Schedules the outbox drain; WorkManager runs it once a network connection is available. */
    fun scheduleShare() = ShareWorker.enqueue(app)

    /** UID of a registered (non-anonymous) account, required for workspaces. */
    fun registeredUid(): String? = account?.current()?.takeIf { it.isRegistered }?.uid

    /**
     * Sends any queued shares and applies office decisions for jobs this account shared. Listeners follow the
     * signed-in account and its joined workspaces.
     */
    @OptIn(ExperimentalCoroutinesApi::class)
    fun startSharing(context: Context) {
        val accounts = account ?: return
        val sync = workspaceSync ?: return
        appScope.launch { if (syncRepository.hasSendableOps()) ShareWorker.enqueue(context) }
        appScope.launch {
            accounts.observe()
                .map { user -> user?.takeIf { it.isRegistered }?.uid }
                .distinctUntilChanged()
                .flatMapLatest { uid ->
                    if (uid == null) {
                        emptyFlow()
                    } else {
                        syncRepository.observeWorkspaces(uid).flatMapLatest { workspaces ->
                            workspaces.map { ws -> sync.watchMyShared(ws.id, uid).map { ws.id to it } }.merge()
                        }
                    }
                }
                .collect { (workspaceId, updates) ->
                    updates.forEach { syncRepository.applyRemoteDecision(workspaceId, it.jobId, it.review) }
                }
        }
    }

    private companion object {
        const val LOCAL_ACTOR = "this-device"
    }
}
