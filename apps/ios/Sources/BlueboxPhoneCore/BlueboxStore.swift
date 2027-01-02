import Foundation
import Observation

public enum AppTab: Hashable, Sendable {
    case dial
    case live
    case numbers
}

public enum CallRecoveryAction: Equatable, Sendable {
    case getDedicatedNumber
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
    /// Quiet non-modal connection status shown during transient poll drops and auto-cleared on next good refresh.
    public var connectionIssue: String?
    /// True when stored credentials exist locally but startup restoration failed due to no network.
    public var offlineRestoreAvailable: Bool = false

    // Email 8-character code sign-in transient state (`ABCD-2345`, `agreed: 2`)
    public var pendingEmailCodeId: String?
    public var pendingEmailAddress: String?
    /// Set after server returns `MUST_AGREE` so user can tick the unticked 18+/Terms box without re-requesting a code.
    public var pendingEmailCodeForAgreement: String?
    public var needsTermsAgreement: Bool = false
    /// When the server enables Cloudflare Turnstile (`offer.robotCheck`), holds the site key + email awaiting human completion.
    public var pendingTurnstileSiteKey: String?
    public var pendingTurnstileEmail: String?

    // Phone SMS sign-in transient challenge state (only when `phone_sms_auth == true`)
    public var pendingChallengeId: String?
    public var pendingMaskedPhone: String?
    public var pendingNormalizedPhone: String?

    // Dedicated number / caller ID verification transient state
    public var pendingNumberVerificationId: String?
    public var pendingNumberVerificationE164: String?

    // Deep-link prefill for Dialer (never auto-dials, never imports keys)
    public var prefillPhone: String?
    public var prefillTask: String?

    // Apple Guideline 5.1.2(i): explicit third-party AI & carrier consent before first live call
    public var hasAcceptedThirdPartyAIConsent: Bool
    public var needsThirdPartyAIConsentPrompt: Bool = false

    // Live call duration tracking & retryable hang-up state
    private var liveTalkingStartedAt: [String: Date] = [:]
    private var hangUpRequestedAt: [String: Date] = [:]
    private var hangUpFailedCallIds: Set<String> = []

    private let transport: any HTTPTransport
    private let tokenStore: any SecureTokenStore
    private let defaults: UserDefaults
    private var pollTask: Task<Void, Never>?
    private var demoTickTask: Task<Void, Never>?
    private var demoScripts: [String: [(CallTurnSpeaker, String)]] = [:]
    private var demoCounter: Int = 10
    private var hasBootstrapped: Bool = false
    private var sessionGeneration: Int = 0

    private static let baseURLDefaultsKey = "bluebox.apiBaseURL"
    private static let callerNameDefaultsKey = "bluebox.callerName"
    private static let thirdPartyAIConsentKey = "bluebox.thirdPartyAIConsentV1"

    public init(
        initialState: MultiCallState? = nil,
        transport: any HTTPTransport = URLSessionHTTPTransport(),
        tokenStore: any SecureTokenStore = KeychainTokenStore(),
        defaults: UserDefaults = .standard
    ) {
        self.transport = transport
        self.tokenStore = tokenStore
        self.defaults = defaults
        tokenStore.clearOnFreshInstallIfNeeded()
        self.hasAcceptedThirdPartyAIConsent = defaults.bool(forKey: Self.thirdPartyAIConsentKey)

        if let initialState {
            self.state = initialState
        } else {
            #if DEBUG
            let savedURL = defaults.string(forKey: Self.baseURLDefaultsKey) ?? BlueboxAPIClient.defaultBaseURL
            #else
            let savedURL = BlueboxAPIClient.defaultBaseURL
            #endif
            let savedCaller = defaults.string(forKey: Self.callerNameDefaultsKey) ?? ""
            self.state = MultiCallState(apiBaseURL: savedURL, callerName: savedCaller)
        }
    }

    private func makeClient(useStoredAPIKey: Bool = true) throws -> BlueboxAPIClient {
        let token = useStoredAPIKey ? tokenStore.loadAPIKey() : nil
        return try BlueboxAPIClient(baseURLString: state.apiBaseURL, bearerToken: token, transport: transport)
    }

    // MARK: - Third-Party AI Consent (`Guideline 5.1.2(i)`)

    public func acceptThirdPartyAIConsent() {
        hasAcceptedThirdPartyAIConsent = true
        needsThirdPartyAIConsentPrompt = false
        defaults.set(true, forKey: Self.thirdPartyAIConsentKey)
    }

    // MARK: - Launch Bootstrap & Foreground Refresh

    /// Checks `GET /v1/health` + `GET /api/cloud/offer` and restores an existing Keychain API Key or session cookie.
    public func bootstrapIfNeeded() async {
        guard !hasBootstrapped else { return }
        hasBootstrapped = true
        await bootstrap()
    }

    public func bootstrap() async {
        guard !state.session.isDemo else { return }
        isBootstrapping = true
        offlineRestoreAvailable = false
        defer { isBootstrapping = false }

        await refreshHealthAndOffer()

        // 1. Try restoring a persisted Keychain API key (`bbx_key_...`)
        if let savedKey = tokenStore.loadAPIKey(), !savedKey.isEmpty {
            let validation = await validateAPIKey(savedKey)
            switch validation {
            case .valid:
                let suffix = String(savedKey.suffix(4))
                sessionGeneration += 1
                MultiCallReducer.reduce(&state, action: .signedInAPIKey(label: "API key ••••\(suffix)"))
                await refreshAll()
                startLivePolling()
                return
            case .invalid:
                tokenStore.deleteAPIKey()
            case .transientOffline:
                offlineRestoreAvailable = true
                return
            }
        }

        // 2. Try restoring an existing session cookie via `GET /api/cloud/account`
        let clientHasCookie = (try? makeClient(useStoredAPIKey: false).hasSessionCookie()) ?? false
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let account = try await client.fetchAccount()
            sessionGeneration += 1
            MultiCallReducer.reduce(&state, action: .signedInEmail(account))
            await refreshAll()
            startLivePolling()
        } catch let error as BlueboxAPIError where error.isAuthFailure {
            if let client = try? makeClient(useStoredAPIKey: false) {
                client.clearSessionCookies()
            }
        } catch let error as BlueboxAPIError where error.isCancellation {
            // Ignore cancellation
        } catch {
            if clientHasCookie {
                offlineRestoreAvailable = true
            }
        }
    }

    /// Called when the app returns to foreground (retries offline restore or refreshes active session).
    public func handleSceneBecameActive() async {
        await refreshHealthAndOffer()
        guard !state.session.isDemo else { return }
        if !state.session.isSignedIn {
            if offlineRestoreAvailable || tokenStore.loadAPIKey() != nil || ((try? makeClient(useStoredAPIKey: false).hasSessionCookie()) ?? false) {
                await bootstrap()
            }
            return
        }
        await refreshAll()
    }

    /// Handles safe `blueboxphone://` deep links (`account`, `numbers`, `call`).
    /// Never imports API keys or switches accounts via URL, and safely handles duplicate query keys.
    public func handleDeepLink(_ url: URL) async {
        guard url.scheme?.lowercased() == "blueboxphone" else { return }
        let host = (url.host ?? "").lowercased()
        let comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let query = Dictionary(
            (comps?.queryItems ?? []).compactMap { item in
                item.value.map { (item.name.lowercased(), $0) }
            },
            uniquingKeysWith: { first, _ in first }
        )

        switch host {
        case "account", "numbers":
            if state.session.isSignedIn {
                selectedTab = .numbers
                await refreshAll()
            }
        case "call":
            if let to = query["to"] { prefillPhone = to }
            if let task = query["task"] {
                prefillTask = String(task.prefix(BlueboxCloudContract.maxTaskLetters))
            }
            if state.session.isSignedIn {
                selectedTab = .dial
            }
        default:
            // Ignore unknown hosts (including legacy `auth?key=...` links) to prevent account takeover.
            break
        }
    }

    public func refreshHealthAndOffer() async {
        await refreshHealth()
        await refreshOffer()
    }

    public func refreshHealth() async {
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let health = try await client.fetchHealth()
            MultiCallReducer.reduce(&state, action: .syncHealth(health))
        } catch {
            // Preserve prior capabilities on transient network error
        }
    }

    public func refreshOffer() async {
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let offer = try await client.fetchOffer()
            MultiCallReducer.reduce(&state, action: .syncOffer(offer))
        } catch {
            // Preserve prior offer state on transient network error
        }
    }

    // MARK: - Sign In (Email 8-Char Code FIRST, API Key, Optional Phone SMS, Subtle Offline Preview)

    /// Updates the API endpoint (DEBUG builds only). Validates URL and signs out before switching hosts so keys never leak.
    @discardableResult
    public func updateAPIBaseURL(_ raw: String) async -> Bool {
        let sanitized = BlueboxAPIClient.sanitizeBaseURLString(raw)
        guard (try? BlueboxAPIClient(baseURLString: sanitized, transport: transport)) != nil else {
            bannerError = "Enter a valid https:// server URL."
            return false
        }
        if sanitized != state.apiBaseURL && state.session.isSignedIn && !state.session.isDemo {
            await signOut(hangUpActiveFirst: false)
        }
        MultiCallReducer.reduce(&state, action: .setAPIBaseURL(sanitized))
        defaults.set(state.apiBaseURL, forKey: Self.baseURLDefaultsKey)
        await refreshHealthAndOffer()
        return true
    }

    public func updateCallerName(_ raw: String) {
        MultiCallReducer.reduce(&state, action: .setCallerName(raw))
        if !state.session.isDemo {
            defaults.set(state.callerName, forKey: Self.callerNameDefaultsKey)
        }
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

    /// Signs out cleanly, optionally hanging up any active call first.
    /// Always clears BOTH stored Keychain key AND server session cookies to leave zero stale session behind.
    @discardableResult
    public func signOut(hangUpActiveFirst: Bool = false) async -> Bool {
        clearBanners()
        let wasDemo = state.session.isDemo

        if !wasDemo && hangUpActiveFirst && !state.activeCalls.isEmpty {
            let activeIds = state.activeCalls.map(\.id)
            do {
                let client = try makeClient()
                for id in activeIds {
                    _ = try await client.endCall(callId: id)
                }
            } catch {
                bannerError = "Could not end your active call before signing out: \(error.localizedDescription)"
                return false
            }
        }

        stopBackgroundTasks()
        sessionGeneration += 1

        if !wasDemo {
            tokenStore.deleteAPIKey()
            if let client = try? makeClient(useStoredAPIKey: false) {
                try? await client.signOutSession()
                client.clearSessionCookies()
            }
        }

        resetLocalSessionTransientState()
        MultiCallReducer.reduce(&state, action: .signOut)
        return true
    }

    /// Permanently deletes the signed-in account (`DELETE /api/cloud/account`, Apple Guideline 5.1.1(v)).
    @discardableResult
    public func deleteAccount() async -> Bool {
        clearBanners()
        guard !state.session.isDemo else {
            await signOut(hangUpActiveFirst: false)
            return true
        }
        guard !state.session.usesAPIKey else {
            bannerError = "To permanently delete your account inside the app, sign out of your API key and sign in with your email address first."
            return false
        }

        isBusy = true
        defer { isBusy = false }

        do {
            let client = try makeClient(useStoredAPIKey: false)
            try await client.deleteAccount()
            stopBackgroundTasks()
            sessionGeneration += 1
            tokenStore.deleteAPIKey()
            client.clearSessionCookies()
            hasAcceptedThirdPartyAIConsent = false
            defaults.removeObject(forKey: Self.thirdPartyAIConsentKey)
            defaults.removeObject(forKey: Self.callerNameDefaultsKey)
            resetLocalSessionTransientState()
            MultiCallReducer.reduce(&state, action: .signOut)
            bannerSuccess = "Your Bluebox account has been permanently deleted."
            return true
        } catch let error as BlueboxAPIError {
            if handleAuthFailureIfNeeded(error) { return false }
            bannerError = error.localizedDescription
            return false
        } catch {
            bannerError = error.localizedDescription
            return false
        }
    }

    private func resetLocalSessionTransientState() {
        pendingEmailCodeId = nil
        pendingEmailAddress = nil
        pendingEmailCodeForAgreement = nil
        needsTermsAgreement = false
        pendingTurnstileSiteKey = nil
        pendingTurnstileEmail = nil
        pendingChallengeId = nil
        pendingMaskedPhone = nil
        pendingNormalizedPhone = nil
        pendingNumberVerificationId = nil
        pendingNumberVerificationE164 = nil
        offlineRestoreAvailable = false
        connectionIssue = nil
        liveTalkingStartedAt.removeAll()
        hangUpRequestedAt.removeAll()
        hangUpFailedCallIds.removeAll()
        demoScripts.removeAll()
    }

    public func requestEmailCode(rawEmail: String, robotCheckToken: String? = nil) async {
        clearBanners()
        let email = rawEmail.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard email.contains("@"), email.contains(".") else {
            bannerError = "Enter a valid email address."
            return
        }

        // If the server requires a Turnstile robot check and we don't have a human-completed token yet, open the sheet.
        if robotCheckToken == nil, let siteKey = state.offer.robotCheck, !siteKey.isEmpty {
            pendingTurnstileEmail = email
            pendingTurnstileSiteKey = siteKey
            return
        }

        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient(useStoredAPIKey: false)
            let res = try await client.startEmailSignIn(email: email, robotCheck: robotCheckToken)
            pendingTurnstileSiteKey = nil
            pendingTurnstileEmail = nil

            switch res.mailGoesTo {
            case .nobody:
                bannerError = "Sign-in emails are paused right now. Please try again later."
                return
            case .peopleWithAnAccount:
                pendingEmailCodeId = res.codeId
                pendingEmailAddress = email
                pendingEmailCodeForAgreement = nil
                needsTermsAgreement = false
                bannerSuccess = "If this email already has a Bluebox account, a sign-in code is on its way."
            case .everybody, .unknown:
                pendingEmailCodeId = res.codeId
                pendingEmailAddress = email
                pendingEmailCodeForAgreement = nil
                needsTermsAgreement = false
                if state.offerLoaded && !state.offer.signupsOpen {
                    bannerSuccess = "If this email already has a Bluebox account, a sign-in code is on its way."
                } else {
                    bannerSuccess = "If this address can sign in, a code is on its way."
                }
            }
        } catch let error as BlueboxAPIError where error.refusalCode == "ROBOT_CHECK" {
            await refreshOffer()
            if let siteKey = state.offer.robotCheck, !siteKey.isEmpty {
                pendingTurnstileEmail = email
                pendingTurnstileSiteKey = siteKey
            } else {
                bannerError = "Verification check is required right now. You can also sign in using an API key."
            }
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func verifyEmailCode(_ rawCode: String, agreed: Bool = false) async {
        clearBanners()
        guard let normalizedCode = EmailSignInCodeFormatter.normalize(rawCode) else {
            bannerError = "Enter the 8-character code from your email (like ABCD-2345)."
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
            let agreedVersion = agreed ? BlueboxCloudContract.cloudWordsVersion : nil
            let account = try await client.verifyEmailSignIn(codeId: codeId, code: normalizedCode, agreedVersion: agreedVersion)
            tokenStore.deleteAPIKey()
            sessionGeneration += 1
            MultiCallReducer.reduce(&state, action: .signedInEmail(account))
            pendingEmailCodeId = nil
            pendingEmailAddress = nil
            pendingEmailCodeForAgreement = nil
            needsTermsAgreement = false
            selectedTab = .dial
            bannerSuccess = "Signed in as \(account.email)"
            await refreshHealthAndOffer()
            await refreshAll()
            startLivePolling()
        } catch let error as BlueboxAPIError where error.refusalCode == "MUST_AGREE" {
            // Keep `pendingEmailCodeId` valid (server rolled back tries) and prompt explicit unticked consent!
            pendingEmailCodeForAgreement = normalizedCode
            needsTermsAgreement = true
        } catch {
            bannerError = error.localizedDescription
        }
    }

    /// Completes sign-in after the user explicitly ticks the 18+ / Terms & Privacy checkbox on the `MUST_AGREE` step.
    public func confirmTermsAgreementAndSignIn() async {
        guard let code = pendingEmailCodeForAgreement else {
            needsTermsAgreement = false
            return
        }
        await verifyEmailCode(code, agreed: true)
    }

    public func resetEmailChallenge() {
        pendingEmailCodeId = nil
        pendingEmailAddress = nil
        pendingEmailCodeForAgreement = nil
        needsTermsAgreement = false
        pendingTurnstileSiteKey = nil
        pendingTurnstileEmail = nil
        clearBanners()
    }

    private enum APIKeyValidationResult {
        case valid
        case invalid(String)
        case transientOffline(String)
    }

    /// Validates an API key against `GET /api/cloud/voices` (works even while `cloud_calls == false`):
    /// - `200` (own-Mac key) or `403 NOT_ALLOWED` (valid copied website key) => authentic active key.
    /// - `401 SIGN_IN` => invalid/revoked key.
    private func validateAPIKey(_ trimmedKey: String) async -> APIKeyValidationResult {
        guard trimmedKey.hasPrefix("bbx_key_"), trimmedKey.count >= 16 else {
            return .invalid("Paste a valid Bluebox API key starting with bbx_key_.")
        }
        do {
            let client = try BlueboxAPIClient(baseURLString: state.apiBaseURL, bearerToken: trimmedKey, transport: transport)
            _ = try await client.fetchVoices()
            return .valid
        } catch let error as BlueboxAPIError {
            if error.refusalCode == "NOT_ALLOWED" && error.isAuthFailure == false {
                // `apps/cloud/src/voices/keeper.vibe`: valid copied key without `own_mac` gets 403 NOT_ALLOWED.
                return .valid
            }
            if error.isAuthFailure {
                return .invalid("That API key is invalid or was revoked.")
            }
            if error.isTransportOrTimeout {
                return .transientOffline(error.localizedDescription)
            }
            return .invalid(error.localizedDescription)
        } catch {
            return .transientOffline(error.localizedDescription)
        }
    }

    public func signInWithAPIKey(_ rawKey: String) async {
        clearBanners()
        let trimmed = rawKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasPrefix("bbx_key_"), trimmed.count >= 16 else {
            bannerError = "Paste your full Bluebox API key (starts with bbx_key_)."
            return
        }
        isBusy = true
        defer { isBusy = false }

        await refreshHealthAndOffer()
        switch await validateAPIKey(trimmed) {
        case .valid:
            // Clear any older email session cookie before switching to API key auth.
            if let cookieClient = try? makeClient(useStoredAPIKey: false) {
                if cookieClient.hasSessionCookie() {
                    try? await cookieClient.signOutSession()
                }
                cookieClient.clearSessionCookies()
            }
            tokenStore.saveAPIKey(trimmed)
            let suffix = String(trimmed.suffix(4))
            sessionGeneration += 1
            MultiCallReducer.reduce(&state, action: .signedInAPIKey(label: "API key ••••\(suffix)"))
            selectedTab = .dial
            bannerSuccess = "Connected with API key (••••\(suffix))"
            await refreshAll()
            startLivePolling()
        case .invalid(let msg), .transientOffline(let msg):
            bannerError = msg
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
            sessionGeneration += 1
            MultiCallReducer.reduce(&state, action: .signedInLive(verified, verifiedE164: pendingNormalizedPhone))
            pendingChallengeId = nil
            pendingMaskedPhone = nil
            pendingNormalizedPhone = nil
            selectedTab = .dial
            bannerSuccess = verified.verifiedCallerIdReady
                ? "Signed in · Verified Caller ID (\(verified.verifiedCallerId)) ready"
                : "Signed in to Bluebox Cloud Phone"
            await refreshHealthAndOffer()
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

    // MARK: - Composer & Dialing (Truthful: 1 active call at a time, US only, no fake numbers in live mode)

    /// In Offline Preview, fills sample place + 555 number + task.
    /// In Live Mode, fills ONLY the task (and recommends voice), leaving number & place empty so real users never dial fake numbers.
    public func applyPreset(_ preset: CallPreset) -> (phone: String, label: String, task: String) {
        clearBanners()
        if state.availableVoices.contains(where: { $0.id == preset.recommendedVoiceId }) {
            MultiCallReducer.reduce(&state, action: .selectVoice(preset.recommendedVoiceId))
        }
        if state.session.isDemo {
            return (
                phone: PhoneNumberNormalizer.formatDisplay(preset.previewTarget.e164),
                label: preset.previewTarget.label,
                task: preset.task
            )
        }
        return (phone: "", label: "", task: preset.task)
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
        guard trimmedTask.count <= BlueboxCloudContract.maxTaskLetters else {
            bannerError = "Keep call instructions under \(BlueboxCloudContract.maxTaskLetters) characters."
            return false
        }

        let trimmedPhone = rawPhone.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedPhone.isEmpty, let e164 = PhoneNumberNormalizer.normalizeUS(trimmedPhone) else {
            bannerError = PhoneNumberNormalizer.validationMessage(for: trimmedPhone) ?? "Enter a valid 10-digit US phone number."
            return false
        }
        let target = QueuedCallTarget(label: label.trimmingCharacters(in: .whitespacesAndNewlines), e164: e164)

        if !state.activeCalls.isEmpty {
            bannerError = "Bluebox places 1 call at a time. Hang up or wait for your active call to finish."
            selectedTab = .live
            return false
        }

        // Apple Guideline 5.1.2(i): require explicit third-party AI & carrier consent before first live call.
        if !state.session.isDemo && !hasAcceptedThirdPartyAIConsent {
            needsThirdPartyAIConsentPrompt = true
            return false
        }

        // Compute dynamic `maxSeconds` so users with 1–9 minutes left can still place a call without hitting 10-min reserve refusal.
        var computedMaxSeconds: Int? = nil
        if !state.session.isDemo && state.walletLoaded {
            if !state.wallet.plan.open {
                bannerError = "This account does not have an active Bluebox plan."
                return false
            }
            if let recommended = state.wallet.recommendedMaxCallSeconds {
                computedMaxSeconds = recommended
            } else {
                bannerError = "Your remaining minutes are used up."
                return false
            }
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
            selectedTab = .live
            bannerSuccess = "Preview dialing \(target.displayName)…"
            startDemoHeartbeat()
            return true
        }

        // Live mode
        let expectedGen = sessionGeneration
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
                    voice: voice,
                    maxSeconds: computedMaxSeconds
                )
            )
            guard sessionGeneration == expectedGen else { return false }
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
                reservedMicros: (computedMaxSeconds ?? BlueboxCloudContract.defaultMaxCallSeconds) * BlueboxCloudContract.callReserveMicrosPerSecond,
                maxSeconds: computedMaxSeconds ?? BlueboxCloudContract.defaultMaxCallSeconds,
                createdAt: now,
                targetLabel: target.displayName
            )
            MultiCallReducer.reduce(&state, action: .upsertCall(record))
            selectedTab = .live
            if let capped = computedMaxSeconds, capped < BlueboxCloudContract.defaultMaxCallSeconds {
                bannerSuccess = "Call placed (up to \(capped / 60) min based on remaining balance)."
            } else {
                bannerSuccess = "Call placed via Bluebox Cloud Phone."
            }
            await refreshCalls()
            return true
        } catch let error as BlueboxAPIError {
            if handleAuthFailureIfNeeded(error) { return false }
            if error.isTransportOrTimeout {
                bannerError = "Connection interrupted — checking whether your call started…"
                await refreshCalls()
                return false
            }
            bannerError = error.localizedDescription
            if error.refusalCode == "CALLER_ID_REQUIRED" {
                recoveryAction = .getDedicatedNumber
            }
            return false
        } catch {
            bannerError = error.localizedDescription
            return false
        }
    }

    // MARK: - Live Call Duration Clock & Retryable Hang Up

    /// Returns elapsed seconds for a live call, counting up locally from the moment `.talking` was first observed.
    public func liveDisplaySeconds(for call: CloudCallRecord, at now: Date = Date()) -> Int {
        guard call.status == .talking else { return call.seconds }
        if state.session.isDemo {
            return call.seconds
        }
        if let started = liveTalkingStartedAt[call.id] {
            let elapsed = max(0, Int(now.timeIntervalSince(started)))
            return max(call.seconds, elapsed)
        }
        return call.seconds
    }

    /// True when the Hang Up button should remain interactive (never permanently locked on failure or slow carrier hangup).
    public func canRetryHangUp(for call: CloudCallRecord, at now: Date = Date()) -> Bool {
        if !call.ending { return true }
        if hangUpFailedCallIds.contains(call.id) { return true }
        if let requested = hangUpRequestedAt[call.id] {
            return now.timeIntervalSince(requested) >= 5.0
        }
        // Server reported `ending = true` without a local in-flight request -> allow immediate retry!
        return true
    }

    public func isHangUpRetryState(for call: CloudCallRecord, at now: Date = Date()) -> Bool {
        guard call.ending else { return false }
        return hangUpFailedCallIds.contains(call.id) || (hangUpRequestedAt[call.id].map { now.timeIntervalSince($0) >= 5.0 } ?? true)
    }

    public func hangUp(callId: String) async {
        clearBanners()
        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
            let secs = state.calls.first(where: { $0.id == callId })?.seconds ?? 0
            demoScripts.removeValue(forKey: callId)
            liveTalkingStartedAt.removeValue(forKey: callId)
            hangUpRequestedAt.removeValue(forKey: callId)
            hangUpFailedCallIds.remove(callId)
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

        hangUpFailedCallIds.remove(callId)
        hangUpRequestedAt[callId] = Date()
        MultiCallReducer.reduce(&state, action: .markCallEnding(callId: callId))

        do {
            let client = try makeClient()
            _ = try await client.endCall(callId: callId)
            await refreshCalls()
        } catch let error as BlueboxAPIError {
            if handleAuthFailureIfNeeded(error) { return }
            hangUpFailedCallIds.insert(callId)
            MultiCallReducer.reduce(&state, action: .revertCallEnding(callId: callId))
            bannerError = "Hang up did not go through: \(error.localizedDescription) Tap Try Hang Up Again."
        } catch {
            hangUpFailedCallIds.insert(callId)
            MultiCallReducer.reduce(&state, action: .revertCallEnding(callId: callId))
            bannerError = "Hang up did not go through: \(error.localizedDescription) Tap Try Hang Up Again."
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
        } catch let error as BlueboxAPIError {
            if handleAuthFailureIfNeeded(error) { return }
            bannerError = error.localizedDescription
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
                CallTurn(id: "turn_0_bluebox", who: .bluebox, words: opening),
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

    // MARK: - Dedicated Number Provisioning & Release (Always Gated Behind Explicit Confirmations)

    public func provisionDedicatedNumber(areaCode: String? = nil) async {
        clearBanners()
        isBusy = true
        defer { isBusy = false }

        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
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
            return
        }

        let expectedGen = sessionGeneration
        do {
            let client = try makeClient()
            let cleanArea = areaCode?.trimmingCharacters(in: .whitespacesAndNewlines)
            let validArea = (cleanArea?.count == 3 && cleanArea?.allSatisfy(\.isNumber) == true) ? cleanArea : nil
            let res = try await client.provisionDedicatedNumber(areaCode: validArea)
            guard sessionGeneration == expectedGen else { return }
            MultiCallReducer.reduce(&state, action: .addNumber(res.number))
            bannerSuccess = "Dedicated line \(PhoneNumberNormalizer.formatDisplay(res.number.e164)) active."
            await refreshNumbersAndWallet()
        } catch let error as BlueboxAPIError {
            if handleAuthFailureIfNeeded(error) { return }
            if error.isTransportOrTimeout {
                bannerError = "Number request timed out — refreshing your account numbers before retrying…"
                await refreshNumbersAndWallet()
                return
            }
            bannerError = error.localizedDescription
            await refreshNumbersAndWallet()
        } catch {
            bannerError = error.localizedDescription
            await refreshNumbersAndWallet()
        }
    }

    public func releaseDedicatedNumber(numberId: String) async {
        clearBanners()
        isBusy = true
        defer { isBusy = false }

        if state.session.isDemo {
            MultiCallReducer.reduce(&state, action: .removeNumber(id: numberId))
            bannerSuccess = "Dedicated Bluebox number released."
            return
        }

        let expectedGen = sessionGeneration
        do {
            let client = try makeClient()
            _ = try await client.releaseNumber(numberId: numberId)
            guard sessionGeneration == expectedGen else { return }
            MultiCallReducer.reduce(&state, action: .removeNumber(id: numberId))
            bannerSuccess = "Dedicated Bluebox line released."
            await refreshNumbersAndWallet()
        } catch let error as BlueboxAPIError {
            if handleAuthFailureIfNeeded(error) { return }
            bannerError = error.localizedDescription
            await refreshNumbersAndWallet()
        } catch {
            bannerError = error.localizedDescription
            await refreshNumbersAndWallet()
        }
    }

    public func startAdditionalCallerIdVerification(rawNumber: String, channel: String = "sms") async {
        clearBanners()
        guard state.isCloudCallsAvailable else {
            bannerError = "Cloud Phone calls are currently unavailable."
            return
        }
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
        } catch let error as BlueboxAPIError {
            if handleAuthFailureIfNeeded(error) { return }
            bannerError = error.localizedDescription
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
        } catch let error as BlueboxAPIError {
            if handleAuthFailureIfNeeded(error) { return }
            bannerError = error.localizedDescription
        } catch {
            bannerError = error.localizedDescription
        }
    }

    // MARK: - Refresh, Centralized Session-Expiry Handling & Quiet Network Recovery

    @discardableResult
    private func handleAuthFailureIfNeeded(_ error: BlueboxAPIError) -> Bool {
        guard error.isAuthFailure else { return false }
        stopBackgroundTasks()
        sessionGeneration += 1
        tokenStore.deleteAPIKey()
        if let client = try? makeClient(useStoredAPIKey: false) {
            client.clearSessionCookies()
        }
        resetLocalSessionTransientState()
        MultiCallReducer.reduce(&state, action: .signOut)
        bannerError = "Please sign in again."
        return true
    }

    public func refreshAll() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        await refreshCalls()
        guard state.session.isSignedIn else { return }
        await refreshNumbersAndWallet()
        guard state.session.isSignedIn else { return }
        await refreshVoices()
    }

    public func refreshCalls(isBackgroundPoll: Bool = false) async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        let expectedGen = sessionGeneration
        do {
            let client = try makeClient()
            let res = try await client.listCalls()
            guard sessionGeneration == expectedGen, state.session.isSignedIn else { return }
            connectionIssue = nil
            MultiCallReducer.reduce(&state, action: .syncCalls(open: res.open, summary: res.summary, calls: res.calls))
            syncLiveCallTracking(calls: res.calls)
        } catch let error as BlueboxAPIError {
            guard sessionGeneration == expectedGen, state.session.isSignedIn else { return }
            if error.isCancellation { return }
            if handleAuthFailureIfNeeded(error) { return }
            if error.refusalCode == "NOT_OPEN" {
                connectionIssue = nil
                MultiCallReducer.reduce(&state, action: .syncCalls(open: false, summary: state.summary, calls: state.calls))
                return
            }
            if isBackgroundPoll || error.isTransportOrTimeout {
                connectionIssue = "Connection lost — retrying…"
            } else {
                bannerError = error.localizedDescription
            }
        } catch {
            guard sessionGeneration == expectedGen, state.session.isSignedIn else { return }
            if isBackgroundPoll {
                connectionIssue = "Connection lost — retrying…"
            } else {
                bannerError = error.localizedDescription
            }
        }
    }

    private func syncLiveCallTracking(calls: [CloudCallRecord]) {
        let now = Date()
        let activeIds = Set(calls.filter(\.isActive).map(\.id))
        for call in calls where call.status == .talking {
            if liveTalkingStartedAt[call.id] == nil {
                liveTalkingStartedAt[call.id] = now.addingTimeInterval(-TimeInterval(max(0, call.seconds)))
            }
        }
        liveTalkingStartedAt = liveTalkingStartedAt.filter { activeIds.contains($0.key) }
        hangUpRequestedAt = hangUpRequestedAt.filter { activeIds.contains($0.key) }
        hangUpFailedCallIds = hangUpFailedCallIds.intersection(activeIds)
    }

    public func refreshNumbersAndWallet() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        let expectedGen = sessionGeneration
        do {
            let client = try makeClient()
            if state.capabilities.cloudCalls {
                do {
                    let nums = try await client.listNumbers()
                    guard sessionGeneration == expectedGen, state.session.isSignedIn else { return }
                    MultiCallReducer.reduce(&state, action: .syncNumbers(nums.numbers))
                } catch let error as BlueboxAPIError where error.refusalCode == "NOT_OPEN" {
                    // Cloud calls closed
                }
            }
            if !state.session.usesAPIKey {
                let wallet = try await client.fetchWallet()
                guard sessionGeneration == expectedGen, state.session.isSignedIn else { return }
                MultiCallReducer.reduce(&state, action: .syncWallet(wallet))
            }
            connectionIssue = nil
        } catch let error as BlueboxAPIError {
            guard sessionGeneration == expectedGen, state.session.isSignedIn else { return }
            if error.isCancellation { return }
            if handleAuthFailureIfNeeded(error) { return }
            if error.isTransportOrTimeout {
                connectionIssue = "Connection lost — retrying…"
            } else {
                bannerError = error.localizedDescription
            }
        } catch {
            guard sessionGeneration == expectedGen, state.session.isSignedIn else { return }
            connectionIssue = "Connection lost — retrying…"
        }
    }

    public func refreshVoices() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        let expectedGen = sessionGeneration
        do {
            let client = try makeClient()
            let voicesView = try await client.fetchVoices()
            guard sessionGeneration == expectedGen, state.session.isSignedIn else { return }
            let options = voicesView.toVoiceOptions()
            MultiCallReducer.reduce(&state, action: .syncVoices(options, defaultVoiceId: voicesView.speaksUnasked))
        } catch let error as BlueboxAPIError {
            guard sessionGeneration == expectedGen, state.session.isSignedIn else { return }
            if error.isCancellation { return }
            if handleAuthFailureIfNeeded(error) { return }
            // Valid website-copied API keys receive 403 NOT_ALLOWED on `/api/cloud/voices`; keep official ready voices silently.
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
                    await self.refreshCalls(isBackgroundPoll: true)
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
