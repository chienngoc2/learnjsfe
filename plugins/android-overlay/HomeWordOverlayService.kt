package com.aijsmobile.app.overlay

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import kotlin.math.abs

data class WordEntry(
  val word: String,
  val pinyin: String,
  val meaning: String
)

class HomeWordOverlayService : Service(), TextToSpeech.OnInitListener {

  companion object {
    const val PREFS_NAME = "home_word_overlay_prefs"
    const val KEY_WORDS_JSON = "words_json"
    const val KEY_QUIZ_WORDS_JSON = "quiz_words_json"
    const val KEY_POOL_JSON = "pool_json"
    const val KEY_WRONG_WORDS_JSON = "wrong_words_json"
    const val KEY_LESSON_TITLE = "lesson_title"
    const val KEY_CURRENT_INDEX = "current_index"
    const val KEY_INTERVAL_MS = "interval_ms"
    const val KEY_OPACITY = "opacity"
    const val KEY_FONT_SIZE = "font_size_sp"
    const val KEY_COLUMNS = "columns"
    const val KEY_POSITION = "position"
    const val KEY_TOUCH_THROUGH = "touch_through"
    const val KEY_POS_X = "pos_x"
    const val KEY_POS_Y = "pos_y"
    const val KEY_SHOW_WALLPAPER = "show_wallpaper_words"
    const val KEY_UNLOCK_QUIZ_ENABLED = "unlock_quiz_enabled"
    const val KEY_UNLOCK_QUIZ_TARGET = "unlock_quiz_target"
    const val KEY_ASKED_QUIZ_WORDS = "asked_quiz_words_json"
    const val KEY_LAST_QUIZ_WORD = "last_quiz_word"
    const val KEY_IS_RUNNING = "is_running"

    const val ACTION_START = "com.aijsmobile.app.overlay.START"
    const val ACTION_STOP = "com.aijsmobile.app.overlay.STOP"
    const val ACTION_UPDATE_CONFIG = "com.aijsmobile.app.overlay.UPDATE_CONFIG"
    const val ACTION_SHOW_UNLOCK_QUIZ = "com.aijsmobile.app.overlay.SHOW_UNLOCK_QUIZ"

    private const val CHANNEL_ID = "home_word_overlay_channel"
    private const val NOTIFICATION_ID = 4109
    private const val POLL_INTERVAL_MS = 850L

    fun recordWrongWord(context: Context, word: String, pinyin: String, meaning: String) {
      val cleanWord = word.trim()
      if (cleanWord.isEmpty()) return
      val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val arr = try {
        JSONArray(prefs.getString(KEY_WRONG_WORDS_JSON, "[]") ?: "[]")
      } catch (_: Exception) {
        JSONArray()
      }

      val now = System.currentTimeMillis()
      val updated = JSONArray()
      var found = false
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        if (obj.optString("word") == cleanWord) {
          found = true
          val nextObj = JSONObject().apply {
            put("word", cleanWord)
            put("pinyin", if (pinyin.isNotEmpty()) pinyin else obj.optString("pinyin", ""))
            put("meaning", if (meaning.isNotEmpty()) meaning else obj.optString("meaning", ""))
            put("wrongCount", obj.optInt("wrongCount", 1) + 1)
            put("lastWrongAt", now)
          }
          updated.put(nextObj)
        } else {
          updated.put(obj)
        }
      }
      if (!found) {
        val fresh = JSONObject().apply {
          put("word", cleanWord)
          put("pinyin", pinyin)
          put("meaning", meaning)
          put("wrongCount", 1)
          put("lastWrongAt", now)
        }
        val finalArr = JSONArray()
        finalArr.put(fresh)
        for (i in 0 until updated.length()) {
          finalArr.put(updated.get(i))
        }
        prefs.edit().putString(KEY_WRONG_WORDS_JSON, finalArr.toString()).apply()
      } else {
        prefs.edit().putString(KEY_WRONG_WORDS_JSON, updated.toString()).apply()
      }
    }
  }

  private lateinit var windowManager: WindowManager
  private lateinit var usageStatsManager: UsageStatsManager
  private lateinit var keyguardManager: KeyguardManager
  private lateinit var powerManager: PowerManager

  private val handler = Handler(Looper.getMainLooper())
  private var overlayRoot: LinearLayout? = null
  private var layoutParams: WindowManager.LayoutParams? = null
  private val speakerTargets = mutableListOf<Pair<View, WordEntry>>()

  private var quizOverlayRoot: FrameLayout? = null
  private var quizContentContainer: LinearLayout? = null
  private var quizCorrectCount: Int = 0
  private var quizTargetCount: Int = 5
  private var quizAnsweredLocked: Boolean = false
  private var currentQuizTarget: WordEntry? = null

  private var tts: TextToSpeech? = null
  private var ttsReady: Boolean = false

  private var words: List<WordEntry> = emptyList()
  private var quizWords: List<WordEntry> = emptyList()
  private var poolWords: List<WordEntry> = emptyList()
  private var lessonTitle: String = "Từ vựng"
  private var currentIndex: Int = 0
  private var intervalMs: Long = 6000L
  private var opacity: Float = 1.0f
  private var fontSizeSp: Float = 22f
  private var columns: Int = 2
  private var position: String = "top"
  private var touchThrough: Boolean = false
  private var savedPosX: Int = -1
  private var savedPosY: Int = -1
  private var showWallpaperWords: Boolean = true
  private var unlockQuizEnabled: Boolean = false

  private var isScreenOn: Boolean = true
  private var pendingUnlockQuizAfterWake: Boolean = false
  private var isShowingOverlay: Boolean = false
  private var isTickerRunning: Boolean = false
  private var lastTopPackage: String? = null
  private var launcherPackages: Set<String> = emptySet()

  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      when (intent?.action) {
        Intent.ACTION_SCREEN_OFF -> {
          isScreenOn = false
          pendingUnlockQuizAfterWake = unlockQuizEnabled
          stopPolling()
          hideOverlay()
          dismissUnlockQuiz()
        }
        Intent.ACTION_SCREEN_ON -> {
          isScreenOn = true
          if (showWallpaperWords) {
            startPolling()
          }
          if (pendingUnlockQuizAfterWake && unlockQuizEnabled) {
            handler.postDelayed({
              if (pendingUnlockQuizAfterWake && unlockQuizEnabled && !keyguardManager.isKeyguardLocked && Settings.canDrawOverlays(this@HomeWordOverlayService)) {
                pendingUnlockQuizAfterWake = false
                showUnlockQuizOverlay()
              }
            }, 450L)
          }
        }
        Intent.ACTION_USER_PRESENT -> {
          isScreenOn = true
          if (showWallpaperWords) {
            if (intervalMs == 0L && words.isNotEmpty()) {
              advanceWord()
            }
            startPolling()
          }
          val quizSource = if (quizWords.isNotEmpty()) quizWords else words
          if (unlockQuizEnabled && quizSource.isNotEmpty() && Settings.canDrawOverlays(this@HomeWordOverlayService)) {
            pendingUnlockQuizAfterWake = false
            handler.postDelayed({ showUnlockQuizOverlay() }, 250L)
          }
        }
      }
    }
  }

  private val pollRunnable = object : Runnable {
    override fun run() {
      if (!showWallpaperWords || !isScreenOn || !powerManager.isInteractive) {
        hideOverlay()
        return
      }
      val onHome = isUserOnHomeScreen()
      if (pendingUnlockQuizAfterWake && unlockQuizEnabled && !keyguardManager.isKeyguardLocked && quizOverlayRoot == null && Settings.canDrawOverlays(this@HomeWordOverlayService)) {
        pendingUnlockQuizAfterWake = false
        showUnlockQuizOverlay()
      } else if (onHome && !keyguardManager.isKeyguardLocked && quizOverlayRoot == null && words.isNotEmpty() && Settings.canDrawOverlays(this@HomeWordOverlayService)) {
        showOverlay()
      } else {
        hideOverlay()
      }
      handler.postDelayed(this, POLL_INTERVAL_MS)
    }
  }

  private val tickerRunnable = object : Runnable {
    override fun run() {
      if (!showWallpaperWords || !isScreenOn || !isShowingOverlay || words.isEmpty() || intervalMs <= 0L) {
        isTickerRunning = false
        return
      }
      advanceWord()
      handler.postDelayed(this, intervalMs)
    }
  }

  override fun onCreate() {
    super.onCreate()
    windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    usageStatsManager = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    keyguardManager = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
    isScreenOn = powerManager.isInteractive
    launcherPackages = resolveLauncherPackages()

    try {
      tts = TextToSpeech(applicationContext, this)
    } catch (_: Exception) {}

    createNotificationChannel()

    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_OFF)
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_USER_PRESENT)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(screenReceiver, filter, Context.RECEIVER_EXPORTED)
    } else {
      registerReceiver(screenReceiver, filter)
    }
  }

  override fun onInit(status: Int) {
    if (status == TextToSpeech.SUCCESS) {
      val resTw = tts?.setLanguage(Locale.TRADITIONAL_CHINESE)
      if (resTw == TextToSpeech.LANG_MISSING_DATA || resTw == TextToSpeech.LANG_NOT_SUPPORTED) {
        tts?.setLanguage(Locale.SIMPLIFIED_CHINESE)
      }
      tts?.setSpeechRate(0.9f)
      ttsReady = true
    }
  }

  private fun speakWord(text: String) {
    val clean = text.trim()
    if (clean.isEmpty() || !ttsReady) return
    try {
      tts?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "overlay_${System.currentTimeMillis()}")
    } catch (_: Exception) {}
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopSelfAndClear()
      return START_NOT_STICKY
    }

    loadStateFromPrefs()
    val notification = buildNotification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    val hasAnyWords = words.isNotEmpty() || quizWords.isNotEmpty()
    if (!hasAnyWords || (!showWallpaperWords && !unlockQuizEnabled && intent?.action != ACTION_SHOW_UNLOCK_QUIZ)) {
      stopSelfAndClear()
      return START_NOT_STICKY
    }

    getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putBoolean(KEY_IS_RUNNING, true)
      .apply()

    if (showWallpaperWords) {
      if (intent?.action == ACTION_UPDATE_CONFIG || intent?.action == ACTION_START) {
        rebuildOverlayView()
      }
      startPolling()
    } else {
      stopPolling()
      hideOverlay()
      removeOverlayView()
    }

    if (intent?.action == ACTION_SHOW_UNLOCK_QUIZ && Settings.canDrawOverlays(this)) {
      showUnlockQuizOverlay()
    }

    return START_STICKY
  }

  override fun onDestroy() {
    stopPolling()
    stopTicker()
    removeOverlayView()
    dismissUnlockQuiz()
    try {
      tts?.stop()
      tts?.shutdown()
    } catch (_: Exception) {}
    try {
      unregisterReceiver(screenReceiver)
    } catch (_: Exception) {}
    getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putBoolean(KEY_IS_RUNNING, false)
      .apply()
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun stopSelfAndClear() {
    stopPolling()
    stopTicker()
    removeOverlayView()
    dismissUnlockQuiz()
    getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putBoolean(KEY_IS_RUNNING, false)
      .apply()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    stopSelf()
  }

  private fun parseWordArray(rawJson: String): List<WordEntry> {
    val parsed = mutableListOf<WordEntry>()
    try {
      val arr = JSONArray(rawJson)
      for (i in 0 until arr.length()) {
        val obj: JSONObject = arr.optJSONObject(i) ?: continue
        val w = obj.optString("word", "").trim()
        if (w.isEmpty()) continue
        parsed.add(
          WordEntry(
            word = w,
            pinyin = obj.optString("pinyin", "").trim(),
            meaning = obj.optString("meaning", "").trim()
          )
        )
      }
    } catch (_: Exception) {}
    return parsed
  }

  private fun loadStateFromPrefs() {
    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    words = parseWordArray(prefs.getString(KEY_WORDS_JSON, "[]") ?: "[]")
    quizWords = parseWordArray(prefs.getString(KEY_QUIZ_WORDS_JSON, "[]") ?: "[]")
    poolWords = parseWordArray(prefs.getString(KEY_POOL_JSON, "[]") ?: "[]")
    lessonTitle = prefs.getString(KEY_LESSON_TITLE, "Từ vựng") ?: "Từ vựng"
    currentIndex = prefs.getInt(KEY_CURRENT_INDEX, 0)
    intervalMs = prefs.getLong(KEY_INTERVAL_MS, 6000L)
    opacity = prefs.getFloat(KEY_OPACITY, 1.0f).coerceIn(0.25f, 1.0f)
    fontSizeSp = prefs.getFloat(KEY_FONT_SIZE, 22f).coerceIn(14f, 36f)
    columns = prefs.getInt(KEY_COLUMNS, 2).coerceIn(1, 2)
    position = prefs.getString(KEY_POSITION, "top") ?: "top"
    touchThrough = prefs.getBoolean(KEY_TOUCH_THROUGH, false)
    savedPosX = prefs.getInt(KEY_POS_X, -1)
    savedPosY = prefs.getInt(KEY_POS_Y, -1)
    showWallpaperWords = prefs.getBoolean(KEY_SHOW_WALLPAPER, true)
    unlockQuizEnabled = prefs.getBoolean(KEY_UNLOCK_QUIZ_ENABLED, false)
    quizTargetCount = prefs.getInt(KEY_UNLOCK_QUIZ_TARGET, 5).coerceIn(1, 20)

    if (words.isNotEmpty() && currentIndex >= words.size) {
      currentIndex = 0
    }
  }

  private fun resolveLauncherPackages(): Set<String> {
    val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      packageManager.queryIntentActivities(
        intent,
        PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong())
      )
    } else {
      @Suppress("DEPRECATION")
      packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
    }
    return list.mapNotNull { it.activityInfo?.packageName }.toSet()
  }

  private fun isUserOnHomeScreen(): Boolean {
    if (launcherPackages.isEmpty()) {
      launcherPackages = resolveLauncherPackages()
    }
    val now = System.currentTimeMillis()
    val events = usageStatsManager.queryEvents(now - 8000L, now)
    val event = UsageEvents.Event()
    var latestPkg: String? = null
    var latestTs = 0L
    while (events.hasNextEvent()) {
      events.getNextEvent(event)
      val isForegroundEvent =
        event.eventType == UsageEvents.Event.ACTIVITY_RESUMED ||
          (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND)
      if (isForegroundEvent && event.timeStamp >= latestTs && !event.packageName.isNullOrEmpty()) {
        latestTs = event.timeStamp
        latestPkg = event.packageName
      }
    }
    if (latestPkg != null) {
      lastTopPackage = latestPkg
    }
    val top = lastTopPackage ?: return false
    return launcherPackages.contains(top)
  }

  private fun startPolling() {
    handler.removeCallbacks(pollRunnable)
    handler.post(pollRunnable)
  }

  private fun stopPolling() {
    handler.removeCallbacks(pollRunnable)
  }

  private fun startTicker() {
    if (intervalMs <= 0L || isTickerRunning) return
    isTickerRunning = true
    handler.removeCallbacks(tickerRunnable)
    handler.postDelayed(tickerRunnable, intervalMs)
  }

  private fun stopTicker() {
    isTickerRunning = false
    handler.removeCallbacks(tickerRunnable)
  }

  private fun advanceWord() {
    if (words.isEmpty()) return
    val step = if (columns == 2 && words.size > 1) 2 else 1
    currentIndex = (currentIndex + step) % words.size
    getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putInt(KEY_CURRENT_INDEX, currentIndex)
      .apply()
    renderCurrentWords()
  }

  private fun showOverlay() {
    if (overlayRoot == null) {
      rebuildOverlayView()
    }
    overlayRoot?.let { view ->
      if (view.visibility != View.VISIBLE) {
        view.visibility = View.VISIBLE
        renderCurrentWords()
      }
    }
    isShowingOverlay = true
    startTicker()
  }

  private fun hideOverlay() {
    isShowingOverlay = false
    stopTicker()
    overlayRoot?.let { view ->
      if (view.visibility != View.GONE) {
        view.visibility = View.GONE
      }
    }
  }

  private fun removeOverlayView() {
    speakerTargets.clear()
    overlayRoot?.let { view ->
      try {
        windowManager.removeView(view)
      } catch (_: Exception) {}
    }
    overlayRoot = null
    layoutParams = null
  }

  private fun openQuickPractice(tappedEntry: WordEntry) {
    try {
      val uri = Uri.Builder()
        .scheme("aijsmobile")
        .authority("study")
        .appendPath("quick-practice")
        .appendQueryParameter("word", tappedEntry.word)
        .appendQueryParameter("pinyin", tappedEntry.pinyin)
        .appendQueryParameter("meaning", tappedEntry.meaning)
        .build()

      val intent = Intent(Intent.ACTION_VIEW, uri).apply {
        setPackage(packageName)
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_SINGLE_TOP or
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        )
      }
      startActivity(intent)
    } catch (_: Exception) {}
  }

  private fun findHitSpeaker(rawX: Float, rawY: Float): WordEntry? {
    val rect = Rect()
    val loc = IntArray(2)
    val pad = dp(10)
    for ((view, entry) in speakerTargets) {
      view.getLocationOnScreen(loc)
      rect.set(
        loc[0] - pad,
        loc[1] - pad,
        loc[0] + view.width + pad,
        loc[1] + view.height + pad
      )
      if (rect.contains(rawX.toInt(), rawY.toInt())) {
        return entry
      }
    }
    return null
  }

  private fun attachDragAndTapListener(root: LinearLayout, params: WindowManager.LayoutParams) {
    val touchSlop = ViewConfiguration.get(this).scaledTouchSlop.coerceAtLeast(dp(6))
    val screenW = resources.displayMetrics.widthPixels
    val screenH = resources.displayMetrics.heightPixels

    var initialX = 0
    var initialY = 0
    var initialTouchX = 0f
    var initialTouchY = 0f
    var moved = false

    val dragHighlight = GradientDrawable().apply {
      setColor(Color.argb(48, 15, 23, 42))
      setStroke(dp(1), Color.argb(120, 255, 255, 255))
      cornerRadius = dp(14).toFloat()
    }

    root.setOnTouchListener { _, event ->
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          initialX = params.x
          initialY = params.y
          initialTouchX = event.rawX
          initialTouchY = event.rawY
          moved = false
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = (event.rawX - initialTouchX).toInt()
          val dy = (event.rawY - initialTouchY).toInt()
          if (!moved && (abs(dx) > touchSlop || abs(dy) > touchSlop)) {
            moved = true
            root.background = dragHighlight
            root.alpha = 1.0f
          }
          if (moved) {
            val maxX = (screenW - root.width).coerceAtLeast(0)
            val maxY = (screenH - root.height - dp(24)).coerceAtLeast(dp(24))
            params.x = (initialX + dx).coerceIn(0, maxX)
            params.y = (initialY + dy).coerceIn(dp(20), maxY)
            try {
              windowManager.updateViewLayout(root, params)
            } catch (_: Exception) {}
          }
          true
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          root.setBackgroundColor(Color.TRANSPARENT)
          root.alpha = opacity
          if (moved) {
            savedPosX = params.x
            savedPosY = params.y
            getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
              .edit()
              .putInt(KEY_POS_X, savedPosX)
              .putInt(KEY_POS_Y, savedPosY)
              .apply()
          } else if (event.actionMasked == MotionEvent.ACTION_UP && words.isNotEmpty()) {
            val speakerHit = findHitSpeaker(event.rawX, event.rawY)
            if (speakerHit != null) {
              speakWord(speakerHit.word)
            } else {
              val safeIdx = currentIndex % words.size
              val tapped = if (columns == 2 && safeIdx + 1 < words.size && event.x > root.width / 2f) {
                words[safeIdx + 1]
              } else {
                words[safeIdx]
              }
              openQuickPractice(tapped)
            }
          }
          true
        }
        else -> false
      }
    }
  }

  private fun rebuildOverlayView() {
    removeOverlayView()
    if (!Settings.canDrawOverlays(this)) return

    val screenW = resources.displayMetrics.widthPixels
    val screenH = resources.displayMetrics.heightPixels
    val boxWidth = if (columns == 2) (screenW * 0.92f).toInt() else (screenW * 0.78f).toInt()

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      setBackgroundColor(Color.TRANSPARENT)
      setPadding(dp(12), dp(8), dp(12), dp(8))
      alpha = opacity
      visibility = View.GONE
    }

    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }

    var flags =
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
    if (touchThrough) {
      flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
    }

    val defaultX = ((screenW - boxWidth) / 2).coerceAtLeast(0)
    val defaultY = when (position) {
      "center" -> (screenH / 2 - dp(56)).coerceAtLeast(dp(40))
      "bottom" -> (screenH - dp(200)).coerceAtLeast(dp(80))
      else -> dp(56)
    }

    val params = WindowManager.LayoutParams(
      boxWidth,
      WindowManager.LayoutParams.WRAP_CONTENT,
      type,
      flags,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = if (savedPosX >= 0) savedPosX else defaultX
      y = if (savedPosY >= 0) savedPosY else defaultY
    }

    if (!touchThrough) {
      attachDragAndTapListener(root, params)
    }

    overlayRoot = root
    layoutParams = params
    try {
      windowManager.addView(root, params)
      renderCurrentWords()
    } catch (_: Exception) {}
  }

  private fun renderCurrentWords() {
    val root = overlayRoot ?: return
    if (words.isEmpty()) return

    speakerTargets.clear()
    root.removeAllViews()
    root.alpha = opacity

    val safeIdx = currentIndex % words.size
    val first = words[safeIdx]
    val hasSecond = columns == 2 && safeIdx + 1 < words.size
    root.addView(buildWordColumn(first, !hasSecond))

    if (hasSecond) {
      val second = words[safeIdx + 1]
      root.addView(buildWordColumn(second, false))
    }
  }

  private fun buildWordColumn(entry: WordEntry, centered: Boolean): LinearLayout {
    val col = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = if (centered) Gravity.CENTER_HORIZONTAL else Gravity.START
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
        setMargins(dp(6), 0, dp(6), 0)
      }
    }

    val shadowColor = Color.argb(155, 0, 0, 0)

    val topRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = if (centered) Gravity.CENTER else Gravity.CENTER_VERTICAL
    }

    val wordTv = TextView(this).apply {
      text = entry.word
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, fontSizeSp)
      typeface = Typeface.DEFAULT_BOLD
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
      setShadowLayer(5f, 0f, 1.5f, shadowColor)
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      ).apply {
        if (!centered) {
          weight = 1f
          width = 0
        }
      }
    }
    topRow.addView(wordTv)

    val speakerBtn = TextView(this).apply {
      text = "🔊"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, (fontSizeSp * 0.72f).coerceIn(14f, 22f))
      setPadding(dp(8), dp(2), dp(4), dp(2))
      setShadowLayer(4f, 0f, 1f, shadowColor)
    }
    speakerTargets.add(Pair(speakerBtn, entry))
    topRow.addView(speakerBtn)

    col.addView(topRow)

    if (entry.pinyin.isNotEmpty()) {
      val pinyinTv = TextView(this).apply {
        text = entry.pinyin
        setTextColor(Color.WHITE)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, (fontSizeSp * 0.62f).coerceAtLeast(12f))
        gravity = if (centered) Gravity.CENTER else Gravity.START
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
        setShadowLayer(4f, 0f, 1f, shadowColor)
      }
      col.addView(pinyinTv)
    }

    if (entry.meaning.isNotEmpty()) {
      val meaningTv = TextView(this).apply {
        text = entry.meaning
        setTextColor(Color.WHITE)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, (fontSizeSp * 0.60f).coerceAtLeast(12f))
        gravity = if (centered) Gravity.CENTER else Gravity.START
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
        setShadowLayer(4f, 0f, 1f, shadowColor)
      }
      col.addView(meaningTv)
    }

    return col
  }

  // ==================== UNLOCK QUIZ OVERLAY (5 CÂU MỞ KHÓA) ====================

  private fun showUnlockQuizOverlay() {
    if (quizOverlayRoot != null) return
    val base = if (quizWords.isNotEmpty()) quizWords else words
    val sourceWords = base.filter { it.meaning.isNotEmpty() }
    if (sourceWords.isEmpty()) return

    hideOverlay()
    quizCorrectCount = 0
    quizAnsweredLocked = false

    val frame = FrameLayout(this).apply {
      setBackgroundColor(Color.parseColor("#090A0D"))
    }

    val bgResId = resources.getIdentifier("unlock_bg", "drawable", packageName)
    if (bgResId != 0) {
      val bgImg = ImageView(this).apply {
        setImageResource(bgResId)
        scaleType = ImageView.ScaleType.CENTER_CROP
        alpha = 0.48f
      }
      frame.addView(
        bgImg,
        FrameLayout.LayoutParams(
          FrameLayout.LayoutParams.MATCH_PARENT,
          FrameLayout.LayoutParams.MATCH_PARENT
        )
      )
    }

    val scrim = View(this).apply {
      setBackgroundColor(Color.argb(145, 9, 10, 13))
    }
    frame.addView(
      scrim,
      FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
    )

    val container = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(dp(20), dp(40), dp(20), dp(40))
    }
    frame.addView(
      container,
      FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
    )

    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }

    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.MATCH_PARENT,
      type,
      WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT
    )

    quizOverlayRoot = frame
    quizContentContainer = container
    try {
      windowManager.addView(frame, params)
      renderNextQuizQuestion()
    } catch (_: Exception) {
      quizOverlayRoot = null
      quizContentContainer = null
    }
  }

  private fun dismissUnlockQuiz() {
    quizOverlayRoot?.let { view ->
      try {
        windowManager.removeView(view)
      } catch (_: Exception) {}
    }
    quizOverlayRoot = null
    quizContentContainer = null
    quizAnsweredLocked = false
    currentQuizTarget = null
    if (showWallpaperWords && isScreenOn) {
      startPolling()
    }
  }

  private fun loadAskedWords(): MutableSet<String> {
    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val set = mutableSetOf<String>()
    try {
      val arr = JSONArray(prefs.getString(KEY_ASKED_QUIZ_WORDS, "[]") ?: "[]")
      for (i in 0 until arr.length()) {
        val w = arr.optString(i, "").trim()
        if (w.isNotEmpty()) set.add(w)
      }
    } catch (_: Exception) {}
    return set
  }

  private fun saveAskedWords(set: Set<String>, lastWord: String) {
    val arr = JSONArray()
    for (w in set) arr.put(w)
    getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_ASKED_QUIZ_WORDS, arr.toString())
      .putString(KEY_LAST_QUIZ_WORD, lastWord)
      .apply()
  }

  private fun renderNextQuizQuestion() {
    val container = quizContentContainer ?: return
    val base = if (quizWords.isNotEmpty()) quizWords else words
    val candidates = (base + words + poolWords)
      .filter { it.word.isNotEmpty() && it.meaning.isNotEmpty() }
      .distinctBy { it.word }
    val primary = base
      .filter { it.word.isNotEmpty() && it.meaning.isNotEmpty() }
      .distinctBy { it.word }
    if (primary.isEmpty()) {
      dismissUnlockQuiz()
      return
    }

    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val lastWord = prefs.getString(KEY_LAST_QUIZ_WORD, "") ?: ""
    val asked = loadAskedWords()
    var unasked = primary.filter { !asked.contains(it.word) && it.word != lastWord }
    if (unasked.isEmpty()) {
      asked.clear()
      unasked = if (primary.size > 1) primary.filter { it.word != lastWord } else primary
    }
    // ponytail: persisted asked-set + random pick avoids repeats across unlocks
    val target = unasked.shuffled().first()
    asked.add(target.word)
    saveAskedWords(asked, target.word)

    currentQuizTarget = target
    quizAnsweredLocked = false

    val distractors = candidates
      .filter { it.word != target.word }
      .shuffled()
      .take(3)
    val options = (listOf(target) + distractors).shuffled()

    container.removeAllViews()

    val cardBg = GradientDrawable().apply {
      setColor(Color.argb(232, 16, 18, 22))
      cornerRadius = dp(20).toFloat()
      setStroke(dp(1), Color.argb(38, 255, 255, 255))
    }

    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      background = cardBg
      setPadding(dp(20), dp(20), dp(20), dp(20))
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      )
    }

    // Top bar: counter + 5 thin ink/bone step ticks + Skip
    val topBar = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }

    val progressTv = TextView(this).apply {
      text = "$quizCorrectCount / $quizTargetCount"
      setTextColor(Color.parseColor("#E8E2D6"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      typeface = Typeface.MONOSPACE
      setPadding(0, 0, dp(12), 0)
    }
    topBar.addView(progressTv)

    val ticksRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    val tickViews = mutableListOf<View>()
    for (i in 0 until quizTargetCount) {
      val tick = View(this).apply {
        setBackgroundColor(
          if (i < quizCorrectCount) Color.parseColor("#EDE8DF") else Color.argb(46, 255, 255, 255)
        )
        layoutParams = LinearLayout.LayoutParams(0, dp(3), 1f).apply {
          marginEnd = if (i < quizTargetCount - 1) dp(6) else 0
        }
      }
      tickViews.add(tick)
      ticksRow.addView(tick)
    }
    topBar.addView(ticksRow)

    val skipBtn = TextView(this).apply {
      text = "Bỏ qua"
      setTextColor(Color.parseColor("#9CA3AF"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      setPadding(dp(14), dp(6), dp(2), dp(6))
      setOnClickListener { dismissUnlockQuiz() }
    }
    topBar.addView(skipBtn)
    card.addView(topBar)

    val promptLabel = TextView(this).apply {
      text = "Chọn Hán tự đúng"
      setTextColor(Color.parseColor("#8D95A2"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      setPadding(0, dp(20), 0, dp(6))
    }
    card.addView(promptLabel)

    val meaningRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(0, 0, 0, dp(20))
    }

    val meaningTv = TextView(this).apply {
      text = target.meaning
      setTextColor(Color.parseColor("#F5F1E8"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
      typeface = Typeface.DEFAULT_BOLD
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    meaningRow.addView(meaningTv)

    val speakBtnBg = GradientDrawable().apply {
      setColor(Color.argb(26, 255, 255, 255))
      cornerRadius = dp(10).toFloat()
      setStroke(dp(1), Color.argb(36, 255, 255, 255))
    }
    val speakBtn = TextView(this).apply {
      text = "Nghe"
      setTextColor(Color.parseColor("#E5E0D5"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      background = speakBtnBg
      setPadding(dp(12), dp(6), dp(12), dp(6))
      setOnClickListener { speakWord(target.word) }
    }
    meaningRow.addView(speakBtn)
    card.addView(meaningRow)

    val feedbackTv = TextView(this).apply {
      text = ""
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      visibility = View.GONE
      setPadding(0, dp(4), 0, 0)
    }

    val optionViews = mutableListOf<Pair<LinearLayout, WordEntry>>()

    for (opt in options) {
      val optBg = GradientDrawable().apply {
        setColor(Color.argb(215, 26, 29, 35))
        cornerRadius = dp(12).toFloat()
        setStroke(dp(1), Color.argb(28, 255, 255, 255))
      }

      val optRow = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        background = optBg
        setPadding(dp(16), dp(14), dp(16), dp(14))
        layoutParams = LinearLayout.LayoutParams(
          LinearLayout.LayoutParams.MATCH_PARENT,
          LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply {
          bottomMargin = dp(8)
        }
      }

      val wordTv = TextView(this).apply {
        text = opt.word
        setTextColor(Color.parseColor("#F5F1E8"))
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f)
        typeface = Typeface.DEFAULT_BOLD
        layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
      }
      optRow.addView(wordTv)

      val hintTv = TextView(this).apply {
        text = opt.pinyin
        setTextColor(Color.parseColor("#9CA3AF"))
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        visibility = View.INVISIBLE
      }
      optRow.addView(hintTv)

      optionViews.add(Pair(optRow, opt))

      optRow.setOnClickListener {
        if (quizAnsweredLocked) return@setOnClickListener
        quizAnsweredLocked = true

        val isCorrect = opt.word == target.word
        speakWord(target.word)

        for ((rowView, rowOpt) in optionViews) {
          val bg = rowView.background as? GradientDrawable
          val pinyinHint = rowView.getChildAt(1) as? TextView
          pinyinHint?.visibility = View.VISIBLE
          if (rowOpt.word == target.word) {
            bg?.setColor(Color.argb(225, 20, 62, 42))
            bg?.setStroke(dp(1), Color.parseColor("#34D399"))
          } else if (rowOpt.word == opt.word && !isCorrect) {
            bg?.setColor(Color.argb(225, 92, 24, 28))
            bg?.setStroke(dp(1), Color.parseColor("#F87171"))
          }
        }

        if (isCorrect) {
          quizCorrectCount += 1
          progressTv.text = "$quizCorrectCount / $quizTargetCount"
          for (i in 0 until tickViews.size) {
            tickViews[i].setBackgroundColor(
              if (i < quizCorrectCount) Color.parseColor("#EDE8DF") else Color.argb(46, 255, 255, 255)
            )
          }
          feedbackTv.text = "Đúng · ${target.word} (${target.pinyin})"
          feedbackTv.setTextColor(Color.parseColor("#6EE7B7"))
        } else {
          recordWrongWord(this, target.word, target.pinyin, target.meaning)
          feedbackTv.text = "Sai · Đáp án: ${target.word} (${target.pinyin})"
          feedbackTv.setTextColor(Color.parseColor("#FCA5A5"))
        }
        feedbackTv.visibility = View.VISIBLE

        handler.postDelayed({
          if (quizOverlayRoot == null) return@postDelayed
          if (quizCorrectCount >= quizTargetCount) {
            dismissUnlockQuiz()
          } else {
            renderNextQuizQuestion()
          }
        }, if (isCorrect) 750L else 1200L)
      }

      card.addView(optRow)
    }

    card.addView(feedbackTv)
    container.addView(card)
  }

  private fun dp(value: Int): Int {
    return (value * resources.displayMetrics.density).toInt()
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Từ vựng màn hình nền",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Hiển thị từ vựng mờ trên màn hình chính"
        setShowBadge(false)
      }
      val nm = getSystemService(NotificationManager::class.java)
      nm.createNotificationChannel(channel)
    }
  }

  private fun buildNotification(): Notification {
    val stopIntent = Intent(this, HomeWordOverlayService::class.java).apply {
      action = ACTION_STOP
    }
    val stopPending = PendingIntent.getService(
      this,
      1,
      stopIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val openIntent = packageManager.getLaunchIntentForPackage(packageName)
    val openPending = if (openIntent != null) {
      PendingIntent.getActivity(
        this,
        0,
        openIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    } else null

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }

    val statusText = when {
      showWallpaperWords && unlockQuizEnabled -> "Màn hình nền + Khóa ôn $quizTargetCount câu"
      unlockQuizEnabled -> "Đang bật Khóa ôn $quizTargetCount câu: $lessonTitle"
      else -> "Đang học: $lessonTitle (${words.size} từ)"
    }

    builder
      .setContentTitle("Từ vựng màn hình nền")
      .setContentText(statusText)
      .setSmallIcon(android.R.drawable.ic_menu_info_details)
      .setOngoing(true)
      .addAction(
        Notification.Action.Builder(null, "Tắt", stopPending).build()
      )

    if (openPending != null) {
      builder.setContentIntent(openPending)
    }
    return builder.build()
  }
}
