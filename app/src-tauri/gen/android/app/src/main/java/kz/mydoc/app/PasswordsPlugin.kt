package kz.mydoc.app

import android.app.Activity
import androidx.core.content.ContextCompat
import androidx.credentials.CreateCredentialResponse
import androidx.credentials.CreatePasswordRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.exceptions.CreateCredentialCancellationException
import androidx.credentials.exceptions.CreateCredentialException
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class SavePasswordArgs {
  lateinit var login: String
  lateinit var password: String
}

@TauriPlugin
class PasswordsPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun save(invoke: Invoke) {
    val args = invoke.parseArgs(SavePasswordArgs::class.java)
    activity.runOnUiThread {
      try {
        CredentialManager.create(activity).createCredentialAsync(
          activity,
          CreatePasswordRequest(args.login, args.password),
          null,
          ContextCompat.getMainExecutor(activity),
          object : CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException> {
            override fun onResult(result: CreateCredentialResponse) = finish(invoke, "saved")

            override fun onError(e: CreateCredentialException) =
              finish(invoke, if (e is CreateCredentialCancellationException) "cancelled" else "unavailable")
          }
        )
      } catch (e: Exception) {
        finish(invoke, "unavailable")
      }
    }
  }

  private fun finish(invoke: Invoke, outcome: String) {
    val result = JSObject()
    result.put("outcome", outcome)
    invoke.resolve(result)
  }
}
