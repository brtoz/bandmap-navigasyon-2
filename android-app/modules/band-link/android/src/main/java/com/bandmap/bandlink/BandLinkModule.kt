package com.bandmap.bandlink

import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import com.xiaomi.xms.wearable.Wearable
import com.xiaomi.xms.wearable.auth.Permission
import com.xiaomi.xms.wearable.message.OnMessageReceivedListener
import com.xiaomi.xms.wearable.node.Node
import com.xiaomi.xms.wearable.service.OnServiceConnectionListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Phone app <-> Mi Fitness <-> band app, through Xiaomi's xms-wearable SDK (v1.4).
 *
 * Mi Fitness relays messages only between a phone app and a band app with the same package
 * name and signing certificate. Every failure is rejected with a code the JavaScript side maps
 * to a status; nothing is retried here.
 */
class BandLinkModule : Module() {
  private val appCtx: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  /** The context the SDK is currently bound through; null until `connect` has chosen an app. */
  private var companion: CompanionContext? = null

  private val context: Context
    get() = companion ?: appCtx

  private val mainHandler = Handler(Looper.getMainLooper())
  private var node: Node? = null

  /**
   * Device id typed in by the user. Mi Fitness lists a band only when its product definition
   * carries the "thirdparty_app" feature; its other calls take a device id and do not check that
   * feature, so a known id lets the app reach a band that is never listed.
   */
  private var manualId: String? = null
  private var listening = false
  private var serviceListenerRegistered = false

  private val serviceListener = object : OnServiceConnectionListener {
    override fun onServiceConnected() {
      sendEvent(EVENT_SERVICE, mapOf("connected" to true))
    }

    override fun onServiceDisconnected() {
      // Mi Fitness went away: the message listener is gone with it and must be added again.
      listening = false
      sendEvent(EVENT_SERVICE, mapOf("connected" to false))
    }
  }

  private val messageListener = OnMessageReceivedListener { _, bytes ->
    sendEvent(EVENT_MESSAGE, mapOf("data" to String(bytes, Charsets.UTF_8)))
  }

  override fun definition() = ModuleDefinition {
    Name("BandLink")

    Events(EVENT_MESSAGE, EVENT_SERVICE)

    /** Whether Mi Fitness (either package name) is installed. */
    Function("isCompanionInstalled") {
      COMPANION_PACKAGES.any { isInstalled(it) }
    }

    /**
     * Finds the band, asks for permission, checks the band app and registers the message
     * listener. Resolves { id, name, appInstalled }.
     */
    AsyncFunction("connect") { manualDeviceId: String?, promise: Promise ->
      manualId = manualDeviceId?.trim()?.takeIf { it.isNotEmpty() }
      if (COMPANION_PACKAGES.none { isInstalled(it) }) {
        promise.reject("NO_COMPANION", "Mi Fitness is not installed", null)
        return@AsyncFunction
      }
      val candidates = companionCandidates()
      if (candidates.isEmpty()) {
        promise.reject("NO_COMPANION", "No installed app offers the Xiaomi wearable service", null)
        return@AsyncFunction
      }
      tryCompanion(candidates, 0, mutableListOf(), promise)
    }

    AsyncFunction("launchBandApp") { promise: Promise ->
      val current = node
      if (current == null) {
        promise.reject("NOT_CONNECTED", "Connect first", null)
        return@AsyncFunction
      }
      Wearable.getNodeApi(context).launchWearApp(current.id, "/")
        .addOnSuccessListener { promise.resolve(true) }
        .addOnFailureListener { promise.reject("LAUNCH_FAILED", describe(it), it) }
    }

    /** Sends UTF-8 text (BandMap's JSON) to the band app. */
    AsyncFunction("send") { text: String, promise: Promise ->
      val current = node
      if (current == null) {
        promise.reject("NOT_CONNECTED", "Connect first", null)
        return@AsyncFunction
      }
      Wearable.getMessageApi(context).sendMessage(current.id, text.toByteArray(Charsets.UTF_8))
        .addOnSuccessListener { promise.resolve(true) }
        .addOnFailureListener { promise.reject("SEND_FAILED", describe(it), it) }
    }

    AsyncFunction("disconnect") { promise: Promise ->
      release()
      promise.resolve(true)
    }

    OnDestroy {
      release()
    }
  }

  /**
   * Companion apps that offer the SDK's service, the one that worked last time first, then in
   * the SDK's own order.
   */
  private fun companionCandidates(): List<String> {
    val pm = appCtx.packageManager
    val offering = COMPANION_PACKAGES.filter {
      pm.resolveService(Intent(CompanionContext.XMS_SERVICE_ACTION).setPackage(it), 0) != null
    }
    val last = prefs().getString(PREF_COMPANION, null)
    return if (last != null && last in offering) listOf(last) + (offering - last) else offering
  }

  private fun prefs() = appCtx.getSharedPreferences("bandmap-band-link", Context.MODE_PRIVATE)

  /** Binds the SDK to one companion app and looks for a band there; moves on when it has none. */
  private fun tryCompanion(candidates: List<String>, index: Int, tried: MutableList<String>, promise: Promise) {
    val pkg = candidates[index]
    val ctx = bindTo(pkg)
    Wearable.getServiceApi(ctx).registerServiceConnectionListener(serviceListener)
    serviceListenerRegistered = true
    findBand(ctx, 1, promise) { reason ->
      tried.add("$pkg: $reason")
      val manual = manualId
      if (index + 1 < candidates.size) {
        tryCompanion(candidates, index + 1, tried, promise)
      } else if (manual != null) {
        // Not listed: address the band by the id the user gave, through the last app tried.
        val unlisted = Node(manual, "Band")
        node = unlisted
        requestPermission(ctx, unlisted, promise)
      } else {
        promise.reject("NO_BAND", tried.joinToString("; "), null)
      }
    }
  }

  /**
   * Points the SDK at a companion app. The SDK keeps one static client for the process, so
   * switching apps means unbinding that client and clearing it; the next API call creates a new
   * one through the given context.
   */
  private fun bindTo(pkg: String): CompanionContext {
    companion?.takeIf { it.companionPackage == pkg }?.let { return it }
    resetSdkClient()
    listening = false
    serviceListenerRegistered = false
    node = null
    return CompanionContext(appCtx, pkg).also { companion = it }
  }

  private fun resetSdkClient() {
    try {
      val clientClass = Class.forName("com.xiaomi.xms.wearable.d")
      val holder = clientClass.getField("b")
      val client = holder.get(null) ?: return
      try {
        val boundContext = clientClass.getField("c").get(client) as Context
        val connection = clientClass.getField("i").get(client) as ServiceConnection
        boundContext.unbindService(connection)
      } catch (e: Exception) {
        // Not bound yet, or already unbound: nothing to release.
      }
      holder.set(null, null)
    } catch (e: Exception) {
      // The SDK's internals differ from version 1.4: keep the client it already has.
    }
  }

  /**
   * Asks the companion app for the connected band. Right after the service is bound it can
   * answer with an empty list although a band is connected, so an empty answer is asked again
   * a few times before `onNone` is called with the reason.
   */
  private fun findBand(ctx: Context, attempt: Int, promise: Promise, onNone: (String) -> Unit) {
    Wearable.getNodeApi(ctx).connectedNodes
      .addOnSuccessListener { nodes ->
        val found = nodes.firstOrNull()
        when {
          found != null -> {
            node = found
            prefs().edit().putString(PREF_COMPANION, (ctx as? CompanionContext)?.companionPackage).apply()
            requestPermission(ctx, found, promise)
          }
          attempt < FIND_ATTEMPTS ->
            mainHandler.postDelayed({ findBand(ctx, attempt + 1, promise, onNone) }, FIND_RETRY_MS)
          else -> onNone("no band in $attempt tries")
        }
      }
      .addOnFailureListener { onNone(describe(it)) }
  }

  private fun requestPermission(ctx: Context, found: Node, promise: Promise) {
    Wearable.getAuthApi(ctx).requestPermission(found.id, Permission.DEVICE_MANAGER)
      .addOnSuccessListener { checkInstalled(ctx, found, promise) }
      .addOnFailureListener { promise.reject("PERMISSION_DENIED", describe(it), it) }
  }

  private fun checkInstalled(ctx: Context, found: Node, promise: Promise) {
    Wearable.getNodeApi(ctx).isWearAppInstalled(found.id)
      .addOnSuccessListener { installed ->
        listen(ctx, found)
        promise.resolve(
          mapOf(
            "id" to found.id,
            "name" to found.name,
            "appInstalled" to installed,
            "companion" to (ctx as? CompanionContext)?.companionPackage,
            "listed" to (found.id != manualId || found.name != "Band")
          )
        )
      }
      .addOnFailureListener { promise.reject("APP_CHECK_FAILED", describe(it), it) }
  }

  /** Remove before adding: the SDK throws when a listener is registered twice. */
  private fun listen(ctx: Context, found: Node) {
    val api = Wearable.getMessageApi(ctx)
    val add = {
      api.addListener(found.id, messageListener)
        .addOnSuccessListener { listening = true }
        .addOnFailureListener { listening = false }
    }
    if (listening) {
      api.removeListener(found.id).addOnSuccessListener { add() }.addOnFailureListener { add() }
    } else {
      add()
    }
  }

  private fun release() {
    mainHandler.removeCallbacksAndMessages(null)
    val ctx = companion ?: return
    node?.let { Wearable.getMessageApi(ctx).removeListener(it.id) }
    if (serviceListenerRegistered) {
      Wearable.getServiceApi(ctx).unregisterServiceConnectionListener(serviceListener)
      serviceListenerRegistered = false
    }
    listening = false
    node = null
  }

  private fun isInstalled(packageName: String): Boolean = try {
    context.packageManager.getPackageInfo(packageName, 0)
    true
  } catch (e: PackageManager.NameNotFoundException) {
    false
  }

  private fun describe(e: Exception) = "${e.javaClass.simpleName}: ${e.message}"

  private companion object {
    const val EVENT_MESSAGE = "onBandMessage"
    const val EVENT_SERVICE = "onServiceState"
    const val FIND_ATTEMPTS = 4
    const val PREF_COMPANION = "companion"
    const val FIND_RETRY_MS = 1500L
    val COMPANION_PACKAGES = listOf("com.mi.health", "com.xiaomi.wearable")
  }
}
