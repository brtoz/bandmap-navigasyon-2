package com.bandmap.poc

import android.content.Context
import com.xiaomi.xms.wearable.Wearable
import com.xiaomi.xms.wearable.auth.Permission
import com.xiaomi.xms.wearable.message.OnMessageReceivedListener
import com.xiaomi.xms.wearable.node.Node
import com.xiaomi.xms.wearable.service.OnServiceConnectionListener

/**
 * Thin wrapper over Xiaomi's xms-wearable SDK (v1.4): phone app <-> Mi Fitness <-> band app.
 * The seed of the full app's BandConnectionManager. Every call reports through [log]; nothing
 * here is retried silently, so the PoC shows exactly which step fails on a real device.
 */
class BandLink(context: Context, private val log: (String) -> Unit) {
    private val app = context.applicationContext
    private val nodeApi = Wearable.getNodeApi(app)
    private val authApi = Wearable.getAuthApi(app)
    private val messageApi = Wearable.getMessageApi(app)
    private val serviceApi = Wearable.getServiceApi(app)

    var node: Node? = null
        private set
    private var listening = false

    private val serviceListener = object : OnServiceConnectionListener {
        override fun onServiceConnected() = log("Mi Fitness service: connected")
        override fun onServiceDisconnected() {
            listening = false
            log("Mi Fitness service: disconnected")
        }
    }

    private val messageListener = OnMessageReceivedListener { _, bytes ->
        log("band -> phone: " + String(bytes, Charsets.UTF_8))
    }

    fun start() = serviceApi.registerServiceConnectionListener(serviceListener)

    fun stop() {
        serviceApi.unregisterServiceConnectionListener(serviceListener)
        node?.let { messageApi.removeListener(it.id) }
        listening = false
    }

    /** Step 1: find the band, request permission, check the band app, register the listener. */
    fun connect(onReady: () -> Unit = {}) {
        nodeApi.connectedNodes
            .addOnSuccessListener { nodes ->
                val n = nodes.firstOrNull()
                if (n == null) {
                    log("No connected band reported by Mi Fitness")
                    return@addOnSuccessListener
                }
                node = n
                log("Band: ${n.name} (node ${n.id})")
                requestPermission(n, onReady)
            }
            .addOnFailureListener { log("getConnectedNodes failed: ${describe(it)}") }
    }

    private fun requestPermission(n: Node, onReady: () -> Unit) {
        authApi.requestPermission(n.id, Permission.DEVICE_MANAGER)
            .addOnSuccessListener { granted ->
                log("Permission granted: " + granted.joinToString { it.name })
                checkInstalled(n, onReady)
            }
            .addOnFailureListener { log("requestPermission failed: ${describe(it)}") }
    }

    private fun checkInstalled(n: Node, onReady: () -> Unit) {
        nodeApi.isWearAppInstalled(n.id)
            .addOnSuccessListener { installed ->
                log("Band app installed: $installed")
                listen(n)
                onReady()
            }
            .addOnFailureListener { log("isWearAppInstalled failed: ${describe(it)}") }
    }

    /** Re-registering is needed after Mi Fitness restarts; remove first, adding twice throws. */
    private fun listen(n: Node) {
        val add = {
            messageApi.addListener(n.id, messageListener)
                .addOnSuccessListener { listening = true; log("Listening for band messages") }
                .addOnFailureListener { log("addListener failed: ${describe(it)}") }
        }
        if (listening) {
            messageApi.removeListener(n.id)
                .addOnSuccessListener { add() }
                .addOnFailureListener { add() }
        } else {
            add()
        }
    }

    fun launchBandApp() {
        val n = node ?: return log("Connect first")
        nodeApi.launchWearApp(n.id, "/")
            .addOnSuccessListener { log("Band app launch requested") }
            .addOnFailureListener { log("launchWearApp failed: ${describe(it)}") }
    }

    fun send(message: NavMessage) {
        val n = node ?: return log("Connect first")
        val bytes = message.toBytes()
        val sentAt = System.currentTimeMillis()
        messageApi.sendMessage(n.id, bytes)
            .addOnSuccessListener {
                log("phone -> band #${message.seq} ${message.maneuver} ${message.distanceMeters} m " +
                    "(${bytes.size} B, ${System.currentTimeMillis() - sentAt} ms)")
            }
            .addOnFailureListener { log("send #${message.seq} failed: ${describe(it)}") }
    }

    private fun describe(e: Exception) = "${e.javaClass.simpleName}: ${e.message}"
}
