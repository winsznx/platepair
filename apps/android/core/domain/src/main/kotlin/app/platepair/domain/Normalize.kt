package app.platepair.domain

import java.text.Normalizer
import java.time.DateTimeException
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/**
 * Comparison form for identifiers: NFKC, outer whitespace trimmed, uppercase.
 * Internal punctuation, spacing and leading zeros are preserved. O/0 and I/1 are never folded.
 */
fun normalizeIdentifier(raw: String): String = jsTrim(Normalizer.normalize(raw, Normalizer.Form.NFKC)).uppercase()

fun identifiersEqual(a: String, b: String): Boolean {
    val na = normalizeIdentifier(a)
    return na.isNotEmpty() && na == normalizeIdentifier(b)
}

fun editDistance(a: String, b: String): Int {
    if (a == b) return 0
    val prev = IntArray(b.length + 1) { it }
    for (i in 1..a.length) {
        var diagonal = prev[0]
        prev[0] = i
        for (j in 1..b.length) {
            val above = prev[j]
            prev[j] = minOf(above + 1, prev[j - 1] + 1, diagonal + if (a[i - 1] == b[j - 1]) 0 else 1)
            diagonal = above
        }
    }
    return prev[b.length]
}

/** One-character difference between normalized identifiers of meaningful length: a review suggestion only. */
fun identifiersNear(a: String, b: String): Boolean {
    val na = normalizeIdentifier(a)
    val nb = normalizeIdentifier(b)
    if (na.length < 6 || nb.length < 6 || na == nb) return false
    return editDistance(na, nb) == 1
}

private val DATE_PATTERN = Regex("^(\\d{4})-(\\d{2})-(\\d{2})$")

private fun parseDate(value: String): LocalDate? {
    val match = DATE_PATTERN.matchEntire(value) ?: return null
    val (y, m, d) = match.destructured
    val year = y.toInt()
    // Date.UTC maps years 0..99 onto 1900..1999, so the reference engine rejects them; mirror that.
    if (year < 100) return null
    return try {
        LocalDate.of(year, m.toInt(), d.toInt())
    } catch (_: DateTimeException) {
        null
    }
}

fun isValidCalendarDate(value: String): Boolean = parseDate(value) != null

/** Calendar arithmetic on date-only values, independent of the device timezone. */
fun addDays(date: String, days: Int): String {
    val parsed = parseDate(date) ?: throw IllegalArgumentException("Invalid calendar date: $date")
    return parsed.plusDays(days.toLong()).toString()
}

fun daysBetween(from: String, to: String): Int =
    ChronoUnit.DAYS.between(LocalDate.parse(from), LocalDate.parse(to)).toInt()

private val CONTROL_CHARS = Regex("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]")

/** Strip control characters and cap length. Used before persisting user or model text. */
fun cleanText(value: String, maxLength: Int): String = jsTrim(value.replace(CONTROL_CHARS, "")).take(maxLength)

/** ECMAScript String.prototype.trim: WhiteSpace and LineTerminator code points only. */
fun jsTrim(value: String): String {
    var start = 0
    var end = value.length
    while (start < end && isJsWhitespace(value[start])) start++
    while (end > start && isJsWhitespace(value[end - 1])) end--
    return value.substring(start, end)
}

private fun isJsWhitespace(c: Char): Boolean = when (c) {
    '\u0009', '\u000A', '\u000B', '\u000C', '\u000D', ' ', ' ', ' ', ' ', '﻿' -> true
    else -> Character.getType(c) == Character.SPACE_SEPARATOR.toInt()
}

private val JS_DECIMAL = Regex("^[+-]?(Infinity|(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?)$")
private val JS_RADIX = Regex("^0([xXoObB])([0-9a-fA-F]+)$")

/** ECMAScript Number(string) for the inputs the engine compares numerically. NaN when unparseable. */
fun jsNumber(raw: String): Double {
    val s = jsTrim(raw)
    if (s.isEmpty()) return 0.0
    JS_RADIX.matchEntire(s)?.let { m ->
        val radix = when (m.groupValues[1].lowercase()) { "x" -> 16; "o" -> 8; else -> 2 }
        return m.groupValues[2].toBigIntegerOrNull(radix)?.toDouble() ?: Double.NaN
    }
    if (!JS_DECIMAL.matches(s)) return Double.NaN
    return when (s.trimStart('+')) {
        "Infinity" -> Double.POSITIVE_INFINITY
        "-Infinity" -> Double.NEGATIVE_INFINITY
        else -> s.toDouble()
    }
}
