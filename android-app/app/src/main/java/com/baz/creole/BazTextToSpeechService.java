package com.baz.creole;

import android.media.AudioFormat;
import android.speech.tts.SynthesisCallback;
import android.speech.tts.SynthesisRequest;
import android.speech.tts.TextToSpeech;
import android.speech.tts.TextToSpeechService;
import android.speech.tts.Voice;
import android.util.Log;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;

/**
 * System-wide Haitian Creole (ht-HT) TTS engine, Phase 2 native:
 * synthesis runs on-device via FatimanNativeEngine (onnxruntime-android).
 * No cloud fetch, no silent French fallback: native failure logs BAZ_TTS
 * and returns callback.error() with the reason in logcat.
 */
public class BazTextToSpeechService extends TextToSpeechService {
    private FatimanNativeEngine engine;

    @Override public void onCreate() {
        super.onCreate();
        engine = FatimanNativeEngine.get(this);
        engine.preloadAsync();
    }

    @Override protected int onIsLanguageAvailable(String lang, String country, String variant) {
        if (lang == null) return TextToSpeech.LANG_NOT_SUPPORTED;
        String l = lang.toLowerCase(Locale.ROOT);
        if (l.equals("ht") || l.equals("hat")) {
            if (country == null || country.isEmpty() || country.equalsIgnoreCase("HT"))
                return TextToSpeech.LANG_COUNTRY_AVAILABLE;
            return TextToSpeech.LANG_AVAILABLE;
        }
        return TextToSpeech.LANG_NOT_SUPPORTED;
    }
    @Override protected String[] onGetLanguage() { return new String[]{"ht", "HT", ""}; }
    @Override protected int onLoadLanguage(String lang, String country, String variant) {
        return onIsLanguageAvailable(lang, country, variant);
    }
    @Override protected List<Voice> onGetVoices() {
        List<Voice> voices = new ArrayList<>();
        for (int i = 0; i < FatimanNativeEngine.VOICE_IDS.length; i++) {
            voices.add(new Voice(FatimanNativeEngine.VOICE_IDS[i], new Locale("ht", "HT"),
                Voice.QUALITY_HIGH, Voice.LATENCY_NORMAL, false, new HashSet<>()));
        }
        return voices;
    }
    @Override protected int onIsValidVoiceName(String voiceName) {
        for (String id : FatimanNativeEngine.VOICE_IDS) if (id.equals(voiceName)) return TextToSpeech.SUCCESS;
        return TextToSpeech.ERROR;
    }
    @Override protected int onLoadVoice(String voiceName) { return onIsValidVoiceName(voiceName); }
    @Override protected void onStop() { if (engine != null) engine.stop(); }

    @Override protected void onSynthesizeText(SynthesisRequest request, SynthesisCallback callback) {
        if (request == null || callback == null) return;
        CharSequence cs = request.getCharSequenceText();
        String text = cs == null ? "" : cs.toString().trim();
        if (text.isEmpty()) { callback.done(); return; }
        String voice = FatimanNativeEngine.normalizeVoice(request.getVoiceName());
        float rate = request.getSpeechRate() > 0 ? request.getSpeechRate() / 100f : FatimanNativeEngine.DEFAULT_RATE;
        float pitch = request.getPitch() > 0 ? request.getPitch() / 100f : FatimanNativeEngine.DEFAULT_PITCH;
        // SynthesisCallback has one sample-rate knob, so rate folds into the
        // resample factor here (bridge AudioTrack path keeps them separate).
        try {
            float[] samples = engine.synthesize(text, voice, 0.82);
            byte[] pcm = FatimanNativeEngine.toPcm16(samples, 1f, pitch * rate);
            callback.start(engine.sampleRate(), AudioFormat.ENCODING_PCM_16BIT, 1);
            int max = callback.getMaxBufferSize();
            for (int off = 0; off < pcm.length; off += max)
                callback.audioAvailable(pcm, off, Math.min(max, pcm.length - off));
            callback.done();
        } catch (Exception e) {
            Log.e(FatimanNativeEngine.TAG, "system TTS native synthesis FAILED voice=" + voice + ": " + e, e);
            callback.error();
        }
    }
}
