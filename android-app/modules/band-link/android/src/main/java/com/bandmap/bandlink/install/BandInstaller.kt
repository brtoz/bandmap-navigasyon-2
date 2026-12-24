package com.bandmap.bandlink.install

import java.security.SecureRandom

/** The band app that ships inside the phone app. */
internal class BandPackage(val packageName: String, val versionCode: Long, val versionName: String, val bytes: ByteArray)

/**
 * Puts one quick app on the band: connect, authenticate, look at what is installed, send, wait
 * for the band's verdict. Knows nothing about Android; [run] gets a way to open a connection.
 */
internal class BandInstaller(
  private val app: BandPackage,
  private val authKey: ByteArray,
  private val report: InstallReport,
  private val cancel: CancelToken,
  private val timing: Timing = Timing(),
  private val random: () -> ByteArray = { ByteArray(16).also(SecureRandom()::nextBytes) },
  private val onProgress: (InstallStep, Double) -> Unit = { _, _ -> },
) {
  private class InstalledApp(val packageName: String?, val versionCode: Long)

  private var authenticated = false
  private var step: InstallStep? = null

  fun run(connect: () -> Transport): InstallResult {
    var tries = 0
    while (true) {
      cancel.check()
      enter(InstallStep.CONNECTING)
      authenticated = false
      val transport = connect()
      cancel.watch(transport)
      val link = BandLink(transport, report, cancel, timing)
      try {
        link.open()
        return install(link).also { link.settle() }
      } catch (e: InstallException) {
        // Mi Fitness can take the link back within seconds. Before authentication nothing has
        // happened on the band yet, so one more try is harmless.
        if (e.error != InstallError.LINK_LOST || authenticated || ++tries >= EARLY_TRIES) throw e
        report.add("lost before authentication; connecting again")
      } finally {
        link.close()
      }
    }
  }

  /** Runs the session, from authentication again when the band restarts it. */
  private fun install(link: BandLink): InstallResult {
    var restarts = 0
    while (true) {
      try {
        authenticate(link, restarts > 0)
        authenticated = true
        return check(link)
      } catch (e: SessionRestarted) {
        if (++restarts > MAX_RESTARTS) {
          throw InstallException(InstallError.LINK_LOST, "The band kept restarting the session")
        }
        report.add("session restarted by the band; authenticating again")
      }
    }
  }

  private fun enter(next: InstallStep) {
    if (step != next) report.add("== ${next.wire}")
    step = next
    onProgress(next, 0.0)
  }

  // Authentication

  private fun authenticate(link: BandLink, afterRestart: Boolean) {
    enter(InstallStep.AUTHENTICATING)
    val until = link.now() + timing.auth
    val appRandom = random()
    link.clearInbox()
    link.send(WearPacket.authVerify(appRandom))

    // After a restart the answer to the previous attempt can still be on its way: skip one.
    var skippable = afterRestart
    var skipped = false
    val keys = link.await(until - link.now()) { packet ->
      val account = accountOrThrow(packet) ?: return@await null
      val verify = account.message(31) ?: return@await null
      val bandRandom = verify.bytes(1)
      val sign = verify.bytes(2)
      if (bandRandom?.size != 16 || sign?.size != 32) {
        throw InstallException(InstallError.AUTH_FAILED, "The band's answer has an unknown form")
      }
      val made = SessionKeys(authKey, appRandom, bandRandom)
      if (LinkCrypto.same(made.expectedBandSign(), sign)) return@await made
      made.wipe()
      if (!skippable) throw wrongKey()
      skippable = false
      skipped = true
      null
    } ?: throw if (skipped) wrongKey() else noAnswer("authentication")

    try {
      // The band may answer in clear or encrypted.
      link.receiveKey = keys.bandKey.copyOf()
      link.send(WearPacket.authConfirm(keys.appSign(), keys.sealCompanion(WearPacket.companionDevice())))
      val accepted = link.await(until - link.now()) { packet ->
        accountOrThrow(packet)?.message(33)?.let { it.int(1) == 1 }
      } ?: throw noAnswer("the phone's proof")
      if (!accepted) throw InstallException(InstallError.AUTH_FAILED, "The band refused the phone")
      link.sendKey = keys.phoneKey.copyOf()
    } finally {
      keys.wipe()
    }
    report.add("authenticated")
  }

  /** The account part of an authentication packet; throws when the band reports an error. */
  private fun accountOrThrow(packet: WearPacket): ProtoMessage? {
    if (packet.type != WearPacket.ACCOUNT || (packet.id != WearPacket.AUTH_VERIFY && packet.id != WearPacket.AUTH_CONFIRM)) return null
    val code = packet.payload?.int(3) ?: 0
    if (code == ACCOUNT_NOT_BOUND) throw InstallException(InstallError.NOT_BOUND, "The band is not bound to an account (code 4)")
    if (code != 0) throw InstallException(InstallError.AUTH_FAILED, "The band refused the phone (code $code)")
    packet.error?.let { throw InstallException(InstallError.AUTH_FAILED, "The band refused the phone (error $it)") }
    return packet.payload
  }

  private fun wrongKey() = InstallException(InstallError.WRONG_KEY, "The band uses another key than the one in the log")

  private fun noAnswer(what: String) = InstallException(InstallError.NO_ANSWER, "The band did not answer $what")

  // Install

  private fun check(link: BandLink): InstallResult {
    enter(InstallStep.CHECKING)
    installed(link)?.let { return it }

    // Say which app and version comes, and wait for the band's consent.
    link.clearInbox()
    link.send(WearPacket.installRequest(app.packageName, app.versionCode, app.bytes.size))
    val offer = reply(link, WearPacket.APPS, WearPacket.APP_PREPARE, "the install request") { it.message(3) }
    val offerStatus = offer.int(1) ?: 0
    report.add("install request: status $offerStatus, slice ${offer.int(2) ?: 0}")
    if (offerStatus == STATUS_DUPLICATED) return duplicated(link)
    requireReady(offerStatus)

    val md5 = LinkCrypto.md5(app.bytes)
    link.clearInbox()
    link.send(WearPacket.massPrepare(md5, app.bytes.size))
    val ready = reply(link, WearPacket.MASS, WearPacket.MASS_PREPARE, "the transfer request") { it.message(2) }
    val readyStatus = ready.int(2) ?: 0
    val remained = ready.number(4) ?: 0
    report.add("transfer request: status $readyStatus, slice ${ready.int(5) ?: 0}, remained $remained, compression ${ready.int(3) ?: 0}")
    if (readyStatus == STATUS_DUPLICATED) return duplicated(link)
    requireReady(readyStatus)
    val id = ready.bytes(1)
    if (id != null && !LinkCrypto.same(id, md5)) {
      throw InstallException(InstallError.INSTALL_FAILED, "The band answered for another file")
    }
    // Compression was not offered, and a band that has the whole file has nothing to be sent.
    if (remained !in 0 until app.bytes.size || (ready.int(3) ?: 0) != 0) {
      throw InstallException(InstallError.INSTALL_FAILED, "The band wants to continue an earlier transfer ($remained)")
    }
    // The band keeps what it got of an interrupted transfer of the same file and expects the rest.
    // That this number counts the bytes it has is not certain; if it does not, the checksums make
    // the install fail and no harm is done.
    val offset = remained.toInt()

    var slice = ready.int(5)?.takeIf { it > 0 } ?: offer.int(2)?.takeIf { it > 0 } ?: MassStream.DEFAULT_SLICE
    slice = minOf(slice, 0xFFFF)
    if (link.bandMaxPacket > 0) slice = minOf(slice, link.bandMaxPacket)
    if (slice < MIN_SLICE || app.bytes.size / (slice - MassStream.BLOCK_HEADER) >= 0xFFFF) {
      throw InstallException(InstallError.INSTALL_FAILED, "The band asks for blocks of $slice bytes")
    }
    val early = transfer(link, MassStream(app.bytes, md5, slice, offset), slice, offset)

    enter(InstallStep.INSTALLING)
    val code = early ?: link.await(timing.result, ::resultCode)
      ?: throw InstallException(InstallError.TIMEOUT, "The band did not report the result")
    report.add("install result: code $code")
    if (code != RESULT_SUCCESS) throw failed(code)
    onProgress(InstallStep.INSTALLING, 1.0)
    confirm(link)
    return InstallResult(app.versionCode, alreadyInstalled = false)
  }

  /** The result when this version or a newer one is on the band already, else null. */
  private fun installed(link: BandLink): InstallResult? {
    val version = versionOnBand(link, timing.reply) ?: return null
    return if (version >= app.versionCode) InstallResult(version, alreadyInstalled = true) else null
  }

  /** Asks for the list of apps. A harmless request, so it also shows that the keys work. */
  private fun versionOnBand(link: BandLink, timeoutMs: Long): Long? {
    link.clearInbox()
    link.send(WearPacket.listApps())
    val apps = reply(link, WearPacket.APPS, WearPacket.APP_LIST, "the app list", timeoutMs) { payload ->
      payload.message(1)?.messages(1)?.map { InstalledApp(it.text(1), it.number(3) ?: 0) }
    }
    val ours = apps.find { it.packageName == app.packageName }
    report.add("${apps.size} apps on the band, BandMap: ${ours?.versionCode ?: "no"}, to install: ${app.versionCode}")
    return ours?.versionCode
  }

  /** The band says it has the app. Believed only when the list says so too. */
  private fun duplicated(link: BandLink): InstallResult =
    installed(link) ?: throw InstallException(InstallError.REFUSED, "The band says the app is installed, but does not list it")

  private fun <T : Any> reply(
    link: BandLink,
    type: Int,
    id: Int,
    what: String,
    timeoutMs: Long = timing.reply,
    read: (ProtoMessage) -> T?,
  ): T = link.await(timeoutMs) { packet ->
    if (packet.type != type || packet.id != id) return@await null
    packet.error?.let { throw refused(it, what) }
    packet.payload?.let(read)
  } ?: throw InstallException(InstallError.TIMEOUT, "The band did not answer $what")

  private fun refused(error: Int, what: String) = InstallException(
    // 5 to 7: busy with an update, a log upload or audio.
    if (error in 5..7) InstallError.BAND_BUSY else InstallError.REFUSED,
    "The band refused $what (error $error)",
  )

  private fun requireReady(status: Int) {
    val error = when (status) {
      0 -> return
      1 -> InstallError.BAND_BUSY
      3 -> InstallError.LOW_STORAGE
      4 -> InstallError.LOW_BATTERY
      5 -> InstallError.DOWNGRADE
      7 -> InstallError.TOO_MANY_APPS
      else -> InstallError.REFUSED
    }
    throw InstallException(error, "The band refused the app (status $status)")
  }

  /**
   * Sends all blocks; the band has the first [offset] bytes of the file already. Returns the
   * result code when it arrives before the last confirmation.
   */
  private fun transfer(link: BandLink, stream: MassStream, slice: Int, offset: Int): Int? {
    enter(InstallStep.SENDING)
    val startedAt = link.now()
    var sent = 0
    var pausedAt: Long? = null
    var shown = 0
    fun note() = report.add("sent ${stream.total} blocks of $slice, ${stream.length} bytes in ${link.now() - startedAt} ms")
    if (offset > 0) report.add("continuing an earlier transfer from byte $offset of ${app.bytes.size}")
    while (true) {
      link.step(if (sent < stream.total && link.hasRoom && pausedAt == null) link.now() else link.now() + WAIT)

      var result: Int? = null
      link.poll<Unit> { packet ->
        resultCode(packet)?.let { result = it }
        if (packet.type == WearPacket.MASS && packet.id == WearPacket.MASS_CONTROL) {
          val op = packet.payload?.message(3)?.int(1) ?: 0
          report.add("transfer control: $op")
          if (op == CONTROL_PAUSE) pausedAt = pausedAt ?: link.now()
          else if (op != 0) throw InstallException(InstallError.INSTALL_FAILED, "The band stopped the transfer ($op)")
        }
        null
      }
      result?.let {
        if (it != RESULT_SUCCESS) throw failed(it)
        // Success can only be about this file once all of it has left.
        if (sent == stream.total) {
          note()
          return it
        }
      }

      val rest = (app.bytes.size - offset).toLong() * maxOf(0, sent - link.pending) / stream.total
      val percent = (100 * (offset + rest) / app.bytes.size).toInt()
      if (percent != shown) {
        shown = percent
        onProgress(InstallStep.SENDING, percent / 100.0)
      }
      if (sent == stream.total && link.pending == 0) break
      if (pausedAt != null) {
        // How the band ends a pause is unknown; after a while this counts as given up.
        if (sent < stream.total && link.now() - pausedAt!! > timing.paused) {
          throw InstallException(InstallError.TIMEOUT, "The band paused the transfer")
        }
      } else if (sent < stream.total && link.hasRoom) {
        link.sendBlock(stream.block(++sent))
      }
    }
    note()
    return null
  }

  /** The code of an install result for our app, or null for any other packet. */
  private fun resultCode(packet: WearPacket): Int? {
    if (packet.type != WearPacket.APPS || packet.id != WearPacket.APP_RESULT) return null
    val result = packet.payload?.message(4) ?: return null
    val code = result.int(1) ?: return null
    val name = result.text(2) ?: result.message(3)?.text(1)
    if (code == RESULT_SUCCESS && !name.isNullOrEmpty() && name != app.packageName) {
      report.add("install result for another app ignored")
      return null
    }
    return code
  }

  private fun failed(code: Int) =
    if (code == RESULT_VERIFY_FAILED) InstallException(InstallError.VERIFY_FAILED, "The band did not accept the app's signature")
    else InstallException(InstallError.INSTALL_FAILED, "The band could not install the app (code $code)")

  /** Reads the list once more for the report. The install has succeeded whatever happens here. */
  private fun confirm(link: BandLink) {
    try {
      versionOnBand(link, timing.verify)
    } catch (e: InstallException) {
      report.add("list after install: ${e.error}")
    } catch (e: SessionRestarted) {
      report.add("list after install: session restarted")
    }
  }

  private companion object {
    const val EARLY_TRIES = 2
    const val MAX_RESTARTS = 2
    const val ACCOUNT_NOT_BOUND = 4
    const val STATUS_DUPLICATED = 2
    const val RESULT_SUCCESS = 0
    const val RESULT_VERIFY_FAILED = 2
    const val CONTROL_PAUSE = 1
    const val MIN_SLICE = 32
    const val WAIT = 250L
  }
}
