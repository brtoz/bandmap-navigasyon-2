package com.bandmap.bandlink.install

import java.util.zip.CRC32
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VectorsTest {
  private val auth = VECTORS["auth_kdf"]
  private fun keys(authKey: ByteArray = auth["auth_key"].hex) = SessionKeys(authKey, auth["app_random"].hex, auth["device_random"].hex)
  private fun message(name: String) = VECTORS["protobuf"]["messages"][name]

  @Test fun frameChecksum() {
    for (case in VECTORS["crc16_l1"]["cases"].list) {
      val crc = crc16(case["data"].hex)
      assertEquals(case["crc"].text, "0x%04x".format(crc))
      assertEquals(case["wire"].text, ByteArray(2).also { it.putU16(0, crc) }.hex())
    }
  }

  @Test fun transferChecksum() {
    for (case in VECTORS["crc32_mass"]["cases"].list) {
      val crc = CRC32().apply { update(case["data"].hex) }.value
      assertEquals(case["crc"].text, "0x%08x".format(crc))
      assertEquals(case["wire"].text, ByteArray(4).also { it.putU32(0, crc) }.hex())
    }
  }

  @Test fun sessionFrames() {
    val session = VECTORS["session"]
    val request = SessionParams.OURS.encode(SessionParams.START_REQ)
    assertEquals(session["start_req"]["payload"].text, request.hex())
    assertEquals(session["start_req"]["l1"].text, Frame(Frame.CMD, 0, request).encode().hex())
    val answer = session["start_rsp_made_up"]
    val params = SessionParams.decode(answer["payload"].hex)
    assertEquals(answer["tx_win"].int, params.window)
    assertEquals(answer["mps"].int, params.maxPacket)
    assertEquals(answer["send_timeout_ms"].int, params.timeoutMs)
    assertEquals(answer["l1"].text, Frame(Frame.CMD, 0, params.encode(SessionParams.START_RSP)).encode().hex())
    val low = session["start_req_ble_244"]
    assertEquals(low["l1"].text, Frame(Frame.CMD, 0, SessionParams(0xFC00, low["tx_win"].int, low["send_timeout_ms"].int).encode(1)).encode().hex())
    for (ack in session["ack"].list) assertEquals(ack["l1"].text, Frame(Frame.ACK, ack["seq"].int).encode().hex())
    for (nak in session["nak"].list) assertEquals(nak["l1"].text, Frame(Frame.NAK, nak["seq"].int).encode().hex())
  }

  @Test fun sessionEntriesInAnyOrder() {
    val params = SessionParams.decode("0204020010270302000700010300010000020200fc03".hexToBytes())
    assertEquals(7, params.window)
    assertEquals(0x03FC, params.maxPacket)
    assertEquals(0, SessionParams.decode("02030200".hexToBytes()).window)
  }

  @Test fun keyDerivation() {
    assertEquals(auth["prk"].text, LinkCrypto.hmac(auth["salt"].hex, auth["auth_key"].hex).hex())
    assertEquals(
      auth["okm64"].text,
      LinkCrypto.hkdf64(auth["auth_key"].hex, auth["salt"].hex, auth["info_ascii"].text.toByteArray()).hex(),
    )
    assertEquals(auth["band_to_phone_key"].text, keys().bandKey.hex())
    assertEquals(auth["phone_to_band_key"].text, keys().phoneKey.hex())
  }

  @Test fun proofs() {
    val proofs = VECTORS["auth_hmac"]
    assertEquals(proofs["device_sign"]["mac"].text, keys().expectedBandSign().hex())
    assertEquals(proofs["app_sign"]["mac"].text, keys().appSign().hex())
    val wrong = keys(proofs["wrong_key_case"]["phone_auth_key"].hex).expectedBandSign()
    assertEquals(proofs["wrong_key_case"]["expected_device_sign_computed_by_phone"].text, wrong.hex())
    assertFalse(LinkCrypto.same(wrong, proofs["device_sign"]["mac"].hex))
  }

  @Test fun ccm() {
    val ccm = VECTORS["ccm"]
    assertEquals(ccm["output"].text, LinkCrypto.ccmSeal(ccm["key"].hex, ccm["nonce"].hex, ccm["plaintext_companion_device"].hex).hex())
    for (case in ccm["extra_cases"].list) {
      assertEquals(case["output"].text, LinkCrypto.ccmSeal(case["key"].hex, case["nonce"].hex, case["plaintext"].hex).hex())
    }
    assertEquals(ccm["plaintext_companion_device"].text, WearPacket.companionDevice().hex())
    assertEquals(ccm["output"].text, keys().sealCompanion(WearPacket.companionDevice()).hex())
  }

  @Test fun ctr() {
    val case = VECTORS["ctr"]["counter_carry_case"]
    assertEquals(case["ciphertext"].text, LinkCrypto.ctr(case["key_and_iv"].hex, case["plaintext"].hex).hex())
    assertEquals(case["plaintext"].text, LinkCrypto.ctr(case["key_and_iv"].hex, case["ciphertext"].hex).hex())
  }

  @Test fun messagesToTheBand() {
    val file = VECTORS["mass"]["normal"]
    val md5 = LinkCrypto.md5(file["file"].hex)
    assertEquals(file["file_md5"].text, md5.hex())
    val built = mapOf(
      "get_installed_list" to WearPacket.listApps(),
      "install_request" to WearPacket.installRequest("com.example.demo", 7, 200),
      "mass_prepare_request" to WearPacket.massPrepare(md5, 200),
      "auth_app_verify" to WearPacket.authVerify(auth["app_random"].hex),
      "auth_app_confirm" to WearPacket.authConfirm(keys().appSign(), keys().sealCompanion(WearPacket.companionDevice())),
    )
    for ((name, bytes) in built) {
      assertEquals(name, message(name).text, bytes.hex())
      AllowList.checkPacket(bytes)
    }
  }

  @Test fun messagesFromTheBand() {
    fun read(name: String) = WearPacket(message(name).hex)

    val empty = read("installed_list_empty")
    assertEquals(WearPacket.APPS to WearPacket.APP_LIST, empty.type to empty.id)
    assertTrue(empty.payload!!.message(1)!!.messages(1).isEmpty())
    val app = read("installed_list_one").payload!!.message(1)!!.messages(1).single()
    assertEquals("com.example.demo", app.text(1))
    assertEquals(VECTORS["protobuf"]["fingerprint_made_up"].text, app.bytes(2)!!.hex())
    assertEquals(7L, app.number(3))
    assertEquals("Demo", app.text(5))

    val ready = read("install_response_ready").payload!!.message(3)!!
    assertEquals(0 to 64, ready.int(1) to ready.int(2))
    assertEquals(3, read("install_response_low_storage").payload!!.message(3)!!.int(1))

    for ((name, remained) in listOf("mass_prepare_response_ready" to 0, "mass_prepare_response_resume_100" to 100)) {
      val answer = read(name).payload!!.message(2)!!
      assertEquals(VECTORS["mass"]["normal"]["file_md5"].text, answer.bytes(1)!!.hex())
      assertEquals(listOf(0, 0, remained, 64), listOf(answer.int(2), answer.int(3) ?: 0, answer.int(4), answer.int(5)))
    }

    val byName = read("install_result_success_name").payload!!.message(4)!!
    assertEquals(0 to "com.example.demo", byName.int(1) to byName.text(2))
    val byItem = read("install_result_success_item").payload!!.message(4)!!
    assertEquals(0 to "com.example.demo", byItem.int(1) to byItem.message(3)!!.text(1))
    assertEquals(2, read("install_result_verify_failed").payload!!.message(4)!!.int(1))

    val refused = read("generic_error_not_support")
    assertEquals(1, refused.error)
    assertNull(refused.payload)

    val verify = read("auth_device_verify").payload!!.message(31)!!
    assertArrayEquals(auth["device_random"].hex, verify.bytes(1))
    assertArrayEquals(VECTORS["auth_hmac"]["device_sign"]["mac"].hex, verify.bytes(2))
    assertEquals(1, read("auth_device_confirm_ok").payload!!.message(33)!!.int(1))
    assertEquals(7, read("account_error_7").payload!!.int(3))
  }

  @Test fun brokenMessages() {
    val good = message("installed_list_one").hex
    var broken = 0
    for (length in good.indices) {
      try {
        WearPacket(good.copyOf(length))
      } catch (e: ProtoMessage.Malformed) {
        broken++
      }
    }
    // Only a cut between two fields can still be read.
    assertTrue(broken >= good.size - 4)
  }

  @Test fun otherMessagesAreRefused() {
    val forbidden = listOf(
      "uninstall", "launch", "phone_app_status_connected", "phone_app_status_disconnected", "band_asks_phone_app_status",
      "get_device_info", "get_storage_info", "network_status", "auth_device_verify", "auth_device_confirm_ok", "account_error_7",
      "installed_list_one", "install_response_ready", "install_result_success_name", "mass_prepare_response_ready",
    ).map { message(it).hex } + listOf(
      // Every other account message, binding and unbinding among them.
      *(0..60).filter { it != 26 && it != 27 }.map { ProtoWriter().number(1, 1).number(2, it.toLong()).message(3) { number(1, 1) }.toByteArray() }.toTypedArray(),
      *(0..100).map { ProtoWriter().number(1, 2).number(2, it.toLong()).toByteArray() }.toTypedArray(),
      // A firmware announced instead of a quick app, and an extra field next to an allowed one.
      ProtoWriter().number(1, 22).number(2, 0).message(24) { message(1) { number(1, 32).bytes(2, ByteArray(16)).number(3, 9) } }.toByteArray(),
      ProtoWriter().number(1, 1).number(2, 26).message(3) { message(30) { bytes(1, ByteArray(16)) }.message(12) {} }.toByteArray(),
      ByteArray(0),
      byteArrayOf(8),
    )
    for (packet in forbidden) assertRefused { AllowList.checkPacket(packet) }

    val block = MassStream(ByteArray(100), ByteArray(16), 64).block(1)
    AllowList.checkBlock(block)
    assertRefused { AllowList.checkBlock(block.copyOf().also { it[7] = 32 }) }
    assertRefused { AllowList.checkBlock(block.copyOf().also { it[0] = 6 }) }
    assertRefused { AllowList.checkBlock(block.copyOf(7)) }
  }

  private fun assertRefused(call: () -> Unit) {
    try {
      call()
    } catch (e: AllowList.Refused) {
      return
    }
    throw AssertionError("was not refused")
  }

  @Test fun transferBlocks() {
    for (name in listOf("normal", "crc_split_over_last_two_blocks", "exact_multiple", "resume_from_100")) {
      val case = VECTORS["mass"][name]
      val file = case["file"].hex
      val stream = MassStream(file, LinkCrypto.md5(file), case["slice_length"].int, case["resume_offset"].int)
      assertEquals(name, case["stream_length"].int, stream.length)
      assertEquals(name, case["total_blocks"].int, stream.total)
      assertEquals(name, case["layer2_packets"].list.map { it.text }, (1..stream.total).map { stream.block(it).hex() })
    }
    for (case in VECTORS["mass"]["arithmetic_only"].list) {
      val stream = MassStream(ByteArray(case["file_length"].int), ByteArray(16), case["slice_length"].int)
      assertEquals(case["stream_length"].int, stream.length)
      assertEquals(case["total_blocks"].int, stream.total)
      assertEquals(case["last_fragment"].int, stream.block(stream.total).size - MassStream.BLOCK_HEADER)
    }
  }

  @Test fun findsFramesAgainAfterDamage() {
    val case = VECTORS["resync"]
    val stream = case["stream"].hex
    val expected = case["expected_frames"].list.map { it.text }
    for (step in listOf(1, 2, 3, 7, stream.size)) {
      val decoder = FrameDecoder()
      val frames = stream.toList().chunked(step).flatMap { decoder.feed(it.toByteArray()) }
      assertEquals("in pieces of $step", expected, frames.map { it.encode().hex() })
    }
  }

  @Test fun decoderKeepsAFrameThatIsStillArriving() {
    val frame = Frame(Frame.DATA, 9, ByteArray(9000) { it.toByte() })
    val bytes = frame.encode()
    val decoder = FrameDecoder()
    assertTrue(decoder.feed(bytes.copyOf(8999)).isEmpty())
    assertArrayEquals(frame.payload, decoder.feed(bytes.copyOfRange(8999, bytes.size)).single().payload)
    assertEquals(0L, decoder.dropped)
    assertNotNull(decoder.feed(Frame(Frame.DATA, 1, fast = true, payload = byteArrayOf(7, 1)).encode()).single().takeIf { it.fast })
  }

  /** The whole made-up session: with the same random numbers every phone frame must be the same. */
  @Test fun transcript() {
    val steps = VECTORS["transcript"]["steps"].list
    val band = FakeBand(
      key = auth["auth_key"].hex,
      random = auth["device_random"].hex,
      window = 16,
      slice = 64,
      packageName = "com.example.demo",
    )
    val app = BandPackage("com.example.demo", 7, "1", VECTORS["mass"]["normal"]["file"].hex)
    val result = BandInstaller(app, auth["auth_key"].hex, InstallReport(), CancelToken(), FAST, random = { auth["app_random"].hex })
      .run { band.connect() }
    assertFalse(result.alreadyInstalled)
    val wires = steps.filter { it["dir"].text == "P>B" }.map { it["wire"].text }
    val hello = wires.first()
    assertEquals(hello, band.firstBytes(hello.length / 2).hex())
    fun isAck(wire: String) = wire.startsWith("a5a501")
    assertEquals(wires.drop(1).filterNot(::isAck), band.phoneFrames.map { it.encode().hex() }.filterNot(::isAck))
    assertEquals(wires.filter(::isAck).toSet(), band.phoneFrames.map { it.encode().hex() }.filter(::isAck).toSet())
  }
}
