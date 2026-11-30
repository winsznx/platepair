package app.platepair.android.sync

/**
 * Comparator matching JavaScript `String.prototype.localeCompare` (ICU root collation, non-ignorable
 * punctuation) for ASCII identifiers: punctuation sorts before digits, digits before letters, letters
 * compare case-insensitively first and lowercase wins ties. The web client sorts snapshot arrays with
 * localeCompare, so this keeps snapshot hashes identical across clients for the keys and ids PlatePair uses.
 */
object LocaleCompare : Comparator<String> {
    private const val PUNCTUATION_ORDER = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$"

    private fun primary(c: Char): Int {
        val punctuation = PUNCTUATION_ORDER.indexOf(c)
        return when {
            c == ' ' -> 0
            punctuation >= 0 -> 1 + punctuation
            c in '0'..'9' -> 100 + (c - '0')
            c in 'a'..'z' -> 200 + (c - 'a') * 2
            c in 'A'..'Z' -> 200 + (c - 'A') * 2
            else -> 1000 + c.code
        }
    }

    override fun compare(a: String, b: String): Int {
        val n = minOf(a.length, b.length)
        for (i in 0 until n) {
            val d = primary(a[i]) - primary(b[i])
            if (d != 0) return d
        }
        if (a.length != b.length) return a.length - b.length
        for (i in 0 until n) {
            val x = a[i]
            val y = b[i]
            if (x != y) {
                if (x.isLowerCase() && y.isUpperCase()) return -1
                if (x.isUpperCase() && y.isLowerCase()) return 1
                return x.compareTo(y)
            }
        }
        return 0
    }
}
