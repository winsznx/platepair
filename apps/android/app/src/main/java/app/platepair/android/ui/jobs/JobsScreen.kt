package app.platepair.android.ui.jobs

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import app.platepair.android.data.JobRepository
import app.platepair.android.ui.common.PlatePairTopBar
import app.platepair.android.ui.common.SectionCard
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.containerViewModel
import app.platepair.android.ui.theme.Muted
import app.platepair.domain.findProfile
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import java.text.DateFormat
import java.util.Date

data class JobListItem(val id: String, val reference: String, val profileLabel: String, val updated: String)

class JobsViewModel(repository: JobRepository) : ViewModel() {
    val jobs: StateFlow<List<JobListItem>?> = repository.observeJobs()
        .map { jobs ->
            val format = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT)
            jobs.map {
                JobListItem(
                    id = it.id,
                    reference = it.reference,
                    profileLabel = findProfile(it.profileId)?.label ?: it.profileId,
                    updated = format.format(Date(it.updatedAt)),
                )
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)
}

@Composable
fun JobsScreen(onCreateJob: () -> Unit, onOpenJob: (String) -> Unit, onOpenSettings: () -> Unit, onOpenTeam: () -> Unit) {
    val vm = containerViewModel { JobsViewModel(it.repository) }
    val jobs by vm.jobs.collectAsStateWithLifecycle()

    Scaffold(
        topBar = {
            PlatePairTopBar("Warranty jobs") {
                TextButton(onClick = onOpenTeam, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Team") }
                TextButton(onClick = onOpenSettings, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Device") }
            }
        },
    ) { padding ->
        val list = jobs
        when {
            list == null -> Unit
            list.isEmpty() -> EmptyJobs(Modifier.padding(padding), onCreateJob)
            else -> LazyColumn(
                modifier = Modifier.fillMaxSize().padding(padding),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item {
                    Button(onClick = onCreateJob, modifier = Modifier.fillMaxWidth().heightIn(min = TouchTarget)) { Text("Create job") }
                }
                items(list, key = { it.id }) { job ->
                    SectionCard(Modifier.fillMaxWidth().clickable { onOpenJob(job.id) }) {
                        Column(Modifier.heightIn(min = TouchTarget)) {
                            Text(job.reference, style = MaterialTheme.typography.titleMedium)
                            Text(job.profileLabel, style = MaterialTheme.typography.bodyMedium)
                            Text("Updated ${job.updated}", style = MaterialTheme.typography.bodySmall, color = Muted)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyJobs(modifier: Modifier, onCreateJob: () -> Unit) {
    Column(
        modifier = modifier.fillMaxSize().padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text("No warranty jobs yet.", style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        Text(
            "Create a job to collect the equipment, failed part and replacement evidence.",
            style = MaterialTheme.typography.bodyLarge,
            color = Muted,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(24.dp))
        Button(onClick = onCreateJob, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Create job") }
    }
}
