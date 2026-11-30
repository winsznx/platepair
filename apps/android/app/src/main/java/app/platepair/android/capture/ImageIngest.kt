package app.platepair.android.capture

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.net.Uri
import androidx.core.graphics.get
import androidx.core.graphics.scale
import androidx.exifinterface.media.ExifInterface
import app.platepair.android.data.EvidenceFiles
import app.platepair.domain.sha256Hex
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException

const val MAX_INPUT_BYTES = 30L * 1024 * 1024
const val DERIVATIVE_LONGEST_EDGE = 2048
private const val DERIVATIVE_JPEG_QUALITY = 90

class IngestException(message: String) : Exception(message)

data class IngestedImage(
    val mime: String,
    val bytes: Long,
    val sha256: String,
    val derivativeHash: String,
    val dhash: String,
    val originalFile: File,
    val derivativeFile: File,
    val width: Int,
    val height: Int,
)

/**
 * Validates and normalizes one evidence image: magic-byte check, EXIF orientation applied, longest edge
 * capped at 2048 px, re-encoded as JPEG (which drops EXIF and location metadata), and hashed.
 */
class ImageIngest(private val resolver: ContentResolver, private val files: EvidenceFiles) {
    suspend fun ingest(uri: Uri, jobId: String, evidenceId: String): IngestedImage = withContext(Dispatchers.IO) {
        val original = readBounded(uri)
        val mime = detectImageMime(original) ?: throw IngestException("Only JPEG and PNG images can be used as evidence.")

        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(original, 0, original.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IngestException("This image could not be decoded.")

        val decoded = BitmapFactory.decodeByteArray(
            original, 0, original.size,
            BitmapFactory.Options().apply { inSampleSize = sampleSizeFor(bounds.outWidth, bounds.outHeight, DERIVATIVE_LONGEST_EDGE) },
        ) ?: throw IngestException("This image could not be decoded.")

        val oriented = applyExifOrientation(decoded, original)
        val derivative = downscale(oriented, DERIVATIVE_LONGEST_EDGE)
        val derivativeBytes = ByteArrayOutputStream().use { out ->
            derivative.compress(Bitmap.CompressFormat.JPEG, DERIVATIVE_JPEG_QUALITY, out)
            out.toByteArray()
        }
        val dhash = differenceHash(grayGrid(derivative))
        val width = derivative.width
        val height = derivative.height
        if (derivative !== decoded) derivative.recycle()
        if (oriented !== decoded && oriented !== derivative) oriented.recycle()
        decoded.recycle()

        val extension = if (mime == "image/png") "png" else "jpg"
        val originalFile = files.writeAtomically(jobId, "$evidenceId.original.$extension", original)
        val derivativeFile = files.writeAtomically(jobId, "$evidenceId.jpg", derivativeBytes)

        IngestedImage(
            mime = mime,
            bytes = original.size.toLong(),
            sha256 = sha256Hex(original),
            derivativeHash = sha256Hex(derivativeBytes),
            dhash = dhash,
            originalFile = originalFile,
            derivativeFile = derivativeFile,
            width = width,
            height = height,
        )
    }

    private fun readBounded(uri: Uri): ByteArray {
        val stream = resolver.openInputStream(uri) ?: throw IngestException("The selected image could not be opened.")
        return stream.use { input ->
            val out = ByteArrayOutputStream()
            val buffer = ByteArray(64 * 1024)
            var total = 0L
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                total += read
                if (total > MAX_INPUT_BYTES) throw IngestException("Images larger than 30 MB are not accepted.")
                out.write(buffer, 0, read)
            }
            out.toByteArray()
        }
    }

    private fun applyExifOrientation(bitmap: Bitmap, original: ByteArray): Bitmap {
        val orientation = try {
            ExifInterface(ByteArrayInputStream(original))
                .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        } catch (_: IOException) {
            ExifInterface.ORIENTATION_NORMAL
        }
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.postRotate(90f); matrix.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.postRotate(270f); matrix.postScale(-1f, 1f) }
            else -> return bitmap
        }
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    }

    private fun downscale(bitmap: Bitmap, longestEdge: Int): Bitmap {
        val longest = maxOf(bitmap.width, bitmap.height)
        if (longest <= longestEdge) return bitmap
        val scale = longestEdge.toFloat() / longest
        return bitmap.scale(
            (bitmap.width * scale).toInt().coerceAtLeast(1),
            (bitmap.height * scale).toInt().coerceAtLeast(1),
        )
    }

    private fun grayGrid(bitmap: Bitmap): IntArray {
        val small = bitmap.scale(9, 8)
        val gray = IntArray(72) { i ->
            val pixel = small[i % 9, i / 9]
            (Color.red(pixel) * 299 + Color.green(pixel) * 587 + Color.blue(pixel) * 114) / 1000
        }
        if (small !== bitmap) small.recycle()
        return gray
    }
}
