package app.platepair.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NormalizeTest {
    @Test
    fun `identifiers use NFKC trim and uppercase without folding look-alikes`() {
        assertEquals("17A1234567", normalizeIdentifier(" 17a1234567 "))
        assertEquals("ABC123", normalizeIdentifier("ＡＢＣ１２３"))
        assertFalse(identifiersEqual("O123456", "0123456"))
        assertFalse(identifiersEqual("0123456", "123456"))
        assertFalse(identifiersEqual("", ""))
        assertTrue(identifiersNear("17A1234567", "17A1234568"))
        assertFalse(identifiersNear("ABC12", "ABC13"))
    }

    @Test
    fun `calendar dates are validated without timezone arithmetic`() {
        assertTrue(isValidCalendarDate("2028-02-29"))
        assertFalse(isValidCalendarDate("2027-02-29"))
        assertFalse(isValidCalendarDate("2026-13-01"))
        assertFalse(isValidCalendarDate("0099-01-01"))
        assertFalse(isValidCalendarDate("2026-1-01"))
        assertEquals("2028-03-02", addDays("2028-01-02", 60))
        assertEquals(-1, daysBetween("2026-12-01", "2026-11-30"))
    }

    @Test
    fun `number coercion follows ECMAScript Number`() {
        assertEquals(1.0, jsNumber(" 1 "), 0.0)
        assertEquals(1.0, jsNumber("1.0"), 0.0)
        assertEquals(1.0, jsNumber("0x1"), 0.0)
        assertEquals(0.0, jsNumber(""), 0.0)
        assertTrue(jsNumber("one").isNaN())
        assertTrue(jsNumber("1f").isNaN())
    }

    @Test
    fun `clean text strips control characters and caps length`() {
        assertEquals("ab", cleanText(" a\u0000b\u0007 ", 10))
        assertEquals("abc", cleanText("abcdef", 3))
    }
}
