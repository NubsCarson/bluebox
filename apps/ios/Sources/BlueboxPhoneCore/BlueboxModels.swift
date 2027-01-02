import Foundation

// MARK: - Canonical Server Contract Constants (`packages/core/src/cloud.vibe`, `apps/cloud/src/calls/`)

public enum BlueboxCloudContract {
    /// Must match `CLOUD_WORDS_VERSION` in `packages/core/src/cloud.vibe`.
    public static let cloudWordsVersion: Int = 2
    /// Must match `MAX_TASK_LETTERS` in `apps/cloud/src/calls/calls.vibe` & `v1.vibe`.
    public static let maxTaskLetters: Int = 500
    /// Must match `1_500` micros/sec reserve in `apps/cloud/src/calls/book.vibe`.
    public static let callReserveMicrosPerSecond: Int = 1_500
    /// Default 10-minute cap (`600` seconds) & minimum callable window (`60` seconds).
    public static let defaultMaxCallSeconds: Int = 600
    public static let minCallSeconds: Int = 60

    public static let termsURL = URL(string: "https://blueboxphone.com/terms")!
    public static let privacyURL = URL(string: "https://app.blueboxphone.com/privacy")!
}

// MARK: - Email Sign-In Code Formatter (`apps/cloud/src/access/secrets.ts`)

/// Mirrors `newSignInCode` / `readSignInCode` in `apps/cloud/src/access/secrets.ts`:
/// 4 + 4 uppercase characters from `A-Z` and `2-9` (formatted as `ABCD-2345`).
public enum EmailSignInCodeFormatter {
    private static let allowedScalars: Set<Unicode.Scalar> = {
        let letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ23456789"
        return Set(letters.unicodeScalars)
    }()

    /// Filters user typing/paste into clean uppercase `XXXX-XXXX` (up to 8 valid characters).
    public static func formatDraft(_ raw: String) -> String {
        let filtered = raw.uppercased().unicodeScalars
            .filter { allowedScalars.contains($0) }
            .prefix(8)
        let chars = filtered.map(String.init)
        if chars.count > 4 {
            return chars.prefix(4).joined() + "-" + chars.dropFirst(4).joined()
        }
        return chars.joined()
    }

    /// Returns canonical `XXXX-XXXX` when the input contains exactly 8 valid characters (`A-Z` / `2-9`), else `nil`.
    public static func normalize(_ raw: String) -> String? {
        let stripped = raw.uppercased().unicodeScalars
            .filter { !CharacterSet.whitespacesAndNewlines.contains($0) && $0 != "-" }
        guard stripped.count == 8, stripped.allSatisfy({ allowedScalars.contains($0) }) else {
            return nil
        }
        let chars = stripped.map(String.init)
        return chars.prefix(4).joined() + "-" + chars.dropFirst(4).joined()
    }
}

// MARK: - Server Health & Capabilities (`GET /v1/health`)

public struct CloudCapabilities: Codable, Equatable, Sendable {
    public var voice: Bool
    public var ears: Bool
    public var brain: Bool
    public var find: Bool
    public var cloudCalls: Bool
    public var phoneSmsAuth: Bool
    public var remoteMcp: Bool

    enum CodingKeys: String, CodingKey {
        case voice, ears, brain, find
        case cloudCalls = "cloud_calls"
        case phoneSmsAuth = "phone_sms_auth"
        case remoteMcp = "remote_mcp"
    }

    public init(
        voice: Bool = true,
        ears: Bool = true,
        brain: Bool = true,
        find: Bool = true,
        cloudCalls: Bool = true,
        phoneSmsAuth: Bool = false,
        remoteMcp: Bool = true
    ) {
        self.voice = voice
        self.ears = ears
        self.brain = brain
        self.find = find
        self.cloudCalls = cloudCalls
        self.phoneSmsAuth = phoneSmsAuth
        self.remoteMcp = remoteMcp
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.voice = try c.decodeIfPresent(Bool.self, forKey: .voice) ?? false
        self.ears = try c.decodeIfPresent(Bool.self, forKey: .ears) ?? false
        self.brain = try c.decodeIfPresent(Bool.self, forKey: .brain) ?? false
        self.find = try c.decodeIfPresent(Bool.self, forKey: .find) ?? false
        self.cloudCalls = try c.decodeIfPresent(Bool.self, forKey: .cloudCalls) ?? false
        self.phoneSmsAuth = try c.decodeIfPresent(Bool.self, forKey: .phoneSmsAuth) ?? false
        self.remoteMcp = try c.decodeIfPresent(Bool.self, forKey: .remoteMcp) ?? false
    }
}

public struct CloudHealthResponse: Codable, Equatable, Sendable {
    public let ok: Bool
    public let service: String?
    public let apiVersion: String?
    public let capabilities: CloudCapabilities

    enum CodingKeys: String, CodingKey {
        case ok, service, capabilities
        case apiVersion = "api_version"
    }

    public init(
        ok: Bool,
        service: String? = "bluebox-cloud",
        apiVersion: String? = "v1",
        capabilities: CloudCapabilities = CloudCapabilities()
    ) {
        self.ok = ok
        self.service = service
        self.apiVersion = apiVersion
        self.capabilities = capabilities
    }
}

// MARK: - Offer / Availability Status (`GET /api/cloud/offer` — pricing fields intentionally omitted)

public enum MailGoesTo: String, Codable, Equatable, Sendable {
    case everybody = "Everybody"
    case peopleWithAnAccount = "PeopleWithAnAccount"
    case nobody = "Nobody"
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = MailGoesTo(rawValue: raw) ?? .unknown
    }
}

public struct CloudOfferResponse: Codable, Equatable, Sendable {
    public let signupsOpen: Bool
    public let mailGoesTo: MailGoesTo
    public let stopped: Bool
    public let robotCheck: String?

    enum CodingKeys: String, CodingKey {
        case signupsOpen, mailGoesTo, stopped, robotCheck
    }

    public init(
        signupsOpen: Bool = true,
        mailGoesTo: MailGoesTo = .everybody,
        stopped: Bool = false,
        robotCheck: String? = nil
    ) {
        self.signupsOpen = signupsOpen
        self.mailGoesTo = mailGoesTo
        self.stopped = stopped
        self.robotCheck = robotCheck
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.signupsOpen = try c.decodeIfPresent(Bool.self, forKey: .signupsOpen) ?? false
        self.mailGoesTo = try c.decodeIfPresent(MailGoesTo.self, forKey: .mailGoesTo) ?? .everybody
        self.stopped = try c.decodeIfPresent(Bool.self, forKey: .stopped) ?? false
        let rawRobot = try c.decodeIfPresent(String.self, forKey: .robotCheck)?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.robotCheck = (rawRobot?.isEmpty == false) ? rawRobot : nil
    }
}

// MARK: - Email Sign-In & Account (`apps/cloud/src/access/calls.vibe` & `sign-in.vibe`)

public struct EmailCodeStartRequest: Codable, Equatable, Sendable {
    public let email: String
    public let robotCheck: String?

    public init(email: String, robotCheck: String? = nil) {
        self.email = email
        self.robotCheck = robotCheck
    }
}

public struct EmailCodeStartResponse: Codable, Equatable, Sendable {
    public let codeId: String
    public let mailGoesTo: MailGoesTo

    public init(codeId: String, mailGoesTo: MailGoesTo) {
        self.codeId = codeId
        self.mailGoesTo = mailGoesTo
    }
}

public struct EmailSessionCreateRequest: Codable, Equatable, Sendable {
    public let codeId: String
    public let code: String
    public let agreed: Int?

    public init(codeId: String, code: String, agreed: Int? = nil) {
        self.codeId = codeId
        self.code = code
        self.agreed = agreed
    }
}

public struct AccountView: Codable, Equatable, Sendable {
    public let id: String
    public let email: String
    public let owner: Bool

    enum CodingKeys: String, CodingKey {
        case id, email, owner
    }

    public init(id: String, email: String, owner: Bool = false) {
        self.id = id
        self.email = email
        self.owner = owner
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.email = try c.decodeIfPresent(String.self, forKey: .email) ?? ""
        self.owner = try c.decodeIfPresent(Bool.self, forKey: .owner) ?? false
    }
}

// MARK: - Phone Auth (`apps/cloud/src/access/phone-auth.vibe`, gated by `phone_sms_auth`)

public struct PhoneAuthStartRequest: Codable, Equatable, Sendable {
    public let phone: String
    public let agentPairCode: String?
    public let robotCheck: String?

    public init(phone: String, agentPairCode: String? = nil, robotCheck: String? = nil) {
        self.phone = phone
        self.agentPairCode = agentPairCode
        self.robotCheck = robotCheck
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
        freeCallEligible: Bool = false,
        agentPaired: Bool = false
    ) {
        self.accountId = accountId
        self.isNewAccount = isNewAccount
        self.phoneMasked = phoneMasked
        self.verifiedCallerId = verifiedCallerId
        self.freeCallEligible = freeCallEligible
        self.agentPaired = agentPaired
    }
}

// MARK: - Cloud Calls (`apps/cloud/src/calls/calls.vibe` & `/v1/calls`)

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
        self.id = UUID().uuidString
        self.who = who
        self.words = words
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(who, forKey: .who)
        try container.encode(words, forKey: .words)
    }

    /// Returns a copy carrying a deterministic positional identifier so repeated identical sentences never collide in SwiftUI.
    public func withPositionalId(index: Int) -> CallTurn {
        CallTurn(id: "turn_\(index)_\(who.rawValue)", who: who, words: words)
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

    /// Optional local display label (e.g. "Tartine Bistro").
    public var targetLabel: String?

    enum CodingKeys: String, CodingKey {
        case id, accountId, direction, carrier, fromNumber, toNumber, callerName, task, voice, status
        case carrierCallId, reservedMicros, chargedMicros, seconds, maxSeconds, day, broke, ending
        case result, createdAt, endedAt, turns
        // `/v1/calls` snake_case alternates
        case from, to
        case caller_name, carrier_call_id, reserved_micros, charged_micros, max_seconds, created_at, ended_at
    }

    public var isActive: Bool {
        status.isActive
    }

    public var counterpartyNumber: String {
        direction == .outbound ? toNumber : fromNumber
    }

    /// True after the backend 7-day privacy purge clears numbers, task, result, and turns (`tidyCloudCalls`).
    public var isPurgedOlderCall: Bool {
        !isActive && counterpartyNumber.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && (targetLabel?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
    }

    public var displayTitle: String {
        if let label = targetLabel?.trimmingCharacters(in: .whitespacesAndNewlines), !label.isEmpty {
            return label
        }
        let number = counterpartyNumber.trimmingCharacters(in: .whitespacesAndNewlines)
        if !number.isEmpty {
            return PhoneNumberNormalizer.formatDisplay(number)
        }
        if createdAt > 0 {
            let date = Date(timeIntervalSince1970: TimeInterval(createdAt))
            let formatter = DateFormatter()
            formatter.dateStyle = .medium
            formatter.timeStyle = .none
            return "Older call · \(formatter.string(from: date))"
        }
        return "Older call"
    }

    /// Plain-text summary & transcript suitable for Copy / Share sheet.
    public func formattedTranscriptForSharing(voices: [VoiceOption]) -> String {
        let numberSuffix = counterpartyNumber.isEmpty ? "" : " (\(PhoneNumberNormalizer.formatDisplay(counterpartyNumber)))"
        var lines: [String] = [
            "Bluebox Call · \(displayTitle)\(numberSuffix)",
            "Direction: \(direction.rawValue.capitalized) · Duration: \(BlueboxCallPolicy.formatDuration(seconds: seconds)) · Voice: \(VoiceOption.displayName(for: voice, catalog: voices))",
        ]
        if !result.isEmpty {
            lines.append("Result: \(result)")
        } else if isPurgedOlderCall {
            lines.append("Call details and transcript were deleted automatically after 7 days.")
        }
        if !turns.isEmpty {
            lines.append("")
            for turn in turns {
                switch turn.who {
                case .bluebox: lines.append("Bluebox: \(turn.words)")
                case .them: lines.append("\(direction == .inbound ? "Caller" : "Them"): \(turn.words)")
                case .dtmf: lines.append("[Pressed \(turn.words)]")
                }
            }
        }
        return lines.joined(separator: "\n")
    }

    public init(
        id: String,
        accountId: String = "",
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

    /// Decodes both camelCase (`/api/cloud/calls`) and snake_case (`/v1/calls`) cleanly, assigning unique positional IDs to turns.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.accountId = try c.decodeIfPresent(String.self, forKey: .accountId) ?? ""
        self.direction = try c.decode(CallDirection.self, forKey: .direction)
        self.carrier = try c.decodeIfPresent(CarrierKind.self, forKey: .carrier) ?? .telnyx
        self.fromNumber = try c.decodeIfPresent(String.self, forKey: .fromNumber)
            ?? (try c.decodeIfPresent(String.self, forKey: .from))
            ?? ""
        self.toNumber = try c.decodeIfPresent(String.self, forKey: .toNumber)
            ?? (try c.decodeIfPresent(String.self, forKey: .to))
            ?? ""
        self.callerName = try c.decodeIfPresent(String.self, forKey: .callerName)
            ?? (try c.decodeIfPresent(String.self, forKey: .caller_name))
            ?? ""
        self.task = try c.decodeIfPresent(String.self, forKey: .task) ?? ""
        self.voice = try c.decodeIfPresent(String.self, forKey: .voice) ?? "ready_skylar"
        self.status = try c.decode(CloudCallStatus.self, forKey: .status)
        self.carrierCallId = try c.decodeIfPresent(String.self, forKey: .carrierCallId)
            ?? (try c.decodeIfPresent(String.self, forKey: .carrier_call_id))
        self.reservedMicros = try c.decodeIfPresent(Int.self, forKey: .reservedMicros)
            ?? (try c.decodeIfPresent(Int.self, forKey: .reserved_micros))
            ?? 0
        self.chargedMicros = try c.decodeIfPresent(Int.self, forKey: .chargedMicros)
            ?? (try c.decodeIfPresent(Int.self, forKey: .charged_micros))
            ?? 0
        self.seconds = try c.decodeIfPresent(Int.self, forKey: .seconds) ?? 0
        self.maxSeconds = try c.decodeIfPresent(Int.self, forKey: .maxSeconds)
            ?? (try c.decodeIfPresent(Int.self, forKey: .max_seconds))
            ?? 600
        self.day = try c.decodeIfPresent(Int.self, forKey: .day) ?? 0
        self.broke = try c.decodeIfPresent(Bool.self, forKey: .broke) ?? false
        self.ending = try c.decodeIfPresent(Bool.self, forKey: .ending) ?? false
        self.result = try c.decodeIfPresent(String.self, forKey: .result) ?? ""
        self.createdAt = try c.decodeIfPresent(Int.self, forKey: .createdAt)
            ?? (try c.decodeIfPresent(Int.self, forKey: .created_at))
            ?? 0
        self.endedAt = try c.decodeIfPresent(Int.self, forKey: .endedAt)
            ?? (try c.decodeIfPresent(Int.self, forKey: .ended_at))
        let rawTurns = try c.decodeIfPresent([CallTurn].self, forKey: .turns) ?? []
        self.turns = rawTurns.enumerated().map { idx, turn in
            turn.withPositionalId(index: idx)
        }
        self.targetLabel = nil
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(accountId, forKey: .accountId)
        try c.encode(direction, forKey: .direction)
        try c.encode(carrier, forKey: .carrier)
        try c.encode(fromNumber, forKey: .fromNumber)
        try c.encode(toNumber, forKey: .toNumber)
        try c.encode(callerName, forKey: .callerName)
        try c.encode(task, forKey: .task)
        try c.encode(voice, forKey: .voice)
        try c.encode(status, forKey: .status)
        try c.encodeIfPresent(carrierCallId, forKey: .carrierCallId)
        try c.encode(reservedMicros, forKey: .reservedMicros)
        try c.encode(chargedMicros, forKey: .chargedMicros)
        try c.encode(seconds, forKey: .seconds)
        try c.encode(maxSeconds, forKey: .maxSeconds)
        try c.encode(day, forKey: .day)
        try c.encode(broke, forKey: .broke)
        try c.encode(ending, forKey: .ending)
        try c.encode(result, forKey: .result)
        try c.encode(createdAt, forKey: .createdAt)
        try c.encodeIfPresent(endedAt, forKey: .endedAt)
        try c.encode(turns, forKey: .turns)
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
        availableMicros: Int = 0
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

    enum CodingKeys: String, CodingKey {
        case id, callId, carrier, carrierCallId, fromNumber, toNumber, from, to
    }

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

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.callId = try c.decodeIfPresent(String.self, forKey: .callId)
            ?? (try c.decode(String.self, forKey: .id))
        self.carrier = try c.decodeIfPresent(CarrierKind.self, forKey: .carrier) ?? .telnyx
        self.carrierCallId = try c.decodeIfPresent(String.self, forKey: .carrierCallId) ?? ""
        self.fromNumber = try c.decodeIfPresent(String.self, forKey: .fromNumber)
            ?? (try c.decodeIfPresent(String.self, forKey: .from))
            ?? ""
        self.toNumber = try c.decodeIfPresent(String.self, forKey: .toNumber)
            ?? (try c.decodeIfPresent(String.self, forKey: .to))
            ?? ""
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(callId, forKey: .callId)
        try c.encode(carrier, forKey: .carrier)
        try c.encode(carrierCallId, forKey: .carrierCallId)
        try c.encode(fromNumber, forKey: .fromNumber)
        try c.encode(toNumber, forKey: .toNumber)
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

// MARK: - Numbers (`apps/cloud/src/calls/number.vibe` — synced with PR #20 `releasing` status)

public enum PhoneNumberKind: String, Codable, Equatable, Sendable {
    case verifiedCallerId = "verified_caller_id"
    case dedicatedBluebox = "dedicated_bluebox"
}

public enum PhoneNumberStatus: Codable, Equatable, Sendable {
    case pending
    case active
    case releasing
    case released
    case unknown(String)

    public var rawValue: String {
        switch self {
        case .pending: return "pending"
        case .active: return "active"
        case .releasing: return "releasing"
        case .released: return "released"
        case .unknown(let value): return value
        }
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        let raw = try container.decode(String.self)
        switch raw {
        case "pending": self = .pending
        case "active": self = .active
        case "releasing": self = .releasing
        case "released": self = .released
        default: self = .unknown(raw)
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }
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

// MARK: - Read-Only Account Balance & Plan Status (Apple Guideline 3.1.3(f) Compliant)

public struct KeepGoingView: Codable, Equatable, Sendable {
    public var isOn: Bool
    public var limit: Int
    public var addedThisMonth: Int
    public var problem: String?

    public init(
        isOn: Bool = false,
        limit: Int = 30_000_000,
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
    public var item: String?
    public var paidUntil: Int
    public var ending: Bool
    public var open: Bool
    public var cardSaidNo: Bool

    public init(
        item: String? = nil,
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

    /// Whole callable seconds supported by the current available balance at `1_500` micros/sec (`book.vibe:624`).
    public var affordableCallSeconds: Int {
        max(0, left / BlueboxCloudContract.callReserveMicrosPerSecond)
    }

    /// Estimated whole callable minutes left based on the server's call reserve rate (`90_000` micros/min).
    public var estimatedMinutesLeft: Int {
        affordableCallSeconds / 60
    }

    /// Suggested `maxSeconds` to send when placing a call without auto-refill (capped at 600s, nil if below 60s).
    public var recommendedMaxCallSeconds: Int? {
        if keepGoing.isOn {
            return BlueboxCloudContract.defaultMaxCallSeconds
        }
        let secs = affordableCallSeconds
        guard secs >= BlueboxCloudContract.minCallSeconds else {
            return nil
        }
        return min(BlueboxCloudContract.defaultMaxCallSeconds, secs)
    }

    public init(
        left: Int = 0,
        held: Int = 0,
        usedToday: Int = 0,
        dayLimit: Int = 50_000_000,
        dayLimitToday: Int = 50_000_000,
        stopped: Bool = false,
        frozen: Bool = false,
        disputed: Bool = false,
        plan: WalletPlanView = WalletPlanView(),
        keepGoing: KeepGoingView = KeepGoingView()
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
    }
}

// MARK: - Voices (`GET /api/cloud/voices` + `apps/cloud/src/voices/ready.ts`)

public struct OwnVoiceView: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let createdAt: Int

    public init(id: String, name: String, createdAt: Int) {
        self.id = id
        self.name = name
        self.createdAt = createdAt
    }
}

public struct ReadyVoiceView: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let line: String

    public init(id: String, name: String, line: String) {
        self.id = id
        self.name = name
        self.line = line
    }
}

public struct VoicesView: Codable, Equatable, Sendable {
    public let voices: [OwnVoiceView]
    public let ready: [ReadyVoiceView]
    public let speaksUnasked: String?
    public let allowed: Int
    public let mayAdd: Bool
    public let maySpeak: Bool

    public init(
        voices: [OwnVoiceView],
        ready: [ReadyVoiceView],
        speaksUnasked: String? = nil,
        allowed: Int = 1,
        mayAdd: Bool = false,
        maySpeak: Bool = true
    ) {
        self.voices = voices
        self.ready = ready
        self.speaksUnasked = speaksUnasked
        self.allowed = allowed
        self.mayAdd = mayAdd
        self.maySpeak = maySpeak
    }

    public func toVoiceOptions() -> [VoiceOption] {
        let own = voices.map {
            VoiceOption(id: $0.id, name: $0.name, subtitle: "Your cloned voice", isOwnVoice: true)
        }
        let builtIn = ready.map {
            VoiceOption(id: $0.id, name: $0.name, subtitle: $0.line, isOwnVoice: false)
        }
        return own + builtIn
    }
}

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

    /// Official ready voices matching `apps/cloud/src/voices/ready.ts` (NO fake `"own_voice"` ID).
    public static let readyCatalog: [VoiceOption] = [
        VoiceOption(id: "ready_skylar", name: "Skylar", subtitle: "Warm and friendly · US woman"),
        VoiceOption(id: "ready_daniel", name: "Daniel", subtitle: "Calm and steady · US man"),
        VoiceOption(id: "ready_jacqueline", name: "Jacqueline", subtitle: "Pleasant and clear · US woman"),
        VoiceOption(id: "ready_gemma", name: "Gemma", subtitle: "Pleasant and calm · UK woman"),
        VoiceOption(id: "ready_archie", name: "Archie", subtitle: "Calm and steady · UK man"),
    ]

    /// Maps backend Cartesia `providerId` values (`book.vibe:563`) back to human-friendly voice names.
    private static let knownProviderNames: [String: String] = [
        "cartesia:db6b0ed5-d5d3-463d-ae85-518a07d3c2b4": "Skylar",
        "cartesia:47c38ca4-5f35-497b-b1a3-415245fb35e1": "Daniel",
        "cartesia:9626c31c-bec5-4cca-baa8-f8ba9e84c8bc": "Jacqueline",
        "cartesia:62ae83ad-4f6a-430b-af41-a9bede9286ca": "Gemma",
        "cartesia:ef191366-f52f-447a-a398-ed8c0f2943a1": "Archie",
    ]

    public static func displayName(for id: String, catalog: [VoiceOption] = readyCatalog) -> String {
        if let match = catalog.first(where: { $0.id == id }) {
            return match.name
        }
        if let readyMatch = readyCatalog.first(where: { $0.id == id }) {
            return readyMatch.name
        }
        if let mapped = knownProviderNames[id] {
            return mapped
        }
        if id == "ready" || id.isEmpty {
            return "Skylar"
        }
        if id.hasPrefix("cartesia:") || id.hasPrefix("own:") {
            if let own = catalog.first(where: \.isOwnVoice) {
                return own.name
            }
            return "Your Voice"
        }
        return id
    }
}

// MARK: - Call Policy Helpers (`apps/cloud/src/calls/policy.ts`)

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

    public static func formatDuration(seconds: Int) -> String {
        let clamped = max(0, seconds)
        let mins = clamped / 60
        let secs = clamped % 60
        return String(format: "%d:%02d", mins, secs)
    }
}

// MARK: - Error Refusal Body (`packages/core/src/cloud.vibe`)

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

// MARK: - Targets & Single-Call Presets (Sample numbers strictly for offline preview — NEVER dialed in live mode!)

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
    /// Sample preview target used ONLY in Offline Preview mode; live signed-in users get task-only presets.
    public let previewTarget: QueuedCallTarget
    public let task: String
    public let recommendedVoiceId: String

    public static let defaults: [CallPreset] = [
        CallPreset(
            id: "dinner_table",
            title: "Book dinner for 2",
            badge: "Restaurant",
            previewTarget: QueuedCallTarget(id: "preset_d1", label: "Tartine Bistro", e164: "+14155550188"),
            task: "Ask if they have a table for two tonight around 7:30 PM, and hold it under my name if open.",
            recommendedVoiceId: "ready_jacqueline"
        ),
        CallPreset(
            id: "plumber_slot",
            title: "Check plumber slot",
            badge: "Home",
            previewTarget: QueuedCallTarget(id: "preset_p1", label: "Mission Plumbing", e164: "+14155550141"),
            task: "Ask if they have a technician available today for a leaking kitchen sink and what their dispatch fee is.",
            recommendedVoiceId: "ready_skylar"
        ),
        CallPreset(
            id: "pharmacy_rx",
            title: "Check pharmacy pickup",
            badge: "Errand",
            previewTarget: QueuedCallTarget(id: "preset_rx1", label: "Valencia Pharmacy", e164: "+14155550164"),
            task: "Check if the prescription pickup is ready and ask what time the pharmacy counter closes tonight.",
            recommendedVoiceId: "ready_daniel"
        ),
        CallPreset(
            id: "dentist_move",
            title: "Reschedule dentist",
            badge: "Appointment",
            previewTarget: QueuedCallTarget(id: "preset_den1", label: "Pacific Dental Studio", e164: "+14155550175"),
            task: "Ask for their earliest afternoon opening next week to move a routine cleaning appointment.",
            recommendedVoiceId: "ready_gemma"
        ),
    ]
}
