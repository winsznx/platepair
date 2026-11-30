package app.platepair.android.firebase

import com.google.firebase.appcheck.AppCheckProviderFactory
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory

/**
 * Debug builds use the App Check debug provider. The debug secret is generated on the device and printed
 * to logcat; register it in the Firebase console. No token is stored in source.
 */
internal fun appCheckProviderFactory(): AppCheckProviderFactory = DebugAppCheckProviderFactory.getInstance()

internal const val APP_CHECK_PROVIDER_NAME = "Debug provider"
