package com.bandmap.poc

import org.json.JSONObject

/**
 * PoC wire message, phone -> band. Short keys keep the payload small; this is BandMap's own
 * application format carried inside Xiaomi's interconnect channel, not a Xiaomi protocol.
 *
 * t   message type ("nav")
 * seq sequence number (the band acks it and never vibrates twice for one seq)
 * m   maneuver id (straight, turn_left, turn_right, uturn, arrive, ...)
 * d   distance to the maneuver in metres
 * s   street name
 * v   current speed in km/h
 * eta arrival time, already formatted
 * vib 0 none, 1 short, 2 long
 */
data class NavMessage(
    val seq: Int,
    val maneuver: String,
    val distanceMeters: Int,
    val street: String,
    val speedKmh: Int? = null,
    val eta: String? = null,
    val vibrate: Int = 0,
) {
    fun toBytes(): ByteArray {
        val o = JSONObject()
        o.put("t", "nav")
        o.put("seq", seq)
        o.put("m", maneuver)
        o.put("d", distanceMeters)
        o.put("s", street)
        speedKmh?.let { o.put("v", it) }
        eta?.let { o.put("eta", it) }
        if (vibrate != 0) o.put("vib", vibrate)
        return o.toString().toByteArray(Charsets.UTF_8)
    }
}

/** A scripted approach to two turns, used to exercise the link without GPS or routing. */
object DemoRoute {
    private data class Step(val m: String, val d: Int, val s: String, val vib: Int = 0)

    private val steps = listOf(
        Step("straight", 850, "Atatürk Bulvarı"),
        Step("turn_left", 500, "Lê Thánh Tôn", 1),
        Step("turn_left", 350, "Lê Thánh Tôn"),
        Step("turn_left", 200, "Lê Thánh Tôn", 1),
        Step("turn_left", 120, "Lê Thánh Tôn"),
        Step("turn_left", 50, "Lê Thánh Tôn", 1),
        Step("turn_left", 0, "Lê Thánh Tôn", 2),
        Step("straight", 2400, "İstiklal Caddesi"),
        Step("turn_right", 200, "Şehit Muhtar Sokak", 1),
        Step("turn_right", 0, "Şehit Muhtar Sokak", 2),
        Step("uturn", 90, "Main Street", 1),
        Step("arrive", 0, "Destination", 2),
    )

    val size get() = steps.size

    fun message(index: Int, seq: Int): NavMessage {
        val s = steps[index % steps.size]
        return NavMessage(seq, s.m, s.d, s.s, speedKmh = 34, eta = "14:45", vibrate = s.vib)
    }
}
