package com.bandmap.bandlink.install

import java.io.InputStream
import java.io.OutputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import kotlin.concurrent.thread

/** Whole installs against [FakeBand] over piped streams. */
class BandInstallerTest {
  private val key = "00112233445566778899aabbccddeeff".hexToBytes()
  private val file = ByteArray(5_000) { (it * 31 + it / 256).toByte() }
  private val app = BandPackage("com.bandmap.app", 13, "1.5.2", file)
  private val report = InstallReport(listOf("test"))
  private val cancel = CancelToken()
  private val progress = ArrayList<Pair<InstallStep, Double>>()

  private fun install(band: FakeBand, authKey: ByteArray = key, timing: Timing = FAST): InstallResult =
    BandInstaller(app, authKey, report, cancel, timing) { step, value -> progress.add(step to value) }.run { band.connect() }

  private fun failure(band: FakeBand, authKey: ByteArray = key, timing: Timing = FAST): InstallError {
    try {
      install(band, authKey, timing)
    } catch (e: InstallException) {
      return e.error
    }
    fail("the install succeeded\n$report")
    throw AssertionError()
  }

  private fun assertInstalled(band: FakeBand, result: InstallResult = install(band)) {
    assertFalse(result.alreadyInstalled)
    assertEquals(13L, result.versionCode)
    assertArrayEquals(file, band.received)
  }

  @Test fun fullInstall() {
    val band = FakeBand(key, installed = mapOf("com.example.other" to 3))
    assertInstalled(band)
    assertEquals(InstallStep.entries, progress.map { it.first }.distinct())
    val sending = progress.filter { it.first == InstallStep.SENDING }.map { it.second }
    assertEquals(sending.sorted(), sending)
    assertTrue(progress.all { it.second in 0.0..1.0 })
    assertEquals(InstallStep.INSTALLING to 1.0, progress.last())
    assertTrue("$report", "resent 0, NAKs 0" in "$report")
  }

  @Test fun updatesAnOlderVersion() = assertInstalled(FakeBand(key, installed = mapOf("com.bandmap.app" to 12)))

  @Test fun sameOrNewerVersionIsLeftAlone() {
    for (version in listOf(13, 14)) {
      val band = FakeBand(key, installed = mapOf("com.bandmap.app" to version))
      val result = install(band)
      assertTrue(result.alreadyInstalled)
      assertEquals(version.toLong(), result.versionCode)
      assertEquals(0, band.phonePackets(20, 1))
      assertEquals(0, band.blocks)
    }
  }

  @Test fun bandMayEncryptItsConfirmation() = assertInstalled(FakeBand(key).apply { encryptsConfirm = true })

  @Test fun wrongKey() {
    val band = FakeBand("01112233445566778899aabbccddeeff".hexToBytes())
    assertEquals(InstallError.WRONG_KEY, failure(band))
    // Nothing derived from the wrong key goes out, and there is no second try.
    assertEquals(0, band.phonePackets(1, 27))
    assertEquals(1, band.connections)
  }

  @Test fun notBound() = assertEquals(InstallError.NOT_BOUND, failure(FakeBand(key).apply { accountError = 4 }))

  @Test fun otherRefusalsOfThePhone() {
    assertEquals(InstallError.AUTH_FAILED, failure(FakeBand(key).apply { accountError = 10 }))
    assertEquals(InstallError.AUTH_FAILED, failure(FakeBand(key).apply { confirms = false }))
  }

  @Test fun refusalsOfTheApp() {
    val codes = mapOf(
      1 to InstallError.BAND_BUSY, 3 to InstallError.LOW_STORAGE, 4 to InstallError.LOW_BATTERY, 5 to InstallError.DOWNGRADE,
      6 to InstallError.REFUSED, 7 to InstallError.TOO_MANY_APPS, 8 to InstallError.REFUSED, 255 to InstallError.REFUSED,
    )
    for ((status, error) in codes) {
      val first = FakeBand(key).apply { installStatus = status }
      assertEquals(error, failure(first))
      assertEquals(0, first.phonePackets(22, 0))
      val second = FakeBand(key).apply { massStatus = status }
      assertEquals(error, failure(second))
      assertEquals(0, second.blocks)
    }
  }

  @Test fun duplicatedNeedsTheListToAgree() {
    assertEquals(InstallError.REFUSED, failure(FakeBand(key).apply { installStatus = 2 }))
    // The app shows up in the list only when asked again.
    val band = FakeBand(key)
    band.installStatus = 2
    band.fate = { _, count ->
      if (count == 4) band.installed["com.bandmap.app"] = 13
      FakeBand.Fate.ACCEPT
    }
    assertTrue(install(band).alreadyInstalled)
  }

  @Test fun listRefused() {
    assertEquals(InstallError.BAND_BUSY, failure(FakeBand(key).apply { listError = 6 }))
    assertEquals(InstallError.REFUSED, failure(FakeBand(key).apply { listError = 1 }))
  }

  @Test fun continuesAnEarlierTransfer() {
    for (size in listOf(1, 100, 1_250, file.size - 1)) {
      progress.clear()
      val band = FakeBand(key).apply { kept = file.copyOf(size) }
      assertInstalled(band)
      assertEquals((file.size - size + 26 + 249) / 250, band.blocks)
      val sending = progress.filter { it.first == InstallStep.SENDING }.map { it.second }.drop(1)
      assertTrue("$sending", sending == sending.sorted() && sending.all { it in size / 5_000.0 - 0.01..1.0 })
    }
    assertTrue("$report", "from byte 1250 of 5000" in "$report")
  }

  @Test fun continuesAfterABreak() {
    val band = FakeBand(key).apply { keepsPart = true }
    band.onBlock = { if (it == 5) band.drop() }
    assertEquals(InstallError.LINK_LOST, failure(band))
    band.onBlock = {}
    assertInstalled(band)
    // Five blocks of 250 bytes had arrived, less the header of the stream.
    assertTrue("$report", "from byte 1228 of 5000" in "$report")
  }

  @Test fun nothingLeftToSendIsAnError() {
    val band = FakeBand(key).apply { kept = file }
    assertEquals(InstallError.INSTALL_FAILED, failure(band))
    assertEquals(0, band.blocks)
  }

  @Test fun unreadableListAfterTheInstallDoesNotMatter() =
    assertInstalled(FakeBand(key).apply { brokenListAfterwards = true })

  @Test fun unreadableAnswerIsNoAnswer() {
    val band = FakeBand(key)
    band.onBlock = { if (it == 2) band.send(20, 2) { message(22) { bytes(4, byteArrayOf(0x0A, 0x7F)) } } }
    assertInstalled(band)
    assertTrue("$report", "broken message ignored" in "$report")
  }

  @Test fun failedResults() {
    assertEquals(InstallError.INSTALL_FAILED, failure(FakeBand(key).apply { resultCode = 1 }))
    assertEquals(InstallError.VERIFY_FAILED, failure(FakeBand(key).apply { resultCode = 2 }))
    // A failure can come without a name, a success for another app is not ours.
    assertEquals(InstallError.VERIFY_FAILED, failure(FakeBand(key).apply { resultCode = 2; resultPackage = null }))
    assertEquals(InstallError.TIMEOUT, failure(FakeBand(key).apply { resultPackage = "com.example.other" }))
    assertInstalled(FakeBand(key).apply { resultPackage = null })
  }

  @Test fun failureDuringTheTransferEndsIt() {
    val band = FakeBand(key)
    band.onBlock = { if (it == 3) { band.resultCode = 1; band.result() } }
    assertEquals(InstallError.INSTALL_FAILED, failure(band))
    assertNull(band.received)
  }

  @Test fun lostFrameIsSentAgainOnNak() {
    val band = FakeBand(key)
    band.fate = { frame, count -> if (count == 8 && frame.payload.u8(0) == Layer2.MASS) FakeBand.Fate.LOSE else FakeBand.Fate.ACCEPT }
    assertInstalled(band)
    assertTrue(band.naksSent > 0)
  }

  @Test fun lostAcknowledgementsLeadToARepeat() {
    val band = FakeBand(key)
    // The whole first window arrives, but its confirmations get lost.
    band.fate = { _, count -> if (count in 6..13) FakeBand.Fate.ACCEPT_WITHOUT_ACK else FakeBand.Fate.ACCEPT }
    assertInstalled(band)
    assertTrue(band.blocks > file.size / 250 + 1)
  }

  @Test fun lostRequestsAreRepeated() {
    val band = FakeBand(key)
    band.fate = { _, count -> if (count in listOf(1, 3, 7, 12)) FakeBand.Fate.LOSE else FakeBand.Fate.ACCEPT }
    assertInstalled(band)
  }

  @Test fun framesInPieces() = assertInstalled(FakeBand(key).apply { chunk = 1 })
  @Test fun framesInOneGo() = assertInstalled(FakeBand(key).apply { chunk = 0 })

  @Test fun junkBeforeFrames() {
    val answerToHello = "badcfe00c00300000101ef".hexToBytes()
    assertInstalled(FakeBand(key).apply { junk = answerToHello })
    assertInstalled(FakeBand(key).apply { junk = "a5a5a50002a5".hexToBytes(); chunk = 3 })
  }

  @Test fun smallerWindowOfTheBand() {
    val band = FakeBand(key, window = 2)
    var open = 0
    var most = 0
    // Acknowledges every second block only, so more than two open blocks would show.
    band.fate = { frame, _ ->
      if (frame.payload.u8(0) == Layer2.MASS) {
        open++
        most = maxOf(most, open)
        val last = frame.payload.u16(4) == frame.payload.u16(2)
        if (open == 2 || last) {
          open = 0
          FakeBand.Fate.ACCEPT
        } else FakeBand.Fate.ACCEPT_WITHOUT_ACK
      } else FakeBand.Fate.ACCEPT
    }
    assertInstalled(band)
    assertEquals(2, most)
  }

  @Test fun sequenceNumbersWrapAround() {
    val band = FakeBand(key, slice = 40, window = 32)
    assertInstalled(band)
    assertTrue(band.blocks == 148 && band.biggestSlice == 40)
    val small = FakeBand(key, slice = 32, window = 200)
    val big = ByteArray(9_000) { it.toByte() }
    BandInstaller(BandPackage("com.bandmap.app", 13, "1", big), key, report, cancel, FAST).run { small.connect() }
    assertArrayEquals(big, small.received)
    assertTrue(small.blocks > 300)
  }

  @Test fun unusableBlockSize() = assertEquals(InstallError.INSTALL_FAILED, failure(FakeBand(key, slice = 7)))

  @Test fun silentFromTheStart() {
    assertEquals(InstallError.NO_ANSWER, failure(FakeBand(key).apply { answersStart = false }))
  }

  @Test fun silentDuringAuthentication() {
    assertEquals(InstallError.NO_ANSWER, failure(FakeBand(key).apply { answersPackets = false }))
  }

  @Test fun silentDuringTheTransfer() {
    val band = FakeBand(key)
    band.fate = { _, count -> if (count > 8) FakeBand.Fate.LOSE else FakeBand.Fate.ACCEPT }
    assertEquals(InstallError.LINK_LOST, failure(band))
    assertEquals(1, band.connections)
  }

  @Test fun silentAfterTheTransfer() = assertEquals(InstallError.TIMEOUT, failure(FakeBand(key).apply { resultCode = null }))

  @Test fun hangingWrite() {
    // The band stops reading: the write blocks until the watchdog closes the link.
    val band = FakeBand(key).apply { reads = false; pipeCapacity = 16 }
    assertEquals(InstallError.LINK_LOST, failure(band))
  }

  @Test fun connectionBreaksDuringTheTransfer() {
    val band = FakeBand(key)
    band.onBlock = { if (it == 5) band.drop() }
    assertEquals(InstallError.LINK_LOST, failure(band))
    assertEquals(1, band.connections)
  }

  @Test fun breakBeforeAuthenticationIsTriedOnceMore() {
    val band = FakeBand(key)
    band.fate = { _, count ->
      if (count == 1) band.drop()
      FakeBand.Fate.ACCEPT
    }
    assertInstalled(band)
    assertEquals(2, band.connections)

    val hopeless = FakeBand(key)
    hopeless.fate = { _, _ ->
      hopeless.drop()
      FakeBand.Fate.LOSE
    }
    assertEquals(InstallError.LINK_LOST, failure(hopeless))
    assertEquals(2, hopeless.connections)
  }

  @Test fun bandRestartsTheSession() {
    for (block in listOf(null, 5)) {
      val band = FakeBand(key)
      var done = false
      if (block == null) {
        band.fate = { _, count ->
          if (count == 1) {
            band.restart()
            FakeBand.Fate.LOSE
          } else FakeBand.Fate.ACCEPT
        }
      } else {
        band.onBlock = {
          if (it == block && !done) {
            done = true
            band.restart()
          }
        }
      }
      assertInstalled(band)
      assertEquals(2, band.phonePackets(1, 26) + if (block == null) 1 else 0)
      assertEquals(1, band.connections)
    }
  }

  @Test fun bandAsksForTheSession() {
    // Instead of answering, and right after its answer in the same read.
    for (answers in listOf(false, true)) {
      val band = FakeBand(key).apply { answersStart = answers; asksForStart = true; chunk = 0 }
      assertInstalled(band)
      assertEquals(1, band.phonePackets(1, 26))
      assertEquals(1, band.connections)
    }
  }

  @Test fun oddFailuresOfTheStreamsCountAsALostLink() {
    val read = object : InputStream() {
      override fun read(): Int = throw NullPointerException()
    }
    val silent = Pipe()
    val write = object : OutputStream() {
      override fun write(b: Int) = throw IllegalStateException()
    }
    val uncaught = ArrayList<Throwable>()
    val before = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { _, e -> uncaught.add(e) }
    try {
      for ((from, to) in listOf(read to Pipe().output, silent.input to write)) {
        val transport = object : Transport {
          override val input = from
          override val output = to
          override fun close() = silent.close()
        }
        try {
          BandInstaller(app, key, report, cancel, FAST).run { transport }
          fail("the install succeeded")
        } catch (e: InstallException) {
          assertEquals(InstallError.LINK_LOST, e.error)
        }
      }
    } finally {
      Thread.setDefaultUncaughtExceptionHandler(before)
    }
    assertEquals(emptyList<Throwable>(), uncaught)
  }

  @Test fun bandStopsOrPausesTheTransfer() {
    for ((op, error) in listOf(2 to InstallError.INSTALL_FAILED, 3 to InstallError.INSTALL_FAILED, 1 to InstallError.TIMEOUT)) {
      val band = FakeBand(key)
      band.onBlock = { if (it == 2) band.send(22, 1) { message(24) { message(3) { number(1, op.toLong()) } } } }
      assertEquals(error, failure(band))
    }
  }

  @Test fun otherTrafficIsConfirmedAndIgnored() {
    val band = FakeBand(key)
    band.onBlock = {
      band.send(2, 82) {}
      band.data(byteArrayOf(5, 1, 9, 9, 9))
      // Not numbered: these must be neither confirmed nor counted.
      band.write(Frame(Frame.DATA, 200, byteArrayOf(1, 1, 8, 2), fast = true))
      // A repeat of an old frame, and one from the future.
      band.write(Frame(Frame.DATA, 0, byteArrayOf(1, 1, 8, 2)))
      band.write(Frame(Frame.DATA, 120, byteArrayOf(1, 1, 8, 2)))
      band.write(byteArrayOf(0xA5.toByte(), 0xA5.toByte(), 3))
    }
    assertInstalled(band)
    val acks = band.phoneFrames.filter { it.type == Frame.ACK }.map { it.seq }
    assertTrue(acks.containsAll((0..44).toList()))
    assertTrue(200 !in acks && 120 !in acks)
    assertTrue(band.phoneFrames.any { it.type == Frame.NAK })
  }

  @Test fun cancelDuringTheTransfer() {
    val band = FakeBand(key)
    band.onBlock = { if (it == 4) cancel.cancel() }
    assertEquals(InstallError.CANCELLED, failure(band))
    assertNull(band.received)
  }

  @Test fun cancelWhileTheBandIsSilent() {
    val band = FakeBand(key).apply { answersPackets = false }
    thread { Thread.sleep(200); cancel.cancel() }
    val startedAt = System.nanoTime()
    assertEquals(InstallError.CANCELLED, failure(band, timing = Timing()))
    assertTrue(System.nanoTime() - startedAt < 3_000_000_000)
  }

  @Test fun cancelBeforeConnecting() {
    cancel.cancel()
    val band = FakeBand(key)
    assertEquals(InstallError.CANCELLED, failure(band))
    assertEquals(0, band.connections)
  }

  @Test fun onlyAllowedMessagesAreWritten() {
    val band = FakeBand(key)
    install(band)
    val seen = listOf(1 to 26, 1 to 27, 20 to 0, 20 to 1, 22 to 0).sumOf { (type, id) -> band.phonePackets(type, id) }
    assertEquals(band.phoneFrames.count { it.type == Frame.DATA && it.payload.u8(0) == Layer2.PROTOBUF }, seen)
    assertEquals(setOf(Layer2.PROTOBUF, Layer2.MASS), band.phoneFrames.filter { it.type == Frame.DATA }.map { it.payload.u8(0) }.toSet())
  }

  @Test fun reportHoldsNothingPrivate() {
    val band = FakeBand(key, installed = mapOf("com.example.other" to 3))
    install(band)
    val random = ByteArray(16) { (it * 7 + 1).toByte() }
    val keys = band.phoneFrames.first { it.type == Frame.DATA }.let { frame ->
      SessionKeys(key, WearPacket(frame.payload.copyOfRange(2, frame.payload.size)).payload!!.message(30)!!.bytes(1)!!, random)
    }
    val text = report.toString().lowercase()
    for (secret in listOf(key, random, keys.bandKey, keys.phoneKey, keys.appSign())) assertFalse(secret.hex().take(8) in text)
    assertFalse("com.example.other" in text)
    assertTrue("install result: code 0" in text)

    report.add("connect to 02:00:00:12:34:56 with 0f1e2d3c4b5a69788796a5b4c3d2e1f0")
    assertTrue(report.toString().endsWith("connect to [address] with [hex]"))
  }

  @Test fun reportStaysShort() {
    repeat(1_000) { report.add("line $it") }
    report.end("failed: TIMEOUT")
    assertTrue(report.toString().lines().size < 410)
    assertTrue(report.toString().endsWith("failed: TIMEOUT"))
  }
}
