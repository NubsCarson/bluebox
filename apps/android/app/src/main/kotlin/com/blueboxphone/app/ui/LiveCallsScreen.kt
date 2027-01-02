package com.blueboxphone.app.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.CallMade
import androidx.compose.material.icons.automirrored.rounded.CallReceived
import androidx.compose.material.icons.rounded.CallEnd
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Dialpad
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.PhoneInTalk
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.blueboxphone.app.core.AppTab
import com.blueboxphone.app.core.BlueboxCallPolicy
import com.blueboxphone.app.core.BlueboxStore
import com.blueboxphone.app.core.BlueboxUiState
import com.blueboxphone.app.core.CallDirection
import com.blueboxphone.app.core.CallTurn
import com.blueboxphone.app.core.CallTurnSpeaker
import com.blueboxphone.app.core.CloudCallRecord
import com.blueboxphone.app.core.CloudCallStatus
import com.blueboxphone.app.core.PhoneNumberNormalizer
import com.blueboxphone.app.core.VoiceOption
import com.blueboxphone.app.ui.components.BlueboxActionButton
import com.blueboxphone.app.ui.components.BlueboxButtonKind
import com.blueboxphone.app.ui.components.BlueboxCard
import com.blueboxphone.app.ui.components.BlueboxPill
import com.blueboxphone.app.ui.components.LivePulseDot
import com.blueboxphone.app.ui.theme.BlueboxColors
import kotlinx.coroutines.launch

/**
 * Live Stage & Recent Call History:
 * - Active call card with 2.5s live transcript polling, real-time local ticking clock,
 *   human-friendly voice name, "Not recorded" badge, inline DTMF keypad, and retryable red Hang Up.
 * - Expandable Recent Calls cards (including 7-day purged call handling) + Copy & Share controls.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LiveCallsScreen(
    uiState: BlueboxUiState,
    store: BlueboxStore,
) {
    val domain = uiState.domain
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var expandedDtmfCallId by remember { mutableStateOf<String?>(null) }
    var expandedRecentIds by remember { mutableStateOf(setOf<String>()) }
    var copiedCallId by remember { mutableStateOf<String?>(null) }
    var isRefreshing by remember { mutableStateOf(false) }

    PullToRefreshBox(
        isRefreshing = isRefreshing,
        onRefresh = {
            scope.launch {
                isRefreshing = true
                store.refreshCalls()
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
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            // Top Bar
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = "Live Stage",
                    color = BlueboxColors.Cream,
                    fontSize = 30.sp,
                    fontWeight = FontWeight.Bold,
                )
                if (domain.session.isDemo) {
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(BlueboxColors.CallerAmberSoft)
                            .clickable { store.simulateInboundDemoCall() }
                            .padding(horizontal = 11.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Rounded.CallReceived,
                            contentDescription = "Simulate inbound call",
                            tint = BlueboxColors.CallerAmber,
                            modifier = Modifier.size(14.dp),
                        )
                        Text(
                            text = "Inbound",
                            color = BlueboxColors.CallerAmber,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                } else {
                    IconButton(onClick = { scope.launch { store.refreshCalls() } }) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = "Refresh calls",
                            tint = BlueboxColors.Cream,
                        )
                    }
                }
            }

            // Quiet connection warning (clears automatically on next successful poll)
            uiState.quietConnectionWarning?.let { warning ->
                BlueboxPill(
                    text = warning,
                    icon = Icons.Rounded.WifiOff,
                    tint = BlueboxColors.CallerAmber,
                    iconTint = BlueboxColors.CallerAmber,
                    backgroundColor = BlueboxColors.CallerAmberSoft,
                    borderColor = null,
                )
            }

            // Stage Summary Counters
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                CounterPill(
                    label = "Outbound",
                    count = domain.activeOutboundCalls.count(),
                    color = BlueboxColors.ElectricBlueGlow,
                    bg = BlueboxColors.ElectricBlueSoft,
                )
                CounterPill(
                    label = "Inbound",
                    count = domain.activeInboundCalls.count(),
                    color = BlueboxColors.CallerAmber,
                    bg = BlueboxColors.CallerAmberSoft,
                )
                Spacer(Modifier.weight(1f))
                BlueboxPill(
                    text = "Not recorded",
                    icon = Icons.Rounded.GraphicEq,
                    tint = BlueboxColors.CreamMuted,
                )
            }

            // Active Stage
            if (domain.activeCalls.isEmpty()) {
                BlueboxCard {
                    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.PhoneInTalk,
                                contentDescription = null,
                                tint = BlueboxColors.ElectricBlueGlow,
                                modifier = Modifier.size(24.dp),
                            )
                            Text(
                                text = "No active call right now",
                                color = BlueboxColors.Cream,
                                fontSize = 19.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Text(
                            text = if (domain.isCloudCallsAvailable) {
                                "Start an outbound call from Dial, or let Bluebox answer incoming calls on your dedicated US Bluebox line."
                            } else {
                                "Cloud Phone calls are currently unavailable on this server."
                            },
                            color = BlueboxColors.CreamMuted,
                            fontSize = 14.sp,
                            lineHeight = 20.sp,
                        )
                        if (domain.isCloudCallsAvailable) {
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                BlueboxActionButton(
                                    text = "Start a Call",
                                    icon = Icons.AutoMirrored.Rounded.CallMade,
                                    modifier = Modifier.weight(1f),
                                    onClick = { store.selectTab(AppTab.DIAL) },
                                )
                                if (domain.session.isDemo) {
                                    BlueboxActionButton(
                                        text = "Test Inbound",
                                        icon = Icons.AutoMirrored.Rounded.CallReceived,
                                        kind = BlueboxButtonKind.OBSIDIAN_OUTLINE,
                                        modifier = Modifier.weight(1f),
                                        onClick = { store.simulateInboundDemoCall() },
                                    )
                                }
                            }
                        }
                    }
                }
            } else {
                domain.activeCalls.forEach { call ->
                    val displaySeconds = domain.liveDisplaySeconds(call, uiState.clockTickEpochSeconds)
                    ActiveCallCard(
                        call = call,
                        displaySeconds = displaySeconds,
                        voices = domain.availableVoices,
                        isDtmfExpanded = expandedDtmfCallId == call.id,
                        onToggleDtmf = {
                            expandedDtmfCallId = if (expandedDtmfCallId == call.id) null else call.id
                        },
                        onSendDtmf = { digit ->
                            scope.launch { store.sendDtmf(call.id, digit) }
                        },
                        onHangUp = {
                            scope.launch { store.hangUp(call.id) }
                        },
                    )
                }
            }

            // Recent Calls
            if (domain.recentCalls.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = "RECENT CALLS",
                        color = BlueboxColors.CreamFaint,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.8.sp,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                    domain.recentCalls.forEach { call ->
                        val isExpanded = call.id in expandedRecentIds
                        val shareText = call.formattedTranscriptForSharing(domain.availableVoices)
                        RecentCallCard(
                            call = call,
                            voices = domain.availableVoices,
                            isExpanded = isExpanded,
                            isCopied = copiedCallId == call.id,
                            onToggleExpand = {
                                expandedRecentIds = if (isExpanded) {
                                    expandedRecentIds - call.id
                                } else {
                                    expandedRecentIds + call.id
                                }
                            },
                            onCopy = {
                                val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                clipboard?.setPrimaryClip(ClipData.newPlainText("Bluebox Call Transcript", shareText))
                                copiedCallId = call.id
                                store.showSuccess("Call summary copied.")
                            },
                            onShare = {
                                val intent = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_SUBJECT, "Bluebox Call · ${call.displayTitle}")
                                    putExtra(Intent.EXTRA_TEXT, shareText)
                                }
                                context.startActivity(Intent.createChooser(intent, "Share Call Transcript"))
                            },
                        )
                    }
                }
            }

            Spacer(Modifier.height(14.dp))
        }
    }
}

@Composable
private fun ActiveCallCard(
    call: CloudCallRecord,
    displaySeconds: Int,
    voices: List<VoiceOption>,
    isDtmfExpanded: Boolean,
    onToggleDtmf: () -> Unit,
    onSendDtmf: (String) -> Unit,
    onHangUp: () -> Unit,
) {
    val isInbound = call.direction == CallDirection.INBOUND
    val accent = if (isInbound) BlueboxColors.CallerAmber else BlueboxColors.ElectricBlueGlow
    val accentSoft = if (isInbound) BlueboxColors.CallerAmberSoft else BlueboxColors.ElectricBlueSoft

    BlueboxCard {
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(accentSoft)
                        .padding(horizontal = 9.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    LivePulseDot(color = accent)
                    Text(
                        text = if (isInbound) "INBOUND" else "OUTBOUND",
                        color = accent,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = 0.6.sp,
                    )
                }

                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(BlueboxColors.ObsidianInput)
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                ) {
                    Text(
                        text = call.status.displayLabel,
                        color = BlueboxColors.Cream,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                Spacer(Modifier.weight(1f))

                Text(
                    text = BlueboxCallPolicy.formatDuration(displaySeconds),
                    color = BlueboxColors.Cream,
                    fontSize = 14.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = call.displayTitle,
                    color = BlueboxColors.Cream,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = PhoneNumberNormalizer.formatDisplay(call.counterpartyNumber),
                        color = BlueboxColors.CreamMuted,
                        fontSize = 12.5.sp,
                        fontFamily = FontFamily.Monospace,
                        maxLines = 1,
                    )
                    Text("·", color = BlueboxColors.CreamFaint)
                    Text(
                        text = VoiceOption.displayName(call.voice, voices),
                        color = BlueboxColors.CreamMuted,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                    )
                    Spacer(Modifier.weight(1f))
                    Icon(
                        imageVector = Icons.Rounded.Lock,
                        contentDescription = null,
                        tint = BlueboxColors.CreamFaint,
                        modifier = Modifier.size(11.dp),
                    )
                    Text(
                        text = "Not recorded",
                        color = BlueboxColors.CreamFaint,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                    )
                }
            }

            // Live Transcript Bubbles
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (call.turns.isEmpty()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(BlueboxColors.ObsidianInput)
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            color = accent,
                            strokeWidth = 2.dp,
                        )
                        Text(
                            text = if (call.status == CloudCallStatus.RINGING) {
                                "Ringing counterparty…"
                            } else {
                                "Waiting for first words…"
                            },
                            color = BlueboxColors.CreamMuted,
                            fontSize = 13.5.sp,
                        )
                    }
                } else {
                    call.turns.forEach { turn ->
                        TranscriptBubble(turn = turn, isInbound = isInbound)
                    }
                }
            }

            AnimatedVisibility(visible = isDtmfExpanded) {
                DtmfKeypad(onDigit = onSendDtmf)
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(52.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(if (isDtmfExpanded) BlueboxColors.ElectricBlueSoft else BlueboxColors.ObsidianInput)
                        .border(
                            width = 1.dp,
                            color = if (isDtmfExpanded) BlueboxColors.ElectricBlueGlow else BlueboxColors.HairlineStrong,
                            shape = RoundedCornerShape(16.dp),
                        )
                        .clickable(onClick = onToggleDtmf),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Dialpad,
                        contentDescription = "DTMF Keypad",
                        tint = BlueboxColors.Cream,
                        modifier = Modifier.size(20.dp),
                    )
                }

                // Always stays clickable so a failed carrier hangup can be retried immediately
                BlueboxActionButton(
                    text = if (call.ending) "Retry Hang Up" else "Hang Up",
                    icon = Icons.Rounded.CallEnd,
                    kind = BlueboxButtonKind.HANGUP_RED,
                    enabled = true,
                    modifier = Modifier.weight(1f),
                    onClick = onHangUp,
                )
            }
        }
    }
}

@Composable
private fun TranscriptBubble(
    turn: CallTurn,
    isInbound: Boolean,
) {
    when (turn.who) {
        CallTurnSpeaker.DTMF -> {
            BlueboxPill(
                text = "Pressed ${turn.words}",
                icon = Icons.Rounded.Dialpad,
                tint = BlueboxColors.CallerAmber,
                iconTint = BlueboxColors.CallerAmber,
                backgroundColor = BlueboxColors.CallerAmberSoft,
                borderColor = null,
            )
        }

        CallTurnSpeaker.BLUEBOX -> {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
            ) {
                Spacer(Modifier.width(24.dp))
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(
                        text = "Bluebox",
                        color = BlueboxColors.ElectricBlueGlow,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(15.dp))
                            .background(BlueboxColors.ElectricBlue)
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                    ) {
                        Text(
                            text = turn.words,
                            color = Color.White,
                            fontSize = 14.sp,
                            lineHeight = 19.sp,
                        )
                    }
                }
            }
        }

        CallTurnSpeaker.THEM -> {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.Start,
            ) {
                Column(
                    modifier = Modifier.weight(1f, fill = false),
                    horizontalAlignment = Alignment.Start,
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Text(
                        text = if (isInbound) "Caller" else "Them",
                        color = BlueboxColors.CallerAmber,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(15.dp))
                            .background(BlueboxColors.ObsidianInput)
                            .border(1.dp, BlueboxColors.CallerAmber.copy(alpha = 0.28f), RoundedCornerShape(15.dp))
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                    ) {
                        Text(
                            text = turn.words,
                            color = BlueboxColors.Cream,
                            fontSize = 14.sp,
                            lineHeight = 19.sp,
                        )
                    }
                }
                Spacer(Modifier.width(24.dp))
            }
        }
    }
}

@Composable
private fun DtmfKeypad(onDigit: (String) -> Unit) {
    val rows = remember {
        listOf(
            listOf("1", "2", "3"),
            listOf("4", "5", "6"),
            listOf("7", "8", "9"),
            listOf("*", "0", "#"),
        )
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(BlueboxColors.ObsidianElevated)
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        rows.forEach { row ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                row.forEach { digit ->
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(40.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(BlueboxColors.ObsidianInput)
                            .border(1.dp, BlueboxColors.Hairline, RoundedCornerShape(10.dp))
                            .clickable { onDigit(digit) },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = digit,
                            color = BlueboxColors.Cream,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.SemiBold,
                            fontFamily = FontFamily.Monospace,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RecentCallCard(
    call: CloudCallRecord,
    voices: List<VoiceOption>,
    isExpanded: Boolean,
    isCopied: Boolean,
    onToggleExpand: () -> Unit,
    onCopy: () -> Unit,
    onShare: () -> Unit,
) {
    val isInbound = call.direction == CallDirection.INBOUND

    BlueboxCard {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggleExpand),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        imageVector = if (isInbound) Icons.AutoMirrored.Rounded.CallReceived else Icons.AutoMirrored.Rounded.CallMade,
                        contentDescription = null,
                        tint = if (isInbound) BlueboxColors.CallerAmber else BlueboxColors.ElectricBlueGlow,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        text = call.displayTitle,
                        color = BlueboxColors.Cream,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        text = BlueboxCallPolicy.formatDuration(call.seconds),
                        color = BlueboxColors.CreamMuted,
                        fontSize = 12.5.sp,
                        fontFamily = FontFamily.Monospace,
                    )
                    Icon(
                        imageVector = if (isExpanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                        contentDescription = if (isExpanded) "Collapse transcript" else "Expand transcript",
                        tint = BlueboxColors.CreamFaint,
                        modifier = Modifier.size(18.dp),
                    )
                }

                if (call.result.isNotEmpty()) {
                    Text(
                        text = call.result,
                        color = BlueboxColors.CreamMuted,
                        fontSize = 14.sp,
                        lineHeight = 19.sp,
                    )
                } else if (call.isPurgedOlderCall) {
                    Text(
                        text = "Details deleted after 7 days.",
                        color = BlueboxColors.CreamFaint,
                        fontSize = 13.sp,
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = if (call.status == CloudCallStatus.FAILED) "Did not connect" else "Completed",
                        color = BlueboxColors.CreamFaint,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    Text("·", color = BlueboxColors.CreamFaint)
                    Text(
                        text = VoiceOption.displayName(call.voice, voices),
                        color = BlueboxColors.CreamFaint,
                        fontSize = 12.sp,
                    )
                    Spacer(Modifier.weight(1f))
                    if (call.turns.isNotEmpty()) {
                        Text(
                            text = "${call.turns.size} turns",
                            color = BlueboxColors.ElectricBlueGlow,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
            }

            AnimatedVisibility(visible = isExpanded) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    HorizontalDivider(color = BlueboxColors.Hairline)

                    if (call.turns.isEmpty()) {
                        Text(
                            text = if (call.isPurgedOlderCall) {
                                "Bluebox deletes call numbers, tasks, and transcripts automatically after 7 days."
                            } else {
                                "No transcript turns recorded for this call."
                            },
                            color = BlueboxColors.CreamFaint,
                            fontSize = 13.sp,
                        )
                    } else {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            call.turns.forEach { turn ->
                                TranscriptBubble(turn = turn, isInbound = isInbound)
                            }
                        }
                    }

                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.padding(top = 2.dp),
                    ) {
                        SmallChipButton(
                            text = if (isCopied) "Copied" else "Copy",
                            icon = if (isCopied) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                            onClick = onCopy,
                        )
                        SmallChipButton(
                            text = "Share",
                            icon = Icons.Rounded.Share,
                            onClick = onShare,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun SmallChipButton(
    text: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(BlueboxColors.ObsidianInput)
            .border(1.dp, BlueboxColors.Hairline, CircleShape)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = BlueboxColors.Cream,
            modifier = Modifier.size(14.dp),
        )
        Text(
            text = text,
            color = BlueboxColors.Cream,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun CounterPill(
    label: String,
    count: Int,
    color: Color,
    bg: Color,
) {
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(bg)
            .padding(horizontal = 11.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            modifier = Modifier
                .size(7.dp)
                .clip(CircleShape)
                .background(color),
        )
        Text(
            text = "$count $label",
            color = color,
            fontSize = 12.5.sp,
            fontWeight = FontWeight.Bold,
        )
    }
}
