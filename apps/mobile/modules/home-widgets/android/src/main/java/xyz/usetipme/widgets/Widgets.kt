package xyz.usetipme.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import kotlin.concurrent.thread

/**
 * TipMe on Android's first screen (the board, batch 32; ADR-0023): what today brought, the person's code, and what
 * can be withdrawn. Each shows what was last kept, in the colours of the phone's wallpaper.
 */
sealed class TipMeWidget : AppWidgetProvider() {
  internal abstract fun view(context: Context): RemoteViews

  /** Placed, or its half hour is up. */
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    manager.updateAppWidget(ids, view(context))
    val done = goAsync()
    thread {
      try {
        Keeper.wake(context)
        Keeper.plan(context)
      } finally {
        done.finish()
      }
    }
  }

  /** Nothing new to read: only the words are of another hour. */
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Placed.WORDS) Placed.draw(context) else super.onReceive(context, intent)
  }
}

class TodayWidget : TipMeWidget() {
  override fun view(context: Context): RemoteViews {
    val today = Keeper.kept(context)?.today(System.currentTimeMillis()) ?: return closed(context)
    return RemoteViews(context.packageName, R.layout.widget_today).apply {
      setTextViewText(R.id.widget_title, today.title)
      setTextViewText(R.id.widget_amount, today.amount)
      setTextViewText(R.id.widget_line, today.line)
      setOnClickPendingIntent(android.R.id.background, Way.HOME.open(context))
    }
  }
}

class CodeWidget : TipMeWidget() {
  override fun view(context: Context): RemoteViews {
    val code = Keeper.code(context) ?: return closed(context, Way.CODE)
    return RemoteViews(context.packageName, R.layout.widget_code).apply {
      setImageViewBitmap(R.id.widget_code, code)
      setOnClickPendingIntent(android.R.id.background, Way.CODE.open(context))
    }
  }
}

class BalanceWidget : TipMeWidget() {
  override fun view(context: Context): RemoteViews {
    val kept = Keeper.kept(context) ?: return closed(context)
    val ready = kept.ready(System.currentTimeMillis())
    return RemoteViews(context.packageName, R.layout.widget_balance).apply {
      setTextViewText(
        R.id.widget_amount, ready?.amount ?: context.getString(R.string.widget_balance_unknown)
      )
      setTextViewText(R.id.widget_line, ready?.at)
      setViewVisibility(R.id.widget_line, if (ready?.at == null) View.GONE else View.VISIBLE)
      setOnClickPendingIntent(android.R.id.background, Way.HOME.open(context))
      setOnClickPendingIntent(R.id.widget_act, Way.WITHDRAW.open(context))
    }
  }
}

/** Nothing to show: signed out, or not opened since the widget came. */
private fun closed(context: Context, way: Way = Way.HOME) =
  RemoteViews(context.packageName, R.layout.widget_closed).apply {
    setOnClickPendingIntent(android.R.id.background, way.open(context))
  }

/** The widgets that are on a screen now. */
internal object Placed {
  const val WORDS = "xyz.usetipme.widgets.WORDS"

  private fun ids(context: Context, widget: TipMeWidget): IntArray =
    AppWidgetManager.getInstance(context)
      ?.getAppWidgetIds(ComponentName(context, widget.javaClass)) ?: IntArray(0)

  private fun all() = listOf(TodayWidget(), CodeWidget(), BalanceWidget())
  fun any(context: Context) = all().any { ids(context, it).isNotEmpty() }
  fun balance(context: Context) = ids(context, BalanceWidget()).isNotEmpty()

  fun draw(context: Context) {
    val manager = AppWidgetManager.getInstance(context) ?: return
    for (widget in all()) {
      val ids = ids(context, widget)
      if (ids.isNotEmpty()) manager.updateAppWidget(ids, widget.view(context))
    }
    Keeper.plan(context)
  }

  fun words(context: Context): PendingIntent = PendingIntent.getBroadcast(
    context, 0, Intent(WORDS).setClass(context, TodayWidget::class.java),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
  )
}

/** The app's pages that are opened from outside it: the addresses links open too. */
internal enum class Way(private val address: String) {
  HOME("tipme://dashboard"),
  CODE("tipme://dashboard/qr"),
  WITHDRAW("tipme://dashboard/withdraw"),
  TIPS("tipme://dashboard/tips");

  fun intent(context: Context): Intent = Intent(Intent.ACTION_VIEW, Uri.parse(address))
    .setComponent(context.packageManager.getLaunchIntentForPackage(context.packageName)?.component)

  fun open(context: Context): PendingIntent = PendingIntent.getActivity(
    context, ordinal, intent(context),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
  )
}
