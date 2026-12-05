package expo.modules.alicenative

import android.content.Intent
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AliceNativeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AliceNative")

    // iPhone-only features: harmless answers on Android so shared code can call them.
    Function("consumePendingIntent") { null as String? }
    AsyncFunction("startMeetingActivity") { _: Double -> false }
    AsyncFunction("updateMeetingActivity") { _: Boolean, _: Double, _: String -> }
    AsyncFunction("endMeetingActivity") { -> }

    /** Start the microphone foreground service (only allowed while Alice is on screen). */
    Function("startListeningService") { text: String ->
      val ctx = appContext.reactContext ?: return@Function false
      try {
        ContextCompat.startForegroundService(ctx, Intent(ctx, ListeningService::class.java).putExtra("text", text))
        true
      } catch (e: Exception) {
        ListeningService.lastError = e.javaClass.simpleName + ": " + (e.message ?: "")
        false
      }
    }
    Function("stopListeningService") {
      val ctx = appContext.reactContext ?: return@Function false
      ctx.stopService(Intent(ctx, ListeningService::class.java))
      true
    }
    Function("listeningServiceState") {
      mapOf("running" to ListeningService.running, "error" to ListeningService.lastError)
    }
  }
}
