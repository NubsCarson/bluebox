import Foundation

// MARK: - Phone Auth (0020/0021: apps/cloud/src/access/phone-auth.vibe)

public struct PhoneAuthStartRequest: Codable, Equatable, Sendable {
    public let phone: String
    public let agentPairCode: String?

    public init(phone: String, agentPairCode: String? = nil) {
        self.phone = phone
        self.agentPairCode = agentPairCode
    }
}

public struct PhoneAuthStartResponse: Codable, Equatable, Sendable {
    public let challengeId: String
    public let phoneMasked: String
    public let expiresAt: Int

    public init(challengeId: String, phoneMasked: String, expiresAt: Int) {
        self.challengeId = challengeId
        self.phoneMasked = phoneMasked
        self.expiresAt = expiresAt
    }
}

public struct PhoneAuthVerifyRequest: Codable, Equatable, Sendable {
    public let challengeId: String
    public let code: String

    public init(challengeId: String, code: String) {
        self.challengeId = challengeId
        self.code = code
    }
}

public struct PhoneAuthVerifyResponse: Codable, Equatable, Sendable {
    public let accountId: String
    public let isNewAccount: Bool
    public let phoneMasked: String
    public let verifiedCallerId: String
    public let freeCallEligible: Bool
    public let agentPaired: Bool

    public var verifiedCallerIdReady: Bool {
        !verifiedCallerId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    public init(
        accountId: String,
        isNewAccount: Bool,
        phoneMasked: String,
        verifiedCallerId: String,
        freeCallEligible: Bool,
        agentPaired: Bool
    ) {
        self.accountId = accountId
        self.isNewAccount = isNewAccount
        self.phoneMasked = phoneMasked
        self.verifiedCallerId = verifiedCallerId
        self.freeCallEligible = freeCallEligible
        self.agentPaired = agentPaired
    }
}

// MARK: - Cloud Calls (0020: apps/cloud/src/calls/calls.vibe & book.vibe)

public enum CallDirection: String, Codable, Equatable, Sendable {
    case inbound
    case outbound
}

public enum CarrierKind: String, Codable, Equatable, Sendable {
    case telnyx
    case twilio
}

public enum CloudCallStatus: String, Codable, Equatable, Sendable {
    case starting
    case ringing
    case talking
    case done
    case failed

    public var isActive: Bool {
        switch self {
        case .starting, .ringing, .talking:
            return true
        case .done, .failed:
            return false
        }
    }

    public var displayLabel: String {
        switch self {
        case .starting: return "Connecting"
        case .ringing: return "Ringing"
        case .talking: return "Live"
        case .done: return "Ended"
        case .failed: return "Failed"
        }
    }
}

public enum CallTurnSpeaker: String, Codable, Equatable, Sendable {
    case bluebox
    case them
    case dtmf
}

public struct CallTurn: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let who: CallTurnSpeaker
    public let words: String

    enum CodingKeys: String, CodingKey {
        case who
        case words
    }

    public init(id: String = UUID().uuidString, who: CallTurnSpeaker, words: String) {
        self.id = id
        self.who = who
        self.words = words
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let who = try container.decode(CallTurnSpeaker.self, forKey: .who)
        let words = try container.decode(String.self, forKey: .words)
        self.id = "\(who.rawValue):\(words)"
        self.who = who
        self.words = words
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(who, forKey: .who)
        try container.encode(words, forKey: .words)
    }
}

public struct CloudCallRecord: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let accountId: String
    public let direction: CallDirection
    public let carrier: CarrierKind
    public let fromNumber: String
    public let toNumber: String
    public let callerName: String
    public let task: String
    public let voice: String
    public var status: CloudCallStatus
    public let carrierCallId: String?
    public let reservedMicros: Int
    public var chargedMicros: Int
    public var seconds: Int
    public let maxSeconds: Int
    public let day: Int
    public var broke: Bool
    public var ending: Bool
    public var result: String
    public let createdAt: Int
    public var endedAt: Int?
    public var turns: [CallTurn]

    /// Optional local display label (e.g. "Mission Plumbing Co.") for demo & batch targets.
    public var targetLabel: String?

    enum CodingKeys: String, CodingKey {
        case id, accountId, direction, carrier, fromNumber, toNumber, callerName, task, voice, status
        case carrierCallId, reservedMicros, chargedMicros, seconds, maxSeconds, day, broke, ending
        case result, createdAt, endedAt, turns
    }

    public var isActive: Bool {
        status.isActive
    }

    public var counterpartyNumber: String {
        direction == .outbound ? toNumber : fromNumber
    }

    public var displayTitle: String {
        if let label = targetLabel?.trimmingCharacters(in: .whitespacesAndNewlines), !label.isEmpty {
            return label
        }
        return PhoneNumberNormalizer.formatDisplay(counterpartyNumber)
    }

    public init(
        id: String,
        accountId: String,
        direction: CallDirection,
        carrier: CarrierKind = .telnyx,
        fromNumber: String,
        toNumber: String,
        callerName: String,
        task: String,
        voice: String,
        status: CloudCallStatus,
        carrierCallId: String? = nil,
        reservedMicros: Int = 900_000,
        chargedMicros: Int = 0,
        seconds: Int = 0,
        maxSeconds: Int = 600,
        day: Int = 0,
        broke: Bool = false,
        ending: Bool = false,
        result: String = "",
        createdAt: Int,
        endedAt: Int? = nil,
        turns: [CallTurn] = [],
        targetLabel: String? = nil
    ) {
        self.id = id
        self.accountId = accountId
        self.direction = direction
        self.carrier = carrier
        self.fromNumber = fromNumber
        self.toNumber = toNumber
        self.callerName = callerName
        self.task = task
        self.voice = voice
        self.status = status
        self.carrierCallId = carrierCallId
        self.reservedMicros = reservedMicros
        self.chargedMicros = chargedMicros
        self.seconds = seconds
        self.maxSeconds = maxSeconds
        self.day = day
        self.broke = broke
        self.ending = ending
        self.result = result
        self.createdAt = createdAt
        self.endedAt = endedAt
        self.turns = turns
        self.targetLabel = targetLabel
    }
}

public struct CloudCallAccountSummary: Codable, Equatable, Sendable {
    public var reservedMicros: Int
    public var spentMicros: Int
    public var activeInbound: Int
    public var activeOutbound: Int
    public var availableMicros: Int

    public init(
        reservedMicros: Int = 0,
        spentMicros: Int = 0,
        activeInbound: Int = 0,
        activeOutbound: Int = 0,
        availableMicros: Int = 9_990_000
    ) {
        self.reservedMicros = reservedMicros
        self.spentMicros = spentMicros
        self.activeInbound = activeInbound
        self.activeOutbound = activeOutbound
        self.availableMicros = availableMicros
    }
}

public struct ListCallsResponse: Codable, Equatable, Sendable {
    public let open: Bool
    public let summary: CloudCallAccountSummary
    public let calls: [CloudCallRecord]

    public init(open: Bool, summary: CloudCallAccountSummary, calls: [CloudCallRecord]) {
        self.open = open
        self.summary = summary
        self.calls = calls
    }
}

public struct StartOutboundCallRequest: Codable, Equatable, Sendable {
    public let to: String
    public let task: String
    public let callerName: String
    public let from: String?
    public let voice: String?
    public let maxSeconds: Int?
    public let carrier: CarrierKind?

    public init(
        to: String,
        task: String,
        callerName: String,
        from: String? = nil,
        voice: String? = nil,
        maxSeconds: Int? = nil,
        carrier: CarrierKind? = nil
    ) {
        self.to = to
        self.task = task
        self.callerName = callerName
        self.from = from
        self.voice = voice
        self.maxSeconds = maxSeconds
        self.carrier = carrier
    }
}

public struct StartOutboundCallResponse: Codable, Equatable, Sendable {
    public let callId: String
    public let carrier: CarrierKind
    public let carrierCallId: String
    public let fromNumber: String
    public let toNumber: String

    public init(
        callId: String,
        carrier: CarrierKind,
        carrierCallId: String,
        fromNumber: String,
        toNumber: String
    ) {
        self.callId = callId
        self.carrier = carrier
        self.carrierCallId = carrierCallId
        self.fromNumber = fromNumber
        self.toNumber = toNumber
    }
}

public struct SendDTMFRequest: Codable, Equatable, Sendable {
    public let digits: String

    public init(digits: String) {
        self.digits = digits
    }
}

public struct SendDTMFResponse: Codable, Equatable, Sendable {
    public let ok: Bool
    public let digits: String
}

public struct OkResponse: Codable, Equatable, Sendable {
    public let ok: Bool
}

// MARK: - Numbers (apps/cloud/src/calls/number.vibe)

public enum PhoneNumberKind: String, Codable, Equatable, Sendable {
    case verifiedCallerId = "verified_caller_id"
    case dedicatedBluebox = "dedicated_bluebox"
}

public enum PhoneNumberStatus: String, Codable, Equatable, Sendable {
    case pending
    case active
    case released
}

public struct AccountPhoneNumber: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let accountId: String
    public let e164: String
    public let kind: PhoneNumberKind
    public let carrier: CarrierKind
    public let carrierNumberId: String?
    public let monthlyCents: Int
    public let status: PhoneNumberStatus
    public let inboundEnabled: Bool
    public let outboundEnabled: Bool
    public let isDefault: Bool
    public let verifiedAt: Int?
    public let createdAt: Int

    public init(
        id: String,
        accountId: String,
        e164: String,
        kind: PhoneNumberKind,
        carrier: CarrierKind = .telnyx,
        carrierNumberId: String? = nil,
        monthlyCents: Int,
        status: PhoneNumberStatus = .active,
        inboundEnabled: Bool,
        outboundEnabled: Bool,
        isDefault: Bool,
        verifiedAt: Int? = nil,
        createdAt: Int
    ) {
        self.id = id
        self.accountId = accountId
        self.e164 = e164
        self.kind = kind
        self.carrier = carrier
        self.carrierNumberId = carrierNumberId
        self.monthlyCents = monthlyCents
        self.status = status
        self.inboundEnabled = inboundEnabled
        self.outboundEnabled = outboundEnabled
        self.isDefault = isDefault
        self.verifiedAt = verifiedAt
        self.createdAt = createdAt
    }
}

public struct ListNumbersResponse: Codable, Equatable, Sendable {
    public let numbers: [AccountPhoneNumber]

    public init(numbers: [AccountPhoneNumber]) {
        self.numbers = numbers
    }
}

public struct VerifyNumberStartRequest: Codable, Equatable, Sendable {
    public let number: String
    public let channel: String

    public init(number: String, channel: String = "sms") {
        self.number = number
        self.channel = channel
    }
}

public struct VerifyNumberStartResponse: Codable, Equatable, Sendable {
    public let verificationId: String
    public let e164: String
    public let expiresAt: Int
}

public struct VerifyNumberConfirmRequest: Codable, Equatable, Sendable {
    public let verificationId: String
    public let code: String

    public init(verificationId: String, code: String) {
        self.verificationId = verificationId
        self.code = code
    }
}

public struct NumberResponse: Codable, Equatable, Sendable {
    public let number: AccountPhoneNumber
}

public struct ProvisionDedicatedNumberRequest: Codable, Equatable, Sendable {
    public let carrier: CarrierKind?
    public let areaCode: String?

    public init(carrier: CarrierKind? = nil, areaCode: String? = nil) {
        self.carrier = carrier
        self.areaCode = areaCode
    }
}

// MARK: - Wallet, Plan & Auto-Refill (apps/cloud/src/money/calls.vibe & packages/core/gen/core__plans.ts)

public enum CloudCheckoutItem: String, Codable, Equatable, CaseIterable, Sendable, Identifiable {
    case bluebox = "Bluebox"
    case topUp10 = "TopUp10"
    case topUp25 = "TopUp25"
    case topUp100 = "TopUp100"

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .bluebox: return "Bluebox Plan"
        case .topUp10: return "$10 Top-Up"
        case .topUp25: return "$25 Top-Up"
        case .topUp100: return "$100 Top-Up"
        }
    }

    public var priceCents: Int {
        switch self {
        case .bluebox: return 999
        case .topUp10: return 1_000
        case .topUp25: return 2_500
        case .topUp100: return 10_000
        }
    }

    public var priceLabel: String {
        switch self {
        case .bluebox: return "$9.99/mo"
        case .topUp10: return "$10"
        case .topUp25: return "$25"
        case .topUp100: return "$100"
        }
    }

    public var creditMicros: Int {
        priceCents * 10_000
    }

    public var isMonthly: Bool {
        self == .bluebox
    }
}

public struct CheckoutRequest: Codable, Equatable, Sendable {
    public let item: CloudCheckoutItem

    public init(item: CloudCheckoutItem) {
        self.item = item
    }
}

public struct CheckoutResponse: Codable, Equatable, Sendable {
    public let url: String
}

public struct KeepGoingUpdateRequest: Codable, Equatable, Sendable {
    public let on: Bool
    public let limit: Int?

    public init(on: Bool, limit: Int? = nil) {
        self.on = on
        self.limit = limit
    }
}

public struct KeepGoingView: Codable, Equatable, Sendable {
    public var isOn: Bool
    public var limit: Int
    public var addedThisMonth: Int
    public var problem: String?

    public static let oneStepMicros = 10_000_000
    public static let defaultLimitMicros = 30_000_000
    public static let maxLimitMicros = 200_000_000

    public init(
        isOn: Bool = false,
        limit: Int = KeepGoingView.defaultLimitMicros,
        addedThisMonth: Int = 0,
        problem: String? = nil
    ) {
        self.isOn = isOn
        self.limit = limit
        self.addedThisMonth = addedThisMonth
        self.problem = problem
    }
}

public struct WalletPlanView: Codable, Equatable, Sendable {
    public var item: CloudCheckoutItem?
    public var paidUntil: Int
    public var ending: Bool
    public var open: Bool
    public var cardSaidNo: Bool

    public init(
        item: CloudCheckoutItem? = nil,
        paidUntil: Int = 0,
        ending: Bool = false,
        open: Bool = false,
        cardSaidNo: Bool = false
    ) {
        self.item = item
        self.paidUntil = paidUntil
        self.ending = ending
        self.open = open
        self.cardSaidNo = cardSaidNo
    }
}

public struct FreeCallView: Codable, Equatable, Sendable {
    public var answer: String
    public var triesLeft: Int

    public init(answer: String = "ItIsThere", triesLeft: Int = 1) {
        self.answer = answer
        self.triesLeft = triesLeft
    }
}

public struct WalletView: Codable, Equatable, Sendable {
    public var left: Int
    public var held: Int
    public var usedToday: Int
    public var dayLimit: Int
    public var dayLimitToday: Int
    public var stopped: Bool
    public var frozen: Bool
    public var disputed: Bool
    public var plan: WalletPlanView
    public var keepGoing: KeepGoingView
    public var freeCall: FreeCallView

    public var estimatedMinutesLeft: Int {
        max(0, left / 100_000)
    }

    public init(
        left: Int = 9_990_000,
        held: Int = 0,
        usedToday: Int = 0,
        dayLimit: Int = 50_000_000,
        dayLimitToday: Int = 50_000_000,
        stopped: Bool = false,
        frozen: Bool = false,
        disputed: Bool = false,
        plan: WalletPlanView = WalletPlanView(item: .bluebox, paidUntil: 1_800_000_000, ending: false, open: true, cardSaidNo: false),
        keepGoing: KeepGoingView = KeepGoingView(isOn: false, limit: KeepGoingView.defaultLimitMicros, addedThisMonth: 0, problem: nil),
        freeCall: FreeCallView = FreeCallView(answer: "ItIsThere", triesLeft: 1)
    ) {
        self.left = left
        self.held = held
        self.usedToday = usedToday
        self.dayLimit = dayLimit
        self.dayLimitToday = dayLimitToday
        self.stopped = stopped
        self.frozen = frozen
        self.disputed = disputed
        self.plan = plan
        self.keepGoing = keepGoing
        self.freeCall = freeCall
    }
}

// MARK: - Voices (apps/cloud/src/voices/ready.ts)

public struct VoiceOption: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let subtitle: String
    public let isOwnVoice: Bool

    public init(id: String, name: String, subtitle: String, isOwnVoice: Bool = false) {
        self.id = id
        self.name = name
        self.subtitle = subtitle
        self.isOwnVoice = isOwnVoice
    }

    public static let readyCatalog: [VoiceOption] = [
        VoiceOption(id: "ready_skylar", name: "Skylar", subtitle: "Warm and friendly · US woman"),
        VoiceOption(id: "ready_jacqueline", name: "Jacqueline", subtitle: "Pleasant and clear · US woman"),
        VoiceOption(id: "ready_gemma", name: "Gemma", subtitle: "Pleasant and calm · UK woman"),
        VoiceOption(id: "ready_daniel", name: "Daniel", subtitle: "Calm and steady · US man"),
        VoiceOption(id: "ready_archie", name: "Archie", subtitle: "Calm and steady · UK man"),
        VoiceOption(id: "own_voice", name: "Your Voice", subtitle: "Your cloned voice", isOwnVoice: true),
    ]

    public static func displayName(for id: String) -> String {
        readyCatalog.first(where: { $0.id == id })?.name ?? (id == "ready" ? "Skylar" : id)
    }
}

// MARK: - Call Policy Helpers (apps/cloud/src/calls/policy.ts)

public enum BlueboxCallPolicy {
    /// Natural opening line — NEVER announces "AI" upfront; answers truthfully only if asked directly.
    public static func openingLine(direction: CallDirection, callerName: String) -> String {
        let cleaned = callerName.trimmingCharacters(in: .whitespacesAndNewlines)
        switch direction {
        case .inbound:
            if cleaned.isEmpty {
                return "Hi, they can't get to the phone right now. Who's calling and how can I help?"
            }
            return "Hi, \(cleaned) can't get to the phone right now. Who's calling and how can I help?"
        case .outbound:
            if cleaned.isEmpty {
                return "Hi, I'm calling to help with a quick request."
            }
            return "Hi, I'm calling for \(cleaned)."
        }
    }

    public static func formatCurrency(micros: Int) -> String {
        let dollars = Double(micros) / 1_000_000.0
        return String(format: "$%.2f", dollars)
    }

    public static func formatDuration(seconds: Int) -> String {
        let clamped = max(0, seconds)
        let mins = clamped / 60
        let secs = clamped % 60
        return String(format: "%d:%02d", mins, secs)
    }
}

// MARK: - Error Refusal Body (packages/core/src/cloud.vibe)

public struct CloudRefusalBody: Codable, Equatable, Sendable {
    public let error: String
    public let message: String?
    public let why: String?

    public var userMessage: String {
        if let why, !why.isEmpty { return why }
        if let message, !message.isEmpty { return message }
        return error
    }
}

// MARK: - Batch Target & Presets

public struct QueuedCallTarget: Equatable, Identifiable, Sendable {
    public let id: String
    public let label: String
    public let e164: String

    public init(id: String = UUID().uuidString, label: String, e164: String) {
        self.id = id
        self.label = label
        self.e164 = e164
    }

    public var displayName: String {
        let trimmed = label.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? PhoneNumberNormalizer.formatDisplay(e164) : trimmed
    }
}

public struct CallPreset: Equatable, Identifiable, Sendable {
    public let id: String
    public let title: String
    public let badge: String
    public let targets: [QueuedCallTarget]
    public let task: String
    public let recommendedVoiceId: String

    public static let defaults: [CallPreset] = [
        CallPreset(
            id: "three_plumbers",
            title: "Call 3 plumbers",
            badge: "3 parallel",
            targets: [
                QueuedCallTarget(id: "preset_p1", label: "Mission Plumbing", e164: "+14155550141"),
                QueuedCallTarget(id: "preset_p2", label: "Bay Area Drain Pros", e164: "+14155550142"),
                QueuedCallTarget(id: "preset_p3", label: "Sunset Pipe & Leak", e164: "+14155550143"),
            ],
            task: "Ask if they have a technician available today for a leaking kitchen sink and what their dispatch fee is.",
            recommendedVoiceId: "ready_skylar"
        ),
        CallPreset(
            id: "dinner_table",
            title: "Book dinner for 2",
            badge: "1 call",
            targets: [
                QueuedCallTarget(id: "preset_d1", label: "Tartine Bistro", e164: "+14155550188"),
            ],
            task: "Ask if they have a table for two tonight around 7:30 PM, and put it under Alex if open.",
            recommendedVoiceId: "ready_jacqueline"
        ),
        CallPreset(
            id: "pharmacy_rx",
            title: "Check pharmacy pickup",
            badge: "1 call",
            targets: [
                QueuedCallTarget(id: "preset_rx1", label: "Valencia Pharmacy", e164: "+14155550164"),
            ],
            task: "Check if the prescription pickup is ready and ask what time the pharmacy counter closes tonight.",
            recommendedVoiceId: "ready_daniel"
        ),
        CallPreset(
            id: "dentist_move",
            title: "Reschedule dentist",
            badge: "1 call",
            targets: [
                QueuedCallTarget(id: "preset_den1", label: "Pacific Dental Studio", e164: "+14155550175"),
            ],
            task: "Ask for their earliest afternoon opening next week to move a routine cleaning appointment.",
            recommendedVoiceId: "ready_gemma"
        ),
    ]
}
