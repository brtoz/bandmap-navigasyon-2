package com.bandmap.bandlink.install

/**
 * Plain-text notes of the last install, for finding out what happened on a phone we do not have.
 * It holds step times, frame kinds, ids, status codes and sizes only. Callers never pass keys,
 * random numbers, addresses, serials or names; anything that still looks like one is masked.
 */
internal class InstallReport(private val header: List<String> = emptyList()) {
  private val lines = ArrayList<String>()
  private val startedAt = System.nanoTime()
  private var left = MAX_LINES

  @Synchronized
  fun add(line: String) {
    if (left == 0) return
    left--
    val time = (System.nanoTime() - startedAt) / 1_000_000
    lines.add("+%6d ms  %s".format(java.util.Locale.ROOT, time, if (left == 0) "(more lines left out)" else mask(line)))
  }

  /** Always kept, even when the report is full. */
  @Synchronized
  fun end(line: String) {
    left = maxOf(left, 2)
    add(line)
  }

  @Synchronized
  override fun toString(): String = (header + lines).joinToString("\n")

  private fun mask(line: String) = line.replace(ADDRESS, "[address]").replace(LONG_HEX, "[hex]")

  private companion object {
    const val MAX_LINES = 400
    val ADDRESS = Regex("[0-9A-Fa-f]{2}([:-][0-9A-Fa-f]{2}){3,5}")
    val LONG_HEX = Regex("[0-9A-Fa-f]{16,}")
  }
}
