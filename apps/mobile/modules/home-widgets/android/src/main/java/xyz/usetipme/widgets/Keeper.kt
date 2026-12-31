package xyz.usetipme.widgets

import android.app.AlarmManager
import android.content.Context
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import android.webkit.CookieManager
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicInteger

/**
 * Reads the day for the widgets and keeps it on this phone, in the app's own files (ADR-0023). The sign-in is the
 * phone's cookie for TipMe's address, as it is for the app's every other call; none is written down here.
 */
internal object Keeper {
  class NoPicture : Exception("The picture can’t be read")

  private const val API = "api"
  private const val HIDDEN = "hidden"
  private const val KEPT = "kept"
  /** Two widgets on one screen are woken together: one of them asks. */
  private const val JUST_READ = 5 * 60_000L

  /** A read that another one, or signing out, has overtaken is thrown away. */
  private val turn = AtomicInteger()

  private fun notes(context: Context): SharedPreferences =
    context.getSharedPreferences("home-widgets", Context.MODE_PRIVATE)

  private fun picture(context: Context) = File(context.noBackupFilesDir, "home-widgets.png")

  fun kept(context: Context): Kept? = notes(context).getString(KEPT, null)?.let(Kept::from)

  fun code(context: Context): Bitmap? =
    picture(context).takeIf(File::exists)?.let { BitmapFactory.decodeFile(it.path) }

  /** From the app: where to ask, and whether the person hides amounts. */
  fun refresh(context: Context, api: String, hidden: Boolean) {
    notes(context).edit().putString(API, api).putBoolean(HIDDEN, hidden).commit()
    // Hidden now, not once the server has answered.
    if (hidden) kept(context)?.takeIf { !it.hidden }?.let { put(context, it.withoutAmounts()) }
    read(context)
  }

  /** From the phone, with TipMe closed. */
  fun wake(context: Context) {
    val now = System.currentTimeMillis()
    val kept = kept(context)
    val new = kept != null && now - kept.read in 0 until JUST_READ
    val short = kept?.readyMinor == null && !(kept?.hidden ?: false) && Placed.balance(context)
    if (!new || short) read(context)
  }

  private fun read(context: Context) {
    val api = notes(context).getString(API, null) ?: return
    // Nobody with no widget is asked about.
    if (!Placed.any(context)) return
    val mine = turn.incrementAndGet()
    val now = System.currentTimeMillis()
    val totals = ask(api, "/v1/me/tip-totals")
    val quote = if (Placed.balance(context)) ask(api, "/v1/me/withdrawal-quote") else null
    synchronized(this) {
      if (mine != turn.get()) return
      if (totals.status == 401) return forget(context)
      val day = totals.data?.optJSONObject("today") ?: return
      val all = Kept(
        read = now,
        tips = day.optInt("count", -1).takeIf { it >= 0 } ?: return,
        netMinor = day.optString("keptMinor").toLongOrNull() ?: return,
        readyMinor = quote?.data?.let(::ready),
      )
      put(context, if (notes(context).getBoolean(HIDDEN, false)) all.withoutAmounts() else all)
    }
  }

  /** What can go now; nothing while that isn't known. The app's own rule (withdraw-state.ts). */
  private fun ready(quote: JSONObject): Long? = when (quote.optString("state")) {
    "ready" -> quote.optString("withdrawableMinor").toLongOrNull()
    "", "provider_unavailable" -> null
    else -> 0
  }

  fun keepCode(context: Context, picture: String) {
    if (notes(context).getString(API, null) == null) return
    val bytes = if (picture.startsWith("data:")) {
      Base64.decode(picture.substringAfter(","), Base64.DEFAULT)
    } else {
      File(Uri.parse(picture).path ?: throw NoPicture()).readBytes()
    }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: throw NoPicture()
    picture(context).writeBytes(bytes)
    Placed.draw(context)
  }

  /** Signed out: nothing of theirs stays. */
  @Synchronized
  fun forget(context: Context) {
    turn.incrementAndGet()
    notes(context).edit().clear().commit()
    picture(context).delete()
    Placed.draw(context)
  }

  private fun put(context: Context, kept: Kept) {
    notes(context).edit().putString(KEPT, kept.written()).commit()
    Placed.draw(context)
  }

  /** The words change at midnight, and once the figure is no longer new: drawn again when the phone is next awake. */
  fun plan(context: Context) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val words = Placed.words(context)
    val next = kept(context)?.change(System.currentTimeMillis())
    if (next == null || !Placed.any(context)) alarms.cancel(words)
    else alarms.set(AlarmManager.RTC, next, words)
  }

  private class Answer(val status: Int, val data: JSONObject?)

  private fun ask(api: String, path: String): Answer {
    val url = URL(api + path)
    val cookies = CookieManager.getInstance()
    val call = url.openConnection() as HttpURLConnection
    return try {
      call.connectTimeout = 8_000
      call.readTimeout = 8_000
      call.useCaches = false
      call.instanceFollowRedirects = false
      cookies.getCookie(url.toString())?.let { call.setRequestProperty("Cookie", it) }
      val status = call.responseCode
      call.headerFields.filterKeys { it.equals("Set-Cookie", ignoreCase = true) }.values.flatten()
        .forEach { cookies.setCookie(url.toString(), it) }
      val data = if (status == 200) {
        JSONObject(call.inputStream.bufferedReader().use { it.readText() }).optJSONObject("data")
      } else {
        null
      }
      Answer(status, data)
    } catch (_: java.io.IOException) {
      Answer(0, null)
    } catch (_: org.json.JSONException) {
      Answer(0, null)
    } finally {
      call.disconnect()
    }
  }
}
