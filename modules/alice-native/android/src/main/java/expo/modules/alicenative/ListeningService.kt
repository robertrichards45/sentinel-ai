package expo.modules.alicenative

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

/** Microphone foreground service: keeps "Hey Alice" allowed to listen while Alice is in the background. */
class ListeningService : Service() {
  companion object {
    @Volatile var running = false
    @Volatile var lastError: String? = null
    const val CHANNEL = "alice_listening"
    const val NOTIFICATION_ID = 4711
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val text = intent?.getStringExtra("text") ?: "Listening for \"Hey Alice\". Tap to open."
    val nm = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      nm?.createNotificationChannel(NotificationChannel(CHANNEL, "Alice is listening", NotificationManager.IMPORTANCE_LOW))
    }
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val pi = if (launch != null) PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) else null
    val n = NotificationCompat.Builder(this, CHANNEL)
      .setContentTitle("Alice is listening")
      .setContentText(text)
      .setSmallIcon(applicationInfo.icon)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(pi)
      .build()
    try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
      else startForeground(NOTIFICATION_ID, n)
      running = true
      lastError = null
    } catch (e: Exception) {
      running = false
      lastError = e.javaClass.simpleName + ": " + (e.message ?: "")
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }
}
