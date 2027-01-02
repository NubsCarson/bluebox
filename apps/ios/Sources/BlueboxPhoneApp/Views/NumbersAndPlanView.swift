#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

/// Numbers & Account (Apple Guidelines 3.1.1 / 3.1.3(f) / 5.1.1(i) / 5.1.1(v) compliant):
/// - Dedicated US Bluebox line activation & release ALWAYS gated behind explicit confirmation dialogs (supports up to 2 lines)
/// - Verified Caller ID hidden when carrier is Twilio, API key auth, or Cloud Calls closed
/// - Factual read-only account status card + clickable Privacy Policy & Terms links
/// - Sign Out confirmation when a live call is active
/// - Two-step permanent In-App Account Deletion (`DELETE /api/cloud/account`, Guideline 5.1.1(v))
public struct NumbersAndPlanView: View {
    @Bindable var store: BlueboxStore
    @State private var desiredAreaCode: String = "415"
    @State private var extraCallerPhone: String = ""
    @State private var extraCallerCode: String = ""
    @State private var showAddCallerId: Bool = false

    // Confirmation dialogs
    @State private var confirmProvisionDedicated: Bool = false
    @State private var pendingReleaseNumber: AccountPhoneNumber?
    @State private var confirmSignOutDuringCall: Bool = false
    @State private var confirmDeleteStep1: Bool = false
    @State private var confirmDeleteStep2: Bool = false

    #if DEBUG
    @State private var baseURLDraft: String = ""
    #endif

    public init(store: BlueboxStore) {
        self.store = store
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    dedicatedNumberCard

                    if store.state.isCloudCallsAvailable && !store.state.isTwilioOnlyCarrier && !store.state.session.usesAPIKey {
                        verifiedCallerIdCard
                    }

                    accountStatusCard

                    #if DEBUG
                    debugEndpointCard
                    #endif

                    sessionAndDeletionCard
                }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 36)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(BlueboxTheme.obsidian.ignoresSafeArea())
            .refreshable {
                await store.refreshHealthAndOffer()
                await store.refreshNumbersAndWallet()
            }
            .navigationTitle("Numbers & Account")
            .navigationBarTitleDisplayMode(.large)
            .onAppear {
                #if DEBUG
                baseURLDraft = store.state.apiBaseURL
                #endif
            }
            .alert("Activate Dedicated Bluebox Line?", isPresented: $confirmProvisionDedicated) {
                Button("Activate Line") {
                    Task { await store.provisionDedicatedNumber(areaCode: desiredAreaCode) }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Activating a dedicated US Bluebox number uses part of your available account balance now and renews every 30 days from your balance until released.")
            }
            .alert(
                "Release \(pendingReleaseNumber.map { PhoneNumberNormalizer.formatDisplay($0.e164) } ?? "Number")?",
                isPresented: Binding(
                    get: { pendingReleaseNumber != nil },
                    set: { if !$0 { pendingReleaseNumber = nil } }
                )
            ) {
                Button("Release Permanently", role: .destructive) {
                    if let num = pendingReleaseNumber {
                        pendingReleaseNumber = nil
                        Task { await store.releaseDedicatedNumber(numberId: num.id) }
                    }
                }
                Button("Cancel", role: .cancel) {
                    pendingReleaseNumber = nil
                }
            } message: {
                Text("Releasing this number returns it to the phone carrier permanently. It cannot be recovered, and activating a new line later assigns a different number.")
            }
            .alert("A Call Is Live Right Now", isPresented: $confirmSignOutDuringCall) {
                Button("Hang Up & Sign Out", role: .destructive) {
                    Task { _ = await store.signOut(hangUpActiveFirst: true) }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Signing out now will hang up your active call first.")
            }
            .alert("Delete Your Bluebox Account?", isPresented: $confirmDeleteStep1) {
                Button("Continue", role: .destructive) {
                    confirmDeleteStep2 = true
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("This permanently cancels your plan, stops active calls, releases all Bluebox phone numbers, and deletes your call transcripts and cloned voices.")
            }
            .alert("Confirm Permanent Deletion", isPresented: $confirmDeleteStep2) {
                Button("Delete Permanently", role: .destructive) {
                    Task { _ = await store.deleteAccount() }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("This action cannot be undone. Your Bluebox account will be closed immediately.")
            }
        }
    }

    // MARK: - Dedicated US Bluebox Numbers (up to 2 per account, explicit confirmation on buy & release)

    private var dedicatedNumberCard: some View {
        let activeLines = store.state.activeDedicatedNumbers
        let releasingLines = store.state.releasingDedicatedNumbers

        return BlueboxCard {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Dedicated Bluebox Line")
                        .font(.headline.weight(.bold))
                        .foregroundStyle(BlueboxTheme.cream)
                    Text("Your own US number for outbound calls and automatic inbound call answering. Uses part of your account balance every 30 days until released.")
                        .font(.footnote)
                        .foregroundStyle(BlueboxTheme.creamMuted)
                }

                ForEach(activeLines) { line in
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(PhoneNumberNormalizer.formatDisplay(line.e164))
                                .font(.title3.weight(.bold).monospaced())
                                .foregroundStyle(BlueboxTheme.callerAmber)
                            Text("Inbound + Outbound active · US line")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(BlueboxTheme.creamMuted)
                        }
                        Spacer()
                        Button(role: .destructive) {
                            pendingReleaseNumber = line
                        } label: {
                            Text("Release")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(BlueboxTheme.hangupRed)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .background(BlueboxTheme.hangupRedSoft, in: Capsule())
                        }
                        .buttonStyle(.plain)
                        .disabled(store.isBusy)
                        .accessibilityLabel("Release \(PhoneNumberNormalizer.formatDisplay(line.e164))")
                    }
                    .padding(12)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }

                ForEach(releasingLines) { line in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(PhoneNumberNormalizer.formatDisplay(line.e164))
                                    .font(.headline.monospaced())
                                    .foregroundStyle(BlueboxTheme.creamMuted)
                                Text("RELEASING")
                                    .font(.caption2.weight(.heavy))
                                    .foregroundStyle(BlueboxTheme.callerAmber)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 3)
                                    .background(BlueboxTheme.callerAmberSoft, in: Capsule())
                            }
                            Text("Release in progress — pull down to refresh.")
                                .font(.caption)
                                .foregroundStyle(BlueboxTheme.creamFaint)
                        }
                        Spacer()
                        ProgressView().tint(BlueboxTheme.callerAmber)
                    }
                    .padding(12)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }

                if activeLines.count < 2 && store.state.isCloudCallsAvailable {
                    HStack(spacing: 10) {
                        Text("Preferred US area code")
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(BlueboxTheme.creamMuted)
                        TextField("415", text: $desiredAreaCode)
                            .keyboardType(.numberPad)
                            .font(.subheadline.weight(.bold).monospaced())
                            .foregroundStyle(BlueboxTheme.cream)
                            .frame(width: 68)
                            .multilineTextAlignment(.center)
                            .padding(.vertical, 6)
                            .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .onChange(of: desiredAreaCode) { _, val in
                                let filtered = String(val.filter(\.isNumber).prefix(3))
                                if filtered != val { desiredAreaCode = filtered }
                            }
                        Spacer()
                    }

                    Button {
                        confirmProvisionDedicated = true
                    } label: {
                        if store.isBusy {
                            ProgressView().tint(.white)
                        } else {
                            Label(
                                activeLines.isEmpty ? "Activate Dedicated Line" : "Add Second Dedicated Line",
                                systemImage: "phone.badge.plus"
                            )
                        }
                    }
                    .buttonStyle(BlueboxPrimaryButtonStyle(kind: .electricBlue))
                    .disabled(store.isBusy)
                }
            }
        }
    }

    // MARK: - Verified Caller ID (Hidden when Cloud Calls closed, API key auth, or carrier is Twilio)

    private var verifiedCallerIdCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Label("Verified Caller ID", systemImage: "checkmark.seal.fill")
                        .font(.headline.weight(.bold))
                        .foregroundStyle(BlueboxTheme.cream)
                    Spacer()
                    Text(store.state.verifiedCallerIdNumber != nil ? "ACTIVE" : "OPTIONAL")
                        .font(.caption2.weight(.heavy))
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
                        .font(.title3.weight(.bold).monospaced())
                        .foregroundStyle(BlueboxTheme.cream)
                }

                Text("Verify your own US number to use as outbound Caller ID where supported by the active carrier.")
                    .font(.footnote)
                    .foregroundStyle(BlueboxTheme.creamMuted)

                Button {
                    withAnimation(.easeInOut(duration: 0.2)) {
                        showAddCallerId.toggle()
                    }
                } label: {
                    Label(showAddCallerId ? "Hide Verification Form" : "Verify a US Caller ID", systemImage: "plus.circle")
                        .font(.footnote.weight(.semibold))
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
                    .font(.footnote)
                    .foregroundStyle(BlueboxTheme.creamMuted)
                TextField("123456", text: $extraCallerCode)
                    .keyboardType(.numberPad)
                    .font(.headline.monospaced())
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
                    .font(.body.monospaced())
                    .foregroundStyle(BlueboxTheme.cream)
                    .padding(10)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                Button("Send Verification SMS") {
                    Task { await store.startAdditionalCallerIdVerification(rawNumber: extraCallerPhone) }
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                .disabled(store.isBusy || PhoneNumberNormalizer.normalizeUS(extraCallerPhone) == nil)
            }
        }
        .padding(.top, 4)
    }

    // MARK: - Factual Read-Only Account Status (Apple Guideline 3.1.3(f) + 5.1.1(i))

    private var accountStatusCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Bluebox Account")
                            .font(.headline.weight(.bold))
                            .foregroundStyle(BlueboxTheme.cream)
                        if let label = store.state.session.accountLabel {
                            Text(label)
                                .font(.footnote.monospaced())
                                .foregroundStyle(BlueboxTheme.creamMuted)
                                .lineLimit(1)
                        }
                    }
                    Spacer()
                    if store.state.walletLoaded {
                        Text(store.state.wallet.plan.open ? "ACTIVE" : "INACTIVE")
                            .font(.caption2.weight(.heavy))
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

                // Factual status text only (Guideline 3.1.3(f) — zero external purchase CTA or prices).
                Text("Plan status and estimated minutes reflect your Bluebox account.")
                    .font(.footnote)
                    .foregroundStyle(BlueboxTheme.creamMuted)
                    .fixedSize(horizontal: false, vertical: true)

                HStack(spacing: 16) {
                    Link("Privacy Policy", destination: BlueboxCloudContract.privacyURL)
                    Text("·").foregroundStyle(BlueboxTheme.creamFaint)
                    Link("Terms", destination: BlueboxCloudContract.termsURL)
                }
                .font(.footnote.weight(.semibold))
                .foregroundStyle(BlueboxTheme.electricBlueGlow)
            }
        }
    }

    #if DEBUG
    private var debugEndpointCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 14) {
                Text("CLOUD API ENDPOINT (DEBUG)")
                    .font(.caption2.weight(.bold))
                    .tracking(0.8)
                    .foregroundStyle(BlueboxTheme.creamFaint)

                TextField(BlueboxAPIClient.defaultBaseURL, text: $baseURLDraft)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .font(.footnote.monospaced())
                    .foregroundStyle(BlueboxTheme.cream)
                    .padding(11)
                    .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .strokeBorder(BlueboxTheme.hairline, lineWidth: 1)
                    }

                HStack(spacing: 10) {
                    Button("Save API URL") {
                        Task {
                            if await store.updateAPIBaseURL(baseURLDraft) {
                                baseURLDraft = store.state.apiBaseURL
                                store.bannerSuccess = "API URL saved: \(store.state.apiBaseURL)"
                            }
                        }
                    }
                    .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))

                    Button("Default") {
                        Task {
                            baseURLDraft = BlueboxAPIClient.defaultBaseURL
                            _ = await store.updateAPIBaseURL(BlueboxAPIClient.defaultBaseURL)
                        }
                    }
                    .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                }
            }
        }
    }
    #endif

    // MARK: - Session Controls & In-App Account Deletion (Guideline 5.1.1(v))

    private var sessionAndDeletionCard: some View {
        BlueboxCard {
            VStack(alignment: .leading, spacing: 12) {
                Button {
                    if !store.state.session.isDemo && !store.state.activeCalls.isEmpty {
                        confirmSignOutDuringCall = true
                    } else {
                        Task { _ = await store.signOut(hangUpActiveFirst: false) }
                    }
                } label: {
                    Label(store.state.session.isDemo ? "Exit Offline Preview" : "Sign Out", systemImage: "rectangle.portrait.and.arrow.right")
                }
                .buttonStyle(BlueboxPrimaryButtonStyle(kind: .obsidianOutline))
                .disabled(store.isBusy)

                if !store.state.session.isDemo {
                    Divider().overlay(BlueboxTheme.hairline)

                    if store.state.session.usesAPIKey {
                        Text("To permanently delete your Bluebox account inside this app, sign out of your API key and sign in with your email address first.")
                            .font(.caption)
                            .foregroundStyle(BlueboxTheme.creamFaint)
                    } else {
                        Button(role: .destructive) {
                            confirmDeleteStep1 = true
                        } label: {
                            Label("Delete Account", systemImage: "trash.fill")
                        }
                        .buttonStyle(BlueboxPrimaryButtonStyle(kind: .hangupRed))
                        .disabled(store.isBusy)
                    }
                }
            }
        }
    }

    private func accountMetric(title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title)
                .font(.caption.weight(.medium))
                .foregroundStyle(BlueboxTheme.creamFaint)
            Text(value)
                .font(.headline.monospaced())
                .foregroundStyle(BlueboxTheme.cream)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(BlueboxTheme.obsidianInput, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}
