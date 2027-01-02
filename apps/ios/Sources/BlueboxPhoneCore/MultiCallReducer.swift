import Foundation

public enum AuthSessionMode: Equatable, Sendable {
    case signedOut
    case live(accountId: String, phoneMasked: String, verifiedCallerIdReady: Bool, freeCallEligible: Bool)
    case demo(accountId: String, phoneMasked: String, verifiedCallerIdReady: Bool)

    public var isSignedIn: Bool {
        if case .signedOut = self { return false }
        return true
    }

    public var isDemo: Bool {
        if case .demo = self { return true }
        return false
    }

    public var verifiedCallerIdReady: Bool {
        switch self {
        case .signedOut: return false
        case .live(_, _, let ready, _): return ready
        case .demo(_, _, let ready): return ready
        }
    }

    public var phoneMasked: String? {
        switch self {
        case .signedOut: return nil
        case .live(_, let masked, _, _): return masked
        case .demo(_, let masked, _): return masked
        }
    }
}

public struct MultiCallState: Equatable, Sendable {
    public var session: AuthSessionMode
    public var apiBaseURL: String
    public var callsOpen: Bool
    public var calls: [CloudCallRecord]
    public var summary: CloudCallAccountSummary
    public var numbers: [AccountPhoneNumber]
    public var wallet: WalletView
    public var selectedVoiceId: String
    public var callerName: String
    public var queuedTargets: [QueuedCallTarget]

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

    public var dedicatedBlueboxNumber: AccountPhoneNumber? {
        numbers.first { $0.kind == .dedicatedBluebox && $0.status == .active }
    }

    public var activeOutboundCallerId: String? {
        dedicatedBlueboxNumber?.e164 ?? verifiedCallerIdNumber?.e164
    }

    public init(
        session: AuthSessionMode = .signedOut,
        apiBaseURL: String = BlueboxAPIClient.defaultBaseURL,
        callsOpen: Bool = true,
        calls: [CloudCallRecord] = [],
        summary: CloudCallAccountSummary = CloudCallAccountSummary(),
        numbers: [AccountPhoneNumber] = [],
        wallet: WalletView = WalletView(),
        selectedVoiceId: String = "ready_skylar",
        callerName: String = "Alex",
        queuedTargets: [QueuedCallTarget] = []
    ) {
        self.session = session
        self.apiBaseURL = apiBaseURL
        self.callsOpen = callsOpen
        self.calls = calls
        self.summary = summary
        self.numbers = numbers
        self.wallet = wallet
        self.selectedVoiceId = selectedVoiceId
        self.callerName = callerName
        self.queuedTargets = queuedTargets
    }
}

public enum MultiCallAction: Equatable, Sendable {
    case signedInLive(PhoneAuthVerifyResponse, verifiedE164: String?)
    case enterDemoMode(now: Int)
    case signOut
    case setAPIBaseURL(String)
    case setCallerName(String)
    case selectVoice(String)

    // Batch composer queue
    case enqueueTarget(QueuedCallTarget)
    case removeQueuedTarget(id: String)
    case replaceQueuedTargets([QueuedCallTarget])
    case clearQueuedTargets

    // Call lifecycle (concurrent inbound & outbound)
    case syncCalls(open: Bool, summary: CloudCallAccountSummary, calls: [CloudCallRecord])
    case upsertCall(CloudCallRecord)
    case updateCallStatus(callId: String, status: CloudCallStatus, seconds: Int?, result: String?)
    case appendTurn(callId: String, turn: CallTurn)
    case sendDTMF(callId: String, digits: String)
    case markCallEnding(callId: String)
    case settleCallEnded(callId: String, seconds: Int, result: String, failed: Bool, endedAt: Int)
    case hangUpAllActive(endedAt: Int)

    // Numbers & Wallet
    case syncNumbers([AccountPhoneNumber])
    case addNumber(AccountPhoneNumber)
    case removeNumber(id: String)
    case syncWallet(WalletView)
    case setAutoRefill(isOn: Bool, limitMicros: Int)
    case applyDemoTopUp(CloudCheckoutItem)
}

/// Pure deterministic state reducer for concurrent inbound/outbound calls, batch queues,
/// numbers, billing/auto-refill, and offline demo-mode transitions.
public enum MultiCallReducer {
    public static func reduce(_ state: inout MultiCallState, action: MultiCallAction) {
        switch action {
        case .signedInLive(let verify, let verifiedE164):
            state.session = .live(
                accountId: verify.accountId,
                phoneMasked: verify.phoneMasked,
                verifiedCallerIdReady: verify.verifiedCallerIdReady,
                freeCallEligible: verify.freeCallEligible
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
            state.numbers = [
                AccountPhoneNumber(
                    id: "num_demo_verified",
                    accountId: demoAccount,
                    e164: "+14155550199",
                    kind: .verifiedCallerId,
                    carrier: .telnyx,
                    carrierNumberId: nil,
                    monthlyCents: 0,
                    status: .active,
                    inboundEnabled: false,
                    outboundEnabled: true,
                    isDefault: false,
                    verifiedAt: now - 3600,
                    createdAt: now - 3600
                ),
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
            // Auto-refill is strictly OFF by default (`isOn: false`)
            state.wallet = WalletView(
                left: 9_990_000,
                held: 0,
                usedToday: 240_000,
                dayLimit: 50_000_000,
                dayLimitToday: 50_000_000,
                stopped: false,
                frozen: false,
                disputed: false,
                plan: WalletPlanView(item: .bluebox, paidUntil: now + 2_592_000, ending: false, open: true, cardSaidNo: false),
                keepGoing: KeepGoingView(isOn: false, limit: KeepGoingView.defaultLimitMicros, addedThisMonth: 0, problem: nil),
                freeCall: FreeCallView(answer: "ItIsThere", triesLeft: 1)
            )
            // Seed simultaneous active inbound + outbound live calls so users see the multi-call stage immediately!
            let outboundOpening = BlueboxCallPolicy.openingLine(direction: .outbound, callerName: caller)
            let inboundOpening = BlueboxCallPolicy.openingLine(direction: .inbound, callerName: caller)
            state.calls = [
                CloudCallRecord(
                    id: "call_demo_out_1",
                    accountId: demoAccount,
                    direction: .outbound,
                    carrier: .telnyx,
                    fromNumber: "+14155550199",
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
                        CallTurn(id: "t1", who: .them, words: "Tartine Bistro, how can I help you?"),
                        CallTurn(id: "t2", who: .bluebox, words: "\(outboundOpening) Do you have a table for two tonight around 7:30?"),
                        CallTurn(id: "t3", who: .them, words: "Let me check — yes, we have a 7:30 patio table open."),
                    ],
                    targetLabel: "Tartine Bistro"
                ),
                CloudCallRecord(
                    id: "call_demo_in_1",
                    accountId: demoAccount,
                    direction: .inbound,
                    carrier: .telnyx,
                    fromNumber: "+14155550155",
                    toNumber: "+14155550120",
                    callerName: caller,
                    task: "Answer this missed call, find out who is calling and why, and offer a callback.",
                    voice: "ready_jacqueline",
                    status: .talking,
                    carrierCallId: "tnx_in_1",
                    reservedMicros: 270_000,
                    chargedMicros: 0,
                    seconds: 14,
                    maxSeconds: 180,
                    day: now / 86_400,
                    broke: false,
                    ending: false,
                    result: "",
                    createdAt: now - 14,
                    endedAt: nil,
                    turns: [
                        CallTurn(id: "ti1", who: .bluebox, words: inboundOpening),
                        CallTurn(id: "ti2", who: .them, words: "Hi, this is Maya from Mission Delivery — I'm five minutes out with the box."),
                    ],
                    targetLabel: "Mission Delivery (Inbound)"
                ),
                CloudCallRecord(
                    id: "call_demo_past_1",
                    accountId: demoAccount,
                    direction: .outbound,
                    carrier: .telnyx,
                    fromNumber: "+14155550199",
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
                        CallTurn(id: "tp1", who: .them, words: "Valencia Pharmacy, press 2 for prescriptions."),
                        CallTurn(id: "tp2", who: .dtmf, words: "2"),
                        CallTurn(id: "tp3", who: .bluebox, words: "\(outboundOpening) Checking if today's pickup is ready and when the counter closes."),
                        CallTurn(id: "tp4", who: .them, words: "Yes, it's ready right now and we're open until 8 PM."),
                    ],
                    targetLabel: "Valencia Pharmacy"
                ),
            ]
            recomputeSummary(&state)

        case .signOut:
            let baseURL = state.apiBaseURL
            let callerName = state.callerName
            state = MultiCallState(
                session: .signedOut,
                apiBaseURL: baseURL,
                callerName: callerName
            )

        case .setAPIBaseURL(let raw):
            state.apiBaseURL = BlueboxAPIClient.sanitizeBaseURLString(raw)

        case .setCallerName(let name):
            state.callerName = String(name.prefix(60))

        case .selectVoice(let voiceId):
            state.selectedVoiceId = voiceId

        case .enqueueTarget(let target):
            guard !state.queuedTargets.contains(where: { $0.e164 == target.e164 }) else { return }
            state.queuedTargets.append(target)

        case .removeQueuedTarget(let id):
            state.queuedTargets.removeAll { $0.id == id }

        case .replaceQueuedTargets(let targets):
            var seen = Set<String>()
            state.queuedTargets = targets.filter { seen.insert($0.e164).inserted }

        case .clearQueuedTargets:
            state.queuedTargets.removeAll()

        case .syncCalls(let open, let summary, let calls):
            let existingLabels = Dictionary(uniqueKeysWithValues: state.calls.compactMap { call in
                call.targetLabel.map { (call.id, $0) }
            })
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
            state.calls[idx].turns.append(turn)

        case .sendDTMF(let callId, let digits):
            guard let idx = state.calls.firstIndex(where: { $0.id == callId }) else { return }
            let clean = digits.filter { "0123456789*#ABCDwW".contains($0) }
            guard !clean.isEmpty else { return }
            state.calls[idx].turns.append(CallTurn(who: .dtmf, words: clean))

        case .markCallEnding(let callId):
            guard let idx = state.calls.firstIndex(where: { $0.id == callId }) else { return }
            state.calls[idx].ending = true

        case .settleCallEnded(let callId, let seconds, let result, let failed, let endedAt):
            guard let idx = state.calls.firstIndex(where: { $0.id == callId }) else { return }
            let bounded = min(max(seconds, 0), state.calls[idx].maxSeconds)
            let charged = failed ? 0 : min(state.calls[idx].reservedMicros, bounded * 1_500)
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
                let charged = min(state.calls[idx].reservedMicros, bounded * 1_500)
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

        case .addNumber(let number):
            state.numbers.removeAll { $0.id == number.id }
            state.numbers.append(number)

        case .removeNumber(let id):
            state.numbers.removeAll { $0.id == id }

        case .syncWallet(let wallet):
            state.wallet = wallet
            recomputeSummary(&state)

        case .setAutoRefill(let isOn, let limitMicros):
            let clamped = min(max(limitMicros, KeepGoingView.oneStepMicros), KeepGoingView.maxLimitMicros)
            state.wallet.keepGoing.isOn = isOn
            state.wallet.keepGoing.limit = clamped
            state.wallet.keepGoing.problem = nil

        case .applyDemoTopUp(let item):
            state.wallet.left += item.creditMicros
            if item == .bluebox {
                state.wallet.plan.item = .bluebox
                state.wallet.plan.open = true
                state.wallet.plan.ending = false
            }
            recomputeSummary(&state)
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
