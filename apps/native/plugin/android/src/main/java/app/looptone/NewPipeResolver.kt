// Lightweight NewPipeExtractor YouTube stream resolver for Android (uses Android's built-in ART runtime).
package app.looptone

import app.tauri.plugin.JSObject
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Request
import org.schabi.newpipe.extractor.downloader.Response
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException
import org.schabi.newpipe.extractor.stream.AudioTrackType
import org.schabi.newpipe.extractor.stream.DeliveryMethod
import org.schabi.newpipe.extractor.stream.StreamInfo
import java.io.BufferedInputStream
import java.net.HttpURLConnection
import java.net.URL

object NewPipeResolver {
    private const val USER_AGENT =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"

    @Volatile
    private var initialized = false

    private object HttpDownloader : Downloader() {
        override fun execute(request: Request): Response {
            val conn = (URL(request.url()).openConnection() as HttpURLConnection).apply {
                requestMethod = request.httpMethod()
                connectTimeout = 10_000
                readTimeout = 15_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", USER_AGENT)
                for ((key, values) in request.headers()) {
                    for (value in values) addRequestProperty(key, value)
                }
                val body = request.dataToSend()
                if (body != null) {
                    doOutput = true
                    outputStream.use { it.write(body) }
                }
            }
            val code = conn.responseCode
            if (code == 429) throw ReCaptchaException("Too many requests", request.url())
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.let { BufferedInputStream(it).bufferedReader().use { r -> r.readText() } } ?: ""
            val headers = conn.headerFields.filterKeys { it != null }.mapValues { it.value }
            val latestUrl = conn.url?.toString() ?: request.url()
            return Response(code, conn.responseMessage ?: "", headers, text, latestUrl)
        }
    }

    @Synchronized
    private fun ensureInit() {
        if (!initialized) {
            NewPipe.init(HttpDownloader)
            initialized = true
        }
    }

    /** Resolve a direct playable audio or video stream URL for a YouTube video id. */
    fun resolve(videoId: String, kind: String): JSObject {
        ensureInit()
        val info = StreamInfo.getInfo(ServiceList.YouTube, "https://www.youtube.com/watch?v=$videoId")
        val url = if (kind == "video") {
            info.videoOnlyStreams.orEmpty()
                .filter { it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP && it.height in 100..720 }
                .maxByOrNull { it.height }
                ?.content
        } else {
            info.audioStreams
                .filter {
                    it.isUrl &&
                        it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP &&
                        it.audioTrackType != AudioTrackType.DUBBED
                }
                .maxByOrNull {
                    val mult = if (it.codec.orEmpty().contains("opus")) 1.25 else 1.0
                    (it.bitrate.coerceAtLeast(0)) * mult
                }
                ?.content
                ?: info.hlsUrl?.takeIf { it.isNotEmpty() }
        } ?: throw IllegalStateException("NewPipeExtractor found no playable stream for $videoId")

        return JSObject().apply {
            put("url", url)
        }
    }
}
