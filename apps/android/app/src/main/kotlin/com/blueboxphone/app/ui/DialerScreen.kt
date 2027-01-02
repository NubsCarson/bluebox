package com.blueboxphone.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddIcCall
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.PhoneDisabled
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.blueboxphone.app.core.AppTab
import com.blueboxphone.app.core.BLUEBOX_PRIVACY_URL
import com.blueboxphone.app.core.BlueboxCallPolicy
import com.blueboxphone.app.core.BlueboxStore
import com.blueboxphone.app.core.BlueboxUiState
import com.blueboxphone.app.core.CallDirection
import com.blueboxphone.app.core.CallPreset
import com.blueboxphone.app.core.MAX_TASK_LETTERS
import com.blueboxphone.app.core.PhoneNumberNormalizer
import com.blueboxphone.app.ui.components.BlueboxActionButton
import com.blueboxphone.app.ui.components.BlueboxButtonKind
import com.blueboxphone.app.ui.components.BlueboxCard
import com.blueboxphone.app.ui.components.BlueboxPill
import com.blueboxphone.app.ui.components.BlueboxTextField
import com.blueboxphone.app.ui.components.LivePulseDot
import com.blueboxphone.app.ui.theme.BlueboxColors
import kotlinx.coroutines.launch

/**
 * Single-call `Who · What · Go` US Cloud Phone dialer (1 active call at a time)
 * synced with real account voices (`GET /api/cloud/voices`), third-party AI disclosure
 * + explicit opt-in consent, and Google Play Billing compliance.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DialerScreen(
    uiState: BlueboxUiState,
    store: BlueboxStore,
    onOpenLegalUrl: (String) -> Unit,
) {
    val domain = uiState.domain
    val scope = rememberCoroutineScope()
    var phoneInput by rememberSaveable { mutableStateOf("") }
    var labelInput by rememberSaveable { mutableStateOf("") }
    var taskInput by rememberSaveable { mutableStateOf("") }
    var isRefreshing by remember { mutableStateOf(false) }

    LaunchedEffect(uiState.prefillPhone, uiState.prefillTask) {
        if (uiState.prefillPhone != null || uiState.prefillTask != null) {
            val (prePhone, preTask) = store.consumePrefill()
            if (!prePhone.isNullOrEmpty()) phoneInput = prePhone
            if (!preTask.isNullOrEmpty()) taskInput = preTask.take(MAX_TASK_LETTERS)
        }
    }

    val validPhone = PhoneNumberNormalizer.normalizeUS(phoneInput) != null
    val phoneValidation = if (phoneInput.trim().isNotEmpty()) {
        PhoneNumberNormalizer.validationMessage(phoneInput)
    } else {
        null
    }
    // Only dial the phone number explicitly entered in the field
    val canLaunch = validPhone &&
        taskInput.trim().isNotEmpty() &&
        taskInput.length <= MAX_TASK_LETTERS &&
        domain.activeCalls.isEmpty()

    // Explicit Third-Party AI Disclosure + Opt-In before first live call
    if (uiState.pendingCallAwaitingAiConsent != null) {
        AlertDialog(
            onDismissRequest = { store.dismissAiConsentDialog() },
            containerColor = BlueboxColors.ObsidianElevated,
            titleContentColor = BlueboxColors.Cream,
            textContentColor = BlueboxColors.CreamMuted,
            title = {
                Text(
                    text = "Before Bluebox places your first call",
                    fontWeight = FontWeight.Bold,
                    fontSize = 19.sp,
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = "To place and handle your call in real time, Bluebox sends your call instructions, optional caller name, destination phone number, and live call audio to our service providers:",
                        fontSize = 14.sp,
                        lineHeight = 20.sp,
                    )
                    Text(
                        text = "• Cerebras (AI conversation)\n• Cartesia (voice synthesis)\n• Cloudflare Workers AI / Deepgram (speech transcription)\n• Telnyx or Twilio (phone carrier)",
                        color = BlueboxColors.Cream,
                        fontSize = 13.5.sp,
                        lineHeight = 20.sp,
                    )
                    Text(
                        text = "Bluebox never stores audio recordings of your calls. Written transcripts are cleared automatically after 7 days.",
                        fontSize = 13.5.sp,
                        lineHeight = 19.sp,
                    )
                    Text(
                        text = "Read Privacy Policy",
                        color = BlueboxColors.ElectricBlueGlow,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        textDecoration = TextDecoration.Underline,
                        modifier = Modifier.clickable { onOpenLegalUrl(BLUEBOX_PRIVACY_URL) },
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        scope.launch {
                            val launched = store.acceptAiConsentAndPlacePendingCall()
                            if (launched) {
                                phoneInput = ""
                                labelInput = ""
                            }
                        }
                    },
                ) {
                    Text(
                        text = "I Agree — Allow AI Calls",
                        color = BlueboxColors.ElectricBlueGlow,
                        fontWeight = FontWeight.Bold,
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { store.dismissAiConsentDialog() }) {
                    Text("Not Now", color = BlueboxColors.CreamMuted)
                }
            },
        )
    }

    PullToRefreshBox(
        isRefreshing = isRefreshing,
        onRefresh = {
            scope.launch {
                isRefreshing = true
                store.refreshHealth()
                store.refreshAll()
                isRefreshing = false
            }
        },
        modifier = Modifier
            .fillMaxSize()
            .background(BlueboxColors.Obsidian),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            // Top Title + Active Call Pill
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    com.blueboxphone.app.ui.components.BlueboxMark(size = 32.dp)
                    Text(
                        text = "bluebox",
                        color = BlueboxColors.Cream,
                        fontSize = 28.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = (-1.1).sp,
                    )
                }
                if (domain.activeCalls.isNotEmpty()) {
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(BlueboxColors.CallerAmberSoft)
                            .clickable { store.selectTab(AppTab.LIVE) }
                            .padding(horizontal = 11.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        LivePulseDot(color = BlueboxColors.CallerAmber)
                        Text(
                            text = "Live Call",
                            color = BlueboxColors.Cream,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }

            // Status Strip
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (domain.session.isDemo) {
                    BlueboxPill(
                        text = "PREVIEW",
                        icon = Icons.Rounded.AutoAwesome,
                        tint = BlueboxColors.CallerAmber,
                        iconTint = BlueboxColors.CallerAmber,
                        backgroundColor = BlueboxColors.CallerAmberSoft,
                        borderColor = null,
                    )
                }

                val activeCallerId = domain.activeOutboundCallerId
                BlueboxPill(
                    text = activeCallerId?.let { PhoneNumberNormalizer.formatDisplay(it) } ?: "No line set",
                    icon = if (activeCallerId != null) Icons.Rounded.VerifiedUser else Icons.Rounded.AddIcCall,
                    tint = BlueboxColors.Cream,
                    iconTint = if (activeCallerId != null) BlueboxColors.VerifiedGreen else BlueboxColors.CallerAmber,
                )

                Spacer(Modifier.weight(1f))

                if (domain.walletLoaded) {
                    BlueboxPill(
                        text = "${domain.wallet.estimatedMinutesLeft} min",
                        tint = BlueboxColors.CreamMuted,
                        borderColor = null,
                    )
                }
            }

            if (!domain.isCloudCallsAvailable) {
                // Clean closed-state card when `cloud_calls == false` (no "coming soon" copy)
                BlueboxCard {
                    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.PhoneDisabled,
                                contentDescription = null,
                                tint = BlueboxColors.ElectricBlueGlow,
                                modifier = Modifier.size(26.dp),
                            )
                            Text(
                                text = "Cloud Calls Unavailable",
                                color = BlueboxColors.Cream,
                                fontSize = 20.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Text(
                            text = "Cloud Phone calls are currently unavailable on this Bluebox server.",
                            color = BlueboxColors.CreamMuted,
                            fontSize = 14.5.sp,
                            lineHeight = 20.sp,
                        )
                        BlueboxActionButton(
                            text = "Refresh Status",
                            icon = Icons.Rounded.Refresh,
                            onClick = {
                                scope.launch {
                                    store.refreshHealth()
                                    store.refreshAll()
                                }
                            },
                        )
                    }
                }
            } else {
                // Setup Guidance Cards
                if (domain.activeCalls.isNotEmpty()) {
                    BlueboxCard {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            LivePulseDot(color = BlueboxColors.CallerAmber)
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Text(
                                    text = "1 call is live right now",
                                    color = BlueboxColors.Cream,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                Text(
                                    text = "Bluebox runs 1 Cloud Call at a time. Open Live Stage to follow or hang up.",
                                    color = BlueboxColors.CreamMuted,
                                    fontSize = 13.sp,
                                    lineHeight = 18.sp,
                                )
                            }
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(BlueboxColors.ElectricBlue)
                                    .clickable { store.selectTab(AppTab.LIVE) }
                                    .padding(horizontal = 13.dp, vertical = 7.dp),
                            ) {
                                Text(
                                    text = "View",
                                    color = Color.White,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }
                }

                // Neutral read-only plan status notice (zero prices, zero external purchase CTAs)
                if (!domain.session.isDemo && domain.walletLoaded && !domain.wallet.plan.open) {
                    BlueboxCard {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Info,
                                    contentDescription = null,
                                    tint = BlueboxColors.CallerAmber,
                                    modifier = Modifier.size(18.dp),
                                )
                                Text(
                                    text = "No Active Plan",
                                    color = BlueboxColors.CallerAmber,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            Text(
                                text = "This account has no active Bluebox plan. Manage your Bluebox plan and balance on your account online.",
                                color = BlueboxColors.CreamMuted,
                                fontSize = 13.5.sp,
                                lineHeight = 19.sp,
                            )
                        }
                    }
                } else if (!domain.session.isDemo && domain.activeOutboundCallerId == null) {
                    BlueboxCard {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.AddIcCall,
                                    contentDescription = null,
                                    tint = BlueboxColors.ElectricBlueGlow,
                                    modifier = Modifier.size(18.dp),
                                )
                                Text(
                                    text = "Set Up Your Bluebox Number",
                                    color = BlueboxColors.ElectricBlueGlow,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            Text(
                                text = "Activate a dedicated US Bluebox number on the Account tab so businesses see your line and can call you back.",
                                color = BlueboxColors.CreamMuted,
                                fontSize = 13.5.sp,
                                lineHeight = 19.sp,
                            )
                            BlueboxActionButton(
                                text = "Open Numbers & Account",
                                kind = BlueboxButtonKind.OBSIDIAN_OUTLINE,
                                onClick = { store.selectTab(AppTab.NUMBERS) },
                            )
                        }
                    }
                }

                // Quick Task Presets (in live mode fills task ONLY — never fills fake phone numbers!)
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = if (domain.session.isDemo) "PREVIEW PRESETS" else "TASK TEMPLATES",
                        color = BlueboxColors.CreamFaint,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.8.sp,
                    )
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        CallPreset.defaults.forEach { preset ->
                            Column(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(15.dp))
                                    .background(BlueboxColors.ObsidianCard)
                                    .border(1.dp, BlueboxColors.Hairline, RoundedCornerShape(15.dp))
                                    .clickable {
                                        val (p, l, t) = store.applyPreset(preset)
                                        if (p != null) phoneInput = p
                                        if (l != null) labelInput = l
                                        taskInput = t.take(MAX_TASK_LETTERS)
                                    }
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Text(
                                    text = preset.title,
                                    color = BlueboxColors.Cream,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    text = preset.badge,
                                    color = BlueboxColors.ElectricBlueGlow,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }
                }

                // Who · What Card
                BlueboxCard {
                    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        // 1. WHO
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                StepBadge("1", "Who")
                                Text(
                                    text = "US numbers (+1)",
                                    color = BlueboxColors.CreamFaint,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }

                            BlueboxTextField(
                                value = phoneInput,
                                onValueChange = { phoneInput = it },
                                placeholder = "(415) 555-0188",
                                textStyle = TextStyle(
                                    color = BlueboxColors.Cream,
                                    fontSize = 16.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Medium,
                                ),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                                borderColor = if (validPhone) BlueboxColors.VerifiedGreen.copy(alpha = 0.65f) else BlueboxColors.Hairline,
                            )

                            if (phoneValidation != null) {
                                Text(
                                    text = phoneValidation,
                                    color = BlueboxColors.CallerAmber,
                                    fontSize = 12.sp,
                                    lineHeight = 16.sp,
                                )
                            }

                            BlueboxTextField(
                                value = labelInput,
                                onValueChange = { labelInput = it },
                                placeholder = "Optional place name",
                                borderColor = BlueboxColors.Hairline,
                            )
                        }

                        HorizontalDivider(color = BlueboxColors.Hairline)

                        // 2. WHAT
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                StepBadge("2", "What")
                                if (taskInput.length >= 380) {
                                    val remaining = MAX_TASK_LETTERS - taskInput.length
                                    Text(
                                        text = "$remaining left",
                                        color = if (remaining <= 40) BlueboxColors.CallerAmber else BlueboxColors.CreamFaint,
                                        fontSize = 11.5.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                }
                            }

                            BlueboxTextField(
                                value = taskInput,
                                onValueChange = { raw -> taskInput = raw.take(MAX_TASK_LETTERS) },
                                placeholder = "Ask if they have a table for 2 tonight around 7:30 PM…",
                                singleLine = false,
                                minLines = 3,
                                maxLines = 6,
                                borderColor = BlueboxColors.Hairline,
                            )

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Text(
                                    text = "Calling for",
                                    color = BlueboxColors.CreamMuted,
                                    fontSize = 13.5.sp,
                                    fontWeight = FontWeight.Medium,
                                )
                                BlueboxTextField(
                                    value = domain.callerName,
                                    onValueChange = { store.updateCallerName(it) },
                                    placeholder = "Your name (optional)",
                                    modifier = Modifier.weight(1f),
                                    borderColor = BlueboxColors.Hairline,
                                )
                            }
                        }
                    }
                }

                // Voice Selector (Real Cloned Voices FIRST + Ready Voices)
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "VOICE",
                            color = BlueboxColors.CreamFaint,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 0.8.sp,
                        )
                        Text(
                            text = "Natural opening · Honest if asked",
                            color = BlueboxColors.CreamMuted,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        domain.availableVoices.forEach { voice ->
                            val isSelected = domain.selectedVoiceId == voice.id
                            Column(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(if (isSelected) BlueboxColors.ElectricBlue else BlueboxColors.ObsidianCard)
                                    .border(
                                        width = 1.dp,
                                        color = if (isSelected) BlueboxColors.ElectricBlueGlow else BlueboxColors.Hairline,
                                        shape = RoundedCornerShape(16.dp),
                                    )
                                    .semantics { selected = isSelected }
                                    .clickable { store.selectVoice(voice.id) }
                                    .padding(horizontal = 14.dp, vertical = 11.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Icon(
                                        imageVector = if (voice.isOwnVoice) Icons.Rounded.Mic else Icons.Rounded.GraphicEq,
                                        contentDescription = null,
                                        tint = if (isSelected) Color.White else BlueboxColors.ElectricBlueGlow,
                                        modifier = Modifier.size(14.dp),
                                    )
                                    Text(
                                        text = voice.name,
                                        color = if (isSelected) Color.White else BlueboxColors.Cream,
                                        fontSize = 14.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                }
                                Text(
                                    text = voice.subtitle,
                                    color = if (isSelected) Color.White.copy(alpha = 0.84f) else BlueboxColors.CreamFaint,
                                    fontSize = 11.5.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }

                    if (domain.availableVoices.none { it.isOwnVoice }) {
                        val voiceFootnote = if (domain.session.usesApiKey) {
                            "Sign in with email to use your cloned voices from your Bluebox account."
                        } else {
                            "Your cloned voices from your Bluebox account appear here automatically."
                        }
                        Text(
                            text = voiceFootnote,
                            color = BlueboxColors.CreamFaint,
                            fontSize = 12.sp,
                        )
                    }
                }

                // Go CTA
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    BlueboxActionButton(
                        text = "Go · Place Call",
                        icon = Icons.Rounded.Call,
                        enabled = canLaunch,
                        loading = uiState.isBusy,
                        onClick = {
                            scope.launch {
                                val launched = store.placeCall(
                                    rawPhone = phoneInput,
                                    label = labelInput,
                                    task = taskInput,
                                )
                                if (launched) {
                                    phoneInput = ""
                                    labelInput = ""
                                }
                            }
                        },
                    )

                    Row(
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Lock,
                            contentDescription = null,
                            tint = BlueboxColors.CreamFaint,
                            modifier = Modifier
                                .padding(top = 2.dp)
                                .size(13.dp),
                        )
                        Text(
                            text = "Not recorded · 1 call at a time · Opens naturally: “${BlueboxCallPolicy.openingLine(CallDirection.OUTBOUND, domain.callerName)}”",
                            color = BlueboxColors.CreamFaint,
                            fontSize = 12.sp,
                            lineHeight = 16.sp,
                        )
                    }
                }
            }

            Spacer(Modifier.height(14.dp))
        }
    }
}

@Composable
private fun StepBadge(num: String, title: String) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(
            modifier = Modifier
                .size(22.dp)
                .clip(CircleShape)
                .background(BlueboxColors.ElectricBlue),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = num,
                color = Color.White,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
            )
        }
        Text(
            text = title,
            color = BlueboxColors.Cream,
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold,
        )
    }
}
