package app.platepair.android.ui.common

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.platepair.android.ui.theme.Amber
import app.platepair.android.ui.theme.Muted
import app.platepair.android.ui.theme.Red
import app.platepair.android.ui.theme.Teal
import app.platepair.domain.Readiness
import app.platepair.domain.Severity

/** Minimum touch target for every interactive control. */
val TouchTarget = 48.dp

fun severityColor(severity: Severity): Color = when (severity) {
    Severity.BLOCKING -> Red
    Severity.REVIEW -> Amber
    Severity.ADVISORY -> Muted
}

fun readinessLabel(readiness: Readiness): String = when (readiness) {
    Readiness.INCOMPLETE -> "Incomplete"
    Readiness.NEEDS_CORRECTION -> "Needs correction"
    Readiness.READY_FOR_REVIEW -> "Ready for review"
}

fun readinessColor(readiness: Readiness): Color = when (readiness) {
    Readiness.INCOMPLETE -> Amber
    Readiness.NEEDS_CORRECTION -> Red
    Readiness.READY_FOR_REVIEW -> Teal
}

@Composable
fun Tag(text: String, color: Color, modifier: Modifier = Modifier) {
    Box(modifier = modifier.padding(end = 6.dp)) {
        Text(
            text = text,
            color = color,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
fun SectionCard(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Card(
        modifier = modifier,
        shape = RoundedCornerShape(10.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Box(Modifier.padding(16.dp)) { content() }
    }
}
