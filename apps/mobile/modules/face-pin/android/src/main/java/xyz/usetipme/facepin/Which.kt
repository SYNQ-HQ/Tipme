package xyz.usetipme.facepin

/**
 * What the phone would open the key with: `touch`, `face`, or `either` when that can't be told.
 *
 * Having a reader isn't enough: most phones' face unlock is an ordinary camera, which Android doesn't let near a key.
 * From Android 12 the phone names what it would use ("Use fingerprint"), in its own language; what isn't English
 * says nothing here.
 */
internal fun which(finger: Boolean, face: Boolean, said: String?): String {
  if (finger != face) return if (finger) "touch" else "face"
  val words = said?.lowercase().orEmpty()
  return when {
    "fingerprint" in words && "face" !in words -> "touch"
    "face" in words && "fingerprint" !in words -> "face"
    else -> "either"
  }
}
