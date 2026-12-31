package xyz.usetipme.widgets

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** The day's figure as it is said: a figure from before today never stands as today's. */
data class Today(val title: String, val amount: String, val line: String)

/** What can go now. `at`: when that was true, once it is no longer new. */
data class Ready(val amount: String, val at: String?)

/**
 * What TipMe's widgets have to go on (ADR-0023), in the iPhone's words (ios/Kept.swift). Nothing of Android's is
 * used here, so test/widgets.kt can try it on any computer.
 *
 * Money is in kobo. There is no figure while the person hides amounts, so there is none for anything to show;
 * `readyMinor` is also missing while it isn't known.
 */
data class Kept(
  val read: Long,
  val tips: Int,
  val netMinor: Long?,
  val readyMinor: Long?,
  val hidden: Boolean = false,
) {
  fun today(now: Long): Today {
    val days = Lagos.day(now) - Lagos.day(read)
    val old = isOld(now)
    val count = when (tips) {
      0 -> if (old) "No tips" else "No tips yet"
      1 -> "1 tip"
      else -> "$tips tips"
    }
    return Today(
      title = when {
        days <= 0 -> "Today"
        days == 1L -> "Yesterday"
        else -> Lagos.date(read)
      },
      amount = netMinor?.let(::naira) ?: HIDDEN,
      line = if (old) "$count by ${Lagos.time(read)}" else count,
    )
  }

  fun ready(now: Long): Ready? {
    val amount = readyMinor?.let(::naira) ?: if (hidden) HIDDEN else return null
    val at = when {
      Lagos.day(now) > Lagos.day(read) -> Lagos.date(read)
      isOld(now) -> "At ${Lagos.time(read)}"
      else -> null
    }
    return Ready(amount, at)
  }

  /** When the words above next change with nothing new read. */
  fun change(after: Long): Long? {
    val midnight = Lagos.midnight(read)
    return listOf(read + FRESH, midnight, midnight + DAY).sorted()
      .firstOrNull { it > after && (it != read + FRESH || it < midnight) }
  }

  fun withoutAmounts() = copy(netMinor = null, readyMinor = null, hidden = true)

  fun written() = listOf(read, tips, netMinor ?: "", readyMinor ?: "", hidden).joinToString("|")

  private fun isOld(now: Long) = Lagos.day(now) > Lagos.day(read) || now - read >= FRESH

  companion object {
    /** After this long the widget says when its figure was true. */
    private const val FRESH = 3 * 3_600_000L
    private const val HIDDEN = "₦••••"

    fun from(written: String): Kept? {
      val parts = written.split("|")
      if (parts.size != 5) return null
      return Kept(
        read = parts[0].toLongOrNull() ?: return null,
        tips = parts[1].toIntOrNull() ?: return null,
        netMinor = parts[2].toLongOrNull(),
        readyMinor = parts[3].toLongOrNull(),
        hidden = parts[4].toBooleanStrictOrNull() ?: return null,
      )
    }

    /** Amounts as the rest of TipMe writes them. */
    private fun naira(minor: Long): String {
      val whole = "₦" + String.format(Locale.ENGLISH, "%,d", minor / 100)
      val kobo = minor % 100
      return if (kobo == 0L) whole else whole + String.format(Locale.ENGLISH, ".%02d", kobo)
    }
  }
}

private const val DAY = 86_400_000L

/** Days begin and end in Lagos, wherever the phone is, as they do on the server. Its clock is never changed. */
private object Lagos {
  private const val AHEAD = 3_600_000L

  fun day(at: Long): Long = Math.floorDiv(at + AHEAD, DAY)
  fun midnight(after: Long): Long = (day(after) + 1) * DAY - AHEAD
  fun date(at: Long): String = written("EEE d MMM", at)
  fun time(at: Long): String = written("HH:mm", at)

  private fun written(format: String, at: Long) =
    SimpleDateFormat(format, Locale.UK).apply { timeZone = TimeZone.getTimeZone("Africa/Lagos") }
      .format(Date(at))
}
