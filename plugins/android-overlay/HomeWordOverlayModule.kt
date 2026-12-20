package com.aijsmobile.app.overlay

import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import org.json.JSONArray

class HomeWordOverlayModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "HomeWordOverlay"

  @ReactMethod
  fun hasOverlayPermission(promise: Promise) {
    try {
      promise.resolve(Settings.canDrawOverlays(reactContext))
    } catch (e: Exception) {
      promise.reject("ERR_OVERLAY_CHECK", e.message, e)
    }
  }

  @ReactMethod
  fun requestOverlayPermission(promise: Promise) {
    try {
      val intent = Intent(
        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
        Uri.parse("package:${reactContext.packageName}")
      ).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_OVERLAY_PERM", e.message, e)
    }
  }

  @ReactMethod
  fun hasUsageStatsPermission(promise: Promise) {
    try {
      val appOps = reactContext.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
      val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        appOps.unsafeCheckOpNoThrow(
          AppOpsManager.OPSTR_GET_USAGE_STATS,
          Process.myUid(),
          reactContext.packageName
        )
      } else {
        @Suppress("DEPRECATION")
        appOps.checkOpNoThrow(
          AppOpsManager.OPSTR_GET_USAGE_STATS,
          Process.myUid(),
          reactContext.packageName
        )
      }
      promise.resolve(mode == AppOpsManager.MODE_ALLOWED)
    } catch (e: Exception) {
      promise.reject("ERR_USAGE_CHECK", e.message, e)
    }
  }

  @ReactMethod
  fun requestUsageStatsPermission(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_USAGE_PERM", e.message, e)
    }
  }

  private fun applyConfigToPrefs(config: ReadableMap) {
    val prefs = reactContext.getSharedPreferences(
      HomeWordOverlayService.PREFS_NAME,
      Context.MODE_PRIVATE
    )
    val editor = prefs.edit()
    if (config.hasKey("lessonTitle")) {
      editor.putString(HomeWordOverlayService.KEY_LESSON_TITLE, config.getString("lessonTitle") ?: "Từ vựng")
    }
    if (config.hasKey("resetIndex") && config.getBoolean("resetIndex")) {
      editor.putInt(HomeWordOverlayService.KEY_CURRENT_INDEX, 0)
    }
    if (config.hasKey("intervalMs")) {
      editor.putLong(HomeWordOverlayService.KEY_INTERVAL_MS, config.getDouble("intervalMs").toLong())
    }
    if (config.hasKey("opacity")) {
      editor.putFloat(HomeWordOverlayService.KEY_OPACITY, config.getDouble("opacity").toFloat())
    }
    if (config.hasKey("fontSizeSp")) {
      editor.putFloat(HomeWordOverlayService.KEY_FONT_SIZE, config.getDouble("fontSizeSp").toFloat())
    }
    if (config.hasKey("columns")) {
      editor.putInt(HomeWordOverlayService.KEY_COLUMNS, config.getInt("columns"))
    }
    if (config.hasKey("position")) {
      editor.putString(HomeWordOverlayService.KEY_POSITION, config.getString("position") ?: "top")
    }
    if (config.hasKey("touchThrough")) {
      editor.putBoolean(HomeWordOverlayService.KEY_TOUCH_THROUGH, config.getBoolean("touchThrough"))
    }
    if (config.hasKey("showWallpaperWords")) {
      editor.putBoolean(HomeWordOverlayService.KEY_SHOW_WALLPAPER, config.getBoolean("showWallpaperWords"))
    }
    if (config.hasKey("unlockQuizEnabled")) {
      editor.putBoolean(HomeWordOverlayService.KEY_UNLOCK_QUIZ_ENABLED, config.getBoolean("unlockQuizEnabled"))
    }
    if (config.hasKey("unlockQuizTarget")) {
      editor.putInt(HomeWordOverlayService.KEY_UNLOCK_QUIZ_TARGET, config.getInt("unlockQuizTarget"))
    }
    if (config.hasKey("wordsJson")) {
      editor.putString(HomeWordOverlayService.KEY_WORDS_JSON, config.getString("wordsJson") ?: "[]")
    }
    if (config.hasKey("poolWordsJson")) {
      editor.putString(HomeWordOverlayService.KEY_POOL_JSON, config.getString("poolWordsJson") ?: "[]")
    }
    if (config.hasKey("quizWordsJson")) {
      editor.putString(HomeWordOverlayService.KEY_QUIZ_WORDS_JSON, config.getString("quizWordsJson") ?: "[]")
    }
    editor.apply()
  }

  @ReactMethod
  fun startOverlay(wordsJson: String, config: ReadableMap, promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(
        HomeWordOverlayService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      prefs.edit().putString(HomeWordOverlayService.KEY_WORDS_JSON, wordsJson).apply()
      applyConfigToPrefs(config)

      val intent = Intent(reactContext, HomeWordOverlayService::class.java).apply {
        action = HomeWordOverlayService.ACTION_START
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        reactContext.startForegroundService(intent)
      } else {
        reactContext.startService(intent)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_START_OVERLAY", e.message, e)
    }
  }

  @ReactMethod
  fun updateConfig(config: ReadableMap, promise: Promise) {
    try {
      applyConfigToPrefs(config)
      val prefs = reactContext.getSharedPreferences(
        HomeWordOverlayService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      if (prefs.getBoolean(HomeWordOverlayService.KEY_IS_RUNNING, false)) {
        val intent = Intent(reactContext, HomeWordOverlayService::class.java).apply {
          action = HomeWordOverlayService.ACTION_UPDATE_CONFIG
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          reactContext.startForegroundService(intent)
        } else {
          reactContext.startService(intent)
        }
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_UPDATE_OVERLAY", e.message, e)
    }
  }

  @ReactMethod
  fun testUnlockQuiz(wordsJson: String, config: ReadableMap, promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(
        HomeWordOverlayService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      if (wordsJson.isNotEmpty()) {
        prefs.edit().putString(HomeWordOverlayService.KEY_WORDS_JSON, wordsJson).apply()
      }
      applyConfigToPrefs(config)

      val intent = Intent(reactContext, HomeWordOverlayService::class.java).apply {
        action = HomeWordOverlayService.ACTION_SHOW_UNLOCK_QUIZ
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        reactContext.startForegroundService(intent)
      } else {
        reactContext.startService(intent)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_TEST_QUIZ", e.message, e)
    }
  }

  @ReactMethod
  fun resetPosition(promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(
        HomeWordOverlayService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      prefs.edit()
        .putInt(HomeWordOverlayService.KEY_POS_X, -1)
        .putInt(HomeWordOverlayService.KEY_POS_Y, -1)
        .apply()
      if (prefs.getBoolean(HomeWordOverlayService.KEY_IS_RUNNING, false)) {
        val intent = Intent(reactContext, HomeWordOverlayService::class.java).apply {
          action = HomeWordOverlayService.ACTION_UPDATE_CONFIG
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          reactContext.startForegroundService(intent)
        } else {
          reactContext.startService(intent)
        }
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_RESET_POS", e.message, e)
    }
  }

  @ReactMethod
  fun stopOverlay(promise: Promise) {
    try {
      val intent = Intent(reactContext, HomeWordOverlayService::class.java).apply {
        action = HomeWordOverlayService.ACTION_STOP
      }
      reactContext.startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_STOP_OVERLAY", e.message, e)
    }
  }

  @ReactMethod
  fun getStatus(promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(
        HomeWordOverlayService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      val map = Arguments.createMap().apply {
        putBoolean("isRunning", prefs.getBoolean(HomeWordOverlayService.KEY_IS_RUNNING, false))
        putInt("currentIndex", prefs.getInt(HomeWordOverlayService.KEY_CURRENT_INDEX, 0))
        putString("lessonTitle", prefs.getString(HomeWordOverlayService.KEY_LESSON_TITLE, "") ?: "")
        putBoolean("showWallpaperWords", prefs.getBoolean(HomeWordOverlayService.KEY_SHOW_WALLPAPER, true))
        putBoolean("unlockQuizEnabled", prefs.getBoolean(HomeWordOverlayService.KEY_UNLOCK_QUIZ_ENABLED, false))
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("ERR_STATUS_OVERLAY", e.message, e)
    }
  }

  @ReactMethod
  fun getWrongWords(promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(
        HomeWordOverlayService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      promise.resolve(prefs.getString(HomeWordOverlayService.KEY_WRONG_WORDS_JSON, "[]") ?: "[]")
    } catch (e: Exception) {
      promise.reject("ERR_GET_WRONG", e.message, e)
    }
  }

  @ReactMethod
  fun addWrongWord(word: String, pinyin: String, meaning: String, promise: Promise) {
    try {
      HomeWordOverlayService.recordWrongWord(reactContext, word, pinyin, meaning)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_ADD_WRONG", e.message, e)
    }
  }

  @ReactMethod
  fun removeWrongWord(word: String, promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(
        HomeWordOverlayService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      val arr = JSONArray(prefs.getString(HomeWordOverlayService.KEY_WRONG_WORDS_JSON, "[]") ?: "[]")
      val next = JSONArray()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        if (obj.optString("word") != word.trim()) {
          next.put(obj)
        }
      }
      prefs.edit().putString(HomeWordOverlayService.KEY_WRONG_WORDS_JSON, next.toString()).apply()
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_REMOVE_WRONG", e.message, e)
    }
  }

  @ReactMethod
  fun clearWrongWords(promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(
        HomeWordOverlayService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      prefs.edit().putString(HomeWordOverlayService.KEY_WRONG_WORDS_JSON, "[]").apply()
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_CLEAR_WRONG", e.message, e)
    }
  }
}
