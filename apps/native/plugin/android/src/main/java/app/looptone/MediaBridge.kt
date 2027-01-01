// Between the page's player and Android's media controls. The page tells Android what plays
// (window.LooptoneAndroid.update); the notification and lock screen buttons, and unplugged
// headphones, reach the page's player through window.looptoneMedia (apps/ui/src/player/androidMedia.ts).
// The page also says when it shows, which ends the splash screen (Splash.kt).
package app.looptone

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject

object MediaBridge {
    private val main = Handler(Looper.getMainLooper())
    private var webView: WebView? = null
    private var context: Context? = null

    /** Called once the app's webview exists: from then on its pages can reach Android. */
    fun attach(view: WebView) {
        webView = view
        context = view.context.applicationContext
        CarBrowserService.reset()
        view.addJavascriptInterface(PageSide(view), "LooptoneAndroid")
        view.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) {
                if (webView === view) view.evaluateJavascript("window.looptoneCarReport?.()", null)
            }
            override fun onViewDetachedFromWindow(v: View) {
                if (webView === view) CarBrowserService.reset()
            }
        })
    }

    /** Hand a button press to the page's player: play, pause, next or previous. */
    fun send(action: String) {
        val quoted = JSONObject.quote(action)
        main.post { webView?.evaluateJavascript("window.looptoneMedia?.($quoted)", null) }
    }

    /** No generic player actions are passed from the exported car browser. */
    fun refreshCarCatalog() {
        main.post {
            val view = webView
            if (view?.isAttachedToWindow == true)
                view.evaluateJavascript("window.looptoneCarRefresh?.()", null)
            else CarBrowserService.reset()
        }
    }

    fun carCommand(action: String, value: String = "") {
        main.post {
            val view = webView
            if (view?.isAttachedToWindow != true) {
                CarBrowserService.reset()
                return@post
            }
            view.evaluateJavascript(
                "window.looptoneCarCommand?.(${JSONObject.quote(action)},${JSONObject.quote(value)})",
                null,
            )
        }
    }

    /** What the page calls. Its methods run on a background thread of the webview's. */
    private class PageSide(private val source: WebView) {
        @JavascriptInterface
        fun carCatalog(json: String) {
            main.post { if (webView === source && source.isAttachedToWindow) CarBrowserService.catalog(json) }
        }

        @JavascriptInterface
        fun carState(json: String) {
            main.post { if (webView === source && source.isAttachedToWindow) CarBrowserService.state(json) }
        }

        @JavascriptInterface
        fun carStatus(): String = CarBrowserService.status()

        /** The page's first screen is there: the splash screen may go. */
        @JavascriptInterface
        fun shown() {
            main.post { Splash.end() }
        }

        @JavascriptInterface
        fun update(json: String) {
            val state = JSONObject(json)
            val context = context ?: return
            main.post {
                if (!state.optBoolean("hasTrack")) {
                    PlaybackService.stop(context)
                    return@post
                }
                PlaybackService.show(
                    context,
                    NowPlaying(
                        title = state.optString("title"),
                        artist = state.optString("artist"),
                        artworkUrl = state.optString("artworkUrl"),
                        playing = state.optBoolean("playing"),
                    ),
                )
            }
        }
    }
}
