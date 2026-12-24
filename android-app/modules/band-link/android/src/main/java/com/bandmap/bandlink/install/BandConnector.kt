package com.bandmap.bandlink.install

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Finds the paired band and opens the serial link to it. It never scans, pairs or removes a
 * pairing: Mi Fitness needs the pairing to come back afterwards.
 */
@SuppressLint("MissingPermission") // Checked by hasPermission(); a late refusal ends as BT_PERMISSION.
internal class BandConnector(private val context: Context) {
  private val adapter: BluetoothAdapter?
    get() = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

  private fun hasPermission(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
    context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

  /** Whether the band is among the paired devices; null when that cannot be read now. */
  fun isBonded(band: PairedBand): Boolean? = try {
    val adapter = adapter
    if (!hasPermission() || adapter == null || !adapter.isEnabled) null else lookUp(adapter, band) != null
  } catch (e: SecurityException) {
    null
  }

  fun find(band: PairedBand): BluetoothDevice {
    if (!hasPermission()) throw noPermission()
    val adapter = adapter
    if (adapter == null || !adapter.isEnabled) throw InstallException(InstallError.BT_OFF, "Bluetooth is off")
    return lookUp(adapter, band) ?: throw notBonded()
  }

  private fun lookUp(adapter: BluetoothAdapter, band: PairedBand): BluetoothDevice? {
    val bonded = adapter.bondedDevices.orEmpty().toList()
    return BondedMatch.find(bonded.map { BondedMatch.Device(it.address, it.name) }, band.mac, band.tail)?.let(bonded::get)
  }

  /**
   * Opens the link, or throws LINK_BUSY. Only one app can use it at a time, and Mi Fitness is
   * back within seconds of a drop, so the attempts are repeated a few times in quick succession.
   */
  fun open(device: BluetoothDevice, report: InstallReport, cancel: CancelToken): Transport {
    try {
      waitUntilBonded(device, cancel)
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
        // A running search slows connecting down. From Android 12 on this needs the scan
        // permission, which this app does not ask for.
        adapter?.cancelDiscovery()
      }
      val giveUpAt = SystemClock.elapsedRealtime() + CONNECT_LIMIT_MS
      for (round in 1..ROUNDS) {
        for (way in WAYS) {
          cancel.check()
          if (SystemClock.elapsedRealtime() > giveUpAt) break
          if (adapter?.isEnabled != true) throw InstallException(InstallError.BT_OFF, "Bluetooth is off")
          attempt(device, way, round, report, cancel)?.let { return it }
        }
        if (round < ROUNDS) pause(ROUND_PAUSE_MS, cancel)
      }
    } catch (e: SecurityException) {
      throw noPermission()
    }
    throw InstallException(InstallError.LINK_BUSY, "The link to the band could not be opened")
  }

  private class Way(val name: String, val timeoutMs: Long, val create: (BluetoothDevice) -> BluetoothSocket)

  private fun attempt(device: BluetoothDevice, way: Way, round: Int, report: InstallReport, cancel: CancelToken): Transport? {
    val startedAt = SystemClock.elapsedRealtime()
    var socket: BluetoothSocket? = null
    val finished = CountDownLatch(1)
    try {
      val opened = way.create(device)
      socket = opened
      cancel.watch(opened)
      // connect() has no time limit of its own; closing the socket is the only way to end it.
      thread(name = "band-connect-watch", isDaemon = true) {
        if (!finished.await(way.timeoutMs, TimeUnit.MILLISECONDS)) closeQuietly(opened)
      }
      opened.connect()
      val transport = SocketTransport(opened)
      report.add("socket $round ${way.name}: open after ${SystemClock.elapsedRealtime() - startedAt} ms")
      return transport
    } catch (e: SecurityException) {
      closeQuietly(socket)
      throw e
    } catch (e: Exception) {
      closeQuietly(socket)
      cancel.check()
      report.add("socket $round ${way.name}: ${e.javaClass.simpleName} after ${SystemClock.elapsedRealtime() - startedAt} ms (${e.message})")
      return null
    } finally {
      finished.countDown()
    }
  }

  private fun waitUntilBonded(device: BluetoothDevice, cancel: CancelToken) {
    val until = SystemClock.elapsedRealtime() + BONDING_LIMIT_MS
    while (device.bondState == BluetoothDevice.BOND_BONDING && SystemClock.elapsedRealtime() < until) pause(250, cancel)
    if (device.bondState != BluetoothDevice.BOND_BONDED) throw notBonded()
  }

  private fun pause(ms: Long, cancel: CancelToken) {
    val until = SystemClock.elapsedRealtime() + ms
    while (SystemClock.elapsedRealtime() < until) {
      cancel.check()
      Thread.sleep(50)
    }
  }

  private fun noPermission() = InstallException(InstallError.BT_PERMISSION, "Bluetooth permission is missing")
  private fun notBonded() = InstallException(InstallError.NOT_BONDED, "The band is not paired with this phone")

  private class SocketTransport(private val socket: BluetoothSocket) : Transport {
    override val input = socket.inputStream
    override val output = socket.outputStream
    override fun close() = socket.close()
  }

  private companion object {
    const val ROUNDS = 3
    const val ROUND_PAUSE_MS = 600L
    const val CONNECT_LIMIT_MS = 45_000L
    const val BONDING_LIMIT_MS = 10_000L
    const val BAND_CHANNEL = 5
    val SERIAL_PORT: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

    /**
     * Secure first, because the band is paired. Some phones only accept the insecure kind. The
     * fixed channel uses a hidden method that a phone may block; it is the last resort.
     */
    @SuppressLint("MissingPermission")
    val WAYS = listOf(
      Way("secure", 8_000) { it.createRfcommSocketToServiceRecord(SERIAL_PORT) },
      Way("insecure", 6_000) { it.createInsecureRfcommSocketToServiceRecord(SERIAL_PORT) },
      Way("channel $BAND_CHANNEL", 8_000) {
        val create = it.javaClass.getMethod("createRfcommSocket", Int::class.javaPrimitiveType)
        create.invoke(it, BAND_CHANNEL) as BluetoothSocket
      },
    )
  }
}
