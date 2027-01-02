#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

/// Numbers & Account:
/// - Verified Caller ID badge (`verifiedCallerIdReady`)
/// - Optional `$1/mo` dedicated Bluebox number toggle (unlocks multi-call inbound answering)
/// - `$9.99/mo` single plan + `$10`/`$25`/`$100` top-ups + OFF-by-default `$10` Auto-Refill switch
/// - Configurable API Base URL (`https://app.blueboxphone.com` default)
public struct NumbersAndPlanView: View {
    @Bindable var store: BlueboxStore
    @State private var desiredAreaCode: String = "415"
    @State private var baseURLDraft: String = ""
    @State private var selectedAutoRefillCapDollars: Int = 30
    @State private var extraCallerPhone: String = ""
    @State private var extraCallerCode: String = ""
    @State private var showAddCallerId: Bool = false

    private let capOptionsDollars = [10, 30, 50, 100, 200]

    public init(store: BlueboxStore) {
        self.store = store
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    verifiedCallerIdCard
                    dedicatedNumberCard
                    planAndTopUpsCard
                    autoRefillCard
                    serverAndSessionCard
                }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 36)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(BlueboxTheme.obsidian.ignoresSafeArea())
            .refreshable {
                await store.refreshNumbersAndWallet()
            }
            .navigationTitle("Numbers & Plan")
            .navigationBarTitleDisplayMode(.large)
            .onAppear {
                baseURLDraft = store.state.apiBaseURL
                selectedAutoRefillCapDollars = max(10, store.state.wallet.keepGoing.limit / 1_000_000)
            }
        }
    }

    // MARK: - Verified Caller ID

    private var verifiedCallerIdCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Label("Verified Caller ID", systemImage: "checkmark.seal.fill")
                        .font(.system(size: 17, weight: .bold, design: .rounded))
                        .foregroundStyle(BlueboxTheme.cream)
                    Spacer()
                    Text(store.state.session.verifiedCallerIdReady ? "ACTIVE · $0/mo" : "PENDING")
                        .font(.system(size: 11, weight: .heavy))
                        .foregroundStyle(store.state.session.verifiedCallerIdReady ? BlueboxTheme.verifiedGreen : BlueboxTheme.callerAmber)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 4)
                        .background(
                            store.state.session.verifiedCallerIdReady ? BlueboxTheme.verifiedGreenSoft : BlueboxTheme.callerAmberSoft,
                            in: Capsule()
                        )
                }

                if let verified = store.state.verifiedCallerIdNumber {
                    Text(PhoneNumberNormalizer.formatDisplay(verified.e164))
                        .font(.system(size: 22, weight: .bold, design: .monospaced))
                        .foregroundStyle(BlueboxTheme.cream)
                } else if let masked = store.state.session.phoneMasked {
                    Text(masked)
                        .font(.system(size: 22, weight: .bold, design: .monospaced))
                        .foregroundStyle(BlueboxTheme.cream)
                }

                Text("Outbound calls show your verified number so people pick up. Verified automatically when you signed in.")
                    .font(.system(size: 13.5))
                    .foregroundStyle(BlueboxTheme.creamMuted)

                Button {
                    withAnimation(.easeInOut(duration: 0.2)) {
                        showAddCallerId.toggle()
                    }
                } label: {
                    Label(showAddCallerId ? "Hide Caller ID Verification" : "Verify Another Caller ID", systemImage: "plus.circle")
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
                .disabled(PhoneNumberNormalizer.normalizeUSCanada(extraCallerPhone) == nil)
            }
        }
        .padding(.top, 4)
    }

    // MARK: - Optional $1/mo Dedicated Bluebox Number

    private var dedicatedNumberCard: some View {
        let hasDedicated = store.state.dedicatedBlueboxNumber != nil

        return BlueboxCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text("Dedicated Bluebox Number")
                                .font(.system(size: 17, weight: .bold, design: .rounded))
                                .foregroundStyle(BlueboxTheme.cream)
                            Text("$1/mo")
                                .font(.system(size: 11.5, weight: .heavy))
                                .foregroundStyle(BlueboxTheme.callerAmber)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 3)
                                .background(BlueboxTheme.callerAmberSoft, in: Capsule())
                        }
                        Text("Enables multi-call inbound answering & screening on your own Bluebox line.")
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
                    .disabled(store.isBusy)
                }

                if let dedicated = store.state.dedicatedBlueboxNumber {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(PhoneNumberNormalizer.formatDisplay(dedicated.e164))
                                .font(.system(size: 20, weight: .bold, design: .monospaced))
                                .foregroundStyle(BlueboxTheme.callerAmber)
                            Text("Inbound + Outbound enabled · Multi-call ready")
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(BlueboxTheme.creamMuted)
                        }
                        Spacer()
                        Image(systemName: "phone.arrow.down.left.fill")
                            .foregroundStyle(BlueboxTheme.callerAmber)
                    }
                    .padding(12)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                } else {
                    HStack(spacing: 10) {
                        Text("Preferred area code")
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

    // MARK: - Single $9.99/mo Plan & Top-Ups

    private var planAndTopUpsCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Bluebox Single Plan")
                            .font(.system(size: 18, weight: .bold, design: .rounded))
                            .foregroundStyle(BlueboxTheme.cream)
                        Text("$9.99/mo · Includes $9.99 call credit (~100 min)")
                            .font(.system(size: 13.5))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                    }
                    Spacer()
                    Text(store.state.wallet.plan.open ? "OPEN" : "FREE TIER")
                        .font(.system(size: 11, weight: .heavy))
                        .foregroundStyle(store.state.wallet.plan.open ? BlueboxTheme.verifiedGreen : BlueboxTheme.callerAmber)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 4)
                        .background(
                            store.state.wallet.plan.open ? BlueboxTheme.verifiedGreenSoft : BlueboxTheme.callerAmberSoft,
                            in: Capsule()
                        )
                }

                HStack(spacing: 12) {
                    walletMetric(title: "Balance", value: BlueboxCallPolicy.formatCurrency(micros: store.state.wallet.left))
                    walletMetric(title: "Est. Minutes", value: "\(store.state.wallet.estimatedMinutesLeft) min")
                    walletMetric(title: "Used Today", value: BlueboxCallPolicy.formatCurrency(micros: store.state.wallet.usedToday))
                }

                if !store.state.wallet.plan.open {
                    Button {
                        Task { await store.buyCheckoutItem(.bluebox) }
                    } label: {
                        Text("Start Bluebox Plan · $9.99/mo")
                    }
                    .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("ONE-TIME CREDIT TOP-UPS")
                        .font(.system(size: 11, weight: .bold))
                        .tracking(0.7)
                        .foregroundStyle(BlueboxTheme.creamFaint)

                    HStack(spacing: 10) {
                        topUpButton(.topUp10)
                        topUpButton(.topUp25)
                        topUpButton(.topUp100)
                    }
                }
            }
        }
    }

    private func topUpButton(_ item: CloudCheckoutItem) -> some View {
        Button {
            Task { await store.buyCheckoutItem(item) }
        } label: {
            VStack(spacing: 2) {
                Text(item.priceLabel)
                    .font(.system(size: 18, weight: .bold, design: .rounded))
                    .foregroundStyle(BlueboxTheme.cream)
                Text("Top-Up")
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(BlueboxTheme.creamMuted)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(BlueboxTheme.hairlineStrong, lineWidth: 1)
            }
        }
        .buttonStyle(.plain)
        .disabled(store.isBusy)
    }

    // MARK: - OFF-by-Default $10 Auto-Refill

    private var autoRefillCard: some View {
        let keepGoing = store.state.wallet.keepGoing

        return BlueboxCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("$10 Auto-Refill")
                            .font(.system(size: 17, weight: .bold, design: .rounded))
                            .foregroundStyle(BlueboxTheme.cream)
                        Text("OFF by default. Adds $10 only when your balance drops below ~15 minutes, capped at your monthly limit.")
                            .font(.system(size: 13.5))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                    }
                    Spacer()
                    Toggle("", isOn: Binding(
                        get: { keepGoing.isOn },
                        set: { newValue in
                            Task {
                                await store.setAutoRefill(
                                    isOn: newValue,
                                    limitMicros: selectedAutoRefillCapDollars * 1_000_000
                                )
                            }
                        }
                    ))
                    .labelsHidden()
                    .tint(BlueboxTheme.electricBlue)
                    .disabled(store.isBusy)
                }

                if keepGoing.isOn {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Monthly Auto-Refill Cap")
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(BlueboxTheme.creamMuted)

                        Picker("Monthly Cap", selection: $selectedAutoRefillCapDollars) {
                            ForEach(capOptionsDollars, id: \.self) { dollars in
                                Text("$\(dollars)").tag(dollars)
                            }
                        }
                        .pickerStyle(.segmented)
                        .onChange(of: selectedAutoRefillCapDollars) { _, dollars in
                            Task {
                                await store.setAutoRefill(isOn: true, limitMicros: dollars * 1_000_000)
                            }
                        }
                    }
                }
            }
        }
    }

    // MARK: - API Base URL & Session Controls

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
                    store.signOut()
                } label: {
                    Label(store.state.session.isDemo ? "Exit Demo Mode" : "Sign Out", systemImage: "rectangle.portrait.and.arrow.right")
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .hangupRed))
            }
        }
    }

    private func walletMetric(title: String, value: String) -> some View {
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
