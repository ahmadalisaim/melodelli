// Uses Android's built-in NsdManager (_googlecast._tcp) to discover Cast devices reliably
// without conflicting with Android's system mDNS daemon on port 5353.
package app.looptone

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Handler
import android.os.Looper
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import java.util.concurrent.ConcurrentHashMap

object CastFinder {
    private const val SERVICE = "_googlecast._tcp"
    private val main = Handler(Looper.getMainLooper())
    private val found = ConcurrentHashMap<String, JSObject>()
    private val queue = ArrayDeque<NsdServiceInfo>()
    private var resolving = false
    private var started = false
    private var nsd: NsdManager? = null
    private var listener: NsdManager.DiscoveryListener? = null

    fun start(context: Context) {
        if (started) return
        val mgr = context.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return
        nsd = mgr
        started = true
        val ear = object : NsdManager.DiscoveryListener {
            override fun onServiceFound(info: NsdServiceInfo) {
                main.post {
                    queue.addLast(info)
                    resolveNext()
                }
            }
            override fun onServiceLost(info: NsdServiceInfo) {
                found.remove(info.serviceName)
            }
            override fun onDiscoveryStarted(serviceType: String) {}
            override fun onDiscoveryStopped(serviceType: String) { started = false }
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                started = false
            }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
        }
        listener = ear
        runCatching {
            mgr.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, ear)
        }.onFailure {
            started = false
        }
    }

    private fun resolveNext() {
        if (resolving) return
        val next = queue.removeFirstOrNull() ?: return
        val mgr = nsd ?: return
        resolving = true
        @Suppress("DEPRECATION")
        runCatching {
            mgr.resolveService(next, object : NsdManager.ResolveListener {
                override fun onServiceResolved(info: NsdServiceInfo) {
                    main.post {
                        resolving = false
                        record(info)
                        resolveNext()
                    }
                }
                override fun onResolveFailed(info: NsdServiceInfo?, errorCode: Int) {
                    main.post {
                        resolving = false
                        resolveNext()
                    }
                }
            })
        }.onFailure {
            resolving = false
            resolveNext()
        }
    }

    private fun record(info: NsdServiceInfo) {
        @Suppress("DEPRECATION")
        val host = info.host?.hostAddress ?: return
        val attrs = info.attributes.mapValues { (_, v) -> v?.decodeToString().orEmpty() }
        val id = attrs["id"]?.ifBlank { null } ?: info.serviceName
        val name = attrs["fn"]?.ifBlank { null }
            ?: info.serviceName.substringBeforeLast('-').ifBlank { info.serviceName }
        val model = attrs["md"].orEmpty()
        val obj = JSObject()
        obj.put("id", id)
        obj.put("name", name)
        obj.put("model", model)
        obj.put("address", host)
        obj.put("port", info.port)
        obj.put("screen", true)
        android.util.Log.d("MelodelliCast", "found $name ($model) at $host:${info.port}")
        found[id] = obj
    }

    fun list(waitMs: Long = 1800L): JSObject {
        if (found.isEmpty() && waitMs > 0L) {
            val deadline = System.currentTimeMillis() + waitMs
            while (found.isEmpty() && System.currentTimeMillis() < deadline) {
                runCatching { Thread.sleep(120L) }
            }
        }
        val arr = JSArray()
        found.values
            .sortedBy { it.getString("name")?.lowercase().orEmpty() }
            .forEach { arr.put(it) }
        val res = JSObject()
        res.put("devices", arr)
        return res
    }
}
