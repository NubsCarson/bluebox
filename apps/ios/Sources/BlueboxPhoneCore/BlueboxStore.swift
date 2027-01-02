import Foundation
import Observation

public enum AppTab: Hashable, Sendable {
    case dial
    case live
    case numbers
}

public enum CallRecoveryAction: Equatable, Sendable {
    case managePlanOnline
    case getDedicatedNumber
    case openWebSignIn
}

@MainActor
@Observable
public final class BlueboxStore {
    public var state: MultiCallState
    public var selectedTab: AppTab = .dial
    public var isBusy: Bool = false
    public var isBootstrapping: Bool = false
    public var bannerError: String?
    public var bannerSuccess: String?
    public var recoveryAction: CallRecoveryAction?

    // Email 6-digit code sign-in transient state
    public var pendingEmailCodeId: String?
    public var pendingEmailAddress: String?

    // Phone SMS sign-in transient challenge state (only when `phone_sms_auth == true`)
    public var pendingChallengeId: String?
    public var pendingMaskedPhone: String?
    public var pendingNormalizedPhone: String?

    // Dedicated number / caller ID verification transient state
    public var pendingNumberVerificationId: String?
    public var pendingNumberVerificationE164: String?

    // Deep-link prefill for Dialer
    public var prefillPhone: String?
    public var prefillTask: String?

    // Web authentication URL trigger (auth only — never checkout/purchase, Apple Guideline 3.1.1 compliant)
    public var pendingAuthURL: URL?

    private let transport: any HTTPTransport
    private let tokenStore: any SecureTokenStore
    private var pollTask: Task<Void, Never>?
    private var demoTickTask: Task<Void, Never>?
    private var demoScripts: [String: [(CallTurnSpeaker, String)]] = [:]
    private var demoCounter: Int = 10
    private var hasBootstrapped: Bool = false

    private static let baseURLDefaultsKey = "bluebox.apiBaseURL"
    private static let callerNameDefaultsKey = "bluebox.callerName"

    public init(
        initialState: MultiCallState? = nil,
        transport: any HTTPTransport = URLSessionHTTPTransport(),
        tokenStore: any SecureTokenStore = KeychainTokenStore()
    ) {
        self.transport = transport
        self.tokenStore = tokenStore
        if let initialState {
            self.state = initialState
        } else {
            let savedURL = UserDefaults.standard.string(forKey: Self.baseURLDefaultsKey) ?? BlueboxAPIClient.defaultBaseURL
            let savedCaller = UserDefaults.standard.string(forKey: Self.callerNameDefaultsKey) ?? "Alex"
            self.state = MultiCallState(apiBaseURL: savedURL, callerName: savedCaller)
        }
    }

    private func makeClient(useStoredAPIKey: Bool = true) throws -> BlueboxAPIClient {
        let token = useStoredAPIKey ? tokenStore.loadAPIKey() : nil
        return try BlueboxAPIClient(baseURLString: state.apiBaseURL, bearerToken: token, transport: transport)
    }

    // MARK: - Launch Bootstrap & Foreground Refresh

    /// Checks `GET /v1/health` and automatically restores an existing Keychain API Key or `__Host-bluebox` cookie session.
    public func bootstrapIfNeeded() async {
        guard !hasBootstrapped else { return }
        hasBootstrapped = true
        await bootstrap()
    }

    public func bootstrap() async {
        guard !state.session.isDemo else { return }
        isBootstrapping = true
        defer { isBootstrapping = false }

        await refreshHealth()

        // 1. Try restoring a persisted Keychain API key (`bbx_key_...`)
        if let savedKey = tokenStore.loadAPIKey(), !savedKey.isEmpty {
            do {
                let client = try BlueboxAPIClient(baseURLString: state.apiBaseURL, bearerToken: savedKey, transport: transport)
                if state.capabilities.cloudCalls {
                    let callsRes = try await client.listCalls()
                    let suffix = String(savedKey.suffix(4))
                    MultiCallReducer.reduce(&state, action: .signedInAPIKey(label: "API key ••••\(suffix)"))
                    MultiCallReducer.reduce(&state, action: .syncCalls(open: callsRes.open, summary: callsRes.summary, calls: callsRes.calls))
                    await refreshNumbersAndWallet()
                    await refreshVoices()
                    startLivePolling()
                    return
                } else {
                    let suffix = String(savedKey.suffix(4))
                    MultiCallReducer.reduce(&state, action: .signedInAPIKey(label: "API key ••••\(suffix)"))
                    return
                }
            } catch let apiError as BlueboxAPIError where apiError.refusalCode == "SIGN_IN" {
                tokenStore.deleteAPIKey()
            } catch {
                // Keep key if transient offline/503, let user retry
            }
        }

        // 2. Try restoring an existing `__Host-bluebox` cookie session via `GET /api/cloud/account`
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let account = try await client.fetchAccount()
            MultiCallReducer.reduce(&state, action: .signedInEmail(account))
            await refreshAll()
            startLivePolling()
        } catch {
            // Signed out or offline — stay cleanly on Sign-In screen with zero error banner
        }
    }

    /// Called when the app returns to foreground (e.g., after managing account online).
    public func handleSceneBecameActive() async {
        await refreshHealth()
        guard state.session.isSignedIn, !state.session.isDemo else { return }
        await refreshAll()
    }

    /// Handles `blueboxphone://` deep links (`auth`, `account`, `call`).
    public func handleDeepLink(_ url: URL) async {
        guard url.scheme?.lowercased() == "blueboxphone" else { return }
        let host = (url.host ?? "").lowercased()
        let comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let query = Dictionary(uniqueKeysWithValues: (comps?.queryItems ?? []).compactMap { item in
            item.value.map { (item.name.lowercased(), $0) }
        })

        switch host {
        case "auth":
            if let key = query["key"], !key.isEmpty {
                await signInWithAPIKey(key)
            } else {
                await bootstrap()
            }
        case "account", "numbers":
            selectedTab = .numbers
            await refreshAll()
        case "call":
            if let to = query["to"] { prefillPhone = to }
            if let task = query["task"] { prefillTask = task }
            selectedTab = .dial
        default:
            await handleSceneBecameActive()
        }
    }

    public func refreshHealth() async {
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let health = try await client.fetchHealth()
            MultiCallReducer.reduce(&state, action: .syncHealth(health))
        } catch {
            // Leave prior capabilities intact on transient network failure
        }
    }

    // MARK: - Sign In (Email 6-Digit FIRST, API Key / Web Auth, Optional Phone SMS, Subtle Offline Preview)

    public func updateAPIBaseURL(_ raw: String) {
        MultiCallReducer.reduce(&state, action: .setAPIBaseURL(raw))
        UserDefaults.standard.set(state.apiBaseURL, forKey: Self.baseURLDefaultsKey)
        Task { await refreshHealth() }
    }

    public func updateCallerName(_ raw: String) {
        MultiCallReducer.reduce(&state, action: .setCallerName(raw))
        UserDefaults.standard.set(state.callerName, forKey: Self.callerNameDefaultsKey)
    }

    public func selectVoice(_ voiceId: String) {
        MultiCallReducer.reduce(&state, action: .selectVoice(voiceId))
    }

    public func enterDemoMode() {
        clearBanners()
        let now = Int(Date().timeIntervalSince1970)
        MultiCallReducer.reduce(&state, action: .enterDemoMode(now: now))
        selectedTab = .dial
        bannerSuccess = "Offline preview active"
        startDemoHeartbeat()
    }

    public func signOut() async {
        stopBackgroundTasks()
        clearBanners()
        let wasDemo = state.session.isDemo
        let usedAPIKey = state.session.usesAPIKey
        if !wasDemo {
            if usedAPIKey {
                tokenStore.deleteAPIKey()
            } else if let client = try? makeClient(useStoredAPIKey: false) {
                try? await client.signOutSession()
                client.clearSessionCookies()
            }
        }
        pendingEmailCodeId = nil
        pendingEmailAddress = nil
        pendingChallengeId = nil
        pendingMaskedPhone = nil
        pendingNormalizedPhone = nil
        demoScripts.removeAll()
        MultiCallReducer.reduce(&state, action: .signOut)
    }

    public func requestEmailCode(rawEmail: String) async {
        clearBanners()
        let email = rawEmail.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard email.contains("@"), email.contains(".") else {
            bannerError = "Enter a valid email address."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let res = try await client.startEmailSignIn(email: email)
            pendingEmailCodeId = res.codeId
            pendingEmailAddress = email
            bannerSuccess = "6-digit sign-in code sent to \(email)"
        } catch let error as BlueboxAPIError where error.refusalCode == "ROBOT_CHECK" {
            bannerError = "Browser verification is required for this sign-in. Use Web / Passkey Sign-In or connect an API key below."
            recoveryAction = .openWebSignIn
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func verifyEmailCode(_ rawCode: String, agreed: Bool) async {
        clearBanners()
        let digits = rawCode.filter(\.isNumber)
        guard digits.count == 6 else {
            bannerError = "Enter the 6-digit code from your email."
            return
        }
        guard let codeId = pendingEmailCodeId else {
            bannerError = "Request a sign-in code first."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let account = try await client.verifyEmailSignIn(codeId: codeId, code: digits, agreedVersion: agreed ? 1 : nil)
            tokenStore.deleteAPIKey()
            MultiCallReducer.reduce(&state, action: .signedInEmail(account))
            pendingEmailCodeId = nil
            pendingEmailAddress = nil
            selectedTab = .dial
            bannerSuccess = "Signed in as \(account.email)"
            await refreshHealth()
            await refreshAll()
            startLivePolling()
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func resetEmailChallenge() {
        pendingEmailCodeId = nil
        pendingEmailAddress = nil
        clearBanners()
    }

    public func signInWithAPIKey(_ rawKey: String) async {
        clearBanners()
        let trimmed = rawKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 12 else {
            bannerError = "Paste your full Bluebox API key (starts with bbx_key_)."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try BlueboxAPIClient(baseURLString: state.apiBaseURL, bearerToken: trimmed, transport: transport)
            await refreshHealth()
            if state.capabilities.cloudCalls {
                let callsRes = try await client.listCalls()
                tokenStore.saveAPIKey(trimmed)
                let suffix = String(trimmed.suffix(4))
                MultiCallReducer.reduce(&state, action: .signedInAPIKey(label: "API key ••••\(suffix)"))
                MultiCallReducer.reduce(&state, action: .syncCalls(open: callsRes.open, summary: callsRes.summary, calls: callsRes.calls))
                selectedTab = .dial
                bannerSuccess = "Connected with API key (••••\(suffix))"
                await refreshNumbersAndWallet()
                await refreshVoices()
                startLivePolling()
            } else {
                tokenStore.saveAPIKey(trimmed)
                let suffix = String(trimmed.suffix(4))
                MultiCallReducer.reduce(&state, action: .signedInAPIKey(label: "API key ••••\(suffix)"))
                selectedTab = .dial
                bannerSuccess = "Connected with API key (••••\(suffix))"
            }
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func requestPhoneCode(rawPhone: String) async {
        clearBanners()
        guard let normalized = PhoneNumberNormalizer.normalizeUS(rawPhone) else {
            bannerError = PhoneNumberNormalizer.validationMessage(for: rawPhone) ?? "Enter a valid US phone number."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let response = try await client.startPhoneSignIn(phone: normalized)
            pendingChallengeId = response.challengeId
            pendingMaskedPhone = response.phoneMasked
            pendingNormalizedPhone = normalized
            bannerSuccess = "6-digit SMS code sent to \(response.phoneMasked)"
        } catch let error as BlueboxAPIError where error.refusalCode == "ROBOT_CHECK" {
            bannerError = "Phone sign-in requires browser verification. Use Email or Web Sign-In."
            recoveryAction = .openWebSignIn
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func verifyPhoneCode(_ rawCode: String) async {
        clearBanners()
        let digits = rawCode.filter(\.isNumber)
        guard digits.count == 6 else {
            bannerError = "Enter the 6-digit SMS code."
            return
        }
        guard let challengeId = pendingChallengeId else {
            bannerError = "Request a verification code first."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let verified = try await client.verifyPhoneSignIn(challengeId: challengeId, code: digits)
            tokenStore.deleteAPIKey()
            MultiCallReducer.reduce(&state, action: .signedInLive(verified, verifiedE164: pendingNormalizedPhone))
            pendingChallengeId = nil
            pendingMaskedPhone = nil
            pendingNormalizedPhone = nil
            selectedTab = .dial
            bannerSuccess = verified.verifiedCallerIdReady
                ? "Signed in · Verified Caller ID (\(verified.verifiedCallerId)) ready"
                : "Signed in to Bluebox Cloud Phone"
            await refreshHealth()
            await refreshAll()
            startLivePolling()
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func resetPhoneChallenge() {
        pendingChallengeId = nil
        pendingMaskedPhone = nil
        pendingNormalizedPhone = nil
        clearBanners()
    }

    /// Opens the Bluebox web sign-in page for Passkey / Turnstile authentication only (no checkout/pricing).
    public var webSignInURL: URL? {
        let base = BlueboxAPIClient.sanitizeBaseURLString(state.apiBaseURL)
        return URL(string: "\(base)/sign-in")
    }

    // MARK: - Composer & Dialing (Truthful: 1 active call at a time, US only)

    @discardableResult
    public func setTarget(rawPhone: String, label: String) -> Bool {
        clearBanners()
        guard let e164 = PhoneNumberNormalizer.normalizeUS(rawPhone) else {
            bannerError = PhoneNumberNormalizer.validationMessage(for: rawPhone) ?? "Invalid US phone number."
            return false
        }
        let target = QueuedCallTarget(label: label.trimmingCharacters(in: .whitespacesAndNewlines), e164: e164)
        MultiCallReducer.reduce(&state, action: .enqueueTarget(target))
        return true
    }

    public func removeTarget(id: String) {
        MultiCallReducer.reduce(&state, action: .removeQueuedTarget(id: id))
    }

    public func applyPreset(_ preset: CallPreset) -> (phone: String, label: String, task: String) {
        clearBanners()
        MultiCallReducer.reduce(&state, action: .replaceQueuedTargets(preset.targets))
        if state.availableVoices.contains(where: { $0.id == preset.recommendedVoiceId }) {
            MultiCallReducer.reduce(&state, action: .selectVoice(preset.recommendedVoiceId))
        }
        let first = preset.targets.first
        return (
            phone: first.map { PhoneNumberNormalizer.formatDisplay($0.e164) } ?? "",
            label: first?.label ?? "",
            task: preset.task
        )
    }

    /// Places a single outbound Cloud Phone call (`POST /api/cloud/calls` or `/v1/calls`).
    public func placeCall(
        rawPhone: String,
        label: String,
        task: String
    ) async -> Bool {
        clearBanners()
        let trimmedTask = task.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedTask.isEmpty else {
            bannerError = "Tell Bluebox what to say or ask."
            return false
        }

        let target: QueuedCallTarget
        let trimmedPhone = rawPhone.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedPhone.isEmpty {
            guard let e164 = PhoneNumberNormalizer.normalizeUS(trimmedPhone) else {
                bannerError = PhoneNumberNormalizer.validationMessage(for: trimmedPhone) ?? "Invalid US phone number."
                return false
            }
            target = QueuedCallTarget(label: label.trimmingCharacters(in: .whitespacesAndNewlines), e164: e164)
        } else if let queued = state.queuedTargets.first {
            target = queued
        } else {
            bannerError = "Enter a valid 10-digit US phone number to call."
            return false
        }

        if !state.activeCalls.isEmpty {
            bannerError = "Bluebox places 1 call at a time. Hang up or wait for your active call to finish."
            selectedTab = .live
            return false
        }

        isBusy = true
        defer { isBusy = false }

        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
            let fromNumber = state.activeOutboundCallerId ?? "+14155550120"
            let caller = state.callerName.isEmpty ? "Alex" : state.callerName
            let opening = BlueboxCallPolicy.openingLine(direction: .outbound, callerName: caller)
            demoCounter += 1
            let callId = "call_demo_\(demoCounter)"
            let record = CloudCallRecord(
                id: callId,
                accountId: "acc_demo_bluebox",
                direction: .outbound,
                carrier: .telnyx,
                fromNumber: fromNumber,
                toNumber: target.e164,
                callerName: caller,
                task: trimmedTask,
                voice: state.selectedVoiceId,
                status: .ringing,
                carrierCallId: "tnx_demo_\(demoCounter)",
                reservedMicros: 900_000,
                chargedMicros: 0,
                seconds: 0,
                maxSeconds: 600,
                day: now / 86_400,
                broke: false,
                ending: false,
                result: "",
                createdAt: now,
                endedAt: nil,
                turns: [],
                targetLabel: target.displayName
            )
            MultiCallReducer.reduce(&state, action: .upsertCall(record))
            demoScripts[callId] = buildDemoScript(for: target, opening: opening, task: trimmedTask)
            MultiCallReducer.reduce(&state, action: .clearQueuedTargets)
            selectedTab = .live
            bannerSuccess = "Preview dialing \(target.displayName)…"
            startDemoHeartbeat()
            return true
        }

        // Live mode
        do {
            let client = try makeClient()
            let caller = state.callerName.trimmingCharacters(in: .whitespacesAndNewlines)
            let fromNumber = state.activeOutboundCallerId
            let voice = state.availableVoices.contains(where: { $0.id == state.selectedVoiceId })
                ? state.selectedVoiceId
                : (state.availableVoices.first?.id ?? "ready_skylar")
            let now = Int(Date().timeIntervalSince1970)

            let res = try await client.startOutboundCall(
                StartOutboundCallRequest(
                    to: target.e164,
                    task: trimmedTask,
                    callerName: caller,
                    from: fromNumber,
                    voice: voice
                )
            )
            let record = CloudCallRecord(
                id: res.callId,
                accountId: "",
                direction: .outbound,
                carrier: res.carrier,
                fromNumber: res.fromNumber,
                toNumber: res.toNumber,
                callerName: caller,
                task: trimmedTask,
                voice: voice,
                status: .ringing,
                carrierCallId: res.carrierCallId,
                reservedMicros: 900_000,
                createdAt: now,
                targetLabel: target.displayName
            )
            MultiCallReducer.reduce(&state, action: .upsertCall(record))
            MultiCallReducer.reduce(&state, action: .clearQueuedTargets)
            selectedTab = .live
            bannerSuccess = "Call placed via Bluebox Cloud Phone."
            await refreshCalls()
            return true
        } catch let error as BlueboxAPIError {
            bannerError = error.localizedDescription
            switch error.refusalCode {
            case "NO_PLAN", "NO_MONEY":
                recoveryAction = .managePlanOnline
            case "CALLER_ID_REQUIRED":
                recoveryAction = .getDedicatedNumber
            default:
                break
            }
            return false
        } catch {
            bannerError = error.localizedDescription
            return false
        }
    }

    // MARK: - Live Call Actions (Hang Up, DTMF, Demo Inbound)

    public func hangUp(callId: String) async {
        clearBanners()
        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
            let secs = state.calls.first(where: { $0.id == callId })?.seconds ?? 0
            demoScripts.removeValue(forKey: callId)
            MultiCallReducer.reduce(
                &state,
                action: .settleCallEnded(
                    callId: callId,
                    seconds: secs,
                    result: "You ended the call.",
                    failed: false,
                    endedAt: now
                )
            )
            return
        }

        MultiCallReducer.reduce(&state, action: .markCallEnding(callId: callId))
        do {
            let client = try makeClient()
            _ = try await client.endCall(callId: callId)
            await refreshCalls()
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func hangUpAll() async {
        clearBanners()
        let activeIds = state.activeCalls.map(\.id)
        guard !activeIds.isEmpty else { return }

        if state.session.isDemo {
            demoScripts.removeAll()
            MultiCallReducer.reduce(&state, action: .hangUpAllActive(endedAt: Int(Date().timeIntervalSince1970)))
            bannerSuccess = "Ended active call."
            return
        }

        do {
            let client = try makeClient()
            for id in activeIds {
                _ = try? await client.endCall(callId: id)
            }
            await refreshCalls()
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func sendDTMF(callId: String, digits: String) async {
        clearBanners()
        if state.session.isDemo {
            MultiCallReducer.reduce(&state, action: .sendDTMF(callId: callId, digits: digits))
            return
        }
        do {
            let client = try makeClient()
            _ = try await client.sendDTMF(callId: callId, digits: digits)
            MultiCallReducer.reduce(&state, action: .sendDTMF(callId: callId, digits: digits))
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func simulateInboundDemoCall() {
        guard state.session.isDemo else { return }
        clearBanners()
        if !state.activeCalls.isEmpty {
            MultiCallReducer.reduce(&state, action: .hangUpAllActive(endedAt: Int(Date().timeIntervalSince1970)))
        }
        let dedicated = state.dedicatedBlueboxNumber?.e164 ?? "+14155550120"
        let caller = state.callerName.isEmpty ? "Alex" : state.callerName
        let now = Int(Date().timeIntervalSince1970)
        demoCounter += 1
        let callId = "call_demo_in_\(demoCounter)"
        let opening = BlueboxCallPolicy.openingLine(direction: .inbound, callerName: caller)
        let incomingCallers: [(String, String, String)] = [
            ("Dr. Patel's Office", "+14155550134", "Calling to confirm your 2 PM appointment tomorrow."),
            ("SF Auto Repair", "+14155550192", "Your car is ready for pickup whenever you're free today."),
            ("Mission Delivery", "+16505550171", "I'm five minutes out with your package."),
        ]
        let pick = incomingCallers[demoCounter % incomingCallers.count]

        let inbound = CloudCallRecord(
            id: callId,
            accountId: "acc_demo_bluebox",
            direction: .inbound,
            carrier: .telnyx,
            fromNumber: pick.1,
            toNumber: dedicated,
            callerName: caller,
            task: "Answer this missed call, find out who is calling and why, and offer a callback.",
            voice: state.selectedVoiceId,
            status: .talking,
            carrierCallId: "tnx_in_\(demoCounter)",
            reservedMicros: 270_000,
            seconds: 2,
            maxSeconds: 180,
            day: now / 86_400,
            createdAt: now,
            turns: [
                CallTurn(who: .bluebox, words: opening),
            ],
            targetLabel: "\(pick.0) (Inbound)"
        )
        MultiCallReducer.reduce(&state, action: .upsertCall(inbound))
        demoScripts[callId] = [
            (.them, pick.2),
            (.bluebox, "Got it, I'll pass that along to \(caller) right away. Should they call you back at this number?"),
            (.them, "Yes please, this number works great. Thanks!"),
        ]
        selectedTab = .live
        startDemoHeartbeat()
    }

    // MARK: - Numbers & Dedicated Line Activation (uses existing funded account balance)

    public func toggleDedicatedNumber(enabled: Bool, areaCode: String? = nil) async {
        clearBanners()
        isBusy = true
        defer { isBusy = false }

        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
            if enabled {
                if state.dedicatedBlueboxNumber != nil { return }
                let area = (areaCode?.count == 3 && areaCode?.allSatisfy(\.isNumber) == true) ? areaCode! : "415"
                let dedicated = AccountPhoneNumber(
                    id: "num_demo_dedicated_\(now)",
                    accountId: "acc_demo_bluebox",
                    e164: "+1\(area)5550120",
                    kind: .dedicatedBluebox,
                    carrier: .telnyx,
                    carrierNumberId: "tnx_demo_\(area)",
                    monthlyCents: 100,
                    status: .active,
                    inboundEnabled: true,
                    outboundEnabled: true,
                    isDefault: true,
                    verifiedAt: now,
                    createdAt: now
                )
                MultiCallReducer.reduce(&state, action: .addNumber(dedicated))
                bannerSuccess = "Dedicated Bluebox line \(PhoneNumberNormalizer.formatDisplay(dedicated.e164)) active."
            } else if let existing = state.dedicatedBlueboxNumber {
                MultiCallReducer.reduce(&state, action: .removeNumber(id: existing.id))
                bannerSuccess = "Dedicated Bluebox number released."
            }
            return
        }

        do {
            let client = try makeClient()
            if enabled {
                let cleanArea = areaCode?.trimmingCharacters(in: .whitespacesAndNewlines)
                let validArea = (cleanArea?.count == 3 && cleanArea?.allSatisfy(\.isNumber) == true) ? cleanArea : nil
                let res = try await client.provisionDedicatedNumber(areaCode: validArea)
                MultiCallReducer.reduce(&state, action: .addNumber(res.number))
                bannerSuccess = "Dedicated line \(PhoneNumberNormalizer.formatDisplay(res.number.e164)) active."
            } else if let existing = state.dedicatedBlueboxNumber {
                _ = try await client.releaseNumber(numberId: existing.id)
                MultiCallReducer.reduce(&state, action: .removeNumber(id: existing.id))
                bannerSuccess = "Dedicated Bluebox line released."
            }
        } catch let error as BlueboxAPIError {
            bannerError = error.localizedDescription
            if error.refusalCode == "NO_PLAN" || error.refusalCode == "NO_MONEY" {
                recoveryAction = .managePlanOnline
            }
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func startAdditionalCallerIdVerification(rawNumber: String, channel: String = "sms") async {
        clearBanners()
        guard let e164 = PhoneNumberNormalizer.normalizeUS(rawNumber) else {
            bannerError = PhoneNumberNormalizer.validationMessage(for: rawNumber) ?? "Invalid US phone number."
            return
        }
        if state.session.isDemo {
            pendingNumberVerificationId = "ver_demo_1"
            pendingNumberVerificationE164 = e164
            bannerSuccess = "Preview verification code sent to \(PhoneNumberNormalizer.formatDisplay(e164)) (enter any 6 digits)"
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient()
            let res = try await client.startCallerIdVerification(number: e164, channel: channel)
            pendingNumberVerificationId = res.verificationId
            pendingNumberVerificationE164 = res.e164
            bannerSuccess = "Verification code sent to \(PhoneNumberNormalizer.formatDisplay(res.e164))"
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func confirmAdditionalCallerId(code: String) async {
        clearBanners()
        let digits = code.filter(\.isNumber)
        guard digits.count == 6, let verificationId = pendingNumberVerificationId else {
            bannerError = "Enter the 6-digit verification code."
            return
        }
        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
            let e164 = pendingNumberVerificationE164 ?? "+14155550199"
            let num = AccountPhoneNumber(
                id: "num_demo_extra_\(now)",
                accountId: "acc_demo_bluebox",
                e164: e164,
                kind: .verifiedCallerId,
                carrier: .telnyx,
                monthlyCents: 0,
                status: .active,
                inboundEnabled: false,
                outboundEnabled: true,
                isDefault: false,
                verifiedAt: now,
                createdAt: now
            )
            MultiCallReducer.reduce(&state, action: .addNumber(num))
            pendingNumberVerificationId = nil
            pendingNumberVerificationE164 = nil
            bannerSuccess = "Verified Caller ID added: \(PhoneNumberNormalizer.formatDisplay(e164))"
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient()
            let res = try await client.confirmCallerIdVerification(verificationId: verificationId, code: digits)
            MultiCallReducer.reduce(&state, action: .addNumber(res.number))
            pendingNumberVerificationId = nil
            pendingNumberVerificationE164 = nil
            bannerSuccess = "Verified Caller ID added: \(PhoneNumberNormalizer.formatDisplay(res.number.e164))"
        } catch {
            bannerError = error.localizedDescription
        }
    }

    // MARK: - Refresh & Polling

    public func refreshAll() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        await refreshCalls()
        await refreshNumbersAndWallet()
        await refreshVoices()
    }

    public func refreshCalls() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        do {
            let client = try makeClient()
            let res = try await client.listCalls()
            MultiCallReducer.reduce(&state, action: .syncCalls(open: res.open, summary: res.summary, calls: res.calls))
        } catch let error as BlueboxAPIError where error.refusalCode == "NOT_OPEN" {
            MultiCallReducer.reduce(&state, action: .syncCalls(open: false, summary: state.summary, calls: state.calls))
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func refreshNumbersAndWallet() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        do {
            let client = try makeClient()
            if state.capabilities.cloudCalls {
                do {
                    let nums = try await client.listNumbers()
                    MultiCallReducer.reduce(&state, action: .syncNumbers(nums.numbers))
                } catch let error as BlueboxAPIError where error.refusalCode == "NOT_OPEN" {
                    // Cloud calls closed
                }
            }
            if !state.session.usesAPIKey {
                let wallet = try await client.fetchWallet()
                MultiCallReducer.reduce(&state, action: .syncWallet(wallet))
            }
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func refreshVoices() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        do {
            let client = try makeClient()
            let voicesView = try await client.fetchVoices()
            let options = voicesView.toVoiceOptions()
            MultiCallReducer.reduce(&state, action: .syncVoices(options, defaultVoiceId: voicesView.speaksUnasked))
        } catch {
            // Keep official ready voices catalog silently
        }
    }

    public func clearBanners() {
        bannerError = nil
        bannerSuccess = nil
        recoveryAction = nil
    }

    // MARK: - Background Heartbeats

    private func startLivePolling() {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(2.5))
                guard let self, !Task.isCancelled else { break }
                if self.state.session.isSignedIn && !self.state.session.isDemo && self.state.isCloudCallsAvailable {
                    await self.refreshCalls()
                }
            }
        }
    }

    private func startDemoHeartbeat() {
        demoTickTask?.cancel()
        demoTickTask = Task { [weak self] in
            var tick = 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                guard let self, !Task.isCancelled, self.state.session.isDemo else { break }
                tick += 1
                self.advanceDemoCalls(tick: tick)
            }
        }
    }

    private func advanceDemoCalls(tick: Int) {
        let activeCalls = state.activeCalls
        guard !activeCalls.isEmpty else { return }

        for call in activeCalls {
            let nextSeconds = call.seconds + 1
            let nextStatus: CloudCallStatus = (call.status == .ringing && nextSeconds >= 2) ? .talking : call.status
            MultiCallReducer.reduce(
                &state,
                action: .updateCallStatus(callId: call.id, status: nextStatus, seconds: nextSeconds, result: nil)
            )
            if tick % 3 == 0, nextStatus == .talking, var script = demoScripts[call.id], !script.isEmpty {
                let nextTurn = script.removeFirst()
                demoScripts[call.id] = script
                MultiCallReducer.reduce(
                    &state,
                    action: .appendTurn(callId: call.id, turn: CallTurn(who: nextTurn.0, words: nextTurn.1))
                )
            }
        }
    }

    private func buildDemoScript(
        for target: QueuedCallTarget,
        opening: String,
        task: String
    ) -> [(CallTurnSpeaker, String)] {
        [
            (.them, "\(target.displayName), this is Jordan speaking."),
            (.bluebox, "\(opening) \(task)"),
            (.them, "Sure thing — give me one second to check our schedule for today."),
            (.them, "We have an opening at 2:30 PM today."),
            (.bluebox, "That's super helpful, thank you! I'll check with \(state.callerName.isEmpty ? "them" : state.callerName) and call right back if they want that slot."),
        ]
    }

    private func stopBackgroundTasks() {
        pollTask?.cancel()
        pollTask = nil
        demoTickTask?.cancel()
        demoTickTask = nil
    }
}
