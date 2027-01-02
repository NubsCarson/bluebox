#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

/// Ultra-clean `Who · What · Go` Cloud Phone dialer with quick presets, voice selector
/// (Skylar / Jacqueline / Gemma / Daniel / Archie / Your Voice), and parallel multi-call batching.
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
                    presetsRow
                    whoWhatGoCard
                    voiceSelectorSection
                    goActionSection
                }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 34)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(BlueboxTheme.obsidian.ignoresSafeArea())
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
                                Text("\(store.state.activeCalls.count) Live")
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
        }
    }

    private var statusStrip: some View {
        HStack(spacing: 8) {
            if store.state.session.isDemo {
                HStack(spacing: 5) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 11, weight: .bold))
                    Text("DEMO")
                        .font(.system(size: 11, weight: .bold))
                }
                .foregroundStyle(BlueboxTheme.callerAmber)
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(BlueboxTheme.callerAmberSoft, in: Capsule())
            }

            HStack(spacing: 5) {
                Image(systemName: "checkmark.shield.fill")
                    .font(.system(size: 11.5))
                    .foregroundStyle(BlueboxTheme.verifiedGreen)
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

            Text("\(store.state.wallet.estimatedMinutesLeft) min")
                .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                .foregroundStyle(BlueboxTheme.creamMuted)
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(BlueboxTheme.obsidianCard, in: Capsule())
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
                            let appliedTask = store.applyPreset(preset)
                            taskInput = appliedTask
                            phoneInput = ""
                            labelInput = ""
                        } label: {
                            HStack(spacing: 8) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(preset.title)
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundStyle(BlueboxTheme.cream)
                                    Text(preset.badge)
                                        .font(.system(size: 11.5, weight: .semibold))
                                        .foregroundStyle(preset.targets.count > 1 ? BlueboxTheme.callerAmber : BlueboxTheme.electricBlueGlow)
                                }
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .background(BlueboxTheme.obsidianCard, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
                            .overlay {
                                RoundedRectangle(cornerRadius: 15, style: .continuous)
                                    .strokeBorder(
                                        preset.targets.count > 1 ? BlueboxTheme.callerAmber.opacity(0.42) : BlueboxTheme.hairline,
                                        lineWidth: 1
                                    )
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
                        if !store.state.queuedTargets.isEmpty {
                            Text("\(store.state.queuedTargets.count) queued")
                                .font(.system(size: 12, weight: .bold))
                                .foregroundStyle(BlueboxTheme.callerAmber)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(BlueboxTheme.callerAmberSoft, in: Capsule())
                        }
                    }

                    HStack(spacing: 8) {
                        VStack(spacing: 8) {
                            TextField("Phone number · e.g. (415) 555-0188", text: $phoneInput)
                                .keyboardType(.phonePad)
                                .font(.system(size: 16, weight: .medium, design: .monospaced))
                                .foregroundStyle(BlueboxTheme.cream)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 10)
                                .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay {
                                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                                        .strokeBorder(BlueboxTheme.hairline, lineWidth: 1)
                                }

                            TextField("Optional name · e.g. Tartine Bistro", text: $labelInput)
                                .font(.system(size: 14.5))
                                .foregroundStyle(BlueboxTheme.cream)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 9)
                                .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay {
                                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                                        .strokeBorder(BlueboxTheme.hairline, lineWidth: 1)
                                }
                        }

                        Button {
                            if store.addTarget(rawPhone: phoneInput, label: labelInput) {
                                phoneInput = ""
                                labelInput = ""
                            }
                        } label: {
                            VStack(spacing: 4) {
                                Image(systemName: "plus")
                                    .font(.system(size: 18, weight: .bold))
                                Text("Queue")
                                    .font(.system(size: 11, weight: .semibold))
                            }
                            .foregroundStyle(BlueboxTheme.cream)
                            .frame(width: 62, height: 86)
                            .background(BlueboxTheme.electricBlueSoft, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay {
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .strokeBorder(BlueboxTheme.electricBlueGlow.opacity(0.45), lineWidth: 1)
                            }
                        }
                        .buttonStyle(.plain)
                        .disabled(PhoneNumberNormalizer.normalizeUSCanada(phoneInput) == nil)
                        .opacity(PhoneNumberNormalizer.normalizeUSCanada(phoneInput) == nil ? 0.4 : 1)
                        .accessibilityLabel("Add number to parallel call batch")
                    }

                    if !store.state.queuedTargets.isEmpty {
                        VStack(spacing: 8) {
                            ForEach(store.state.queuedTargets) { target in
                                HStack(spacing: 10) {
                                    Image(systemName: "phone.fill")
                                        .font(.system(size: 12))
                                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(target.displayName)
                                            .font(.system(size: 14, weight: .semibold))
                                            .foregroundStyle(BlueboxTheme.cream)
                                        Text(PhoneNumberNormalizer.formatDisplay(target.e164))
                                            .font(.system(size: 12, design: .monospaced))
                                            .foregroundStyle(BlueboxTheme.creamMuted)
                                    }
                                    Spacer()
                                    Button {
                                        store.removeTarget(id: target.id)
                                    } label: {
                                        Image(systemName: "xmark.circle.fill")
                                            .foregroundStyle(BlueboxTheme.creamFaint)
                                    }
                                    .accessibilityLabel("Remove \(target.displayName)")
                                }
                                .padding(.horizontal, 12)
                                .padding(.vertical, 9)
                                .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            }
                        }
                    } else {
                        Text("Tip: Tap + Queue to line up 2, 3, or more numbers and dial them simultaneously.")
                            .font(.system(size: 12.5))
                            .foregroundStyle(BlueboxTheme.creamFaint)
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
                    ForEach(VoiceOption.readyCatalog) { voice in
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
        }
    }

    private var goActionSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button {
                Task {
                    let launched = await store.launchParallelCalls(
                        directRawPhone: phoneInput,
                        directLabel: labelInput,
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
                        Image(systemName: effectiveTargetCount > 1 ? "phone.connection.fill" : "phone.fill")
                        Text(goButtonTitle)
                    }
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || !canLaunch)

            HStack(spacing: 6) {
                Image(systemName: "lock.shield")
                    .font(.system(size: 11.5))
                Text("Not recorded · Opens naturally: “\(BlueboxCallPolicy.openingLine(direction: .outbound, callerName: store.state.callerName))”")
                    .font(.system(size: 12))
            }
            .foregroundStyle(BlueboxTheme.creamFaint)
        }
    }

    private var effectiveTargetCount: Int {
        var count = store.state.queuedTargets.count
        if let direct = PhoneNumberNormalizer.normalizeUSCanada(phoneInput),
           !store.state.queuedTargets.contains(where: { $0.e164 == direct }) {
            count += 1
        }
        return count
    }

    private var canLaunch: Bool {
        effectiveTargetCount > 0 && !taskInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var goButtonTitle: String {
        if effectiveTargetCount > 1 {
            return "Go · Launch \(effectiveTargetCount) Parallel Calls"
        }
        return "Go · Place Cloud Phone Call"
    }

    private var callerIdSummary: String {
        if let active = store.state.activeOutboundCallerId {
            return PhoneNumberNormalizer.formatDisplay(active)
        }
        return store.state.session.phoneMasked ?? "Verified Caller ID"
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
