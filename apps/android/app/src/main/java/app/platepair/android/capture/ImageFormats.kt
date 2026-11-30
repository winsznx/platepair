package app.platepair.android.capture

private val JPEG_MAGIC = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte())
private val PNG_MAGIC = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)

/** Content sniffing by magic bytes. The declared MIME type of a picked file is never trusted. */
fun detectImageMime(bytes: ByteArray): String? = when {
    bytes.startsWith(JPEG_MAGIC) -> "image/jpeg"
    bytes.startsWith(PNG_MAGIC) -> "image/png"
    else -> null
}

private fun ByteArray.startsWith(prefix: ByteArray): Boolean =
    size >= prefix.size && prefix.indices.all { this[it] == prefix[it] }

/** Largest power-of-two subsample that keeps the longest edge at or above [target]. */
fun sampleSizeFor(width: Int, height: Int, target: Int): Int {
    var sample = 1
    val longest = maxOf(width, height)
    while (longest / (sample * 2) >= target) sample *= 2
    return sample
}

/**
 * 64-bit difference hash from a 9x8 grayscale grid (row-major, 72 luminance values).
 * Used only for the near-duplicate review rule; exact duplicates use SHA-256.
 */
fun differenceHash(gray: IntArray): String {
    require(gray.size == 72) { "Expected a 9x8 grid" }
    var bits = 0UL
    for (row in 0 until 8) {
        for (col in 0 until 8) {
            bits = bits shl 1
            if (gray[row * 9 + col] > gray[row * 9 + col + 1]) bits = bits or 1UL
        }
    }
    return bits.toString(16).padStart(16, '0')
}
