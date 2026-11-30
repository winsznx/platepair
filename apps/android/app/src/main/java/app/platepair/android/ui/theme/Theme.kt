package app.platepair.android.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val Canvas = Color(0xFFF6F7F5)
val Ink = Color(0xFF142B2B)
val Teal = Color(0xFF14695D)
val Amber = Color(0xFF9A5700)
val Red = Color(0xFFB42318)
val Surface = Color(0xFFFFFFFF)
val Muted = Color(0xFF4F6262)
val Outline = Color(0xFFD5DBD8)

private val colors = lightColorScheme(
    primary = Teal,
    onPrimary = Color.White,
    secondary = Ink,
    onSecondary = Color.White,
    background = Canvas,
    onBackground = Ink,
    surface = Surface,
    onSurface = Ink,
    surfaceVariant = Color(0xFFEDF0EE),
    onSurfaceVariant = Muted,
    error = Red,
    onError = Color.White,
    outline = Outline,
)

@Composable
fun PlatePairTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = colors, content = content)
}
