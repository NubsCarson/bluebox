#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

/// Single-call `Who · What · Go` Cloud Phone dialer (US only, 1 active call at a time):
/// - Real account voices (`GET /api/cloud/voices`)
/// - Task-only presets in live mode (sample 555 numbers strictly confined to Offline Preview)
/// - Explicit Third-Party AI Disclosure & Opt-In sheet before first live call (Apple Guideline 5.1.2(i))
/// - 500-character task cap, dynamic low-balance `maxSeconds`, factual Guideline 3.1.3(f) status notices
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
                await store.refreshHealthAndOffer()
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
                                    .font(.footnote.weight(.bold))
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
            .sheet(isPresented: $store.needsThirdPartyAIConsentPrompt) {
                thirdPartyAIConsentSheet
            }
        }
    }

    private func consumePrefillIfPresent() {
        if let prePhone = store.prefillPhone, !prePhone.isEmpty {
            phoneInput = prePhone
            store.prefillPhone = nil
        }
        if let preTask = store.prefillTask, !preTask.isEmpty {
            taskInput = String(preTask.prefix(BlueboxCloudContract.maxTaskLetters))
            store.prefillTask = nil
        }
    }

    private var statusStrip: some View {
        HStack(spacing: 8) {
            if store.state.session.isDemo {
                HStack(spacing: 5) {
                    Image(systemName: "sparkles")
                        .font(.caption2.weight(.bold))
                    Text("PREVIEW")
                        .font(.caption2.weight(.bold))
                }
                .foregroundStyle(BlueboxTheme.callerAmber)
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(BlueboxTheme.callerAmberSoft, in: Capsule())
            }

            HStack(spacing: 5) {
                Image(systemName: store.state.activeOutboundCallerId != nil ? "checkmark.shield.fill" : "phone.badge.plus")
                    .font(.caption)
                    .foregroundStyle(store.state.activeOutboundCallerId != nil ? BlueboxTheme.verifiedGreen : BlueboxTheme.callerAmber)
                Text(callerIdSummary)
                    .font(.caption.weight(.medium).monospaced())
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
                    .font(.caption.weight(.semibold).monospaced())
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
                        .font(.title2)
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                    Text("Cloud Calls Unavailable")
                        .font(.title3.weight(.bold))
                        .foregroundStyle(BlueboxTheme.cream)
                }

                Text("Cloud Phone calls are currently unavailable on this server.")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.creamMuted)

                Button {
                    Task {
                        await store.refreshHealthAndOffer()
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
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(BlueboxTheme.cream)
                        Text("Bluebox runs 1 Cloud Call at a time. Open Live Stage to follow or hang up.")
                            .font(.footnote)
                            .foregroundStyle(BlueboxTheme.creamMuted)
                    }
                    Spacer()
                    Button("View") {
                        store.selectedTab = .live
                    }
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(BlueboxTheme.electricBlue, in: Capsule())
                }
            }
        }

        // Apple Guideline 3.1.3(f): factual current-state notices ONLY — no external purchase CTA or prices.
        if !store.state.session.isDemo && store.state.walletLoaded && !store.state.wallet.plan.open {
            BlueboxCard {
                VStack(alignment: .leading, spacing: 6) {
                    Label("No Active Plan", systemImage: "info.circle.fill")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(BlueboxTheme.callerAmber)
                    Text("This account does not have an active Bluebox plan.")
                        .font(.footnote)
                        .foregroundStyle(BlueboxTheme.creamMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        } else if !store.state.session.isDemo && store.state.walletLoaded && store.state.wallet.recommendedMaxCallSeconds == nil {
            BlueboxCard {
                VStack(alignment: .leading, spacing: 6) {
                    Label("Minutes Used Up", systemImage: "info.circle.fill")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(BlueboxTheme.callerAmber)
                    Text("This account does not have enough balance left for a call.")
                        .font(.footnote)
                        .foregroundStyle(BlueboxTheme.creamMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        } else if !store.state.session.isDemo && store.state.activeOutboundCallerId == nil {
            BlueboxCard {
                VStack(alignment: .leading, spacing: 10) {
                    Label("Set Up Your Bluebox Number", systemImage: "phone.badge.plus")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                    Text("Activate a dedicated US Bluebox number on the Account tab so businesses see your line and can call you back.")
                        .font(.footnote)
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
                .font(.caption2.weight(.bold))
                .tracking(0.8)
                .foregroundStyle(BlueboxTheme.creamFaint)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(CallPreset.defaults) { preset in
                        Button {
                            let applied = store.applyPreset(preset)
                            if store.state.session.isDemo {
                                phoneInput = applied.phone
                                labelInput = applied.label
                            }
                            taskInput = String(applied.task.prefix(BlueboxCloudContract.maxTaskLetters))
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(preset.title)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(BlueboxTheme.cream)
                                Text(preset.badge)
                                    .font(.caption.weight(.semibold))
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
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(BlueboxTheme.creamFaint)
                    }

                    TextField("(415) 555-0188", text: $phoneInput)
                        .keyboardType(.phonePad)
                        .font(.body.weight(.medium).monospaced())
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
                            .font(.caption)
                            .foregroundStyle(BlueboxTheme.callerAmber)
                    }

                    TextField("Optional place name · e.g. Tartine Bistro", text: $labelInput)
                        .font(.subheadline)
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
                    HStack {
                        stepBadge("2", title: "What")
                        Spacer()
                        if taskInput.count >= 380 {
                            Text("\(taskInput.count) / \(BlueboxCloudContract.maxTaskLetters)")
                                .font(.caption.monospaced())
                                .foregroundStyle(taskInput.count >= BlueboxCloudContract.maxTaskLetters ? BlueboxTheme.callerAmber : BlueboxTheme.creamFaint)
                        }
                    }

                    TextField(
                        "Ask if they have a table for 2 tonight around 7:30 PM…",
                        text: $taskInput,
                        axis: .vertical
                    )
                    .lineLimit(3...6)
                    .font(.body)
                    .foregroundStyle(BlueboxTheme.cream)
                    .padding(12)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(BlueboxTheme.hairline, lineWidth: 1)
                    }
                    .onChange(of: taskInput) { _, newValue in
                        if newValue.count > BlueboxCloudContract.maxTaskLetters {
                            taskInput = String(newValue.prefix(BlueboxCloudContract.maxTaskLetters))
                        }
                    }

                    HStack(spacing: 10) {
                        Text("Calling for")
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                        TextField("Optional — your first name", text: Binding(
                            get: { store.state.callerName },
                            set: { store.updateCallerName($0) }
                        ))
                        .font(.subheadline.weight(.semibold))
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
                    .font(.caption2.weight(.bold))
                    .tracking(0.8)
                    .foregroundStyle(BlueboxTheme.creamFaint)
                Spacer()
                Text("Natural opening · Honest if asked")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            ScrollViewReader { proxy in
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
                                            .font(.caption.weight(.semibold))
                                            .foregroundStyle(selected ? .white : BlueboxTheme.electricBlueGlow)
                                        Text(voice.name)
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(selected ? .white : BlueboxTheme.cream)
                                    }
                                    Text(voice.subtitle)
                                        .font(.caption)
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
                            .id(voice.id)
                            .buttonStyle(.plain)
                            .accessibilityLabel("\(voice.name), \(voice.subtitle)")
                            .accessibilityAddTraits(selected ? .isSelected : [])
                        }
                    }
                }
                .onChange(of: store.state.selectedVoiceId) { _, newVoiceId in
                    withAnimation(.easeInOut(duration: 0.25)) {
                        proxy.scrollTo(newVoiceId, anchor: .center)
                    }
                }
            }

            if !store.state.availableVoices.contains(where: \.isOwnVoice) {
                Text(
                    store.state.session.usesAPIKey
                        ? "Sign in with your email to use your cloned voices from your Bluebox account."
                        : "Your cloned voices from your Bluebox account appear here automatically."
                )
                .font(.caption)
                .foregroundStyle(BlueboxTheme.creamFaint)
            }
        }
    }

    private var goActionSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !store.state.session.isDemo,
               store.state.walletLoaded,
               !store.state.wallet.keepGoing.isOn,
               let capped = store.state.wallet.recommendedMaxCallSeconds,
               capped < BlueboxCloudContract.defaultMaxCallSeconds {
                Text("Call limit: up to \(capped / 60) min based on remaining balance.")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(BlueboxTheme.callerAmber)
            }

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
                    .font(.caption)
                Text("Not recorded · 1 call at a time · Opens naturally: “\(BlueboxCallPolicy.openingLine(direction: .outbound, callerName: store.state.callerName))”")
                    .font(.caption)
            }
            .foregroundStyle(BlueboxTheme.creamFaint)
        }
    }

    /// Apple Guideline 5.1.2(i): Explicit third-party AI, voice, transcription, and carrier disclosure + opt-in before first live call.
    private var thirdPartyAIConsentSheet: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Text("Before Bluebox places your first call")
                        .font(.title2.weight(.bold))
                        .foregroundStyle(BlueboxTheme.cream)

                    Text("To place and handle your phone call in real time, Bluebox sends your call instructions, optional caller name, destination phone number, and live call audio to these service providers:")
                        .font(.body)
                        .foregroundStyle(BlueboxTheme.creamMuted)

                    BlueboxCard {
                        VStack(alignment: .leading, spacing: 10) {
                            providerRow(name: "Cerebras", role: "AI conversation reasoning")
                            providerRow(name: "Cartesia", role: "Voice synthesis")
                            providerRow(name: "Cloudflare Workers AI / Deepgram", role: "Live speech transcription")
                            providerRow(name: "Telnyx or Twilio", role: "US phone carrier routing")
                        }
                    }

                    Text("Bluebox never stores audio recordings of your calls. Written call transcripts are kept temporarily and removed automatically after 7 days.")
                        .font(.footnote)
                        .foregroundStyle(BlueboxTheme.creamMuted)

                    Link("Read Privacy Policy", destination: BlueboxCloudContract.privacyURL)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)

                    VStack(spacing: 10) {
                        Button {
                            store.acceptThirdPartyAIConsent()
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
                            Label("I Agree — Allow AI Calls", systemImage: "checkmark.shield.fill")
                        }
                        .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))

                        Button("Not Now") {
                            store.needsThirdPartyAIConsentPrompt = false
                        }
                        .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                    }
                    .padding(.top, 4)
                }
                .padding(20)
            }
            .background(BlueboxTheme.obsidian.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func providerRow(name: String, role: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(BlueboxTheme.cream)
            Text(role)
                .font(.caption)
                .foregroundStyle(BlueboxTheme.creamMuted)
        }
    }

    private var phoneFieldBorder: Color {
        if PhoneNumberNormalizer.normalizeUS(phoneInput) != nil {
            return BlueboxTheme.verifiedGreen.opacity(0.6)
        }
        return BlueboxTheme.hairline
    }

    private var canLaunch: Bool {
        let hasValidPhone = PhoneNumberNormalizer.normalizeUS(phoneInput) != nil
        let trimmedTask = taskInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let hasTask = !trimmedTask.isEmpty && trimmedTask.count <= BlueboxCloudContract.maxTaskLetters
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
                .font(.caption.weight(.bold).monospaced())
                .foregroundStyle(.white)
                .frame(width: 22, height: 22)
                .background(BlueboxTheme.electricBlue, in: Circle())
            Text(title)
                .font(.headline.weight(.bold))
                .foregroundStyle(BlueboxTheme.cream)
        }
    }
}
