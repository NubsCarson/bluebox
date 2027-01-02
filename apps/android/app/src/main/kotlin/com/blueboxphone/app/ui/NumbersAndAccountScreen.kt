package com.blueboxphone.app.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.AddCircleOutline
import androidx.compose.material.icons.rounded.AddIcCall
import androidx.compose.material.icons.rounded.DeleteForever
import androidx.compose.material.icons.rounded.Dns
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.blueboxphone.app.core.AccountPhoneNumber
import com.blueboxphone.app.core.BLUEBOX_PRIVACY_URL
import com.blueboxphone.app.core.BLUEBOX_TERMS_URL
import com.blueboxphone.app.core.BlueboxApiClient
import com.blueboxphone.app.core.BlueboxStore
import com.blueboxphone.app.core.BlueboxUiState
import com.blueboxphone.app.core.PhoneNumberKind
import com.blueboxphone.app.core.PhoneNumberNormalizer
import com.blueboxphone.app.core.PhoneNumberStatus
import com.blueboxphone.app.ui.components.BlueboxActionButton
import com.blueboxphone.app.ui.components.BlueboxButtonKind
import com.blueboxphone.app.ui.components.BlueboxCard
import com.blueboxphone.app.ui.components.BlueboxTextField
import com.blueboxphone.app.ui.theme.BlueboxColors
import java.net.URI
import kotlinx.coroutines.launch

/**
 * Numbers & Account (Google Play Billing & Account Deletion compliant):
 * - Dedicated US Bluebox line activation & release with explicit confirmation dialogs
 *   (lists ALL active/releasing/pending dedicated numbers on the account).
 * - Optional Verified Caller ID SMS verification (hidden when carrier is Twilio, API key, or calls closed).
 * - Read-only account plan & remaining minutes status (`GET /api/cloud/wallet`) with neutral online text
 *   (no in-app purchase flows, no prices, no external payment buttons or links).
 * - Collapsible Cloud API endpoint, Sign Out (asks if a call is active), and 2-step In-App Account Deletion (`DELETE /api/cloud/account`).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NumbersAndAccountScreen(
    uiState: BlueboxUiState,
    store: BlueboxStore,
    onOpenLegalUrl: (String) -> Unit,
) {
    val domain = uiState.domain
    val scope = rememberCoroutineScope()
    var desiredAreaCode by rememberSaveable { mutableStateOf("415") }
    var baseUrlDraft by rememberSaveable { mutableStateOf(domain.apiBaseUrl) }
    var extraCallerPhone by rememberSaveable { mutableStateOf("") }
    var extraCallerCode by rememberSaveable { mutableStateOf("") }
    var showAddCallerId by remember { mutableStateOf(false) }
    var showServerSection by remember { mutableStateOf(false) }
    var isRefreshing by remember { mutableStateOf(false) }

    // Confirmation dialog state
    var showConfirmActivateNumber by remember { mutableStateOf(false) }
    var numberPendingRelease by remember { mutableStateOf<AccountPhoneNumber?>(null) }
    var showConfirmSignOutActiveCall by remember { mutableStateOf(false) }
    var deleteAccountStep by remember { mutableIntStateOf(0) } // 0 = closed, 1 = warning, 2 = final confirm

    LaunchedEffect(domain.apiBaseUrl) {
        if (!showServerSection) {
            baseUrlDraft = domain.apiBaseUrl
        }
    }

    // Confirm activating a dedicated US line
    if (showConfirmActivateNumber) {
        AlertDialog(
            onDismissRequest = { showConfirmActivateNumber = false },
            containerColor = BlueboxColors.ObsidianElevated,
            titleContentColor = BlueboxColors.Cream,
            textContentColor = BlueboxColors.CreamMuted,
            title = { Text("Activate Dedicated US Number?", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    text = "Activating a dedicated US Bluebox line draws from your existing account balance immediately and renews every 30 days until you release it. Preferred area code: ${desiredAreaCode.ifBlank { "any US" }}.",
                    lineHeight = 20.sp,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showConfirmActivateNumber = false
                        scope.launch { store.provisionDedicatedNumber(areaCode = desiredAreaCode) }
                    },
                ) {
                    Text("Activate Line", color = BlueboxColors.ElectricBlueGlow, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showConfirmActivateNumber = false }) {
                    Text("Cancel", color = BlueboxColors.CreamMuted)
                }
            },
        )
    }

    // Confirm permanently releasing a dedicated US line
    numberPendingRelease?.let { targetNum ->
        AlertDialog(
            onDismissRequest = { numberPendingRelease = null },
            containerColor = BlueboxColors.ObsidianElevated,
            titleContentColor = BlueboxColors.Cream,
            textContentColor = BlueboxColors.CreamMuted,
            title = { Text("Release ${PhoneNumberNormalizer.formatDisplay(targetNum.e164)}?", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    text = "This number will be returned to the carrier immediately and cannot be recovered. Incoming calls to this number will stop.",
                    lineHeight = 20.sp,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val id = targetNum.id
                        numberPendingRelease = null
                        scope.launch { store.releaseDedicatedNumber(id) }
                    },
                ) {
                    Text("Release Permanently", color = BlueboxColors.HangupRed, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { numberPendingRelease = null }) {
                    Text("Keep Number", color = BlueboxColors.CreamMuted)
                }
            },
        )
    }

    // Confirm sign-out during an active call
    if (showConfirmSignOutActiveCall) {
        AlertDialog(
            onDismissRequest = { showConfirmSignOutActiveCall = false },
            containerColor = BlueboxColors.ObsidianElevated,
            titleContentColor = BlueboxColors.Cream,
            textContentColor = BlueboxColors.CreamMuted,
            title = { Text("A call is active right now", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    text = "Hang up your running call before signing out so it does not keep running unattended.",
                    lineHeight = 20.sp,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showConfirmSignOutActiveCall = false
                        scope.launch { store.signOut(hangUpActiveFirst = true) }
                    },
                ) {
                    Text("Hang Up & Sign Out", color = BlueboxColors.HangupRed, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showConfirmSignOutActiveCall = false }) {
                    Text("Cancel", color = BlueboxColors.CreamMuted)
                }
            },
        )
    }

    // Two-step destructive In-App Account Deletion dialog (`DELETE /api/cloud/account`)
    if (deleteAccountStep == 1) {
        AlertDialog(
            onDismissRequest = { deleteAccountStep = 0 },
            containerColor = BlueboxColors.ObsidianElevated,
            titleContentColor = BlueboxColors.Cream,
            textContentColor = BlueboxColors.CreamMuted,
            title = { Text("Delete your Bluebox account?", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    text = "This permanently cancels your Bluebox plan, stops any active calls, releases all Bluebox phone numbers, and deletes your call transcripts and cloned voices. This action cannot be undone.",
                    lineHeight = 20.sp,
                )
            },
            confirmButton = {
                TextButton(onClick = { deleteAccountStep = 2 }) {
                    Text("Continue", color = BlueboxColors.HangupRed, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { deleteAccountStep = 0 }) {
                    Text("Cancel", color = BlueboxColors.CreamMuted)
                }
            },
        )
    } else if (deleteAccountStep == 2) {
        AlertDialog(
            onDismissRequest = { deleteAccountStep = 0 },
            containerColor = BlueboxColors.ObsidianElevated,
            titleContentColor = BlueboxColors.Cream,
            textContentColor = BlueboxColors.CreamMuted,
            title = { Text("Confirm Permanent Deletion", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    text = "Your account (${domain.session.accountLabel ?: "current account"}) will be closed immediately and permanently.",
                    lineHeight = 20.sp,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        deleteAccountStep = 0
                        scope.launch { store.deleteAccount() }
                    },
                ) {
                    Text("Delete Account Permanently", color = BlueboxColors.HangupRed, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { deleteAccountStep = 0 }) {
                    Text("Keep Account", color = BlueboxColors.CreamMuted)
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
                store.refreshNumbersAndWallet()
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
            Text(
                text = "Numbers & Account",
                color = BlueboxColors.Cream,
                fontSize = 30.sp,
                fontWeight = FontWeight.Bold,
            )

            // 1. Dedicated US Bluebox Lines (lists ALL active, releasing & pending dedicated numbers)
            val activeDedicated = domain.dedicatedBlueboxNumbers
            val releasingDedicated = domain.releasingBlueboxNumbers
            val otherDedicated = domain.numbers.filter {
                it.kind == PhoneNumberKind.DEDICATED_BLUEBOX &&
                    it.status != PhoneNumberStatus.Active &&
                    it.status != PhoneNumberStatus.Releasing &&
                    it.status != PhoneNumberStatus.Released
            }

            BlueboxCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "Dedicated Bluebox Line",
                            color = BlueboxColors.Cream,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            text = "Your own US number for outbound calls and automatic inbound call answering. Uses part of your account balance monthly.",
                            color = BlueboxColors.CreamMuted,
                            fontSize = 13.5.sp,
                            lineHeight = 19.sp,
                        )
                    }

                    activeDedicated.forEach { num ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(BlueboxColors.ObsidianInput)
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Text(
                                    text = PhoneNumberNormalizer.formatDisplay(num.e164),
                                    color = BlueboxColors.CallerAmber,
                                    fontSize = 19.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                )
                                Text(
                                    text = "Inbound + Outbound active · US line",
                                    color = BlueboxColors.CreamMuted,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium,
                                )
                            }
                            TextButton(
                                enabled = !uiState.isBusy && domain.isCloudCallsAvailable,
                                onClick = { numberPendingRelease = num },
                            ) {
                                Text(
                                    text = "Release",
                                    color = BlueboxColors.HangupRed,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }

                    releasingDedicated.forEach { num ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(BlueboxColors.ObsidianInput)
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(
                                        text = PhoneNumberNormalizer.formatDisplay(num.e164),
                                        color = BlueboxColors.CreamMuted,
                                        fontSize = 17.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFamily = FontFamily.Monospace,
                                    )
                                    StatusTag(
                                        text = "RELEASING",
                                        color = BlueboxColors.CallerAmber,
                                        bg = BlueboxColors.CallerAmberSoft,
                                    )
                                }
                                Text(
                                    text = "Release in progress — pull down to refresh.",
                                    color = BlueboxColors.CreamFaint,
                                    fontSize = 12.sp,
                                )
                            }
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                color = BlueboxColors.CallerAmber,
                                strokeWidth = 2.dp,
                            )
                        }
                    }

                    otherDedicated.forEach { num ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(BlueboxColors.ObsidianInput)
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = PhoneNumberNormalizer.formatDisplay(num.e164),
                                color = BlueboxColors.CreamMuted,
                                fontSize = 16.sp,
                                fontFamily = FontFamily.Monospace,
                            )
                            StatusTag(
                                text = num.status.rawValue.uppercase(),
                                color = BlueboxColors.CreamMuted,
                                bg = BlueboxColors.ObsidianElevated,
                            )
                        }
                    }

                    if (activeDedicated.size < 2 && domain.isCloudCallsAvailable) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Text(
                                text = "Preferred US area code",
                                color = BlueboxColors.CreamMuted,
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.Medium,
                            )
                            BlueboxTextField(
                                value = desiredAreaCode,
                                onValueChange = { raw ->
                                    desiredAreaCode = raw.filter { it.isDigit() }.take(3)
                                },
                                placeholder = "415",
                                modifier = Modifier.width(86.dp),
                                textStyle = TextStyle(
                                    color = BlueboxColors.Cream,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    textAlign = TextAlign.Center,
                                ),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                borderColor = BlueboxColors.Hairline,
                            )
                        }

                        BlueboxActionButton(
                            text = if (activeDedicated.isEmpty()) "Activate Dedicated US Line" else "Add Second US Line",
                            icon = Icons.Rounded.AddIcCall,
                            kind = if (activeDedicated.isEmpty()) BlueboxButtonKind.ELECTRIC_BLUE else BlueboxButtonKind.OBSIDIAN_OUTLINE,
                            enabled = !uiState.isBusy && releasingDedicated.isEmpty(),
                            loading = uiState.isBusy,
                            onClick = { showConfirmActivateNumber = true },
                        )
                    }
                }
            }

            // 2. Verified Caller ID (Hidden when carrier is Twilio, API key, or Cloud Calls closed)
            if (!domain.isTwilioOnlyCarrier && !domain.session.usesApiKey && domain.isCloudCallsAvailable) {
                val verified = domain.verifiedCallerIdNumber
                BlueboxCard {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Verified,
                                    contentDescription = null,
                                    tint = BlueboxColors.Cream,
                                    modifier = Modifier.size(19.dp),
                                )
                                Text(
                                    text = "Verified Caller ID",
                                    color = BlueboxColors.Cream,
                                    fontSize = 17.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                            StatusTag(
                                text = if (verified != null) "ACTIVE" else "OPTIONAL",
                                color = if (verified != null) BlueboxColors.VerifiedGreen else BlueboxColors.CreamMuted,
                                bg = if (verified != null) BlueboxColors.VerifiedGreenSoft else BlueboxColors.ObsidianInput,
                            )
                        }

                        if (verified != null) {
                            Text(
                                text = PhoneNumberNormalizer.formatDisplay(verified.e164),
                                color = BlueboxColors.Cream,
                                fontSize = 20.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                            )
                        }

                        Text(
                            text = "Verify your own US number to use as outbound Caller ID where supported by the active carrier.",
                            color = BlueboxColors.CreamMuted,
                            fontSize = 13.5.sp,
                            lineHeight = 19.sp,
                        )

                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable { showAddCallerId = !showAddCallerId }
                                .padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.AddCircleOutline,
                                contentDescription = null,
                                tint = BlueboxColors.ElectricBlueGlow,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = if (showAddCallerId) "Hide Verification Form" else "Verify a US Caller ID",
                                color = BlueboxColors.ElectricBlueGlow,
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }

                        AnimatedVisibility(visible = showAddCallerId) {
                            Column(
                                modifier = Modifier.padding(top = 4.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                val pendingE164 = uiState.pendingNumberVerificationE164
                                if (pendingE164 != null) {
                                    Text(
                                        text = "Enter 6-digit SMS code sent to ${PhoneNumberNormalizer.formatDisplay(pendingE164)}",
                                        color = BlueboxColors.CreamMuted,
                                        fontSize = 13.sp,
                                    )
                                    BlueboxTextField(
                                        value = extraCallerCode,
                                        onValueChange = { raw -> extraCallerCode = raw.filter { it.isDigit() }.take(6) },
                                        placeholder = "123456",
                                        textStyle = TextStyle(
                                            color = BlueboxColors.Cream,
                                            fontSize = 18.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                        ),
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    )
                                    BlueboxActionButton(
                                        text = "Confirm Caller ID",
                                        enabled = extraCallerCode.length == 6,
                                        loading = uiState.isBusy,
                                        onClick = {
                                            scope.launch {
                                                store.confirmAdditionalCallerId(extraCallerCode)
                                                extraCallerCode = ""
                                                extraCallerPhone = ""
                                            }
                                        },
                                    )
                                } else {
                                    BlueboxTextField(
                                        value = extraCallerPhone,
                                        onValueChange = { extraCallerPhone = it },
                                        placeholder = "(415) 555-0190",
                                        textStyle = TextStyle(
                                            color = BlueboxColors.Cream,
                                            fontSize = 16.sp,
                                            fontFamily = FontFamily.Monospace,
                                        ),
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                                    )
                                    BlueboxActionButton(
                                        text = "Send Verification SMS",
                                        kind = BlueboxButtonKind.OBSIDIAN_OUTLINE,
                                        enabled = PhoneNumberNormalizer.normalizeUS(extraCallerPhone) != null,
                                        loading = uiState.isBusy,
                                        onClick = {
                                            scope.launch {
                                                store.startAdditionalCallerIdVerification(extraCallerPhone)
                                            }
                                        },
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // 3. Read-Only Account & Plan Status (Google Play Billing Compliant)
            BlueboxCard {
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = "Bluebox Account",
                                color = BlueboxColors.Cream,
                                fontSize = 18.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            domain.session.accountLabel?.let { label ->
                                Text(
                                    text = label,
                                    color = BlueboxColors.CreamMuted,
                                    fontSize = 13.sp,
                                    fontFamily = FontFamily.Monospace,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        if (domain.walletLoaded) {
                            StatusTag(
                                text = if (domain.wallet.plan.open) "ACTIVE" else "INACTIVE",
                                color = if (domain.wallet.plan.open) BlueboxColors.VerifiedGreen else BlueboxColors.CallerAmber,
                                bg = if (domain.wallet.plan.open) BlueboxColors.VerifiedGreenSoft else BlueboxColors.CallerAmberSoft,
                            )
                        }
                    }

                    if (domain.walletLoaded) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            AccountMetricTile(
                                title = "Est. Minutes",
                                value = "${domain.wallet.estimatedMinutesLeft} min",
                                modifier = Modifier.weight(1f),
                            )
                            AccountMetricTile(
                                title = "Auto-Refill",
                                value = if (domain.wallet.keepGoing.isOn) "On" else "Off",
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }

                    // Neutral plain text ONLY — zero prices, zero external purchase buttons/links
                    Text(
                        text = "Manage your Bluebox plan and balance on your account online.",
                        color = BlueboxColors.CreamMuted,
                        fontSize = 13.5.sp,
                        lineHeight = 19.sp,
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        Text(
                            text = "Terms of Service",
                            color = BlueboxColors.ElectricBlueGlow,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            textDecoration = TextDecoration.Underline,
                            modifier = Modifier.clickable { onOpenLegalUrl(BLUEBOX_TERMS_URL) },
                        )
                        Text(
                            text = "Privacy Policy",
                            color = BlueboxColors.ElectricBlueGlow,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            textDecoration = TextDecoration.Underline,
                            modifier = Modifier.clickable { onOpenLegalUrl(BLUEBOX_PRIVACY_URL) },
                        )
                    }
                }
            }

            // 4. Session Controls, Collapsible Server URL & In-App Account Deletion
            BlueboxCard {
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(BlueboxColors.ObsidianInput)
                            .clickable { showServerSection = !showServerSection }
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
                        val hostLabel = remember(domain.apiBaseUrl) {
                            runCatching { URI(domain.apiBaseUrl).host }
                                .getOrNull()
                                ?.takeIf { it.isNotBlank() }
                                ?: domain.apiBaseUrl
                        }
                        Text(
                            text = "Server: $hostLabel",
                            color = BlueboxColors.CreamMuted,
                            fontSize = 13.sp,
                            fontFamily = FontFamily.Monospace,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Icon(
                            imageVector = if (showServerSection) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                            contentDescription = "Edit API server",
                            tint = BlueboxColors.CreamFaint,
                            modifier = Modifier.size(18.dp),
                        )
                    }

                    AnimatedVisibility(visible = showServerSection) {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            BlueboxTextField(
                                value = baseUrlDraft,
                                onValueChange = { baseUrlDraft = it },
                                placeholder = BlueboxApiClient.DEFAULT_BASE_URL,
                                textStyle = TextStyle(
                                    color = BlueboxColors.Cream,
                                    fontSize = 14.sp,
                                    fontFamily = FontFamily.Monospace,
                                ),
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Uri,
                                    capitalization = KeyboardCapitalization.None,
                                    autoCorrectEnabled = false,
                                ),
                                borderColor = BlueboxColors.Hairline,
                            )
                            Text(
                                text = "Changing the server signs you out so credentials are never sent to another host.",
                                color = BlueboxColors.CreamFaint,
                                fontSize = 12.sp,
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                BlueboxActionButton(
                                    text = "Save API URL",
                                    kind = BlueboxButtonKind.OBSIDIAN_OUTLINE,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        scope.launch {
                                            if (store.updateApiBaseUrl(baseUrlDraft)) {
                                                showServerSection = false
                                                store.showSuccess("API URL saved: ${store.state.apiBaseUrl}")
                                            }
                                        }
                                    },
                                )
                                BlueboxActionButton(
                                    text = "Default",
                                    kind = BlueboxButtonKind.OBSIDIAN_OUTLINE,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        baseUrlDraft = BlueboxApiClient.DEFAULT_BASE_URL
                                        scope.launch { store.updateApiBaseUrl(BlueboxApiClient.DEFAULT_BASE_URL) }
                                    },
                                )
                            }
                        }
                    }

                    HorizontalDivider(color = BlueboxColors.Hairline)

                    BlueboxActionButton(
                        text = if (domain.session.isDemo) "Exit Offline Preview" else "Sign Out",
                        icon = Icons.AutoMirrored.Rounded.Logout,
                        kind = BlueboxButtonKind.OBSIDIAN_OUTLINE,
                        onClick = {
                            if (!domain.session.isDemo && domain.activeCalls.isNotEmpty()) {
                                showConfirmSignOutActiveCall = true
                            } else {
                                scope.launch { store.signOut() }
                            }
                        },
                    )

                    // Required In-App Account Deletion (`DELETE /api/cloud/account`)
                    if (!domain.session.isDemo) {
                        if (domain.session.usesApiKey) {
                            Text(
                                text = "To permanently delete your Bluebox account in the app, sign out and sign in with your email address.",
                                color = BlueboxColors.CreamFaint,
                                fontSize = 12.5.sp,
                                lineHeight = 17.sp,
                            )
                        } else {
                            BlueboxActionButton(
                                text = "Delete Account",
                                icon = Icons.Rounded.DeleteForever,
                                kind = BlueboxButtonKind.HANGUP_RED,
                                loading = uiState.isBusy,
                                onClick = { deleteAccountStep = 1 },
                            )
                        }
                    }
                }
            }

            Spacer(Modifier.height(14.dp))
        }
    }
}

@Composable
private fun StatusTag(
    text: String,
    color: Color,
    bg: Color,
) {
    Box(
        modifier = Modifier
            .clip(CircleShape)
            .background(bg)
            .padding(horizontal = 9.dp, vertical = 4.dp),
    ) {
        Text(
            text = text,
            color = color,
            fontSize = 10.5.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 0.5.sp,
        )
    }
}

@Composable
private fun AccountMetricTile(
    title: String,
    value: String,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(BlueboxColors.ObsidianInput)
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text(
            text = title,
            color = BlueboxColors.CreamFaint,
            fontSize = 11.5.sp,
            fontWeight = FontWeight.Medium,
        )
        Text(
            text = value,
            color = BlueboxColors.Cream,
            fontSize = 16.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
        )
    }
}
