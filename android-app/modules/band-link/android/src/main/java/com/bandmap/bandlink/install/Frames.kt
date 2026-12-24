package com.bandmap.bandlink.install

/** Little-endian helpers: every number in the frames is written low byte first. */
internal fun ByteArray.u8(at: Int): Int = this[at].toInt() and 0xFF
internal fun ByteArray.u16(at: Int): Int = u8(at) or (u8(at + 1) shl 8)
internal fun ByteArray.putU16(at: Int, value: Int) {
  this[at] = value.toByte()
  this[at + 1] = (value ushr 8).toByte()
}
internal fun ByteArray.putU32(at: Int, value: Long) {
  putU16(at, value.toInt() and 0xFFFF)
  putU16(at + 2, (value ushr 16).toInt() and 0xFFFF)
}

/** CRC-16/ARC, over the payload of a frame. */
internal fun crc16(data: ByteArray, from: Int = 0, to: Int = data.size): Int {
  var crc = 0
  for (i in from until to) {
    crc = crc xor data.u8(i)
    repeat(8) { crc = if (crc and 1 != 0) (crc ushr 1) xor 0xA001 else crc ushr 1 }
  }
  return crc
}

/** Layer 1: magic, type, sequence number, length, checksum, payload. */
internal class Frame(val type: Int, val seq: Int, val payload: ByteArray = EMPTY, val fast: Boolean = false) {
  fun encode(): ByteArray {
    require(payload.size <= 0xFFFF)
    val out = ByteArray(HEADER + payload.size)
    out[0] = MAGIC
    out[1] = MAGIC
    out[2] = (type or if (fast) FAST else 0).toByte()
    out[3] = seq.toByte()
    out.putU16(4, payload.size)
    out.putU16(6, crc16(payload))
    payload.copyInto(out, HEADER)
    return out
  }

  companion object {
    const val NAK = 0
    const val ACK = 1
    const val CMD = 2
    const val DATA = 3
    const val HEADER = 8
    const val MAGIC = 0xA5.toByte()
    const val FAST = 0x10
    val EMPTY = ByteArray(0)
  }
}

/**
 * Cuts the received byte stream into frames. Reads can hold half a frame or several; anything
 * between frames, a reply to the hello included, is dropped.
 */
internal class FrameDecoder {
  private var buffer = ByteArray(8192)
  private var start = 0
  private var end = 0

  /** Bytes thrown away so far, for the report. */
  var dropped = 0L
    private set

  fun feed(data: ByteArray, count: Int = data.size): List<Frame> {
    if (start > 0) {
      buffer.copyInto(buffer, 0, start, end)
      end -= start
      start = 0
    }
    if (end + count > buffer.size) buffer = buffer.copyOf(maxOf(buffer.size * 2, end + count))
    data.copyInto(buffer, end, 0, count)
    end += count

    val out = ArrayList<Frame>()
    while (true) {
      dropTo(nextHeader(start))
      val size = sizeAt(start) ?: break
      if (end - start < size) {
        // A damaged length would make us wait for bytes that never come. When a complete frame
        // already follows, this one is broken.
        dropTo(completeFrameAfter(start) ?: break)
        continue
      }
      if (!checksumOk(start, size)) {
        dropTo(start + 1)
        continue
      }
      val kind = buffer.u8(start + 2)
      out.add(
        Frame(
          type = kind and 0x0F,
          seq = buffer.u8(start + 3),
          payload = buffer.copyOfRange(start + Frame.HEADER, start + size),
          fast = kind and Frame.FAST != 0,
        )
      )
      start += size
    }
    return out
  }

  private fun dropTo(at: Int) {
    dropped += at - start
    start = at
  }

  /** First place from [from] on where a header stands or, at the very end, may be starting. */
  private fun nextHeader(from: Int): Int {
    var i = from
    while (i < end) {
      if (buffer[i] == Frame.MAGIC && (i + 1 >= end || buffer[i + 1] == Frame.MAGIC) && (i + 2 >= end || kindOk(buffer.u8(i + 2)))) return i
      i++
    }
    return end
  }

  private fun kindOk(kind: Int) = kind and 0x0F <= Frame.DATA && kind and 0xE0 == 0

  /** Size of the frame at [at], or null while its header is incomplete. */
  private fun sizeAt(at: Int): Int? = if (end - at < Frame.HEADER) null else Frame.HEADER + buffer.u16(at + 4)

  private fun checksumOk(at: Int, size: Int) = crc16(buffer, at + Frame.HEADER, at + size) == buffer.u16(at + 6)

  private fun completeFrameAfter(at: Int): Int? {
    var i = nextHeader(at + 1)
    while (true) {
      val size = sizeAt(i) ?: return null
      if (end - i >= size && checksumOk(i, size)) return i
      i = nextHeader(i + 1)
    }
  }
}

/** What both sides tell each other when a session starts. */
internal class SessionParams(val maxPacket: Int, val window: Int, val timeoutMs: Int) {
  fun encode(command: Int): ByteArray {
    val out = ByteArray(22)
    out[0] = command.toByte()
    entry(out, 1, KEY_VERSION, 3)
    out[4] = 1 // version 1.0.0
    entry(out, 7, KEY_MAX_PACKET, 2)
    out.putU16(10, maxPacket)
    entry(out, 12, KEY_WINDOW, 2)
    out.putU16(15, window)
    entry(out, 17, KEY_TIMEOUT, 2)
    out.putU16(20, timeoutMs)
    return out
  }

  private fun entry(out: ByteArray, at: Int, key: Int, length: Int) {
    out[at] = key.toByte()
    out.putU16(at + 1, length)
  }

  companion object {
    const val START_REQ = 1
    const val START_RSP = 2
    private const val KEY_VERSION = 1
    private const val KEY_MAX_PACKET = 2
    private const val KEY_WINDOW = 3
    private const val KEY_TIMEOUT = 4

    /** What this side announces on a serial link. */
    val OURS = SessionParams(maxPacket = 0xFC00, window = 32, timeoutMs = 10_000)

    /** Entries may come in any order; a missing one is 0. */
    fun decode(payload: ByteArray): SessionParams {
      val values = HashMap<Int, Int>()
      var at = 1
      while (at + 3 <= payload.size) {
        val length = payload.u16(at + 1)
        if (at + 3 + length > payload.size) break
        if (length == 2) values[payload.u8(at)] = payload.u16(at + 3)
        at += 3 + length
      }
      return SessionParams(values[KEY_MAX_PACKET] ?: 0, values[KEY_WINDOW] ?: 0, values[KEY_TIMEOUT] ?: 0)
    }
  }
}

/** Layer 2: the first two bytes of a DATA payload. */
internal object Layer2 {
  const val PROTOBUF = 1
  const val MASS = 2
  const val NETWORK = 7
  const val MULTI_MODAL = 10
  const val CLEAR = 1
  const val ENCRYPTED = 2

  fun packet(channel: Int, opcode: Int, body: ByteArray): ByteArray {
    val out = ByteArray(2 + body.size)
    out[0] = channel.toByte()
    out[1] = opcode.toByte()
    body.copyInto(out, 2)
    return out
  }
}
