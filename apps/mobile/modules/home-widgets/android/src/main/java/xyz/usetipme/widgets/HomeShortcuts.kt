package xyz.usetipme.widgets

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * What holding TipMe's icon offers (the board, batch 32; src/native/shortcuts.ts). Given while someone is signed in
 * and not written into the app: Android closes and opens an app again for the written kind, and nobody signed out
 * has a page to share.
 */
class HomeShortcutsModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("HomeShortcuts")
    AsyncFunction("set") { link: String, title: String ->
      // Android 7 shows them too, but can't cut their icons to the shape of its own.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts(context, link, title))
      }
    }
    AsyncFunction("forget") { ShortcutManagerCompat.removeAllDynamicShortcuts(context) }
  }

  private fun shortcuts(context: Context, link: String, title: String) = listOf(
    Triple("qr", R.string.shortcut_qr, R.drawable.shortcut_qr) to Way.CODE.intent(context),
    Triple("withdraw", R.string.shortcut_withdraw, R.drawable.shortcut_withdraw) to
      Way.WITHDRAW.intent(context),
    Triple("tips", R.string.shortcut_tips, R.drawable.shortcut_tips) to Way.TIPS.intent(context),
    Triple("share", R.string.shortcut_share, R.drawable.shortcut_share) to
      Intent(Intent.ACTION_VIEW).setClass(context, ShareLink::class.java)
        .putExtra(ShareLink.LINK, link).putExtra(ShareLink.TITLE, title),
  ).mapIndexed { rank, (what, intent) ->
    val (id, name, icon) = what
    ShortcutInfoCompat.Builder(context, id)
      .setShortLabel(context.getString(name))
      .setIcon(IconCompat.createWithResource(context, icon))
      .setIntent(intent)
      .setRank(rank)
      .build()
  }
}

/** Shares the person's page from the first screen: Android's own sheet, with TipMe still closed. */
class ShareLink : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    intent.getStringExtra(LINK)?.let { link ->
      val send = Intent(Intent.ACTION_SEND).setType("text/plain")
        .putExtra(Intent.EXTRA_TEXT, link)
        .putExtra(Intent.EXTRA_TITLE, intent.getStringExtra(TITLE))
      startActivity(Intent.createChooser(send, null))
    }
    finish()
  }

  companion object {
    const val LINK = "link"
    const val TITLE = "title"
  }
}
