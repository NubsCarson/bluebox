#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

/// Numbers & Account (Apple Guideline 3.1.1 / 3.1.3(b) compliant):
/// - Dedicated US Bluebox line activation & release (no dollar price CTAs or Stripe links)
/// - Optional Verified Caller ID card (hidden when active carrier is Twilio)
/// - Read-only account plan & remaining minutes status (no in-app purchase buttons or checkout URLs)
/// - Configurable Cloud API endpoint & full Session Sign-Out
public struct NumbersAndPlanView: View {
    @Bindable var store: BlueboxStore
    @State private var desiredAreaCode: String = "415"
    @State private var baseURLDraft: String = ""
    @State private var extraCallerPhone: String = ""
    @State private var extraCallerCode: String = ""
    @State private var showAddCallerId: Bool = false

    public init(store: BlueboxStore) {
        self.store = store
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    dedicatedNumberCard
                    if !store.state.isTwilioOnlyCarrier && !store.state.session.usesAPIKey {
                        verifiedCallerIdCard
                    }
                    accountStatusCard
                    serverAndSessionCard
                }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 36)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(BlueboxTheme.obsidian.ignoresSafeArea())
            .refreshable {
                await store.refreshHealth()
                await store.refreshNumbersAndWallet()
            }
            .navigationTitle("Numbers & Account")
            .navigationBarTitleDisplayMode(.large)
            .onAppear {
                baseURLDraft = store.state.apiBaseURL
            }
        }
    }

    // MARK: - Dedicated US Bluebox Number

    private var dedicatedNumberCard: some View {
        let hasDedicated = store.state.dedicatedBlueboxNumber != nil

        return BlueboxCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text("Dedicated Bluebox Line")
                                .font(.system(size: 17, weight: .bold, design: .rounded))
                                .foregroundStyle(BlueboxTheme.cream)
                            if store.state.releasingBlueboxNumber != nil {
                                Text("RELEASING")
                                    .font(.system(size: 10.5, weight: .heavy))
                                    .foregroundStyle(BlueboxTheme.callerAmber)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 3)
                                    .background(BlueboxTheme.callerAmberSoft, in: Capsule())
                            }
                        }
                        Text("Your own US number for outbound calls and automatic inbound call answering.")
                            .font(.system(size: 13.5))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                    }

                    Spacer()

                    Toggle("", isOn: Binding(
                        get: { hasDedicated },
                        set: { newValue in
                            Task {
                                await store.toggleDedicatedNumber(enabled: newValue, areaCode: desiredAreaCode)
                            }
                        }
                    ))
                    .labelsHidden()
                    .tint(BlueboxTheme.electricBlue)
                    .disabled(store.isBusy || !store.state.isCloudCallsAvailable)
                }

                if let dedicated = store.state.dedicatedBlueboxNumber {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(PhoneNumberNormalizer.formatDisplay(dedicated.e164))
                                .font(.system(size: 20, weight: .bold, design: .monospaced))
                                .foregroundStyle(BlueboxTheme.callerAmber)
                            Text("Inbound + Outbound active · US line")
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(BlueboxTheme.creamMuted)
                        }
                        Spacer()
                        Image(systemName: "phone.arrow.down.left.fill")
                            .foregroundStyle(BlueboxTheme.callerAmber)
                    }
                    .padding(12)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                } else if let releasing = store.state.releasingBlueboxNumber {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(PhoneNumberNormalizer.formatDisplay(releasing.e164))
                                .font(.system(size: 18, weight: .semibold, design: .monospaced))
                                .foregroundStyle(BlueboxTheme.creamMuted)
                            Text("Release in progress — pull down to refresh.")
                                .font(.system(size: 12))
                                .foregroundStyle(BlueboxTheme.creamFaint)
                        }
                        Spacer()
                        ProgressView().tint(BlueboxTheme.callerAmber)
                    }
                    .padding(12)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                } else {
                    HStack(spacing: 10) {
                        Text("Preferred US area code")
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                        TextField("415", text: $desiredAreaCode)
                            .keyboardType(.numberPad)
                            .font(.system(size: 15, weight: .bold, design: .monospaced))
                            .foregroundStyle(BlueboxTheme.cream)
                            .frame(width: 68)
                            .multilineTextAlignment(.center)
                            .padding(.vertical, 6)
                            .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .onChange(of: desiredAreaCode) { _, val in
                                let filtered = String(val.filter(\.isNumber).prefix(3))
                                if filtered != val { desiredAreaCode = filtered }
                            }
                    }
                }
            }
        }
    }

    // MARK: - Verified Caller ID (Hidden when carrier is Twilio)

    private var verifiedCallerIdCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Label("Verified Caller ID", systemImage: "checkmark.seal.fill")
                        .font(.system(size: 17, weight: .bold, design: .rounded))
                        .foregroundStyle(BlueboxTheme.cream)
                    Spacer()
                    Text(store.state.verifiedCallerIdNumber != nil ? "ACTIVE" : "OPTIONAL")
                        .font(.system(size: 11, weight: .heavy))
                        .foregroundStyle(store.state.verifiedCallerIdNumber != nil ? BlueboxTheme.verifiedGreen : BlueboxTheme.creamMuted)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 4)
                        .background(
                            store.state.verifiedCallerIdNumber != nil ? BlueboxTheme.verifiedGreenSoft : BlueboxTheme.obsidianInput,
                            in: Capsule()
                        )
                }

                if let verified = store.state.verifiedCallerIdNumber {
                    Text(PhoneNumberNormalizer.formatDisplay(verified.e164))
                        .font(.system(size: 20, weight: .bold, design: .monospaced))
                        .foregroundStyle(BlueboxTheme.cream)
                }

                Text("Verify your own US number to use as outbound Caller ID where supported by the active carrier.")
                    .font(.system(size: 13.5))
                    .foregroundStyle(BlueboxTheme.creamMuted)

                Button {
                    withAnimation(.easeInOut(duration: 0.2)) {
                        showAddCallerId.toggle()
                    }
                } label: {
                    Label(showAddCallerId ? "Hide Verification Form" : "Verify a US Caller ID", systemImage: "plus.circle")
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(BlueboxTheme.electricBlueGlow)
                }
                .buttonStyle(.plain)

                if showAddCallerId {
                    additionalCallerIdForm
                }
            }
        }
    }

    private var additionalCallerIdForm: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let pendingE164 = store.pendingNumberVerificationE164 {
                Text("Enter 6-digit SMS code sent to \(PhoneNumberNormalizer.formatDisplay(pendingE164))")
                    .font(.system(size: 13))
                    .foregroundStyle(BlueboxTheme.creamMuted)
                TextField("123456", text: $extraCallerCode)
                    .keyboardType(.numberPad)
                    .font(.system(size: 18, weight: .bold, design: .monospaced))
                    .foregroundStyle(BlueboxTheme.cream)
                    .padding(10)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                Button("Confirm Caller ID") {
                    Task {
                        await store.confirmAdditionalCallerId(code: extraCallerCode)
                        extraCallerCode = ""
                        extraCallerPhone = ""
                    }
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
                .disabled(extraCallerCode.filter(\.isNumber).count != 6)
            } else {
                TextField("(415) 555-0190", text: $extraCallerPhone)
                    .keyboardType(.phonePad)
                    .font(.system(size: 16, design: .monospaced))
                    .foregroundStyle(BlueboxTheme.cream)
                    .padding(10)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                Button("Send Verification SMS") {
                    Task { await store.startAdditionalCallerIdVerification(rawNumber: extraCallerPhone) }
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                .disabled(PhoneNumberNormalizer.normalizeUS(extraCallerPhone) == nil)
            }
        }
        .padding(.top, 4)
    }

    // MARK: - Read-Only Account & Plan Status (Apple Guideline 3.1.3(b) Compliant)

    private var accountStatusCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Bluebox Account")
                            .font(.system(size: 18, weight: .bold, design: .rounded))
                            .foregroundStyle(BlueboxTheme.cream)
                        if let label = store.state.session.accountLabel {
                            Text(label)
                                .font(.system(size: 13.5, design: .monospaced))
                                .foregroundStyle(BlueboxTheme.creamMuted)
                                .lineLimit(1)
                        }
                    }
                    Spacer()
                    if store.state.walletLoaded {
                        Text(store.state.wallet.plan.open ? "ACTIVE" : "INACTIVE")
                            .font(.system(size: 11, weight: .heavy))
                            .foregroundStyle(store.state.wallet.plan.open ? BlueboxTheme.verifiedGreen : BlueboxTheme.callerAmber)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(
                                store.state.wallet.plan.open ? BlueboxTheme.verifiedGreenSoft : BlueboxTheme.callerAmberSoft,
                                in: Capsule()
                            )
                    }
                }

                if store.state.walletLoaded {
                    HStack(spacing: 12) {
                        accountMetric(title: "Est. Minutes", value: "\(store.state.wallet.estimatedMinutesLeft) min")
                        accountMetric(title: "Auto-Refill", value: store.state.wallet.keepGoing.isOn ? "On" : "Off")
                    }
                }

                // Apple Guideline 3.1.3(b): plain neutral text with NO clickable checkout link or pricing CTA
                Text("You can manage your Bluebox plan, balance, and cloned voices on your account online.")
                    .font(.system(size: 13.5))
                    .foregroundStyle(BlueboxTheme.creamMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    // MARK: - API Endpoint & Session Controls

    private var serverAndSessionCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                Text("CLOUD API ENDPOINT")
                    .font(.system(size: 11.5, weight: .bold))
                    .tracking(0.8)
                    .foregroundStyle(BlueboxTheme.creamFaint)

                TextField(BlueboxAPIClient.defaultBaseURL, text: $baseURLDraft)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .font(.system(size: 14, design: .monospaced))
                    .foregroundStyle(BlueboxTheme.cream)
                    .padding(11)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .strokeBorder(BlueboxTheme.hairline, lineWidth: 1)
                    }

                HStack(spacing: 10) {
                    Button("Save API URL") {
                        store.updateAPIBaseURL(baseURLDraft)
                        baseURLDraft = store.state.apiBaseURL
                        store.bannerSuccess = "API URL saved: \(store.state.apiBaseURL)"
                    }
                    .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))

                    Button("Default") {
                        baseURLDraft = BlueboxAPIClient.defaultBaseURL
                        store.updateAPIBaseURL(BlueboxAPIClient.defaultBaseURL)
                    }
                    .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                }

                Divider().overlay(BlueboxTheme.hairline)

                Button {
                    Task { await store.signOut() }
                } label: {
                    Label(store.state.session.isDemo ? "Exit Offline Preview" : "Sign Out", systemImage: "rectangle.portrait.and.arrow.right")
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .hangupRed))
            }
        }
    }

    private func accountMetric(title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title)
                .font(.system(size: 11.5, weight: .medium))
                .foregroundStyle(BlueboxTheme.creamFaint)
            Text(value)
                .font(.system(size: 16, weight: .bold, design: .monospaced))
                .foregroundStyle(BlueboxTheme.cream)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}
