import xyz.usetipme.facepin.which

// What Android's fingerprint part calls itself, tried by test/face-pin.test.mjs. Each line that is wrong is printed.
private fun same(what: String, got: String, want: String) {
  if (got != want) println("$what: $got, not $want")
}

fun main() {
  same("only a finger", which(finger = true, face = false, said = null), "touch")
  same("only a face", which(finger = false, face = true, said = null), "face")
  // A Galaxy S23: it has both, and only the finger is safe enough.
  same("both, a finger", which(finger = true, face = true, said = "Use fingerprint"), "touch")
  same("both, a face", which(finger = true, face = true, said = "Use face"), "face")
  same("both of them", which(finger = true, face = true, said = "Use biometrics"), "either")
  same("another language", which(finger = true, face = true, said = "Utiliser l’empreinte"), "either")
  same("an older Android", which(finger = true, face = true, said = null), "either")
  println("tried")
}
