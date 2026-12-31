package xyz.usetipme.files

import android.app.DownloadManager
import android.content.ContentResolver
import android.content.ContentValues
import android.content.Context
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
 * Keeps a file of the app's in Downloads, as any app's is, and has the phone say so: its own notice, which opens the
 * file and needs no leave from anybody. A gallery shows the pictures in there too. From Android 10 an app may add a file of its own there without asking, and sees nothing else that is in it.
 */
class PhoneFilesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PhoneFiles")

    // Where it went; null on an older phone, which would have to give leave to read everything.
    AsyncFunction("keep") { address: String, name: String, type: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@AsyncFunction null
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val files = context.contentResolver
      val kept = files.insert(
        MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
        ContentValues().apply {
          put(MediaStore.MediaColumns.DISPLAY_NAME, name)
          put(MediaStore.MediaColumns.MIME_TYPE, type)
          put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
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
      // Kept whatever comes of this.
      runCatching { tell(context, files, kept, type) }
      return@AsyncFunction "downloads"
    }
  }

  /** Lists it with the phone's own downloads, which is what shows the notice. */
  @Suppress("DEPRECATION")
  private fun tell(context: Context, files: ContentResolver, kept: Uri, type: String) {
    val asked = arrayOf(MediaStore.MediaColumns.DATA, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE)
    files.query(kept, asked, null, null, null)?.use { row ->
      if (!row.moveToFirst()) return
      val downloads = context.getSystemService(DownloadManager::class.java)
      // Its name as the phone has it: a second of the same name is given a number.
      downloads.addCompletedDownload(row.getString(1), "TipMe", false, type, row.getString(0), row.getLong(2), true)
    }
  }
}
