package com.blueboxphone.app.core

/**
 * Mirrors `apps/cloud/src/calls/number.vibe` (`readNumber`, `mayDialNumber`) and
 * `spec/cloud/find.md` (`isAmericanArea`, `tollFreeAreas`, `mayBeOffered`) 1-for-1:
 * - Only ordinary US 50-state + DC + toll-free NANP numbers are dialable.
 * - Rejects Canadian, Caribbean, US territories not in `find.md` (787/939/340/671),
 *   unassigned area codes, premium areas/976, and all emergency short codes.
 * - Strips Unicode spaces, dashes, and invisible direction marks from pasted numbers.
 */
enum class DialedNumberKind {
    OrdinaryNumber,
    EmergencyNumber,
    PremiumNumber,
    AbroadNumber,
    NotANumber,
}

data class DialedNumber(
    val kind: DialedNumberKind,
    val number: String,
) {
    val mayDial: Boolean
        get() = kind == DialedNumberKind.OrdinaryNumber
}

object PhoneNumberNormalizer {
    private val emergencyShortCodes: Set<String> = setOf(
        "933", "988", "112", "999", "000", "110", "118", "119",
    )

    private val premiumAreas: Set<String> = setOf(
        "500", "521", "522", "523", "524", "525", "526", "527", "528", "529",
        "532", "533", "535", "538", "542", "543", "544", "545", "546", "547",
        "549", "550", "552", "553", "554", "556", "558", "566", "569", "577",
        "578", "588", "589", "600", "622", "633", "644", "655", "677", "688",
        "700", "710", "900",
    )

    private val premiumExchanges: Set<String> = setOf("976")

    /** Exact US 50-state + DC + toll-free NANP area codes from `spec/cloud/find.md`. */
    private val allowedUsAreas: Set<Int> = setOf(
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
        // Toll-free
        800, 833, 844, 855, 866, 877, 888,
    )

    private val punctuationAndSeparators: Set<Char> = setOf(
        '(', ')', '.', '-', '\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015', '\u2212',
    )

    private fun isIgnorableFormattingChar(ch: Char): Boolean {
        if (ch.isWhitespace() || Character.isSpaceChar(ch) || ch in punctuationAndSeparators) {
            return true
        }
        val type = Character.getType(ch)
        return type == Character.FORMAT.toInt()
    }

    /** Normalizes a user-entered phone string according to `readNumber` in `number.vibe`. */
    fun readNumber(raw: String): DialedNumber {
        val digits = buildString(raw.length) {
            for (ch in raw) {
                if (!isIgnorableFormattingChar(ch)) append(ch)
            }
        }

        if (digits.isEmpty()) {
            return DialedNumber(DialedNumberKind.NotANumber, "")
        }

        val hasLeadingPlus = digits.startsWith("+")
        val plain = if (hasLeadingPlus) digits.substring(1) else digits
        if (plain.isEmpty() || !plain.all { it in '0'..'9' }) {
            return DialedNumber(DialedNumberKind.NotANumber, "")
        }

        // Emergency / N11 / international emergency short codes (`number.vibe:170`)
        if (isEmergencyShortCode(plain)) {
            return DialedNumber(DialedNumberKind.EmergencyNumber, plain)
        }

        // Non-NANP international numbers starting with '+'
        if (hasLeadingPlus && !plain.startsWith("1")) {
            val validLength = plain.length in 7..15
            return DialedNumber(
                kind = if (validLength) DialedNumberKind.AbroadNumber else DialedNumberKind.NotANumber,
                number = "+$plain",
            )
        }

        val nanp = when {
            plain.length == 11 && plain.startsWith("1") -> plain.substring(1)
            plain.length == 10 -> plain
            else -> return DialedNumber(DialedNumberKind.NotANumber, "")
        }

        val area = nanp.substring(0, 3)
        val exchange = nanp.substring(3, 6)
        val line = nanp.substring(6, 10)

        val areaFirst = area[0] - '0'
        val exchangeFirst = exchange[0] - '0'
        if (areaFirst < 2 || exchangeFirst < 2 || isN11(area) || isN11(exchange)) {
            return DialedNumber(DialedNumberKind.NotANumber, "")
        }

        val e164 = "+1$area$exchange$line"
        if (area in premiumAreas || exchange in premiumExchanges) {
            return DialedNumber(DialedNumberKind.PremiumNumber, e164)
        }
        val areaInt = area.toIntOrNull() ?: return DialedNumber(DialedNumberKind.NotANumber, "")
        if (areaInt !in allowedUsAreas) {
            return DialedNumber(DialedNumberKind.AbroadNumber, e164)
        }
        return DialedNumber(DialedNumberKind.OrdinaryNumber, e164)
    }

    fun mayDial(raw: String): Boolean = readNumber(raw).mayDial

    /** Returns a normalized `+1XXXXXXXXXX` string if and only if the number is a dialable US number. */
    fun normalizeUS(raw: String): String? {
        val parsed = readNumber(raw)
        return if (parsed.mayDial) parsed.number else null
    }

    /** Mirrors `maskPhoneNumber` in `phone-auth.vibe`. */
    fun maskPhoneNumber(e164: String): String {
        if (e164.length == 12 &&
            e164[0] == '+' &&
            e164[1] == '1' &&
            e164.substring(2).all { it in '0'..'9' }
        ) {
            return "+1\u2022\u2022\u2022${e164.substring(5)}"
        }
        return "+\u2022\u2022\u2022${e164.takeLast(4)}"
    }

    /** Formats `+14155550199` as `+1 (415) 555-0199` for clear display. */
    fun formatDisplay(raw: String): String {
        val parsed = readNumber(raw)
        val target = parsed.number.ifEmpty { raw }
        if (target.length != 12 || target[0] != '+' || target[1] != '1') {
            return target
        }
        val area = target.substring(2, 5)
        val exchange = target.substring(5, 8)
        val line = target.substring(8, 12)
        return "+1 ($area) $exchange-$line"
    }

    /** Human-readable validation explanation matching backend refusals. */
    fun validationMessage(raw: String): String? {
        val parsed = readNumber(raw)
        return when (parsed.kind) {
            DialedNumberKind.OrdinaryNumber -> null
            DialedNumberKind.EmergencyNumber ->
                "Emergency or short codes like ${parsed.number} cannot be dialed through Bluebox. Dial directly on your phone."
            DialedNumberKind.PremiumNumber ->
                "Premium-rate numbers cannot be dialed through Bluebox."
            DialedNumberKind.AbroadNumber ->
                "Bluebox currently calls ordinary 50-state US and DC phone numbers (+1) only (US territories and international numbers are not covered)."
            DialedNumberKind.NotANumber ->
                "Enter a valid 10-digit US phone number."
        }
    }

    private fun isN11(threeDigits: String): Boolean {
        if (threeDigits.length != 3) return false
        val first = threeDigits[0] - '0'
        return first in 2..9 && threeDigits[1] == '1' && threeDigits[2] == '1'
    }

    private fun isEmergencyShortCode(plain: String): Boolean =
        plain in emergencyShortCodes || isN11(plain)
}
