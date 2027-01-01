#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

/// Network-style phone-number SMS sign-in (`/api/cloud/auth/phone/start` + 6-digit `/verify`)
/// that automatically unlocks Verified Caller ID (`verifiedCallerIdReady`), plus a prominent
/// offline Demo Mode toggle so users can test every screen immediately before DNS is live.
public struct PhoneSignInView: View {
    @Bindable var store: BlueboxStore
    @State private var rawPhone: String = ""
    @State private var smsCode: String = ""
    @State private var demoPreviewToggle: Bool = false
    @State private var showServerConfig: Bool = false
    @State private var serverURLDraft: String = ""

    public init(store: BlueboxStore) {
        self.store = store
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                headerSection
                authCard
                demoModeCard
                serverConfigFooter
            }
            .padding(.horizontal, 20)
            .padding(.top, 36)
            .padding(.bottom, 40)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(BlueboxTheme.obsidian.ignoresSafeArea())
        .onAppear {
            serverURLDraft = store.state.apiBaseURL
        }
    }

    private var headerSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 14) {
                BlueboxMark(size: 54)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Bluebox")
                        .font(.system(size: 32, weight: .bold, design: .rounded))
                        .foregroundStyle(BlueboxTheme.cream)
                    Text("Cloud Phone · Native iOS")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(BlueboxTheme.creamMuted)
                }
            }

            Text("Make real phone calls in parallel — from your own verified number.")
                .font(.system(size: 16, weight: .regular))
                .foregroundStyle(BlueboxTheme.creamMuted)
                .fixedSize(horizontal: false, vertical: true)

            HStack(spacing: 8) {
                featurePill(icon: "checkmark.shield.fill", text: "Verified Caller ID", color: BlueboxTheme.electricBlueGlow)
                featurePill(icon: "waveform.slash", text: "Not recorded", color: BlueboxTheme.callerAmber)
            }
        }
    }

    private var authCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 16) {
                if let masked = store.pendingMaskedPhone {
                    verifyCodeStep(masked: masked)
                } else {
                    enterPhoneStep
                }
            }
        }
    }

    private var enterPhoneStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Sign in with your phone")
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("One 6-digit SMS unlocks your account, your free starter call, and Verified Caller ID.")
                    .font(.system(size: 14))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("US / Canada Phone Number")
                    .font(.system(size: 12.5, weight: .semibold))
                    .foregroundStyle(BlueboxTheme.creamFaint)
                    .textCase(.uppercase)

                HStack(spacing: 10) {
                    Text("+1")
                        .font(.system(size: 18, weight: .semibold, design: .monospaced))
                        .foregroundStyle(BlueboxTheme.callerAmber)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .background(BlueboxTheme.callerAmberSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                    TextField("(415) 555-0199", text: $rawPhone)
                        .keyboardType(.phonePad)
                        .textContentType(.telephoneNumber)
                        .font(.system(size: 19, weight: .medium, design: .monospaced))
                        .foregroundStyle(BlueboxTheme.cream)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(phoneBorderColor, lineWidth: 1.25)
                }

                if let normalized = PhoneNumberNormalizer.normalizeUSCanada(rawPhone) {
                    Label("Verified Caller ID ready: \(PhoneNumberNormalizer.formatDisplay(normalized))", systemImage: "checkmark.circle.fill")
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundStyle(BlueboxTheme.verifiedGreen)
                } else if !rawPhone.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                          let msg = PhoneNumberNormalizer.validationMessage(for: rawPhone) {
                    Text(msg)
                        .font(.system(size: 12.5))
                        .foregroundStyle(BlueboxTheme.callerAmber)
                }
            }

            Button {
                Task { await store.requestPhoneCode(rawPhone: rawPhone) }
            } label: {
                if store.isBusy {
                    ProgressView().tint(.white)
                } else {
                    Label("Send 6-Digit SMS Code", systemImage: "message.fill")
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || PhoneNumberNormalizer.normalizeUSCanada(rawPhone) == nil)
        }
    }

    private func verifyCodeStep(masked: String) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Enter 6-digit SMS code")
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Sent to \(masked). Verifying auto-unlocks your Verified Caller ID.")
                    .font(.system(size: 14))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            TextField("123456", text: $smsCode)
                .keyboardType(.numberPad)
                .textContentType(.oneTimeCode)
                .multilineTextAlignment(.center)
                .font(.system(size: 28, weight: .bold, design: .monospaced))
                .tracking(8)
                .foregroundStyle(BlueboxTheme.cream)
                .padding(.vertical, 14)
                .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(BlueboxTheme.electricBlueGlow.opacity(0.65), lineWidth: 1.5)
                }
                .onChange(of: smsCode) { _, newValue in
                    let digits = String(newValue.filter(\.isNumber).prefix(6))
                    if digits != newValue { smsCode = digits }
                }

            Button {
                Task { await store.verifyPhoneCode(smsCode) }
            } label: {
                if store.isBusy {
                    ProgressView().tint(.white)
                } else {
                    Label("Verify & Unlock Caller ID", systemImage: "checkmark.seal.fill")
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || smsCode.count != 6)

            HStack {
                Button("Change number") {
                    smsCode = ""
                    store.resetPhoneChallenge()
                }
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(BlueboxTheme.creamMuted)

                Spacer()

                Button("Resend SMS") {
                    Task { await store.requestPhoneCode(rawPhone: rawPhone) }
                }
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(BlueboxTheme.electricBlueGlow)
                .disabled(store.isBusy)
            }
            .padding(.top, 2)
        }
    }

    private var demoModeCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .top, spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 6) {
                            Image(systemName: "sparkles")
                                .foregroundStyle(BlueboxTheme.callerAmber)
                            Text("Try Demo Mode (Offline Preview)")
                                .font(.system(size: 16, weight: .semibold, design: .rounded))
                                .foregroundStyle(BlueboxTheme.cream)
                        }
                        Text("Explore parallel dialing, simultaneous inbound + outbound live transcripts, voices, and `$1/mo` dedicated lines right now — no DNS or carrier needed.")
                            .font(.system(size: 13.5))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    Toggle("", isOn: $demoPreviewToggle)
                        .labelsHidden()
                        .tint(BlueboxTheme.callerAmber)
                        .onChange(of: demoPreviewToggle) { _, on in
                            if on {
                                store.enterDemoMode()
                            }
                        }
                }

                Button {
                    demoPreviewToggle = true
                    store.enterDemoMode()
                } label: {
                    Label("Open Interactive Demo", systemImage: "play.fill")
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .cream))
            }
        }
    }

    private var serverConfigFooter: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button {
                withAnimation(.easeInOut(duration: 0.2)) {
                    showServerConfig.toggle()
                }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "server.rack")
                    Text("Cloud API: \(store.state.apiBaseURL)")
                        .lineLimit(1)
                        .truncationMode(.middle)
                    Spacer()
                    Image(systemName: showServerConfig ? "chevron.up" : "chevron.down")
                }
                .font(.system(size: 12.5, weight: .medium, design: .monospaced))
                .foregroundStyle(BlueboxTheme.creamFaint)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(BlueboxTheme.obsidianElevated, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)

            if showServerConfig {
                BlueboxCard {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("API Base URL")
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(BlueboxTheme.creamMuted)

                        TextField(BlueboxAPIClient.defaultBaseURL, text: $serverURLDraft)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .font(.system(size: 14, design: .monospaced))
                            .foregroundStyle(BlueboxTheme.cream)
                            .padding(10)
                            .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                        HStack(spacing: 10) {
                            Button("Save URL") {
                                store.updateAPIBaseURL(serverURLDraft)
                                serverURLDraft = store.state.apiBaseURL
                                showServerConfig = false
                            }
                            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))

                            Button("Reset") {
                                serverURLDraft = BlueboxAPIClient.defaultBaseURL
                                store.updateAPIBaseURL(BlueboxAPIClient.defaultBaseURL)
                            }
                            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                        }
                    }
                }
            }
        }
    }

    private var phoneBorderColor: Color {
        if PhoneNumberNormalizer.normalizeUSCanada(rawPhone) != nil {
            return BlueboxTheme.verifiedGreen.opacity(0.6)
        }
        return BlueboxTheme.hairlineStrong
    }

    private func featurePill(icon: String, text: String, color: Color) -> some View {
        HStack(spacing: 6) {
            Image(systemName: icon)
                .font(.system(size: 11.5, weight: .semibold))
                .foregroundStyle(color)
            Text(text)
                .font(.system(size: 12.5, weight: .semibold))
                .foregroundStyle(BlueboxTheme.cream)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(BlueboxTheme.obsidianCard, in: Capsule())
        .overlay { Capsule().strokeBorder(BlueboxTheme.hairline, lineWidth: 1) }
    }
}
