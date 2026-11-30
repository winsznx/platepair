package app.platepair.domain

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import java.security.MessageDigest

fun sha256Hex(bytes: ByteArray): String =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

fun sha256Hex(input: String): String = sha256Hex(utf8WellFormed(input))

/** TextEncoder semantics: lone surrogates become U+FFFD before UTF-8 encoding. */
private fun utf8WellFormed(input: String): ByteArray {
    val sb = StringBuilder(input.length)
    var i = 0
    while (i < input.length) {
        val c = input[i]
        when {
            Character.isHighSurrogate(c) && i + 1 < input.length && Character.isLowSurrogate(input[i + 1]) -> {
                sb.append(c).append(input[i + 1])
                i += 2
                continue
            }
            Character.isSurrogate(c) -> sb.append('�')
            else -> sb.append(c)
        }
        i++
    }
    return sb.toString().toByteArray(Charsets.UTF_8)
}

/**
 * Canonical JSON: sorted object keys (UTF-16 code unit order), explicit nulls, arrays kept in given order.
 * Output is byte-identical to the TypeScript canonicalJson so finding IDs match across clients.
 */
fun canonicalJson(value: JsonElement): String = when (value) {
    is JsonNull -> "null"
    is JsonPrimitive -> if (value.isString) jsonString(value.content) else canonicalScalar(value)
    is JsonArray -> value.joinToString(",", "[", "]") { canonicalJson(it) }
    is JsonObject -> value.entries
        .sortedWith { a, b -> a.key.compareTo(b.key) }
        .joinToString(",", "{", "}") { (k, v) -> "${jsonString(k)}:${canonicalJson(v)}" }
}

private fun canonicalScalar(value: JsonPrimitive): String {
    value.booleanOrNull?.let { return it.toString() }
    value.longOrNull?.let { return it.toString() }
    val number = value.doubleOrNull ?: throw IllegalArgumentException("Unsupported value in canonical JSON: ${value.content}")
    require(number.isFinite()) { "Non-finite number in canonical JSON" }
    if (number == Math.rint(number) && Math.abs(number) < 1e21) return number.toLong().toString()
    throw IllegalArgumentException("Fractional numbers are not used in canonical subjects: ${value.content}")
}

/** JSON.stringify string escaping (well-formed variant: lone surrogates escaped as \\uXXXX). */
fun jsonString(value: String): String {
    val sb = StringBuilder(value.length + 2)
    sb.append('"')
    var i = 0
    while (i < value.length) {
        val c = value[i]
        when {
            c == '"' -> sb.append("\\\"")
            c == '\\' -> sb.append("\\\\")
            c == '\b' -> sb.append("\\b")
            c == '\u000C' -> sb.append("\\f")
            c == '\n' -> sb.append("\\n")
            c == '\r' -> sb.append("\\r")
            c == '\t' -> sb.append("\\t")
            c < ' ' -> sb.append("\\u").append("%04x".format(c.code))
            Character.isHighSurrogate(c) && i + 1 < value.length && Character.isLowSurrogate(value[i + 1]) -> {
                sb.append(c).append(value[i + 1])
                i++
            }
            Character.isSurrogate(c) -> sb.append("\\u").append("%04x".format(c.code))
            else -> sb.append(c)
        }
        i++
    }
    sb.append('"')
    return sb.toString()
}

fun snapshotHash(value: JsonElement): String = sha256Hex(canonicalJson(value))

fun hammingDistanceHex(a: String, b: String): Int? {
    if (a.length != b.length || a.isEmpty()) return null
    var distance = 0
    for (i in a.indices) {
        val x = (a[i].digitToIntOrNull(16) ?: 0) xor (b[i].digitToIntOrNull(16) ?: 0)
        distance += Integer.bitCount(x)
    }
    return distance
}
