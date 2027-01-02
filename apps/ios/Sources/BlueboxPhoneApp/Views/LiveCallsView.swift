#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// Live Stage & Recent Call History:
/// - Live elapsed clock counts up during active real calls via `TimelineView`
/// - Retryable red Hang Up button (never permanently stuck on carrier/network errors)
/// - Positional turn IDs prevent duplicate-sentence collisions; 7-day purged calls display cleanly
public struct LiveCallsView: View {
    @Bindable var store: BlueboxStore
    @State private var expandedDTMFCallId: String?
    @State private var expandedRecentCallIds: Set<String> = []
    @State private var copiedCallId: String?

    public init(store: BlueboxStore) {
        self.store = store
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    stageSummaryHeader

                    if store.state.activeCalls.isEmpty {
                        emptyActiveStage
                    } else {
                        TimelineView(.periodic(from: .now, by: 1)) { context in
                            VStack(alignment: .leading, spacing: 16) {
                                ForEach(store.state.activeCalls) { call in
                                    activeCallCard(call, now: context.date)
                                }
                            }
                        }
                    }

                    if !store.state.recentCalls.isEmpty {
                        recentCallsSection
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 34)
            }
            .background(BlueboxTheme.obsidian.ignoresSafeArea())
            .refreshable {
                await store.refreshCalls()
            }
            .navigationTitle("Live Stage")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    if store.state.session.isDemo {
                        Button {
                            store.simulateInboundDemoCall()
                        } label: {
                            Label("Inbound", systemImage: "phone.arrow.down.left.fill")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(BlueboxTheme.callerAmber)
                        }
                    } else {
                        Button {
                            Task { await store.refreshCalls() }
                        } label: {
                            Image(systemName: "arrow.clockwise")
                                .foregroundStyle(BlueboxTheme.cream)
                        }
                        .accessibilityLabel("Refresh calls")
                    }
                }
            }
        }
    }

    private var stageSummaryHeader: some View {
        HStack(spacing: 10) {
            counterPill(
                label: "Outbound",
                count: store.state.activeOutboundCalls.count,
                color: BlueboxTheme.electricBlueGlow,
                bg: BlueboxTheme.electricBlueSoft
            )
            counterPill(
                label: "Inbound",
                count: store.state.activeInboundCalls.count,
                color: BlueboxTheme.callerAmber,
                bg: BlueboxTheme.callerAmberSoft
            )
            Spacer()
            HStack(spacing: 5) {
                Image(systemName: "waveform.slash")
                    .font(.caption2.weight(.semibold))
                Text("Not recorded")
                    .font(.caption.weight(.semibold))
            }
            .foregroundStyle(BlueboxTheme.creamMuted)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(BlueboxTheme.obsidianCard, in: Capsule())
            .overlay { Capsule().strokeBorder(BlueboxTheme.hairline, lineWidth: 1) }
        }
    }

    private var emptyActiveStage: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 10) {
                    Image(systemName: "phone.badge.waveform.fill")
                        .font(.title2)
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                    Text("No active call right now")
                        .font(.title3.weight(.bold))
                        .foregroundStyle(BlueboxTheme.cream)
                }

                Text(
                    store.state.isCloudCallsAvailable
                        ? "Start an outbound call from Dial, or let Bluebox answer incoming calls on your dedicated US Bluebox line."
                        : "Cloud Phone calls are currently unavailable on this server."
                )
                .font(.subheadline)
                .foregroundStyle(BlueboxTheme.creamMuted)

                if store.state.isCloudCallsAvailable {
                    HStack(spacing: 10) {
                        Button {
                            store.selectedTab = .dial
                        } label: {
                            Label("Start a Call", systemImage: "phone.arrow.up.right.fill")
                        }
                        .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))

                        if store.state.session.isDemo {
                            Button {
                                store.simulateInboundDemoCall()
                            } label: {
                                Label("Test Inbound", systemImage: "phone.arrow.down.left")
                            }
                            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                        }
                    }
                }
            }
        }
    }

    private func activeCallCard(_ call: CloudCallRecord, now: Date) -> some View {
        let isInbound = call.direction == .inbound
        let accent = isInbound ? BlueboxTheme.callerAmber : BlueboxTheme.electricBlueGlow
        let accentSoft = isInbound ? BlueboxTheme.callerAmberSoft : BlueboxTheme.electricBlueSoft
        let displaySecs = store.liveDisplaySeconds(for: call, at: now)
        let canRetry = store.canRetryHangUp(for: call, at: now)
        let isRetry = store.isHangUpRetryState(for: call, at: now)

        return BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .center, spacing: 8) {
                    HStack(spacing: 6) {
                        LivePulseDot(color: accent)
                        Text(isInbound ? "INBOUND" : "OUTBOUND")
                            .font(.caption2.weight(.heavy))
                            .tracking(0.6)
                            .foregroundStyle(accent)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 5)
                    .background(accentSoft, in: Capsule())

                    Text(call.status.displayLabel)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(BlueboxTheme.cream)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(BlueboxTheme.obsidianInput, in: Capsule())

                    Spacer()

                    Text(BlueboxCallPolicy.formatDuration(seconds: displaySecs))
                        .font(.subheadline.weight(.bold).monospaced())
                        .foregroundStyle(BlueboxTheme.cream)
                        .monospacedDigit()
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text(call.displayTitle)
                        .font(.title3.weight(.bold))
                        .foregroundStyle(BlueboxTheme.cream)

                    HStack(spacing: 6) {
                        Text(PhoneNumberNormalizer.formatDisplay(call.counterpartyNumber))
                            .font(.footnote.monospaced())
                            .foregroundStyle(BlueboxTheme.creamMuted)
                            .lineLimit(1)
                            .minimumScaleFactor(0.85)

                        Text("·")
                            .foregroundStyle(BlueboxTheme.creamFaint)

                        Text(VoiceOption.displayName(for: call.voice, catalog: store.state.availableVoices))
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                            .lineLimit(1)

                        Spacer(minLength: 4)

                        HStack(spacing: 4) {
                            Image(systemName: "lock.slash.fill")
                                .font(.caption2)
                            Text("Not recorded")
                                .font(.caption2.weight(.semibold))
                        }
                        .foregroundStyle(BlueboxTheme.creamFaint)
                        .lineLimit(1)
                    }
                }

                VStack(alignment: .leading, spacing: 8) {
                    if call.turns.isEmpty {
                        HStack(spacing: 8) {
                            ProgressView().controlSize(.small).tint(accent)
                            Text(call.status == .ringing ? "Ringing counterparty…" : "Waiting for first words…")
                                .font(.subheadline)
                                .foregroundStyle(BlueboxTheme.creamMuted)
                        }
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    } else {
                        ForEach(call.turns) { turn in
                            transcriptBubble(turn: turn, isInbound: isInbound)
                        }
                    }
                }

                if expandedDTMFCallId == call.id {
                    dtmfKeypad(for: call.id)
                }

                HStack(spacing: 10) {
                    Button {
                        withAnimation(.easeInOut(duration: 0.2)) {
                            expandedDTMFCallId = (expandedDTMFCallId == call.id) ? nil : call.id
                        }
                    } label: {
                        Image(systemName: "circle.grid.3x3.fill")
                            .font(.body.weight(.semibold))
                            .foregroundStyle(BlueboxTheme.cream)
                            .frame(width: 50, height: 50)
                            .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                            .overlay {
                                RoundedRectangle(cornerRadius: 16, style: .continuous)
                                    .strokeBorder(BlueboxTheme.hairlineStrong, lineWidth: 1)
                            }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Keypad")

                    Button {
                        Task { await store.hangUp(callId: call.id) }
                    } label: {
                        let title = isRetry ? "Try Hang Up Again" : (call.ending ? "Hanging Up…" : "Hang Up")
                        Label(title, systemImage: "phone.down.fill")
                    }
                    .buttonStyle(BlueboxPrimaryButtonStyle(kind: .hangupRed))
                    .disabled(!canRetry)
                }
            }
        }
    }

    @ViewBuilder
    private func transcriptBubble(turn: CallTurn, isInbound: Bool) -> some View {
        switch turn.who {
        case .dtmf:
            HStack(spacing: 6) {
                Image(systemName: "circle.grid.3x3")
                    .font(.caption2)
                Text("Pressed \(turn.words)")
                    .font(.caption.weight(.semibold).monospaced())
            }
            .foregroundStyle(BlueboxTheme.callerAmber)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(BlueboxTheme.callerAmberSoft, in: Capsule())

        case .bluebox:
            HStack {
                Spacer(minLength: 24)
                VStack(alignment: .trailing, spacing: 3) {
                    Text("Bluebox")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                    Text(turn.words)
                        .font(.subheadline)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 9)
                        .background(BlueboxTheme.electricBlue, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
                }
            }

        case .them:
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text(isInbound ? "Caller" : "Them")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(BlueboxTheme.callerAmber)
                    Text(turn.words)
                        .font(.subheadline)
                        .foregroundStyle(BlueboxTheme.cream)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 9)
                        .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
                        .overlay {
                            RoundedRectangle(cornerRadius: 15, style: .continuous)
                                .strokeBorder(BlueboxTheme.callerAmber.opacity(0.28), lineWidth: 1)
                        }
                }
                Spacer(minLength: 24)
            }
        }
    }

    private func dtmfKeypad(for callId: String) -> some View {
        let rows = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["*", "0", "#"]]
        return VStack(spacing: 8) {
            ForEach(rows, id: \.self) { row in
                HStack(spacing: 8) {
                    ForEach(row, id: \.self) { digit in
                        Button {
                            Task { await store.sendDTMF(callId: callId, digits: digit) }
                        } label: {
                            Text(digit)
                                .font(.headline.monospaced())
                                .foregroundStyle(BlueboxTheme.cream)
                                .frame(maxWidth: .infinity)
                                .frame(height: 38)
                                .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .padding(10)
        .background(BlueboxTheme.obsidianElevated, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private var recentCallsSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("RECENT CALLS")
                .font(.caption2.weight(.bold))
                .tracking(0.8)
                .foregroundStyle(BlueboxTheme.creamFaint)
                .padding(.top, 6)

            ForEach(store.state.recentCalls) { call in
                recentCallCard(call)
            }
        }
    }

    private func recentCallCard(_ call: CloudCallRecord) -> some View {
        let isExpanded = expandedRecentCallIds.contains(call.id)
        let shareText = call.formattedTranscriptForSharing(voices: store.state.availableVoices)

        return BlueboxCard {
            VStack(alignment: .leading, spacing: 10) {
                Button {
                    withAnimation(.easeInOut(duration: 0.22)) {
                        if isExpanded {
                            expandedRecentCallIds.remove(call.id)
                        } else {
                            expandedRecentCallIds.insert(call.id)
                        }
                    }
                } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Image(systemName: call.direction == .inbound ? "phone.arrow.down.left" : "phone.arrow.up.right")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(call.direction == .inbound ? BlueboxTheme.callerAmber : BlueboxTheme.electricBlueGlow)
                            Text(call.displayTitle)
                                .font(.headline)
                                .foregroundStyle(BlueboxTheme.cream)
                            Spacer()
                            Text(BlueboxCallPolicy.formatDuration(seconds: call.seconds))
                                .font(.caption.monospaced())
                                .foregroundStyle(BlueboxTheme.creamMuted)
                            Image(systemName: isExpanded ? "chevron.up" : "chevron.down")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(BlueboxTheme.creamFaint)
                        }

                        if !call.result.isEmpty {
                            Text(call.result)
                                .font(.subheadline)
                                .foregroundStyle(BlueboxTheme.creamMuted)
                                .multilineTextAlignment(.leading)
                        } else if call.isPurgedOlderCall {
                            Text("Details deleted after 7 days")
                                .font(.footnote)
                                .foregroundStyle(BlueboxTheme.creamFaint)
                        }

                        HStack(spacing: 8) {
                            Text(call.status == .failed ? "Did not connect" : "Completed")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(BlueboxTheme.creamFaint)
                            Text("·")
                                .foregroundStyle(BlueboxTheme.creamFaint)
                            Text(VoiceOption.displayName(for: call.voice, catalog: store.state.availableVoices))
                                .font(.caption)
                                .foregroundStyle(BlueboxTheme.creamFaint)
                            Spacer()
                            if !call.turns.isEmpty {
                                Text("\(call.turns.count) turns")
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(BlueboxTheme.electricBlueGlow)
                            }
                        }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)

                if isExpanded {
                    Divider().overlay(BlueboxTheme.hairline)

                    if call.turns.isEmpty {
                        Text(
                            call.isPurgedOlderCall
                                ? "Call details and transcript are removed automatically after 7 days."
                                : "No transcript turns recorded for this call."
                        )
                        .font(.footnote)
                        .foregroundStyle(BlueboxTheme.creamFaint)
                    } else {
                        VStack(alignment: .leading, spacing: 8) {
                            ForEach(call.turns) { turn in
                                transcriptBubble(turn: turn, isInbound: call.direction == .inbound)
                            }
                        }
                    }

                    HStack(spacing: 10) {
                        Button {
                            #if canImport(UIKit)
                            UIPasteboard.general.string = shareText
                            #endif
                            copiedCallId = call.id
                            store.bannerSuccess = "Call summary copied."
                        } label: {
                            Label(copiedCallId == call.id ? "Copied" : "Copy", systemImage: copiedCallId == call.id ? "checkmark" : "doc.on.doc")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(BlueboxTheme.cream)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(BlueboxTheme.obsidianInput, in: Capsule())
                        }
                        .buttonStyle(.plain)

                        ShareLink(item: shareText) {
                            Label("Share", systemImage: "square.and.arrow.up")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(BlueboxTheme.cream)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(BlueboxTheme.obsidianInput, in: Capsule())
                        }
                        .buttonStyle(.plain)

                        Spacer()
                    }
                    .padding(.top, 2)
                }
            }
        }
    }

    private func counterPill(label: String, count: Int, color: Color, bg: Color) -> some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text("\(count) \(label)")
                .font(.caption.weight(.bold))
                .foregroundStyle(color)
        }
        .padding(.horizontal, 11)
        .padding(.vertical, 6)
        .background(bg, in: Capsule())
    }
}
