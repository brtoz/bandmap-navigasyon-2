package com.bandmap.poc

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** One screen: four buttons and a log. No GPS, routing or maps: this only proves the link. */
class MainActivity : Activity() {
    private lateinit var link: BandLink
    private lateinit var logView: TextView
    private lateinit var scroll: ScrollView
    private val ui = Handler(Looper.getMainLooper())
    private val clock = SimpleDateFormat("HH:mm:ss", Locale.US)
    private var seq = 0
    private var step = 0
    private var demoRunning = false

    private val demoTick = object : Runnable {
        override fun run() {
            if (!demoRunning) return
            sendNext()
            if (step % DemoRoute.size == 0) {
                demoRunning = false
                log("Demo route finished")
            } else {
                ui.postDelayed(this, DEMO_INTERVAL_MS)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (16 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad * 3, pad, pad)
            setBackgroundColor(Color.BLACK)
        }
        root.addView(TextView(this).apply {
            text = "BandMap PoC"
            textSize = 24f
            setTextColor(Color.WHITE)
            typeface = Typeface.DEFAULT_BOLD
        })
        root.addView(TextView(this).apply {
            text = "Phone → Mi Fitness → Smart Band"
            setTextColor(Color.GRAY)
            setPadding(0, 0, 0, pad)
        })
        root.addView(button("1  Connect to band") { link.connect() })
        root.addView(button("2  Open app on band") { link.launchBandApp() })
        root.addView(button("3  Send one instruction") { sendNext() })
        root.addView(button("4  Run demo route (every 2 s)") { toggleDemo() })
        logView = TextView(this).apply {
            setTextColor(Color.rgb(170, 220, 170))
            typeface = Typeface.MONOSPACE
            textSize = 12f
            setTextIsSelectable(true)
        }
        scroll = ScrollView(this).apply { addView(logView) }
        root.addView(scroll, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        setContentView(root)

        link = BandLink(this) { line -> ui.post { log(line) } }
        link.start()
        log("Ready. Mi Fitness must be installed and paired with the band.")
    }

    override fun onDestroy() {
        demoRunning = false
        ui.removeCallbacks(demoTick)
        link.stop()
        super.onDestroy()
    }

    private fun sendNext() {
        link.send(DemoRoute.message(step, seq))
        step += 1
        seq += 1
    }

    private fun toggleDemo() {
        demoRunning = !demoRunning
        ui.removeCallbacks(demoTick)
        if (demoRunning) {
            step = 0
            log("Demo route started")
            ui.post(demoTick)
        } else {
            log("Demo route stopped")
        }
    }

    private fun button(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        gravity = Gravity.START or Gravity.CENTER_VERTICAL
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)
        setOnClickListener { onClick() }
    }

    private fun log(line: String) {
        logView.append(clock.format(Date()) + "  " + line + "\n")
        scroll.post { scroll.fullScroll(ScrollView.FOCUS_DOWN) }
    }

    private companion object {
        const val DEMO_INTERVAL_MS = 2000L
    }
}
