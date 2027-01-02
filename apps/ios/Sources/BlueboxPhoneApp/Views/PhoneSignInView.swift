#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

private enum SignInTab: String, CaseIterable, Identifiable {
    case email = "Email"
    case apiKey = "API Key"
    case phone = "Phone"

    var id: String { rawValue }
}

/// Primary Bluebox Cloud Phone Sign-In screen:
/// 1. Email 6-digit code sign-in FIRST (`/api/cloud/codes` + `/api/cloud/sessions`)
/// 2. Web / Passkey sign-in & Keychain API Key sign-in (Turnstile-safe)
/// 3. Phone SMS sign-in shown ONLY when `capabilities.phoneSmsAuth == true`
/// 4. Subtle offline preview link tucked quietly at the bottom
public struct PhoneSignInView: View {
    @Bindable var store: BlueboxStore
    var onOpenWebSignIn: () -> Void

    @State private var selectedMethod: SignInTab = .email
    @State private var emailInput: String = ""
    @State private var emailCode: String = ""
    @State private var agreedToTerms: Bool = true

    @State private var apiKeyInput: String = ""

    @State private var rawPhone: String = ""
    @State private var smsCode: String = ""

    @State private var showServerConfig: Bool = false
    @State private var serverURLDraft: String = ""

    public init(store: BlueboxStore, onOpenWebSignIn: @escaping () -> Void = {}) {
        self.store = store
        self.onOpenWebSignIn = onOpenWebSignIn
    }

    private var availableTabs: [SignInTab] {
        if store.state.capabilities.phoneSmsAuth {
            return [.email, .apiKey, .phone]
        }
        return [.email, .apiKey]
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                headerSection
                methodPicker
                authCard
                webSignInCard
                serverConfigFooter
                offlinePreviewFooter
            }
            .padding(.horizontal, 20)
            .padding(.top, 36)
            .padding(.bottom, 40)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(BlueboxTheme.obsidian.ignoresSafeArea())
        .onAppear {
            serverURLDraft = store.state.apiBaseURL
            if !store.state.capabilities.phoneSmsAuth && selectedMethod == .phone {
                selectedMethod = .email
            }
        }
        .onChange(of: store.state.capabilities.phoneSmsAuth) { _, enabled in
            if !enabled && selectedMethod == .phone {
                selectedMethod = .email
            }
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

            Text("Make real US phone calls right from your iPhone — natural voice, live transcript, never recorded.")
                .font(.system(size: 16, weight: .regular))
                .foregroundStyle(BlueboxTheme.creamMuted)
                .fixedSize(horizontal: false, vertical: true)

            HStack(spacing: 8) {
                featurePill(icon: "phone.fill", text: "US Cloud Calls", color: BlueboxTheme.electricBlueGlow)
                featurePill(icon: "waveform.slash", text: "Not recorded", color: BlueboxTheme.callerAmber)
            }
        }
    }

    private var methodPicker: some View {
        Picker("Sign-in method", selection: $selectedMethod) {
            ForEach(availableTabs) { tab in
                Text(tab.rawValue).tag(tab)
            }
        }
        .pickerStyle(.segmented)
    }

    private var authCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 16) {
                switch selectedMethod {
                case .email:
                    if let pendingEmail = store.pendingEmailAddress {
                        verifyEmailStep(email: pendingEmail)
                    } else {
                        enterEmailStep
                    }
                case .apiKey:
                    apiKeyStep
                case .phone:
                    if let masked = store.pendingMaskedPhone {
                        verifyPhoneStep(masked: masked)
                    } else {
                        enterPhoneStep
                    }
                }
            }
        }
    }

    // MARK: - 1. Primary Email Sign-In

    private var enterEmailStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Sign in with email")
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Enter your Bluebox email and we'll send a one-time 6-digit sign-in code.")
                    .font(.system(size: 14))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("Email Address")
                    .font(.system(size: 12.5, weight: .semibold))
                    .foregroundStyle(BlueboxTheme.creamFaint)
                    .textCase(.uppercase)

                TextField("you@example.com", text: $emailInput)
                    .keyboardType(.emailAddress)
                    .textContentType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .font(.system(size: 17, weight: .medium))
                    .foregroundStyle(BlueboxTheme.cream)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(isEmailValid ? BlueboxTheme.electricBlueGlow.opacity(0.6) : BlueboxTheme.hairlineStrong, lineWidth: 1.25)
                    }
            }

            Toggle(isOn: $agreedToTerms) {
                Text("I am 18 or older and agree to the Bluebox Terms and Privacy Policy.")
                    .font(.system(size: 12.5))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }
            .tint(BlueboxTheme.electricBlue)

            Button {
                Task { await store.requestEmailCode(rawEmail: emailInput) }
            } label: {
                if store.isBusy {
                    ProgressView().tint(.white)
                } else {
                    Label("Send 6-Digit Email Code", systemImage: "envelope.fill")
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || !isEmailValid)
        }
    }

    private func verifyEmailStep(email: String) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Check your email")
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Enter the 6-digit code sent to \(email).")
                    .font(.system(size: 14))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            TextField("123456", text: $emailCode)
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
                .onChange(of: emailCode) { _, newValue in
                    let digits = String(newValue.filter(\.isNumber).prefix(6))
                    if digits != newValue { emailCode = digits }
                }

            Button {
                Task { await store.verifyEmailCode(emailCode, agreed: agreedToTerms) }
            } label: {
                if store.isBusy {
                    ProgressView().tint(.white)
                } else {
                    Label("Verify & Sign In", systemImage: "checkmark.seal.fill")
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || emailCode.count != 6)

            HStack {
                Button("Change email") {
                    emailCode = ""
                    store.resetEmailChallenge()
                }
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(BlueboxTheme.creamMuted)

                Spacer()

                Button("Resend code") {
                    Task { await store.requestEmailCode(rawEmail: emailInput) }
                }
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(BlueboxTheme.electricBlueGlow)
                .disabled(store.isBusy)
            }
            .padding(.top, 2)
        }
    }

    // MARK: - 2. Keychain API Key Sign-In

    private var apiKeyStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Connect with API key")
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Paste a Bluebox API key from your account. It is stored securely in your iPhone Keychain.")
                    .font(.system(size: 14))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            SecureField("bbx_key_...", text: $apiKeyInput)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .font(.system(size: 15, weight: .medium, design: .monospaced))
                .foregroundStyle(BlueboxTheme.cream)
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(BlueboxTheme.hairlineStrong, lineWidth: 1.25)
                }

            Button {
                Task { await store.signInWithAPIKey(apiKeyInput) }
            } label: {
                if store.isBusy {
                    ProgressView().tint(.white)
                } else {
                    Label("Sign In with API Key", systemImage: "key.fill")
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || apiKeyInput.trimmingCharacters(in: .whitespacesAndNewlines).count < 12)
        }
    }

    // MARK: - 3. Optional Phone SMS Sign-In (Shown ONLY when `phone_sms_auth == true`)

    private var enterPhoneStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Sign in with your US number")
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Verify your US phone number with a 6-digit SMS code.")
                    .font(.system(size: 14))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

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
                    .strokeBorder(
                        PhoneNumberNormalizer.normalizeUS(rawPhone) != nil ? BlueboxTheme.verifiedGreen.opacity(0.6) : BlueboxTheme.hairlineStrong,
                        lineWidth: 1.25
                    )
            }

            if !rawPhone.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
               let msg = PhoneNumberNormalizer.validationMessage(for: rawPhone) {
                Text(msg)
                    .font(.system(size: 12.5))
                    .foregroundStyle(BlueboxTheme.callerAmber)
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
            .disabled(store.isBusy || PhoneNumberNormalizer.normalizeUS(rawPhone) == nil)
        }
    }

    private func verifyPhoneStep(masked: String) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Enter 6-digit SMS code")
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Sent to \(masked).")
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
                    Label("Verify & Sign In", systemImage: "checkmark.seal.fill")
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
        }
    }

    // MARK: - Web / Passkey Auth Card (Turnstile-safe)

    private var webSignInCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 12) {
                Text("Use Passkey or Web Sign-In")
                    .font(.system(size: 15.5, weight: .semibold, design: .rounded))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Sign in with a Passkey or browser check, or copy an API key from your Bluebox account.")
                    .font(.system(size: 13.5))
                    .foregroundStyle(BlueboxTheme.creamMuted)
                Button {
                    onOpenWebSignIn()
                } label: {
                    Label("Open Web Sign-In", systemImage: "safari")
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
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

    private var offlinePreviewFooter: some View {
        HStack {
            Spacer()
            Button {
                store.enterDemoMode()
            } label: {
                Text("Preview interface offline")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(BlueboxTheme.creamFaint)
                    .underline()
            }
            .buttonStyle(.plain)
            Spacer()
        }
        .padding(.top, 4)
    }

    private var isEmailValid: Bool {
        let trimmed = emailInput.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.contains("@") && trimmed.contains(".") && trimmed.count >= 5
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
