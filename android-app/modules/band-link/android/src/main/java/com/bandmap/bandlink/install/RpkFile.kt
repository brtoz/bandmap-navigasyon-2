package com.bandmap.bandlink.install

import java.io.IOException
import java.util.zip.ZipInputStream

/** Reads what a quick app package says about itself. */
internal object RpkFile {
  private const val MAX_MANIFEST = 1024 * 1024

  /** Null when the file is not a package with a usable manifest. */
  fun read(bytes: ByteArray): BandPackage? = try {
    manifest(bytes)?.let { text ->
      val json = MiniJson.parseOrNull(text) as? Map<*, *>
      val name = json?.get("package") as? String
      val code = json?.get("versionCode") as? Long
      if (name.isNullOrEmpty() || code == null) null
      else BandPackage(name, code, json["versionName"] as? String ?: code.toString(), bytes)
    }
  } catch (e: IOException) {
    null
  }

  private fun manifest(bytes: ByteArray): String? {
    val zip = ZipInputStream(bytes.inputStream())
    while (true) {
      val entry = zip.nextEntry ?: return null
      if (entry.name != "manifest.json") continue
      val out = java.io.ByteArrayOutputStream()
      val buffer = ByteArray(8192)
      while (out.size() <= MAX_MANIFEST) {
        val n = zip.read(buffer)
        if (n < 0) return out.toString("UTF-8")
        out.write(buffer, 0, n)
      }
      return null
    }
  }
}
