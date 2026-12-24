package com.bandmap.bandlink.install

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.util.zip.ZipException
import java.util.zip.ZipInputStream

/**
 * One band found in the log. The key stays inside this module: it is never sent to JavaScript,
 * written to disk or put into a message, which is also why this is not a data class.
 */
internal class PairedBand(
  val did: String?,
  val model: String?,
  val name: String?,
  /** Full address, only in logs of older Mi Fitness versions. */
  val mac: String?,
  /** Last two bytes of the address, "AA:BB". */
  val tail: String?,
  /** Local time of the newest record, as written in the log. */
  val lastSeen: String,
  /** The log also holds an older key of this band: it was paired again. */
  val repaired: Boolean,
  val key: ByteArray,
) {
  fun wipe() = key.fill(0)
}

internal enum class LogStatus {
  OK, CHOOSE, NOT_ZIP, NOT_MIFIT_LOG, UNREADABLE, NO_KEY, UNBOUND, NO_BAND11, OTHER_BAND, TOO_LARGE, IO, CANCELLED
}

internal class LogResult(
  val status: LogStatus,
  val bands: List<PairedBand> = emptyList(),
  /** Models that were found when none of them is a Band 11. */
  val models: List<String> = emptyList(),
)

/**
 * Finds the band's key in the zip that Mi Fitness writes to Download/wearablelog.
 *
 * The zip is read as a stream and never unpacked to disk. The newest record wins, because
 * pairing the band again changes the key and the log can hold both.
 */
internal class PairingLog(
  private val open: () -> InputStream,
  private val cancelled: () -> Boolean = { false },
) {
  private class Found(
    val time: String,
    val rank: Int,
    val line: Int,
    val key: String,
    val did: String?,
    val model: String?,
    val name: String?,
    mac: String?,
  ) {
    val mac: String? = mac?.uppercase()?.takeIf { FULL_MAC.matches(it) }
    val tail: String? = mac?.uppercase()?.let { MAC_TAIL.find(it)?.value }
  }

  private class Stop(val status: LogStatus) : Exception()

  private val found = ArrayList<Found>()
  private var headers = 0
  private var textBytes = 0L
  private var skippedBytes = 0L

  /** Newest record of Mi Fitness's device manager, and whether it said that no band is paired. */
  private var managerAt: Triple<String, Int, Int>? = null
  private var managerEmpty = false

  /** [knownDid]: id of the band Mi Fitness reports as connected, when the app has it. */
  fun read(knownDid: String? = null): LogResult = try {
    val matched = pass { MAIN_LOG.find(it) } or
      (found.isEmpty() && pass { if (MAIN_LOG.containsMatchIn(it)) null else OTHER_LOG.find(it) })
    when {
      !matched -> LogResult(LogStatus.NOT_MIFIT_LOG)
      headers == 0 -> LogResult(LogStatus.UNREADABLE)
      else -> select(knownDid)
    }
  } catch (e: Stop) {
    LogResult(e.status)
  } catch (e: ZipException) {
    LogResult(LogStatus.NOT_ZIP)
  } catch (e: IllegalArgumentException) {
    // Entry names that are not valid text: not a zip Mi Fitness wrote.
    LogResult(LogStatus.NOT_ZIP)
  } catch (e: IOException) {
    LogResult(LogStatus.IO)
  } finally {
    found.clear()
  }

  /** Reads every entry whose name [match] accepts. Returns whether there was one. */
  private fun pass(match: (String) -> MatchResult?): Boolean {
    var matched = false
    BufferedInputStream(open(), BUFFER).use { raw ->
      raw.mark(4)
      if (raw.read() != 'P'.code || raw.read() != 'K'.code) throw Stop(LogStatus.NOT_ZIP)
      raw.reset()
      val zip = ZipInputStream(raw)
      var entries = 0
      while (true) {
        val entry = zip.nextEntry ?: break
        if (++entries > MAX_ENTRIES) throw Stop(LogStatus.TOO_LARGE)
        checkCancelled()
        val hit = match(entry.name)
        if (hit == null) {
          skip(zip)
          continue
        }
        matched = true
        // The live file is newer than .bak.1, which is newer than .bak.2.
        val rank = -(hit.groupValues[1].toIntOrNull() ?: 0)
        scan(zip, rank)
      }
    }
    return matched
  }

  private fun skip(zip: InputStream) {
    val buffer = ByteArray(BUFFER)
    while (true) {
      val n = zip.read(buffer)
      if (n < 0) return
      skippedBytes += n
      if (skippedBytes > MAX_SKIPPED) throw Stop(LogStatus.TOO_LARGE)
      checkCancelled()
    }
  }

  private fun checkCancelled() {
    if (cancelled()) throw Stop(LogStatus.CANCELLED)
  }

  private inner class Record {
    private val text = ByteArrayOutputStream()
    private var time = ""
    private var tag = ""
    private var message = ""
    private var second: String? = null
    private var line = 0
    private var lines = 0

    fun start(header: Header, bytes: ByteArray, length: Int, line: Int) {
      text.reset()
      text.write(bytes, 0, length)
      time = header.time
      tag = header.tag
      message = header.message
      second = null
      this.line = line
      lines = 1
    }

    fun add(bytes: ByteArray, length: Int) {
      if (lines == 0 || text.size() >= MAX_RECORD) return
      if (++lines == 2 && length < 16) second = String(bytes, 0, length, Charsets.UTF_8).trim()
      text.write('\n'.code)
      text.write(bytes, 0, length)
    }

    fun finish(rank: Int) {
      if (lines == 0) return
      val all = text.toString("UTF-8")
      if ("ncryptKey" in all || "ncrypt_key" in all || "token=" in all) extract(all, time, tag, rank, line)
      if (message.startsWith(MANAGER)) {
        val at = Triple(time, rank, line)
        val last = managerAt
        if (last == null || compareValuesBy(at, last, { it.first }, { it.second }, { it.third }) > 0) {
          managerAt = at
          managerEmpty = second == "{}"
        }
      }
      lines = 0
    }
  }

  private class Header(val time: String, val tag: String, val message: String)

  /** Splits one entry into records: a header line and the lines without a header that follow it. */
  private fun scan(input: InputStream, rank: Int) {
    val buffer = ByteArray(BUFFER)
    val line = ByteArray(MAX_LINE)
    var length = 0
    var number = 0
    val record = Record()

    fun endLine() {
      number++
      if (length > 0 && line[length - 1] == '\r'.code.toByte()) length--
      val header = header(line, length)
      if (header != null) {
        record.finish(rank)
        headers++
        record.start(header, line, length, number)
      } else {
        record.add(line, length)
      }
      length = 0
    }

    while (true) {
      val n = input.read(buffer)
      if (n < 0) break
      textBytes += n
      if (textBytes > MAX_TEXT) throw Stop(LogStatus.TOO_LARGE)
      checkCancelled()
      for (i in 0 until n) {
        val b = buffer[i]
        if (b == '\n'.code.toByte()) endLine()
        // The rest of a line that is too long is dropped; what matters is far shorter.
        else if (length < MAX_LINE) line[length++] = b
      }
    }
    if (length > 0) endLine()
    record.finish(rank)
  }

  /** "yyyy-MM-dd HH:mm:ss.SSS|version|level|tag|message", or null for any other line. */
  private fun header(line: ByteArray, length: Int): Header? {
    if (length < 27 || line[4] != '-'.code.toByte() || line[23] != '|'.code.toByte()) return null
    for (i in 0 until 23) {
      val expected = TIME_SHAPE[i]
      val c = line[i].toInt().toChar()
      if (if (expected == '0') c !in '0'..'9' else c != expected) return null
    }
    val text = String(line, 0, length, Charsets.UTF_8)
    val version = text.indexOf('|', 24)
    if (version < 0 || version + 2 >= text.length || text[version + 1] !in 'A'..'Z' || text[version + 2] != '|') return null
    val tag = text.indexOf('|', version + 3)
    if (tag < 0) return null
    return Header(text.substring(0, 23), text.substring(version + 3, tag), text.substring(tag + 1))
  }

  private fun extract(text: String, time: String, tag: String, rank: Int, line: Int) {
    // Partner devices, not the band.
    if (tag.startsWith("Eco")) return
    fun add(key: String, did: String?, model: String?, name: String?, mac: String?) {
      found.add(Found(time, rank, line, key.lowercase(), did, model, name?.trim()?.ifEmpty { null }, mac))
    }

    if (JSON_KEY.containsMatchIn(text)) {
      val before = found.size
      var at = text.indexOf('{')
      while (at in 0..4096) {
        try {
          walk(MiniJson.parse(text, at), 0, ::add)
          break
        } catch (e: MiniJson.Malformed) {
          at = text.indexOf('{', at + 1)
        }
      }
      if (found.size > before) return
      // Cut off or broken: the fields that follow the key are still readable.
      for (match in JSON_KEY.findAll(text)) {
        if (!plausible(match.groupValues[1])) continue
        val from = match.range.last + 1
        val after = text.substring(from, minOf(text.length, from + NEARBY))
        fun field(name: String, max: Int) =
          Regex("\"$name\"\\s*:\\s*\"([^\"]{1,$max})\"").find(after)?.groupValues?.get(1)
        add(match.groupValues[1], field("did", 64), field("model", 64), field("name", 64), field("mac", 17))
      }
      return
    }

    // The text form of older versions: the band's fields stand before its key.
    var hit = false
    for (match in TEXT_KEY.findAll(text)) {
      if (!plausible(match.groupValues[1])) continue
      hit = true
      val before = text.substring(maxOf(0, match.range.first - NEARBY), match.range.first)
      fun last(pattern: Regex) = pattern.findAll(before).lastOrNull()?.groupValues?.get(1)
      add(match.groupValues[1], last(TEXT_DID), last(TEXT_MODEL), last(TEXT_NAME), last(TEXT_MAC))
    }
    if (hit) return

    for (match in INFO_KEY.findAll(text)) {
      if (!plausible(match.groupValues[3])) continue
      val did = TEXT_DID.find(text, match.range.first)?.groupValues?.get(1)
      add(match.groupValues[3], did, match.groupValues[2], null, match.groupValues[1])
    }
  }

  /** Visits every object that has a "detail", which is where the key is. */
  private fun walk(node: Any?, depth: Int, add: (String, String?, String?, String?, String?) -> Unit) {
    if (depth > MAX_JSON_DEPTH) return
    when (node) {
      is Map<*, *> -> {
        val raw = node["detail"]
        val detail = if (raw is String && raw.startsWith("{")) MiniJson.parseOrNull(raw) else raw
        if (detail is Map<*, *>) {
          // An empty or missing encryptKey falls through to the server's spelling.
          val key = (detail["encryptKey"] as? String)?.ifEmpty { null } ?: detail["encrypt_key"] as? String
          if (key != null && HEX_KEY.matches(key) && plausible(key)) {
            add(
              key,
              node["did"]?.toString(),
              node["model"] as? String,
              node["name"] as? String,
              detail["macAddress"] as? String ?: detail["mac"] as? String,
            )
          }
        }
        for (child in node.values) walk(child, depth + 1, add)
      }
      is List<*> -> for (child in node) walk(child, depth + 1, add)
    }
  }

  private fun select(knownDid: String?): LogResult {
    val newestIsEmpty = managerEmpty && managerAt != null
    if (found.isEmpty()) return LogResult(if (newestIsEmpty) LogStatus.UNBOUND else LogStatus.NO_KEY)

    val order = compareBy<Found>({ it.time }, { it.rank }, { it.line })
    // Some older forms leave the id out, and a record can be cut off before it: the band is then the
    // one that other records name with the same address and model, unless there are several.
    val named = found.filter { it.did != null && it.tail != null }.distinctBy { Triple(it.did, it.tail, it.model) }
    fun didOf(record: Found) = record.did ?: named
      .filter { it.tail == record.tail && (record.model == null || it.model == record.model) }
      .distinctBy { it.did }.singleOrNull()?.did
    val all = found.sortedWith(order).groupBy { didOf(it) ?: it.tail ?: it.model ?: "?" }.values.map(::Group)

    var bands = all.filter { it.model?.startsWith(BAND_11) == true }
    if (bands.isEmpty()) return LogResult(LogStatus.NO_BAND11, models = all.mapNotNull { it.name ?: it.model }.distinct())
    if (knownDid != null) {
      bands = bands.filter { it.did == knownDid }
      if (bands.isEmpty()) return LogResult(LogStatus.OTHER_BAND)
    }
    bands = bands.sortedWith { a, b -> order.compare(b.newest, a.newest) }
    // The band was removed after its last key was written: that key is dead.
    if (newestIsEmpty && managerAt!!.first > bands[0].newest.time) return LogResult(LogStatus.UNBOUND)

    val out = bands.map {
      PairedBand(it.did, it.model, it.name, it.mac, it.tail, it.newest.time, it.repaired, it.newest.key.hexToBytes())
    }
    return LogResult(if (out.size == 1) LogStatus.OK else LogStatus.CHOOSE, out)
  }

  /**
   * The records of one band, oldest first. The key is always the newest one; the rest comes from
   * the newest record that has it, because the last record of a log can be cut off.
   */
  private class Group(records: List<Found>) {
    val newest = records.last()
    val did = records.lastOrNull { it.did != null }?.did
    val model = records.lastOrNull { it.model != null }?.model
    val name = records.lastOrNull { it.name != null }?.name
    val mac = records.lastOrNull { it.mac != null }?.mac
    val tail = records.lastOrNull { it.tail != null }?.tail
    val repaired = records.distinctBy { it.key }.size > 1
  }

  private companion object {
    const val BUFFER = 64 * 1024
    const val MAX_ENTRIES = 256
    const val MAX_TEXT = 512L * 1024 * 1024
    const val MAX_SKIPPED = 2048L * 1024 * 1024
    const val MAX_LINE = 256 * 1024
    const val MAX_RECORD = 256 * 1024
    const val MAX_JSON_DEPTH = 12
    const val NEARBY = 3000
    const val MANAGER = "WearDeviceManager "
    const val BAND_11 = "miwear.watch.q66"
    const val TIME_SHAPE = "0000-00-00 00:00:00.000"

    val MAIN_LOG = Regex("""(?:^|/)XiaomiFit\.main\.log(?:\.bak\.(\d+))?$""")
    val OTHER_LOG = Regex("""(?:^|/)(?:XiaomiFit|Transfer)\.[A-Za-z.]*log(?:\.bak\.(\d+))?$""")

    const val HEX32 = "([0-9A-Fa-f]{32})(?![0-9A-Fa-f])"
    val JSON_KEY = Regex("\\\\?\"encrypt_?[kK]ey\\\\?\"\\s*:\\s*\\\\?\"$HEX32")
    val TEXT_KEY = Regex("\\bencryptKey='?$HEX32")
    val INFO_KEY = Regex("\\bDeviceInfo\\(address=([^,]*), model=([^,]*), type=\\d+,[^()]*?\\btoken='?$HEX32")
    val TEXT_DID = Regex("""\bdid='?([^',)]{1,64})""")
    val TEXT_MODEL = Regex("""\bmodel='?([^',)]{1,64})""")
    val TEXT_NAME = Regex("""\bname='([^']{1,64})'""")
    val TEXT_MAC = Regex("""\bmac=([0-9A-Fa-fXx:*]{5,17})""")
    val HEX_KEY = Regex("[0-9A-Fa-f]{32}")
    val FULL_MAC = Regex("([0-9A-F]{2}:){5}[0-9A-F]{2}")
    val MAC_TAIL = Regex("[0-9A-F]{2}:[0-9A-F]{2}$")

    /** Drops all zeros and similar placeholders. */
    fun plausible(key: String) = key.lowercase().toSet().size >= 6
  }
}

internal fun String.hexToBytes(): ByteArray =
  ByteArray(length / 2) { ((Character.digit(this[2 * it], 16) shl 4) or Character.digit(this[2 * it + 1], 16)).toByte() }
