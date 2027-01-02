package app.looptone

import android.app.Service
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.IBinder

/** Unconfigured build: no Firebase dependency, token acquisition or network. */
class AnnouncementMessagingService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null
}
object AnnouncementNative {
    fun configured(context: Context): Boolean = false
    fun permission(activity: Activity): String = "unsupported"
    fun requestPermission(activity: Activity): String = "unsupported"
    fun token(context: Context, complete: (String?) -> Unit) = complete(null)
    fun deleteToken(context: Context, complete: (Boolean) -> Unit) = complete(true)
    fun localConsent(context: Context, enabled: Boolean, updates: Boolean, news: Boolean, service: Boolean): Boolean = !enabled
    fun consumeInboxTap(activity: Activity): Boolean = false
}