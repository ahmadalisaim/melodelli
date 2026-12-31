// In-app GitHub Releases APK updater for Android: checks latest release, downloads with live
// progress & SHA-256 verification, and launches the system package installer via FileProvider.
package app.looptone

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.plugin.JSObject
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

class UpdateFileProvider : FileProvider()

object AndroidUpdater {
    private const val LATEST_API = "https://api.github.com/repos/ahmadalisaim/melodelli/releases/latest"
    private const val RELEASE_PREFIX = "https://github.com/ahmadalisaim/melodelli/releases/"
    private const val USER_AGENT = "Melodelli-Android-Updater"

    @Volatile private var state = "idle"
    @Volatile private var version = ""
    @Volatile private var downloaded = 0L
    @Volatile private var total = 0L
    @Volatile private var speedBps = 0L
    @Volatile private var etaS = 0L
    @Volatile private var verified = false
    @Volatile private var error: String? = null

    fun progress(): JSObject = JSObject().apply {
        put("state", state)
        put("version", version)
        put("downloaded", downloaded)
        put("total", total)
        put("speedBps", speedBps)
        put("etaS", etaS)
        put("verified", verified)
        if (error != null) put("error", error) else put("error", JSONObject.NULL)
    }

    private fun parseSemver(v: String): List<Int> =
        v.trim().removePrefix("v").split('.').map { part ->
            part.takeWhile { it.isDigit() }.toIntOrNull() ?: 0
        }

    private fun isNewer(remote: String, local: String): Boolean {
        val r = parseSemver(remote)
        val l = parseSemver(local)
        val len = maxOf(r.size, l.size, 3)
        for (i in 0 until len) {
            val rv = r.getOrElse(i) { 0 }
            val lv = l.getOrElse(i) { 0 }
            if (rv != lv) return rv > lv
        }
        return false
    }

    private fun apkFile(context: Context, ver: String): File {
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        val safe = ver.replace(Regex("[^0-9A-Za-z._-]"), "")
        return File(dir, "Melodelli-$safe.apk")
    }

    fun check(context: Context): JSObject {
        val current = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "0.0.0"
        val conn = (URL(LATEST_API).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 15_000
            setRequestProperty("User-Agent", USER_AGENT)
            setRequestProperty("Accept", "application/vnd.github+json")
        }
        val code = conn.responseCode
        if (code == 404) return JSObject().apply { put("none", true) }
        if (code !in 200..299) throw IllegalStateException("GitHub answered $code")
        val body = conn.inputStream.bufferedReader().use { it.readText() }
        val json = JSONObject(body)
        val tag = json.optString("tag_name", "")
        val remoteVer = tag.removePrefix("v").trim()
        if (remoteVer.isEmpty() || !isNewer(remoteVer, current)) {
            return JSObject().apply { put("none", true) }
        }
        val assets = json.optJSONArray("assets") ?: return JSObject().apply { put("none", true) }
        var picked: JSONObject? = null
        for (i in 0 until assets.length()) {
            val a = assets.getJSONObject(i)
            val name = a.optString("name", "")
            if (name.endsWith(".apk", ignoreCase = true)) {
                picked = a
                break
            }
        }
        val asset = picked ?: return JSObject().apply { put("none", true) }
        val digestRaw = asset.optString("digest", "")
        val sha256 = if (digestRaw.startsWith("sha256:")) digestRaw.removePrefix("sha256:").trim().lowercase() else ""
        return JSObject().apply {
            put("none", false)
            put("version", remoteVer)
            put("notes", json.optString("body", ""))
            put("downloadUrl", asset.optString("browser_download_url", ""))
            put("assetName", asset.optString("name", ""))
            if (sha256.isNotEmpty()) put("sha256", sha256) else put("sha256", JSONObject.NULL)
            put("size", asset.optLong("size", 0L))
        }
    }

    private fun sha256File(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(16 * 1024)
        FileInputStream(file).use { input ->
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    fun download(context: Context, downloadUrl: String, ver: String, expectedSha256: String?): JSObject {
        if (!downloadUrl.startsWith(RELEASE_PREFIX)) {
            throw IllegalArgumentException("Refusing unexpected update URL")
        }
        val finalFile = apkFile(context, ver)
        val partFile = File(finalFile.parentFile, "${finalFile.name}.part")
        state = "downloading"
        version = ver
        downloaded = 0L
        total = 0L
        speedBps = 0L
        etaS = 0L
        verified = false
        error = null

        try {
            if (finalFile.isFile) {
                val ok = expectedSha256.isNullOrBlank() || sha256File(finalFile) == expectedSha256.lowercase()
                if (ok) {
                    val sz = finalFile.length()
                    downloaded = sz
                    total = sz
                    verified = !expectedSha256.isNullOrBlank()
                    state = "ready"
                    return progress()
                }
                finalFile.delete()
            }

            val conn = (URL(downloadUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 15_000
                readTimeout = 30_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", USER_AGENT)
            }
            val code = conn.responseCode
            if (code !in 200..299) throw IllegalStateException("Download answered $code")
            total = conn.contentLengthLong.coerceAtLeast(0L)
            val started = System.nanoTime()
            val buf = ByteArray(16 * 1024)
            conn.inputStream.use { input ->
                FileOutputStream(partFile).use { output ->
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        output.write(buf, 0, n)
                        downloaded += n
                        val elapsedSec = ((System.nanoTime() - started) / 1e9).coerceAtLeast(0.05)
                        speedBps = (downloaded / elapsedSec).toLong()
                        val remaining = (total - downloaded).coerceAtLeast(0L)
                        etaS = if (speedBps > 0 && total > 0) (remaining + speedBps - 1) / speedBps else 0L
                    }
                }
            }

            if (!expectedSha256.isNullOrBlank()) {
                state = "verifying"
                val actual = sha256File(partFile)
                if (actual != expectedSha256.trim().lowercase()) {
                    partFile.delete()
                    throw IllegalStateException("SHA-256 verification failed")
                }
                verified = true
            }
            if (finalFile.exists()) finalFile.delete()
            if (!partFile.renameTo(finalFile)) {
                partFile.copyTo(finalFile, overwrite = true)
                partFile.delete()
            }
            state = "ready"
            return progress()
        } catch (e: Throwable) {
            state = "error"
            error = e.message ?: e.toString()
            throw e
        }
    }

    fun install(context: Context, ver: String): JSObject {
        val file = apkFile(context, ver)
        if (!file.isFile) throw IllegalStateException("Update APK not found. Please download again.")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}"),
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(settingsIntent)
            throw IllegalStateException("Allow installing updates for Melodelli, then tap Install again.")
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.updater.fileprovider", file)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return JSObject().apply { put("started", true) }
    }
}
