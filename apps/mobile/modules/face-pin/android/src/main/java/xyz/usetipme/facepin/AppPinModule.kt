package xyz.usetipme.facepin

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
import android.view.inspector.WindowInspector
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey

/**
 * The PIN that opens TipMe, as a mark made with a key that can't leave the phone (ADR-0025): someone who copied what
 * the app wrote down couldn't try six digits against it anywhere else.
 */
class AppPinModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AppPin")

    /** `make`: there may be no key yet. Without it, no key is no mark: a try must never begin a new one. */
    AsyncFunction("mark") { pin: String, make: Boolean -> AppPin.mark(pin, make) }

    AsyncFunction("forget") { AppPin.forget() }

    /** In the list of open apps, no picture of what they had open. Android before 13 has no way to say so. */
    AsyncFunction("hide") { on: Boolean ->
      val activity = appContext.currentActivity
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        activity?.runOnUiThread { activity.setRecentsScreenshotEnabled(!on) }
      }
    }

    /**
     * The clock over the window in front of the app's own, which is the last one opened. It copied the app's as it
     * opened, and nothing else reaches it after. Android before 11 keeps the copy.
     */
    AsyncFunction("clock") { dark: Boolean ->
      val activity = appContext.currentActivity
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        activity?.runOnUiThread {
          WindowInspector.getGlobalWindowViews()
            .lastOrNull { it !== activity.window.decorView }
            ?.windowInsetsController
            ?.setSystemBarsAppearance(if (dark) APPEARANCE_LIGHT_STATUS_BARS else 0, APPEARANCE_LIGHT_STATUS_BARS)
        }
      }
    }
  }
}

private object AppPin {
  private const val STORE = "AndroidKeyStore"
  private const val KEY = "xyz.usetipme.app-pin"

  private fun store() = KeyStore.getInstance(STORE).apply { load(null) }

  fun mark(pin: String, make: Boolean): String? {
    val key = store().getKey(KEY, null) as? SecretKey ?: run {
      if (!make) return null
      made()
    }
    val mark = Mac.getInstance("HmacSHA256").apply { init(key) }.doFinal(pin.toByteArray())
    return Base64.encodeToString(mark, Base64.NO_WRAP)
  }

  private fun made(): SecretKey =
    KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, STORE)
      .apply { init(KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_SIGN).build()) }
      .generateKey()

  fun forget() {
    store().apply { if (containsAlias(KEY)) deleteEntry(KEY) }
  }
}
