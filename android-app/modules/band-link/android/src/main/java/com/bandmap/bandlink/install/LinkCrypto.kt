package com.bandmap.bandlink.install

import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

internal object LinkCrypto {
  fun hmac(key: ByteArray, vararg parts: ByteArray): ByteArray {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(key, "HmacSHA256"))
    for (part in parts) mac.update(part)
    return mac.doFinal()
  }

  /** HKDF-SHA256 with 64 bytes of output. */
  fun hkdf64(secret: ByteArray, salt: ByteArray, info: ByteArray): ByteArray {
    val prk = hmac(salt, secret)
    val first = hmac(prk, info, byteArrayOf(1))
    val second = hmac(prk, first, info, byteArrayOf(2))
    return first + second
  }

  /**
   * AES-128-CTR as the band uses it: the first counter block is the key itself, and it starts
   * again for every packet. Encrypting and decrypting are the same.
   */
  fun ctr(key: ByteArray, data: ByteArray): ByteArray {
    val cipher = Cipher.getInstance("AES/CTR/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(key))
    return cipher.doFinal(data)
  }

  /**
   * AES-128-CCM with a 12-byte nonce, a 4-byte tag and no associated data. Written out here
   * because Android does not promise a CCM cipher with these sizes.
   */
  fun ccmSeal(key: ByteArray, nonce: ByteArray, plain: ByteArray): ByteArray {
    require(nonce.size == 12)
    val aes = Cipher.getInstance("AES/ECB/NoPadding")
    aes.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"))

    // Checksum over the length and the data (CBC-MAC).
    var mac = aes.doFinal(ccmBlock(0x0A, nonce, plain.size))
    for (from in plain.indices step 16) {
      for (i in from until minOf(from + 16, plain.size)) {
        mac[i - from] = (mac[i - from].toInt() xor plain[i].toInt()).toByte()
      }
      mac = aes.doFinal(mac)
    }

    val out = ByteArray(plain.size + CCM_TAG)
    for (from in plain.indices step 16) {
      val stream = aes.doFinal(ccmBlock(0x02, nonce, from / 16 + 1))
      for (i in from until minOf(from + 16, plain.size)) {
        out[i] = (plain[i].toInt() xor stream[i - from].toInt()).toByte()
      }
    }
    val mask = aes.doFinal(ccmBlock(0x02, nonce, 0))
    for (i in 0 until CCM_TAG) out[plain.size + i] = (mac[i].toInt() xor mask[i].toInt()).toByte()
    return out
  }

  private fun ccmBlock(flags: Int, nonce: ByteArray, number: Int): ByteArray {
    val block = ByteArray(16)
    block[0] = flags.toByte()
    nonce.copyInto(block, 1)
    block[13] = (number ushr 16).toByte()
    block[14] = (number ushr 8).toByte()
    block[15] = number.toByte()
    return block
  }

  fun md5(data: ByteArray): ByteArray = MessageDigest.getInstance("MD5").digest(data)

  /** Compares in constant time. */
  fun same(a: ByteArray, b: ByteArray): Boolean = MessageDigest.isEqual(a, b)

  private const val CCM_TAG = 4
}

/** Keys of one connection, made from the band's auth key and the random numbers of both sides. */
internal class SessionKeys(authKey: ByteArray, private val appRandom: ByteArray, private val bandRandom: ByteArray) {
  /** Band to phone. */
  val bandKey: ByteArray

  /** Phone to band. */
  val phoneKey: ByteArray
  private val phoneNonce: ByteArray

  init {
    val all = LinkCrypto.hkdf64(authKey, appRandom + bandRandom, "miwear-auth".toByteArray(Charsets.US_ASCII))
    bandKey = all.copyOfRange(0, 16)
    phoneKey = all.copyOfRange(16, 32)
    phoneNonce = all.copyOfRange(36, 40)
    all.fill(0)
  }

  /** What the band must send to show that it holds the same auth key. */
  fun expectedBandSign(): ByteArray = LinkCrypto.hmac(bandKey, bandRandom, appRandom)

  fun appSign(): ByteArray = LinkCrypto.hmac(phoneKey, appRandom, bandRandom)

  fun sealCompanion(plain: ByteArray): ByteArray = LinkCrypto.ccmSeal(phoneKey, phoneNonce + ByteArray(8), plain)

  fun wipe() {
    bandKey.fill(0)
    phoneKey.fill(0)
    phoneNonce.fill(0)
  }
}
