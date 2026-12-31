package xyz.usetipme.pictures

import com.facebook.react.modules.network.ForwardingCookieHandler
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.JavaNetCookieJar

/**
 * Pictures load over a connection of their own, whose cookie store is empty. Once asked, every connection made
 * after that carries the phone's cookies, each only to the address it belongs to, as pictures on an iPhone do.
 * Asked by the test copy alone (src/native/picture-cookies.ts), before its first picture.
 */
class PictureCookiesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PictureCookies")

    Function("share") {
      OkHttpClientProvider.setOkHttpClientFactory {
        OkHttpClientProvider.createClientBuilder()
          .cookieJar(JavaNetCookieJar(ForwardingCookieHandler()))
          .build()
      }
    }
  }
}
