package com.bandmap.bandlink.install

/** Picks the band of the log out of the phone's paired devices. Pure, so that it can be tested. */
internal object BondedMatch {
  class Device(val address: String, val name: String?)

  private const val NAME = "Xiaomi Smart Band 11"
  private val FULL_NAME = Regex("^$NAME( [0-9A-Fa-f]{4})?$")

  /** Index in [devices], or null when no device or no single one fits. An address is never guessed. */
  fun find(devices: List<Device>, mac: String?, tail: String?): Int? {
    if (mac != null) return devices.indices.firstOrNull { devices[it].address.equals(mac, ignoreCase = true) }
    if (tail == null) return devices.indices.filter { FULL_NAME.matches(devices[it].name?.trim() ?: "") }.singleOrNull()
    val hits = devices.indices.filter { devices[it].address.endsWith(tail, ignoreCase = true) }
    // Two devices can share the last two bytes; the band's name decides then.
    return hits.singleOrNull() ?: hits.filter { devices[it].name?.startsWith(NAME) == true }.singleOrNull()
  }
}
