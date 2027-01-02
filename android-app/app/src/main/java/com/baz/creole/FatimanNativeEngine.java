package com.baz.creole;

import android.content.Context;
import android.content.res.AssetManager;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.util.Log;
import ai.onnxruntime.OnnxJavaType;
import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OnnxValue;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;

/**
 * Phase 2 native Fatiman-TTS-v2-onnx engine (onnxruntime-android, CPU EP).
 * Port of web/sdk/fatiman-onnx.js graph loop, evidenced 1:1 from that file:
 * text_conditioner -> voice-prefix KV -> flow_lm_main_kv_q4 (append-only KV,
 * EOS logit > -4 x3) -> flow_lm_flow one-step LSD head -> mimi_decoder
 * streaming state manifest. No WebView/WASM, no silent fallback: every
 * failure is logged under BAZ_TTS and reported to the listener/caller.
 * Models: assets/fatiman-onnx/ copied once to app storage so ORT can mmap
 * the 182 MB flow_lm_main_kv_q4.onnx from a real file path.
 */
public final class FatimanNativeEngine {
    public static final String TAG = "BAZ_TTS";
    public static final String[] VOICE_IDS = {
        "female1","female2","female3","female4","female5","female6","man1","man2","man3"};
    public static final String[] VOICE_LABELS = {
        "Fanm 1","Fanm 2","Fanm 3","Fanm 4","Fanm 5","Fanm 6","Gason 1","Gason 2","Gason 3"};
    public static final String DEFAULT_VOICE = "female2"; // Fanm 2
    public static final float DEFAULT_RATE = 0.95f;
    public static final float DEFAULT_PITCH = 0.90f;
    private static final String ASSET_DIR = "fatiman-onnx";
    private static final String[] MODEL_FILES = {
        "text_conditioner_int8.onnx","flow_lm_flow_int8.onnx",
        "mimi_decoder_int8.onnx","flow_lm_main_kv_q4.onnx"};
    private static final String[] META_FILES = {
        "bundle.json","tokenizer.json","bos_before_voice.f32","voices/voices.json"};

    public interface Listener {
        void onStarted(String id, String voiceId);
        void onFinished(String id, String voiceId);
        void onError(String id, String voiceId, String error);
        default void onCancelled(String id, String voiceId) { onFinished(id, voiceId); }
    }

    private static FatimanNativeEngine instance;
    public static synchronized FatimanNativeEngine get(Context ctx) {
        if (instance == null) instance = new FatimanNativeEngine(ctx.getApplicationContext());
        return instance;
    }
    public static String normalizeVoice(String v) {
        if (v != null) for (String id : VOICE_IDS) if (id.equals(v.trim())) return id;
        return DEFAULT_VOICE;
    }

    private final Context ctx;
    private final ExecutorService exec = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "baz-fatiman-native"); t.setPriority(Thread.NORM_PRIORITY); return t;
    });
    private OrtEnvironment env;
    private OrtSession textCond, flowHead, mimi, flowLm; // sequential load, largest last
    private JSONObject bundle;
    private Map<String, float[]> vocab; // piece -> {id, score}
    private Map<Integer, Integer> byteMap;
    private float[] bosBeforeVoice;
    private final Map<String, KvPrefix> voicePrefixes = new HashMap<>();
    private volatile boolean loaded = false;
    private volatile boolean loading = false;
    private volatile String lastError = "";
    private volatile boolean stopRequested = false;
    private final java.util.concurrent.atomic.AtomicInteger generation = new java.util.concurrent.atomic.AtomicInteger();
    private final java.util.concurrent.locks.ReentrantLock synthLock = new java.util.concurrent.locks.ReentrantLock();
    private volatile java.util.concurrent.BlockingQueue<byte[]> currentQueue;
    private volatile AudioTrack streamTrack;
    static final class CancelledException extends Exception { CancelledException(){super("cancelled");} }
    private void checkCancelled(int gen) throws CancelledException {
        if (gen != generation.get() || stopRequested) throw new CancelledException();
    }
    private volatile AudioTrack currentTrack;
    private int sampleRate = 24000;
    // 269 spec9 native prewarm: bounded PCM cache. JS prepares sentence N+1
    // while N plays; speakAsync consumes hits instead of re-synthesizing.
    // Key includes chunk+voice+rate+pitch. stop() cancels pending prewarm
    // work (generation check) but keeps the bounded cache for resume/retry.
    private static final int PREWARM_MAX_ENTRIES = 8;
    private static final long PREWARM_MAX_BYTES = 8L * 1024 * 1024;
    private final java.util.LinkedHashMap<String, byte[]> prewarmCache =
        new java.util.LinkedHashMap<>(16, 0.75f, true);
    private long prewarmBytes = 0;
    private final java.util.concurrent.atomic.AtomicInteger prewarmGen =
        new java.util.concurrent.atomic.AtomicInteger();
    private volatile int prewarmPrepared = 0, prewarmHits = 0, prewarmMisses = 0;
    private static String prewarmKey(String chunk, String voice, float r, float p) {
        return voice + "|" + r + "|" + p + "|" + chunk;
    }
    private synchronized byte[] prewarmGet(String key) { return prewarmCache.get(key); }
    private synchronized void prewarmPut(String key, byte[] pcm) {
        byte[] old = prewarmCache.put(key, pcm);
        prewarmBytes += pcm.length - (old != null ? old.length : 0);
        while (prewarmCache.size() > PREWARM_MAX_ENTRIES || prewarmBytes > PREWARM_MAX_BYTES) {
            java.util.Iterator<java.util.Map.Entry<String, byte[]>> it =
                prewarmCache.entrySet().iterator();
            if (!it.hasNext()) break;
            java.util.Map.Entry<String, byte[]> eldest = it.next();
            prewarmBytes -= eldest.getValue().length; it.remove();
        }
    }
    public String prewarmDiag() {
        synchronized (this) {
            return "prewarm prepared=" + prewarmPrepared + " hits=" + prewarmHits
                + " misses=" + prewarmMisses + " cache=" + prewarmCache.size()
                + "/" + PREWARM_MAX_ENTRIES + " bytes=" + prewarmBytes;
        }
    }
    /** Synthesize ahead into the bounded cache; never plays audio. */
    public void prewarmAsync(String text, String voiceId, float rate, float pitch) {
        if (text == null || text.trim().isEmpty()) return;
        final String voice = normalizeVoice(voiceId);
        final float r = rate > 0 ? Math.max(0.6f, Math.min(1.5f, rate)) : DEFAULT_RATE;
        final float p = pitch > 0 ? Math.max(0.7f, Math.min(1.3f, pitch)) : DEFAULT_PITCH;
        final int pg = prewarmGen.get();
        exec.execute(() -> {
            synthLock.lock();
            try {
                String spoken = FatimanNormalize.normalize(text);
                for (String chunk : splitSentences(spoken)) {
                    if (pg != prewarmGen.get()) return; // superseded by stop/new turn
                    String key = prewarmKey(chunk, voice, r, p);
                    if (prewarmGet(key) != null) continue;
                    float[] samples = synthesizeGen(chunk, voice, 0.82,
                        generation.get(), new Random());
                    byte[] pcm = toPcm16(samples, r, p); fadeInOut(pcm);
                    prewarmPut(key, pcm); prewarmPrepared++;
                    Log.i(TAG, "prewarm prepared chars=" + chunk.length()
                        + " cache=" + prewarmCache.size());
                }
            } catch (Exception e) {
                Log.w(TAG, "prewarm failed (non-fatal): " + e);
            } finally { synthLock.unlock(); }
        });
    }

    private FatimanNativeEngine(Context ctx) { this.ctx = ctx; }

    public boolean isLoaded() { return loaded; }
    public String lastError() { return lastError; }
    public int sampleRate() { return sampleRate; }
    public boolean hasEmbeddedModel() {
        try (InputStream is = ctx.getAssets().open(ASSET_DIR + "/bundle.json")) { return is != null; }
        catch (Exception e) { Log.w(TAG, "hasEmbeddedModel=false: " + e); return false; }
    }
    /** Gate format (Handoff 1/2): must read "native loaded=true" once the
     *  native sessions are up — never a wasm field on the native path. */
    public String diag() {
        return "native loaded=" + loaded + " loading=" + loading
            + " embedded=" + hasEmbeddedModel() + " voice=" + DEFAULT_VOICE
            + " " + prewarmDiag()
            + (lastError.isEmpty() ? "" : " error=" + lastError);
    }

    // ---------- model staging: assets -> app storage (mmap-able paths) ----------
    private File stageFile(String rel) throws IOException {
        File out = new File(new File(ctx.getFilesDir(), ASSET_DIR), rel);
        if (out.isFile() && out.length() > 0) return out;
        out.getParentFile().mkdirs();
        File tmp = new File(out.getParentFile(), out.getName() + ".tmp");
        long t0 = System.currentTimeMillis(); long total = 0;
        try (InputStream is = ctx.getAssets().open(ASSET_DIR + "/" + rel);
             OutputStream os = new BufferedOutputStream(new FileOutputStream(tmp))) {
            byte[] buf = new byte[1 << 20]; int n;
            while ((n = is.read(buf)) > 0) { os.write(buf, 0, n); total += n; }
        }
        if (!tmp.renameTo(out)) throw new IOException("rename failed for " + rel);
        Log.i(TAG, "staged " + rel + " bytes=" + total + " ms=" + (System.currentTimeMillis() - t0));
        return out;
    }
    private byte[] readStaged(String rel) throws IOException {
        File f = stageFile(rel); byte[] b = new byte[(int) f.length()];
        try (InputStream is = new FileInputStream(f)) {
            int off = 0, n; while (off < b.length && (n = is.read(b, off, b.length - off)) > 0) off += n;
        } return b;
    }

    public synchronized void ensureLoaded() throws Exception {
        if (loaded) return;
        if (loading) { while (loading) Thread.sleep(50); if (loaded) return; throw new Exception(lastError); }
        loading = true;
        try {
            long t0 = System.currentTimeMillis();
            if (!hasEmbeddedModel()) throw new Exception("Fatiman model not embedded in APK (assets/fatiman-onnx/bundle.json missing)");
            bundle = new JSONObject(new String(readStaged("bundle.json"), StandardCharsets.UTF_8));
            sampleRate = bundle.optInt("sample_rate", 24000);
            buildVocab(new JSONObject(new String(readStaged("tokenizer.json"), StandardCharsets.UTF_8)));
            bosBeforeVoice = f32(readStaged("bos_before_voice.f32"));
            env = OrtEnvironment.getEnvironment();
            // Sequential, smallest first, 182MB flow LM last (low-RAM order from JS).
            textCond = createSession(MODEL_FILES[0], 1);
            flowHead = createSession(MODEL_FILES[1], 1);
            mimi     = createSession(MODEL_FILES[2], 1);
            flowLm   = createSession(MODEL_FILES[3], Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() - 1)));
            loaded = true; lastError = "";
            Log.i(TAG, "native sessions loaded ms=" + (System.currentTimeMillis() - t0)
                + " sr=" + sampleRate + " vocab=" + vocab.size());
        } catch (Exception e) {
            lastError = String.valueOf(e);
            Log.e(TAG, "native load FAILED (no fallback taken here): " + e, e);
            closeSessions();
            throw e;
        } finally { loading = false; }
    }
    private OrtSession createSession(String rel, int intraThreads) throws Exception {
        File f = stageFile(rel);
        long t0 = System.currentTimeMillis();
        OrtSession.SessionOptions opts = new OrtSession.SessionOptions();
        opts.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
        opts.setIntraOpNumThreads(Math.max(1, Math.min(4, intraThreads))); Log.i(TAG, "session threads " + rel + " intra=" + intraThreads);
        opts.setInterOpNumThreads(1);
        OrtSession s = env.createSession(f.getAbsolutePath(), opts);
        Log.i(TAG, "session " + rel + " bytes=" + f.length() + " ms=" + (System.currentTimeMillis() - t0)
            + " inputs=" + s.getInputNames() + " outputs=" + s.getOutputNames());
        return s;
    }
    private void closeSessions() {
        for (OrtSession s : new OrtSession[]{textCond, flowHead, mimi, flowLm})
            if (s != null) try { s.close(); } catch (Exception ignored) {}
        textCond = flowHead = mimi = flowLm = null; loaded = false; voicePrefixes.clear();
    }
    public void preloadAsync() {
        exec.execute(() -> {
            synthLock.lock();
            try {
                ensureLoaded();
                int layers = bundle.optJSONObject("kv") != null ? bundle.optJSONObject("kv").optInt("layers", 24) : 24;
                int dim = bundle.optInt("conditioning_dim", 1024);
                voicePrefix(DEFAULT_VOICE, dim, layers);
            } catch (Exception e) {
                Log.e(TAG, "preload failed: " + e);
            } finally {
                synthLock.unlock();
            }
        });
    }

    // ---------- tokenizer: SentencePiece unigram DP + UTF-8 byte fallback (JS port) ----------
    private void buildVocab(JSONObject tok) {
        vocab = new HashMap<>(); byteMap = new HashMap<>();
        JSONArray pieces = tok.optJSONObject("model") != null
            ? tok.optJSONObject("model").optJSONArray("vocab") : null;
        if (pieces == null) return;
        Pattern bp = Pattern.compile("^<0x([0-9A-Fa-f]{2})>$");
        for (int i = 0; i < pieces.length(); i++) {
            Object e = pieces.opt(i); String piece; double score = 0;
            if (e instanceof JSONArray) { piece = ((JSONArray) e).optString(0, null); score = ((JSONArray) e).optDouble(1, 0); }
            else piece = e instanceof String ? (String) e : null;
            if (piece == null) continue;
            vocab.put(piece, new float[]{i, (float) score});
            Matcher m = bp.matcher(piece);
            if (m.matches()) byteMap.put(Integer.parseInt(m.group(1), 16), i);
        }
    }
    List<Long> encodeText(String text) {
        List<Long> all = new ArrayList<>();
        String clean = text.trim().replaceAll("\\s+", " ");
        if (clean.isEmpty()) return all;
        for (String word : clean.split(" ")) {
            int[] cps = ("\u2581" + word).codePoints().toArray();
            String[] chars = Arrays.stream(cps).mapToObj(cp -> new String(Character.toChars(cp))).toArray(String[]::new);
            int n = chars.length;
            double[] dp = new double[n + 1]; Arrays.fill(dp, -1e18); dp[0] = 0;
            int[] back = new int[n + 1]; List<Long>[] tokIds = new List[n + 1];
            for (int i = 0; i < n; i++) {
                if (dp[i] <= -1e17) continue;
                StringBuilder piece = new StringBuilder();
                for (int j = i; j < Math.min(n, i + 24); j++) {
                    piece.append(chars[j]);
                    float[] info = vocab.get(piece.toString());
                    if (info != null && dp[i] + info[1] > dp[j + 1]) {
                        dp[j + 1] = dp[i] + info[1]; back[j + 1] = i;
                        tokIds[j + 1] = Collections.singletonList((long) info[0]);
                    }
                }
                if (dp[i + 1] <= -1e17) { // byte fallback so ò/è/ç never become <unk>
                    dp[i + 1] = dp[i] - 20; back[i + 1] = i;
                    tokIds[i + 1] = charFallback(chars[i]);
                }
            }
            List<Long> wordIds = new ArrayList<>();
            for (int pos = n; pos > 0; pos = back[pos]) {
                List<Long> a = tokIds[pos] != null ? tokIds[pos] : Collections.singletonList(0L);
                for (int k = a.size() - 1; k >= 0; k--) wordIds.add(a.get(k));
            }
            Collections.reverse(wordIds); all.addAll(wordIds);
        }
        return all;
    }
    private List<Long> charFallback(String ch) {
        byte[] bytes = ch.getBytes(StandardCharsets.UTF_8);
        List<Long> ids = new ArrayList<>();
        for (byte b : bytes) {
            Integer id = byteMap.get(b & 0xFF);
            if (id == null) return Collections.singletonList(0L);
            ids.add(id.longValue());
        }
        return ids.isEmpty() ? Collections.singletonList(0L) : ids;
    }

    // ---------- tensor plumbing (copies out of Result before close) ----------
    static final class T {
        float[] f; long[] l; byte[] b; long[] shape; OnnxJavaType type;
        static T f(float[] d, long... s) { T t = new T(); t.f = d; t.shape = s; t.type = OnnxJavaType.FLOAT; return t; }
        static T l(long[] d, long... s) { T t = new T(); t.l = d; t.shape = s; t.type = OnnxJavaType.INT64; return t; }
        static T bool(byte[] d, long... s) { T t = new T(); t.b = d; t.shape = s; t.type = OnnxJavaType.BOOL; return t; }
    }
    private Map<String, T> run(OrtSession s, Map<String, T> feeds) throws Exception {
        Map<String, OnnxTensor> in = new HashMap<>();
        try {
            for (Map.Entry<String, T> e : feeds.entrySet()) {
                T t = e.getValue();
                OnnxTensor ot;
                if (t.type == OnnxJavaType.INT64)
                    ot = OnnxTensor.createTensor(env, LongBuffer.wrap(t.l), t.shape);
                else if (t.type == OnnxJavaType.BOOL)
                    ot = OnnxTensor.createTensor(env, ByteBuffer.wrap(t.b), t.shape, OnnxJavaType.BOOL);
                else
                    ot = OnnxTensor.createTensor(env, FloatBuffer.wrap(t.f), t.shape);
                in.put(e.getKey(), ot);
            }
            Map<String, T> out = new HashMap<>();
            try (OrtSession.Result r = s.run(in)) {
                for (String name : s.getOutputNames()) {
                    Optional<OnnxValue> v = r.get(name);
                    if (!v.isPresent() || !(v.get() instanceof OnnxTensor)) continue;
                    OnnxTensor ot = (OnnxTensor) v.get();
                    T t = new T(); t.shape = ot.getInfo().getShape(); t.type = ot.getInfo().type;
                    if (t.type == OnnxJavaType.INT64) {
                        LongBuffer lb = ot.getLongBuffer(); t.l = new long[lb.remaining()]; lb.get(t.l);
                    } else if (t.type == OnnxJavaType.BOOL) {
                        ByteBuffer bb = ot.getByteBuffer(); t.b = new byte[bb.remaining()]; bb.get(t.b);
                    } else {
                        FloatBuffer fb = ot.getFloatBuffer(); t.f = new float[fb.remaining()]; fb.get(t.f);
                    }
                    out.put(name, t);
                }
            }
            return out;
        } finally { for (OnnxTensor ot : in.values()) try { ot.close(); } catch (Exception ignored) {} }
    }
    private static float[] f32(byte[] b) {
        FloatBuffer fb = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();
        float[] f = new float[fb.remaining()]; fb.get(f); return f;
    }
    private static T concatKv(T prev, T next) {
        if (prev == null || prev.f.length == 0) return next;
        if (next == null || next.f.length == 0) return prev;
        float[] merged = Arrays.copyOf(prev.f, prev.f.length + next.f.length);
        System.arraycopy(next.f, 0, merged, prev.f.length, next.f.length);
        long heads = prev.shape.length > 2 ? prev.shape[2] : 16;
        long headDim = prev.shape.length > 3 ? prev.shape[3] : 64;
        return T.f(merged, 1, prev.shape[1] + next.shape[1], heads, headDim);
    }
    private static final class KvPrefix { List<T> k, v; }

    private KvPrefix voicePrefix(String voice, int dim, int layers) throws Exception {
        KvPrefix cached = voicePrefixes.get(voice);
        if (cached != null) return cached;
        float[] voiceF32 = f32(readStaged("voices/" + voice + ".f32"));
        int frames = voiceF32.length / dim, total = 1 + frames;
        float[] combined = new float[total * dim];
        System.arraycopy(bosBeforeVoice, 0, combined, 0, Math.min(dim, bosBeforeVoice.length));
        System.arraycopy(voiceF32, 0, combined, dim, frames * dim);
        Map<String, T> feeds = new HashMap<>();
        int latentDim = bundle.optInt("latent_dim", 32);
        feeds.put("sequence", T.f(new float[0], 1, 0, latentDim));
        feeds.put("text_embeddings", T.f(combined, 1, total, dim));
        for (int i = 0; i < layers; i++) {
            feeds.put("past_k_" + i, T.f(new float[0], 1, 0, 16, 64));
            feeds.put("past_v_" + i, T.f(new float[0], 1, 0, 16, 64));
        }
        Map<String, T> out = run(flowLm, feeds);
        KvPrefix p = new KvPrefix(); p.k = new ArrayList<>(); p.v = new ArrayList<>();
        for (int i = 0; i < layers; i++) { p.k.add(out.get("new_k_" + i)); p.v.add(out.get("new_v_" + i)); }
        voicePrefixes.put(voice, p);
        Log.i(TAG, "voice prefix ready voice=" + voice + " frames=" + total);
        return p;
    }

    /** Full synthesis. Returns mono float PCM at sampleRate(). Throws on any failure. */
    public float[] synthesize(String rawText, String voiceId, double temperature) throws Exception {
        return synthesizeGen(rawText, voiceId, temperature, generation.get(), new Random());
    }
    float[] synthesizeGen(String rawText, String voiceId, double temperature, int gen, Random rnd) throws Exception {
        ensureLoaded(); checkCancelled(gen);
        String voice = normalizeVoice(voiceId);
        String spoken = FatimanNormalize.normalize(rawText);
        if (spoken.isEmpty()) throw new Exception("Pa gen tèks pou li");
        long t0 = System.currentTimeMillis();
        List<Long> ids = encodeText(spoken);
        if (ids.isEmpty()) throw new Exception("Tokenizer pa pwodui okenn token");
        Log.i(TAG, "synthesize voice=" + voice + " chars=" + spoken.length() + " tokens=" + ids.size()
            + " text=\"" + spoken.substring(0, Math.min(80, spoken.length())) + "\"");
        int layers = bundle.optJSONObject("kv") != null ? bundle.optJSONObject("kv").optInt("layers", 24) : 24;
        int dim = bundle.optInt("conditioning_dim", 1024);
        int latentDim = bundle.optInt("latent_dim", 32);
        double temp = Math.max(0.55, Math.min(0.92, temperature));

        long[] idArr = ids.stream().mapToLong(Long::longValue).toArray();
        Map<String, T> tcFeeds = new HashMap<>();
        tcFeeds.put("token_ids", T.l(idArr, 1, idArr.length));
        Map<String, T> tcOut = run(textCond, tcFeeds);
        T textEmb = tcOut.get(textCond.getOutputNames().iterator().next());

        KvPrefix prefix = voicePrefix(voice, dim, layers);
        List<T> curK = new ArrayList<>(prefix.k), curV = new ArrayList<>(prefix.v);
        Map<String, T> feeds = new HashMap<>();
        feeds.put("sequence", T.f(new float[0], 1, 0, latentDim));
        feeds.put("text_embeddings", textEmb);
        for (int i = 0; i < layers; i++) { feeds.put("past_k_" + i, curK.get(i)); feeds.put("past_v_" + i, curV.get(i)); }
        Map<String, T> out = run(flowLm, feeds);
        for (int i = 0; i < layers; i++) {
            curK.set(i, concatKv(curK.get(i), out.get("new_k_" + i)));
            curV.set(i, concatKv(curV.get(i), out.get("new_v_" + i)));
        }

        List<float[]> latents = new ArrayList<>();
        int maxFrames = Math.min(260, Math.max(40, ids.size() * 6));
        float[] prevLatent = new float[latentDim]; Arrays.fill(prevLatent, Float.NaN);
        int eosSeen = 0;
        for (int step = 0; step < maxFrames; step++) {
            checkCancelled(gen);
            feeds = new HashMap<>();
            feeds.put("sequence", T.f(prevLatent.clone(), 1, 1, latentDim));
            feeds.put("text_embeddings", T.f(new float[0], 1, 0, dim));
            for (int i = 0; i < layers; i++) { feeds.put("past_k_" + i, curK.get(i)); feeds.put("past_v_" + i, curV.get(i)); }
            out = run(flowLm, feeds);
            for (int i = 0; i < layers; i++) {
                curK.set(i, concatKv(curK.get(i), out.get("new_k_" + i)));
                curV.set(i, concatKv(curV.get(i), out.get("new_v_" + i)));
            }
            T cond = out.get("conditioning");
            double eos = out.containsKey("eos_logit") && out.get("eos_logit").f.length > 0
                ? out.get("eos_logit").f[0] : -10;
            float[] x = new float[latentDim];
            for (int j = 0; j < latentDim; j++) x[j] = (float) (rnd.nextGaussian() * temp);
            Map<String, T> flowFeeds = new HashMap<>();
            flowFeeds.put("c", cond);
            flowFeeds.put("s", T.f(new float[]{0f}, 1, 1));
            flowFeeds.put("t", T.f(new float[]{1f}, 1, 1));
            flowFeeds.put("x", T.f(x, 1, latentDim));
            Map<String, T> flowOut = run(flowHead, flowFeeds);
            float[] v = flowOut.get(flowHead.getOutputNames().iterator().next()).f;
            float[] next = new float[latentDim];
            for (int j = 0; j < latentDim; j++) next[j] = x[j] + v[j];
            latents.add(next); prevLatent = next;
            if (eos > -4 && ++eosSeen >= 3) break;
        }
        Log.i(TAG, "latents=" + latents.size() + " genMs=" + (System.currentTimeMillis() - t0));

        // Mimi streaming decode with manifest state (JS port).
        JSONArray manifest = bundle.optJSONArray("mimi_state_manifest");
        Map<String, T> state = initMimiState(manifest);
        // Latent input = the one input that is not a manifest state tensor
        // (Java getInputNames() is a Set; do not rely on iteration order).
        String latentIn = null;
        for (String inName : mimi.getInputNames()) if (!state.containsKey(inName)) { latentIn = inName; break; }
        if (latentIn == null) throw new Exception("mimi latent input not found in " + mimi.getInputNames());
        String audioOut = mimi.getOutputNames().iterator().next();
        List<float[]> chunks = new ArrayList<>(); int totalSamples = 0;
        for (float[] latent : latents) {
            checkCancelled(gen);
            Map<String, T> mf = new HashMap<>(state);
            mf.put(latentIn, T.f(latent, 1, 1, latentDim));
            Map<String, T> mOut = run(mimi, mf);
            float[] chunk = mOut.get(audioOut).f.clone();
            chunks.add(chunk); totalSamples += chunk.length;
            if (manifest != null) for (int i = 0; i < manifest.length(); i++) {
                JSONObject item = manifest.optJSONObject(i);
                T nxt = mOut.get(item.optString("output_name"));
                if (nxt != null) state.put(item.optString("input_name"), nxt);
            }
        }
        float[] pcm = new float[totalSamples]; int off = 0;
        for (float[] c : chunks) { System.arraycopy(c, 0, pcm, off, c.length); off += c.length; }
        Log.i(TAG, "synthesize done samples=" + totalSamples + " totalMs=" + (System.currentTimeMillis() - t0));
        return pcm;
    }
    private Map<String, T> initMimiState(JSONArray manifest) {
        Map<String, T> st = new HashMap<>();
        if (manifest == null) return st;
        for (int i = 0; i < manifest.length(); i++) {
            JSONObject item = manifest.optJSONObject(i); if (item == null) continue;
            JSONArray sh = item.optJSONArray("shape");
            long[] shape = new long[sh != null ? sh.length() : 0];
            int size = 1;
            for (int j = 0; j < shape.length; j++) { shape[j] = sh.optLong(j); size *= (int) shape[j]; }
            String dtype = item.optString("dtype"), fill = item.optString("fill");
            if ("bool".equals(dtype)) {
                byte[] a = new byte[size]; if ("ones".equals(fill)) Arrays.fill(a, (byte) 1);
                st.put(item.optString("input_name"), T.bool(a, shape));
            } else if ("int64".equals(dtype)) {
                st.put(item.optString("input_name"), T.l(new long[size], shape));
            } else {
                float[] a = new float[size];
                if ("ones".equals(fill)) Arrays.fill(a, 1f);
                if ("nan".equals(fill)) Arrays.fill(a, Float.NaN);
                st.put(item.optString("input_name"), T.f(a, shape));
            }
        }
        return st;
    }

    /** Float PCM -> PCM16 with mean removal + peak normalize (JS _encodePcm16Wav parity). */
    public static byte[] toPcm16(float[] samples, float rate, float pitch) {
        float[] s = resample(samples, Math.max(0.5f, Math.min(2f, pitch)));
        double mean = 0; for (float v : s) mean += v; mean = s.length > 0 ? mean / s.length : 0;
        double peak = 0; for (float v : s) peak = Math.max(peak, Math.abs(v - mean));
        double gain = peak > 1e-5 ? 0.95 / peak : 1.0;
        byte[] pcm = new byte[s.length * 2];
        for (int i = 0; i < s.length; i++) {
            double v = Math.max(-1, Math.min(1, (s[i] - mean) * gain));
            short sh = (short) (v < 0 ? v * 0x8000 : v * 0x7FFF);
            pcm[i * 2] = (byte) (sh & 0xFF); pcm[i * 2 + 1] = (byte) ((sh >> 8) & 0xFF);
        }
        return pcm;
    }
    static float[] resample(float[] in, float factor) {
        if (factor == 1f || in.length == 0) return in;
        int outLen = Math.max(1, (int) (in.length / factor));
        float[] out = new float[outLen];
        for (int i = 0; i < outLen; i++) {
            double pos = i * (double) factor; int j = (int) pos;
            double frac = pos - j;
            out[i] = j + 1 < in.length ? (float) (in[j] * (1 - frac) + in[j + 1] * frac) : in[in.length - 1];
        }
        return out;
    }

    /** Phase 2.1 A+B: generation-counter cancel + sentence-chunk streaming.
     *  Producer synthesizes chunk i+1 while player plays chunk i (MODE_STREAM).
     *  Stop = normal cancel: onCancelled, never onError/lastError. */
    public String speakAsync(String text, String voiceId, float rate, float pitch, Listener listener) {
        stopRequested = false;
        final int gen = generation.incrementAndGet();
        String id = "baz-native-" + gen + "-" + System.currentTimeMillis();
        String voice = normalizeVoice(voiceId);
        float r = rate > 0 ? Math.max(0.6f, Math.min(1.5f, rate)) : DEFAULT_RATE;
        float p = pitch > 0 ? Math.max(0.7f, Math.min(1.3f, pitch)) : DEFAULT_PITCH;
        final long t0 = System.currentTimeMillis();
        java.util.concurrent.ArrayBlockingQueue<byte[]> queue = new java.util.concurrent.ArrayBlockingQueue<>(6);
        currentQueue = queue;
        Thread player = new Thread(() -> playStream(queue, r, gen, id, voice, listener, t0), "baz-fatiman-player");
        player.setPriority(Thread.MAX_PRIORITY - 1); player.start();
        exec.execute(() -> {
            synthLock.lock();
            try {
                String spoken = FatimanNormalize.normalize(text == null ? "" : text);
                List<String> chunks = splitSentences(spoken);
                if (chunks.isEmpty()) throw new Exception("Pa gen tèks pou li");
                Random rnd = new Random(); double lockedGain = -1;
                for (int i = 0; i < chunks.size(); i++) {
                    checkCancelled(gen);
                    long cs = System.currentTimeMillis();
                    byte[] pcm = prewarmGet(prewarmKey(chunks.get(i), voice, r, p));
                    if (pcm != null) { prewarmHits++; }
                    else {
                        prewarmMisses++;
                        float[] samples = synthesizeGen(chunks.get(i), voice, 0.82, gen, rnd);
                        pcm = toPcm16(samples, r, p);
                        fadeInOut(pcm);
                    }
                    Log.i(TAG, "chunk gen=" + gen + " " + (i+1) + "/" + chunks.size()
                        + " chars=" + chunks.get(i).length() + " synthMs=" + (System.currentTimeMillis()-cs));
                    while (!queue.offer(pcm, 100, java.util.concurrent.TimeUnit.MILLISECONDS)) checkCancelled(gen);
                    if (i < chunks.size() - 1) {
                        byte[] silence = new byte[(int)(sampleRate * 0.09) * 2];
                        while (!queue.offer(silence, 100, java.util.concurrent.TimeUnit.MILLISECONDS)) checkCancelled(gen);
                    }
                }
                while (!queue.offer(new byte[0], 100, java.util.concurrent.TimeUnit.MILLISECONDS)) checkCancelled(gen);
            } catch (CancelledException ce) {
                Log.i(TAG, "cancelled gen=" + gen);
                queue.clear(); queue.offer(new byte[0]);
                if (listener != null) listener.onCancelled(id, voice);
            } catch (Exception e) {
                if (gen == generation.get()) {
                    lastError = String.valueOf(e);
                    Log.e(TAG, "speak FAILED voice=" + voice + ": " + e, e);
                    queue.clear(); queue.offer(new byte[0]);
                    if (listener != null) listener.onError(id, voice, String.valueOf(e.getMessage() != null ? e.getMessage() : e));
                }
            } finally { synthLock.unlock(); }
        });
        return id;
    }
    static List<String> splitSentences(String spoken) {
        List<String> raw = new ArrayList<>();
        if (spoken == null) return raw;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("[^.!?;]+[.!?;]+|[^.!?;]+$").matcher(spoken.trim());
        while (m.find()) { String c = m.group().trim(); if (!c.isEmpty()) raw.add(c); }
        List<String> merged = new ArrayList<>();
        for (String c : raw) {
            if (!merged.isEmpty() && merged.get(merged.size()-1).length() < 36)
                merged.set(merged.size()-1, merged.get(merged.size()-1) + " " + c);
            else merged.add(c);
        }
        // Cap ~110 chars (~12-14 words) at clause boundaries; first chunk target 55-85.
        List<String> out = new ArrayList<>();
        for (String c : merged) {
            while (c.length() > 110) {
                int cut = Math.max(c.lastIndexOf(',', 110), c.lastIndexOf(' ', 110));
                if (cut < 35) cut = 110;
                out.add(c.substring(0, cut).trim()); c = c.substring(cut).trim();
            }
            if (!c.isEmpty()) out.add(c);
        }
        if (!out.isEmpty() && out.get(0).length() > 85) {
            String first = out.get(0); int cut = first.indexOf(',', 28);
            if (cut >= 28 && cut <= 85) { out.set(0, first.substring(0, cut+1).trim()); out.add(1, first.substring(cut+1).trim()); }
        }
        return out;
    }
    static void fadeInOut(byte[] pcm) {
        int frames = pcm.length / 2; int fade = Math.min(frames / 2, 240); // ~10ms @24k
        for (int i = 0; i < fade; i++) {
            double g = (double) i / Math.max(1, fade);
            for (int idx : new int[]{i, frames - 1 - i}) {
                short v = (short) ((pcm[idx*2] & 0xFF) | (pcm[idx*2+1] << 8));
                short nv = (short) (v * g);
                pcm[idx*2] = (byte)(nv & 0xFF); pcm[idx*2+1] = (byte)((nv >> 8) & 0xFF);
            }
        }
    }
    private void playStream(java.util.concurrent.BlockingQueue<byte[]> queue, float rate, int gen,
                            String id, String voice, Listener listener, long t0) {
        int sr = sampleRate; AudioTrack track = null; boolean started = false; long totalFrames = 0;
        final int preRollTargetBytes = (int)(sr * 0.24) * 2; // ~240ms hardware jitter pre-roll
        int bufferedBytes = 0;
        try {
            int minBuf = AudioTrack.getMinBufferSize(sr, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            int bufBytes = Math.max(minBuf * 4, sr * 2); // ~1.0s smooth AudioTrack ring buffer
            track = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(sr)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setBufferSizeInBytes(bufBytes)
                .setTransferMode(AudioTrack.MODE_STREAM).build();
            streamTrack = track; currentTrack = track;
            track.setPlaybackRate(Math.max(4000, (int)(sr * rate)));
            while (true) {
                byte[] pcm = queue.poll(200, java.util.concurrent.TimeUnit.MILLISECONDS);
                if (pcm == null) { if (gen != generation.get()) break; continue; }
                if (pcm.length == 0) {
                    if (!started && bufferedBytes > 0 && gen == generation.get()) {
                        track.play(); started = true;
                        Log.i(TAG, "ttfaMs=" + (System.currentTimeMillis()-t0) + " preRollBytes=" + bufferedBytes + " gen=" + gen);
                        if (listener != null) listener.onStarted(id, voice);
                    }
                    break;
                }
                if (gen != generation.get()) break;
                int off = 0;
                while (off < pcm.length && gen == generation.get()) {
                    int chunkLen = !started ? Math.min(pcm.length - off, Math.max(4096, preRollTargetBytes - bufferedBytes)) : (pcm.length - off);
                    int w = track.write(pcm, off, chunkLen);
                    if (w < 0) throw new Exception("AudioTrack write " + w);
                    off += w;
                    bufferedBytes += w;
                    if (!started && bufferedBytes >= preRollTargetBytes) {
                        track.play(); started = true;
                        Log.i(TAG, "ttfaMs=" + (System.currentTimeMillis()-t0) + " preRollBytes=" + bufferedBytes + " gen=" + gen);
                        if (listener != null) listener.onStarted(id, voice);
                    }
                }
                totalFrames += pcm.length / 2;
            }
            if (started && gen == generation.get()) {
                long deadline = System.currentTimeMillis() + 10000;
                while (System.currentTimeMillis() < deadline && gen == generation.get()
                        && track.getPlaybackHeadPosition() < totalFrames) Thread.sleep(40);
                if (gen == generation.get() && listener != null) listener.onFinished(id, voice);
            }
        } catch (Exception e) {
            if (gen == generation.get()) Log.e(TAG, "player FAILED: " + e, e);
        } finally {
            if (track != null) { try { track.stop(); } catch (Exception ignored) {} track.release(); }
            if (streamTrack == track) streamTrack = null;
            if (currentTrack == track) currentTrack = null;
        }
    }
    public void stop() {
        prewarmGen.incrementAndGet(); // cancel pending prewarm, keep cache
        generation.incrementAndGet(); // stop(N) can never kill N+1
        stopRequested = true;
        java.util.concurrent.BlockingQueue<byte[]> q = currentQueue; if (q != null) q.clear();
        AudioTrack t = currentTrack;
        if (t != null) try { t.pause(); t.flush(); } catch (Exception ignored) {}
        Log.i(TAG, "stop requested (normal cancel, gen=" + generation.get() + ")");
    }
}
