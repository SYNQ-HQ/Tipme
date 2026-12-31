package xyz.usetipme.files

import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException

/**
 * Keeps a file of the app's where people look for one: a picture with their photos, anything else in Downloads.
 * From Android 10 an app may add a file of its own there without asking, and sees nothing else that is in it.
 */
class PhoneFilesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PhoneFiles")

    // Where it went; null on an older phone, which would have to give leave to read everything.
    AsyncFunction("keep") { address: String, name: String, type: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@AsyncFunction null
      val files = (appContext.reactContext ?: throw Exceptions.ReactContextLost()).contentResolver
      // A gallery shows no drawing made of lines.
      val photo = type.startsWith("image/") && type != "image/svg+xml"
      val place = MediaStore.VOLUME_EXTERNAL_PRIMARY
      val into =
        if (photo) MediaStore.Images.Media.getContentUri(place) else MediaStore.Downloads.getContentUri(place)
      val kept = files.insert(
        into,
        ContentValues().apply {
          put(MediaStore.MediaColumns.DISPLAY_NAME, name)
          put(MediaStore.MediaColumns.MIME_TYPE, type)
          put(
            MediaStore.MediaColumns.RELATIVE_PATH,
            if (photo) "${Environment.DIRECTORY_PICTURES}/TipMe" else Environment.DIRECTORY_DOWNLOADS
          )
          // Nobody sees it until it is whole.
          put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
      ) ?: throw IOException("The phone gave the file no place")
      try {
        val from = File(requireNotNull(Uri.parse(address).path))
        val to = files.openOutputStream(kept) ?: throw IOException("The file could not be written")
        to.use { out -> from.inputStream().use { it.copyTo(out) } }
        files.update(kept, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } catch (error: Exception) {
        files.delete(kept, null, null)
        throw error
      }
      return@AsyncFunction if (photo) "photos" else "downloads"
    }
  }
}
