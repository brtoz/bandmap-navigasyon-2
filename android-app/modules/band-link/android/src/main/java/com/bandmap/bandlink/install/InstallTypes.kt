package com.bandmap.bandlink.install

import java.io.Closeable
import java.io.InputStream
import java.io.OutputStream

/** Reasons an install stops with. The names go to JavaScript as error codes. */
internal enum class InstallError {
  NO_KEY, NO_ASSET, BT_OFF, BT_PERMISSION, NOT_BONDED, LINK_BUSY, LINK_LOST, NO_ANSWER, WRONG_KEY, NOT_BOUND,
  AUTH_FAILED, BAND_BUSY, LOW_BATTERY, LOW_STORAGE, DOWNGRADE, TOO_MANY_APPS, REFUSED, VERIFY_FAILED,
  INSTALL_FAILED, TIMEOUT, CANCELLED
}

/** [message] ends up on screen and in the report, so it must never hold keys, ids or addresses. */
internal class InstallException(val error: InstallError, message: String) : Exception(message)

internal enum class InstallStep(val wire: String) {
  CONNECTING("connecting"),
  AUTHENTICATING("authenticating"),
  CHECKING("checking"),
  SENDING("sending"),
  INSTALLING("installing"),
}

internal class InstallResult(val versionCode: Long, val alreadyInstalled: Boolean)

/** An open byte stream to the band. Closing it must end a blocked read or write. */
internal interface Transport : Closeable {
  val input: InputStream
  val output: OutputStream
}

/** Waiting times in milliseconds. Tests use shorter ones. */
internal class Timing(
  val startResend: Long = 5_000,
  val sendTimeout: Long = SessionParams.OURS.timeoutMs.toLong(),
  /** The link counts as lost when nothing is acknowledged for this long. */
  val stall: Long = 30_000,
  val writeStall: Long = 20_000,
  val auth: Long = 30_000,
  val reply: Long = 30_000,
  val paused: Long = 60_000,
  val result: Long = 120_000,
  val verify: Long = 5_000,
  /** Lets the last acknowledgement leave the phone before the socket is closed. */
  val settle: Long = 300,
)

/** Stops an install from another thread, also while it is blocked in a socket call. */
internal class CancelToken {
  private var cancelled = false
  private var current: Closeable? = null

  val isCancelled: Boolean
    @Synchronized get() = cancelled

  fun cancel() {
    val open = synchronized(this) {
      cancelled = true
      current.also { current = null }
    }
    closeQuietly(open)
  }

  /** The socket to close on cancel; closed at once when the install was already cancelled. */
  fun watch(closeable: Closeable?) {
    val late = synchronized(this) {
      current = if (cancelled) null else closeable
      cancelled
    }
    if (late) closeQuietly(closeable)
  }

  fun check() {
    if (isCancelled) throw InstallException(InstallError.CANCELLED, "Cancelled")
  }
}

internal fun closeQuietly(closeable: Closeable?) {
  try {
    closeable?.close()
  } catch (e: Exception) {
    // Closing is best effort: there is nothing left to do with it.
  }
}
