import Foundation

/// Mirrors `apps/cloud/src/calls/number.vibe` (`readNumber`, `mayDialNumber`),
/// `spec/cloud/find.md` (`areasFrom200..areasFrom900`, `tollFreeAreas`, `mayBeOffered`),
/// and `apps/cloud/src/access/phone-auth.vibe` (`maskPhoneNumber`) 1-for-1 (US-only: 50 states + DC + toll-free).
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

    /// Exact US (50 states + Washington, D.C.) area code allowlist from `spec/cloud/find.md:34-86`.
    public static let americanAreas: Set<Int> = [
        // 200s
        201, 202, 203, 205, 206, 207, 208, 209, 210, 212, 213, 214, 215, 216, 217, 218, 219, 220, 223, 224, 225,
        227, 228, 229, 231, 234, 235, 239, 240, 248, 251, 252, 253, 254, 256, 260, 262, 267, 269, 270, 272, 274,
        276, 279, 281, 283,
        // 300s
        301, 302, 303, 304, 305, 307, 308, 309, 310, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 323, 324,
        325, 326, 327, 329, 330, 331, 332, 334, 336, 337, 339, 341, 346, 347, 350, 351, 352, 353, 357, 360, 361,
        363, 364, 369, 380, 385, 386,
        // 400s
        401, 402, 404, 405, 406, 407, 408, 409, 410, 412, 413, 414, 415, 417, 419, 423, 424, 425, 430, 432, 434,
        435, 436, 440, 442, 443, 445, 447, 448, 451, 457, 458, 463, 464, 465, 469, 470, 471, 472, 475, 478, 479,
        480, 483, 484,
        // 500s
        501, 502, 503, 504, 505, 507, 508, 509, 510, 512, 513, 515, 516, 517, 518, 520, 530, 531, 534, 539, 540,
        541, 551, 557, 559, 561, 562, 563, 564, 565, 567, 570, 571, 572, 573, 574, 575, 580, 582, 585, 586,
        // 600s
        601, 602, 603, 605, 606, 607, 608, 609, 610, 612, 614, 615, 616, 617, 618, 619, 620, 621, 623, 624, 626,
        628, 629, 630, 631, 636, 640, 641, 645, 646, 650, 651, 656, 657, 659, 660, 661, 662, 667, 669, 678, 679,
        680, 681, 682, 686, 689,
        // 700s
        701, 702, 703, 704, 706, 707, 708, 712, 713, 714, 715, 716, 717, 718, 719, 720, 724, 725, 726, 727, 728,
        729, 730, 731, 732, 734, 737, 738, 740, 743, 747, 748, 754, 757, 760, 761, 762, 763, 765, 769, 770, 771,
        772, 773, 774, 775, 779, 781, 785, 786,
        // 800s
        801, 802, 803, 804, 805, 806, 808, 810, 812, 813, 814, 815, 816, 817, 818, 820, 821, 826, 828, 830, 831,
        832, 835, 837, 838, 839, 840, 843, 845, 847, 848, 850, 854, 856, 857, 858, 859, 860, 861, 862, 863, 864,
        865, 870, 872, 878,
        // 900s
        901, 903, 904, 906, 907, 908, 909, 910, 912, 913, 914, 915, 916, 917, 918, 919, 920, 924, 925, 928, 929,
        930, 931, 934, 936, 937, 938, 940, 941, 943, 945, 947, 948, 949, 951, 952, 954, 956, 959, 970, 971, 972,
        973, 975, 978, 979, 980, 983, 984, 985, 986, 989,
    ]

    public static let tollFreeAreas: Set<Int> = [800, 833, 844, 855, 866, 877, 888]

    /// US territory NANP area codes not included in the 50-state + DC allowlist (for clearer UX messaging).
    private static let usTerritoryAreas: Set<Int> = [340, 670, 671, 684, 787, 939]

    private static let premiumAreas: Set<Int> = [
        500, 521, 522, 523, 524, 525, 526, 527, 528, 529,
        532, 533, 535, 538, 542, 543, 544, 545, 546, 547,
        549, 550, 552, 553, 554, 556, 558, 566, 569, 577,
        578, 588, 589, 600, 622, 633, 644, 655, 677, 688,
        700, 710, 900,
    ]

    private static let premiumExchanges: Set<Int> = [976]

    /// Unicode punctuation, dashes, spaces (incl. NBSP), and invisible bidi/format direction marks stripped on paste.
    private static func isRemovableFormattingScalar(_ scalar: Unicode.Scalar) -> Bool {
        if CharacterSet.whitespacesAndNewlines.contains(scalar) {
            return true
        }
        switch scalar.value {
        case 0x0028, 0x0029, 0x002E, 0x002D, // (, ), ., -
             0x00A0, 0x1680, 0x2000...0x200B, 0x202F, 0x205F, 0x3000, // NBSP & Unicode spaces
             0x2010...0x2015, 0x2212, 0xFE58, 0xFE63, 0xFF0D, // Unicode hyphens/dashes/minus
             0x200C...0x200F, 0x202A...0x202E, 0x2060, 0x2066...0x2069, 0xFEFF: // Direction & BOM marks
            return true
        default:
            return false
        }
    }

    /// Normalizes a user-entered phone string according to `readNumber` in `number.vibe` + `mayBeOffered` in `spec/cloud/find.md`.
    public static func readNumber(_ raw: String) -> DialedNumber {
        let digits = raw.unicodeScalars
            .filter { !isRemovableFormattingScalar($0) }
            .map(String.init)
            .joined()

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
        let areaStr = String(chars[0..<3])
        let exchangeStr = String(chars[3..<6])
        let lineStr = String(chars[6..<10])

        guard let area = Int(areaStr),
              let exchange = Int(exchangeStr),
              area >= 200,
              exchange >= 200,
              area % 100 != 11,
              exchange % 100 != 11 else {
            return DialedNumber(kind: .notANumber, number: "")
        }

        let e164 = "+1\(areaStr)\(exchangeStr)\(lineStr)"
        if premiumAreas.contains(area) || premiumExchanges.contains(exchange) {
            return DialedNumber(kind: .premiumNumber, number: e164)
        }

        // Exact server allowlist (`spec/cloud/find.md:mayBeOffered`): 50 states + DC + toll-free ONLY.
        if americanAreas.contains(area) || tollFreeAreas.contains(area) {
            return DialedNumber(kind: .ordinaryNumber, number: e164)
        }

        return DialedNumber(kind: .abroadNumber, number: e164)
    }

    public static func mayDial(_ raw: String) -> Bool {
        readNumber(raw).mayDial
    }

    /// Returns a normalized `+1XXXXXXXXXX` string if and only if the number is a dialable US / toll-free number.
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
            if parsed.number.hasPrefix("+1"), parsed.number.count == 12,
               let area = Int(parsed.number.dropFirst(2).prefix(3)),
               usTerritoryAreas.contains(area) {
                return "US territories (such as PR, USVI, and Guam) are not covered yet — Bluebox calls the 50 US states, DC, and US toll-free numbers."
            }
            return "Bluebox currently calls ordinary US (50 states + DC) and toll-free numbers (+1) only."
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
