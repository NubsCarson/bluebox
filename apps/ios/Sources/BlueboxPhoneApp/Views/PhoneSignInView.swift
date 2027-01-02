#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI
#if canImport(WebKit)
import WebKit
#endif

private enum SignInTab: String, CaseIterable, Identifiable {
    case email = "Email"
    case apiKey = "API Key"
    case phone = "Phone"

    var id: String { rawValue }
}

/// Primary Bluebox Cloud Phone Sign-In screen:
/// 1. Email 8-character code sign-in FIRST (`/api/cloud/codes` + `/api/cloud/sessions` with `agreed: 2` on `MUST_AGREE`)
/// 2. Keychain API Key sign-in (`bbx_key_...`, validated even while `cloud_calls == false`)
/// 3. Phone SMS sign-in shown ONLY when `capabilities.phoneSmsAuth == true`
/// 4. Offline restore retry card when saved credentials exist without network
/// 5. Clickable Terms & Privacy Policy links (Apple Guideline 5.1.1(i)) & subtle offline preview link
public struct PhoneSignInView: View {
    @Bindable var store: BlueboxStore

    @State private var selectedMethod: SignInTab = .email
    @State private var emailInput: String = ""
    @State private var emailCode: String = ""
    /// Always starts UNTICKED so the user gives an explicit yes when required (`MUST_AGREE`).
    @State private var agreedToTerms: Bool = false

    @State private var apiKeyInput: String = ""

    @State private var rawPhone: String = ""
    @State private var smsCode: String = ""

    #if DEBUG
    @State private var showServerConfig: Bool = false
    @State private var serverURLDraft: String = ""
    #endif

    public init(store: BlueboxStore) {
        self.store = store
    }

    private var availableTabs: [SignInTab] {
        if store.state.capabilities.phoneSmsAuth {
            return [.email, .apiKey, .phone]
        }
        return [.email, .apiKey]
    }

    private var showCallsPromise: Bool {
        !store.state.healthChecked || store.state.capabilities.cloudCalls
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                headerSection

                if store.offlineRestoreAvailable {
                    offlineRestoreCard
                }

                methodPicker
                authCard

                #if DEBUG
                serverConfigFooter
                #endif

                legalAndPreviewFooter
            }
            .padding(.horizontal, 20)
            .padding(.top, 36)
            .padding(.bottom, 40)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(BlueboxTheme.obsidian.ignoresSafeArea())
        .onAppear {
            #if DEBUG
            serverURLDraft = store.state.apiBaseURL
            #endif
            if !store.state.capabilities.phoneSmsAuth && selectedMethod == .phone {
                selectedMethod = .email
            }
        }
        .onChange(of: store.state.capabilities.phoneSmsAuth) { _, enabled in
            if !enabled && selectedMethod == .phone {
                selectedMethod = .email
            }
        }
        .onChange(of: store.needsTermsAgreement) { _, needed in
            if needed {
                agreedToTerms = false
            }
        }
        #if canImport(WebKit)
        .sheet(isPresented: Binding(
            get: { store.pendingTurnstileSiteKey != nil },
            set: { if !$0 { store.pendingTurnstileSiteKey = nil; store.pendingTurnstileEmail = nil } }
        )) {
            if let siteKey = store.pendingTurnstileSiteKey,
               let email = store.pendingTurnstileEmail {
                TurnstileVerificationSheet(
                    siteKey: siteKey,
                    baseURL: URL(string: store.state.apiBaseURL) ?? URL(string: BlueboxAPIClient.defaultBaseURL)!,
                    onToken: { token in
                        Task { await store.requestEmailCode(rawEmail: email, robotCheckToken: token) }
                    },
                    onCancel: {
                        store.pendingTurnstileSiteKey = nil
                        store.pendingTurnstileEmail = nil
                    }
                )
            }
        }
        #endif
    }

    private var headerSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 14) {
                BlueboxMark(size: 54)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Bluebox")
                        .font(.largeTitle.weight(.bold).width(.standard))
                        .foregroundStyle(BlueboxTheme.cream)
                    Text("Cloud Phone · Native iOS")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(BlueboxTheme.creamMuted)
                }
            }

            if showCallsPromise {
                Text("Make real US phone calls right from your iPhone — natural voice, live transcript, never recorded.")
                    .font(.body)
                    .foregroundStyle(BlueboxTheme.creamMuted)
                    .fixedSize(horizontal: false, vertical: true)

                HStack(spacing: 8) {
                    featurePill(icon: "phone.fill", text: "US Cloud Calls", color: BlueboxTheme.electricBlueGlow)
                    featurePill(icon: "waveform.slash", text: "Not recorded", color: BlueboxTheme.callerAmber)
                }
            } else {
                Text("Sign in to your Bluebox account.")
                    .font(.body)
                    .foregroundStyle(BlueboxTheme.creamMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var offlineRestoreCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 10) {
                Label("No internet connection", systemImage: "wifi.slash")
                    .font(.headline)
                    .foregroundStyle(BlueboxTheme.callerAmber)
                Text("Your saved Bluebox session could not be checked while offline. Reconnect and tap Try Again.")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.creamMuted)
                Button {
                    Task { await store.bootstrap() }
                } label: {
                    Label("Try Again", systemImage: "arrow.clockwise")
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
                .disabled(store.isBootstrapping)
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
                    if store.needsTermsAgreement {
                        agreeToTermsStep
                    } else if let pendingEmail = store.pendingEmailAddress {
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

    // MARK: - 1. Primary Email Sign-In (8-character code `ABCD-2345`)

    private var enterEmailStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Sign in with email")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Enter your email and we'll send a one-time 8-character sign-in code.")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            if store.state.offerLoaded {
                if store.state.offer.mailGoesTo == .nobody {
                    Text("Sign-in emails are paused right now. Please try again later.")
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(BlueboxTheme.callerAmber)
                } else if store.state.offer.mailGoesTo == .peopleWithAnAccount || !store.state.offer.signupsOpen {
                    Text("Only existing accounts can sign in right now.")
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(BlueboxTheme.callerAmber)
                }
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("Email Address")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(BlueboxTheme.creamFaint)
                    .textCase(.uppercase)

                TextField("you@example.com", text: $emailInput)
                    .keyboardType(.emailAddress)
                    .textContentType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .font(.body.weight(.medium))
                    .foregroundStyle(BlueboxTheme.cream)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(isEmailValid ? BlueboxTheme.electricBlueGlow.opacity(0.6) : BlueboxTheme.hairlineStrong, lineWidth: 1.25)
                    }
            }

            Button {
                Task { await store.requestEmailCode(rawEmail: emailInput) }
            } label: {
                if store.isBusy {
                    ProgressView().tint(.white)
                } else {
                    Label("Send Sign-In Code", systemImage: "envelope.fill")
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || !isEmailValid || (store.state.offerLoaded && store.state.offer.mailGoesTo == .nobody))
        }
    }

    private func verifyEmailStep(email: String) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Check your email")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Enter the 8-character code sent to \(email) (example: ABCD-2345).")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            TextField("ABCD-2345", text: $emailCode)
                .keyboardType(.asciiCapable)
                .textContentType(.oneTimeCode)
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .multilineTextAlignment(.center)
                .font(.title2.weight(.bold).monospaced())
                .foregroundStyle(BlueboxTheme.cream)
                .padding(.vertical, 14)
                .padding(.horizontal, 10)
                .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(BlueboxTheme.electricBlueGlow.opacity(0.65), lineWidth: 1.5)
                }
                .onChange(of: emailCode) { _, newValue in
                    let formatted = EmailSignInCodeFormatter.formatDraft(newValue)
                    if formatted != newValue {
                        emailCode = formatted
                    }
                }

            Button {
                Task { await store.verifyEmailCode(emailCode, agreed: false) }
            } label: {
                if store.isBusy {
                    ProgressView().tint(.white)
                } else {
                    Label("Verify & Sign In", systemImage: "checkmark.seal.fill")
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || EmailSignInCodeFormatter.normalize(emailCode) == nil)

            HStack {
                Button("Change email") {
                    emailCode = ""
                    store.resetEmailChallenge()
                }
                .font(.subheadline.weight(.medium))
                .foregroundStyle(BlueboxTheme.creamMuted)

                Spacer()

                Button("Resend code") {
                    Task { await store.requestEmailCode(rawEmail: emailInput) }
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(BlueboxTheme.electricBlueGlow)
                .disabled(store.isBusy)
            }
            .padding(.top, 2)
        }
    }

    /// Explicit unticked 18+ / Terms & Privacy confirmation shown when the server replies `MUST_AGREE` (`agreed: 2`).
    private var agreeToTermsStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("One last thing")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Before opening your Bluebox account, please read and agree to the terms and privacy page.")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            Toggle(isOn: $agreedToTerms) {
                Text("I am 18 or older and agree to the Bluebox Terms and Privacy Policy.")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.cream)
            }
            .tint(BlueboxTheme.electricBlue)

            HStack(spacing: 16) {
                Link("Read Terms", destination: BlueboxCloudContract.termsURL)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(BlueboxTheme.electricBlueGlow)
                Link("Read Privacy Policy", destination: BlueboxCloudContract.privacyURL)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(BlueboxTheme.electricBlueGlow)
            }

            Button {
                Task { await store.confirmTermsAgreementAndSignIn() }
            } label: {
                if store.isBusy {
                    ProgressView().tint(.white)
                } else {
                    Label("Agree & Sign In", systemImage: "checkmark.seal.fill")
                }
            }
            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
            .disabled(store.isBusy || !agreedToTerms)

            Button("Cancel") {
                agreedToTerms = false
                emailCode = ""
                store.resetEmailChallenge()
            }
            .font(.subheadline.weight(.medium))
            .foregroundStyle(BlueboxTheme.creamMuted)
        }
    }

    // MARK: - 2. Keychain API Key Sign-In

    private var apiKeyStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Connect with API key")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Paste a Bluebox API key from your account. It is stored securely in your iPhone Keychain.")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            SecureField("bbx_key_...", text: $apiKeyInput)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .font(.callout.monospaced())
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
            .disabled(store.isBusy || !isValidAPIKeyDraft)
        }
    }

    // MARK: - 3. Optional Phone SMS Sign-In (Shown ONLY when `phone_sms_auth == true`)

    private var enterPhoneStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Sign in with your US number")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Verify your US phone number with a 6-digit SMS code.")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            HStack(spacing: 10) {
                Text("+1")
                    .font(.headline.monospaced())
                    .foregroundStyle(BlueboxTheme.callerAmber)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(BlueboxTheme.callerAmberSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                TextField("(415) 555-0199", text: $rawPhone)
                    .keyboardType(.phonePad)
                    .textContentType(.telephoneNumber)
                    .font(.body.weight(.medium).monospaced())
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
                    .font(.footnote)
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
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Sent to \(masked).")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }

            TextField("123456", text: $smsCode)
                .keyboardType(.numberPad)
                .textContentType(.oneTimeCode)
                .multilineTextAlignment(.center)
                .font(.title.weight(.bold).monospaced())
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
                .font(.subheadline.weight(.medium))
                .foregroundStyle(BlueboxTheme.creamMuted)
                Spacer()
                Button("Resend SMS") {
                    Task { await store.requestPhoneCode(rawPhone: rawPhone) }
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(BlueboxTheme.electricBlueGlow)
                .disabled(store.isBusy)
            }
        }
    }

    #if DEBUG
    private var serverConfigFooter: some View {
        let collapsedHost = URL(string: store.state.apiBaseURL)?.host ?? store.state.apiBaseURL
        return VStack(alignment: .leading, spacing: 10) {
            Button {
                withAnimation(.easeInOut(duration: 0.2)) {
                    showServerConfig.toggle()
                }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "server.rack")
                    Text("Server: \(collapsedHost)")
                        .lineLimit(1)
                    Spacer()
                    Image(systemName: showServerConfig ? "chevron.up" : "chevron.down")
                }
                .font(.caption.weight(.medium).monospaced())
                .foregroundStyle(BlueboxTheme.creamFaint)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(BlueboxTheme.obsidianElevated, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)

            if showServerConfig {
                BlueboxCard {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("API Base URL (Debug)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(BlueboxTheme.creamMuted)

                        TextField(BlueboxAPIClient.defaultBaseURL, text: $serverURLDraft)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .font(.footnote.monospaced())
                            .foregroundStyle(BlueboxTheme.cream)
                            .padding(10)
                            .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                        HStack(spacing: 10) {
                            Button("Save URL") {
                                Task {
                                    if await store.updateAPIBaseURL(serverURLDraft) {
                                        serverURLDraft = store.state.apiBaseURL
                                        showServerConfig = false
                                    }
                                }
                            }
                            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))

                            Button("Reset") {
                                Task {
                                    serverURLDraft = BlueboxAPIClient.defaultBaseURL
                                    _ = await store.updateAPIBaseURL(BlueboxAPIClient.defaultBaseURL)
                                }
                            }
                            .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                        }
                    }
                }
            }
        }
    }
    #endif

    private var legalAndPreviewFooter: some View {
        VStack(spacing: 12) {
            HStack(spacing: 16) {
                Link("Privacy Policy", destination: BlueboxCloudContract.privacyURL)
                Text("·").foregroundStyle(BlueboxTheme.creamFaint)
                Link("Terms", destination: BlueboxCloudContract.termsURL)
            }
            .font(.footnote.weight(.medium))
            .foregroundStyle(BlueboxTheme.creamMuted)

            Button {
                store.enterDemoMode()
            } label: {
                Text("Preview interface offline")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(BlueboxTheme.creamFaint)
                    .underline()
            }
            .buttonStyle(.plain)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 4)
    }

    private var isEmailValid: Bool {
        let trimmed = emailInput.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.contains("@") && trimmed.contains(".") && trimmed.count >= 5
    }

    private var isValidAPIKeyDraft: Bool {
        let trimmed = apiKeyInput.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.hasPrefix("bbx_key_") && trimmed.count >= 16
    }

    private func featurePill(icon: String, text: String, color: Color) -> some View {
        HStack(spacing: 6) {
            Image(systemName: icon)
                .font(.caption.weight(.semibold))
                .foregroundStyle(color)
            Text(text)
                .font(.caption.weight(.semibold))
                .foregroundStyle(BlueboxTheme.cream)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(BlueboxTheme.obsidianCard, in: Capsule())
        .overlay { Capsule().strokeBorder(BlueboxTheme.hairline, lineWidth: 1) }
    }
}

#if canImport(WebKit)
/// Interactive Cloudflare Turnstile widget presented ONLY when `offer.robotCheck` is enabled on the server,
/// allowing the human user to complete verification directly and forward the token to `POST /api/cloud/codes`.
private struct TurnstileVerificationSheet: View {
    let siteKey: String
    let baseURL: URL
    let onToken: (String) -> Void
    let onCancel: () -> Void

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Text("Complete the verification check below to continue signing in.")
                    .font(.subheadline)
                    .foregroundStyle(BlueboxTheme.creamMuted)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 20)
                    .padding(.top, 16)

                TurnstileWebView(siteKey: siteKey, baseURL: baseURL, onToken: onToken)
                    .frame(height: 120)
                    .padding(.horizontal, 16)

                Spacer()
            }
            .background(BlueboxTheme.obsidian.ignoresSafeArea())
            .navigationTitle("Verification Check")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: onCancel)
                }
            }
        }
    }
}

private struct TurnstileWebView: UIViewRepresentable {
    let siteKey: String
    let baseURL: URL
    let onToken: (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onToken: onToken)
    }

    func makeUIView(context: Context) -> WKWebView {
        let controller = WKUserContentController()
        controller.add(context.coordinator, name: "turnstileToken")
        let config = WKWebViewConfiguration()
        config.userContentController = controller
        let webView = WKWebView(frame: .zero, configuration: config)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        let escapedKey = siteKey.replacingOccurrences(of: "\"", with: "")
        let html = """
        <!doctype html>
        <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
        </head>
        <body style="margin:0;background:#0f0c0a;display:flex;justify-content:center;align-items:center;min-height:90px;">
          <div class="cf-turnstile" data-sitekey="\(escapedKey)" data-theme="dark" data-callback="onPass"></div>
          <script>
            function onPass(token) {
              window.webkit.messageHandlers.turnstileToken.postMessage(token);
            }
          </script>
        </body>
        </html>
        """
        webView.loadHTMLString(html, baseURL: baseURL)
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKScriptMessageHandler {
        let onToken: (String) -> Void
        init(onToken: @escaping (String) -> Void) { self.onToken = onToken }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if let token = message.body as? String, !token.isEmpty {
                onToken(token)
            }
        }
    }
}
#endif
