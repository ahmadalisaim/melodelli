// Android Auto uses a standard media browser, not a second audio player. This facade is
// deliberately limited to local files from the live application's own indexed library.
package app.looptone

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.support.v4.media.MediaBrowserCompat
import android.support.v4.media.MediaDescriptionCompat
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.media.MediaBrowserServiceCompat
import org.json.JSONArray
import org.json.JSONObject

class CarBrowserService : MediaBrowserServiceCompat() {
    private data class LocalTrack(val id: String, val title: String, val artist: String)
    private data class Snapshot(
        val ready: Boolean = false,
        val localQueue: Boolean = false,
        val id: String = "",
        val title: String = "",
        val artist: String = "",
        val durationMs: Long = 0,
        val positionMs: Long = 0,
        val playing: Boolean = false,
    )

    companion object {
        private const val ROOT = "car"
        private const val LOCAL = "car-local"
        private const val PAGE_SIZE = 50
        private const val GROUP_SIZE = PAGE_SIZE * PAGE_SIZE
        private val localId = Regex("^local:[0-9a-f]{16}$")
        private val googleClients = setOf(
            "com.google.android.projection.gearhead",
            "com.google.android.googlequicksearchbox",
        )

        @Volatile private var tracks: List<LocalTrack> = emptyList()
        @Volatile private var now = Snapshot()
        private var browser: CarBrowserService? = null

        // Data stays in memory; no music files, artwork URLs, or account details leave the app.
        fun reset() {
            tracks = emptyList()
            now = Snapshot()
            browser?.update()
            browser?.notifyChildrenChanged(LOCAL)
        }

        fun catalog(json: String) {
            if (browser?.acceptedBrowser != true || !now.ready) return
            val parsed = runCatching {
                val rows = JSONArray(json)
                (0 until rows.length()).mapNotNull { i ->
                    val row = rows.optJSONObject(i) ?: return@mapNotNull null
                    val id = row.optString("id")
                    if (!localId.matches(id)) return@mapNotNull null
                    LocalTrack(id, row.optString("title").take(256), row.optString("artist").take(256))
                }.distinctBy { it.id }
            }.getOrDefault(emptyList())
            if (tracks == parsed) return
            tracks = parsed
            browser?.notifyChildrenChanged(LOCAL)
        }

        fun state(json: String) {
            val wasReady = now.ready
            now = runCatching {
                val row = JSONObject(json)
                val ready = row.optBoolean("ready")
                val id = row.optString("id")
                val local = ready && row.optBoolean("localQueue") && localId.matches(id)
                Snapshot(
                    ready, local, if (local) id else "",
                    if (local) row.optString("title").take(256) else "",
                    if (local) row.optString("artist").take(256) else "",
                    if (local) row.optLong("durationMs").coerceAtLeast(0) else 0,
                    if (local) row.optLong("positionMs").coerceAtLeast(0) else 0,
                    local && row.optBoolean("playing"),
                )
            }.getOrDefault(Snapshot())
            browser?.update()
            if (!wasReady && now.ready && browser?.acceptedBrowser == true) MediaBridge.refreshCarCatalog()
            if (!now.ready) browser?.notifyChildrenChanged(LOCAL)
        }

        /** Browser API has no reliable per-head-unit connection signal. Never infer one. */
        fun status(): String = JSONObject()
            .put("available", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
            .put("connected", JSONObject.NULL)
            .put("ready", now.ready)
            .put("localTracks", tracks.size)
            .toString()
    }

    private lateinit var session: MediaSessionCompat
    private var acceptedBrowser = false

    override fun onCreate() {
        super.onCreate()
        browser = this
        session = MediaSessionCompat(this, "Melodelli Car").apply {
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlayFromMediaId(mediaId: String?, extras: Bundle?) {
                    if (mediaId != null && authorisedController() && now.ready &&
                        localId.matches(mediaId) && tracks.any { it.id == mediaId })
                        MediaBridge.carCommand("select", mediaId)
                }

                override fun onPlayFromSearch(query: String?, extras: Bundle?) {
                    if (!authorisedController() || !now.ready || query.isNullOrBlank()) return
                    val matches = tracks.filter { it.title.equals(query.trim(), ignoreCase = true) }
                    if (matches.size == 1) MediaBridge.carCommand("select", matches[0].id)
                }

                override fun onPlay() = transport("play")
                override fun onPause() = transport("pause")
                override fun onSkipToNext() = transport("next")
                override fun onSkipToPrevious() = transport("previous")
                override fun onSeekTo(pos: Long) {
                    if (pos >= 0 && pos <= now.durationMs) transport("seek", pos.toString())
                }
                override fun onStop() = transport("pause")
            })
        }
        sessionToken = session.sessionToken
        update()
    }

    // Validate the actual UID and known signing authority, not a claimed package name alone.
    // Android Auto's Google-signed client and the OS are allowed; unknown apps fail closed.
    private fun allowed(name: String, uid: Int): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false
        if (name !in (packageManager.getPackagesForUid(uid) ?: emptyArray())) return false
        if (uid == Process.myUid() || uid == Process.SYSTEM_UID) return true
        if (packageManager.checkSignatures("android", name) == PackageManager.SIGNATURE_MATCH) return true
        if (name !in googleClients) return false
        // Do not trust a sideloaded package merely because it calls itself Play Services.
        val gms = runCatching { packageManager.getApplicationInfo("com.google.android.gms", 0) }.getOrNull()
            ?: return false
        val systemFlags = ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP
        return (gms.flags and systemFlags) != 0 &&
            packageManager.checkSignatures("com.google.android.gms", name) == PackageManager.SIGNATURE_MATCH
    }

    private fun authorisedController(): Boolean {
        val caller = session.currentControllerInfo
        return acceptedBrowser && allowed(caller.packageName, caller.uid)
    }

    private fun transport(action: String, value: String = "") {
        if (authorisedController() && now.localQueue) MediaBridge.carCommand(action, value)
    }

    override fun onGetRoot(clientPackageName: String, clientUid: Int, rootHints: Bundle?): BrowserRoot? {
        if (!allowed(clientPackageName, clientUid)) return null
        acceptedBrowser = true
        if (now.ready) MediaBridge.refreshCarCatalog()
        update()
        return BrowserRoot(ROOT, null)
    }

    override fun onLoadChildren(parentId: String, result: Result<List<MediaBrowserCompat.MediaItem>>) {
        val snapshot = tracks
        val children = when {
            parentId == ROOT -> listOf(item(LOCAL, "Local files", "", false))
            parentId == LOCAL && !now.ready -> emptyList()
            parentId == LOCAL && snapshot.size <= PAGE_SIZE -> snapshot.map(::trackItem)
            parentId == LOCAL && snapshot.size > GROUP_SIZE ->
                (0 until (snapshot.size + GROUP_SIZE - 1) / GROUP_SIZE).map { group ->
                    item("$LOCAL/group/$group",
                        "Songs ${group * GROUP_SIZE + 1}–${minOf(snapshot.size, (group + 1) * GROUP_SIZE)}", "", false)
                }
            parentId == LOCAL -> pageItems(snapshot.size, 0, (snapshot.size + PAGE_SIZE - 1) / PAGE_SIZE)
            parentId.startsWith("$LOCAL/group/") && now.ready -> {
                val group = parentId.removePrefix("$LOCAL/group/").toIntOrNull()
                if (group == null || group < 0 || group >= (snapshot.size + GROUP_SIZE - 1) / GROUP_SIZE)
                    emptyList()
                else pageItems(snapshot.size, group * PAGE_SIZE,
                    minOf((group + 1) * PAGE_SIZE, (snapshot.size + PAGE_SIZE - 1) / PAGE_SIZE))
            }
            parentId.startsWith("$LOCAL/") && now.ready -> {
                val page = parentId.removePrefix("$LOCAL/").toIntOrNull()
                if (page == null || page < 0 || page >= (snapshot.size + PAGE_SIZE - 1) / PAGE_SIZE)
                    emptyList()
                else snapshot.drop(page * PAGE_SIZE).take(PAGE_SIZE).map(::trackItem)
            }
            else -> emptyList()
        }
        result.sendResult(children)
    }

    private fun pageItems(size: Int, first: Int, end: Int) = (first until end).map { page ->
        item("$LOCAL/$page", "Songs ${page * PAGE_SIZE + 1}–${minOf(size, (page + 1) * PAGE_SIZE)}", "", false)
    }

    private fun trackItem(t: LocalTrack) = item(t.id, t.title, t.artist, true)

    private fun item(id: String, title: String, subtitle: String, playable: Boolean) =
        MediaBrowserCompat.MediaItem(
            MediaDescriptionCompat.Builder().setMediaId(id).setTitle(title).setSubtitle(subtitle).build(),
            if (playable) MediaBrowserCompat.MediaItem.FLAG_PLAYABLE else MediaBrowserCompat.MediaItem.FLAG_BROWSABLE,
        )

    /** Reflect real local playback only. An unavailable WebView has no controls or phantom metadata. */
    private fun update() {
        val s = now
        val selectable = PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID or PlaybackStateCompat.ACTION_PLAY_FROM_SEARCH
        val controls = PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or
            PlaybackStateCompat.ACTION_PLAY_PAUSE or PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
            PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or PlaybackStateCompat.ACTION_SEEK_TO or
            PlaybackStateCompat.ACTION_STOP
        session.setMetadata(if (!s.localQueue) null else MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_MEDIA_ID, s.id)
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, s.title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, s.artist)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, s.durationMs)
            .build())
        val state = when {
            !s.ready -> PlaybackStateCompat.STATE_ERROR
            !s.localQueue -> PlaybackStateCompat.STATE_NONE
            s.playing -> PlaybackStateCompat.STATE_PLAYING
            else -> PlaybackStateCompat.STATE_PAUSED
        }
        session.setPlaybackState(PlaybackStateCompat.Builder()
            .setActions(if (!s.ready) 0L else selectable or (if (s.localQueue) controls else 0L))
            .setState(state, if (s.localQueue) s.positionMs else PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN,
                if (s.playing) 1f else 0f)
            .apply {
                if (!s.ready) setErrorMessage("Open Melodelli on your phone before browsing local files.")
            }
            .build())
        // Keep the existing phone notification as the only globally active audio session.
        // The car browser owns this separate token solely for its explicit local transport.
        session.isActive = false
    }

    override fun onUnbind(intent: Intent?): Boolean {
        acceptedBrowser = false
        tracks = emptyList()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        if (browser === this) browser = null
        session.release()
        super.onDestroy()
    }
}
