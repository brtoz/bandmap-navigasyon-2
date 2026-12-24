package com.bandmap.bandlink.install

/**
 * A small JSON reader. Android's org.json does not exist in plain JVM tests, and the log needs a
 * reader that stops at the end of the first value and ignores what follows it.
 *
 * Objects become Map, arrays List, whole numbers Long, other numbers Double.
 */
internal class MiniJson private constructor(private val text: String, private var at: Int) {
  class Malformed(message: String) : Exception(message)

  private fun value(depth: Int): Any? {
    if (depth > MAX_DEPTH) throw Malformed("too deep")
    skipSpace()
    return when (val c = peek()) {
      '{' -> obj(depth)
      '[' -> array(depth)
      '"' -> string()
      't' -> word("true", true)
      'f' -> word("false", false)
      'n' -> word("null", null)
      else -> if (c == '-' || c in '0'..'9') number() else throw Malformed("unexpected character")
    }
  }

  private fun obj(depth: Int): Map<String, Any?> {
    val out = LinkedHashMap<String, Any?>()
    at++
    skipSpace()
    if (peek() == '}') {
      at++
      return out
    }
    while (true) {
      skipSpace()
      val key = string()
      skipSpace()
      expect(':')
      out[key] = value(depth + 1)
      skipSpace()
      if (next() == '}') return out
      if (text[at - 1] != ',') throw Malformed("expected , or }")
    }
  }

  private fun array(depth: Int): List<Any?> {
    val out = ArrayList<Any?>()
    at++
    skipSpace()
    if (peek() == ']') {
      at++
      return out
    }
    while (true) {
      out.add(value(depth + 1))
      skipSpace()
      if (next() == ']') return out
      if (text[at - 1] != ',') throw Malformed("expected , or ]")
    }
  }

  private fun string(): String {
    expect('"')
    val out = StringBuilder()
    while (true) {
      when (val c = next()) {
        '"' -> return out.toString()
        '\\' -> when (val e = next()) {
          '"', '\\', '/' -> out.append(e)
          'b' -> out.append('\b')
          'f' -> out.append('\u000C')
          'n' -> out.append('\n')
          'r' -> out.append('\r')
          't' -> out.append('\t')
          'u' -> {
            if (at + 4 > text.length) throw Malformed("cut off")
            val code = text.substring(at, at + 4).toIntOrNull(16) ?: throw Malformed("bad escape")
            out.append(code.toChar())
            at += 4
          }
          else -> throw Malformed("bad escape")
        }
        else -> out.append(c)
      }
    }
  }

  private fun number(): Any {
    val from = at
    while (at < text.length && (text[at] in '0'..'9' || text[at] in "+-.eE")) at++
    val raw = text.substring(from, at)
    return raw.toLongOrNull() ?: raw.toDoubleOrNull() ?: throw Malformed("bad number")
  }

  private fun word(word: String, value: Any?): Any? {
    if (!text.startsWith(word, at)) throw Malformed("unexpected word")
    at += word.length
    return value
  }

  private fun skipSpace() {
    while (at < text.length && (text[at] == ' ' || text[at] == '\n' || text[at] == '\r' || text[at] == '\t')) at++
  }

  private fun peek(): Char = if (at < text.length) text[at] else throw Malformed("cut off")
  private fun next(): Char = peek().also { at++ }
  private fun expect(c: Char) {
    if (next() != c) throw Malformed("expected $c")
  }

  companion object {
    private const val MAX_DEPTH = 64

    /** Reads the value that starts at [from]. Throws [Malformed] when it is broken or cut off. */
    fun parse(text: String, from: Int = 0): Any? = MiniJson(text, from).value(0)

    fun parseOrNull(text: String, from: Int = 0): Any? = try {
      parse(text, from)
    } catch (e: Malformed) {
      null
    }
  }
}
