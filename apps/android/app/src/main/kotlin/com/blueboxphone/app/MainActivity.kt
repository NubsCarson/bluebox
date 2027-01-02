package com.blueboxphone.app

import android.app.Application
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.viewModelScope
import com.blueboxphone.app.core.AndroidPreferencesStore
import com.blueboxphone.app.core.BlueboxStore
import com.blueboxphone.app.core.EncryptedPersistentCookieJar
import com.blueboxphone.app.core.KeystoreTokenStore
import com.blueboxphone.app.core.OkHttpTransport
import com.blueboxphone.app.ui.RootScreen
import com.blueboxphone.app.ui.theme.BlueboxTheme
import kotlinx.coroutines.launch

class BlueboxAppViewModel(application: Application) : AndroidViewModel(application) {
    private val tokenStore = KeystoreTokenStore(application)
    private val cookieJar = EncryptedPersistentCookieJar(application)
    private val preferencesStore = AndroidPreferencesStore(application)
    private val httpClient = OkHttpTransport.createDefault(cookieJar)
    private val transport = OkHttpTransport(httpClient)

    val store = BlueboxStore(
        scope = viewModelScope,
        transport = transport,
        tokenStore = tokenStore,
        cookieStore = cookieJar,
        preferencesStore = preferencesStore,
    )

    override fun onCleared() {
        store.stopBackgroundTasks()
        super.onCleared()
    }
}

class MainActivity : ComponentActivity() {
    private val viewModel: BlueboxAppViewModel by viewModels()
    private var hasSeenFirstResume = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.parseColor("#FF181310")),
        )

        lifecycleScope.launch {
            viewModel.store.bootstrapIfNeeded()
            intent?.dataString?.let { deepLink ->
                viewModel.store.handleDeepLink(deepLink)
            }
        }

        lifecycle.addObserver(
            LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_RESUME) {
                    if (hasSeenFirstResume) {
                        lifecycleScope.launch {
                            viewModel.store.handleResumed()
                        }
                    } else {
                        hasSeenFirstResume = true
                    }
                }
            },
        )

        setContent {
            BlueboxTheme {
                RootScreen(
                    store = viewModel.store,
                    onOpenLegalUrl = { url -> openCustomTab(url) },
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.dataString?.let { deepLink ->
            lifecycleScope.launch {
                viewModel.store.handleDeepLink(deepLink)
            }
        }
    }

    private fun openCustomTab(urlString: String) {
        val uri = runCatching { Uri.parse(urlString) }.getOrNull() ?: return
        val obsidian = Color.parseColor("#FF0F0C0A")
        val colorScheme = CustomTabColorSchemeParams.Builder()
            .setToolbarColor(obsidian)
            .setNavigationBarColor(obsidian)
            .build()
        val customTabsIntent = CustomTabsIntent.Builder()
            .setDefaultColorSchemeParams(colorScheme)
            .setColorScheme(CustomTabsIntent.COLOR_SCHEME_DARK)
            .setShowTitle(true)
            .build()
        runCatching {
            customTabsIntent.launchUrl(this, uri)
        }.onFailure {
            runCatching {
                startActivity(Intent(Intent.ACTION_VIEW, uri))
            }
        }
    }
}
