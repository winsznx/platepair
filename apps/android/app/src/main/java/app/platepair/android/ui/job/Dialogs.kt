package app.platepair.android.ui.job

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.theme.Muted
import app.platepair.domain.FieldType
import app.platepair.domain.Finding
import app.platepair.domain.Requirement
import app.platepair.domain.findingMessage
import app.platepair.domain.isValidCalendarDate

@Composable
fun FieldEditorDialog(requirement: Requirement, initial: String, onDismiss: () -> Unit, onSave: (String) -> Unit) {
    var value by rememberSaveable(requirement.key) { mutableStateOf(initial) }
    val options = requirement.enumValues
    val isDate = requirement.fieldType == FieldType.DATE
    val dateProblem = isDate && value.isNotBlank() && !isValidCalendarDate(value.trim())
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(requirement.label) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (requirement.description.isNotEmpty()) Text(requirement.description, color = Muted)
                if (options != null) {
                    Column(Modifier.selectableGroup()) {
                        options.forEach { option ->
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = TouchTarget)
                                    .selectable(selected = value == option.value, onClick = { value = option.value }, role = Role.RadioButton),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                RadioButton(selected = value == option.value, onClick = null)
                                Text(option.label, modifier = Modifier.padding(start = 12.dp))
                            }
                        }
                    }
                } else {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.take(JobDetailViewModel.MAX_FIELD_LENGTH) },
                        singleLine = requirement.fieldType != FieldType.LONGTEXT,
                        label = { Text(if (isDate) "Date (YYYY-MM-DD)" else "Value") },
                        isError = dateProblem,
                        supportingText = {
                            when {
                                dateProblem -> Text("Enter a real calendar date as YYYY-MM-DD.")
                                requirement.fieldType == FieldType.SERIAL || requirement.fieldType == FieldType.MODEL ->
                                    Text("Type exactly what the plate shows. Letters O and I are kept distinct from 0 and 1.")
                                else -> Unit
                            }
                        },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = when (requirement.fieldType) {
                                FieldType.COUNT -> KeyboardType.Number
                                FieldType.DATE -> KeyboardType.Number
                                else -> KeyboardType.Text
                            },
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        },
        confirmButton = {
            TextButton(
                onClick = { onSave(value) },
                enabled = value.isNotBlank() && !dateProblem,
                modifier = Modifier.heightIn(min = TouchTarget),
            ) { Text("Confirm value") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Cancel") }
        },
    )
}

@Composable
fun ResolveDialog(finding: Finding, onDismiss: () -> Unit, onSave: (String) -> Unit) {
    var note by rememberSaveable(finding.id) { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Record a review note") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(findingMessage(finding), style = MaterialTheme.typography.bodyMedium)
                Text("Describe what you checked. The note is kept with the packet.", color = Muted)
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it.take(JobDetailViewModel.MAX_FIELD_LENGTH) },
                    label = { Text("What did you check?") },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { onSave(note) }, enabled = note.isNotBlank(), modifier = Modifier.heightIn(min = TouchTarget)) { Text("Save note") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Cancel") }
        },
    )
}

@Composable
fun CloudConsentDialog(prompt: ConsentPrompt, onAllow: () -> Unit, onKeepOnDevice: () -> Unit) {
    AlertDialog(
        onDismissRequest = onKeepOnDevice,
        title = { Text(if (prompt.secondOpinion) "Cloud second opinion" else "Local AI unavailable") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                prompt.reason?.let { Text(it, color = Muted) }
                Text(
                    if (prompt.secondOpinion) {
                        "Allow this evidence to be processed by cloud AI? The image and visible details will be sent to Google."
                    } else {
                        "Allow this evidence to be processed by cloud AI if local AI is unavailable? The image and visible details may be sent to Google."
                    },
                )
                Text("This permission covers this one photo only.", color = Muted, style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = {
            TextButton(onClick = onAllow, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Allow cloud for this evidence") }
        },
        dismissButton = {
            TextButton(onClick = onKeepOnDevice, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Keep on device") }
        },
    )
}
