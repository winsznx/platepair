package app.platepair.android

import app.platepair.android.capture.detectImageMime
import app.platepair.android.capture.differenceHash
import app.platepair.android.capture.sampleSizeFor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ImageFormatsTest {
    @Test
    fun `magic bytes decide the format`() {
        assertEquals("image/jpeg", detectImageMime(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte())))
        assertEquals("image/png", detectImageMime(byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0)))
        assertNull(detectImageMime("GIF89a".toByteArray()))
        assertNull(detectImageMime("%PDF-1.7".toByteArray()))
        assertNull(detectImageMime(byteArrayOf(0xFF.toByte(), 0xD8.toByte())))
    }

    @Test
    fun `subsampling keeps the longest edge at or above the target`() {
        assertEquals(1, sampleSizeFor(2048, 1536, 2048))
        assertEquals(1, sampleSizeFor(4000, 3000, 2048))
        assertEquals(2, sampleSizeFor(4096, 3072, 2048))
        assertEquals(4, sampleSizeFor(8192, 100, 2048))
    }

    @Test
    fun `difference hash is 16 hex characters and reflects gradients`() {
        val flat = IntArray(72) { 128 }
        assertEquals("0000000000000000", differenceHash(flat))
        val descending = IntArray(72) { i -> 255 - (i % 9) * 10 }
        assertEquals("ffffffffffffffff", differenceHash(descending))
    }
}
