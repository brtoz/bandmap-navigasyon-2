package com.bandmap.bandlink.install

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every key, id and address here is made up. */
class PairingLogTest {
  private val k1 = "0f1e2d3c4b5a69788796a5b4c3d2e1f0"
  private val k2 = "a1b2c3d4e5f60718293a4b5c6d7e8f90"
  private val k3 = "13579bdf02468ace13579bdf02468ace"
  private val other = "c0ffee00c0ffee11c0ffee22c0ffee33"

  private fun header(time: String, tag: String = "RRLog", message: String = "WearDeviceManager getCurrentDeviceModelFromNative ") =
    "2030-01-02 $time|3.60.0i|I|${tag}_1111_2222|$message"

  private fun json(key: String, did: String = "1000000001", model: String = "miwear.watch.q66gl", mac: String = "34:56") =
    """{"alias": null, "deviceInfo": {"battery": 65, "device": {"alias": "", "detail": {"authKey": null, "beaconKey": "$other", "encryptKey": "$key", "irqKey": "$other", "mac": "$mac", "macAddress": null, "sn": "99999/ZZ**********00", "token": "$key"}, "did": "$did", "identifier": "$did", "model": "$model", "name": "Xiaomi Smart Band 11   ", "status": 1}, "product": {"bigIcon": "https://example.invalid/icon/$other.webp"}}, "deviceStatus": 7, "did": "$did", "isCurrent": true}"""

  private val s1 = header("10:00:00.000") + "\n" + json(k1) + "\n"
  private val s2 = header("10:30:00.000") + "\n{}\n"
  private val s3 = header("11:00:00.000", message = "WearDeviceManager addDeviceChangeListener ") + "\n" +
    """{"deviceInfo": {"device": {"detail": {"authKey": null, "encryptKey": "$k2", "mac": "34:56", "token": "$k2"}, "did": "1000000001", "model": "miwear.watch.q66gl", "name": "Xiaomi Smart Band 11"}}, "did": "1000000001"}""" + "\n"

  private val main = "XiaomiFit.main.log"
  private val bak = "XiaomiFit.main.log.bak.1"
  private val device = "XiaomiFit.device.log"

  private fun zip(vararg files: Pair<String, String>): ByteArray {
    val out = ByteArrayOutputStream()
    ZipOutputStream(out).use { zip ->
      for ((name, text) in files) {
        zip.putNextEntry(ZipEntry(name))
        zip.write(text.toByteArray())
        zip.closeEntry()
      }
    }
    return out.toByteArray()
  }

  private fun read(bytes: ByteArray, did: String? = null) = PairingLog({ ByteArrayInputStream(bytes) }).read(did)

  private fun check(result: LogResult, status: LogStatus, key: String? = null): PairedBand? {
    assertEquals(status, result.status)
    if (key != null) assertEquals(key, result.bands[0].key.hex())
    return result.bands.firstOrNull()
  }

  @Test fun currentVersion() {
    val band = check(read(zip(main to s1)), LogStatus.OK, k1)!!
    assertEquals("1000000001", band.did)
    assertEquals("34:56", band.tail)
    assertNull(band.mac)
    assertEquals("Xiaomi Smart Band 11", band.name)
    assertEquals("2030-01-02 10:00:00.000", band.lastSeen)
    assertFalse(band.repaired)
  }

  @Test fun bandRemoved() {
    check(read(zip(main to s1 + s2)), LogStatus.UNBOUND)
    check(read(zip(main to s2)), LogStatus.UNBOUND)
  }

  @Test fun pairedAgain() {
    assertTrue(check(read(zip(main to s3, bak to s1 + s2)), LogStatus.OK, k2)!!.repaired)
    assertTrue(check(read(zip(bak to s1 + s2, main to s3)), LogStatus.OK, k2)!!.repaired)
  }

  @Test fun liveFileWinsAtTheSameTime() {
    val a = header("10:00:00.000") + "\n" + json(k1) + "\n"
    val b = header("10:00:00.000") + "\n" + json(k2) + "\n"
    check(read(zip(bak to b, main to a)), LogStatus.OK, k1)
    check(read(zip(main to a, bak to b)), LogStatus.OK, k1)
    check(read(zip(main to a + b)), LogStatus.OK, k2)
  }

  @Test fun olderTextForm() {
    val line = header(
      "10:00:00.000", "DeviceModel",
      "requestBindDeviceList bindDevices is [Device(did='1000000001', productId=0, model='miwear.watch.q66gl', name='Xiaomi Smart Band 11', identifier='1000000001', detail=Detail(mac=02:00:00:12:34:56, sn=99999/ZZ0000000000, token=$k1, encryptKey=$k1, irqKey=$other, authKey=null))]",
    )
    val band = check(read(zip(device to line)), LogStatus.OK, k1)!!
    assertEquals("02:00:00:12:34:56", band.mac)
    assertEquals("1000000001", band.did)
  }

  @Test fun lastRecordCutOff() {
    val record = header("10:30:00.000") + "\n" + json(k1) + "\n"
    for (length in 100 until record.length) {
      val band = check(read(zip(main to s1 + record.take(length))), LogStatus.OK, k1)!!
      assertEquals("1000000001", band.did)
      assertEquals("miwear.watch.q66gl", band.model)
      assertEquals("34:56", band.tail)
      assertEquals("Xiaomi Smart Band 11", band.name)
      assertFalse(band.repaired)
    }
    // Its key counts even when the id is missing: the band was paired again.
    val again = header("10:30:00.000") + "\n" + json(k2).substringBefore("\"did\"")
    val band = check(read(zip(main to s1 + again), "1000000001"), LogStatus.OK, k2)!!
    assertTrue(band.repaired)
    assertEquals("miwear.watch.q66gl", band.model)
  }

  @Test fun recordWithoutAnId() {
    val info = header(
      "11:00:00.000", "WearApiCall",
      "deviceInfo DeviceInfo(address=02:00:00:12:34:56, model=miwear.watch.q66gl, type=3, token=$k2, deviceName=Xiaomi Smart Band 11)",
    ) + "\n"
    for (known in listOf(null, "1000000001")) {
      val result = read(zip(main to s1 + info), known)
      assertEquals(1, result.bands.size)
      val band = check(result, LogStatus.OK, k2)!!
      assertEquals("1000000001", band.did)
      assertTrue(band.repaired)
    }
    // Two bands with the same end of the address: it cannot be told whose record this is.
    val second = header("10:10:00.000") + "\n" + json(k3, did = "1000000002") + "\n"
    assertEquals(3, read(zip(main to s1 + second + info)).bands.size)
  }

  @Test fun transferLogForm() {
    val line = header(
      "10:00:00.000", "WearApiCall",
      "isSupportLargeMtu=true, deviceInfo DeviceInfo(address=02:00:00:12:34:56, model=miwear.watch.q66gl, type=3, token=$k1,did=1000000001, proxyConnectionFirst=false, deviceName=Xiaomi Smart Band 11)",
    )
    val band = check(read(zip("Transfer.device.log" to line + "\n")), LogStatus.OK, k1)!!
    assertEquals("02:00:00:12:34:56", band.mac)
    assertEquals("1000000001", band.did)
  }

  @Test fun serverForms() {
    val text = header("10:00:00.000", "Net", """{"did":"1000000001","model":"miwear.watch.q66gl","detail":"{\"encrypt_key\":\"$k1\"}"}""")
    check(read(zip(device to text)), LogStatus.OK, k1)
    val array = header(
      "10:00:00.000", "Net",
      """{"list":[{"did":1000000001,"detail":{"mac":"02:00:00:12:34:56","encrypt_key":"$k1"},"model":"miwear.watch.q66cn","name":"Band"},{"did":"1000000002","detail":{"mac":"02:00:00:12:34:99","encrypt_key":"$k2"},"model":"miwear.watch.o66gl","name":"Band 10"}]}""",
    )
    assertEquals("1000000001", check(read(zip(device to array)), LogStatus.OK, k1)!!.did)
  }

  @Test fun noKey() {
    check(read(zip(main to header("10:00:00.000", "EcoBleConnector", "connect() encryptKey : $k1"))), LogStatus.NO_KEY)
    check(read(zip(main to header("10:00:00.000", "EcoDeviceModel", """{"detail":{"encryptKey":"$k1"}}"""))), LogStatus.NO_KEY)
    check(read(zip(main to header("10:00:00.000", "Account", "getToken: mAccessTokens[miothealth] is MiAccessToken()"))), LogStatus.NO_KEY)
    check(read(zip(main to header("10:00:00.000") + "\n" + json("0".repeat(32)))), LogStatus.NO_KEY)
  }

  @Test fun otherModel() {
    val result = read(
      zip(
        main to header("10:00:00.000") + "\n" +
          """{"deviceInfo": {"device": {"detail": {"encryptKey": "$k1", "mac": "77:88"}, "did": "1000000002", "model": "miwear.watch.o66gl", "name": "Xiaomi Smart Band 10"}}}"""
      )
    )
    check(result, LogStatus.NO_BAND11)
    assertEquals(listOf("Xiaomi Smart Band 10"), result.models)
  }

  @Test fun severalBands() {
    val two = s1 + header("10:05:00.000") + "\n" + json(k3, "1000000002", mac = "77:88") + "\n"
    val result = read(zip(main to two))
    check(result, LogStatus.CHOOSE, k3)
    assertEquals(listOf("77:88", "34:56"), result.bands.map { it.tail })
    check(read(zip(main to two), "1000000001"), LogStatus.OK, k1)
    check(read(zip(main to s1), "1000000009"), LogStatus.OTHER_BAND)
  }

  @Test fun prettyPrintedAndCutOff() {
    val pretty = header("10:00:00.000") + "\n" + json(k1).replace("{", "{\n  ").replace(", ", ",\n  ") + "\n" + header("10:00:01.000", message = "x")
    check(read(zip(main to pretty)), LogStatus.OK, k1)
    val cut = check(read(zip(main to header("10:00:00.000") + "\n" + json(k1).dropLast(60) + "\n")), LogStatus.OK, k1)!!
    assertEquals("miwear.watch.q66gl", cut.model)
    assertEquals("34:56", cut.tail)
  }

  @Test fun windowsLineEnds() {
    check(read(zip(main to s1.replace("\n", "\r\n"))), LogStatus.OK, k1)
    check(read(zip(main to (s1 + s2).replace("\n", "\r\n"))), LogStatus.UNBOUND)
  }

  @Test fun veryLongLine() {
    val text = "2030-01-02 09:00:00.000|3.60.0i|I|X_1_2|" + "a".repeat(2_000_000) + "\n" + s1
    check(read(zip(main to text)), LogStatus.OK, k1)
  }

  @Test fun otherFiles() {
    check(read("%PDF-1.7".toByteArray()), LogStatus.NOT_ZIP)
    check(read(ByteArray(0)), LogStatus.NOT_ZIP)
    check(read(zip("photo.jpg" to "x")), LogStatus.NOT_MIFIT_LOG)
    check(read(zip(main to "\u0001\u0002".repeat(500))), LogStatus.UNREADABLE)
    check(read(zip(*Array(300) { "f$it" to "x" })), LogStatus.TOO_LARGE)
  }

  @Test fun otherLogsOnlyWhenTheMainLogHasNoKey() {
    val old = header("12:00:00.000", "Net", """{"did":"1000000001","model":"miwear.watch.q66gl","detail":{"encrypt_key":"$k3"}}""")
    check(read(zip(device to old, "log/$main" to s1)), LogStatus.OK, k1)
    check(read(zip(device to old, main to header("10:00:00.000", "X", "nothing"))), LogStatus.OK, k3)
  }

  @Test fun brokenDownload() {
    val whole = zip(main to (1..2000).joinToString("\n") { header("10:00:00.000", "T$it", "line ${it * 7919}") })
    assertTrue(read(whole.copyOf(whole.size / 2)).status in setOf(LogStatus.IO, LogStatus.NOT_ZIP))
  }

  @Test fun cancelled() {
    val bytes = zip(main to s1)
    assertEquals(LogStatus.CANCELLED, PairingLog({ ByteArrayInputStream(bytes) }, { true }).read().status)
  }

  @Test fun wipedKey() {
    val band = read(zip(main to s1)).bands[0]
    band.wipe()
    assertTrue(band.key.all { it == 0.toByte() })
    assertFalse(k1 in band.toString())
  }
}
