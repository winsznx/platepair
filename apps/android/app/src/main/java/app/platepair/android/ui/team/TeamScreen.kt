package app.platepair.android.ui.team

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import app.platepair.android.data.SyncRepository
import app.platepair.android.data.WorkspaceEntity
import app.platepair.android.firebase.AccountService
import app.platepair.android.firebase.AccountUser
import app.platepair.android.sync.SyncError
import app.platepair.android.sync.WorkspaceSync
import app.platepair.android.sync.inviteTokenFrom
import app.platepair.android.ui.common.PlatePairTopBar
import app.platepair.android.ui.common.SectionCard
import app.platepair.android.ui.common.TouchTarget
import app.platepair.android.ui.containerViewModel
import app.platepair.android.ui.theme.Muted
import app.platepair.android.ui.theme.Red
import app.platepair.android.ui.theme.Teal
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

data class JoinUi(val busy: Boolean = false, val error: String? = null, val joined: String? = null)

@OptIn(ExperimentalCoroutinesApi::class)
class TeamViewModel(
    private val account: AccountService?,
    private val sync: WorkspaceSync?,
    private val repository: SyncRepository,
) : ViewModel() {
    val user: StateFlow<AccountUser?> = (account?.observe() ?: flowOf(null))
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), account?.current())

    val workspaces: StateFlow<List<WorkspaceEntity>> = user
        .flatMapLatest { u -> if (u?.isRegistered == true) repository.observeWorkspaces(u.uid) else flowOf(emptyList()) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    private val _join = MutableStateFlow(JoinUi())
    val join: StateFlow<JoinUi> = _join.asStateFlow()

    fun join(link: String) {
        val service = sync ?: return
        val current = user.value?.takeIf { it.isRegistered } ?: run {
            _join.update { it.copy(error = "Create an account to accept an invitation.") }
            return
        }
        val token = inviteTokenFrom(link)
        if (token.isEmpty()) return
        viewModelScope.launch {
            _join.value = JoinUi(busy = true)
            try {
                val workspace = service.acceptInvite(current.uid, token, System.currentTimeMillis())
                repository.saveWorkspace(workspace)
                _join.value = JoinUi(joined = "You joined ${workspace.name} as ${workspace.role}.")
            } catch (e: CancellationException) {
                throw e
            } catch (e: SyncError) {
                _join.value = JoinUi(error = e.message)
            } catch (e: Exception) {
                _join.value = JoinUi(error = "This invitation is not valid.")
            }
        }
    }

    fun signOut() = account?.signOut()
}

@Composable
fun TeamScreen(onBack: () -> Unit, onSignIn: () -> Unit, onRegister: () -> Unit) {
    val vm = containerViewModel { TeamViewModel(it.account, it.workspaceSync, it.syncRepository) }
    val user by vm.user.collectAsStateWithLifecycle()
    val workspaces by vm.workspaces.collectAsStateWithLifecycle()
    val join by vm.join.collectAsStateWithLifecycle()
    var link by rememberSaveable { mutableStateOf("") }
    val configured = app.platepair.android.ui.appContainer().account != null

    Scaffold(topBar = { PlatePairTopBar("Team", onBack) }) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (!configured) {
                Text("Firebase is not configured for this build. Workspaces and sharing are unavailable. Everything else works on this device.")
                return@Column
            }
            SectionCard(Modifier.fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Account", style = MaterialTheme.typography.titleMedium)
                    val u = user
                    when {
                        u == null || u.isAnonymous -> {
                            Text("Using this device without an account. Jobs stay on this device.", color = Muted)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(onClick = onSignIn, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Sign in") }
                                OutlinedButton(onClick = onRegister, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Create account") }
                            }
                        }
                        else -> {
                            Text("Signed in as ${u.email ?: u.uid}")
                            if (!u.emailVerified) Text("Check your inbox to verify this email.", color = Muted, style = MaterialTheme.typography.bodySmall)
                            TextButton(onClick = { vm.signOut() }, modifier = Modifier.heightIn(min = TouchTarget)) { Text("Sign out") }
                        }
                    }
                }
            }
            SectionCard(Modifier.fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Workspaces", style = MaterialTheme.typography.titleMedium)
                    if (workspaces.isEmpty()) Text("You have not joined a workspace on this device.", color = Muted)
                    workspaces.forEach { Text("${it.name} (${it.role})") }
                }
            }
            SectionCard(Modifier.fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Join a workspace", style = MaterialTheme.typography.titleMedium)
                    if (user?.isRegistered != true) {
                        Text("Create an account to accept an invitation.", color = Muted)
                    } else {
                        OutlinedTextField(
                            value = link,
                            onValueChange = { link = it.take(500) },
                            label = { Text("Invitation link") },
                            supportingText = { Text("Paste the one-time link the workspace owner sent you.") },
                            isError = join.error != null,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        join.error?.let { Text(it, color = Red) }
                        join.joined?.let { Text(it, color = Teal) }
                        Text(
                            "Joining gives the workspace owner and reviewers access to the jobs you choose to share. Photos stay on your device.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                        )
                        Button(
                            onClick = { vm.join(link) },
                            enabled = !join.busy && link.isNotBlank(),
                            modifier = Modifier.heightIn(min = TouchTarget),
                        ) { Text(if (join.busy) "Joining" else "Join workspace") }
                    }
                }
            }
        }
    }
}
