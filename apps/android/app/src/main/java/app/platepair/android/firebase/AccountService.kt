package app.platepair.android.firebase

import com.google.firebase.Firebase
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.FirebaseTooManyRequestsException
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseAuthWeakPasswordException
import com.google.firebase.auth.auth
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.tasks.await

const val MIN_PASSWORD_LENGTH = 8

data class AccountUser(val uid: String, val email: String?, val isAnonymous: Boolean, val emailVerified: Boolean) {
    /** Workspaces require a registered (email) account; anonymous sessions stay local. */
    val isRegistered: Boolean get() = !isAnonymous
}

/** Email and password accounts for workspace sharing. Anonymous sign-in remains for local attribution only. */
class AccountService(private val auth: FirebaseAuth = Firebase.auth) {
    fun current(): AccountUser? = auth.currentUser?.let { AccountUser(it.uid, it.email, it.isAnonymous, it.isEmailVerified) }

    fun observe(): Flow<AccountUser?> = callbackFlow {
        val listener = FirebaseAuth.AuthStateListener { trySend(current()) }
        auth.addAuthStateListener(listener)
        awaitClose { auth.removeAuthStateListener(listener) }
    }.distinctUntilChanged()

    suspend fun signIn(email: String, password: String) {
        auth.signInWithEmailAndPassword(email.trim(), password).await()
    }

    suspend fun register(email: String, password: String) {
        if (password.length < MIN_PASSWORD_LENGTH) throw IllegalArgumentException(WEAK_PASSWORD)
        val result = auth.createUserWithEmailAndPassword(email.trim(), password).await()
        result.user?.sendEmailVerification()?.await()
    }

    suspend fun resetPassword(email: String) {
        auth.sendPasswordResetEmail(email.trim()).await()
    }

    fun signOut() = auth.signOut()

    companion object {
        const val WEAK_PASSWORD = "Use a password with at least 8 characters."
    }
}

/** Same copy as authErrorMessage in apps/web/src/features/auth/auth.tsx. */
fun authErrorMessage(error: Throwable): String = when (error) {
    is FirebaseAuthWeakPasswordException -> AccountService.WEAK_PASSWORD
    is FirebaseAuthUserCollisionException -> "An account with this email already exists. Sign in instead."
    is FirebaseAuthInvalidUserException -> "The email or password is not correct."
    is FirebaseAuthInvalidCredentialsException ->
        if (error.errorCode == "ERROR_INVALID_EMAIL") "Enter a valid email address." else "The email or password is not correct."
    is FirebaseNetworkException -> "You are offline. Connect to sign in."
    is FirebaseTooManyRequestsException -> "Too many attempts. Wait a few minutes and try again."
    is FirebaseAuthException -> when (error.errorCode) {
        "ERROR_OPERATION_NOT_ALLOWED", "ERROR_ADMIN_RESTRICTED_OPERATION" -> "This sign-in method is not enabled for this project."
        else -> "Something went wrong. Try again."
    }
    is IllegalArgumentException -> error.message ?: "Something went wrong. Try again."
    else -> "Something went wrong. Try again."
}
