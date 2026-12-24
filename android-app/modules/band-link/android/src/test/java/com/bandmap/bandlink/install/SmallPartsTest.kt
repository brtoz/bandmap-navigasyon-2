package com.bandmap.bandlink.install

import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SmallPartsTest {
  private fun device(address: String, name: String?) = BondedMatch.Device(address, name)

  @Test fun findsThePairedBand() {
    val devices = listOf(
      device("02:00:00:00:00:01", "Headphones"),
      device("02:00:00:12:34:56", "Xiaomi Smart Band 11 3456"),
      device("02:00:00:99:34:56", null),
    )
    assertEquals(1, BondedMatch.find(devices, "02:00:00:12:34:56", "34:56"))
    // Two devices end the same: the name decides.
    assertEquals(1, BondedMatch.find(devices, null, "34:56"))
    assertEquals(0, BondedMatch.find(devices, null, "00:01"))
    assertNull(BondedMatch.find(devices, null, "77:88"))
    assertNull(BondedMatch.find(devices, "02:00:00:12:34:57", "34:57"))
    // Without an address only a single band can be meant.
    assertEquals(1, BondedMatch.find(devices, null, null))
    assertNull(BondedMatch.find(devices + device("02:00:00:12:77:88", "Xiaomi Smart Band 11 7788"), null, null))
    assertNull(BondedMatch.find(emptyList(), null, null))
  }

  @Test fun json() {
    val value = MiniJson.parse(""" {"a": [1, -2.5e1, true, null, "\u0131\n\"x"], "b": {}} rest""") as Map<*, *>
    assertEquals(listOf(1L, -25.0, true, null, "ı\n\"x"), value["a"])
    assertEquals(emptyMap<String, Any>(), value["b"])
    for (broken in listOf("", "{", "{\"a\"}", "[1 2]", "[1,", "\"x", "nul", "{\"a\":1", "\"\\u12\"", "[".repeat(500))) {
      assertNull(broken, MiniJson.parseOrNull(broken))
    }
  }

  private fun zip(name: String, text: String): ByteArray {
    val out = ByteArrayOutputStream()
    ZipOutputStream(out).use { zip ->
      zip.putNextEntry(ZipEntry("META-INF/CERT"))
      zip.putNextEntry(ZipEntry(name))
      zip.write(text.toByteArray())
    }
    return out.toByteArray()
  }

  @Test fun packageManifest() {
    val bytes = zip("manifest.json", """{"package": "com.bandmap.app", "name": "BandMap", "versionName": "1.5.2", "versionCode": 13}""")
    val app = RpkFile.read(bytes)!!
    assertEquals(listOf("com.bandmap.app", 13L, "1.5.2", bytes), listOf(app.packageName, app.versionCode, app.versionName, app.bytes))
    assertNull(RpkFile.read(zip("manifest.json", "{}")))
    assertNull(RpkFile.read(zip("manifest.json", "nothing")))
    assertNull(RpkFile.read(zip("other.json", "{}")))
    assertNull(RpkFile.read(ByteArray(10)))
  }

  @Test fun cancelClosesASocketThatComesLater() {
    var closed = 0
    val socket = Closeable { closed++ }
    val token = CancelToken()
    token.watch(socket)
    token.cancel()
    assertEquals(1, closed)
    token.watch(socket)
    assertEquals(2, closed)
    assertTrue(token.isCancelled)
  }
}
