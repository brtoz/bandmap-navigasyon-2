package com.bandmap.bandlink.install

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import expo.modules.kotlin.activityresult.AppContextActivityResultContract

/** The system's file picker, opened in the folder Mi Fitness writes its log to. */
internal class LogPicker : AppContextActivityResultContract<String, Uri?> {
  /** [input]: folder to start in, relative to the shared storage. */
  override fun createIntent(context: Context, input: String): Intent =
    Intent(Intent.ACTION_OPEN_DOCUMENT)
      .addCategory(Intent.CATEGORY_OPENABLE)
      .setType("*/*")
      .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream"))
      .apply {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          val folder = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:$input")
          putExtra(DocumentsContract.EXTRA_INITIAL_URI, folder)
        }
      }

  override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? =
    if (resultCode == Activity.RESULT_OK) intent?.data else null

  companion object {
    const val LOG_FOLDER = "Download/wearablelog"
  }
}
