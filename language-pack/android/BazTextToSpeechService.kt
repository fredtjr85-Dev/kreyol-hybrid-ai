package com.baz.creole

import android.media.AudioFormat
import android.speech.tts.SynthesisCallback
import android.speech.tts.SynthesisRequest
import android.speech.tts.TextToSpeech
import android.speech.tts.TextToSpeechService
import android.util.Base64
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * System-wide Android TextToSpeechService for Haitian Creole (ht-HT).
 *
 * Strategy: LOCAL_FIRST_THEN_CLOUD for external system apps.
 * Hook your local ONNX/MMS-TTS PCM synthesizer into `synthesizeLocalPcm()`;
 * when unavailable, this service falls back cleanly to the BAZ `/api/tts` cloud endpoint.
 */
class BazTextToSpeechService : TextToSpeechService() {

    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    private val apiBaseUrl = "https://kreyol-hybrid-ai.fjtrealestate.workers.dev"

    override fun onIsLanguageAvailable(lang: String?, country: String?, variant: String?): Int {
        return when (lang?.lowercase()) {
            "ht", "hat" -> {
                if (country.isNullOrEmpty() || country.equals("HT", ignoreCase = true)) {
                    TextToSpeech.LANG_COUNTRY_AVAILABLE
                } else {
                    TextToSpeech.LANG_AVAILABLE
                }
            }
            else -> TextToSpeech.LANG_NOT_SUPPORTED
        }
    }

    override fun onGetLanguage(): Array<String> = arrayOf("ht", "HT", "")

    override fun onLoadLanguage(lang: String?, country: String?, variant: String?): Int {
        return onIsLanguageAvailable(lang, country, variant)
    }

    override fun onStop() {
        // Cancel any active local synthesis if hooked
    }

    /**
     * Override or plug in local ONNX Runtime / Sherpa-ONNX MMS-TTS here for 100% offline PCM.
     * Return raw 16 kHz mono int16 PCM bytes (no WAV header), or null to fall back to cloud.
     */
    protected open fun synthesizeLocalPcm(text: String): ByteArray? = null

    override fun onSynthesizeText(request: SynthesisRequest?, callback: SynthesisCallback?) {
        val text = request?.charSequenceText?.toString()?.trim().orEmpty()
        if (text.isEmpty() || callback == null) {
            callback?.done()
            return
        }

        // 1. Local-first synthesis
        var pcm: ByteArray? = synthesizeLocalPcm(text)

        // 2. Cloud fallback (/api/tts returning 16 kHz mono WAV)
        if (pcm == null) {
            pcm = fetchCloudPcm(text)
        }

        if (pcm == null || pcm.isEmpty()) {
            callback.error()
            return
        }

        callback.start(16000, AudioFormat.ENCODING_PCM_16BIT, 1)
        val maxChunk = callback.maxBufferSize
        var offset = 0
        while (offset < pcm.size) {
            val len = minOf(maxChunk, pcm.size - offset)
            callback.audioAvailable(pcm, offset, len)
            offset += len
        }
        callback.done()
    }

    private fun fetchCloudPcm(text: String): ByteArray? {
        return try {
            val payload = JSONObject()
                .put("text", text)
                .put("include_audio_base64", true)
            val req = Request.Builder()
                .url("$apiBaseUrl/api/tts")
                .post(payload.toString().toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val b64 = JSONObject(resp.body?.string() ?: "{}").optString("audio_base64", "")
                if (b64.isEmpty()) return null
                val wav = Base64.decode(b64, Base64.DEFAULT)
                // Strip standard 44-byte RIFF WAV header for raw PCM_16BIT stream
                if (wav.size > 44) wav.copyOfRange(44, wav.size) else null
            }
        } catch (_: Exception) {
            null
        }
    }
}
