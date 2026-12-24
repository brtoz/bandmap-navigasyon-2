package com.bandmap.bandlink.install

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import kotlin.concurrent.thread

/** Waiting times that keep the tests short. */
internal val FAST = Timing(
  startResend = 150, sendTimeout = 200, stall = 1_500, writeStall = 400, auth = 1_200, reply = 1_200,
  paused = 300, result = 600, verify = 300, settle = 20,
)

/** One direction of a serial link. Writing blocks when [capacity] bytes wait to be read. */
internal class Pipe(private val capacity: Int = 1 shl 20) {
  private val data = ArrayDeque<Byte>()
  private var closed = false
  private val lock = Object()

  val input = object : InputStream() {
    override fun read(): Int {
      val one = ByteArray(1)
      return if (read(one, 0, 1) < 0) -1 else one.u8(0)
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int = synchronized(lock) {
      while (data.isEmpty() && !closed) lock.wait()
      if (data.isEmpty()) return -1
      val n = minOf(len, data.size)
      for (i in 0 until n) b[off + i] = data.removeFirst()
      lock.notifyAll()
      n
    }
  }

  val output = object : OutputStream() {
    override fun write(b: Int) = write(byteArrayOf(b.toByte()), 0, 1)

    override fun write(b: ByteArray, off: Int, len: Int) = synchronized(lock) {
      for (i in off until off + len) {
        while (data.size >= capacity && !closed) lock.wait()
        if (closed) throw IOException("closed")
        data.addLast(b[i])
      }
      lock.notifyAll()
    }
  }

  fun close() = synchronized(lock) {
    closed = true
    lock.notifyAll()
  }
}

/**
 * Plays the band's side of the protocol, with faults that can be switched on. It checks what the
 * phone sends the way a band would: order, checksums, the file itself.
 */
internal class FakeBand(
  private val key: ByteArray,
  private val random: ByteArray = ByteArray(16) { (it * 7 + 1).toByte() },
  private val window: Int = 8,
  private val slice: Int = 256,
  private val packageName: String = "com.bandmap.app",
  /** What is installed before: package name to version. */
  installed: Map<String, Int> = emptyMap(),
) {
  enum class Fate { ACCEPT, LOSE, ACCEPT_WITHOUT_ACK }

  val installed = LinkedHashMap(installed)
  var answersStart = true
  /** Asks for a session by itself as well when the phone does. */
  var asksForStart = false
  /** Error in the account message instead of the band's proof. */
  var accountError: Int? = null
  var confirms = true
  var encryptsConfirm = false
  var listError: Int? = null
  var installStatus = 0
  var massStatus = 0
  /** What the band has of the file from an earlier transfer; it reports the length. */
  var kept = ByteArray(0)
  /** Whether it keeps what it got when a transfer is interrupted. */
  var keepsPart = false
  /** Once the file has arrived, the app list holds an item that cannot be read. */
  var brokenListAfterwards = false
  var resultCode: Int? = 0
  var resultPackage: String? = packageName
  var answersPackets = true
  /** Bytes in front of every frame the band sends. */
  var junk = ByteArray(0)
  /** Writes of this many bytes; 0 collects what one read caused into a single write. */
  var chunk: Int? = null
  /** Decides what happens to the phone's data frames; [count] is the number of arrivals so far. */
  var fate: (frame: Frame, count: Int) -> Fate = { _, _ -> Fate.ACCEPT }
  /** Called for every accepted block, on the band's thread. */
  var onBlock: (index: Int) -> Unit = {}
  var pipeCapacity = 1 shl 20
  var reads = true

  val phoneFrames = ArrayList<Frame>()
  private val raw = ByteArrayOutputStream()
  var received: ByteArray? = null
    private set
  var connections = 0
    private set
  var naksSent = 0
    private set
  var biggestSlice = 0
    private set

  private lateinit var toBand: Pipe
  private lateinit var toPhone: Pipe
  private var out = ByteArrayOutputStream()
  private var expected = 0
  private var arrivals = 0
  private var nextSeq = 0
  private var keys: SessionKeys? = null
  private var appRandom = ByteArray(0)
  private var encrypted = false
  private var expectedMd5 = ByteArray(0)
  private var expectedSize = 0
  private var announcedVersion = 0
  private var stream = ByteArrayOutputStream()

  fun connect(): Transport {
    connections++
    val toBand = Pipe(pipeCapacity).also { this.toBand = it }
    val toPhone = Pipe().also { this.toPhone = it }
    newSession()
    val decoder = FrameDecoder()
    thread(name = "fake-band", isDaemon = true) {
      val buffer = ByteArray(1024)
      while (reads) {
        val n = toBand.input.read(buffer)
        if (n < 0) break
        synchronized(raw) { raw.write(buffer, 0, n) }
        try {
          for (frame in decoder.feed(buffer, n)) handle(frame)
          flush()
        } catch (e: IOException) {
          break
        }
      }
    }
    return object : Transport {
      override val input = toPhone.input
      override val output = toBand.output
      override fun close() {
        toBand.close()
        toPhone.close()
      }
    }
  }

  fun firstBytes(count: Int): ByteArray = synchronized(raw) { raw.toByteArray().copyOf(count) }

  /** The band goes out of range. */
  fun drop() {
    toBand.close()
    toPhone.close()
  }

  /** The band begins a new session by itself. */
  fun restart() {
    newSession()
    write(Frame(Frame.CMD, 0, SessionParams(0xFC00, window, 5000).encode(SessionParams.START_REQ)))
  }

  fun phonePackets(type: Int, id: Int): Int = synchronized(phoneFrames) { packets.count { it.type == type && it.id == id } }
  private val packets = ArrayList<WearPacket>()
  val blocks: Int get() = synchronized(phoneFrames) { phoneFrames.count { it.type == Frame.DATA && it.payload.u8(0) == Layer2.MASS } }

  private fun newSession() {
    if (keepsPart && stream.size() > 22) kept += stream.toByteArray().drop(22).take(expectedSize - kept.size)
    expected = 0
    nextSeq = 0
    keys = null
    encrypted = false
    stream = ByteArrayOutputStream()
  }

  private fun handle(frame: Frame) {
    synchronized(phoneFrames) { phoneFrames.add(frame) }
    when (frame.type) {
      Frame.CMD -> if (frame.payload.u8(0) == SessionParams.START_REQ) {
        if (answersStart) {
          newSession()
          write(Frame(Frame.CMD, 0, SessionParams(0xFC00, window, 5000).encode(SessionParams.START_RSP)))
        }
        if (asksForStart) restart()
      }
      Frame.DATA -> {
        val fate = fate(frame, ++arrivals)
        if (fate == Fate.LOSE) return
        val ahead = (frame.seq - expected) and 0xFF
        if (ahead in 1..127) {
          naksSent++
          write(Frame(Frame.NAK, expected))
          return
        }
        if (ahead != 0) {
          if (fate == Fate.ACCEPT) write(Frame(Frame.ACK, (expected - 1) and 0xFF))
          return
        }
        expected = (expected + 1) and 0xFF
        if (fate == Fate.ACCEPT) write(Frame(Frame.ACK, frame.seq))
        val body = frame.payload.copyOfRange(2, frame.payload.size)
        if (frame.payload.u8(0) == Layer2.MASS) block(frame.payload) else packet(frame.payload.u8(1), body)
      }
    }
  }

  private fun packet(opcode: Int, body: ByteArray) {
    val packet = WearPacket(if (opcode == Layer2.ENCRYPTED) LinkCrypto.ctr(keys!!.phoneKey, body) else body)
    // After authentication a band only listens to encrypted requests.
    check((opcode == Layer2.ENCRYPTED) == encrypted) { "encryption does not match the state" }
    synchronized(phoneFrames) { packets.add(packet) }
    if (!answersPackets) return
    val payload = packet.payload
    when (packet.type to packet.id) {
      1 to 26 -> {
        accountError?.let { code -> return send(1, 26) { message(3) { number(3, code.toLong()) } } }
        appRandom = payload!!.message(30)!!.bytes(1)!!
        val made = SessionKeys(key, appRandom, random)
        keys = made
        send(1, 26) { message(3) { message(31) { bytes(1, random).bytes(2, made.expectedBandSign()) } } }
      }
      1 to 27 -> {
        val confirm = payload!!.message(32)!!
        check(LinkCrypto.same(confirm.bytes(1)!!, keys!!.appSign())) { "wrong proof from the phone" }
        check(LinkCrypto.same(confirm.bytes(2)!!, keys!!.sealCompanion(WearPacket.companionDevice())))
        encrypted = encryptsConfirm
        send(1, 27) { message(3) { message(33) { number(1, if (confirms) 1 else 0) } } }
        encrypted = true
      }
      20 to 0 -> {
        listError?.let { code -> return send(20, 0) { number(100, code.toLong()) } }
        send(20, 0) {
          message(22) {
            if (brokenListAfterwards && received != null) message(1) { bytes(1, byteArrayOf(0x0A, 0x7F)) }
            else message(1) {
              for ((name, version) in installed) message(1) {
                text(1, name).bytes(2, ByteArray(20)).number(3, version.toLong()).number(4, 1).text(5, "App")
              }
            }
          }
        }
      }
      20 to 1 -> {
        val request = payload!!.message(2)!!
        check(request.text(1) == packageName)
        announcedVersion = request.int(2)!!
        expectedSize = request.int(3)!!
        send(20, 1) { message(22) { message(3) { number(1, installStatus.toLong()).number(2, slice.toLong()) } } }
      }
      22 to 0 -> {
        val request = payload!!.message(1)!!
        expectedMd5 = request.bytes(2)!!
        check(request.int(3) == expectedSize)
        send(22, 0) {
          message(24) {
            message(2) { bytes(1, expectedMd5).number(2, massStatus.toLong()).number(3, 0).number(4, kept.size.toLong()).number(5, slice.toLong()) }
          }
        }
      }
      else -> error("unexpected request ${packet.type}/${packet.id}")
    }
  }

  private fun block(packet: ByteArray) {
    biggestSlice = maxOf(biggestSlice, packet.size)
    val total = packet.u16(2)
    val index = packet.u16(4)
    stream.write(packet, 6, packet.size - 6)
    onBlock(index)
    if (index < total) return
    val all = stream.toByteArray()
    check((all.u16(18) or (all.u16(20) shl 16)) == all.size - 26) { "wrong length in the header" }
    val file = kept + all.copyOfRange(22, all.size - 4)
    check(file.size == expectedSize && LinkCrypto.same(LinkCrypto.md5(file), expectedMd5)) { "the file arrived damaged" }
    received = file
    kept = ByteArray(0)
    stream = ByteArrayOutputStream()
    result()
  }

  fun result() {
    val code = resultCode ?: return
    if (code == 0) installed[packageName] = announcedVersion
    send(20, 2) { message(22) { message(4) { number(1, code.toLong()).also { w -> resultPackage?.let { w.text(2, it) } } } } }
  }

  /** Sends a packet to the phone; also usable from [onBlock]. */
  fun send(type: Int, id: Int, fill: ProtoWriter.() -> Unit) {
    val plain = ProtoWriter().number(1, type.toLong()).number(2, id.toLong()).apply(fill).toByteArray()
    val body = if (encrypted) LinkCrypto.ctr(keys!!.bandKey, plain) else plain
    data(Layer2.packet(Layer2.PROTOBUF, if (encrypted) Layer2.ENCRYPTED else Layer2.CLEAR, body))
  }

  fun data(payload: ByteArray) {
    write(Frame(Frame.DATA, nextSeq, payload))
    nextSeq = (nextSeq + 1) and 0xFF
  }

  fun write(frame: Frame) = write(frame.encode())

  fun write(bytes: ByteArray) {
    out.write(junk)
    out.write(bytes)
    if (chunk != 0) flush()
  }

  private fun flush() {
    val bytes = out.toByteArray()
    out.reset()
    val size = chunk?.takeIf { it > 0 } ?: maxOf(1, bytes.size)
    for (from in bytes.indices step size) toPhone.output.write(bytes, from, minOf(size, bytes.size - from))
  }
}
