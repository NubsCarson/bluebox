package com.blueboxphone.app.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.CallMade
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.AddIcCall
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.blueboxphone.app.core.AppTab
import com.blueboxphone.app.core.BlueboxStore
import com.blueboxphone.app.core.CallRecoveryAction
import com.blueboxphone.app.ui.components.BlueboxMark
import com.blueboxphone.app.ui.theme.BlueboxColors
import kotlinx.coroutines.launch

@Composable
fun RootScreen(
    store: BlueboxStore,
    onOpenLegalUrl: (String) -> Unit,
) {
    val uiState by store.uiState.collectAsStateWithLifecycle()
    val domain = uiState.domain
    val scope = rememberCoroutineScope()

    // Security gate: NEVER silently import/overwrite an API key from a `blueboxphone://auth?key=...` link!
    uiState.pendingDeepLinkApiKey?.let { pendingKey ->
        val suffix = pendingKey.takeLast(4)
        AlertDialog(
            onDismissRequest = { store.dismissPendingDeepLinkApiKey() },
            containerColor = BlueboxColors.ObsidianElevated,
            titleContentColor = BlueboxColors.Cream,
            textContentColor = BlueboxColors.CreamMuted,
            title = {
                Text(
                    text = if (domain.session.isSignedIn) "Switch Bluebox account?" else "Connect API key from link?",
                    fontWeight = FontWeight.Bold,
                )
            },
            text = {
                Text(
                    text = "A link asked to sign in using API key ••••$suffix. Only continue if you generated this key yourself — calls and transcripts placed from this app belong to the key's account.",
                    lineHeight = 20.sp,
                )
            },
            confirmButton = {
                TextButton(onClick = { scope.launch { store.confirmPendingDeepLinkApiKey() } }) {
                    Text("Connect API Key", color = BlueboxColors.ElectricBlueGlow, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { store.dismissPendingDeepLinkApiKey() }) {
                    Text("Cancel", color = BlueboxColors.CreamMuted)
                }
            },
        )
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(BlueboxColors.Obsidian),
    ) {
        when {
            uiState.isBootstrapping && !domain.session.isSignedIn -> {
                BootstrappingView()
            }

            !domain.session.isSignedIn -> {
                SignInScreen(
                    uiState = uiState,
                    store = store,
                    onOpenLegalUrl = onOpenLegalUrl,
                )
            }

            else -> {
                Scaffold(
                    containerColor = BlueboxColors.Obsidian,
                    bottomBar = {
                        NavigationBar(
                            containerColor = BlueboxColors.ObsidianElevated,
                            contentColor = BlueboxColors.Cream,
                            tonalElevation = 0.dp,
                        ) {
                            NavigationBarItem(
                                selected = uiState.selectedTab == AppTab.DIAL,
                                onClick = { store.selectTab(AppTab.DIAL) },
                                icon = {
                                    Icon(
                                        imageVector = Icons.AutoMirrored.Rounded.CallMade,
                                        contentDescription = "Dial",
                                    )
                                },
                                label = { Text("Dial", fontWeight = FontWeight.SemiBold) },
                                colors = navItemColors(),
                            )
                            NavigationBarItem(
                                selected = uiState.selectedTab == AppTab.LIVE,
                                onClick = { store.selectTab(AppTab.LIVE) },
                                icon = {
                                    val activeCount = domain.activeCalls.size
                                    BadgedBox(
                                        badge = {
                                            if (activeCount > 0) {
                                                Badge(
                                                    containerColor = BlueboxColors.CallerAmber,
                                                    contentColor = BlueboxColors.Obsidian,
                                                ) {
                                                    Text("$activeCount", fontWeight = FontWeight.Bold)
                                                }
                                            }
                                        },
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.GraphicEq,
                                            contentDescription = "Live",
                                        )
                                    }
                                },
                                label = { Text("Live", fontWeight = FontWeight.SemiBold) },
                                colors = navItemColors(),
                            )
                            NavigationBarItem(
                                selected = uiState.selectedTab == AppTab.NUMBERS,
                                onClick = { store.selectTab(AppTab.NUMBERS) },
                                icon = {
                                    Icon(
                                        imageVector = Icons.Rounded.AccountCircle,
                                        contentDescription = "Account",
                                    )
                                },
                                label = { Text("Account", fontWeight = FontWeight.SemiBold) },
                                colors = navItemColors(),
                            )
                        }
                    },
                ) { innerPadding ->
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(innerPadding),
                    ) {
                        when (uiState.selectedTab) {
                            AppTab.DIAL -> DialerScreen(
                                uiState = uiState,
                                store = store,
                                onOpenLegalUrl = onOpenLegalUrl,
                            )
                            AppTab.LIVE -> LiveCallsScreen(uiState = uiState, store = store)
                            AppTab.NUMBERS -> NumbersAndAccountScreen(
                                uiState = uiState,
                                store = store,
                                onOpenLegalUrl = onOpenLegalUrl,
                            )
                        }
                    }
                }
            }
        }

        // Top Floating Error / Success Banner
        val bannerMessage = uiState.bannerError?.takeIf { it.isNotBlank() }
            ?: uiState.bannerSuccess?.takeIf { it.isNotBlank() }
        val isError = !uiState.bannerError.isNullOrBlank()

        AnimatedVisibility(
            visible = bannerMessage != null,
            enter = slideInVertically(initialOffsetY = { -it }) + fadeIn(),
            exit = slideOutVertically(targetOffsetY = { -it }) + fadeOut(),
            modifier = Modifier
                .align(Alignment.TopCenter)
                .statusBarsPadding()
                .padding(horizontal = 16.dp, vertical = 8.dp),
        ) {
            if (bannerMessage != null) {
                BannerOverlay(
                    message = bannerMessage,
                    isError = isError,
                    recoveryAction = if (isError) uiState.recoveryAction else null,
                    onDismiss = { store.clearBanners() },
                    onSetupNumber = {
                        store.clearBanners()
                        store.selectTab(AppTab.NUMBERS)
                    },
                )
            }
        }
    }
}

@Composable
private fun BootstrappingView() {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(BlueboxColors.Obsidian),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        BlueboxMark(size = 64.dp)
        CircularProgressIndicator(
            modifier = Modifier.size(26.dp),
            color = BlueboxColors.ElectricBlueGlow,
            strokeWidth = 2.6.dp,
        )
        Text(
            text = "Connecting to Bluebox…",
            color = BlueboxColors.CreamMuted,
            fontSize = 14.sp,
            fontWeight = FontWeight.Medium,
        )
    }
}

@Composable
private fun BannerOverlay(
    message: String,
    isError: Boolean,
    recoveryAction: CallRecoveryAction?,
    onDismiss: () -> Unit,
    onSetupNumber: () -> Unit,
) {
    val shape = RoundedCornerShape(16.dp)
    val accent = if (isError) BlueboxColors.HangupRed else BlueboxColors.VerifiedGreen

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .shadow(14.dp, shape)
            .clip(shape)
            .background(BlueboxColors.ObsidianElevated)
            .border(1.dp, accent.copy(alpha = 0.55f), shape)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(
                imageVector = if (isError) Icons.Rounded.Warning else Icons.Rounded.CheckCircle,
                contentDescription = null,
                tint = accent,
                modifier = Modifier.size(19.dp),
            )
            Text(
                text = message,
                color = BlueboxColors.Cream,
                fontSize = 13.5.sp,
                fontWeight = FontWeight.Medium,
                lineHeight = 18.sp,
                modifier = Modifier.weight(1f),
            )
            IconButton(
                onClick = onDismiss,
                modifier = Modifier.size(28.dp),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Close,
                    contentDescription = "Dismiss",
                    tint = BlueboxColors.CreamMuted,
                    modifier = Modifier.size(16.dp),
                )
            }
        }

        when (recoveryAction) {
            CallRecoveryAction.GET_DEDICATED_NUMBER -> {
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(BlueboxColors.ElectricBlue)
                        .clickable(onClick = onSetupNumber)
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.AddIcCall,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(15.dp),
                    )
                    Text(
                        text = "Set Up Dedicated Bluebox Number",
                        color = Color.White,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }

            CallRecoveryAction.MANAGE_PLAN_ONLINE, null -> {
                // Google Play Billing compliant: neutral informational message only — no external purchase links
            }
        }
    }
}

@Composable
private fun navItemColors() = NavigationBarItemDefaults.colors(
    selectedIconColor = BlueboxColors.ElectricBlueGlow,
    selectedTextColor = BlueboxColors.ElectricBlueGlow,
    indicatorColor = BlueboxColors.ElectricBlueSoft,
    unselectedIconColor = BlueboxColors.CreamFaint,
    unselectedTextColor = BlueboxColors.CreamFaint,
)
