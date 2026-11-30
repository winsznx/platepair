package app.platepair.android.firebase

import android.content.Context
import android.util.Log
import app.platepair.android.BuildConfig
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.appcheck.appCheck
import com.google.firebase.auth.auth
import com.google.firebase.firestore.firestore
import com.google.firebase.firestore.firestoreSettings
import com.google.firebase.firestore.memoryCacheSettings
import kotlinx.coroutines.tasks.await
import kotlin.coroutines.cancellation.CancellationException

sealed interface FirebaseState {
    /** One or more firebase.* keys were empty in local.properties when this build was made. */
    data class NotConfigured(val missingKeys: List<String>) : FirebaseState

    data class Ready(val appCheckProvider: String) : FirebaseState

    data class Failed(val detail: String) : FirebaseState
}

/**
 * Initializes Firebase from BuildConfig values (no google-services plugin) and installs App Check
 * before any AI model can be created.
 */
object FirebaseBootstrap {
    private const val TAG = "FirebaseBootstrap"

    fun initialize(context: Context): FirebaseState {
        val values = mapOf(
            "firebase.apiKey" to BuildConfig.FIREBASE_API_KEY,
            "firebase.appId" to BuildConfig.FIREBASE_APP_ID,
            "firebase.projectId" to BuildConfig.FIREBASE_PROJECT_ID,
            "firebase.storageBucket" to BuildConfig.FIREBASE_STORAGE_BUCKET,
            "firebase.gcmSenderId" to BuildConfig.FIREBASE_GCM_SENDER_ID,
        )
        val missing = values.filterValues { it.isBlank() }.keys.toList()
        if (missing.isNotEmpty()) return FirebaseState.NotConfigured(missing)

        return try {
            val options = FirebaseOptions.Builder()
                .setApiKey(BuildConfig.FIREBASE_API_KEY)
                .setApplicationId(BuildConfig.FIREBASE_APP_ID)
                .setProjectId(BuildConfig.FIREBASE_PROJECT_ID)
                .setStorageBucket(BuildConfig.FIREBASE_STORAGE_BUCKET)
                .setGcmSenderId(BuildConfig.FIREBASE_GCM_SENDER_ID)
                .build()
            if (FirebaseApp.getApps(context).isEmpty()) FirebaseApp.initializeApp(context, options)
            Firebase.appCheck.installAppCheckProviderFactory(appCheckProviderFactory())
            // Shared projections are small and already stored in Room; keep no Firestore cache on disk.
            Firebase.firestore.firestoreSettings = firestoreSettings { setLocalCacheSettings(memoryCacheSettings {}) }
            FirebaseState.Ready(APP_CHECK_PROVIDER_NAME)
        } catch (e: IllegalArgumentException) {
            Log.e(TAG, "Firebase options rejected", e)
            FirebaseState.Failed(e.message ?: "Firebase options were rejected")
        } catch (e: IllegalStateException) {
            Log.e(TAG, "Firebase initialization failed", e)
            FirebaseState.Failed(e.message ?: "Firebase initialization failed")
        }
    }

    /** Current account, or a new anonymous session used to attribute confirmations. Null when sign-in is unavailable. */
    suspend fun signInAnonymously(): String? = try {
        Firebase.auth.currentUser?.uid ?: Firebase.auth.signInAnonymously().await().user?.uid
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w(TAG, "Anonymous sign-in unavailable", e)
        null
    }
}
