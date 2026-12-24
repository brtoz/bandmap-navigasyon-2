package com.bandmap.bandlink.install

import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** The band started a new session: counters are back at 0 and authentication is gone. */
internal class SessionRestarted : Exception()

/**
 * One connection to the band: session start, sequence numbers, acknowledgements, resending and
 * encryption. Everything except reading runs on the caller's thread, inside [step], so there is
 * exactly one writer and no locking. A second thread only reads, and a third closes the
 * transport when a write hangs.
 */
internal class BandLink(
  private val transport: Transport,
  private val report: InstallReport,
  private val cancel: CancelToken,
  private val timing: Timing,
) {
  private class Sent(val seq: Int, val bytes: ByteArray) {
    var writtenAt = 0L
    var retries = 0
  }

  private val received = LinkedBlockingQueue<ByteArray>()
  private val decoder = FrameDecoder()
  private val inbox = ArrayDeque<WearPacket>()

  // Written by the reader and the watchdog as well.
  @Volatile private var broken = false
  @Volatile private var closed = false
  @Volatile private var writingSince = 0L

  private var up = false
  private var restarted = false
  private var window = SessionParams.OURS.window
  private var nextSeq = 0
  private var expectedSeq = 0
  private var acceptedAny = false
  private val unacked = ArrayDeque<Sent>()
  private var progressAt = 0L
  private var lastNak = -1
  private var lastNakAt = 0L

  /** The band's largest packet, or 0 when it did not say. */
  var bandMaxPacket = 0
    private set

  /** Key for packets to the band; null while authenticating, when they go out in clear. */
  var sendKey: ByteArray? = null
  /** Key for packets from the band. Each packet says itself whether it is encrypted. */
  var receiveKey: ByteArray? = null

  /** Frames sent and not yet acknowledged. */
  val pending: Int get() = unacked.size
  val hasRoom: Boolean get() = unacked.size < window

  // For the report.
  private var resent = 0
  private var naks = 0
  private var duplicates = 0
  private var gaps = 0

  /** Says hello and waits until the band has accepted the session. */
  fun open() {
    startThreads()
    write(HELLO)
    var tries = 0
    while (!up) {
      if (tries > START_RESENDS) throw InstallException(InstallError.NO_ANSWER, "The band did not answer the session start")
      write(Frame(Frame.CMD, 0, SessionParams.OURS.encode(SessionParams.START_REQ)).encode())
      tries++
      val until = now() + timing.startResend
      while (!up && now() < until) {
        try {
          step(until)
        } catch (e: SessionRestarted) {
          // The band's own start request followed its answer: nothing has been sent yet, so
          // nothing is lost.
        }
      }
    }
    report.add("session up after $tries start request(s), window $window, band max packet $bandMaxPacket")
  }

  /** Sends one protobuf packet, encrypted once authentication has set [sendKey]. */
  fun send(packet: ByteArray) {
    AllowList.checkPacket(packet)
    val key = sendKey
    report.add("> ${describe(WearPacket(packet))}, ${packet.size} bytes${if (key == null) ", clear" else ""}")
    sendData(
      if (key == null) Layer2.packet(Layer2.PROTOBUF, Layer2.CLEAR, packet)
      else Layer2.packet(Layer2.PROTOBUF, Layer2.ENCRYPTED, LinkCrypto.ctr(key, packet))
    )
  }

  /** Sends one block of the bulk transfer. These always go in clear. */
  fun sendBlock(packet: ByteArray) {
    AllowList.checkBlock(packet)
    sendData(packet)
  }

  /** Forgets packets that arrived before a request, so that they are not taken for its answer. */
  fun clearInbox() = inbox.clear()

  /** Waits for the packet [match] accepts; others are dropped. Null when time runs out. */
  fun <T : Any> await(timeoutMs: Long, match: (WearPacket) -> T?): T? {
    val until = now() + timeoutMs
    while (true) {
      poll(match)?.let { return it }
      if (now() >= until) return null
      step(until)
    }
  }

  /** Like [await], but only looks at what is already here. */
  fun <T : Any> poll(match: (WearPacket) -> T?): T? {
    while (inbox.isNotEmpty()) {
      try {
        match(inbox.removeFirst())?.let { return it }
      } catch (e: ProtoMessage.Malformed) {
        // Inner messages are only read here; a broken one is no answer.
        report.add("broken message ignored")
      }
    }
    return null
  }

  /**
   * Waits for the next event, at most until [until], and handles it: incoming frames, resending
   * and the end of the connection.
   */
  fun step(until: Long = now()) {
    cancel.check()
    val wait = minOf(until - now(), TICK).coerceAtLeast(0)
    var chunk = if (broken) received.poll() else received.poll(wait, TimeUnit.MILLISECONDS)
    // What arrived before the connection broke still counts, so it is handled first.
    if (chunk == null && broken) {
      cancel.check()
      throw InstallException(InstallError.LINK_LOST, "The connection to the band was lost")
    }
    while (chunk != null) {
      for (frame in decoder.feed(chunk)) handle(frame)
      chunk = received.poll()
    }
    cancel.check()
    if (restarted) {
      restarted = false
      throw SessionRestarted()
    }
    checkTimers()
  }

  /** Gives the last acknowledgement time to leave, then the caller can close. */
  fun settle() {
    val until = now() + timing.settle
    try {
      while (now() < until) step(until)
    } catch (e: InstallException) {
      // The work is done; how the connection ends does not matter.
    } catch (e: SessionRestarted) {
      // Same.
    }
  }

  fun close() {
    if (closed) return
    closed = true
    broken = true
    closeQuietly(transport)
    forgetKeys()
    inbox.clear()
    unacked.clear()
    report.add("closed; resent $resent, NAKs $naks, duplicates $duplicates, gaps $gaps, junk ${decoder.dropped} bytes")
  }

  private fun forgetKeys() {
    sendKey?.fill(0)
    receiveKey?.fill(0)
    sendKey = null
    receiveKey = null
  }

  private fun startThreads() {
    thread(name = "band-link-read", isDaemon = true) {
      val buffer = ByteArray(4096)
      try {
        while (!closed) {
          val n = transport.input.read(buffer)
          if (n < 0) break
          if (n > 0) received.put(buffer.copyOf(n))
        }
      } catch (e: Exception) {
        // Closed by us or by the band. Some Bluetooth stacks throw other things than IOException
        // when that happens during a read, and on this thread it would end the whole app.
      } finally {
        broken = true
        // Wakes the waiting thread at once.
        received.put(Frame.EMPTY)
      }
    }
    thread(name = "band-link-watch", isDaemon = true) {
      while (!closed) {
        val since = writingSince
        if (since != 0L && now() - since > timing.writeStall) {
          report.add("a write hung; closing")
          closeQuietly(transport)
          break
        }
        Thread.sleep(minOf(TICK, timing.writeStall))
      }
    }
  }

  private fun write(bytes: ByteArray) {
    if (broken) return
    writingSince = now()
    try {
      transport.output.write(bytes)
      transport.output.flush()
    } catch (e: Exception) {
      // Not thrown here: frames that arrived before the break may still matter. See step().
      broken = true
    } finally {
      writingSince = 0L
    }
  }

  private fun sendData(payload: ByteArray) {
    while (!hasRoom) step(now() + TICK)
    val sent = Sent(nextSeq, Frame(Frame.DATA, nextSeq, payload).encode())
    nextSeq = (nextSeq + 1) and 0xFF
    if (unacked.isEmpty()) progressAt = now()
    unacked.addLast(sent)
    write(sent.bytes)
    sent.writtenAt = now()
  }

  private fun handle(frame: Frame) {
    when (frame.type) {
      Frame.CMD -> handleCommand(frame.payload)
      Frame.ACK -> handleAck(frame.seq)
      Frame.NAK -> handleNak(frame.seq)
      Frame.DATA -> handleData(frame)
    }
  }

  private fun handleCommand(payload: ByteArray) {
    if (payload.isEmpty()) return
    when (val command = payload.u8(0)) {
      SessionParams.START_RSP -> {
        // A second answer to a repeated start request changes nothing.
        if (up) return
        adopt(SessionParams.decode(payload))
        up = true
      }
      SessionParams.START_REQ -> {
        report.add("< the band asks for a new session${if (up) " (restart)" else ""}")
        if (up) {
          restarted = true
          forgetKeys()
          inbox.clear()
          resetCounters()
        }
        adopt(SessionParams.decode(payload))
        // Also when the band asks first: with this answer the session is open.
        up = true
        write(Frame(Frame.CMD, 0, SessionParams.OURS.encode(SessionParams.START_RSP)).encode())
      }
      else -> report.add("< session command $command ignored")
    }
  }

  private fun adopt(params: SessionParams) {
    if (params.window > 0) window = minOf(SessionParams.OURS.window, params.window)
    bandMaxPacket = params.maxPacket
  }

  private fun resetCounters() {
    nextSeq = 0
    expectedSeq = 0
    acceptedAny = false
    unacked.clear()
    lastNak = -1
  }

  /** ACK n covers every frame up to and including n. */
  private fun handleAck(seq: Int) {
    val index = unacked.indexOfFirst { it.seq == seq }
    if (index >= 0) acknowledge(index + 1)
  }

  private fun acknowledge(count: Int) {
    if (count == 0) return
    repeat(count) { unacked.removeFirst() }
    progressAt = now()
    lastNak = -1
  }

  /** NAK n: everything before n arrived, send again from n. */
  private fun handleNak(seq: Int) {
    naks++
    val index = unacked.indexOfFirst { it.seq == seq }
    if (index < 0) {
      if (seq == nextSeq) acknowledge(unacked.size)
      return
    }
    acknowledge(index)
    // The band repeats itself for every frame that follows the gap.
    if (lastNak == seq && now() - lastNakAt < timing.sendTimeout / 4) return
    lastNak = seq
    lastNakAt = now()
    resend()
  }

  private fun handleData(frame: Frame) {
    if (!up || frame.payload.size < 2) return
    val channel = frame.payload.u8(0)
    if (frame.fast || channel == Layer2.NETWORK || channel == Layer2.MULTI_MODAL) return
    val ahead = (frame.seq - expectedSeq) and 0xFF
    when {
      ahead == 0 -> {
        expectedSeq = (expectedSeq + 1) and 0xFF
        acceptedAny = true
        write(Frame(Frame.ACK, frame.seq).encode())
        accept(channel, frame.payload)
      }
      ahead < 128 -> {
        gaps++
        write(Frame(Frame.NAK, expectedSeq).encode())
      }
      else -> {
        duplicates++
        if (acceptedAny) write(Frame(Frame.ACK, (expectedSeq - 1) and 0xFF).encode())
      }
    }
  }

  private fun accept(channel: Int, payload: ByteArray) {
    val opcode = payload.u8(1)
    if (channel != Layer2.PROTOBUF) {
      report.add("< channel $channel, ${payload.size} bytes, ignored")
      return
    }
    val body = payload.copyOfRange(2, payload.size)
    val key = receiveKey
    val plain = when {
      opcode == Layer2.CLEAR -> body
      opcode == Layer2.ENCRYPTED && key != null -> LinkCrypto.ctr(key, body)
      else -> {
        report.add("< opcode $opcode, ${body.size} bytes, not readable")
        return
      }
    }
    try {
      val packet = WearPacket(plain)
      report.add("< ${describe(packet)}, ${plain.size} bytes${if (opcode == Layer2.CLEAR) ", clear" else ""}")
      inbox.addLast(packet)
    } catch (e: ProtoMessage.Malformed) {
      report.add("< broken message, ${plain.size} bytes")
    }
  }

  private fun describe(packet: WearPacket): String =
    "type ${packet.type} id ${packet.id}" +
      (packet.payload?.fields?.sorted()?.joinToString(",", " fields ") ?: "") +
      (packet.error?.let { " error $it" } ?: "")

  /** Only the oldest frame counts; when it is late, the whole window goes out again. */
  private fun checkTimers() {
    val oldest = unacked.firstOrNull() ?: return
    if (now() - progressAt >= timing.stall) throw silent()
    if (now() - maxOf(oldest.writtenAt, progressAt) >= timing.sendTimeout) resend()
  }

  private fun resend() {
    val oldest = unacked.firstOrNull() ?: return
    if (oldest.retries >= MAX_RETRIES) throw silent()
    oldest.retries++
    resent += unacked.size
    for (sent in unacked) {
      write(sent.bytes)
      sent.writtenAt = now()
    }
  }

  private fun silent() = InstallException(InstallError.LINK_LOST, "The band stopped confirming what was sent")

  fun now(): Long = System.nanoTime() / 1_000_000

  private companion object {
    /** Asks for the framing version. The answer, if there is one, is skipped. */
    val HELLO = "badcfe00c00300000100ef".hexToBytes()
    const val START_RESENDS = 3
    const val MAX_RETRIES = 3
    const val TICK = 100L
  }
}
