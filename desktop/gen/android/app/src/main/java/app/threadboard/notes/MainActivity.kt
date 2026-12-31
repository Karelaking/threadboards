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
import android.provider.DocumentsContract
import android.util.Base64
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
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
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : TauriActivity() {
  private var safeChromeClientInstalled = false
  private var safBridgeInstalled = false
  private val safExecutor = Executors.newCachedThreadPool()
  private var attachedWebView: WebView? = null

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
    attachedWebView = webView
    if (!safBridgeInstalled) {
      safBridgeInstalled = true
      webView.addJavascriptInterface(AndroidSafBridge(this, webView), "ThreadboardAndroidSaf")
    }
    // Wry sets RustWebChromeClient right after calling setWebView()/onWebViewCreate().
    // Post to the main queue so we wrap Wry's client instead of being overwritten by it.
    webView.post {
      installSafeWebChromeClient(webView)
      installSystemBarInsets()
    }
  }

  override fun onDestroy() {
    safExecutor.shutdownNow()
    attachedWebView = null
    super.onDestroy()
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
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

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

  /**
   * Storage Access Framework (SAF) bridge exposed as `window.ThreadboardAndroidSaf` so users
   * can pick any real folder on their phone (Documents, SD card, Syncthing folder, etc.) and
   * stream images/videos/documents straight into `<vault>/.threadboard/assets/` without loading
   * large files into WebView JS memory.
   */
  private class AndroidSafBridge(
    private val host: MainActivity,
    private val webView: WebView,
  ) {
    private data class DocMeta(
      val docId: String,
      val name: String,
      val mimeType: String,
      val isDir: Boolean,
      val size: Long,
      val mtimeMs: Long,
    )

    private val docIdCache = ConcurrentHashMap<String, String>()

    private fun resolveCallback(reqId: String, ok: Boolean, payload: String) {
      val safeReqId = JSONObject.quote(reqId)
      val safePayload = JSONObject.quote(payload)
      val js = "window.__threadboardSafResolve && window.__threadboardSafResolve($safeReqId, $ok, $safePayload);"
      webView.post {
        try {
          webView.evaluateJavascript(js, null)
        } catch (_: Throwable) {
          // Ignore if WebView is already tearing down.
        }
      }
    }

    private fun runAsync(reqId: String, block: () -> String) {
      host.safExecutor.execute {
        try {
          val result = block()
          resolveCallback(reqId, true, result)
        } catch (err: Throwable) {
          resolveCallback(reqId, false, err.message ?: err.javaClass.simpleName)
        }
      }
    }

    private fun normalizeRelPath(raw: String?): String {
      val parts = (raw ?: "")
        .replace('\\', '/')
        .split('/')
        .map { it.trim() }
        .filter { it.isNotEmpty() && it != "." }
      if (parts.any { it == ".." }) {
        throw IllegalArgumentException("Invalid relative vault path.")
      }
      return parts.joinToString("/")
    }

    private fun cacheKey(treeUri: Uri, normRel: String): String = "$treeUri|$normRel"

    private fun formatDisplayPath(treeUri: Uri): String {
      return try {
        val docId = DocumentsContract.getTreeDocumentId(treeUri)
        val colon = docId.indexOf(':')
        if (colon >= 0) {
          val volume = docId.substring(0, colon)
          val path = docId.substring(colon + 1).trim('/')
          val label = when {
            volume.equals("primary", ignoreCase = true) -> "Internal storage"
            volume.equals("home", ignoreCase = true) -> "Documents"
            else -> volume
          }
          if (path.isNotEmpty()) "$label/$path" else label
        } else {
          docId.ifBlank { "Selected Folder" }
        }
      } catch (_: Throwable) {
        treeUri.lastPathSegment ?: "Selected Folder"
      }
    }

    private fun folderBaseName(displayPath: String): String {
      val clean = displayPath.trimEnd('/')
      val idx = clean.lastIndexOf('/')
      return (if (idx >= 0) clean.substring(idx + 1) else clean).ifBlank { "Vault" }
    }

    private fun queryChildren(treeUri: Uri, parentDocId: String): List<DocMeta> {
      val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
      val projection = arrayOf(
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_MIME_TYPE,
        DocumentsContract.Document.COLUMN_SIZE,
        DocumentsContract.Document.COLUMN_LAST_MODIFIED,
      )
      val out = ArrayList<DocMeta>()
      host.contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
        val idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
        val nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
        val mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
        val sizeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
        val mtimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
        while (cursor.moveToNext()) {
          val docId = if (idIdx >= 0) cursor.getString(idIdx) ?: continue else continue
          val name = if (nameIdx >= 0) cursor.getString(nameIdx) ?: continue else continue
          val mime = if (mimeIdx >= 0) cursor.getString(mimeIdx) ?: "application/octet-stream" else "application/octet-stream"
          val isDir = mime == DocumentsContract.Document.MIME_TYPE_DIR
          val size = if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) cursor.getLong(sizeIdx) else 0L
          val mtime = if (mtimeIdx >= 0 && !cursor.isNull(mtimeIdx)) cursor.getLong(mtimeIdx) else System.currentTimeMillis()
          out.add(DocMeta(docId, name, mime, isDir, size, mtime))
        }
      }
      return out
    }

    private fun queryDocMeta(treeUri: Uri, docId: String): DocMeta? {
      val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
      val projection = arrayOf(
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_MIME_TYPE,
        DocumentsContract.Document.COLUMN_SIZE,
        DocumentsContract.Document.COLUMN_LAST_MODIFIED,
      )
      return try {
        host.contentResolver.query(docUri, projection, null, null, null)?.use { cursor ->
          if (!cursor.moveToFirst()) return null
          val idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
          val nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
          val mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
          val sizeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
          val mtimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
          val id = if (idIdx >= 0) cursor.getString(idIdx) ?: docId else docId
          val name = if (nameIdx >= 0) cursor.getString(nameIdx) ?: "" else ""
          val mime = if (mimeIdx >= 0) cursor.getString(mimeIdx) ?: "application/octet-stream" else "application/octet-stream"
          val isDir = mime == DocumentsContract.Document.MIME_TYPE_DIR
          val size = if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) cursor.getLong(sizeIdx) else 0L
          val mtime = if (mtimeIdx >= 0 && !cursor.isNull(mtimeIdx)) cursor.getLong(mtimeIdx) else System.currentTimeMillis()
          DocMeta(id, name, mime, isDir, size, mtime)
        }
      } catch (_: Throwable) {
        null
      }
    }

    private fun resolveMeta(treeUri: Uri, relPath: String): DocMeta? {
      val norm = normalizeRelPath(relPath)
      if (norm.isEmpty()) {
        val rootId = DocumentsContract.getTreeDocumentId(treeUri)
        return queryDocMeta(treeUri, rootId)
          ?: DocMeta(rootId, "", DocumentsContract.Document.MIME_TYPE_DIR, true, 0L, System.currentTimeMillis())
      }
      val key = cacheKey(treeUri, norm)
      val cached = docIdCache[key]
      if (cached != null) {
        val meta = queryDocMeta(treeUri, cached)
        if (meta != null) return meta
        docIdCache.remove(key)
      }
      val parts = norm.split('/')
      var parentDocId = DocumentsContract.getTreeDocumentId(treeUri)
      var running = ""
      var current: DocMeta? = null
      for (segment in parts) {
        running = if (running.isEmpty()) segment else "$running/$segment"
        val segKey = cacheKey(treeUri, running)
        val segCached = docIdCache[segKey]
        val hit = if (segCached != null) {
          queryDocMeta(treeUri, segCached) ?: run {
            docIdCache.remove(segKey)
            null
          }
        } else {
          null
        }
        val next = hit ?: queryChildren(treeUri, parentDocId).firstOrNull { it.name == segment }
          ?: return null
        docIdCache[segKey] = next.docId
        parentDocId = next.docId
        current = next
      }
      return current
    }

    private fun ensureDirDocId(treeUri: Uri, relPath: String): String {
      val norm = normalizeRelPath(relPath)
      if (norm.isEmpty()) return DocumentsContract.getTreeDocumentId(treeUri)
      val parts = norm.split('/')
      var parentDocId = DocumentsContract.getTreeDocumentId(treeUri)
      var running = ""
      for (segment in parts) {
        running = if (running.isEmpty()) segment else "$running/$segment"
        val segKey = cacheKey(treeUri, running)
        val cached = docIdCache[segKey]
        val existing = if (cached != null) {
          queryDocMeta(treeUri, cached) ?: run {
            docIdCache.remove(segKey)
            null
          }
        } else {
          null
        } ?: queryChildren(treeUri, parentDocId).firstOrNull { it.name == segment }

        if (existing != null) {
          if (!existing.isDir) {
            throw IllegalStateException("Path segment is a file, not a folder: $running")
          }
          docIdCache[segKey] = existing.docId
          parentDocId = existing.docId
        } else {
          val parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId)
          val createdUri = DocumentsContract.createDocument(
            host.contentResolver,
            parentUri,
            DocumentsContract.Document.MIME_TYPE_DIR,
            segment,
          ) ?: throw IllegalStateException("Could not create folder: $running")
          val createdId = DocumentsContract.getDocumentId(createdUri)
          docIdCache[segKey] = createdId
          parentDocId = createdId
        }
      }
      return parentDocId
    }

    private fun ensureFileDocUri(treeUri: Uri, relPath: String, mimeType: String?): Uri {
      val norm = normalizeRelPath(relPath)
      if (norm.isEmpty()) throw IllegalArgumentException("File path cannot be empty.")
      val existing = resolveMeta(treeUri, norm)
      if (existing != null) {
        if (existing.isDir) throw IllegalStateException("Path is a folder, not a file: $norm")
        return DocumentsContract.buildDocumentUriUsingTree(treeUri, existing.docId)
      }
      val slash = norm.lastIndexOf('/')
      val parentRel = if (slash >= 0) norm.substring(0, slash) else ""
      val fileName = if (slash >= 0) norm.substring(slash + 1) else norm
      val parentDocId = ensureDirDocId(treeUri, parentRel)
      val parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId)
      // Use application/octet-stream for text/markdown/json files so Android providers don't append .txt.
      val createMime = mimeType?.takeIf {
        it.startsWith("image/") || it.startsWith("video/") || it.startsWith("audio/") || it == "application/pdf"
      } ?: "application/octet-stream"
      val createdUri = DocumentsContract.createDocument(
        host.contentResolver,
        parentUri,
        createMime,
        fileName,
      ) ?: throw IllegalStateException("Could not create file: $norm")
      docIdCache[cacheKey(treeUri, norm)] = DocumentsContract.getDocumentId(createdUri)
      return createdUri
    }

    private fun openWritableStream(uri: Uri) =
      try {
        host.contentResolver.openOutputStream(uri, "wt")
      } catch (_: Throwable) {
        host.contentResolver.openOutputStream(uri, "w")
      } ?: throw IllegalStateException("Could not open file for writing.")

    private fun evictPrefix(treeUri: Uri, normRel: String) {
      val exact = cacheKey(treeUri, normRel)
      val prefix = "$exact/"
      val keys = docIdCache.keys.toList()
      for (k in keys) {
        if (k == exact || k.startsWith(prefix)) {
          docIdCache.remove(k)
        }
      }
    }

    @JavascriptInterface
    fun isAvailable(): Boolean = true

    @JavascriptInterface
    fun hasPermission(treeUriStr: String): Boolean {
      return try {
        val target = Uri.parse(treeUriStr)
        host.contentResolver.persistedUriPermissions.any {
          it.uri == target && it.isReadPermission && it.isWritePermission
        }
      } catch (_: Throwable) {
        false
      }
    }

    @JavascriptInterface
    fun getDisplayPath(treeUriStr: String): String {
      return try {
        formatDisplayPath(Uri.parse(treeUriStr))
      } catch (_: Throwable) {
        "Selected Folder"
      }
    }

    @JavascriptInterface
    fun pickFolder(reqId: String) {
      host.runOnUiThread {
        try {
          val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
              Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
                Intent.FLAG_GRANT_PREFIX_URI_PERMISSION,
            )
          }
          host.launchActivityForResult(intent) { result ->
            val uri = result?.data?.data
            if (result?.resultCode != Activity.RESULT_OK || uri == null) {
              resolveCallback(reqId, true, "null")
              return@launchActivityForResult
            }
            try {
              val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
              host.contentResolver.takePersistableUriPermission(uri, flags)
            } catch (_: Throwable) {
              // Some virtual providers reject persistable grants; continue if accessible now.
            }
            val displayPath = formatDisplayPath(uri)
            val json = JSONObject()
              .put("uri", uri.toString())
              .put("name", folderBaseName(displayPath))
              .put("displayPath", displayPath)
            resolveCallback(reqId, true, json.toString())
          }
        } catch (err: Throwable) {
          resolveCallback(reqId, false, err.message ?: "Could not open folder picker.")
        }
      }
    }

    @JavascriptInterface
    fun listDir(reqId: String, treeUriStr: String, relPath: String) {
      runAsync(reqId) {
        val treeUri = Uri.parse(treeUriStr)
        val meta = resolveMeta(treeUri, relPath) ?: return@runAsync "[]"
        if (!meta.isDir) return@runAsync "[]"
        val norm = normalizeRelPath(relPath)
        val children = queryChildren(treeUri, meta.docId)
        val arr = JSONArray()
        for (child in children) {
          val childRel = if (norm.isEmpty()) child.name else "$norm/${child.name}"
          docIdCache[cacheKey(treeUri, childRel)] = child.docId
          arr.put(
            JSONObject()
              .put("name", child.name)
              .put("kind", if (child.isDir) "directory" else "file"),
          )
        }
        arr.toString()
      }
    }

    @JavascriptInterface
    fun stat(reqId: String, treeUriStr: String, relPath: String) {
      runAsync(reqId) {
        val treeUri = Uri.parse(treeUriStr)
        val meta = resolveMeta(treeUri, relPath) ?: return@runAsync "null"
        JSONObject()
          .put("kind", if (meta.isDir) "directory" else "file")
          .put("size", meta.size)
          .put("mtime_ms", meta.mtimeMs)
          .toString()
      }
    }

    @JavascriptInterface
    fun readBase64(reqId: String, treeUriStr: String, relPath: String) {
      runAsync(reqId) {
        val treeUri = Uri.parse(treeUriStr)
        val meta = resolveMeta(treeUri, relPath)
          ?: throw IllegalStateException("File not found: $relPath")
        if (meta.isDir) throw IllegalStateException("Path is a directory: $relPath")
        val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, meta.docId)
        val bytes = host.contentResolver.openInputStream(docUri)?.use { it.readBytes() }
          ?: throw IllegalStateException("Could not read file: $relPath")
        Base64.encodeToString(bytes, Base64.NO_WRAP)
      }
    }

    @JavascriptInterface
    fun writeBase64(reqId: String, treeUriStr: String, relPath: String, base64Data: String, mimeType: String) {
      runAsync(reqId) {
        val treeUri = Uri.parse(treeUriStr)
        val bytes = if (base64Data.isEmpty()) ByteArray(0) else Base64.decode(base64Data, Base64.DEFAULT)
        val docUri = ensureFileDocUri(treeUri, relPath, mimeType)
        openWritableStream(docUri).use { out ->
          out.write(bytes)
          out.flush()
        }
        "ok"
      }
    }

    @JavascriptInterface
    fun mkdir(reqId: String, treeUriStr: String, relPath: String) {
      runAsync(reqId) {
        val treeUri = Uri.parse(treeUriStr)
        ensureDirDocId(treeUri, relPath)
        "ok"
      }
    }

    @JavascriptInterface
    fun deleteEntry(reqId: String, treeUriStr: String, relPath: String) {
      runAsync(reqId) {
        val treeUri = Uri.parse(treeUriStr)
        val norm = normalizeRelPath(relPath)
        if (norm.isEmpty()) return@runAsync "ok"
        val meta = resolveMeta(treeUri, norm) ?: return@runAsync "ok"
        val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, meta.docId)
        DocumentsContract.deleteDocument(host.contentResolver, docUri)
        evictPrefix(treeUri, norm)
        "ok"
      }
    }

    /**
     * Opens the native Android document/media picker and streams the selected file straight into
     * `<vault>/.threadboard/assets/<hash>.<ext>` without buffering the file in WebView JS memory.
     */
    @JavascriptInterface
    fun pickAndImportAsset(reqId: String, treeUriStr: String, accept: String) {
      host.runOnUiThread {
        try {
          val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            val types = accept
              .split(',')
              .map { it.trim() }
              .filter { it.contains('/') }
            when {
              types.isEmpty() -> type = "*/*"
              types.size == 1 -> type = types.first()
              else -> {
                type = "*/*"
                putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
              }
            }
          }
          host.launchActivityForResult(intent) { result ->
            val srcUri = result?.data?.data
            if (result?.resultCode != Activity.RESULT_OK || srcUri == null) {
              resolveCallback(reqId, true, "null")
              return@launchActivityForResult
            }
            runAsync(reqId) {
              val treeUri = Uri.parse(treeUriStr)
              val cr = host.contentResolver
              val detectedMime = cr.getType(srcUri) ?: "application/octet-stream"
              var originalName = "attachment"
              cr.query(
                srcUri,
                arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME),
                null,
                null,
                null,
              )?.use { c ->
                if (c.moveToFirst()) {
                  val idx = c.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                  if (idx >= 0 && !c.isNull(idx)) {
                    originalName = c.getString(idx) ?: originalName
                  }
                }
              }
              val extFromName = originalName.substringAfterLast('.', "").lowercase()
                .filter { it.isLetterOrDigit() }
                .take(10)
              val extFromMime = MimeTypeMap.getSingleton().getExtensionFromMimeType(detectedMime).orEmpty()
              val ext = extFromName.ifBlank { extFromMime.ifBlank { "bin" } }

              // Stream once into a temp cache file while hashing so non-seekable cloud URIs work cleanly.
              val tmp = File.createTempFile("tb-import-", ".$ext", host.cacheDir)
              try {
                val digest = MessageDigest.getInstance("SHA-256")
                var totalBytes = 0L
                cr.openInputStream(srcUri)?.use { input ->
                  FileOutputStream(tmp).use { output ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                      val n = input.read(buf)
                      if (n <= 0) break
                      digest.update(buf, 0, n)
                      output.write(buf, 0, n)
                      totalBytes += n
                    }
                    output.flush()
                  }
                } ?: throw IllegalStateException("Could not read selected file.")

                val hashHex = digest.digest().take(12).joinToString("") { "%02x".format(it) }
                val assetName = "$hashHex.$ext"
                val relAsset = ".threadboard/assets/$assetName"
                val dstUri = ensureFileDocUri(treeUri, relAsset, detectedMime)
                FileInputStream(tmp).use { input ->
                  openWritableStream(dstUri).use { output ->
                    input.copyTo(output, bufferSize = 64 * 1024)
                    output.flush()
                  }
                }
                JSONObject()
                  .put("assetName", assetName)
                  .put("fileName", originalName)
                  .put("mimeType", detectedMime)
                  .put("size", totalBytes)
                  .toString()
              } finally {
                tmp.delete()
              }
            }
          }
        } catch (err: Throwable) {
          resolveCallback(reqId, false, err.message ?: "Could not pick file.")
        }
      }
    }
  }
}
