#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

/// Live Multi-Call Stage: displays ALL active inbound AND outbound Cloud Phone calls simultaneously,
/// live transcript bubbles, natural opening (no AI-first opening), "Not recorded" badge,
/// inline DTMF keypad, and instant `#d3271a` Hang Up controls.
public struct LiveCallsView: View {
    @Bindable var store: BlueboxStore
    @State private var expandedDTMFCallId: String?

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
                        if store.state.activeCalls.count > 1 {
                            hangUpAllBar
                        }
                        ForEach(store.state.activeCalls) { call in
                            activeCallCard(call)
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
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(BlueboxTheme.callerAmber)
                        }
                    } else {
                        Button {
                            Task { await store.refreshCalls() }
                        } label: {
                            Image(systemName: "arrow.clockwise")
                                .foregroundStyle(BlueboxTheme.cream)
                        }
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
                    .font(.system(size: 11, weight: .semibold))
                Text("Not recorded")
                    .font(.system(size: 12, weight: .semibold))
            }
            .foregroundStyle(BlueboxTheme.creamMuted)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(BlueboxTheme.obsidianCard, in: Capsule())
            .overlay { Capsule().strokeBorder(BlueboxTheme.hairline, lineWidth: 1) }
        }
    }

    private var hangUpAllBar: some View {
        Button {
            Task { await store.hangUpAll() }
        } label: {
            Label("Hang Up All \(store.state.activeCalls.count) Active Calls", systemImage: "phone.down.fill")
                .font(.system(size: 14.5, weight: .bold))
        }
        .buttonStyle(BlueboxPrimaryButtonStyle(kind: .hangupRed))
    }

    private var emptyActiveStage: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 10) {
                    Image(systemName: "phone.badge.waveform.fill")
                        .font(.system(size: 24))
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                    Text("No active calls right now")
                        .font(.system(size: 19, weight: .bold, design: .rounded))
                        .foregroundStyle(BlueboxTheme.cream)
                }

                Text("Queue one or several parallel calls from Dial, or answer incoming calls automatically on your $1/mo Bluebox line.")
                    .font(.system(size: 14))
                    .foregroundStyle(BlueboxTheme.creamMuted)

                HStack(spacing: 10) {
                    Button {
                        store.selectedTab = .dial
                    } label: {
                        Label("Start Calls", systemImage: "phone.arrow.up.right.fill")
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

    private func activeCallCard(_ call: CloudCallRecord) -> some View {
        let isInbound = call.direction == .inbound
        let accent = isInbound ? BlueboxTheme.callerAmber : BlueboxTheme.electricBlueGlow
        let accentSoft = isInbound ? BlueboxTheme.callerAmberSoft : BlueboxTheme.electricBlueSoft

        return BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                // Header row: direction + status + timer + "Not recorded"
                HStack(alignment: .center, spacing: 8) {
                    HStack(spacing: 6) {
                        LivePulseDot(color: accent)
                        Text(isInbound ? "INBOUND" : "OUTBOUND")
                            .font(.system(size: 11, weight: .heavy))
                            .tracking(0.6)
                            .foregroundStyle(accent)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 5)
                    .background(accentSoft, in: Capsule())

                    Text(call.status.displayLabel)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(BlueboxTheme.cream)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(BlueboxTheme.obsidianInput, in: Capsule())

                    Spacer()

                    Text(BlueboxCallPolicy.formatDuration(seconds: call.seconds))
                        .font(.system(size: 14, weight: .bold, design: .monospaced))
                        .foregroundStyle(BlueboxTheme.cream)
                        .monospacedDigit()
                }

                // Target info + voice + Not recorded badge
                VStack(alignment: .leading, spacing: 4) {
                    Text(call.displayTitle)
                        .font(.system(size: 20, weight: .bold, design: .rounded))
                        .foregroundStyle(BlueboxTheme.cream)

                    HStack(spacing: 8) {
                        Text(PhoneNumberNormalizer.formatDisplay(call.counterpartyNumber))
                            .font(.system(size: 13, design: .monospaced))
                            .foregroundStyle(BlueboxTheme.creamMuted)

                        Text("·")
                            .foregroundStyle(BlueboxTheme.creamFaint)

                        Text(VoiceOption.displayName(for: call.voice))
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(BlueboxTheme.creamMuted)

                        Spacer()

                        HStack(spacing: 4) {
                            Image(systemName: "lock.slash.fill")
                                .font(.system(size: 10))
                            Text("Not recorded")
                                .font(.system(size: 11, weight: .semibold))
                        }
                        .foregroundStyle(BlueboxTheme.creamFaint)
                    }
                }

                // Live Transcript Bubbles
                VStack(alignment: .leading, spacing: 8) {
                    if call.turns.isEmpty {
                        HStack(spacing: 8) {
                            ProgressView().controlSize(.small).tint(accent)
                            Text(call.status == .ringing ? "Ringing counterparty…" : "Waiting for first words…")
                                .font(.system(size: 13.5))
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

                // Inline DTMF keypad toggle (for IVR phone menus)
                if expandedDTMFCallId == call.id {
                    dtmfKeypad(for: call.id)
                }

                // Instant Red Hang Up + DTMF Keypad row
                HStack(spacing: 10) {
                    Button {
                        withAnimation(.easeInOut(duration: 0.2)) {
                            expandedDTMFCallId = (expandedDTMFCallId == call.id) ? nil : call.id
                        }
                    } label: {
                        Image(systemName: "circle.grid.3x3.fill")
                            .font(.system(size: 16, weight: .semibold))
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
                        Label(call.ending ? "Hanging Up…" : "Hang Up", systemImage: "phone.down.fill")
                    }
                    .buttonStyle(BlueboxPrimaryButtonStyle(kind: .hangupRed))
                    .disabled(call.ending)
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
                    .font(.system(size: 11))
                Text("Pressed \(turn.words)")
                    .font(.system(size: 12, weight: .semibold, design: .monospaced))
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
                        .font(.system(size: 10.5, weight: .bold))
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                    Text(turn.words)
                        .font(.system(size: 14))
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
                        .font(.system(size: 10.5, weight: .bold))
                        .foregroundStyle(BlueboxTheme.callerAmber)
                    Text(turn.words)
                        .font(.system(size: 14))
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
                                .font(.system(size: 17, weight: .semibold, design: .monospaced))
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
                .font(.system(size: 11.5, weight: .bold))
                .tracking(0.8)
                .foregroundStyle(BlueboxTheme.creamFaint)
                .padding(.top, 6)

            ForEach(store.state.recentCalls) { call in
                BlueboxCard {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Image(systemName: call.direction == .inbound ? "phone.arrow.down.left" : "phone.arrow.up.right")
                                .font(.system(size: 12, weight: .bold))
                                .foregroundStyle(call.direction == .inbound ? BlueboxTheme.callerAmber : BlueboxTheme.electricBlueGlow)
                            Text(call.displayTitle)
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(BlueboxTheme.cream)
                            Spacer()
                            Text(BlueboxCallPolicy.formatDuration(seconds: call.seconds))
                                .font(.system(size: 12.5, design: .monospaced))
                                .foregroundStyle(BlueboxTheme.creamMuted)
                        }

                        if !call.result.isEmpty {
                            Text(call.result)
                                .font(.system(size: 14))
                                .foregroundStyle(BlueboxTheme.creamMuted)
                        }

                        HStack {
                            Text(call.status == .failed ? "Failed · $0.00" : "Settled · \(BlueboxCallPolicy.formatCurrency(micros: call.chargedMicros))")
                                .font(.system(size: 12, design: .monospaced))
                                .foregroundStyle(BlueboxTheme.creamFaint)
                            Spacer()
                            Text("Not recorded")
                                .font(.system(size: 11.5, weight: .medium))
                                .foregroundStyle(BlueboxTheme.creamFaint)
                        }
                    }
                }
            }
        }
    }

    private func counterPill(label: String, count: Int, color: Color, bg: Color) -> some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text("\(count) \(label)")
                .font(.system(size: 12.5, weight: .bold))
                .foregroundStyle(color)
        }
        .padding(.horizontal, 11)
        .padding(.vertical, 6)
        .background(bg, in: Capsule())
    }
}
