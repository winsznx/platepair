package app.platepair.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import app.platepair.android.ui.PlatePairNavHost
import app.platepair.android.ui.theme.PlatePairTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            PlatePairTheme {
                PlatePairNavHost()
            }
        }
    }
}
