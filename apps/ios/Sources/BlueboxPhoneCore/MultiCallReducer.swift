import Foundation

public enum LiveAuthMethod: String, Equatable, Sendable {
    case email
    case phone
    case apiKey
}

public enum AuthSessionMode: Equatable, Sendable {
    case signedOut
    case live(accountId: String, label: String, method: LiveAuthMethod, verifiedCallerIdReady: Bool)
    case demo(accountId: String, phoneMasked: String, verifiedCallerIdReady: Bool)

    public var isSignedIn: Bool {
        if case .signedOut = self { return false }
        return true
    }

    public var isDemo: Bool {
        if case .demo = self { return true }
        return false
    }

    public var usesAPIKey: Bool {
        if case .live(_, _, .apiKey, _) = self { return true }
        return false
    }

    public var verifiedCallerIdReady: Bool {
        switch self {
        case .signedOut: return false
        case .live(_, _, _, let ready): return ready
        case .demo(_, _, let ready): return ready
        }
    }

    public var accountLabel: String? {
        switch self {
        case .signedOut: return nil
        case .live(_, let label, _, _): return label
        case .demo(_, let masked, _): return masked
        }
    }

    public var phoneMasked: String? {
        accountLabel
    }
}

public struct MultiCallState: Equatable, Sendable {
    public var session: AuthSessionMode
    public var apiBaseURL: String
    public var capabilities: CloudCapabilities
    public var healthChecked: Bool
    public var offer: CloudOfferResponse
    public var offerLoaded: Bool
    public var callsOpen: Bool
    public var calls: [CloudCallRecord]
    public var summary: CloudCallAccountSummary
    public var numbers: [AccountPhoneNumber]
    public var wallet: WalletView
    public var walletLoaded: Bool
    public var availableVoices: [VoiceOption]
    public var selectedVoiceId: String
    public var hasManuallyPickedVoice: Bool
    public var callerName: String

    public var activeCalls: [CloudCallRecord] {
        calls.filter(\.isActive)
    }

    public var recentCalls: [CloudCallRecord] {
        calls.filter { !$0.isActive }
    }

    public var activeInboundCalls: [CloudCallRecord] {
        calls.filter { $0.isActive && $0.direction == .inbound }
    }

    public var activeOutboundCalls: [CloudCallRecord] {
        calls.filter { $0.isActive && $0.direction == .outbound }
    }

    public var verifiedCallerIdNumber: AccountPhoneNumber? {
        numbers.first { $0.kind == .verifiedCallerId && $0.status == .active }
    }

    /// All active dedicated Bluebox numbers on the account (the server supports up to 2).
    public var activeDedicatedNumbers: [AccountPhoneNumber] {
        numbers.filter { $0.kind == .dedicatedBluebox && $0.status == .active }
    }

    /// All releasing dedicated Bluebox numbers currently being returned to the carrier.
    public var releasingDedicatedNumbers: [AccountPhoneNumber] {
        numbers.filter { $0.kind == .dedicatedBluebox && $0.status == .releasing }
    }

    public var dedicatedBlueboxNumber: AccountPhoneNumber? {
        activeDedicatedNumbers.first
    }

    public var releasingBlueboxNumber: AccountPhoneNumber? {
        releasingDedicatedNumbers.first
    }

    public var activeOutboundCallerId: String? {
        dedicatedBlueboxNumber?.e164 ?? verifiedCallerIdNumber?.e164
    }

    /// True if existing numbers indicate Twilio is the active carrier (Twilio requires a dedicated Bluebox line).
    public var isTwilioOnlyCarrier: Bool {
        numbers.contains(where: { $0.carrier == .twilio && ($0.status == .active || $0.status == .releasing) })
    }

    public var isCloudCallsAvailable: Bool {
        if session.isDemo { return true }
        return capabilities.cloudCalls && callsOpen
    }

    public init(
        session: AuthSessionMode = .signedOut,
        apiBaseURL: String = BlueboxAPIClient.defaultBaseURL,
        capabilities: CloudCapabilities = CloudCapabilities(),
        healthChecked: Bool = false,
        offer: CloudOfferResponse = CloudOfferResponse(),
        offerLoaded: Bool = false,
        callsOpen: Bool = true,
        calls: [CloudCallRecord] = [],
        summary: CloudCallAccountSummary = CloudCallAccountSummary(),
        numbers: [AccountPhoneNumber] = [],
        wallet: WalletView = WalletView(),
        walletLoaded: Bool = false,
        availableVoices: [VoiceOption] = VoiceOption.readyCatalog,
        selectedVoiceId: String = "ready_skylar",
        hasManuallyPickedVoice: Bool = false,
        callerName: String = ""
    ) {
        self.session = session
        self.apiBaseURL = apiBaseURL
        self.capabilities = capabilities
        self.healthChecked = healthChecked
        self.offer = offer
        self.offerLoaded = offerLoaded
        self.callsOpen = callsOpen
        self.calls = calls
        self.summary = summary
        self.numbers = numbers
        self.wallet = wallet
        self.walletLoaded = walletLoaded
        self.availableVoices = availableVoices
        self.selectedVoiceId = selectedVoiceId
        self.hasManuallyPickedVoice = hasManuallyPickedVoice
        self.callerName = callerName
    }
}

public enum MultiCallAction: Equatable, Sendable {
    case syncHealth(CloudHealthResponse)
    case syncOffer(CloudOfferResponse)
    case signedInEmail(AccountView)
    case signedInAPIKey(label: String)
    case signedInLive(PhoneAuthVerifyResponse, verifiedE164: String?)
    case enterDemoMode(now: Int)
    case signOut
    case setAPIBaseURL(String)
    case setCallerName(String)
    case syncVoices([VoiceOption], defaultVoiceId: String?)
    case selectVoice(String)

    // Call lifecycle
    case syncCalls(open: Bool, summary: CloudCallAccountSummary, calls: [CloudCallRecord])
    case upsertCall(CloudCallRecord)
    case updateCallStatus(callId: String, status: CloudCallStatus, seconds: Int?, result: String?)
    case appendTurn(callId: String, turn: CallTurn)
    case sendDTMF(callId: String, digits: String)
    case markCallEnding(callId: String)
    case revertCallEnding(callId: String)
    case settleCallEnded(callId: String, seconds: Int, result: String, failed: Bool, endedAt: Int)
    case hangUpAllActive(endedAt: Int)

    // Numbers & Read-Only Wallet
    case syncNumbers([AccountPhoneNumber])
    case addNumber(AccountPhoneNumber)
    case removeNumber(id: String)
    case syncWallet(WalletView)
}

/// Pure deterministic state reducer for auth, capabilities, offer, voices, calls, numbers, read-only account status, and offline preview.
public enum MultiCallReducer {
    public static func reduce(_ state: inout MultiCallState, action: MultiCallAction) {
        switch action {
        case .syncHealth(let health):
            state.capabilities = health.capabilities
            state.healthChecked = true
            if !state.session.isDemo {
                state.callsOpen = health.capabilities.cloudCalls
            }

        case .syncOffer(let offer):
            state.offer = offer
            state.offerLoaded = true

        case .signedInEmail(let account):
            let hasCallerId = state.verifiedCallerIdNumber != nil || !state.activeDedicatedNumbers.isEmpty
            state.session = .live(
                accountId: account.id,
                label: account.email.isEmpty ? account.id : account.email,
                method: .email,
                verifiedCallerIdReady: hasCallerId
            )

        case .signedInAPIKey(let label):
            let hasCallerId = state.verifiedCallerIdNumber != nil || !state.activeDedicatedNumbers.isEmpty
            state.session = .live(
                accountId: "api_key",
                label: label,
                method: .apiKey,
                verifiedCallerIdReady: hasCallerId
            )

        case .signedInLive(let verify, let verifiedE164):
            state.session = .live(
                accountId: verify.accountId,
                label: verify.phoneMasked,
                method: .phone,
                verifiedCallerIdReady: verify.verifiedCallerIdReady
            )
            if let e164 = verifiedE164,
               !state.numbers.contains(where: { $0.e164 == e164 && $0.kind == .verifiedCallerId }) {
                let now = Int(Date().timeIntervalSince1970)
                state.numbers.insert(
                    AccountPhoneNumber(
                        id: "num_verified_\(verify.accountId)",
                        accountId: verify.accountId,
                        e164: e164,
                        kind: .verifiedCallerId,
                        carrier: .telnyx,
                        carrierNumberId: nil,
                        monthlyCents: 0,
                        status: .active,
                        inboundEnabled: false,
                        outboundEnabled: true,
                        isDefault: false,
                        verifiedAt: now,
                        createdAt: now
                    ),
                    at: 0
                )
            }

        case .enterDemoMode(let now):
            let demoAccount = "acc_demo_bluebox"
            let caller = state.callerName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Alex" : state.callerName
            state.callerName = caller
            state.session = .demo(
                accountId: demoAccount,
                phoneMasked: PhoneNumberNormalizer.maskPhoneNumber("+14155550199"),
                verifiedCallerIdReady: true
            )
            state.callsOpen = true
            state.availableVoices = VoiceOption.readyCatalog
            state.numbers = [
                AccountPhoneNumber(
                    id: "num_demo_dedicated",
                    accountId: demoAccount,
                    e164: "+14155550120",
                    kind: .dedicatedBluebox,
                    carrier: .telnyx,
                    carrierNumberId: "tnx_demo_415",
                    monthlyCents: 100,
                    status: .active,
                    inboundEnabled: true,
                    outboundEnabled: true,
                    isDefault: true,
                    verifiedAt: now - 1800,
                    createdAt: now - 1800
                ),
            ]
            state.wallet = WalletView(
                left: 9_990_000,
                held: 0,
                usedToday: 240_000,
                dayLimit: 50_000_000,
                dayLimitToday: 50_000_000,
                stopped: false,
                frozen: false,
                disputed: false,
                plan: WalletPlanView(item: "Bluebox", paidUntil: now + 2_592_000, ending: false, open: true, cardSaidNo: false),
                keepGoing: KeepGoingView(isOn: false, limit: 30_000_000, addedThisMonth: 0, problem: nil)
            )
            state.walletLoaded = true
            let outboundOpening = BlueboxCallPolicy.openingLine(direction: .outbound, callerName: caller)
            state.calls = [
                CloudCallRecord(
                    id: "call_demo_out_1",
                    accountId: demoAccount,
                    direction: .outbound,
                    carrier: .telnyx,
                    fromNumber: "+14155550120",
                    toNumber: "+14155550188",
                    callerName: caller,
                    task: "Ask if they have a table for 2 tonight around 7:30 PM under \(caller).",
                    voice: "ready_skylar",
                    status: .talking,
                    carrierCallId: "tnx_out_1",
                    reservedMicros: 900_000,
                    chargedMicros: 0,
                    seconds: 26,
                    maxSeconds: 600,
                    day: now / 86_400,
                    broke: false,
                    ending: false,
                    result: "",
                    createdAt: now - 26,
                    endedAt: nil,
                    turns: [
                        CallTurn(id: "t0", who: .them, words: "Tartine Bistro, how can I help you?"),
                        CallTurn(id: "t1", who: .bluebox, words: "\(outboundOpening) Do you have a table for two tonight around 7:30?"),
                        CallTurn(id: "t2", who: .them, words: "Let me check — yes, we have a 7:30 patio table open."),
                    ],
                    targetLabel: "Tartine Bistro"
                ),
                CloudCallRecord(
                    id: "call_demo_past_1",
                    accountId: demoAccount,
                    direction: .outbound,
                    carrier: .telnyx,
                    fromNumber: "+14155550120",
                    toNumber: "+14155550164",
                    callerName: caller,
                    task: "Confirm prescription pickup hours.",
                    voice: "ready_daniel",
                    status: .done,
                    carrierCallId: "tnx_past_1",
                    reservedMicros: 900_000,
                    chargedMicros: 63_000,
                    seconds: 42,
                    maxSeconds: 600,
                    day: now / 86_400,
                    broke: false,
                    ending: true,
                    result: "Ready for pickup; counter closes at 8:00 PM.",
                    createdAt: now - 4200,
                    endedAt: now - 4158,
                    turns: [
                        CallTurn(id: "tp0", who: .them, words: "Valencia Pharmacy, press 2 for prescriptions."),
                        CallTurn(id: "tp1", who: .dtmf, words: "2"),
                        CallTurn(id: "tp2", who: .bluebox, words: "\(outboundOpening) Checking if today's pickup is ready and when the counter closes."),
                        CallTurn(id: "tp3", who: .them, words: "Yes, it's ready right now and we're open until 8 PM."),
                    ],
                    targetLabel: "Valencia Pharmacy"
                ),
            ]
            recomputeSummary(&state)

        case .signOut:
            let baseURL = state.apiBaseURL
            let capabilities = state.capabilities
            let healthChecked = state.healthChecked
            let offer = state.offer
            let offerLoaded = state.offerLoaded
            let preservedCallerName = state.session.isDemo ? "" : state.callerName
            state = MultiCallState(
                session: .signedOut,
                apiBaseURL: baseURL,
                capabilities: capabilities,
                healthChecked: healthChecked,
                offer: offer,
                offerLoaded: offerLoaded,
                callsOpen: capabilities.cloudCalls,
                callerName: preservedCallerName
            )

        case .setAPIBaseURL(let raw):
            state.apiBaseURL = BlueboxAPIClient.sanitizeBaseURLString(raw)

        case .setCallerName(let name):
            state.callerName = String(name.prefix(60))

        case .syncVoices(let voices, let defaultVoiceId):
            let resolved = voices.isEmpty ? VoiceOption.readyCatalog : voices
            state.availableVoices = resolved
            if (!state.hasManuallyPickedVoice || !resolved.contains(where: { $0.id == state.selectedVoiceId })) {
                if let preferred = defaultVoiceId, resolved.contains(where: { $0.id == preferred }) {
                    state.selectedVoiceId = preferred
                } else if let first = resolved.first {
                    state.selectedVoiceId = first.id
                }
            }

        case .selectVoice(let voiceId):
            state.selectedVoiceId = voiceId
            state.hasManuallyPickedVoice = true

        case .syncCalls(let open, let summary, let calls):
            let existingLabels = Dictionary(
                state.calls.compactMap { call in call.targetLabel.map { (call.id, $0) } },
                uniquingKeysWith: { first, _ in first }
            )
            state.callsOpen = open
            state.summary = summary
            state.calls = calls.map { call in
                var copy = call
                if copy.targetLabel == nil {
                    copy.targetLabel = existingLabels[call.id]
                }
                return copy
            }
            sortCalls(&state.calls)

        case .upsertCall(let call):
            if let idx = state.calls.firstIndex(where: { $0.id == call.id }) {
                var merged = call
                if merged.targetLabel == nil {
                    merged.targetLabel = state.calls[idx].targetLabel
                }
                state.calls[idx] = merged
            } else {
                state.calls.insert(call, at: 0)
            }
            sortCalls(&state.calls)
            recomputeSummary(&state)

        case .updateCallStatus(let callId, let status, let seconds, let result):
            guard let idx = state.calls.firstIndex(where: { $0.id == callId }) else { return }
            state.calls[idx].status = status
            if let seconds {
                state.calls[idx].seconds = max(state.calls[idx].seconds, seconds)
            }
            if let result {
                state.calls[idx].result = result
            }
            recomputeSummary(&state)

        case .appendTurn(let callId, let turn):
            guard let idx = state.calls.firstIndex(where: { $0.id == callId }) else { return }
            let nextIndex = state.calls[idx].turns.count
            state.calls[idx].turns.append(turn.withPositionalId(index: nextIndex))

        case .sendDTMF(let callId, let digits):
            guard let idx = state.calls.firstIndex(where: { $0.id == callId }) else { return }
            let clean = digits.filter { "0123456789*#ABCDwW".contains($0) }
            guard !clean.isEmpty else { return }
            let nextIndex = state.calls[idx].turns.count
            state.calls[idx].turns.append(CallTurn(id: "turn_\(nextIndex)_dtmf", who: .dtmf, words: clean))

        case .markCallEnding(let callId):
            guard let idx = state.calls.firstIndex(where: { $0.id == callId }) else { return }
            state.calls[idx].ending = true

        case .revertCallEnding(let callId):
            guard let idx = state.calls.firstIndex(where: { $0.id == callId }) else { return }
            state.calls[idx].ending = false

        case .settleCallEnded(let callId, let seconds, let result, let failed, let endedAt):
            guard let idx = state.calls.firstIndex(where: { $0.id == callId }) else { return }
            let bounded = min(max(seconds, 0), state.calls[idx].maxSeconds)
            let charged = failed ? 0 : min(state.calls[idx].reservedMicros, bounded * BlueboxCloudContract.callReserveMicrosPerSecond)
            state.calls[idx].status = failed ? .failed : .done
            state.calls[idx].ending = true
            state.calls[idx].seconds = failed ? 0 : bounded
            state.calls[idx].chargedMicros = charged
            state.calls[idx].result = result.isEmpty ? "You ended the call." : result
            state.calls[idx].endedAt = endedAt
            if state.session.isDemo && charged > 0 {
                state.wallet.left = max(0, state.wallet.left - charged)
                state.wallet.usedToday += charged
            }
            sortCalls(&state.calls)
            recomputeSummary(&state)

        case .hangUpAllActive(let endedAt):
            for idx in state.calls.indices where state.calls[idx].isActive {
                let bounded = min(max(state.calls[idx].seconds, 0), state.calls[idx].maxSeconds)
                let charged = min(state.calls[idx].reservedMicros, bounded * BlueboxCloudContract.callReserveMicrosPerSecond)
                state.calls[idx].status = .done
                state.calls[idx].ending = true
                state.calls[idx].chargedMicros = charged
                state.calls[idx].result = "You ended the call."
                state.calls[idx].endedAt = endedAt
                if state.session.isDemo && charged > 0 {
                    state.wallet.left = max(0, state.wallet.left - charged)
                    state.wallet.usedToday += charged
                }
            }
            sortCalls(&state.calls)
            recomputeSummary(&state)

        case .syncNumbers(let numbers):
            state.numbers = numbers
            refreshCallerIdReadiness(&state)

        case .addNumber(let number):
            state.numbers.removeAll { $0.id == number.id }
            state.numbers.append(number)
            refreshCallerIdReadiness(&state)

        case .removeNumber(let id):
            state.numbers.removeAll { $0.id == id }
            refreshCallerIdReadiness(&state)

        case .syncWallet(let wallet):
            state.wallet = wallet
            state.walletLoaded = true
            recomputeSummary(&state)
        }
    }

    private static func refreshCallerIdReadiness(_ state: inout MultiCallState) {
        let ready = state.verifiedCallerIdNumber != nil || !state.activeDedicatedNumbers.isEmpty
        if case .live(let accountId, let label, let method, _) = state.session {
            state.session = .live(accountId: accountId, label: label, method: method, verifiedCallerIdReady: ready)
        }
    }

    private static func sortCalls(_ calls: inout [CloudCallRecord]) {
        calls.sort { lhs, rhs in
            if lhs.isActive != rhs.isActive {
                return lhs.isActive && !rhs.isActive
            }
            if lhs.createdAt != rhs.createdAt {
                return lhs.createdAt > rhs.createdAt
            }
            return lhs.id > rhs.id
        }
    }

    private static func recomputeSummary(_ state: inout MultiCallState) {
        let active = state.calls.filter(\.isActive)
        let activeIn = active.filter { $0.direction == .inbound }.count
        let activeOut = active.filter { $0.direction == .outbound }.count
        let reserved = active.reduce(0) { $0 + $1.reservedMicros }
        let spent = state.calls.reduce(0) { $0 + $1.chargedMicros }
        let available = max(0, state.wallet.left - reserved)
        state.summary = CloudCallAccountSummary(
            reservedMicros: reserved,
            spentMicros: spent,
            activeInbound: activeIn,
            activeOutbound: activeOut,
            availableMicros: available
        )
    }
}
