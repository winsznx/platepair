package app.platepair.android.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.platepair.android.firebase.FirebaseState
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.theme.Muted

@Composable
fun FirebaseNoticeScreen(state: FirebaseState, onContinue: () -> Unit) {
    Scaffold { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp, alignment = androidx.compose.ui.Alignment.CenterVertically),
        ) {
            Text("Firebase is not configured for this build", style = MaterialTheme.typography.headlineSmall)
            Text(
                "AI reading and sign-in are turned off. You can still capture evidence, enter and confirm fields, " +
                    "see findings and export a packet on this device.",
                style = MaterialTheme.typography.bodyLarge,
            )
            when (state) {
                is FirebaseState.NotConfigured -> Text(
                    "Missing in local.properties: ${state.missingKeys.joinToString(", ")}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                )
                is FirebaseState.Failed -> Text("Initialization error: ${state.detail}", style = MaterialTheme.typography.bodyMedium, color = Muted)
                is FirebaseState.Ready -> Unit
            }
            Button(onClick = onContinue, modifier = Modifier.fillMaxWidth().heightIn(min = TouchTarget)) {
                Text("Continue without AI")
            }
        }
    }
}
