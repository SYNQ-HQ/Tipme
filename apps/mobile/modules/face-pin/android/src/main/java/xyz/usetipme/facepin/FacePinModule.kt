package xyz.usetipme.facepin

import android.app.KeyguardManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.security.GeneralSecurityException
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.spec.MGF1ParameterSpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource
import kotlin.coroutines.resume

/**
 * The withdrawal PIN on this phone, locked with a key only the person's finger opens (ADR-0022), and beside it, for
 * opening TipMe, a word that is no PIN (ADR-0025).
 *
 * The key is made in the phone's secure hardware and can't leave it. Android opens it for one use after its own
 * box has recognised them, and destroys it once a finger or a face is added, or the phone's lock is taken off:
 * whoever added theirs has to know the PIN. Locking needs no finger, so a PIN the server has just taken is kept
 * without asking twice.
 */
class FacePinModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FacePin")

    /** `touch`, `face`, or `either` where that can't be told; nothing where the phone has none, none is set up, or it isn't safe enough to open a key. */
    Function("kind") { kind(context) }

    AsyncFunction("ask") Coroutine { title: String ->
      look(title, null, "Cancel", null) != null
    }

    AsyncFunction("keep") { place: String, pin: String -> Kept(context, Place.of(place)).keep(pin) }

    /** `title` says how much, `where` to which bank. */
    AsyncFunction("read") Coroutine { place: String, title: String, where: String ->
      val kept = Kept(context, Place.of(place))
      val cipher = kept.cipher()
      if (cipher == null) {
        mapOf("gone" to "yes")
      } else {
        var types = false
        val seen = look(title, where, "Use PIN", BiometricPrompt.CryptoObject(cipher)) { types = it in TYPES }
        val pin = seen?.cryptoObject?.cipher?.let(kept::open)
        when {
          pin != null -> mapOf("pin" to pin)
          // Theirs, and it still won't open: there is nothing to try again.
          seen != null -> mapOf("gone" to "yes")
          types -> mapOf("type" to "yes")
          else -> mapOf("pin" to null)
        }
      }
    }

    AsyncFunction("forget") { place: String -> Kept(context, Place.of(place)).forget() }
  }

  private fun kind(context: Context): String? {
    val secure = context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    val can = BiometricManager.from(context).canAuthenticate(BIOMETRIC_STRONG)
    if (can != BiometricManager.BIOMETRIC_SUCCESS || !secure.isDeviceSecure) return null
    val phone = context.packageManager
    val face = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
      phone.hasSystemFeature(PackageManager.FEATURE_FACE)
    return which(phone.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT), face, said(context))
  }

  /** What Android would write on a button for the ones that may open a key. */
  private fun said(context: Context): String? =
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      null
    } else {
      context.getSystemService(android.hardware.biometrics.BiometricManager::class.java)
        ?.getStrings(BIOMETRIC_STRONG)?.buttonLabel?.toString()
    }

  /** Android's own box. Null when it wasn't them, they chose the button, or it was taken away: `ended` hears which. */
  private suspend fun look(
    title: String, line: String?, button: String, crypto: BiometricPrompt.CryptoObject?,
    ended: (Int) -> Unit = {},
  ): BiometricPrompt.AuthenticationResult? = withContext(Dispatchers.Main) {
    val activity = appContext.currentActivity as? FragmentActivity ?: return@withContext null
    suspendCancellableCoroutine { going ->
      val heard = object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          if (going.isActive) going.resume(result)
        }

        // A finger it doesn't know isn't the end: the box says so, and waits for another try.
        override fun onAuthenticationError(code: Int, words: CharSequence) {
          ended(code)
          if (going.isActive) going.resume(null)
        }
      }
      val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), heard)
      val asked = BiometricPrompt.PromptInfo.Builder()
        .setTitle(title)
        .setSubtitle(line?.ifEmpty { null })
        .setNegativeButtonText(button)
        .setAllowedAuthenticators(BIOMETRIC_STRONG)
        .build()
      if (crypto == null) prompt.authenticate(asked) else prompt.authenticate(asked, crypto)
      going.invokeOnCancellation { activity.runOnUiThread(prompt::cancelAuthentication) }
    }
  }
}

/** The button was pressed, or after too many tries the phone takes no finger for now. */
private val TYPES = setOf(
  BiometricPrompt.ERROR_NEGATIVE_BUTTON,
  BiometricPrompt.ERROR_LOCKOUT,
  BiometricPrompt.ERROR_LOCKOUT_PERMANENT,
)

/** What it is kept for, and the name of its note: each has its own key, and forgetting one leaves the other. */
internal enum class Place(val value: String, val note: String) {
  WITHDRAWAL("withdrawal-pin", "pin"),
  LOCK("app-lock", "lock");

  companion object {
    fun of(value: String) = entries.first { it.value == value }
  }
}

private class Kept(context: Context, private val place: Place) {
  private companion object {
    const val STORE = "AndroidKeyStore"
    const val WAY = "RSA/ECB/OAEPWithSHA-256AndMGF1Padding"
    /** The one pair of these that every phone's keystore has. */
    val PADDING =
      OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT)
  }

  private val key = "xyz.usetipme.${place.value}"
  private val notes = context.getSharedPreferences("face-pin", Context.MODE_PRIVATE)

  private fun store() = KeyStore.getInstance(STORE).apply { load(null) }

  fun keep(pin: String) {
    forget()
    val rules = KeyGenParameterSpec.Builder(key, KeyProperties.PURPOSE_DECRYPT)
      .setKeySize(2048)
      .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
      .setUserAuthenticationRequired(true)
      .setInvalidatedByBiometricEnrollment(true)
      .apply {
        // Before Android 11, a key with no time given is already one use for each finger.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
        }
      }
      .build()
    val pair = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, STORE)
      .apply { initialize(rules) }
      .generateKeyPair()
    // Out of the keystore, the half that only locks: in it, Android would ask for the finger here too.
    val lock = KeyFactory.getInstance("RSA")
      .generatePublic(X509EncodedKeySpec(pair.public.encoded))
    val locked = Cipher.getInstance(WAY)
      .apply { init(Cipher.ENCRYPT_MODE, lock, PADDING) }
      .doFinal(pin.toByteArray())
    notes.edit().putString(place.note, Base64.encodeToString(locked, Base64.NO_WRAP)).commit()
  }

  /** What Android's box is to open; null when there is nothing kept, or a new finger has ended it. */
  fun cipher(): Cipher? = try {
    val opens = store().getKey(key, null) as? PrivateKey
    if (opens == null || notes.getString(place.note, null) == null) null
    else Cipher.getInstance(WAY).apply { init(Cipher.DECRYPT_MODE, opens, PADDING) }
  } catch (_: KeyPermanentlyInvalidatedException) {
    null
  } catch (_: GeneralSecurityException) {
    null
  }

  fun open(opened: Cipher): String? = try {
    notes.getString(place.note, null)
      ?.let { String(opened.doFinal(Base64.decode(it, Base64.NO_WRAP))) }
  } catch (_: GeneralSecurityException) {
    null
  }

  fun forget() {
    notes.edit().remove(place.note).commit()
    store().apply { if (containsAlias(key)) deleteEntry(key) }
  }
}
