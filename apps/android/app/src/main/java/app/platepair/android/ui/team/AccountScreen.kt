package app.platepair.android.ui.team

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import app.platepair.android.firebase.MIN_PASSWORD_LENGTH
import app.platepair.android.firebase.authErrorMessage
import app.platepair.android.ui.appContainer
import app.platepair.android.ui.common.PlatePairTopBar
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.theme.Muted
import app.platepair.android.ui.theme.Red
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/** Sign in or create an email account. [register] picks the starting mode. */
@Composable
fun AccountScreen(register: Boolean, onBack: () -> Unit, onDone: () -> Unit) {
    val account = appContainer().account
    val scope = rememberCoroutineScope()
    var creating by rememberSaveable { mutableStateOf(register) }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var busy by rememberSaveable { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    var notice by rememberSaveable { mutableStateOf<String?>(null) }
    val tooShort = creating && password.isNotEmpty() && password.length < MIN_PASSWORD_LENGTH

    fun run(action: suspend () -> Unit, after: () -> Unit) {
        busy = true
        error = null
        scope.launch {
            try {
                action()
                after()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = authErrorMessage(e)
            } finally {
                busy = false
            }
        }
    }

    Scaffold(topBar = { PlatePairTopBar(if (creating) "Create account" else "Sign in", onBack) }) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (account == null) {
                Text("Firebase is not configured for this build. Accounts are unavailable.")
                return@Column
            }
            Text(
                "An account is needed only to join a workspace and share jobs with your office. Evidence photos stay on this device.",
                color = Muted,
            )
            OutlinedTextField(
                value = email,
                onValueChange = { email = it.take(254) },
                label = { Text("Email") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = password,
                onValueChange = { password = it.take(128) },
                label = { Text("Password") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                isError = tooShort,
                supportingText = { if (creating) Text(if (tooShort) "Use a password with at least 8 characters." else "At least 8 characters.") },
                modifier = Modifier.fillMaxWidth(),
            )
            error?.let { Text(it, color = Red) }
            notice?.let { Text(it, color = Muted) }
            Button(
                onClick = {
                    if (creating) run({ account.register(email, password) }, onDone) else run({ account.signIn(email, password) }, onDone)
                },
                enabled = !busy && email.isNotBlank() && (if (creating) password.length >= MIN_PASSWORD_LENGTH else password.isNotEmpty()),
                modifier = Modifier.fillMaxWidth().heightIn(min = TouchTarget),
            ) { Text(if (creating) "Create account" else "Sign in") }
            if (!creating) {
                TextButton(
                    onClick = { run({ account.resetPassword(email) }) { notice = "If an account exists for this email, a reset link is on its way." } },
                    enabled = !busy && email.isNotBlank(),
                    modifier = Modifier.heightIn(min = TouchTarget),
                ) { Text("Send a password reset email") }
            }
            TextButton(
                onClick = {
                    creating = !creating
                    error = null
                    notice = null
                },
                modifier = Modifier.heightIn(min = TouchTarget),
            ) { Text(if (creating) "I already have an account" else "Create an account") }
            if (creating) {
                Text("We send a verification email after you create the account.", style = MaterialTheme.typography.bodySmall, color = Muted)
            }
        }
    }
}
