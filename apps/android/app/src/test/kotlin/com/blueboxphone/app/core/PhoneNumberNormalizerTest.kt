package com.blueboxphone.app.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PhoneNumberNormalizerTest {

    @Test
    fun normalizesFormattedUSNumbersIncludingUnicodeSpacesAndDashes() {
        assertEquals("+14155550199", PhoneNumberNormalizer.normalizeUS("(415) 555-0199"))
        assertEquals("+14155550199", PhoneNumberNormalizer.normalizeUS("415.555.0199"))
        assertEquals("+14155550199", PhoneNumberNormalizer.normalizeUS("1-415-555-0199"))
        assertEquals("+14155550199", PhoneNumberNormalizer.normalizeUS("+1 415 555 0199"))
        // Non-breaking space (\u00A0), en-dash (\u2013), and LRM (\u200E) pasted from Contacts/web
        assertEquals("+14155550199", PhoneNumberNormalizer.normalizeUS("\u200E(415)\u00A0555\u20130199"))
        assertEquals("+18005550199", PhoneNumberNormalizer.normalizeUS("1-800-555-0199"))
        assertEquals("+1 (415) 555-0199", PhoneNumberNormalizer.formatDisplay("4155550199"))
        assertTrue(PhoneNumberNormalizer.mayDial("(415) 555-0199"))
        assertNull(PhoneNumberNormalizer.validationMessage("(415) 555-0199"))
    }

    @Test
    fun rejectsAllEmergencyShortCodes() {
        val codes = listOf("911", "933", "988", "411", "211", "311", "112", "999", "000", "110", "118", "119")
        for (code in codes) {
            assertEquals("Expected emergency for $code", DialedNumberKind.EmergencyNumber, PhoneNumberNormalizer.readNumber(code).kind)
            assertFalse("Expected mayDial=false for $code", PhoneNumberNormalizer.mayDial(code))
            assertNull("Expected normalizeUS=null for $code", PhoneNumberNormalizer.normalizeUS(code))
        }
    }

    @Test
    fun rejectsPremiumNumbers() {
        assertEquals(DialedNumberKind.PremiumNumber, PhoneNumberNormalizer.readNumber("1-900-555-0199").kind)
        assertEquals(DialedNumberKind.PremiumNumber, PhoneNumberNormalizer.readNumber("500-555-0199").kind)
        assertEquals(DialedNumberKind.PremiumNumber, PhoneNumberNormalizer.readNumber("415-976-0199").kind)
        assertFalse(PhoneNumberNormalizer.mayDial("9005550199"))
    }

    @Test
    fun rejectsAbroadCaribbeanCanadianAndUncoveredTerritoryNumbers() {
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("+442079460958").kind)
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("+18095550199").kind)
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("242-555-0199").kind)
        // Canadian NANP area codes rejected under US-only PR #20 parity
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("+14165550199").kind)
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("604-555-0199").kind)
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("514-555-0199").kind)
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("403-555-0199").kind)
        // US territories & unassigned areas not in `spec/cloud/find.md`
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("+17875550199").kind)
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("+19395550199").kind)
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("+13405550199").kind)
        assertEquals(DialedNumberKind.AbroadNumber, PhoneNumberNormalizer.readNumber("+16715550199").kind)
        assertFalse(PhoneNumberNormalizer.mayDial("+17875550199"))
        assertNull(PhoneNumberNormalizer.normalizeUS("604-555-0199"))
    }

    @Test
    fun rejectsMalformedAndInvalidNanpNumbers() {
        assertEquals(DialedNumberKind.NotANumber, PhoneNumberNormalizer.readNumber("").kind)
        assertEquals(DialedNumberKind.NotANumber, PhoneNumberNormalizer.readNumber("abc").kind)
        assertEquals(DialedNumberKind.NotANumber, PhoneNumberNormalizer.readNumber("12345").kind)
        assertEquals(DialedNumberKind.NotANumber, PhoneNumberNormalizer.readNumber("1155550199").kind)
        assertEquals(DialedNumberKind.NotANumber, PhoneNumberNormalizer.readNumber("4154110199").kind)
    }

    @Test
    fun masksPhoneNumberExactlyLikeBackend() {
        assertEquals("+1\u2022\u2022\u20225550199", PhoneNumberNormalizer.maskPhoneNumber("+14155550199"))
        assertEquals("+\u2022\u2022\u20220958", PhoneNumberNormalizer.maskPhoneNumber("+442079460958"))
    }

    @Test
    fun formatsAndValidatesEightCharacterEmailSignInCodes() {
        assertEquals("ABCD-2345", SignInCodeFormatter.formatInput("abcd2345"))
        assertEquals("ABCD-2345", SignInCodeFormatter.normalizeOrNull("abcd 2345"))
        assertEquals("WXYZ-6789", SignInCodeFormatter.normalizeOrNull("wxyz-6789"))
        // 6-digit codes are rejected by `readSignInCode` on the real server
        assertNull(SignInCodeFormatter.normalizeOrNull("123456"))
        assertNull(SignInCodeFormatter.normalizeOrNull("ABCD-1010"))
    }
}
