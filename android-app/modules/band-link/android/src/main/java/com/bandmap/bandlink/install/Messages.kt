package com.bandmap.bandlink.install

import java.io.ByteArrayOutputStream

/** Writes the few protobuf field kinds the installer needs. */
internal class ProtoWriter {
  private val out = ByteArrayOutputStream()

  fun number(field: Int, value: Long) = apply {
    varint((field.toLong() shl 3))
    varint(value)
  }

  fun bytes(field: Int, value: ByteArray) = apply {
    varint((field.toLong() shl 3) or 2)
    varint(value.size.toLong())
    out.write(value, 0, value.size)
  }

  fun text(field: Int, value: String) = bytes(field, value.toByteArray(Charsets.UTF_8))

  fun message(field: Int, fill: ProtoWriter.() -> Unit) = bytes(field, ProtoWriter().apply(fill).toByteArray())

  fun toByteArray(): ByteArray = out.toByteArray()

  private fun varint(value: Long) {
    var rest = value
    while (rest and 0x7FL.inv() != 0L) {
      out.write((rest.toInt() and 0x7F) or 0x80)
      rest = rest ushr 7
    }
    out.write(rest.toInt())
  }
}

/** Reads a protobuf message. Unknown fields are kept but never needed; a broken one throws. */
internal class ProtoMessage(private val data: ByteArray) {
  class Malformed : Exception("malformed message")

  private val numbers = HashMap<Int, Long>()
  private val blobs = HashMap<Int, MutableList<ByteArray>>()
  private var at = 0

  /** Every field number that occurs. */
  val fields: Set<Int>

  init {
    val seen = HashSet<Int>()
    while (at < data.size) {
      val tag = varint()
      val field = (tag ushr 3).toInt()
      if (field <= 0) throw Malformed()
      seen.add(field)
      when ((tag and 7).toInt()) {
        0 -> numbers[field] = varint()
        1 -> skip(8)
        2 -> {
          val length = varint()
          if (length < 0 || length > data.size - at) throw Malformed()
          blobs.getOrPut(field) { ArrayList() }.add(data.copyOfRange(at, at + length.toInt()))
          at += length.toInt()
        }
        5 -> skip(4)
        else -> throw Malformed()
      }
    }
    fields = seen
  }

  fun number(field: Int): Long? = numbers[field]
  fun int(field: Int): Int? = numbers[field]?.toInt()
  fun bytes(field: Int): ByteArray? = blobs[field]?.last()
  fun text(field: Int): String? = bytes(field)?.toString(Charsets.UTF_8)
  fun message(field: Int): ProtoMessage? = bytes(field)?.let(::ProtoMessage)
  fun messages(field: Int): List<ProtoMessage> = blobs[field].orEmpty().map(::ProtoMessage)

  private fun skip(count: Int) {
    if (count > data.size - at) throw Malformed()
    at += count
  }

  private fun varint(): Long {
    var value = 0L
    var shift = 0
    while (shift < 64) {
      if (at >= data.size) throw Malformed()
      val b = data.u8(at++)
      value = value or ((b and 0x7F).toLong() shl shift)
      if (b and 0x80 == 0) return value
      shift += 7
    }
    throw Malformed()
  }
}

/** The envelope around every protobuf message in both directions. */
internal class WearPacket(data: ByteArray) {
  private val all = ProtoMessage(data)
  val type: Int = all.int(1) ?: -1
  val id: Int = all.int(2) ?: -1

  /** A failure the band reports instead of an answer. */
  val error: Int? = all.int(100)?.takeIf { it != 0 }

  /** Null when the packet has no body of its kind. */
  val payload: ProtoMessage? = PAYLOAD_FIELD[type]?.let(all::message)

  companion object {
    const val ACCOUNT = 1
    const val APPS = 20
    const val MASS = 22

    /** Payload field for each type; the numbers differ. */
    val PAYLOAD_FIELD = mapOf(ACCOUNT to 3, APPS to 22, MASS to 24)

    const val AUTH_VERIFY = 26
    const val AUTH_CONFIRM = 27
    const val APP_LIST = 0
    const val APP_PREPARE = 1
    const val APP_RESULT = 2
    const val MASS_PREPARE = 0
    const val MASS_CONTROL = 1

    /** Kind of file sent in the bulk transfer: a quick app. */
    const val QUICK_APP = 64

    private fun packet(type: Int, id: Int, fill: (ProtoWriter.() -> Unit)? = null): ByteArray {
      val out = ProtoWriter().number(1, type.toLong()).number(2, id.toLong())
      if (fill != null) out.message(PAYLOAD_FIELD.getValue(type), fill)
      return out.toByteArray()
    }

    fun authVerify(appRandom: ByteArray) = packet(ACCOUNT, AUTH_VERIFY) { message(30) { bytes(1, appRandom) } }

    fun authConfirm(sign: ByteArray, sealedCompanion: ByteArray) = packet(ACCOUNT, AUTH_CONFIRM) {
      message(32) {
        bytes(1, sign)
        bytes(2, sealedCompanion)
      }
    }

    /** How this phone introduces itself: an Android device called BandMap. */
    fun companionDevice(): ByteArray =
      ProtoWriter().number(1, 0).text(3, "BandMap").number(4, 0xFFFFFFFFL).toByteArray()

    fun listApps() = packet(APPS, APP_LIST)

    fun installRequest(packageName: String, versionCode: Long, size: Int) = packet(APPS, APP_PREPARE) {
      message(2) {
        text(1, packageName)
        number(2, versionCode)
        number(3, size.toLong())
      }
    }

    fun massPrepare(md5: ByteArray, size: Int) = packet(MASS, MASS_PREPARE) {
      message(1) {
        number(1, QUICK_APP.toLong())
        bytes(2, md5)
        number(3, size.toLong())
      }
    }
  }
}

/**
 * The only messages this app may ever write to the band: authentication, listing apps, and
 * installing one quick app. The auth key opens the whole band, so everything else (binding,
 * unbinding, reset, removing apps, firmware) is refused here, whatever the code above does.
 */
internal object AllowList {
  class Refused : IllegalStateException("message not on the allow-list")

  fun checkPacket(data: ByteArray) {
    val ok = try {
      allowed(ProtoMessage(data))
    } catch (e: ProtoMessage.Malformed) {
      false
    }
    if (!ok) throw Refused()
  }

  private fun allowed(packet: ProtoMessage): Boolean {
    val type = packet.int(1) ?: return false
    val id = packet.int(2) ?: return false
    val field = WearPacket.PAYLOAD_FIELD[type] ?: return false
    if (type == WearPacket.APPS && id == WearPacket.APP_LIST) return packet.fields == setOf(1, 2)
    if (packet.fields != setOf(1, 2, field)) return false
    val payload = packet.message(field) ?: return false
    return when (type to id) {
      WearPacket.ACCOUNT to WearPacket.AUTH_VERIFY -> payload.fields == setOf(30)
      WearPacket.ACCOUNT to WearPacket.AUTH_CONFIRM -> payload.fields == setOf(32)
      WearPacket.APPS to WearPacket.APP_PREPARE -> payload.fields == setOf(2)
      WearPacket.MASS to WearPacket.MASS_PREPARE ->
        payload.fields == setOf(1) && payload.message(1)?.int(1) == WearPacket.QUICK_APP
      else -> false
    }
  }

  /** The first block names the kind of file; the band must never get a firmware here. */
  fun checkBlock(packet: ByteArray) {
    val ok = packet.size > MassStream.BLOCK_HEADER &&
      packet.u8(0) == Layer2.MASS && packet.u8(1) == Layer2.CLEAR && packet.u16(4) in 1..packet.u16(2) &&
      (packet.u16(4) != 1 || (packet.size >= 8 && packet.u8(6) == 0 && packet.u8(7) == WearPacket.QUICK_APP))
    if (!ok) throw Refused()
  }
}
