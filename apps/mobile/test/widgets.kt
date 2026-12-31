import java.time.Instant
import xyz.usetipme.widgets.Kept
import xyz.usetipme.widgets.Ready
import xyz.usetipme.widgets.Today

// What Android's widgets say, tried by test/widgets.test.mjs. Each line that is wrong is printed.
private fun <T> same(what: String, got: T, want: T) {
  if (got != want) println("$what: $got, not $want")
}

private fun at(iso: String) = Instant.parse(iso).toEpochMilli()

fun main() {
  // 14:05 in Lagos.
  val read = at("2026-12-30T13:05:00Z")
  val day = Kept(read, tips = 4, netMinor = 1_890_000, readyMinor = 4_845_000)
  same("today", day.today(read), Today("Today", "₦18,900", "4 tips"))
  same("one tip", day.copy(tips = 1, netMinor = 95_050).today(read), Today("Today", "₦950.50", "1 tip"))
  same("none", day.copy(tips = 0, netMinor = 0).today(read), Today("Today", "₦0", "No tips yet"))
  same("large", day.copy(tips = 120, netMinor = 123_456_789).today(read).amount, "₦1,234,567.89")

  // Not asked again for a while: it says when it was true.
  same("still new", day.today(at("2026-12-30T16:04:00Z")).line, "4 tips")
  same("older", day.today(at("2026-12-30T16:05:00Z")).line, "4 tips by 14:05")
  same("none, older", day.copy(tips = 0).today(at("2026-12-30T16:05:00Z")).line, "No tips by 14:05")

  // Midnight is Lagos's, and yesterday's figure is never called today's.
  same("before midnight", day.today(at("2026-12-30T22:59:59Z")).title, "Today")
  same("after midnight", day.today(at("2026-12-30T23:00:00Z")), Today("Yesterday", "₦18,900", "4 tips by 14:05"))
  same("days after", day.today(at("2027-01-01T09:00:00Z")).title, "Wed 30 Dec")
  // A phone whose clock was put back.
  same("before it was read", day.today(at("2026-12-28T09:00:00Z")).title, "Today")

  // When the words change by themselves.
  same("changes", day.change(read), at("2026-12-30T16:05:00Z"))
  same("then midnight", day.change(at("2026-12-30T16:05:00Z")), at("2026-12-30T23:00:00Z"))
  same("then the next", day.change(at("2026-12-31T01:00:00Z")), at("2026-12-31T23:00:00Z"))
  same("then never", day.change(at("2027-01-01T01:00:00Z")), null)
  same("late in the day", day.copy(read = at("2026-12-30T21:30:00Z")).change(at("2026-12-30T21:30:00Z")), at("2026-12-30T23:00:00Z"))

  // What can go now.
  same("ready", day.ready(read), Ready("₦48,450", null))
  same("ready, older", day.ready(at("2026-12-30T16:05:00Z")), Ready("₦48,450", "At 14:05"))
  same("ready, yesterday's", day.ready(at("2026-12-30T23:00:00Z")), Ready("₦48,450", "Wed 30 Dec"))
  same("nothing ready", day.copy(readyMinor = 0).ready(read), Ready("₦0", null))
  same("not known", day.copy(readyMinor = null).ready(read), null)

  // Hidden: no amount is kept at all.
  val hidden = day.withoutAmounts()
  same("hidden figure", hidden.netMinor, null)
  same("hidden balance", hidden.readyMinor, null)
  same("hidden", hidden.today(read), Today("Today", "₦••••", "4 tips"))
  same("hidden ready", hidden.ready(read), Ready("₦••••", null))

  // Left on the phone and read again.
  for (one in listOf(day, hidden, day.copy(readyMinor = null))) same("kept", Kept.from(one.written()), one)
  for (bad in listOf("", "1", "a|b|c|d|e", "1|2|3")) same("not ours: $bad", Kept.from(bad), null)
  println("tried")
}
