import Foundation

/// Mirrors `apps/cloud/src/calls/number.vibe` (`readNumber`, `mayDialNumber`) and
/// `apps/cloud/src/access/phone-auth.vibe` (`maskPhoneNumber`) so client-side
/// validation and formatting match the verified Cloud Phone backend 1-for-1 (US-only).
public enum DialedNumberKind: String, Equatable, Sendable, Codable {
    case ordinaryNumber = "OrdinaryNumber"
    case emergencyNumber = "EmergencyNumber"
    case premiumNumber = "PremiumNumber"
    case abroadNumber = "AbroadNumber"
    case notANumber = "NotANumber"
}

public struct DialedNumber: Equatable, Sendable {
    public let kind: DialedNumberKind
    public let number: String

    public init(kind: DialedNumberKind, number: String) {
        self.kind = kind
        self.number = number
    }

    public var mayDial: Bool {
        kind == .ordinaryNumber
    }
}

public enum PhoneNumberNormalizer {
    private static let emergencyShortCodes: Set<String> = [
        "933", "988", "112", "999", "000", "110", "118", "119",
    ]

    /// Caribbean / non-US NANP + Canadian NANP area codes rejected by US-only `mayBeOffered`.
    private static let abroadAreas: Set<String> = [
        // Caribbean & Atlantic NANP
        "242", "246", "264", "268", "284", "345", "441", "473", "649",
        "658", "664", "721", "758", "767", "784", "809", "829", "849",
        "868", "869", "876",
        // Canada NANP (US-only per PR #20 `number.vibe:184`)
        "204", "226", "236", "249", "250", "263", "289", "306", "343",
        "354", "365", "367", "368", "382", "387", "403", "416", "418",
        "428", "431", "437", "438", "450", "468", "474", "506", "514",
        "519", "548", "579", "581", "584", "587", "604", "613", "639",
        "647", "672", "683", "705", "709", "742", "753", "778", "780",
        "782", "807", "819", "825", "867", "873", "879", "902", "905",
        "942",
    ]

    private static let premiumAreas: Set<String> = [
        "500", "521", "522", "523", "524", "525", "526", "527", "528", "529",
        "532", "533", "535", "538", "542", "543", "544", "545", "546", "547",
        "549", "550", "552", "553", "554", "556", "558", "566", "569", "577",
        "578", "588", "589", "600", "622", "633", "644", "655", "677", "688",
        "700", "710", "900",
    ]

    private static let premiumExchanges: Set<String> = ["976"]

    /// Normalizes a user-entered phone string according to `readNumber` in `number.vibe`.
    public static func readNumber(_ raw: String) -> DialedNumber {
        let typed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let removable = CharacterSet(charactersIn: " \t\n\r().-")
        let digits = typed.unicodeScalars.filter { !removable.contains($0) }.map(String.init).joined()

        guard !digits.isEmpty else {
            return DialedNumber(kind: .notANumber, number: "")
        }

        let hasLeadingPlus = digits.hasPrefix("+")
        let plain = hasLeadingPlus ? String(digits.dropFirst()) : digits
        guard !plain.isEmpty, plain.allSatisfy(\.isASCII), plain.allSatisfy(\.isNumber) else {
            return DialedNumber(kind: .notANumber, number: "")
        }

        // Emergency / N11 / international emergency short codes (`number.vibe:170`)
        if isEmergencyShortCode(plain) {
            return DialedNumber(kind: .emergencyNumber, number: plain)
        }

        // Non-NANP international numbers starting with '+'
        if hasLeadingPlus && !plain.hasPrefix("1") {
            let validLength = plain.count >= 7 && plain.count <= 15
            return DialedNumber(kind: validLength ? .abroadNumber : .notANumber, number: "+\(plain)")
        }

        let nanp: String
        if plain.count == 11 && plain.hasPrefix("1") {
            nanp = String(plain.dropFirst())
        } else if plain.count == 10 {
            nanp = plain
        } else {
            return DialedNumber(kind: .notANumber, number: "")
        }

        let chars = Array(nanp)
        let area = String(chars[0..<3])
        let exchange = String(chars[3..<6])
        let line = String(chars[6..<10])

        guard let areaFirst = chars[0].wholeNumberValue, areaFirst >= 2,
              let exchangeFirst = chars[3].wholeNumberValue, exchangeFirst >= 2,
              !isN11(area), !isN11(exchange) else {
            return DialedNumber(kind: .notANumber, number: "")
        }

        let e164 = "+1\(area)\(exchange)\(line)"
        if premiumAreas.contains(area) || premiumExchanges.contains(exchange) {
            return DialedNumber(kind: .premiumNumber, number: e164)
        }
        if abroadAreas.contains(area) {
            return DialedNumber(kind: .abroadNumber, number: e164)
        }
        return DialedNumber(kind: .ordinaryNumber, number: e164)
    }

    public static func mayDial(_ raw: String) -> Bool {
        readNumber(raw).mayDial
    }

    /// Returns a normalized `+1XXXXXXXXXX` string if and only if the number is a dialable US number.
    public static func normalizeUS(_ raw: String) -> String? {
        let parsed = readNumber(raw)
        return parsed.mayDial ? parsed.number : nil
    }

    /// Backward-compatible alias forwarding to `normalizeUS`.
    public static func normalizeUSCanada(_ raw: String) -> String? {
        normalizeUS(raw)
    }

    /// Mirrors `maskPhoneNumber` in `phone-auth.vibe`.
    public static func maskPhoneNumber(_ e164: String) -> String {
        let chars = Array(e164)
        if chars.count == 12,
           chars[0] == "+",
           chars[1] == "1",
           chars[2...].allSatisfy({ $0.isASCII && $0.isNumber }) {
            let tail = String(chars[5...])
            return "+1\u{2022}\u{2022}\u{2022}\(tail)"
        }
        let tail = String(e164.suffix(4))
        return "+\u{2022}\u{2022}\u{2022}\(tail)"
    }

    /// Formats `+14155550199` as `+1 (415) 555-0199` for clear display.
    public static func formatDisplay(_ raw: String) -> String {
        let parsed = readNumber(raw)
        let target = parsed.number.isEmpty ? raw : parsed.number
        let chars = Array(target)
        guard chars.count == 12, chars[0] == "+", chars[1] == "1" else {
            return target
        }
        let area = String(chars[2..<5])
        let exchange = String(chars[5..<8])
        let line = String(chars[8..<12])
        return "+1 (\(area)) \(exchange)-\(line)"
    }

    /// Human-readable validation explanation matching backend refusals.
    public static func validationMessage(for raw: String) -> String? {
        let parsed = readNumber(raw)
        switch parsed.kind {
        case .ordinaryNumber:
            return nil
        case .emergencyNumber:
            return "Emergency or short codes like \(parsed.number) cannot be dialed through Bluebox. Dial directly on your phone."
        case .premiumNumber:
            return "Premium-rate numbers cannot be dialed through Bluebox."
        case .abroadNumber:
            return "Bluebox currently calls ordinary US phone numbers (+1) only."
        case .notANumber:
            return "Enter a valid 10-digit US phone number."
        }
    }

    private static func isN11(_ threeDigits: String) -> Bool {
        let chars = Array(threeDigits)
        guard chars.count == 3, let first = chars[0].wholeNumberValue else { return false }
        return first >= 2 && chars[1] == "1" && chars[2] == "1"
    }

    private static func isEmergencyShortCode(_ plain: String) -> Bool {
        emergencyShortCodes.contains(plain) || isN11(plain)
    }
}
