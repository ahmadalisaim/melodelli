// The Tauri plugin the Rust side (plugin/src/lib.rs) calls to learn what the server needs to know
// about this phone: where its files are, and how to start yt-dlp.
package app.looptone

import android.app.Activity
import android.content.Context
import android.net.wifi.WifiManager
import android.webkit.WebView
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File

@TauriPlugin
class ServerPlugin(activity: Activity) : Plugin(activity) {
    private val context: Context = activity.applicationContext
    private var multicastLock: WifiManager.MulticastLock? = null

    /** The webview exists, before its first page: let the pages reach the media controls. */
    override fun load(webView: WebView) {
        super.load(webView)
        MediaBridge.attach(webView)
        Splash.cover(webView)
        CastFinder.start(context)
        // Android drops incoming mDNS multicast packets unless a MulticastLock is held.
        runCatching {
            val wifi = context.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val lock = wifi?.createMulticastLock("melodelli-mdns")
            lock?.setReferenceCounted(false)
            lock?.acquire()
            multicastLock = lock
        }
    }

    /** The folder of the library, and the folder of the UI. */
    @Command
    fun folders(invoke: Invoke) = answer(invoke) {
        val answer = JSObject()
        answer.put("data", File(context.filesDir, "looptone/data").absolutePath)
        answer.put("ui", File(unpack(), "ui").absolutePath)
        answer
    }

    /** How to start yt-dlp, once it is unpacked and updated. */
    @Command
    fun ytDlp(invoke: Invoke) = answer(invoke) { YtDlp.prepare(context) }

    /** Resolve a YouTube stream URL using NewPipeExtractor (Android third fallback). */
    @Command
    fun newPipeStream(invoke: Invoke) = answer(invoke) {
        val args = invoke.parseArgs(NewPipeArgs::class.java)
        val id = args.id ?: throw IllegalArgumentException("missing id")
        NewPipeResolver.resolve(id, args.kind ?: "audio")
    }

    /** List Chromecast / Cast devices found via Android NsdManager. */
    @Command
    fun castDevices(invoke: Invoke) = answer(invoke) {
        CastFinder.start(context)
        CastFinder.list()
    }

    /** Check GitHub Releases for a newer Android APK. */
    @Command
    fun checkUpdate(invoke: Invoke) = answer(invoke) { AndroidUpdater.check(context) }

    /** Download and SHA-256-verify the update APK. */
    @Command
    fun downloadUpdate(invoke: Invoke) = answer(invoke) {
        val args = invoke.parseArgs(UpdateDownloadArgs::class.java)
        val url = args.downloadUrl ?: throw IllegalArgumentException("missing downloadUrl")
        val ver = args.version ?: throw IllegalArgumentException("missing version")
        AndroidUpdater.download(context, url, ver, args.sha256)
    }

    /** Return live APK download progress. */
    @Command
    fun updateProgress(invoke: Invoke) = answer(invoke) { AndroidUpdater.progress() }

    /** Launch the Android package installer for the downloaded APK. */
    @Command
    fun installUpdate(invoke: Invoke) = answer(invoke) {
        val args = invoke.parseArgs(UpdateInstallArgs::class.java)
        val ver = args.version ?: throw IllegalArgumentException("missing version")
        AndroidUpdater.install(context, ver)
    }

    /** Answer with what `find` finds, on a thread of its own: commands run on the app's main one. */
    private fun answer(invoke: Invoke, find: () -> JSObject) {
        Thread {
            try {
                invoke.resolve(find())
            } catch (e: Throwable) {
                e.printStackTrace()
                invoke.reject(e.toString())
            }
        }.start()
    }

    /**
     * Copy the UI build from the APK's assets (`looptone/`) to files the server can read. Only when
     * the app was installed or updated since the last copy.
     */
    private fun unpack(): File {
        val into = File(context.filesDir, "looptone/app")
        val installed = installed(context).toString()
        val stamp = File(into, ".installed")
        if (stamp.isFile && stamp.readText() == installed) return into
        into.deleteRecursively()
        copyAssets("looptone", into)
        stamp.writeText(installed)
        return into
    }

    private fun copyAssets(path: String, into: File) {
        val children = context.assets.list(path).orEmpty()
        if (children.isEmpty()) {
            into.parentFile?.mkdirs()
            context.assets.open(path).use { input -> into.outputStream().use { input.copyTo(it) } }
            return
        }
        into.mkdirs()
        for (child in children) copyAssets("$path/$child", File(into, child))
    }
}

@InvokeArg
class NewPipeArgs {
    var id: String? = null
    var kind: String? = null
}

@InvokeArg
class UpdateDownloadArgs {
    var downloadUrl: String? = null
    var version: String? = null
    var sha256: String? = null
}

@InvokeArg
class UpdateInstallArgs {
    var version: String? = null
}

/** When the app was installed or last updated. */
fun installed(context: Context): Long =
    context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
