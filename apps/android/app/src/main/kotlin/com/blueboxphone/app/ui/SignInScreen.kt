package com.blueboxphone.app.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Dns
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.blueboxphone.app.core.BLUEBOX_PRIVACY_URL
import com.blueboxphone.app.core.BLUEBOX_TERMS_URL
import com.blueboxphone.app.core.BlueboxApiClient
import com.blueboxphone.app.core.BlueboxStore
import com.blueboxphone.app.core.BlueboxUiState
import com.blueboxphone.app.core.PhoneNumberNormalizer
import com.blueboxphone.app.core.SignInCodeFormatter
import com.blueboxphone.app.ui.components.BlueboxActionButton
import com.blueboxphone.app.ui.components.BlueboxButtonKind
import com.blueboxphone.app.ui.components.BlueboxCard
import com.blueboxphone.app.ui.components.BlueboxMark
import com.blueboxphone.app.ui.components.BlueboxPill
import com.blueboxphone.app.ui.components.BlueboxTextField
import com.blueboxphone.app.ui.theme.BlueboxColors
import java.net.URI
import kotlinx.coroutines.launch

private enum class SignInTab(val label: String) {
    EMAIL("Email"),
    API_KEY("API Key"),
    PHONE("Phone"),
}

/**
 * Primary Bluebox Cloud Phone Sign-In screen:
 * 1. Email 8-character sign-in code (`ABCD-2345`) FIRST (`/api/cloud/codes` + `/api/cloud/sessions` with `agreed: 2`)
 * 2. Keystore-backed API key sign-in (`bbx_key_...` via `/v1` Bearer endpoints)
 * 3. Optional Phone SMS sign-in shown ONLY when `GET /v1/health` reports `phone_sms_auth == true`
 * 4. Unticked 18+ / Terms / Privacy agreement with clickable Terms & Privacy links
 * 5. Subtle offline preview link tucked quietly at the bottom
 */
@Composable
fun SignInScreen(
    uiState: BlueboxUiState,
    store: BlueboxStore,
    onOpenLegalUrl: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val phoneSmsEnabled = uiState.domain.capabilities.phoneSmsAuth
    val availableTabs = remember(phoneSmsEnabled) {
        if (phoneSmsEnabled) listOf(SignInTab.EMAIL, SignInTab.API_KEY, SignInTab.PHONE)
        else listOf(SignInTab.EMAIL, SignInTab.API_KEY)
    }

    var selectedTab by rememberSaveable { mutableStateOf(SignInTab.EMAIL) }
    var emailInput by rememberSaveable { mutableStateOf("") }
    var emailCode by rememberSaveable { mutableStateOf("") }
    // Must start UNTICKED so consent is always explicit
    var agreedToTerms by rememberSaveable { mutableStateOf(false) }

    var apiKeyInput by rememberSaveable { mutableStateOf("") }
    var showApiKey by remember { mutableStateOf(false) }

    var rawPhone by rememberSaveable { mutableStateOf("") }
    var smsCode by rememberSaveable { mutableStateOf("") }

    var showServerConfig by remember { mutableStateOf(false) }
    var serverUrlDraft by rememberSaveable { mutableStateOf(uiState.domain.apiBaseUrl) }

    LaunchedEffect(phoneSmsEnabled) {
        if (!phoneSmsEnabled && selectedTab == SignInTab.PHONE) {
            selectedTab = SignInTab.EMAIL
        }
    }

    LaunchedEffect(uiState.domain.apiBaseUrl) {
        if (!showServerConfig) {
            serverUrlDraft = uiState.domain.apiBaseUrl
        }
    }

    val isEmailValid = remember(emailInput) {
        val trimmed = emailInput.trim()
        trimmed.contains("@") && trimmed.contains(".") && trimmed.length >= 5
    }

    val normalizedEmailCode = remember(emailCode) {
        SignInCodeFormatter.normalizeOrNull(emailCode)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(BlueboxColors.Obsidian)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        // Brand Header
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                BlueboxMark(size = 54.dp)
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = "bluebox",
                        color = BlueboxColors.Cream,
                        fontSize = 30.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = (-1.2).sp,
                    )
                    Text(
                        text = "Cloud Phone · Native Android",
                        color = BlueboxColors.CreamMuted,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }

            val subtitle = if (uiState.domain.healthChecked && !uiState.domain.capabilities.cloudCalls) {
                "Sign in to manage your Bluebox Cloud Phone account."
            } else {
                "Make real US phone calls right from your Android phone — natural voice, live transcript, never recorded."
            }
            Text(
                text = subtitle,
                color = BlueboxColors.CreamMuted,
                fontSize = 15.5.sp,
                lineHeight = 22.sp,
            )

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!uiState.domain.healthChecked || uiState.domain.capabilities.cloudCalls) {
                    BlueboxPill(
                        text = "US Cloud Calls",
                        icon = Icons.Rounded.Call,
                        iconTint = BlueboxColors.ElectricBlueGlow,
                    )
                }
                BlueboxPill(
                    text = "Not recorded",
                    icon = Icons.Rounded.GraphicEq,
                    iconTint = BlueboxColors.CallerAmber,
                )
            }
        }

        // Offline Saved-Session Retry Card
        if (uiState.offlineSavedSessionRetryAvailable) {
            BlueboxCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.WifiOff,
                            contentDescription = null,
                            tint = BlueboxColors.CallerAmber,
                            modifier = Modifier.size(19.dp),
                        )
                        Text(
                            text = "No connection to Bluebox",
                            color = BlueboxColors.Cream,
                            fontSize = 15.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                    Text(
                        text = "Your saved session is still on this device. Reconnect to restore it.",
                        color = BlueboxColors.CreamMuted,
                        fontSize = 13.5.sp,
                        lineHeight = 19.sp,
                    )
                    BlueboxActionButton(
                        text = "Try Again",
                        icon = Icons.Rounded.Refresh,
                        kind = BlueboxButtonKind.OBSIDIAN_OUTLINE,
                        loading = uiState.isBootstrapping,
                        onClick = { scope.launch { store.bootstrap() } },
                    )
                }
            }
        }

        // Segmented Method Picker (Phone hidden whenever `phone_sms_auth == false`)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(BlueboxColors.ObsidianElevated)
                .border(1.dp, BlueboxColors.Hairline, RoundedCornerShape(14.dp))
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            availableTabs.forEach { tab ->
                val isSelected = tab == selectedTab
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (isSelected) BlueboxColors.ElectricBlue else Color.Transparent)
                        .semantics {
                            role = Role.Tab
                            selected = isSelected
                        }
                        .clickable { selectedTab = tab }
                        .padding(vertical = 10.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = tab.label,
                        color = if (isSelected) Color.White else BlueboxColors.CreamMuted,
                        fontSize = 14.sp,
                        fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                    )
                }
            }
        }

        // Primary Auth Card
        BlueboxCard {
            when (selectedTab) {
                SignInTab.EMAIL -> {
                    val pendingEmail = uiState.pendingEmailAddress
                    if (pendingEmail != null) {
                        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    text = "Check your email",
                                    color = BlueboxColors.Cream,
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    text = "Enter the 8-character code (like ABCD-2345) sent to $pendingEmail.",
                                    color = BlueboxColors.CreamMuted,
                                    fontSize = 14.sp,
                                )
                            }

                            BlueboxTextField(
                                value = emailCode,
                                onValueChange = { raw -> emailCode = SignInCodeFormatter.formatInput(raw) },
                                placeholder = "ABCD-2345",
                                textStyle = TextStyle(
                                    color = BlueboxColors.Cream,
                                    fontSize = 24.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    textAlign = TextAlign.Center,
                                    letterSpacing = 3.sp,
                                ),
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Ascii,
                                    capitalization = KeyboardCapitalization.Characters,
                                    autoCorrectEnabled = false,
                                ),
                                borderColor = if (normalizedEmailCode != null) {
                                    BlueboxColors.VerifiedGreen.copy(alpha = 0.65f)
                                } else {
                                    BlueboxColors.ElectricBlueGlow.copy(alpha = 0.65f)
                                },
                            )

                            // Always show Terms & Privacy agreement on verification step (especially on MUST_AGREE)
                            TermsAgreementRow(
                                checked = agreedToTerms,
                                highlighted = uiState.emailAgreementRequired && !agreedToTerms,
                                onCheckedChange = { agreedToTerms = it },
                                onOpenTerms = { onOpenLegalUrl(BLUEBOX_TERMS_URL) },
                                onOpenPrivacy = { onOpenLegalUrl(BLUEBOX_PRIVACY_URL) },
                            )

                            BlueboxActionButton(
                                text = "Verify & Sign In",
                                icon = Icons.Rounded.Verified,
                                enabled = normalizedEmailCode != null && (!uiState.emailAgreementRequired || agreedToTerms),
                                loading = uiState.isBusy,
                                onClick = {
                                    scope.launch { store.verifyEmailCode(emailCode, agreed = agreedToTerms) }
                                },
                            )

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                TextButton(onClick = {
                                    emailCode = ""
                                    store.resetEmailChallenge()
                                }) {
                                    Text("Change email", color = BlueboxColors.CreamMuted)
                                }
                                TextButton(
                                    enabled = !uiState.isBusy,
                                    onClick = {
                                        scope.launch { store.requestEmailCode(emailInput) }
                                    },
                                ) {
                                    Text("Resend code", color = BlueboxColors.ElectricBlueGlow, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    } else {
                        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    text = "Sign in with email",
                                    color = BlueboxColors.Cream,
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    text = "Enter your Bluebox email and we'll send a one-time 8-character sign-in code.",
                                    color = BlueboxColors.CreamMuted,
                                    fontSize = 14.sp,
                                )
                            }

                            if (uiState.domain.offer.mailGoesTo == "Nobody") {
                                Text(
                                    text = "Sign-in emails are currently unavailable. Use an API key or try again later.",
                                    color = BlueboxColors.CallerAmber,
                                    fontSize = 13.sp,
                                )
                            } else if (!uiState.domain.offer.signupsOpen || uiState.domain.offer.mailGoesTo == "PeopleWithAnAccount") {
                                Text(
                                    text = "New sign-ups are closed right now. Existing accounts can still sign in by email.",
                                    color = BlueboxColors.CreamMuted,
                                    fontSize = 13.sp,
                                )
                            }

                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    text = "EMAIL ADDRESS",
                                    color = BlueboxColors.CreamFaint,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 0.7.sp,
                                )
                                BlueboxTextField(
                                    value = emailInput,
                                    onValueChange = { emailInput = it },
                                    placeholder = "you@example.com",
                                    keyboardOptions = KeyboardOptions(
                                        keyboardType = KeyboardType.Email,
                                        capitalization = KeyboardCapitalization.None,
                                        autoCorrectEnabled = false,
                                    ),
                                    borderColor = if (isEmailValid) BlueboxColors.ElectricBlueGlow.copy(alpha = 0.6f) else BlueboxColors.HairlineStrong,
                                )
                            }

                            TermsAgreementRow(
                                checked = agreedToTerms,
                                highlighted = false,
                                onCheckedChange = { agreedToTerms = it },
                                onOpenTerms = { onOpenLegalUrl(BLUEBOX_TERMS_URL) },
                                onOpenPrivacy = { onOpenLegalUrl(BLUEBOX_PRIVACY_URL) },
                            )

                            BlueboxActionButton(
                                text = "Send Sign-In Code",
                                icon = Icons.Rounded.Email,
                                enabled = isEmailValid && agreedToTerms,
                                loading = uiState.isBusy,
                                onClick = { scope.launch { store.requestEmailCode(emailInput) } },
                            )
                        }
                    }
                }

                SignInTab.API_KEY -> {
                    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = "Connect with API key",
                                color = BlueboxColors.Cream,
                                fontSize = 20.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                text = "Paste a Bluebox API key (starts with bbx_key_) from your account. It is encrypted at rest in Android Keystore.",
                                color = BlueboxColors.CreamMuted,
                                fontSize = 14.sp,
                            )
                        }

                        BlueboxTextField(
                            value = apiKeyInput,
                            onValueChange = { apiKeyInput = it },
                            placeholder = "bbx_key_...",
                            textStyle = TextStyle(
                                color = BlueboxColors.Cream,
                                fontSize = 14.5.sp,
                                fontFamily = FontFamily.Monospace,
                            ),
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.None,
                                autoCorrectEnabled = false,
                            ),
                            visualTransformation = if (showApiKey) VisualTransformation.None else PasswordVisualTransformation(),
                            trailingIcon = {
                                IconButton(onClick = { showApiKey = !showApiKey }) {
                                    Icon(
                                        imageVector = if (showApiKey) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                        contentDescription = if (showApiKey) "Hide API key" else "Show API key",
                                        tint = BlueboxColors.CreamMuted,
                                    )
                                }
                            },
                        )

                        BlueboxActionButton(
                            text = "Sign In with API Key",
                            icon = Icons.Rounded.Key,
                            enabled = apiKeyInput.trim().startsWith("bbx_key_") && apiKeyInput.trim().length >= 16,
                            loading = uiState.isBusy,
                            onClick = { scope.launch { store.signInWithApiKey(apiKeyInput) } },
                        )
                    }
                }

                SignInTab.PHONE -> {
                    val masked = uiState.pendingMaskedPhone
                    if (masked != null) {
                        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    text = "Enter 6-digit SMS code",
                                    color = BlueboxColors.Cream,
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    text = "Sent to $masked.",
                                    color = BlueboxColors.CreamMuted,
                                    fontSize = 14.sp,
                                )
                            }

                            BlueboxTextField(
                                value = smsCode,
                                onValueChange = { raw -> smsCode = raw.filter { it.isDigit() }.take(6) },
                                placeholder = "123456",
                                textStyle = TextStyle(
                                    color = BlueboxColors.Cream,
                                    fontSize = 26.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    textAlign = TextAlign.Center,
                                    letterSpacing = 6.sp,
                                ),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            )

                            BlueboxActionButton(
                                text = "Verify & Sign In",
                                icon = Icons.Rounded.Verified,
                                enabled = smsCode.length == 6,
                                loading = uiState.isBusy,
                                onClick = { scope.launch { store.verifyPhoneCode(smsCode) } },
                            )

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                TextButton(onClick = {
                                    smsCode = ""
                                    store.resetPhoneChallenge()
                                }) {
                                    Text("Change number", color = BlueboxColors.CreamMuted)
                                }
                                TextButton(
                                    enabled = !uiState.isBusy,
                                    onClick = { scope.launch { store.requestPhoneCode(rawPhone) } },
                                ) {
                                    Text("Resend SMS", color = BlueboxColors.ElectricBlueGlow, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    } else {
                        val validUsPhone = PhoneNumberNormalizer.normalizeUS(rawPhone) != null
                        val validationMsg = if (rawPhone.trim().isNotEmpty()) {
                            PhoneNumberNormalizer.validationMessage(rawPhone)
                        } else {
                            null
                        }

                        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    text = "Sign in with your US number",
                                    color = BlueboxColors.Cream,
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    text = "Verify your US phone number with a 6-digit SMS code.",
                                    color = BlueboxColors.CreamMuted,
                                    fontSize = 14.sp,
                                )
                            }

                            BlueboxTextField(
                                value = rawPhone,
                                onValueChange = { rawPhone = it },
                                placeholder = "(415) 555-0199",
                                textStyle = TextStyle(
                                    color = BlueboxColors.Cream,
                                    fontSize = 17.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Medium,
                                ),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                                borderColor = if (validUsPhone) BlueboxColors.VerifiedGreen.copy(alpha = 0.65f) else BlueboxColors.HairlineStrong,
                                leadingIcon = {
                                    Box(
                                        modifier = Modifier
                                            .padding(start = 8.dp)
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(BlueboxColors.CallerAmberSoft)
                                            .padding(horizontal = 8.dp, vertical = 5.dp),
                                    ) {
                                        Text(
                                            text = "+1",
                                            color = BlueboxColors.CallerAmber,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            fontSize = 14.sp,
                                        )
                                    }
                                },
                            )

                            if (validationMsg != null) {
                                Text(
                                    text = validationMsg,
                                    color = BlueboxColors.CallerAmber,
                                    fontSize = 12.5.sp,
                                )
                            }

                            BlueboxActionButton(
                                text = "Send 6-Digit SMS Code",
                                icon = Icons.Rounded.Sms,
                                enabled = validUsPhone,
                                loading = uiState.isBusy,
                                onClick = { scope.launch { store.requestPhoneCode(rawPhone) } },
                            )
                        }
                    }
                }
            }
        }

        // Server Configuration Footer (shows clean host when collapsed)
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(BlueboxColors.ObsidianElevated)
                    .clickable { showServerConfig = !showServerConfig }
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Dns,
                    contentDescription = null,
                    tint = BlueboxColors.CreamFaint,
                    modifier = Modifier.size(16.dp),
                )
                val displayHost = remember(uiState.domain.apiBaseUrl) {
                    runCatching { URI(uiState.domain.apiBaseUrl).host }
                        .getOrNull()
                        ?.takeIf { it.isNotBlank() }
                        ?: uiState.domain.apiBaseUrl
                }
                Text(
                    text = "Cloud API: $displayHost",
                    color = BlueboxColors.CreamFaint,
                    fontSize = 12.5.sp,
                    fontFamily = FontFamily.Monospace,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Icon(
                    imageVector = if (showServerConfig) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                    contentDescription = "Configure server URL",
                    tint = BlueboxColors.CreamFaint,
                    modifier = Modifier.size(18.dp),
                )
            }

            AnimatedVisibility(visible = showServerConfig) {
                BlueboxCard {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(
                            text = "API Base URL",
                            color = BlueboxColors.CreamMuted,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        BlueboxTextField(
                            value = serverUrlDraft,
                            onValueChange = { serverUrlDraft = it },
                            placeholder = BlueboxApiClient.DEFAULT_BASE_URL,
                            textStyle = TextStyle(
                                color = BlueboxColors.Cream,
                                fontSize = 13.5.sp,
                                fontFamily = FontFamily.Monospace,
                            ),
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Uri,
                                capitalization = KeyboardCapitalization.None,
                                autoCorrectEnabled = false,
                            ),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            BlueboxActionButton(
                                text = "Save URL",
                                modifier = Modifier.weight(1f),
                                kind = BlueboxButtonKind.ELECTRIC_BLUE,
                                onClick = {
                                    scope.launch {
                                        if (store.updateApiBaseUrl(serverUrlDraft)) {
                                            showServerConfig = false
                                        }
                                    }
                                },
                            )
                            BlueboxActionButton(
                                text = "Reset",
                                modifier = Modifier.weight(1f),
                                kind = BlueboxButtonKind.OBSIDIAN_OUTLINE,
                                onClick = {
                                    serverUrlDraft = BlueboxApiClient.DEFAULT_BASE_URL
                                    scope.launch { store.updateApiBaseUrl(BlueboxApiClient.DEFAULT_BASE_URL) }
                                },
                            )
                        }
                    }
                }
            }
        }

        // Legal links + Subtle Offline Preview Link
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 2.dp, bottom = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                Text(
                    text = "Terms of Service",
                    color = BlueboxColors.CreamFaint,
                    fontSize = 12.5.sp,
                    textDecoration = TextDecoration.Underline,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .clickable { onOpenLegalUrl(BLUEBOX_TERMS_URL) }
                        .padding(horizontal = 6.dp, vertical = 4.dp),
                )
                Text(
                    text = "Privacy Policy",
                    color = BlueboxColors.CreamFaint,
                    fontSize = 12.5.sp,
                    textDecoration = TextDecoration.Underline,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .clickable { onOpenLegalUrl(BLUEBOX_PRIVACY_URL) }
                        .padding(horizontal = 6.dp, vertical = 4.dp),
                )
            }

            Text(
                text = "Preview interface offline",
                color = BlueboxColors.CreamFaint,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                textDecoration = TextDecoration.Underline,
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable { store.enterDemoMode() }
                    .padding(horizontal = 10.dp, vertical = 6.dp),
            )
        }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun TermsAgreementRow(
    checked: Boolean,
    highlighted: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    onOpenTerms: () -> Unit,
    onOpenPrivacy: () -> Unit,
) {
    val border = if (highlighted) BlueboxColors.CallerAmber else BlueboxColors.Hairline
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(BlueboxColors.ObsidianInput)
            .border(1.dp, border, RoundedCornerShape(14.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Checkbox(
                checked = checked,
                onCheckedChange = onCheckedChange,
                modifier = Modifier.semantics {
                    contentDescription = "Confirm 18 or older and agree to Bluebox Terms and Privacy Policy"
                },
                colors = CheckboxDefaults.colors(
                    checkedColor = BlueboxColors.ElectricBlue,
                    uncheckedColor = BlueboxColors.CreamMuted,
                    checkmarkColor = Color.White,
                ),
            )
            Text(
                text = "I am 18 or older and agree to the Bluebox Terms and Privacy Policy.",
                color = BlueboxColors.CreamMuted,
                fontSize = 12.5.sp,
                lineHeight = 17.sp,
                modifier = Modifier
                    .weight(1f)
                    .clickable { onCheckedChange(!checked) },
            )
        }
        Row(
            modifier = Modifier.padding(start = 42.dp, bottom = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(
                text = "Read Terms",
                color = BlueboxColors.ElectricBlueGlow,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                textDecoration = TextDecoration.Underline,
                modifier = Modifier.clickable(onClick = onOpenTerms),
            )
            Text(
                text = "Read Privacy Policy",
                color = BlueboxColors.ElectricBlueGlow,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                textDecoration = TextDecoration.Underline,
                modifier = Modifier.clickable(onClick = onOpenPrivacy),
            )
        }
    }
}
