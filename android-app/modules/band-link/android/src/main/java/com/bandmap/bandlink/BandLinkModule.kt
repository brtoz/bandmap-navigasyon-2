package com.bandmap.bandlink

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import com.bandmap.bandlink.install.InstallController
import com.bandmap.bandlink.install.LogPicker
import com.xiaomi.xms.wearable.Wearable
import com.xiaomi.xms.wearable.auth.Permission
import com.xiaomi.xms.wearable.message.OnMessageReceivedListener
import com.xiaomi.xms.wearable.node.Node
import com.xiaomi.xms.wearable.service.OnServiceConnectionListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Phone app <-> Mi Fitness <-> band app, through Xiaomi's xms-wearable SDK (v1.4).
 *
 * Mi Fitness relays messages only between a phone app and a band app with the same package
 * name and signing certificate. Every failure is rejected with a code the JavaScript side maps
 * to a status; nothing is retried here.
 *
 * It also installs the band app over a direct Bluetooth link, without Mi Fitness; see the
 * `install` package.
 */
class BandLinkModule : Module() {
  private val appCtx: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  /** The context the SDK is currently bound through; null until `connect` has chosen an app. */
  @Volatile private var companion: CompanionContext? = null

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

  private val installerDelegate = lazy { InstallController(appCtx, COMPANION_PACKAGES) }
  private val installer: InstallController by installerDelegate
  private var logPicker: AppContextActivityResultLauncher<String, Uri?>? = null

  override fun definition() = ModuleDefinition {
    Name("BandLink")

    Events(EVENT_MESSAGE, EVENT_SERVICE, EVENT_INSTALL)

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

    RegisterActivityContracts {
      logPicker = registerForActivityResult(LogPicker())
    }

    /** The band app inside this build: { packageName, versionCode, versionName, size }, or null. */
    Function("bundledBandApp") {
      installer.bundled()
    }

    /**
     * Lets the user choose the Mi Fitness log and looks for the band in it. The band's key stays
     * in this module's memory; JavaScript only learns which bands were found.
     */
    AsyncFunction("pickMiFitnessLog") Coroutine { ->
      val uri = try {
        logPicker?.launch(LogPicker.LOG_FOLDER)
      } catch (e: ActivityNotFoundException) {
        return@Coroutine mapOf("status" to "IO", "bands" to emptyList<Any>())
      }
      if (uri == null) mapOf("status" to "cancelled", "bands" to emptyList<Any>())
      else withContext(Dispatchers.IO) { installer.readLog(uri, listedNodeId()) }
    }

    /** Installs the bundled band app on the band with this index in the last log result. */
    AsyncFunction("installBandApp") { index: Int, promise: Promise ->
      letGoOfCompanion()
      installer.install(
        index,
        onProgress = { step, progress -> sendEvent(EVENT_INSTALL, mapOf("step" to step.wire, "progress" to progress)) },
        onDone = { promise.resolve(mapOf("versionCode" to it.versionCode.toInt(), "alreadyInstalled" to it.alreadyInstalled)) },
        onError = { promise.reject(it.error.name, it.message, null) },
      )
    }

    /** The running install, if any, ends with CANCELLED. */
    AsyncFunction("cancelInstall") {
      installer.cancel()
      true
    }

    Function("forgetBandKey") {
      installer.forgetKeys()
    }

    /** Technical notes of the last install as plain text, without keys, ids or addresses. */
    Function("installReport") {
      installer.report()
    }

    /** The system page of Mi Fitness, where the user can force-stop it. */
    AsyncFunction("openCompanionSettings") {
      val pkg = installedCompanion()
      pkg != null && open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", pkg, null)))
    }

    AsyncFunction("openCompanion") {
      open(installedCompanion()?.let { appCtx.packageManager.getLaunchIntentForPackage(it) })
    }

    OnDestroy {
      if (installerDelegate.isInitialized()) installer.destroy()
      release()
    }
  }

  /**
   * Id of the band Mi Fitness lists as connected, to tell bands in the log apart. An id typed in
   * by the user is not used for this, it may be wrong.
   */
  private fun listedNodeId(): String? =
    node?.takeIf { it.name != UNLISTED_NAME }?.id?.takeIf { id -> id.isNotEmpty() && id.all { it in '0'..'9' } }

  /** The companion app that worked last time, else any installed one. */
  private fun installedCompanion(): String? {
    val last = prefs().getString(PREF_COMPANION, null)
    return (listOfNotNull(last) + COMPANION_PACKAGES).firstOrNull { isInstalled(it) }
  }

  private fun open(intent: Intent?): Boolean = try {
    if (intent == null) false
    else {
      appCtx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    }
  } catch (e: ActivityNotFoundException) {
    false
  }

  /**
   * Ends the SDK's connection to Mi Fitness as well: while it is bound, Android keeps Mi Fitness
   * running, and Mi Fitness would take the band back. The next `connect` binds again.
   */
  private fun letGoOfCompanion() {
    release()
    resetSdkClient()
    companion = null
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
      if (interrupted(ctx, promise)) return@findBand
      tried.add("$pkg: $reason")
      val manual = manualId
      if (index + 1 < candidates.size) {
        tryCompanion(candidates, index + 1, tried, promise)
      } else if (manual != null) {
        // Not listed: address the band by the id the user gave, through the last app tried.
        val unlisted = Node(manual, UNLISTED_NAME)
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
        if (interrupted(ctx, promise)) return@addOnSuccessListener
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

  /**
   * True when an install, or another companion app, took over while `connect` waited for an answer.
   * The next SDK call would bind Mi Fitness again and take the band away from the install.
   */
  private fun interrupted(ctx: Context, promise: Promise): Boolean {
    if (companion === ctx) return false
    promise.reject("NODES_FAILED", "Interrupted", null)
    return true
  }

  private fun requestPermission(ctx: Context, found: Node, promise: Promise) {
    Wearable.getAuthApi(ctx).requestPermission(found.id, Permission.DEVICE_MANAGER)
      .addOnSuccessListener { if (!interrupted(ctx, promise)) checkInstalled(ctx, found, promise) }
      .addOnFailureListener { promise.reject("PERMISSION_DENIED", describe(it), it) }
  }

  private fun checkInstalled(ctx: Context, found: Node, promise: Promise) {
    Wearable.getNodeApi(ctx).isWearAppInstalled(found.id)
      .addOnSuccessListener { installed ->
        if (interrupted(ctx, promise)) return@addOnSuccessListener
        listen(ctx, found)
        promise.resolve(
          mapOf(
            "id" to found.id,
            "name" to found.name,
            "appInstalled" to installed,
            "companion" to (ctx as? CompanionContext)?.companionPackage,
            "listed" to (found.id != manualId || found.name != UNLISTED_NAME)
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
    const val EVENT_INSTALL = "onInstallProgress"
    /** Name given to a band that is only known by the id the user typed in. */
    const val UNLISTED_NAME = "Band"
    const val FIND_ATTEMPTS = 4
    const val PREF_COMPANION = "companion"
    const val FIND_RETRY_MS = 1500L
    val COMPANION_PACKAGES = listOf("com.mi.health", "com.xiaomi.wearable")
  }
}
