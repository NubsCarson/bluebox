#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

/// Ultra-clean single-call `Who · What · Go` Cloud Phone dialer (US only, 1 active call at a time)
/// synced with real account voices (`GET /api/cloud/voices`) and Apple Guideline 3.1.3(b) compliance.
public struct CallComposerView: View {
    @Bindable var store: BlueboxStore
    @State private var phoneInput: String = ""
    @State private var labelInput: String = ""
    @State private var taskInput: String = ""

    public init(store: BlueboxStore) {
        self.store = store
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    statusStrip

                    if !store.state.isCloudCallsAvailable {
                        cloudCallsClosedCard
                    } else {
                        setupGuidanceCards
                        presetsRow
                        whoWhatGoCard
                        voiceSelectorSection
                        goActionSection
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 34)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(BlueboxTheme.obsidian.ignoresSafeArea())
            .refreshable {
                await store.refreshHealth()
                await store.refreshAll()
            }
            .navigationTitle("Bluebox")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    if !store.state.activeCalls.isEmpty {
                        Button {
                            store.selectedTab = .live
                        } label: {
                            HStack(spacing: 6) {
                                LivePulseDot(color: BlueboxTheme.callerAmber)
                                Text("Live Call")
                                    .font(.system(size: 13, weight: .bold))
                                    .foregroundStyle(BlueboxTheme.cream)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(BlueboxTheme.callerAmberSoft, in: Capsule())
                        }
                    }
                }
            }
            .onAppear(perform: consumePrefillIfPresent)
            .onChange(of: store.prefillPhone) { _, _ in consumePrefillIfPresent() }
            .onChange(of: store.prefillTask) { _, _ in consumePrefillIfPresent() }
        }
    }

    private func consumePrefillIfPresent() {
        if let prePhone = store.prefillPhone, !prePhone.isEmpty {
            phoneInput = prePhone
            store.prefillPhone = nil
        }
        if let preTask = store.prefillTask, !preTask.isEmpty {
            taskInput = preTask
            store.prefillTask = nil
        }
    }

    private var statusStrip: some View {
        HStack(spacing: 8) {
            if store.state.session.isDemo {
                HStack(spacing: 5) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 11, weight: .bold))
                    Text("PREVIEW")
                        .font(.system(size: 11, weight: .bold))
                }
                .foregroundStyle(BlueboxTheme.callerAmber)
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(BlueboxTheme.callerAmberSoft, in: Capsule())
            }

            HStack(spacing: 5) {
                Image(systemName: store.state.activeOutboundCallerId != nil ? "checkmark.shield.fill" : "phone.badge.plus")
                    .font(.system(size: 11.5))
                    .foregroundStyle(store.state.activeOutboundCallerId != nil ? BlueboxTheme.verifiedGreen : BlueboxTheme.callerAmber)
                Text(callerIdSummary)
                    .font(.system(size: 12.5, weight: .medium, design: .monospaced))
                    .foregroundStyle(BlueboxTheme.cream)
                    .lineLimit(1)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(BlueboxTheme.obsidianCard, in: Capsule())
            .overlay { Capsule().strokeBorder(BlueboxTheme.hairline, lineWidth: 1) }

            Spacer(minLength: 4)

            if store.state.walletLoaded {
                Text("\(store.state.wallet.estimatedMinutesLeft) min")
                    .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                    .foregroundStyle(BlueboxTheme.creamMuted)
                    .padding(.horizontal, 9)
                    .padding(.vertical, 5)
                    .background(BlueboxTheme.obsidianCard, in: Capsule())
            }
        }
    }

    private var cloudCallsClosedCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 10) {
                    Image(systemName: "phone.down.waves.left.and.right")
                        .font(.system(size: 24))
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                    Text("Cloud Calls Unavailable")
                        .font(.system(size: 20, weight: .bold, design: .rounded))
                        .foregroundStyle(BlueboxTheme.cream)
                }

                Text("Cloud Phone calls are currently turned off on this Bluebox server. Check back shortly or refresh status below.")
                    .font(.system(size: 14.5))
                    .foregroundStyle(BlueboxTheme.creamMuted)

                Button {
                    Task {
                        await store.refreshHealth()
                        await store.refreshAll()
                    }
                } label: {
                    Label("Refresh Status", systemImage: "arrow.clockwise")
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            }
        }
    }

    @ViewBuilder
    private var setupGuidanceCards: some View {
        if !store.state.activeCalls.isEmpty {
            BlueboxCard {
                HStack(spacing: 12) {
                    LivePulseDot(color: BlueboxTheme.callerAmber)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("1 call is live right now")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(BlueboxTheme.cream)
                        Text("Bluebox runs 1 Cloud Call at a time. Open Live Stage to follow or hang up.")
                            .font(.system(size: 13))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                    }
                    Spacer()
                    Button("View") {
                        store.selectedTab = .live
                    }
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(BlueboxTheme.electricBlue, in: Capsule())
                }
            }
        }

        // Apple Guideline 3.1.3(b): neutral read-only notice — NO payment CTA, NO price, NO external checkout link
        if !store.state.session.isDemo && store.state.walletLoaded && !store.state.wallet.plan.open {
            BlueboxCard {
                VStack(alignment: .leading, spacing: 6) {
                    Label("Plan Required for Cloud Calls", systemImage: "info.circle.fill")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(BlueboxTheme.callerAmber)
                    Text("An active Bluebox plan is required before placing Cloud Calls. You can manage your Bluebox plan and balance on your account online.")
                        .font(.system(size: 13.5))
                        .foregroundStyle(BlueboxTheme.creamMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        } else if !store.state.session.isDemo && store.state.activeOutboundCallerId == nil {
            BlueboxCard {
                VStack(alignment: .leading, spacing: 10) {
                    Label("Set Up Your Bluebox Number", systemImage: "phone.badge.plus")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                    Text("Activate a dedicated US Bluebox number on the Account tab so businesses see your line and can call you back.")
                        .font(.system(size: 13.5))
                        .foregroundStyle(BlueboxTheme.creamMuted)
                    Button {
                        store.selectedTab = .numbers
                    } label: {
                        Text("Open Numbers & Account")
                    }
                    .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                }
            }
        }
    }

    private var presetsRow: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("QUICK PRESETS")
                .font(.system(size: 11.5, weight: .bold))
                .tracking(0.8)
                .foregroundStyle(BlueboxTheme.creamFaint)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(CallPreset.defaults) { preset in
                        Button {
                            let applied = store.applyPreset(preset)
                            phoneInput = applied.phone
                            labelInput = applied.label
                            taskInput = applied.task
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(preset.title)
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(BlueboxTheme.cream)
                                Text(preset.badge)
                                    .font(.system(size: 11.5, weight: .semibold))
                                    .foregroundStyle(BlueboxTheme.electricBlueGlow)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .background(BlueboxTheme.obsidianCard, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
                            .overlay {
                                RoundedRectangle(cornerRadius: 15, style: .continuous)
                                    .strokeBorder(BlueboxTheme.hairline, lineWidth: 1)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private var whoWhatGoCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 18) {
                // WHO
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        stepBadge("1", title: "Who")
                        Spacer()
                        Text("US numbers (+1)")
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(BlueboxTheme.creamFaint)
                    }

                    TextField("US phone number · e.g. (415) 555-0188", text: $phoneInput)
                        .keyboardType(.phonePad)
                        .font(.system(size: 16, weight: .medium, design: .monospaced))
                        .foregroundStyle(BlueboxTheme.cream)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 11)
                        .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay {
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(phoneFieldBorder, lineWidth: 1)
                        }

                    if !phoneInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                       let validation = PhoneNumberNormalizer.validationMessage(for: phoneInput) {
                        Text(validation)
                            .font(.system(size: 12))
                            .foregroundStyle(BlueboxTheme.callerAmber)
                    }

                    TextField("Optional place name · e.g. Tartine Bistro", text: $labelInput)
                        .font(.system(size: 14.5))
                        .foregroundStyle(BlueboxTheme.cream)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay {
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(BlueboxTheme.hairline, lineWidth: 1)
                        }
                }

                Divider().overlay(BlueboxTheme.hairline)

                // WHAT
                VStack(alignment: .leading, spacing: 10) {
                    stepBadge("2", title: "What")

                    TextField(
                        "Ask if they have a table for 2 tonight around 7:30 PM…",
                        text: $taskInput,
                        axis: .vertical
                    )
                    .lineLimit(3...6)
                    .font(.system(size: 15.5))
                    .foregroundStyle(BlueboxTheme.cream)
                    .padding(12)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(BlueboxTheme.hairline, lineWidth: 1)
                    }

                    HStack(spacing: 10) {
                        Text("Calling for")
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                        TextField("Your name", text: Binding(
                            get: { store.state.callerName },
                            set: { store.updateCallerName($0) }
                        ))
                        .font(.system(size: 14.5, weight: .semibold))
                        .foregroundStyle(BlueboxTheme.cream)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 7)
                        .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                }
            }
        }
    }

    private var voiceSelectorSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("VOICE")
                    .font(.system(size: 11.5, weight: .bold))
                    .tracking(0.8)
                    .foregroundStyle(BlueboxTheme.creamFaint)
                Spacer()
                Text("Natural opening · Honest if asked")
                    .font(.system(size: 11.5, weight: .medium))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(store.state.availableVoices) { voice in
                        let selected = store.state.selectedVoiceId == voice.id
                        Button {
                            store.selectVoice(voice.id)
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 6) {
                                    Image(systemName: voice.isOwnVoice ? "mic.fill" : "waveform")
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundStyle(selected ? .white : BlueboxTheme.electricBlueGlow)
                                    Text(voice.name)
                                        .font(.system(size: 14.5, weight: .semibold))
                                        .foregroundStyle(selected ? .white : BlueboxTheme.cream)
                                }
                                Text(voice.subtitle)
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(selected ? Color.white.opacity(0.82) : BlueboxTheme.creamFaint)
                                    .lineLimit(1)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 11)
                            .background(
                                selected ? BlueboxTheme.electricBlue : BlueboxTheme.obsidianCard,
                                in: RoundedRectangle(cornerRadius: 16, style: .continuous)
                            )
                            .overlay {
                                RoundedRectangle(cornerRadius: 16, style: .continuous)
                                    .strokeBorder(selected ? BlueboxTheme.electricBlueGlow : BlueboxTheme.hairline, lineWidth: 1)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            if !store.state.availableVoices.contains(where: \.isOwnVoice) {
                Text("Your cloned voices from your Bluebox account appear here automatically.")
                    .font(.system(size: 12))
                    .foregroundStyle(BlueboxTheme.creamFaint)
            }
        }
    }

    private var goActionSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button {
                Task {
                    let launched = await store.placeCall(
                        rawPhone: phoneInput,
                        label: labelInput,
                        task: taskInput
                    )
                    if launched {
                        phoneInput = ""
                        labelInput = ""
                    }
                }
            } label: {
                if store.isBusy {
                    ProgressView().tint(.white)
                } else {
                    HStack(spacing: 8) {
                        Image(systemName: "phone.fill")
                        Text("Go · Place Call")
                    }
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || !canLaunch)

            HStack(spacing: 6) {
                Image(systemName: "lock.shield")
                    .font(.system(size: 11.5))
                Text("Not recorded · 1 call at a time · Opens naturally: “\(BlueboxCallPolicy.openingLine(direction: .outbound, callerName: store.state.callerName))”")
                    .font(.system(size: 12))
            }
            .foregroundStyle(BlueboxTheme.creamFaint)
        }
    }

    private var phoneFieldBorder: Color {
        if PhoneNumberNormalizer.normalizeUS(phoneInput) != nil {
            return BlueboxTheme.verifiedGreen.opacity(0.6)
        }
        return BlueboxTheme.hairline
    }

    private var canLaunch: Bool {
        let hasValidPhone = PhoneNumberNormalizer.normalizeUS(phoneInput) != nil || !store.state.queuedTargets.isEmpty
        let hasTask = !taskInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return hasValidPhone && hasTask && store.state.activeCalls.isEmpty
    }

    private var callerIdSummary: String {
        if let active = store.state.activeOutboundCallerId {
            return PhoneNumberNormalizer.formatDisplay(active)
        }
        return "No line set"
    }

    private func stepBadge(_ num: String, title: String) -> some View {
        HStack(spacing: 8) {
            Text(num)
                .font(.system(size: 12, weight: .bold, design: .monospaced))
                .foregroundStyle(.white)
                .frame(width: 22, height: 22)
                .background(BlueboxTheme.electricBlue, in: Circle())
            Text(title)
                .font(.system(size: 18, weight: .bold, design: .rounded))
                .foregroundStyle(BlueboxTheme.cream)
        }
    }
}
