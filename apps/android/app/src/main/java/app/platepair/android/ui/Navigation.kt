package app.platepair.android.ui

import androidx.compose.runtime.Composable
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import app.platepair.android.firebase.FirebaseState
import app.platepair.android.ui.export.ExportScreen
import app.platepair.android.ui.job.JobDetailScreen
import app.platepair.android.ui.jobs.JobsScreen
import app.platepair.android.ui.newjob.NewJobScreen
import app.platepair.android.ui.settings.FirebaseNoticeScreen
import app.platepair.android.ui.settings.DeviceSettingsScreen
import app.platepair.android.ui.team.AccountScreen
import app.platepair.android.ui.team.TeamScreen

private object Routes {
    const val NOTICE = "notice"
    const val JOBS = "jobs"
    const val NEW_JOB = "jobs/new"
    const val JOB = "jobs/{jobId}"
    const val EXPORT = "jobs/{jobId}/export"
    const val SETTINGS = "settings"
    const val TEAM = "team"
    const val SIGN_IN = "account/sign-in"
    const val REGISTER = "account/register"

    fun job(id: String) = "jobs/$id"
    fun export(id: String) = "jobs/$id/export"
}

@Composable
fun PlatePairNavHost() {
    val nav = rememberNavController()
    val firebase = appContainer().firebase
    val start = if (firebase is FirebaseState.Ready) Routes.JOBS else Routes.NOTICE
    val jobIdArg = listOf(navArgument("jobId") { type = NavType.StringType })

    NavHost(navController = nav, startDestination = start) {
        composable(Routes.NOTICE) {
            FirebaseNoticeScreen(
                state = firebase,
                onContinue = { nav.navigate(Routes.JOBS) { popUpTo(Routes.NOTICE) { inclusive = true } } },
            )
        }
        composable(Routes.JOBS) {
            JobsScreen(
                onCreateJob = { nav.navigate(Routes.NEW_JOB) },
                onOpenJob = { nav.navigate(Routes.job(it)) },
                onOpenSettings = { nav.navigate(Routes.SETTINGS) },
                onOpenTeam = { nav.navigate(Routes.TEAM) },
            )
        }
        composable(Routes.NEW_JOB) {
            NewJobScreen(
                onBack = { nav.popBackStack() },
                onCreated = { id -> nav.navigate(Routes.job(id)) { popUpTo(Routes.JOBS) } },
            )
        }
        composable(Routes.JOB, arguments = jobIdArg) { entry ->
            val jobId = entry.arguments?.getString("jobId").orEmpty()
            JobDetailScreen(
                jobId = jobId,
                onBack = { nav.popBackStack() },
                onExport = { nav.navigate(Routes.export(jobId)) },
                onNewJob = { nav.navigate(Routes.NEW_JOB) },
            )
        }
        composable(Routes.EXPORT, arguments = jobIdArg) { entry ->
            ExportScreen(jobId = entry.arguments?.getString("jobId").orEmpty(), onBack = { nav.popBackStack() })
        }
        composable(Routes.SETTINGS) {
            DeviceSettingsScreen(onBack = { nav.popBackStack() })
        }
        composable(Routes.TEAM) {
            TeamScreen(
                onBack = { nav.popBackStack() },
                onSignIn = { nav.navigate(Routes.SIGN_IN) },
                onRegister = { nav.navigate(Routes.REGISTER) },
            )
        }
        composable(Routes.SIGN_IN) {
            AccountScreen(register = false, onBack = { nav.popBackStack() }, onDone = { nav.popBackStack() })
        }
        composable(Routes.REGISTER) {
            AccountScreen(register = true, onBack = { nav.popBackStack() }, onDone = { nav.popBackStack() })
        }
    }
}
