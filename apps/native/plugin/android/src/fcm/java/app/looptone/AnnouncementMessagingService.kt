package app.looptone

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject

/** Optional FCM build. No token request on startup; refresh never uploads a token by itself. */
object AnnouncementNative {
    private const val PREFS = "melodelli_announcement_consent_v1"
    private const val INBOX_TAP = "melodelli_announcement_inbox"
    private val ID = Regex("^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$")
    private val UNSAFE = Regex("[<>]|://|www\\.|mailto:|javascript:|data:", RegexOption.IGNORE_CASE)
    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    fun configured(context: Context): Boolean =
        FirebaseApp.getApps(context).isNotEmpty() &&
          context.packageManager.getPackageInfo("com.google.android.gms", 0) != null
    fun permission(activity: Activity): String = try {
        if (!configured(activity)) "unsupported"
        else if (NotificationManagerCompat.from(activity).areNotificationsEnabled() &&
            (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)) "granted"
        else if (Build.VERSION.SDK_INT >= 33 && !prefs(activity).getBoolean("asked", false)) "default"
        else "denied"
    } catch (_: Throwable) { "unsupported" }
    /** Explicit gesture only; caller rechecks permission after user response. */
    fun requestPermission(activity: Activity): String {
        if (permission(activity) != "default") return permission(activity)
        prefs(activity).edit().putBoolean("asked", true).apply()
        activity.runOnUiThread { activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 8701) }
        return "default"
    }
    fun token(context: Context, complete: (String?) -> Unit) {
        try {
            if (!configured(context) || !NotificationManagerCompat.from(context).areNotificationsEnabled() ||
                (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)) { complete(null); return }
            FirebaseMessaging.getInstance().token.addOnCompleteListener { complete(if(it.isSuccessful) it.result else null) }
        } catch (_: Throwable) { complete(null) }
    }
    fun deleteToken(context: Context, complete: (Boolean) -> Unit) {
        try { FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener { complete(it.isSuccessful) } }
        catch (_: Throwable) { complete(false) }
    }
    @Synchronized fun localConsent(context: Context,enabled:Boolean,updates:Boolean,news:Boolean,service:Boolean): Boolean =
        prefs(context).edit().putBoolean("enabled",enabled).putBoolean("updates",updates).putBoolean("news",news).putBoolean("service",service).commit()
    @Synchronized fun rotated(context: Context) {
        // No raw token stored, logged or sent; opted-in frontend re-enrolls on next explicit foreground refresh.
        if (prefs(context).getBoolean("enabled",false)) prefs(context).edit().putBoolean("refresh",true).apply()
    }
    fun consumeInboxTap(activity: Activity): Boolean {
        val intent=activity.intent ?: return false
        val tapped=intent.getBooleanExtra(INBOX_TAP,false)
        intent.removeExtra(INBOX_TAP)
        return tapped
    }
    @Synchronized fun receive(context: Context, data: Map<String,String>) {
        val p=prefs(context);if(!p.getBoolean("enabled",false))return
        val id=data["announcement_id"]?:return
        val title=data["title"]?:return
        val body=data["body"]?:return
        val category=data["category"]?:return
        val expires=data["expires_at"]?.toLongOrNull()?:return
        val now=System.currentTimeMillis()
        if(!ID.matches(id)||title.isBlank()||title.length>100||body.isBlank()||body.length>1000||UNSAFE.containsMatchIn(title)||UNSAFE.containsMatchIn(body)||category !in setOf("updates","news","service")||!p.getBoolean(category,false)||expires<=now||expires>now+31L*86400000L)return
        if(!NotificationManagerCompat.from(context).areNotificationsEnabled()||
            (Build.VERSION.SDK_INT>=33&&ContextCompat.checkSelfPermission(context,Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED))return
        val seen=try{JSONObject(p.getString("seen","{}")?:"{}")}catch(_:Throwable){return}
        val remove=seen.keys().asSequence().filter{seen.optLong(it,0)<=now}.toList()
        remove.forEach{seen.remove(it)}
        if(seen.has(id)||seen.length()>=1000)return
        seen.put(id,expires)
        if(!p.edit().putString("seen",seen.toString()).commit())return
        val manager=context.getSystemService(NotificationManager::class.java)?:return
        val channel="melodelli_announcements"
        if(Build.VERSION.SDK_INT>=26)manager.createNotificationChannel(NotificationChannel(channel,"Melodelli announcements",NotificationManager.IMPORTANCE_DEFAULT))
        // Always open the app's own inbox. No external URL or arbitrary route from payload.
        val launch=context.packageManager.getLaunchIntentForPackage(context.packageName)?:return
        launch.putExtra(INBOX_TAP,true)
        val tap=PendingIntent.getActivity(context,id.hashCode(),launch,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        manager.notify("melodelli-announcement-"+id,0,NotificationCompat.Builder(context,channel)
            .setSmallIcon(R.drawable.ic_melodelli_notification).setContentTitle(title).setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body)).setAutoCancel(true).setContentIntent(tap).build())
    }
}
class AnnouncementMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) { try { AnnouncementNative.receive(applicationContext,message.data) } catch (_: Throwable) {} }
    override fun onNewToken(token: String) { AnnouncementNative.rotated(applicationContext) }
}