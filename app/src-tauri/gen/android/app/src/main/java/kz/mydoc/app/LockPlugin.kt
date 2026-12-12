package kz.mydoc.app

import android.app.Activity
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.security.KeyStore
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class VaultKeyArgs {
  lateinit var key: String
}

@InvokeArg
class VaultSetArgs {
  lateinit var key: String
  lateinit var value: String
}

@InvokeArg
class BiometricArgs {
  lateinit var reason: String
  lateinit var cancel: String
}

private const val ALIAS = "mydoc.vault"
private const val TRANSFORM = "AES/GCM/NoPadding"
private const val IV_SIZE = 12
private const val ALLOWED = BIOMETRIC_STRONG or BIOMETRIC_WEAK

@TauriPlugin
class LockPlugin(private val activity: Activity) : Plugin(activity) {
  private val prefs = activity.getSharedPreferences("mydoc.vault", Context.MODE_PRIVATE)

  private fun secretKey(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    )
    return generator.generateKey()
  }

  @Command
  fun vaultGet(invoke: Invoke) {
    val args = invoke.parseArgs(VaultKeyArgs::class.java)
    try {
      val result = JSObject()
      val stored = prefs.getString(args.key, null)
      if (stored != null) {
        val bytes = Base64.decode(stored, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORM)
        cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, bytes, 0, IV_SIZE))
        result.put("value", String(cipher.doFinal(bytes, IV_SIZE, bytes.size - IV_SIZE), Charsets.UTF_8))
      }
      invoke.resolve(result)
    } catch (e: Exception) {
      invoke.reject(e.message ?: "vault")
    }
  }

  @Command
  fun vaultSet(invoke: Invoke) {
    val args = invoke.parseArgs(VaultSetArgs::class.java)
    try {
      val cipher = Cipher.getInstance(TRANSFORM)
      cipher.init(Cipher.ENCRYPT_MODE, secretKey())
      val sealed = cipher.iv + cipher.doFinal(args.value.toByteArray(Charsets.UTF_8))
      prefs.edit().putString(args.key, Base64.encodeToString(sealed, Base64.NO_WRAP)).apply()
      invoke.resolve(JSObject())
    } catch (e: Exception) {
      invoke.reject(e.message ?: "vault")
    }
  }

  @Command
  fun vaultDelete(invoke: Invoke) {
    val args = invoke.parseArgs(VaultKeyArgs::class.java)
    prefs.edit().remove(args.key).apply()
    invoke.resolve(JSObject())
  }

  @Command
  fun biometricKind(invoke: Invoke) {
    val result = JSObject()
    val ready = BiometricManager.from(activity).canAuthenticate(ALLOWED) == BiometricManager.BIOMETRIC_SUCCESS
    if (ready) result.put("kind", "biometric")
    invoke.resolve(result)
  }

  @Command
  fun biometricCheck(invoke: Invoke) {
    val args = invoke.parseArgs(BiometricArgs::class.java)
    val host = activity as? FragmentActivity
    if (host == null) {
      finishCheck(invoke, false, AtomicBoolean(false))
      return
    }
    val done = AtomicBoolean(false)
    host.runOnUiThread {
      try {
        val prompt = BiometricPrompt(
          host,
          ContextCompat.getMainExecutor(host),
          object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) =
              finishCheck(invoke, true, done)

            override fun onAuthenticationError(code: Int, message: CharSequence) =
              finishCheck(invoke, false, done)
          }
        )
        prompt.authenticate(
          BiometricPrompt.PromptInfo.Builder()
            .setTitle(args.reason)
            .setNegativeButtonText(args.cancel)
            .setAllowedAuthenticators(ALLOWED)
            .build()
        )
      } catch (e: Exception) {
        finishCheck(invoke, false, done)
      }
    }
  }

  private fun finishCheck(invoke: Invoke, ok: Boolean, done: AtomicBoolean) {
    if (!done.compareAndSet(false, true)) return
    val result = JSObject()
    result.put("ok", ok)
    invoke.resolve(result)
  }
}
