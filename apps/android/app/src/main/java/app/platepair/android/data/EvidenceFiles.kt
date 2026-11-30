package app.platepair.android.data

import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/** App-private storage for evidence originals and derivatives. Never exposed through FileProvider. */
class EvidenceFiles(private val root: File) {
    private fun jobDir(jobId: String): File {
        require(jobId.matches(SAFE_NAME)) { "Unsafe job id" }
        return File(root, jobId).apply { mkdirs() }
    }

    /** Writes to a temp file in the same directory, syncs, then atomically renames into place. */
    fun writeAtomically(jobId: String, name: String, bytes: ByteArray): File {
        require(name.matches(SAFE_NAME)) { "Unsafe file name" }
        val dir = jobDir(jobId)
        val target = File(dir, name)
        val temp = File.createTempFile(".$name.", ".tmp", dir)
        try {
            temp.outputStream().use { out ->
                out.write(bytes)
                out.fd.sync()
            }
            Files.move(temp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } catch (e: IOException) {
            temp.delete()
            throw e
        }
        return target
    }

    fun file(jobId: String, name: String): File = File(jobDir(jobId), name)

    fun delete(path: String) {
        val file = File(path)
        if (file.canonicalPath.startsWith(root.canonicalPath + File.separator)) file.delete()
    }

    private companion object {
        val SAFE_NAME = Regex("^[A-Za-z0-9._-]+$")
    }
}
