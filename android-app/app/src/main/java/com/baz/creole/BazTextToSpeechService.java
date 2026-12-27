package com.baz.creole;

import android.media.AudioFormat;
import android.speech.tts.SynthesisCallback;
import android.speech.tts.SynthesisRequest;
import android.speech.tts.TextToSpeech;
import android.speech.tts.TextToSpeechService;
import android.util.Base64;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * System-wide Haitian Creole (ht-HT) TextToSpeechService for Android.
 * Zero external dependencies — selectable by other Android apps under Settings -> Text-to-speech output.
 */
public class BazTextToSpeechService extends TextToSpeechService {
    private static final String TTS_ENDPOINT = "https://kreyol-hybrid-ai.fjtrealestate.workers.dev/api/tts";

    @Override
    protected int onIsLanguageAvailable(String lang, String country, String variant) {
        if (lang == null) return TextToSpeech.LANG_NOT_SUPPORTED;
        String l = lang.toLowerCase();
        if (l.equals("ht") || l.equals("hat")) {
            if (country == null || country.isEmpty() || country.equalsIgnoreCase("HT")) {
                return TextToSpeech.LANG_COUNTRY_AVAILABLE;
            }
            return TextToSpeech.LANG_AVAILABLE;
        }
        return TextToSpeech.LANG_NOT_SUPPORTED;
    }

    @Override
    protected String[] onGetLanguage() {
        return new String[]{"ht", "HT", ""};
    }

    @Override
    protected int onLoadLanguage(String lang, String country, String variant) {
        return onIsLanguageAvailable(lang, country, variant);
    }

    @Override
    protected void onStop() {
        // Nothing persistent to cancel
    }

    @Override
    protected void onSynthesizeText(SynthesisRequest request, SynthesisCallback callback) {
        if (request == null || callback == null) return;
        CharSequence cs = request.getCharSequenceText();
        String text = cs == null ? "" : cs.toString().trim();
        if (text.isEmpty()) {
            callback.done();
            return;
        }

        byte[] pcm = fetchCloudPcm(text);
        if (pcm == null || pcm.length == 0) {
            callback.error();
            return;
        }

        callback.start(16000, AudioFormat.ENCODING_PCM_16BIT, 1);
        int maxChunk = callback.getMaxBufferSize();
        int offset = 0;
        while (offset < pcm.length) {
            int len = Math.min(maxChunk, pcm.length - offset);
            callback.audioAvailable(pcm, offset, len);
            offset += len;
        }
        callback.done();
    }

    private byte[] fetchCloudPcm(String text) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(TTS_ENDPOINT);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(20000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");

            String body = new JSONObject()
                    .put("text", text)
                    .put("include_audio_base64", true)
                    .toString();

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }
            if (conn.getResponseCode() != 200) return null;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            String b64 = new JSONObject(sb.toString()).optString("audio_base64", "");
            if (b64.isEmpty()) return null;
            byte[] wav = Base64.decode(b64, Base64.DEFAULT);
            if (wav.length <= 44) return null;
            byte[] pcm = new byte[wav.length - 44];
            System.arraycopy(wav, 44, pcm, 0, pcm.length);
            return pcm;
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
