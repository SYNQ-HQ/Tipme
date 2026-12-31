package xyz.usetipme.widgets

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The same three calls as on the iPhone (src/native/widgets.ts). */
class HomeWidgetsModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("HomeWidgets")
    AsyncFunction("refresh") { api: String, hidden: Boolean ->
      Keeper.refresh(context, api, hidden)
    }
    AsyncFunction("code") { picture: String -> Keeper.keepCode(context, picture) }
    AsyncFunction("forget") { Keeper.forget(context) }
  }
}
