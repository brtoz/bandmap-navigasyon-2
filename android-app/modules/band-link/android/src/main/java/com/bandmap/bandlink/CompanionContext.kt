package com.bandmap.bandlink

import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.ServiceConnection

/**
 * Makes Xiaomi's SDK bind to a chosen companion app.
 *
 * The SDK hardcodes its choice: it binds to `com.mi.health` whenever that package offers the
 * service and only otherwise to `com.xiaomi.wearable`. A phone can have both installed with the
 * band paired to the second one, and the SDK then talks to an app that has no band. The SDK keeps
 * `context.applicationContext` and binds through it, so this wrapper returns itself as the
 * application context and rewrites the package on the SDK's bind call.
 */
class CompanionContext(base: Context, val companionPackage: String) : ContextWrapper(base.applicationContext) {
  override fun getApplicationContext(): Context = this

  override fun bindService(service: Intent, conn: ServiceConnection, flags: Int): Boolean {
    if (service.action == XMS_SERVICE_ACTION) service.setPackage(companionPackage)
    return super.bindService(service, conn, flags)
  }

  companion object {
    const val XMS_SERVICE_ACTION = "com.xiaomi.wearable.XMS_WEARABLE_SERVICE"
  }
}
