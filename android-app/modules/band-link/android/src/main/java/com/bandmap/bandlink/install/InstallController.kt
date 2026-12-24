package com.bandmap.bandlink.install

import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import java.io.IOException
import kotlin.concurrent.thread

/**
 * Holds what an install needs between the calls from JavaScript: the bands found in the log, with
 * their keys, and the running install. The keys live in memory only.
 */
internal class InstallController(private val context: Context, private val companions: List<String>) {
  private var bands: List<PairedBand> = emptyList()
  private var running: CancelToken? = null
  @Volatile private var report: InstallReport? = null
  @Volatile private var destroyed = false

  private val connector = BandConnector(context)

  /** The band app in this build's assets; null in developer builds, which do not carry it. */
  private val bandApp: BandPackage? by lazy {
    try {
      context.assets.open(ASSET).use { RpkFile.read(it.readBytes()) }
    } catch (e: IOException) {
      // Usually not there at all.
      null
    }
  }

  fun bundled(): Map<String, Any>? = bandApp?.let {
    mapOf("packageName" to it.packageName, "versionCode" to it.versionCode.toInt(), "versionName" to it.versionName, "size" to it.bytes.size)
  }

  /** Reads the chosen zip. Blocks: call it on a background thread. */
  fun readLog(uri: Uri, knownDid: String?): Map<String, Any?> {
    val result = try {
      PairingLog(
        open = { context.contentResolver.openInputStream(uri) ?: throw IOException("no data") },
        cancelled = { destroyed },
      ).read(knownDid)
    } catch (e: SecurityException) {
      LogResult(LogStatus.IO)
    } catch (e: OutOfMemoryError) {
      LogResult(LogStatus.TOO_LARGE)
    }
    keep(result.bands)
    return mapOf(
      "status" to when (result.status) {
        LogStatus.OK -> "ok"
        LogStatus.CHOOSE -> "choose"
        else -> result.status.name
      },
      "bands" to result.bands.mapIndexed { index, band ->
        mapOf(
          "index" to index,
          "deviceId" to (band.did ?: ""),
          "name" to (band.name ?: "Xiaomi Smart Band 11"),
          "tail" to (band.tail ?: ""),
          "lastSeen" to band.lastSeen,
          "repaired" to band.repaired,
          "bonded" to connector.isBonded(band),
        )
      },
      "models" to result.models,
    )
  }

  /**
   * Installs on a background thread and calls [onDone] or [onError] once, unless the app has been
   * torn down meanwhile and nobody is left to answer.
   */
  fun install(
    index: Int,
    onProgress: (InstallStep, Double) -> Unit,
    onDone: (InstallResult) -> Unit,
    onError: (InstallException) -> Unit,
  ) {
    val cancel = CancelToken()
    val band: PairedBand?
    val key: ByteArray?
    synchronized(this) {
      if (running != null) {
        onError(InstallException(InstallError.LINK_BUSY, "An install is already running"))
        return
      }
      band = bands.getOrNull(index)
      // A copy: forgetting the key must not change it under a running install.
      key = band?.key?.copyOf()
      running = cancel
    }
    val report = InstallReport(header(band))
    this.report = report
    thread(name = "band-install") {
      var result: InstallResult? = null
      var error: InstallException? = null
      try {
        if (band == null || key == null) throw InstallException(InstallError.NO_KEY, "Choose the Mi Fitness log first")
        val app = bandApp ?: throw InstallException(InstallError.NO_ASSET, "This build does not carry the band app")
        val device = connector.find(band)
        result = BandInstaller(app, key, report, cancel, onProgress = onProgress)
          .run { connector.open(device, report, cancel) }
      } catch (e: InstallException) {
        // Once cancelled, whatever broke because of it is not the reason.
        error = if (cancel.isCancelled) InstallException(InstallError.CANCELLED, "Cancelled") else e
      } catch (e: Throwable) {
        error = InstallException(InstallError.INSTALL_FAILED, "Unexpected ${e.javaClass.simpleName}")
      } finally {
        key?.fill(0)
        synchronized(this) { running = null }
      }
      if (error != null) {
        report.end("failed: ${error.error} (${error.message})")
        if (!destroyed) onError(error)
      } else if (result != null) {
        report.end(if (result.alreadyInstalled) "already on the band: version ${result.versionCode}" else "installed version ${result.versionCode}")
        forgetKeys()
        if (!destroyed) onDone(result)
      }
    }
  }

  @Synchronized
  fun cancel() {
    val token = running ?: return
    // Closing a socket can block, and the caller's thread is shared with other modules.
    thread(name = "band-cancel", isDaemon = true) { token.cancel() }
  }

  fun forgetKeys() = keep(emptyList())

  fun report(): String = report?.toString() ?: ""

  fun destroy() {
    destroyed = true
    cancel()
    forgetKeys()
  }

  @Synchronized
  private fun keep(next: List<PairedBand>) {
    bands.forEach(PairedBand::wipe)
    bands = next
  }

  private fun header(band: PairedBand?): List<String> = listOfNotNull(
    "BandMap ${versionOf(context.packageName)}, band app ${bandApp?.let { "${it.versionName} (${it.versionCode}), ${it.bytes.size} bytes" } ?: "missing"}",
    "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), ${Build.MANUFACTURER} ${Build.MODEL}",
    companions.mapNotNull { name -> versionOf(name)?.let { "$name $it" } }.joinToString(", ").ifEmpty { "Mi Fitness not installed" },
    band?.let { "band ${it.model}, paired again within the log: ${if (it.repaired) "yes" else "no"}" },
  )

  private fun versionOf(packageName: String): String? = try {
    context.packageManager.getPackageInfo(packageName, 0).versionName
  } catch (e: PackageManager.NameNotFoundException) {
    null
  }

  private companion object {
    const val ASSET = "bandmap-band.rpk"
  }
}
