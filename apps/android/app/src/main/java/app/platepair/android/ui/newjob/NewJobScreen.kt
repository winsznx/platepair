package app.platepair.android.ui.newjob

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import app.platepair.android.ui.appContainer
import app.platepair.android.ui.common.PlatePairTopBar
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.theme.Muted
import app.platepair.domain.BUILTIN_PROFILES
import app.platepair.domain.cleanText
import kotlinx.coroutines.launch

private const val MAX_REFERENCE_LENGTH = 80

@Composable
fun NewJobScreen(onBack: () -> Unit, onCreated: (String) -> Unit) {
    val repository = appContainer().repository
    val scope = rememberCoroutineScope()
    var profileId by rememberSaveable { mutableStateOf(BUILTIN_PROFILES.first().id) }
    var reference by rememberSaveable { mutableStateOf("") }
    var creating by rememberSaveable { mutableStateOf(false) }
    val cleanReference = cleanText(reference, MAX_REFERENCE_LENGTH)

    Scaffold(topBar = { PlatePairTopBar("New job", onBack) }) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text("Claim profile", style = MaterialTheme.typography.titleMedium)
            Column(Modifier.selectableGroup()) {
                BUILTIN_PROFILES.forEach { profile ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = TouchTarget)
                            .selectable(selected = profile.id == profileId, onClick = { profileId = profile.id }, role = Role.RadioButton),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(selected = profile.id == profileId, onClick = null)
                        Column(Modifier.padding(start = 12.dp, top = 8.dp, bottom = 8.dp)) {
                            Text(profile.label, style = MaterialTheme.typography.bodyLarge)
                            Text(profile.applicantRole, style = MaterialTheme.typography.bodySmall, color = Muted)
                        }
                    }
                }
            }
            OutlinedTextField(
                value = reference,
                onValueChange = { reference = it.take(MAX_REFERENCE_LENGTH) },
                label = { Text("Job reference") },
                supportingText = { Text("Your work order or ticket number. Avoid homeowner names here.") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = {
                    val profile = BUILTIN_PROFILES.first { it.id == profileId }
                    creating = true
                    scope.launch { onCreated(repository.createJob(profile, cleanReference)) }
                },
                enabled = cleanReference.isNotEmpty() && !creating,
                modifier = Modifier.fillMaxWidth().heightIn(min = TouchTarget),
            ) { Text("Create job") }
        }
    }
}
