package app.threadboard.notes

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : TauriActivity() {
  private var safeChromeClientInstalled = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    applySystemBarAppearance()
    installSystemBarInsets()
    requestNearbyWifiPermissionIfNeeded()
  }

  /**
   * On Android 13+ (API 33+), explicitly asks the user for NEARBY_WIFI_DEVICES
   * (neverForLocation) so Wi-Fi LAN discovery respects runtime user consent.
   */
  private fun requestNearbyWifiPermissionIfNeeded() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val perm = Manifest.permission.NEARBY_WIFI_DEVICES
    if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
      requestPermissions(arrayOf(perm)) { _ -> }
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    applySystemBarAppearance()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    // Wry sets RustWebChromeClient right after calling setWebView()/onWebViewCreate().
    // Post to the main queue so we wrap Wry's client instead of being overwritten by it.
    webView.post {
      installSafeWebChromeClient(webView)
      installSystemBarInsets()
    }
  }

  private fun applySystemBarAppearance() {
    val nightMode = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    val isDark = nightMode == Configuration.UI_MODE_NIGHT_YES
    val barBg = if (isDark) Color.parseColor("#191919") else Color.WHITE
    window.decorView.setBackgroundColor(barBg)
    findViewById<View>(android.R.id.content)?.setBackgroundColor(barBg)
    WindowInsetsControllerCompat(window, window.decorView).apply {
      isAppearanceLightStatusBars = !isDark
      isAppearanceLightNavigationBars = !isDark
    }
  }

  /**
   * Pads the root content container by exact Android system-bar, camera-cutout, and IME insets
   * so edge-to-edge rendering (enforced on Android 15+/targetSdk 37) never hides top controls
   * behind the status bar or shifts the bottom bar underneath the gesture navigation pill.
   * Returns WindowInsetsCompat.CONSUMED to avoid double-padding if WebView forwards CSS safe areas.
   */
  private fun installSystemBarInsets() {
    val content = findViewById<View>(android.R.id.content) ?: return
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, windowInsets ->
      val bars = windowInsets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
      )
      val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(
        bars.left,
        bars.top,
        bars.right,
        maxOf(bars.bottom, ime.bottom),
      )
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }

  private fun installSafeWebChromeClient(webView: WebView) {
    if (safeChromeClientInstalled) return
    val delegate = webView.webChromeClient ?: return
    safeChromeClientInstalled = true
    webView.webChromeClient = SafeFileChooserChromeClient(this, delegate)
  }

  /**
   * Wraps Wry's auto-generated RustWebChromeClient to fix null-safety and bounds crashes
   * in its onShowFileChooser() (e.g. `intent.type!!`, `validTypes[0]`, `resultIntent!!.clipData`)
   * without editing auto-generated files under generated/.
   */
  private class SafeFileChooserChromeClient(
    private val host: MainActivity,
    private val delegate: WebChromeClient,
  ) : WebChromeClient() {

    override fun onShowFileChooser(
      webView: WebView,
      filePathCallback: ValueCallback<Array<Uri?>?>,
      fileChooserParams: FileChooserParams,
    ): Boolean {
      val replied = AtomicBoolean(false)
      fun reply(uris: Array<Uri?>?) {
        if (replied.compareAndSet(false, true)) {
          try {
            filePathCallback.onReceiveValue(uris)
          } catch (_: Throwable) {
            // Ignore stale WebView callback errors if the page navigated away.
          }
        }
      }

      val intent = try {
        fileChooserParams.createIntent()
      } catch (_: Throwable) {
        Intent(Intent.ACTION_GET_CONTENT).apply {
          addCategory(Intent.CATEGORY_OPENABLE)
          type = "*/*"
        }
      }

      // Directory tree intents (ACTION_OPEN_DOCUMENT_TREE) must not get MIME type extras.
      if (intent.action != Intent.ACTION_OPEN_DOCUMENT_TREE) {
        if (fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
          intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }

        val rawAccept = fileChooserParams.acceptTypes
          ?.mapNotNull { it?.trim() }
          ?.filter { it.isNotEmpty() }
          ?: emptyList()
        val intentType = intent.type?.trim().orEmpty()

        if (rawAccept.size > 1 || intentType.startsWith(".") || intentType.isEmpty()) {
          val mimeMap = MimeTypeMap.getSingleton()
          val validMimes = LinkedHashSet<String>()
          for (entry in rawAccept) {
            if (entry.startsWith(".")) {
              val ext = entry.substring(1).lowercase()
              val mapped = mimeMap.getMimeTypeFromExtension(ext)
              if (!mapped.isNullOrBlank()) {
                validMimes.add(mapped)
              }
            } else if (entry.contains("/")) {
              validMimes.add(entry)
            }
          }

          if (validMimes.isEmpty()) {
            intent.type = "*/*"
            intent.removeExtra(Intent.EXTRA_MIME_TYPES)
          } else if (validMimes.size == 1) {
            val only = validMimes.first()
            intent.type = if (rawAccept.any { it.startsWith(".") }) "*/*" else only
            if (rawAccept.any { it.startsWith(".") }) {
              // Android DocumentsUI often hides .md files unless */* is used as the primary type.
              intent.removeExtra(Intent.EXTRA_MIME_TYPES)
            }
          } else {
            intent.type = "*/*"
            intent.putExtra(Intent.EXTRA_MIME_TYPES, validMimes.toTypedArray())
          }
        }
      }

      try {
        host.launchActivityForResult(intent) { result ->
          val resultCode = result?.resultCode ?: Activity.RESULT_CANCELED
          val data = result?.data
          if (resultCode != Activity.RESULT_OK || data == null) {
            reply(null)
            return@launchActivityForResult
          }

          val clip = data.clipData
          val uris: Array<Uri?>? = try {
            if (clip != null && clip.itemCount > 0) {
              Array(clip.itemCount) { i -> clip.getItemAt(i)?.uri }
            } else if (data.data != null) {
              arrayOf(data.data)
            } else {
              FileChooserParams.parseResult(resultCode, data)
            }
          } catch (_: Throwable) {
            data.data?.let { arrayOf(it) }
          }
          reply(uris)
        }
        return true
      } catch (_: ActivityNotFoundException) {
        reply(null)
        return true
      } catch (_: SecurityException) {
        reply(null)
        return true
      } catch (_: Throwable) {
        reply(null)
        return true
      }
    }

    override fun onPermissionRequest(request: PermissionRequest) {
      val resources = request.resources ?: emptyArray()
      if (resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
        val camPerm = Manifest.permission.CAMERA
        if (ContextCompat.checkSelfPermission(host, camPerm) == PackageManager.PERMISSION_GRANTED) {
          request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        } else {
          host.requestPermissions(arrayOf(camPerm)) { granted ->
            if (granted == true) {
              request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            } else {
              request.deny()
            }
          }
        }
        return
      }
      delegate.onPermissionRequest(request)
    }

    override fun onPermissionRequestCanceled(request: PermissionRequest) {
      delegate.onPermissionRequestCanceled(request)
    }

    override fun onGeolocationPermissionsShowPrompt(
      origin: String,
      callback: GeolocationPermissions.Callback,
    ) {
      delegate.onGeolocationPermissionsShowPrompt(origin, callback)
    }

    override fun onGeolocationPermissionsHidePrompt() {
      delegate.onGeolocationPermissionsHidePrompt()
    }

    override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult): Boolean =
      delegate.onJsAlert(view, url, message, result)

    override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean =
      delegate.onJsConfirm(view, url, message, result)

    override fun onJsPrompt(
      view: WebView,
      url: String,
      message: String,
      defaultValue: String,
      result: JsPromptResult,
    ): Boolean = delegate.onJsPrompt(view, url, message, defaultValue, result)

    override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean =
      delegate.onConsoleMessage(consoleMessage)

    override fun getDefaultVideoPoster(): Bitmap? = delegate.defaultVideoPoster

    override fun getVideoLoadingProgressView(): View? = delegate.videoLoadingProgressView

    override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
      delegate.onShowCustomView(view, callback)
    }

    override fun onHideCustomView() {
      delegate.onHideCustomView()
    }

    override fun onProgressChanged(view: WebView?, newProgress: Int) {
      delegate.onProgressChanged(view, newProgress)
    }

    override fun onReceivedTitle(view: WebView?, title: String?) {
      delegate.onReceivedTitle(view, title)
    }

    override fun onCreateWindow(
      view: WebView?,
      isDialog: Boolean,
      isUserGesture: Boolean,
      resultMsg: Message?,
    ): Boolean = delegate.onCreateWindow(view, isDialog, isUserGesture, resultMsg)

    override fun onCloseWindow(window: WebView?) {
      delegate.onCloseWindow(window)
    }
  }
}
