package kz.mydoc.app

import android.app.Activity
import android.content.Context
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class PrintArgs {
  lateinit var html: String
  lateinit var title: String
}

@TauriPlugin
class DocumentsPlugin(private val activity: Activity) : Plugin(activity) {
  private var page: WebView? = null

  @Command
  fun printHtml(invoke: Invoke) {
    val args = invoke.parseArgs(PrintArgs::class.java)
    activity.runOnUiThread {
      try {
        val view = WebView(activity)
        page = view
        view.webViewClient = object : WebViewClient() {
          override fun onPageFinished(webView: WebView, url: String?) {
            val manager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
            manager.print(
              args.title,
              webView.createPrintDocumentAdapter(args.title),
              PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build()
            )
            val result = JSObject()
            result.put("ok", true)
            invoke.resolve(result)
          }
        }
        view.loadDataWithBaseURL(null, args.html, "text/html", "utf-8", null)
      } catch (e: Exception) {
        invoke.reject(e.message ?: "print")
      }
    }
  }
}
