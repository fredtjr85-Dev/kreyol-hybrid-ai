package com.baz.creole

import android.content.Context
import android.media.MediaPlayer
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.speech.tts.TextToSpeech
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * Cloud-first Haitian Creole (ht-HT) Voice Client for Android.
 *
 * - STT: Posts 16 kHz mono PCM WAV to `/api/chat/audio` (Groq whisper-large-v3)
 * - TTS: Uses `/api/tts` WAV when server TTS is enabled, otherwise falls back
 *        cleanly to Android TextToSpeech (ht-HT -> fr-HT -> fr-FR -> default).
 */
class BazCreoleVoiceClient(
    private val context: Context,
    private val apiBaseUrl: String = "https://kreyol-hybrid-ai.fjtrealestate.workers.dev",
) : TextToSpeech.OnInitListener {

    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    private var tts: TextToSpeech? = TextToSpeech(context, this)
    private var ttsReady = false
    private var mediaPlayer: MediaPlayer? = null

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) return
        val candidates = listOf(
            Locale("ht", "HT"),
            Locale("ht"),
            Locale("fr", "HT"),
            Locale.CANADA_FRENCH,
            Locale.FRANCE,
        )
        for (loc in candidates) {
            val res = tts?.isLanguageAvailable(loc) ?: TextToSpeech.LANG_NOT_SUPPORTED
            if (res >= TextToSpeech.LANG_AVAILABLE) {
                tts?.language = loc
                break
            }
        }
        tts?.setSpeechRate(0.94f)
        ttsReady = true
    }

    fun isOnline(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    suspend fun sendAudioTurn(wavFile: File): JSONObject = withContext(Dispatchers.IO) {
        val body = MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .addFormDataPart(
                "file",
                wavFile.name,
                wavFile.asRequestBody("audio/wav".toMediaType()),
            )
            .addFormDataPart("mode", "cloud_first")
            .build()

        val req = Request.Builder()
            .url("${apiBaseUrl.trimEnd('/')}/api/chat/audio")
            .post(body)
            .build()

        client.newCall(req).execute().use { resp ->
            val raw = resp.body?.string() ?: "{}"
            JSONObject(raw)
        }
    }

    suspend fun speak(text: String) = withContext(Dispatchers.IO) {
        if (text.isBlank()) return@withContext
        if (isOnline()) {
            try {
                val payload = JSONObject()
                    .put("text", text)
                    .put("include_audio_base64", true)
                val req = Request.Builder()
                    .url("${apiBaseUrl.trimEnd('/')}/api/tts")
                    .post(payload.toString().toRequestBody("application/json".toMediaType()))
                    .build()
                client.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val json = JSONObject(resp.body?.string() ?: "{}")
                        val b64 = json.optString("audio_base64", "")
                        if (b64.isNotEmpty()) {
                            val bytes = Base64.decode(b64, Base64.DEFAULT)
                            val tmp = File.createTempFile("baz_tts_", ".wav", context.cacheDir)
                            tmp.writeBytes(bytes)
                            withContext(Dispatchers.Main) {
                                mediaPlayer?.release()
                                mediaPlayer = MediaPlayer().apply {
                                    setDataSource(tmp.absolutePath)
                                    setOnCompletionListener { tmp.delete() }
                                    prepare()
                                    start()
                                }
                            }
                            return@withContext
                        }
                    }
                }
            } catch (_: Exception) {
                // Fall back to device TextToSpeech below
            }
        }
        withContext(Dispatchers.Main) {
            if (ttsReady) {
                tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "baz_utterance")
            }
        }
    }

    fun release() {
        mediaPlayer?.release()
        mediaPlayer = null
        tts?.stop()
        tts?.shutdown()
        tts = null
    }
}
