package com.bandmap.bandlink.install

/** The made-up test vectors in src/test/resources. */
internal class Node(val value: Any?) {
  operator fun get(key: String) = Node((value as Map<*, *>).also { require(key in it) { "no vector $key" } }[key])
  val list: List<Node> get() = (value as List<*>).map(::Node)
  val text: String get() = value as String
  val int: Int get() = (value as Long).toInt()
  val hex: ByteArray get() = text.hexToBytes()
}

internal val VECTORS: Node by lazy {
  Node(MiniJson.parse(Node::class.java.getResource("/vectors.json")!!.readText()))
}

internal fun ByteArray.hex(): String = joinToString("") { "%02x".format(it) }
