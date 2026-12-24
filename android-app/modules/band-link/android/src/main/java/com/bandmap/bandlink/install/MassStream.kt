package com.bandmap.bandlink.install

import java.util.zip.CRC32

/** The bulk transfer of one file: a header, the file and a checksum, cut into blocks. */
internal class MassStream(file: ByteArray, md5: ByteArray, slice: Int, resumeFrom: Int = 0) {
  private val stream: ByteArray
  private val fragment = slice - BLOCK_HEADER

  val length: Int get() = stream.size

  /** Number of blocks; they are numbered from 1. */
  val total: Int

  init {
    require(fragment > 1 && slice <= 0xFFFF)
    val count = file.size - resumeFrom
    stream = ByteArray(HEADER + count + 4)
    stream[1] = WearPacket.QUICK_APP.toByte()
    md5.copyInto(stream, 2)
    stream.putU32(18, count.toLong())
    file.copyInto(stream, HEADER, resumeFrom)
    val crc = CRC32()
    crc.update(stream, 0, HEADER + count)
    stream.putU32(HEADER + count, crc.value)
    total = (stream.size + fragment - 1) / fragment
    require(total <= 0xFFFF)
  }

  /** The whole layer 2 packet of block [index], 1 to [total]. */
  fun block(index: Int): ByteArray {
    val from = (index - 1) * fragment
    val to = minOf(from + fragment, stream.size)
    val out = ByteArray(BLOCK_HEADER + to - from)
    out[0] = Layer2.MASS.toByte()
    out[1] = Layer2.CLEAR.toByte()
    out.putU16(2, total)
    out.putU16(4, index)
    stream.copyInto(out, BLOCK_HEADER, from, to)
    return out
  }

  companion object {
    const val BLOCK_HEADER = 6
    const val DEFAULT_SLICE = 4096
    private const val HEADER = 22
  }
}
