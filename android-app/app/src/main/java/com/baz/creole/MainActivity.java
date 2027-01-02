package com.baz.creole;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.speech.tts.TextToSpeech;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.app.role.RoleManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.pm.ApplicationInfo;
import android.content.pm.ResolveInfo;
import android.hardware.camera2.CameraManager;
import android.os.BatteryManager;
import android.os.Environment;
import android.os.StatFs;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.AlarmClock;
import android.provider.CalendarContract;
import android.provider.Settings;
import java.util.List;
import java.util.Locale;
import java.util.ArrayList;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.RenderProcessGoneDetail;
import java.io.File;
import java.io.FileWriter;
import java.io.PrintWriter;
import java.io.StringWriter;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import org.json.JSONObject;

public class MainActivity extends Activity implements TextToSpeech.OnInitListener {
    private static final String BAZ_URL = "https://kreyol-hybrid-ai.fjtrealestate.workers.dev/studio";
    private static final int REQ_RECORD_AUDIO = 1001;
    private static final int REQ_FILE_CHOOSER = 1002;
    private ValueCallback<Uri[]> filePathCallback;
    private static final int REQ_LOCATION = 1003;
    private static final int REQ_CAMERA = 1004;
    private static final int REQ_CALENDAR = 1005;
    private static final int REQ_CONTACTS = 1006;
    private volatile String sessionCoordsJson = "";
    private FatimanNativeEngine fatiman;
    private SpeechRecognizer wakeRecognizer;
    // 1.6.8 on-device-first STT turn (streaming partials, ht-HT)
    private SpeechRecognizer sttRecognizer;
    private boolean sttListening = false;
    private int sttGen = -1; // 1.8.0: per-turn generation (listener is reused)
    private int wakeGen = -1;
    private float sttRmsPeak = -99f; private long sttRmsLastDispatch = 0;
    private double sttRmsSum = 0; private int sttRmsCount = 0; private boolean sttOnDevice = false; private boolean sttOnline = false;
    private String sttDiag = "engine=? lang=ht-HT rmsPeak=? error=0";
    private long sttStartedAt = 0;
    private String sttLastPartial = "";
    private boolean wakeEnabled = false;
    private boolean wakeListening = false;
    private boolean isForeground = false;
    private volatile boolean jsSpeaking = false;
    // 1.6.3 silent wake: long-lived session, exponential backoff (never
    // 800ms cycling), on-device recognizer preferred (no system beep),
    // beep suppression otherwise, side-button ignored unless opted in.
    private boolean sideButtonEnabled = false;
    private long wakeCooldownUntil = 0;
    private long wakeSessionStartedAt = 0;
    // MIC STATE MACHINE (single owner, 1.6.2): IDLE, WAKE_ARMED, LISTENING,
    // THINKING, SPEAKING, HANDSFREE_LISTENING. One recognizer alive at a
    // time (destroy/release before next), generation counter so stale
    // callbacks cannot restart/kill the current session, 400ms debounce,
    // 800ms error backoff, max 5 retries then IDLE (never infinite loop).
    // Mic indicator on only in WAKE_ARMED/LISTENING/HANDSFREE_LISTENING.
    private String micState = "IDLE";
    private int micGeneration = 0;
    private int micRetries = 0;
    private long micLastTransitionAt = 0;
    private boolean micTransition(String to, String reason) {
        long now = System.currentTimeMillis();
        if (!to.equals(micState) && now - micLastTransitionAt < 400 && !"IDLE".equals(to)) {
            Log.i("BAZ_MIC", micState + "->" + to + " debounced reason=" + reason + " gen=" + micGeneration);
            return false;
        }
        Log.i("BAZ_MIC", micState + "->" + to + " reason=" + reason + " gen=" + (++micGeneration));
        micState = to; micLastTransitionAt = now; return true;
    }
    private boolean micTransition(String to, String reason, String trigger) {
        Log.i("BAZ_MIC", "trigger=" + trigger + " reason=" + reason);
        return micTransition(to, reason + " trigger=" + trigger);
    }
    private AudioFocusRequest wakeFocusRequest;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WebView webView;
    private LinearLayout externalChromeBar;
    private TextView externalChromeTitle;
    private FrameLayout fullscreenContainer;
    private View customVideoView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private volatile boolean isExternalPage = false;
    private PermissionRequest pendingWebPermission;
    private TextToSpeech nativeTts;
    private boolean ttsReady = false;
    private volatile boolean offlineMode = false; // Phase 2.1 D: bundled UI same-origin
    private volatile String webSource = "bundled"; // 2.5.7: bundled assets are source of truth on launch
    private volatile boolean allowRemoteWeb = false;
    private String activeVoiceInfo = "unavailable";
    private ConnectivityManager.NetworkCallback networkCallback;
    private volatile String wakeSensitivity = "normal"; // easy | normal | strict

    private Uri stripTrackingParams(Uri uri) {
        if (uri == null) return null;
        try {
            String scheme = uri.getScheme();
            if (scheme == null || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))) return uri;
            java.util.Set<String> names = uri.getQueryParameterNames();
            if (names == null || names.isEmpty()) return uri;
            Uri.Builder b = uri.buildUpon().clearQuery();
            for (String k : names) {
                String kl = k.toLowerCase(Locale.ROOT);
                if (kl.equals("fbclid") || kl.equals("wtsid") || kl.equals("mibextid")
                        || kl.equals("rdid") || kl.equals("share_url") || kl.startsWith("utm_")) continue;
                for (String v : uri.getQueryParameters(k)) b.appendQueryParameter(k, v);
            }
            return b.build();
        } catch (Exception ignored) {
            return uri;
        }
    }

    private boolean launchExternalUri(Uri uri) {
        if (uri == null) return false;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, uri);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(i);
            return true;
        } catch (Exception e) {
            Log.w("BAZ_EXT", "External intent failed for " + uri + ": " + e);
            return false;
        }
    }

    private boolean handleCustomOrSocialUri(Uri uri) {
        if (uri == null) return false;
        String raw = uri.toString();
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
        String path = uri.getPath() != null ? uri.getPath() : "";

        // Google OAuth must always open in external browser
        if ("accounts.google.com".equals(host)
                && (path.startsWith("/o/oauth2") || path.startsWith("/signin/oauth"))) {
            return launchExternalUri(uri);
        }

        // Facebook web links: strip fbclid/wtsid and hand off externally so FB JS redirect to fb:// never crashes WebView
        if (("http".equals(scheme) || "https".equals(scheme))
                && (host.equals("facebook.com") || host.endsWith(".facebook.com") || host.equals("fb.watch") || host.equals("fb.me"))) {
            Uri cleanFb = stripTrackingParams(uri);
            launchExternalUri(cleanFb);
            return true;
        }

        // Non-http(s) custom schemes: fb://, intent://, geo:, tel:, mailto:, vnd.youtube:, sms:, whatsapp:
        if (!scheme.isEmpty() && !"http".equals(scheme) && !"https".equals(scheme)
                && !"about".equals(scheme) && !"data".equals(scheme) && !"javascript".equals(scheme)) {
            if ("intent".equals(scheme)) {
                try {
                    Intent parsed = Intent.parseUri(raw, Intent.URI_INTENT_SCHEME);
                    if (parsed != null) {
                        parsed.addCategory(Intent.CATEGORY_BROWSABLE);
                        try {
                            startActivity(parsed);
                            return true;
                        } catch (Exception notInstalled) {
                            String fbUrl = parsed.getStringExtra("browser_fallback_url");
                            if (fbUrl != null && fbUrl.startsWith("http")) {
                                launchExternalUri(stripTrackingParams(Uri.parse(fbUrl)));
                                return true;
                            }
                        }
                    }
                } catch (Exception e) {
                    Log.w("BAZ_EXT", "intent:// parse failed: " + e);
                }
                return true;
            }
            if ("fb".equals(scheme)) {
                if (launchExternalUri(uri)) return true;
                // Fallback to clean https://www.facebook.com/... when Facebook app is not installed
                String fallback = "https://www.facebook.com/";
                String idSeg = path.replaceAll("^/+", "");
                if (!idSeg.isEmpty()) fallback = "https://www.facebook.com/" + idSeg;
                else if (uri.getQueryParameter("id") != null) fallback = "https://www.facebook.com/" + uri.getQueryParameter("id");
                launchExternalUri(Uri.parse(fallback));
                return true;
            }
            // geo:, tel:, mailto:, vnd.youtube:, sms:, whatsapp:, etc.
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, uri);
                startActivity(i);
            } catch (Exception e) {
                Log.w("BAZ_EXT", "Custom scheme launch failed (" + scheme + "): " + e);
                if ("vnd.youtube".equals(scheme)) {
                    String vid = uri.getSchemeSpecificPart();
                    if (vid != null) {
                        vid = vid.replaceFirst("^/+", "").split("[?&]")[0];
                        if (!vid.isEmpty()) launchExternalUri(Uri.parse("https://www.youtube.com/watch?v=" + vid));
                    }
                }
            }
            return true;
        }
        return false;
    }

    private void registerNetworkMonitor() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(android.net.Network network) {
                    if (hasNetwork()) {
                        boolean wasOffline = offlineMode;
                        offlineMode = false;
                        Log.i("BAZ_NET", "Network available (wasOffline=" + wasOffline + ")");
                        runOnUiThread(() -> {
                            if (webView != null) {
                                webView.evaluateJavascript("window.__bazOnNetworkOnline && window.__bazOnNetworkOnline();", null);
                            }
                        });
                    }
                }
                @Override
                public void onCapabilitiesChanged(android.net.Network network, NetworkCapabilities caps) {
                    if (caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                        boolean wasOffline = offlineMode;
                        offlineMode = false;
                        if (wasOffline) {
                            Log.i("BAZ_NET", "Network capabilities restored -> online");
                            runOnUiThread(() -> {
                                if (webView != null) {
                                    webView.evaluateJavascript("window.__bazOnNetworkOnline && window.__bazOnNetworkOnline();", null);
                                }
                            });
                        }
                    }
                }
                @Override
                public void onLost(android.net.Network network) {
                    if (!hasNetwork()) {
                        offlineMode = true;
                        Log.i("BAZ_NET", "Network lost -> offlineMode=true");
                    }
                }
            };
            cm.registerDefaultNetworkCallback(networkCallback);
        } catch (Exception e) {
            Log.w("BAZ_NET", "registerNetworkMonitor failed: " + e);
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private int getStatusBarTopInset() {
        int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
        int px = resId > 0 ? getResources().getDimensionPixelSize(resId) : dp(28);
        return Math.max(px, dp(24));
    }

    private boolean isBazHost(String url) {
        if (url == null || url.isEmpty()) return true;
        try {
            Uri u = Uri.parse(url);
            String host = u.getHost();
            return host == null || host.isEmpty()
                    || "kreyol-hybrid-ai.fjtrealestate.workers.dev".equalsIgnoreCase(host)
                    || "baz-local-model.internal".equalsIgnoreCase(host);
        } catch (Exception ignored) {
            return true;
        }
    }

    private void updateExternalChrome(String url) {
        final boolean ext = !isBazHost(url) || customVideoView != null;
        isExternalPage = !isBazHost(url);
        runOnUiThread(() -> {
            if (externalChromeBar == null) return;
            externalChromeBar.setVisibility(ext ? View.VISIBLE : View.GONE);
            if (ext && externalChromeTitle != null) {
                String label = "BAZ";
                if (customVideoView != null) {
                    label = "Videyo";
                } else if (url != null) {
                    try {
                        String host = Uri.parse(url).getHost();
                        if (host != null && !host.isEmpty()) label = host.replaceFirst("^www\\.", "");
                    } catch (Exception ignored) {}
                }
                externalChromeTitle.setText(label);
            }
        });
    }

    private void exitFullscreenCustomView() {
        runOnUiThread(() -> {
            if (customVideoView != null && fullscreenContainer != null) {
                fullscreenContainer.removeView(customVideoView);
                fullscreenContainer.setVisibility(View.GONE);
                customVideoView = null;
            }
            if (customViewCallback != null) {
                try { customViewCallback.onCustomViewHidden(); } catch (Exception ignored) {}
                customViewCallback = null;
            }
            updateExternalChrome(webView != null ? webView.getUrl() : BAZ_URL);
        });
    }

    private void returnToBazHome() {
        if (customVideoView != null) {
            exitFullscreenCustomView();
            return;
        }
        isExternalPage = false;
        offlineMode = !hasNetwork();
        updateExternalChrome(BAZ_URL);
        if (webView != null) {
            webView.loadUrl(BAZ_URL + (offlineMode ? "?offline=1&v=" : "?v=") + getInstalledVersionName());
        }
    }

    private Button makeChromePillButton(String text) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(Color.parseColor("#F2FAF7"));
        b.setTextSize(13f);
        b.setPadding(dp(12), dp(6), dp(12), dp(6));
        b.setMinHeight(0);
        b.setMinimumHeight(0);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#24FFFFFF"));
        bg.setStroke(dp(1), Color.parseColor("#4882FFDE"));
        bg.setCornerRadius(dp(999));
        b.setBackground(bg);
        return b;
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        installCrashHandler();
        wakeSensitivity = getSharedPreferences("baz_ui", Context.MODE_PRIVATE).getString("wake_sensitivity", "normal");
        nativeTts = new TextToSpeech(this, this);
        fatiman = FatimanNativeEngine.get(this);
        // Preload Fatiman ONNX sessions + default voice KV prefix shortly after first paint
        if (fatiman.hasEmbeddedModel())
            mainHandler.postDelayed(() -> fatiman.preloadAsync(), 700);
        registerNetworkMonitor();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#071826"));

        LinearLayout shell = new LinearLayout(this);
        shell.setOrientation(LinearLayout.VERTICAL);
        shell.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // Safe-area persistent Back/Close bar for external pages & fullscreen video
        externalChromeBar = new LinearLayout(this);
        externalChromeBar.setOrientation(LinearLayout.HORIZONTAL);
        externalChromeBar.setGravity(Gravity.CENTER_VERTICAL);
        externalChromeBar.setBackgroundColor(Color.parseColor("#F507141E"));
        externalChromeBar.setPadding(dp(12), getStatusBarTopInset() + dp(8), dp(12), dp(10));
        externalChromeBar.setVisibility(View.GONE);
        externalChromeBar.setOnApplyWindowInsetsListener((v, insets) -> {
            int top = insets != null ? insets.getSystemWindowInsetTop() : getStatusBarTopInset();
            v.setPadding(dp(12), Math.max(top, dp(24)) + dp(8), dp(12), dp(10));
            return insets;
        });

        Button backBtn = makeChromePillButton("← Retounen");
        backBtn.setOnClickListener(v -> {
            if (customVideoView != null) {
                exitFullscreenCustomView();
            } else if (webView != null && isExternalPage && webView.canGoBack()) {
                webView.goBack();
            } else {
                returnToBazHome();
            }
        });
        externalChromeTitle = new TextView(this);
        externalChromeTitle.setTextColor(Color.parseColor("#F2FAF7"));
        externalChromeTitle.setTextSize(13.5f);
        externalChromeTitle.setSingleLine(true);
        externalChromeTitle.setEllipsize(TextUtils.TruncateAt.END);
        externalChromeTitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        titleLp.setMargins(dp(8), 0, dp(8), 0);
        externalChromeTitle.setLayoutParams(titleLp);

        Button closeBtn = makeChromePillButton("✕ Fèmen");
        closeBtn.setOnClickListener(v -> returnToBazHome());

        externalChromeBar.addView(backBtn);
        externalChromeBar.addView(externalChromeTitle);
        externalChromeBar.addView(closeBtn);

        FrameLayout contentArea = new FrameLayout(this);
        contentArea.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
        ));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#071826"));
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        fullscreenContainer = new FrameLayout(this);
        fullscreenContainer.setBackgroundColor(Color.BLACK);
        fullscreenContainer.setVisibility(View.GONE);
        fullscreenContainer.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        // Native on-system bridges required by Master Spec.
        // Shared contract (Handoff 1/2): JS -> NativeBridge.speak(text,voiceId,rate,pitch);
        // native -> window.__bazNativeTtsEvent({id,type:started|finished|error,voiceId,error}).
        // "AndroidTTS" is the backward-compatible alias (same instance) for
        // speakNative/stop/getVoiceInfo/system-TTS calls from older web builds.
        AndroidTTSBridge ttsBridge = new AndroidTTSBridge();
        webView.addJavascriptInterface(ttsBridge, "NativeBridge");
        webView.addJavascriptInterface(ttsBridge, "AndroidTTS");
        webView.addJavascriptInterface(new AndroidSystemBridge(), "AndroidSystem");
        webView.addJavascriptInterface(new AndroidModelBridge(), "AndroidModel");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                try {
                    Uri uri = request != null ? request.getUrl() : null;
                    if (uri != null && "baz-local-model.internal".equals(uri.getHost())) {
                        String path = uri.getPath();
                        if (path != null && path.startsWith("/fatiman-onnx/") && !path.contains("..")) {
                            String assetPath = path.substring(1); // "fatiman-onnx/..."
                            InputStream is = getAssets().open(assetPath);
                            String mime = "application/octet-stream";
                            if (assetPath.endsWith(".json")) mime = "application/json";
                            else if (assetPath.endsWith(".js") || assetPath.endsWith(".mjs")) mime = "application/javascript";
                            else if (assetPath.endsWith(".wasm")) mime = "application/wasm";
                            Map<String, String> headers = new HashMap<>();
                            headers.put("Access-Control-Allow-Origin", "*");
                            headers.put("Cache-Control", "public, max-age=31536000, immutable");
                            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, is);
                        }
                    }
                } catch (Exception ignored) {
                }
                // 2.5.7 ROOT FIX: bundled assets/web are ALWAYS source of truth on launch
                // (online or offline). Remote UI only loads if allowRemoteWeb is true
                // (remote versionCode > installed versionCode). API calls ALWAYS re-check
                // live network state so offlineMode can NEVER trap the app on active 5G/Wi-Fi.
                if (request != null && request.getUrl() != null
                        && "kreyol-hybrid-ai.fjtrealestate.workers.dev".equals(request.getUrl().getHost())) {
                    String p = request.getUrl().getPath();
                    boolean isApi = p != null && (p.startsWith("/api/") || p.equals("/health") || p.equals("/app-version") || p.startsWith("/download/"));
                    if (!isApi && (!allowRemoteWeb || offlineMode)) {
                        WebResourceResponse local = serveBundledWeb(p);
                        if (local != null) { webSource = "bundled"; return local; }
                    } else if (isApi) {
                        if (offlineMode && hasNetwork()) {
                            offlineMode = false;
                            Log.i("BAZ_NET", "Cleared sticky offlineMode on API request: " + p);
                        }
                        if (offlineMode && !hasNetwork()) {
                            WebResourceResponse local = serveBundledWeb(p);
                            if (local != null) return local;
                        }
                    } else if (!isApi && allowRemoteWeb) {
                        webSource = "remote";
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri != null) {
                    if (handleCustomOrSocialUri(uri)) {
                        return true;
                    }
                    if (!isBazHost(uri.toString())) {
                        updateExternalChrome(uri.toString());
                    }
                }
                return super.shouldOverrideUrlLoading(view, request);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                updateExternalChrome(url);
                if (isBazHost(url)) {
                    pushPersistedLocationToWeb();
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // 1.6.7: WebView renderer died (OOM on low-RAM). Log it and
                // recover into the bundled offline UI instead of closing.
                writeCrashLog("renderer-gone didCrash=" + (detail != null && detail.didCrash()), null);
                offlineMode = !hasNetwork();
                view.post(() -> view.loadUrl(BAZ_URL + (offlineMode ? "?offline=1&v=" : "?v=") + getInstalledVersionName()));
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame() && !hasNetwork() && !offlineMode) {
                    // Phase 2.1 D: only enter offlineMode when network is genuinely absent.
                    offlineMode = true;
                    Log.w("BAZ_OFFLINE", "main-frame error (no network) -> bundled UI: " + error);
                    view.post(() -> view.loadUrl(BAZ_URL + "?offline=1&v=" + getInstalledVersionName()));
                }
            }
        });


        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customVideoView != null) {
                    if (callback != null) callback.onCustomViewHidden();
                    return;
                }
                customVideoView = view;
                customViewCallback = callback;
                runOnUiThread(() -> {
                    fullscreenContainer.removeAllViews();
                    fullscreenContainer.addView(view, new FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                    ));
                    fullscreenContainer.setVisibility(View.VISIBLE);
                    updateExternalChrome(webView != null ? webView.getUrl() : BAZ_URL);
                });
            }

            @Override
            public void onHideCustomView() {
                exitFullscreenCustomView();
            }

            // 1.8.0 + upload fix: without onShowFileChooser, <input type=file>
            // taps do nothing in Android WebView (Fred: + button broken).
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                String[] accept = params != null ? params.getAcceptTypes() : null;
                if (accept != null && accept.length > 0 && accept[0] != null && !accept[0].isEmpty())
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, accept);
                if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(intent, REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
            }
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebPermission = request;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
                    }
                });
            }
        });

        contentArea.addView(webView);
        contentArea.addView(fullscreenContainer);
        shell.addView(externalChromeBar);
        shell.addView(contentArea);
        root.addView(shell);
        setContentView(root);

        // 1.6.7: no mic/location permission prompt on first open. Mic is
        // requested on demand (WebChromeClient / wake-word enable), each
        // explained in Kreyol in Paramet > Pemisyon.

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            int currentCode = getInstalledVersionCode();
            android.content.SharedPreferences prefs = getSharedPreferences("baz_app_meta", Context.MODE_PRIVATE);
            int lastCode = prefs.getInt("last_version_code", 0);
            if (currentCode > lastCode) {
                webView.clearCache(true);
                prefs.edit().putInt("last_version_code", currentCode).apply();
            }
            // 2.5.7: stamp versionCode; clean stale extracted web-* dirs & HTTP cache on upgrade
            // WITHOUT clearing localStorage, history, or user settings.
            try {
                android.content.SharedPreferences uiPrefs = getSharedPreferences("baz_ui", Context.MODE_PRIVATE);
                int curCode = getInstalledVersionCode();
                int prevCode = uiPrefs.getInt("last_web_version_code", -1);
                if (prevCode != curCode) {
                    File[] files = getFilesDir().listFiles();
                    if (files != null) {
                        for (File f : files) {
                            String n = f.getName();
                            if (n.startsWith("web-") && !n.equals("web-" + curCode)) deleteDirRecursive(f);
                        }
                    }
                    webView.clearCache(true);
                    uiPrefs.edit().putInt("last_web_version_code", curCode).apply();
                    Log.i("BAZ_BUNDLE", "upgraded web stamp " + prevCode + " -> " + curCode + " source=bundled");
                }
            } catch (Exception e) { Log.w("BAZ_BUNDLE", "stamp check failed: " + e); }
            if (!hasNetwork()) offlineMode = true;
            webView.loadUrl(BAZ_URL + (offlineMode ? "?offline=1&v=" : "?v=") + getInstalledVersionName() + "&t=" + System.currentTimeMillis());
        }
        handleIncomingIntent(getIntent());
        // Update check deferred + skipped offline (slow-net / rural Haiti).
        mainHandler.postDelayed(() -> { if (hasNetwork()) checkForAppUpdate(false); }, 8000);
    }


    private boolean hasNetwork() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            android.net.Network net = cm.getActiveNetwork();
            if (net == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception e) { return true; }
    }
    /** Map same-origin paths to assets/web. API paths get graceful Kreyol 503. */
    private WebResourceResponse serveBundledWeb(String path) {
        try {
            if (path == null) path = "/studio";
            if (path.startsWith("/api/") || path.equals("/health") || path.equals("/app-version")) {
                String json = "{\"error\":\"offline\",\"message_ht\":\"Mòd offline — vwa Fatiman aktif. Chat ap tann koneksyon.\",\"queued\":true}";
                Map<String,String> h = new HashMap<>(); h.put("Cache-Control","no-store");
                return new WebResourceResponse("application/json","UTF-8",503,"Offline",h,
                    new java.io.ByteArrayInputStream(json.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
            }
            String asset;
            if (path.equals("/studio") || path.equals("/studio/") || path.equals("/")) asset = "web/index.html";
            else if (path.equals("/studio/assets/app.js")) asset = "web/app.js";
            else if (path.equals("/studio/assets/styles.css")) asset = "web/styles.css";
            else if (path.startsWith("/sdk/") || path.startsWith("/brand/")) asset = "web" + path;
            else if (path.equals("/embed.html")) asset = "web/embed.html";
            else if (path.equals("/baz_connectors.json")) asset = "web/baz_connectors.json";
            else if (path.equals("/kreyol_calendar.json")) asset = "web/kreyol_calendar.json";
            else return null;
            if (asset.contains("..")) return null;
            InputStream is = getAssets().open(asset);
            String mime = "application/octet-stream";
            if (asset.endsWith(".html")) mime = "text/html";
            else if (asset.endsWith(".js")) mime = "application/javascript";
            else if (asset.endsWith(".css")) mime = "text/css";
            else if (asset.endsWith(".json")) mime = "application/json";
            else if (asset.endsWith(".png")) mime = "image/png";
            else if (asset.endsWith(".svg")) mime = "image/svg+xml";
            else if (asset.endsWith(".gif")) mime = "image/gif";
            Map<String,String> h = new HashMap<>(); h.put("Cache-Control","no-cache");
            return new WebResourceResponse(mime,"UTF-8",200,"OK",h,is);
        } catch (Exception e) {
            Log.w("BAZ_OFFLINE","serveBundledWeb "+path+": "+e);
            return null;
        }
    }
    private void deleteDirRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteDirRecursive(k);
        }
        try { f.delete(); } catch (Exception ignored) {}
    }
    public boolean isOfflineMode() { return offlineMode; }

    @Override
    public void onInit(int status) {
        if (status != TextToSpeech.SUCCESS || nativeTts == null) return;
        Locale[] preferred = new Locale[]{
                new Locale("ht", "HT"),
                new Locale("ht"),
                new Locale("fr", "HT"),
                Locale.CANADA_FRENCH,
                Locale.FRANCE
        };
        for (Locale loc : preferred) {
            int avail = nativeTts.isLanguageAvailable(loc);
            if (avail >= TextToSpeech.LANG_AVAILABLE) {
                nativeTts.setLanguage(loc);
                activeVoiceInfo = loc.toLanguageTag();
                break;
            }
        }
        nativeTts.setSpeechRate(0.95f);
        ttsReady = true;
    }

    private final class AndroidTTSBridge {
        @JavascriptInterface
        public void speak(String text) {
            if (nativeTts != null && ttsReady && text != null && !text.trim().isEmpty()) {
                nativeTts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, "baz_tts");
            }
        }

        @JavascriptInterface
        public boolean speakLang(String text, String langTag, float rate, float pitch) {
            if (nativeTts == null || !ttsReady || text == null || text.trim().isEmpty()) return false;
            try {
                java.util.Locale loc = (langTag != null && !langTag.trim().isEmpty())
                    ? java.util.Locale.forLanguageTag(langTag.trim())
                    : java.util.Locale.US;
                int avail = nativeTts.isLanguageAvailable(loc);
                if (avail < TextToSpeech.LANG_AVAILABLE) return false;
                if (fatiman != null) fatiman.stop();
                nativeTts.setLanguage(loc);
                nativeTts.setSpeechRate(Math.max(0.65f, Math.min(1.5f, rate > 0 ? rate : 1.0f)));
                nativeTts.setPitch(Math.max(0.75f, Math.min(1.3f, pitch > 0 ? pitch : 1.0f)));
                final String uid = "baz_lang_" + System.currentTimeMillis();
                final String tag = loc.toLanguageTag();
                nativeTts.setOnUtteranceProgressListener(new android.speech.tts.UtteranceProgressListener() {
                    @Override public void onStart(String utteranceId) {
                        if (uid.equals(utteranceId)) dispatchTtsEvent(uid, "started", tag, null);
                    }
                    @Override public void onDone(String utteranceId) {
                        if (uid.equals(utteranceId)) dispatchTtsEvent(uid, "finished", tag, null);
                    }
                    @Override public void onError(String utteranceId) {
                        if (uid.equals(utteranceId)) dispatchTtsEvent(uid, "error", tag, "android_tts_lang_error");
                    }
                });
                nativeTts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, uid);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void stop() {
            if (fatiman != null) fatiman.stop();
            if (nativeTts != null) nativeTts.stop();
        }

        @JavascriptInterface
        public void setSpeechRate(float rate) {
            if (nativeTts != null) {
                float clamped = Math.max(0.6f, Math.min(1.5f, rate));
                nativeTts.setSpeechRate(clamped);
            }
        }

        @JavascriptInterface
        public void setPitch(float pitch) {
            if (nativeTts != null) {
                float clamped = Math.max(0.7f, Math.min(1.3f, pitch));
                nativeTts.setPitch(clamped);
            }
        }

        @JavascriptInterface
        public boolean isReady() {
            return ttsReady && nativeTts != null;
        }

        @JavascriptInterface
        public String getVoiceInfo() {
            if (fatiman != null && fatiman.hasEmbeddedModel())
                return "ht-HT native Fatiman " + FatimanNativeEngine.DEFAULT_VOICE
                    + " loaded=" + fatiman.isLoaded();
            return activeVoiceInfo;
        }

        @JavascriptInterface
        public String setLanguageTag(String tag) {
            if (nativeTts == null || !ttsReady || tag == null) return activeVoiceInfo;
            String norm = tag.trim().toLowerCase(Locale.ROOT);
            Locale[] candidates;
            if (norm.startsWith("en")) {
                candidates = new Locale[]{ Locale.US, Locale.ENGLISH };
            } else if (norm.startsWith("fr")) {
                candidates = new Locale[]{ new Locale("fr", "HT"), Locale.CANADA_FRENCH, Locale.FRANCE };
            } else if (norm.startsWith("es")) {
                candidates = new Locale[]{ new Locale("es", "US"), new Locale("es", "DO"), new Locale("es", "ES"), new Locale("es") };
            } else if (norm.startsWith("pt")) {
                candidates = new Locale[]{ new Locale("pt", "BR"), new Locale("pt") };
            } else {
                candidates = new Locale[]{ new Locale("ht", "HT"), new Locale("ht"), new Locale("fr", "HT"), Locale.CANADA_FRENCH, Locale.FRANCE };
            }
            for (Locale loc : candidates) {
                int avail = nativeTts.isLanguageAvailable(loc);
                if (avail >= TextToSpeech.LANG_AVAILABLE) {
                    nativeTts.setLanguage(loc);
                    activeVoiceInfo = loc.toLanguageTag();
                    break;
                }
            }
            return activeVoiceInfo;
        }

        /** Shared-contract entry point: NativeBridge.speak(text, voiceId, rate, pitch).
         *  Events dispatched to window.__bazNativeTtsEvent({id,type:started|finished|error,voiceId,error}).
         *  No silent fr-HT fallback: failure arrives as type=error with reason. */
        @JavascriptInterface
        public String speak(String text, String voiceId, float rate, float pitch) {
            return speakNative(text, voiceId, rate, pitch);
        }

        /** Backward-compatible alias (AndroidTTS.speakNative) — same path. */
        @JavascriptInterface
        public String speakNative(String text, String voiceId, float rate, float pitch) {
            return fatiman.speakAsync(text, voiceId, rate, pitch, new FatimanNativeEngine.Listener() {
                public void onStarted(String id, String v) { dispatchTtsEvent(id, "started", v, ""); }
                public void onFinished(String id, String v) { dispatchTtsEvent(id, "finished", v, ""); }
                public void onError(String id, String v, String err) { dispatchTtsEvent(id, "error", v, err); }
                public void onCancelled(String id, String v) { dispatchTtsEvent(id, "cancelled", v, ""); }
            });
        }
        @JavascriptInterface public boolean isNativeLoaded() { return fatiman.isLoaded(); }
        @JavascriptInterface public boolean hasNativeModel() { return fatiman.hasEmbeddedModel(); }
        @JavascriptInterface public String getNativeDiag() {
            String ver = getInstalledVersionName().replace("-offline", "");
            return "native=" + ver + " bundle=" + ver + " source=" + webSource + " " + fatiman.diag() + " offline=" + offlineMode;
        }
        @JavascriptInterface public String getBundleSource() { return webSource; }
        @JavascriptInterface public String getBundleVersion() { return getInstalledVersionName().replace("-offline", ""); }
        @JavascriptInterface public void preloadNative() { fatiman.preloadAsync(); }
        /** 269 spec9: JS pipeline prepares sentence N+1 while N plays. */
        @JavascriptInterface public void prewarm(String text) {
            fatiman.prewarmAsync(text, FatimanNativeEngine.DEFAULT_VOICE,
                FatimanNativeEngine.DEFAULT_RATE, FatimanNativeEngine.DEFAULT_PITCH);
        }
        @JavascriptInterface public void prewarm(String text, String voiceId, float rate, float pitch) {
            fatiman.prewarmAsync(text, voiceId, rate, pitch);
        }
        @JavascriptInterface public String getPrewarmDiag() { return fatiman.prewarmDiag(); }
        @JavascriptInterface public boolean isNativeSttAvailable() {
            return SpeechRecognizer.isRecognitionAvailable(MainActivity.this);
        }
        @JavascriptInterface public boolean isOnDeviceSttAvailable() {
            return Build.VERSION.SDK_INT >= 31
                && SpeechRecognizer.isOnDeviceRecognitionAvailable(MainActivity.this);
        }
        @JavascriptInterface public String getSttDiag() { return sttDiag; }
        @JavascriptInterface public void startNativeStt() { startNativeSttTurn(); }
        @JavascriptInterface public void stopNativeStt() { stopNativeSttTurn(true); }
        @JavascriptInterface public void cancelNativeStt() { stopNativeSttTurn(false); }
        @JavascriptInterface public String getNativeVoices() {
            StringBuilder sb = new StringBuilder();
            for (String v : FatimanNativeEngine.VOICE_IDS) { if (sb.length() > 0) sb.append(","); sb.append(v); }
            return sb.toString();
        }

        @JavascriptInterface
        public void speakExpressive(String segmentsJson) {
            if (nativeTts == null || !ttsReady || segmentsJson == null || segmentsJson.trim().isEmpty()) return;
            try {
                org.json.JSONArray arr = new org.json.JSONArray(segmentsJson);
                for (int i = 0; i < arr.length(); i++) {
                    org.json.JSONObject seg = arr.getJSONObject(i);
                    String txt = seg.optString("text", "").trim();
                    if (txt.isEmpty()) continue;
                    float rate = (float) Math.max(0.65, Math.min(1.45, seg.optDouble("rate", 0.95)));
                    float pitch = (float) Math.max(0.75, Math.min(1.30, seg.optDouble("pitch", 1.0)));
                    long pauseMs = Math.max(0L, Math.min(900L, seg.optLong("pauseMs", 180L)));
                    nativeTts.setSpeechRate(rate);
                    nativeTts.setPitch(pitch);
                    int mode = (i == 0) ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                    nativeTts.speak(txt, mode, null, "baz_tts_" + i);
                    if (pauseMs > 0 && i < arr.length() - 1) {
                        nativeTts.playSilentUtterance(pauseMs, TextToSpeech.QUEUE_ADD, "baz_pause_" + i);
                    }
                }
            } catch (Exception e) {
                speak(segmentsJson);
            }
        }
    }


    // ---- 1.6.7 crash log on-device (Paramet > Dyagnostik, shareable) ----
    private void installCrashHandler() {
        final Thread.UncaughtExceptionHandler prev =
            Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, ex) -> {
            writeCrashLog("uncaught thread=" + thread.getName(), ex);
            if (prev != null) prev.uncaughtException(thread, ex);
        });
    }
    private void writeCrashLog(String kind, Throwable ex) {
        try {
            StringWriter sw = new StringWriter();
            sw.write(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date()));
            sw.write(" kind=" + kind + " app=" + getInstalledVersionName()
                + " (" + getInstalledVersionCode() + ") offline=" + offlineMode
                + " mic=" + micState + " android=" + Build.VERSION.SDK_INT
                + " device=" + Build.MANUFACTURER + " " + Build.MODEL + "\n");
            if (ex != null) ex.printStackTrace(new PrintWriter(sw));
            String text = sw.toString();
            if (text.length() > 8000) text = text.substring(0, 8000);
            try (FileWriter w = new FileWriter(new File(getFilesDir(), "baz_crash.log"), false)) {
                w.write(text);
            }
        } catch (Exception ignored) {}
    }
    private String readCrashLog() {
        try {
            File f = new File(getFilesDir(), "baz_crash.log");
            if (!f.exists()) return "";
            byte[] buf = new byte[(int) Math.min(f.length(), 8000)];
            try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
                int n = in.read(buf);
                return n > 0 ? new String(buf, 0, n, java.nio.charset.StandardCharsets.UTF_8) : "";
            }
        } catch (Exception e) { return ""; }
    }
    // ---- 1.6.7 share-in (ACTION_SEND text) + app shortcuts (baz://...) ----
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // Merged: share/shortcut (1.6.7) + assist/voice-command (1.6.3).
        String a = intent != null ? intent.getAction() : "";
        if (Intent.ACTION_ASSIST.equals(a) || "android.intent.action.VOICE_COMMAND".equals(a)) {
            Log.i("BAZ_MIC", "assist intent=" + a + " enabled=" + sideButtonEnabled + " trigger=sidebutton");
            if (sideButtonEnabled) dispatchWakeEvent("wake", "");
            return;
        }
        handleIncomingIntent(intent);
    }
    private void handleIncomingIntent(Intent intent) {
        if (intent == null || webView == null) return;
        try {
            if (Intent.ACTION_SEND.equals(intent.getAction())
                    && "text/plain".equals(intent.getType())) {
                String text = intent.getStringExtra(Intent.EXTRA_TEXT);
                if (text != null && !text.trim().isEmpty()) {
                    String js = "try{localStorage.setItem('baz_shared_text',"
                        + JSONObject.quote(text.trim()) + ");}catch(e){}"
                        + "window.__bazDeepLink&&window.__bazDeepLink('shared');";
                    webView.postDelayed(() -> webView.evaluateJavascript(js, null), 1200);
                    return;
                }
            }
            Uri data = intent.getData();
            if (data != null && "com.baz.creole".equals(data.getScheme())
                    && ("oauth2redirect".equals(data.getHost())
                        || "/oauth2redirect".equals(data.getPath()))) {
                // Google Workspace OAuth redirect: hand full URL to JS;
                // also store it so a cold start can complete the exchange.
                final String url = data.toString();
                webView.postDelayed(() -> webView.evaluateJavascript(
                    "try{localStorage.setItem('baz_ws_redirect'," + JSONObject.quote(url) + ");}catch(e){}"
                    + "window.__bazWorkspaceOAuth&&window.__bazWorkspaceOAuth("
                    + JSONObject.quote(url) + ");", null), 800);
                return;
            }
            if (data != null && "baz".equals(data.getScheme()) && data.getHost() != null) {
                final String a = data.getHost();
                webView.postDelayed(() -> webView.evaluateJavascript(
                    "window.__bazDeepLink&&window.__bazDeepLink(" + JSONObject.quote(a) + ");",
                    null), 1200);
            }
        } catch (Exception ignored) {}
    }

    private String getInstalledVersionName() {
        try {
            PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
            return pInfo.versionName != null ? pInfo.versionName : "1.6.1";
        } catch (Exception e) {
            return "1.6.1";
        }
    }

    private int getInstalledVersionCode() {
        try {
            PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return (int) pInfo.getLongVersionCode();
            }
            return pInfo.versionCode;
        } catch (Exception e) {
            return 161;
        }
    }

    private void checkForAppUpdate(final boolean showUpToDate) {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL("https://kreyol-hybrid-ai.fjtrealestate.workers.dev/app-version");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setUseCaches(false);
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(5000);
                if (conn.getResponseCode() != 200) return;

                BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                br.close();

                JSONObject json = new JSONObject(sb.toString());
                String latest = json.optString("latest_version", "").trim();
                int latestCode = json.optInt("version_code", 0);
                String notes = json.optString("notes_ht", json.optString("notes", "Nouvo mizajou BAZ disponib."));
                String dlUrl = json.optString("apk_url", json.optString("download_url", "https://kreyol-hybrid-ai.fjtrealestate.workers.dev/downloads/baz-v1.5.0.apk"));
                String current = getInstalledVersionName();
                int currentCode = getInstalledVersionCode();

                if (latestCode > currentCode || (latestCode == 0 && !latest.isEmpty() && !latest.equals(current))) {
                    runOnUiThread(() -> {
                        if (isFinishing()) return;
                        new AlertDialog.Builder(MainActivity.this)
                                .setTitle("Mizajou BAZ v" + latest)
                                .setMessage(notes + "\n\nOu gen v" + current + " kounye a. Vle telechaje dènye APK a?")
                                .setPositiveButton("Mete ajou", (d, w) -> {
                                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(dlUrl));
                                    startActivity(intent);
                                })
                                .setNegativeButton("Pita", null)
                                .show();
                    });
                } else if (showUpToDate) {
                    runOnUiThread(() -> {
                        if (isFinishing()) return;
                        new AlertDialog.Builder(MainActivity.this)
                                .setTitle("BAZ ajou")
                                .setMessage("Ou deja gen dènye vèsyon an (v" + current + ").")
                                .setPositiveButton("OK", null)
                                .show();
                    });
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private final class AndroidSystemBridge {
        @JavascriptInterface public String getBundleVersion() { return getInstalledVersionName().replace("-offline", ""); }
        @JavascriptInterface public String getBundleSource() { return webSource; }
        @JavascriptInterface public String getNativeDiag() {
            String ver = getInstalledVersionName().replace("-offline", "");
            return "native=" + ver + " bundle=" + ver + " source=" + webSource + " " + fatiman.diag() + " offline=" + offlineMode;
        }
        @JavascriptInterface
        public String getLocalDateTime() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                DateTimeFormatter fmt = DateTimeFormatter.ofPattern("EEEE, MMMM d, yyyy 'at' h:mm a z", Locale.US);
                return ZonedDateTime.now().format(fmt);
            }
            SimpleDateFormat sdf = new SimpleDateFormat("EEEE, MMMM d, yyyy 'at' h:mm a z", Locale.US);
            return sdf.format(new Date());
        }

        @JavascriptInterface
        public String getLocation() {
            try {
                boolean hasFine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
                boolean hasCoarse = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
                if (!hasFine && !hasCoarse) return "";
                android.location.LocationManager lm = (android.location.LocationManager) getSystemService(Context.LOCATION_SERVICE);
                if (lm == null) return "";
                android.location.Location loc = null;
                if (hasFine) {
                    loc = lm.getLastKnownLocation(android.location.LocationManager.GPS_PROVIDER);
                }
                if (loc == null) {
                    loc = lm.getLastKnownLocation(android.location.LocationManager.NETWORK_PROVIDER);
                }
                if (loc == null) return sessionCoordsJson;
                persistLocation(loc);
                JSONObject obj = new JSONObject();
                obj.put("lat", loc.getLatitude());
                obj.put("lon", loc.getLongitude());
                return obj.toString();
            } catch (Exception e) {
                return sessionCoordsJson;
            }
        }

        @JavascriptInterface public void requestLocation() { runOnUiThread(() -> requestLocationUpdate()); }
        @JavascriptInterface public boolean hasPermission(String name) {
            String perm = permissionFor(name);
            return perm != null && checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED;
        }
        @JavascriptInterface public void requestPermission(String name) {
            String perm = permissionFor(name);
            if (perm == null) return;
            int code = Manifest.permission.CAMERA.equals(perm) ? REQ_CAMERA
                : Manifest.permission.READ_CALENDAR.equals(perm) ? REQ_CALENDAR
                : Manifest.permission.READ_CONTACTS.equals(perm) ? REQ_CONTACTS
                : Manifest.permission.RECORD_AUDIO.equals(perm) ? REQ_RECORD_AUDIO
                : REQ_LOCATION;
            runOnUiThread(() -> requestPermissions(new String[]{perm}, code));
        }
        @JavascriptInterface public String getAudioDspStatus() {
            try {
                boolean ns = android.media.audiofx.NoiseSuppressor.isAvailable();
                boolean aec = android.media.audiofx.AcousticEchoCanceler.isAvailable();
                return "{\"voice_recognition\":true,\"noise_suppressor\":" + ns
                    + ",\"echo_canceler\":" + aec + "}";
            } catch (Exception e) {
                return "{\"voice_recognition\":true,\"noise_suppressor\":false,\"echo_canceler\":false}";
            }
        }
        @JavascriptInterface public void openAppSettings() {
            try {
                android.content.Intent i = new android.content.Intent(
                    android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    android.net.Uri.parse("package:" + getPackageName()));
                startActivity(i);
            } catch (Exception ignored) {}
        }
        @JavascriptInterface public void setWakeWordEnabled(boolean enabled) {
            runOnUiThread(() -> setNativeWakeEnabled(enabled));
        }
        @JavascriptInterface public boolean isWakeWordAvailable() {
            return SpeechRecognizer.isRecognitionAvailable(MainActivity.this);
        }
        @JavascriptInterface public void setSideButtonEnabled(boolean e) {
            sideButtonEnabled = e;
            getSharedPreferences("baz_mic", Context.MODE_PRIVATE).edit().putBoolean("side_button", e).apply();
            Log.i("BAZ_MIC", "sidebutton enabled=" + e + " trigger=paramet");
        }
        @JavascriptInterface public void setThemePref(String theme) {
            if (theme == null) return;
            getSharedPreferences("baz_ui", Context.MODE_PRIVATE).edit().putString("baz_theme", theme).apply();
        }
        @JavascriptInterface public String getThemePref() {
            String v = getSharedPreferences("baz_ui", Context.MODE_PRIVATE).getString("baz_theme", "");
            return v != null ? v : "";
        }
        @JavascriptInterface public void setKeepScreenOn(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
        @JavascriptInterface public void notifyTtsStarted() {
            jsSpeaking = true;
            runOnUiThread(() -> {
                stopWakeListening();
                getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
        @JavascriptInterface public void notifyTtsFinished() {
            jsSpeaking = false;
            wakeCooldownUntil = System.currentTimeMillis() + 2000; // ignore own voice echo
        }
        @JavascriptInterface public void pauseWakeWord() { runOnUiThread(() -> stopWakeListening()); }
        @JavascriptInterface public void resumeWakeWord() {
            runOnUiThread(() -> { if (isForeground && wakeEnabled && !jsSpeaking && !sttListening) startWakeListening(); });
        }

        @JavascriptInterface
        public String getAppVersion() {
            return getInstalledVersionName();
        }

        @JavascriptInterface
        public int getAppVersionCode() {
            return getInstalledVersionCode();
        }

        @JavascriptInterface
        public void reloadLatest() {
            offlineMode = !hasNetwork();
            runOnUiThread(() -> {
                if (webView != null) {
                    webView.clearCache(true);
                    webView.loadUrl(BAZ_URL + "?v=" + getInstalledVersionName() + "&t=" + System.currentTimeMillis());
                }
            });
        }

        @JavascriptInterface
        public boolean isOnline() {
            boolean online = hasNetwork();
            if (online && offlineMode) offlineMode = false;
            return online;
        }

        @JavascriptInterface
        public void setWakeSensitivity(String level) {
            String v = "normal";
            if ("easy".equalsIgnoreCase(level) || "fasil".equalsIgnoreCase(level)) v = "easy";
            else if ("strict".equalsIgnoreCase(level) || "strik".equalsIgnoreCase(level)) v = "strict";
            wakeSensitivity = v;
            try { getSharedPreferences("baz_ui", Context.MODE_PRIVATE).edit().putString("wake_sensitivity", v).apply(); } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String getWakeSensitivity() {
            return wakeSensitivity;
        }

        @JavascriptInterface public String getCrashLog() { return readCrashLog(); }
        @JavascriptInterface public void clearCrashLog() {
            try { new File(getFilesDir(), "baz_crash.log").delete(); } catch (Exception ignored) {}
        }
        @JavascriptInterface
        public void checkForUpdates() {
            checkForAppUpdate(true);
        }

        @JavascriptInterface
        public void shareText(String title, String text) {
            runOnUiThread(() -> {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(Intent.EXTRA_SUBJECT, title != null ? title : "BAZ Dokiman");
                    send.putExtra(Intent.EXTRA_TEXT, text != null ? text : "");
                    startActivity(Intent.createChooser(send, "Pataje / Sove nan Google Drive"));
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void printHtml(String title, String html) {
            runOnUiThread(() -> {
                try {
                    WebView printView = new WebView(MainActivity.this);
                    printView.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView view, String url) {
                            PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                            if (pm != null) {
                                String jobName = (title != null && !title.isEmpty()) ? title : "BAZ Dokiman";
                                PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(jobName);
                                pm.print(jobName, adapter, new PrintAttributes.Builder().build());
                            }
                        }
                    });
                    printView.loadDataWithBaseURL(null, html != null ? html : "", "text/html", "UTF-8", null);
                } catch (Exception ignored) {}
            });
        }


        // ---- BAZ 2.0.0 device assistant (consent-gated in JS; sensitive = compose/dial only) ----
        private String torchId = null; private boolean torchOn = false;
        @JavascriptInterface public String deviceStatus() {
            try {
                JSONObject o = new JSONObject();
                BatteryManager bm = (BatteryManager) getSystemService(Context.BATTERY_SERVICE);
                o.put("battery", bm != null ? bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) : -1);
                StatFs sf = new StatFs(Environment.getDataDirectory().getPath());
                o.put("freeGb", Math.round(sf.getAvailableBytes() / 107374182.4) / 10.0);
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                NetworkCapabilities nc = cm != null ? cm.getNetworkCapabilities(cm.getActiveNetwork()) : null;
                o.put("online", nc != null && nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET));
                o.put("torch", torchOn);
                if (Build.VERSION.SDK_INT >= 29) {
                    RoleManager rm = (RoleManager) getSystemService(Context.ROLE_SERVICE);
                    o.put("assistantRole", rm != null && rm.isRoleHeld(RoleManager.ROLE_ASSISTANT));
                }
                return o.toString();
            } catch (Exception e) { return "{\"error\":\"" + e.getMessage() + "\"}"; }
        }
        @JavascriptInterface public String listApps() {
            try {
                Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> apps = getPackageManager().queryIntentActivities(main, 0);
                org.json.JSONArray arr = new org.json.JSONArray();
                for (ResolveInfo ri : apps) {
                    JSONObject o = new JSONObject();
                    o.put("name", ri.loadLabel(getPackageManager()).toString());
                    o.put("pkg", ri.activityInfo.packageName);
                    arr.put(o);
                }
                return arr.toString();
            } catch (Exception e) { return "[]"; }
        }
        @JavascriptInterface public String deviceAction(String action, String arg, String arg2) {
            final String a = action == null ? "" : action.trim().toLowerCase(Locale.ROOT);
            final String x = arg == null ? "" : arg.trim();
            final String y = arg2 == null ? "" : arg2.trim();
            runOnUiThread(() -> {
                try {
                    switch (a) {
                        case "open_app": {
                            String q = x.toLowerCase(Locale.ROOT);
                            Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
                            Intent best = null; int bestScore = -1;
                            for (ResolveInfo ri : getPackageManager().queryIntentActivities(main, 0)) {
                                String name = ri.loadLabel(getPackageManager()).toString().toLowerCase(Locale.ROOT);
                                int s = name.equals(q) ? 3 : name.startsWith(q) ? 2 : name.contains(q) ? 1 : -1;
                                if (s > bestScore) { bestScore = s; best = getPackageManager().getLaunchIntentForPackage(ri.activityInfo.packageName); }
                            }
                            if (best != null && bestScore >= 0) startActivity(best);
                            else startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=" + Uri.encode(x))));
                            break; }
                        case "flashlight": {
                            CameraManager cam = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
                            if (cam != null) {
                                if (torchId == null) for (String id : cam.getCameraIdList()) { torchId = id; break; }
                                torchOn = !"off".equals(y);
                                if (torchId != null) cam.setTorchMode(torchId, torchOn);
                            } break; }
                        case "volume": {
                            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                            if (am != null) am.adjustStreamVolume(AudioManager.STREAM_MUSIC,
                                "down".equals(y) ? AudioManager.ADJUST_LOWER : "mute".equals(y) ? AudioManager.ADJUST_MUTE : AudioManager.ADJUST_RAISE,
                                AudioManager.FLAG_SHOW_UI);
                            break; }
                        case "alarm": {
                            int h = 7, m = 0;
                            try { String[] p = x.split(":"); h = Integer.parseInt(p[0]); m = p.length > 1 ? Integer.parseInt(p[1]) : 0; } catch (Exception ignored) {}
                            Intent i = new Intent(AlarmClock.ACTION_SET_ALARM)
                                .putExtra(AlarmClock.EXTRA_HOUR, h).putExtra(AlarmClock.EXTRA_MINUTES, m)
                                .putExtra(AlarmClock.EXTRA_MESSAGE, y.isEmpty() ? "BAZ" : y)
                                .putExtra(AlarmClock.EXTRA_SKIP_UI, false);
                            startActivity(i); break; }
                        case "timer": {
                            int sec = 300; try { sec = Integer.parseInt(x); } catch (Exception ignored) {}
                            startActivity(new Intent(AlarmClock.ACTION_SET_TIMER)
                                .putExtra(AlarmClock.EXTRA_LENGTH, sec).putExtra(AlarmClock.EXTRA_SKIP_UI, false));
                            break; }
                        case "calendar": {
                            Intent i = new Intent(Intent.ACTION_INSERT).setData(CalendarContract.Events.CONTENT_URI)
                                .putExtra(CalendarContract.Events.TITLE, x.isEmpty() ? "Evènman BAZ" : x);
                            startActivity(i); break; }
                        case "maps": startActivity(new Intent(Intent.ACTION_VIEW,
                            Uri.parse("geo:0,0?q=" + Uri.encode(x)))); break;
                        case "directions": startActivity(new Intent(Intent.ACTION_VIEW,
                            Uri.parse("https://www.google.com/maps/dir/?api=1&destination=" + Uri.encode(x)))); break;
                        case "dial": // compose only: user presses call in dialer
                            startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(x)))); break;
                        case "sms": // compose only: user presses send
                            startActivity(new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(x)))
                                .putExtra("sms_body", y)); break;
                        case "email": startActivity(new Intent(Intent.ACTION_SENDTO,
                            Uri.parse("mailto:" + Uri.encode(x))).putExtra(Intent.EXTRA_SUBJECT, y)); break;
                        case "web_search": startActivity(new Intent(Intent.ACTION_VIEW,
                            Uri.parse("https://duckduckgo.com/?q=" + Uri.encode(x)))); break;
                        case "youtube": startActivity(new Intent(Intent.ACTION_VIEW,
                            Uri.parse("https://www.youtube.com/results?search_query=" + Uri.encode(x)))); break;
                        case "settings": {
                            String s = Settings.ACTION_SETTINGS;
                            if ("wifi".equals(x)) s = Build.VERSION.SDK_INT >= 29 ? Settings.Panel.ACTION_WIFI : Settings.ACTION_WIFI_SETTINGS;
                            else if ("bluetooth".equals(x)) s = Settings.ACTION_BLUETOOTH_SETTINGS;
                            else if ("display".equals(x)) s = Settings.ACTION_DISPLAY_SETTINGS;
                            else if ("sound".equals(x)) s = Settings.ACTION_SOUND_SETTINGS;
                            else if ("apps".equals(x)) s = Settings.ACTION_APPLICATION_SETTINGS;
                            else if ("assistant".equals(x)) s = Settings.ACTION_VOICE_INPUT_SETTINGS;
                            startActivity(new Intent(s)); break; }
                        case "assistant_role": {
                            if (Build.VERSION.SDK_INT >= 29) {
                                RoleManager rm = (RoleManager) getSystemService(Context.ROLE_SERVICE);
                                if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT) && !rm.isRoleHeld(RoleManager.ROLE_ASSISTANT))
                                    startActivityForResult(rm.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT), 2001);
                                else startActivity(new Intent(Settings.ACTION_VOICE_INPUT_SETTINGS));
                            } else startActivity(new Intent(Settings.ACTION_VOICE_INPUT_SETTINGS));
                            break; }
                        case "clipboard": {
                            ClipboardManager cb = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                            if (cb != null) cb.setPrimaryClip(ClipData.newPlainText("BAZ", x));
                            break; }
                        case "vibrate": {
                            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                            if (v != null) v.vibrate(VibrationEffect.createOneShot(200, VibrationEffect.DEFAULT_AMPLITUDE));
                            break; }
                        default: Log.w("BAZ_DEVICE", "unknown action " + a);
                    }
                    Log.i("BAZ_DEVICE", "action=" + a);
                } catch (Exception e) { Log.w("BAZ_DEVICE", a + ": " + e); }
            });
            return "ok:" + a;
        }

        @JavascriptInterface
        public void openUrl(String url) {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {}
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (requestCode == REQ_LOCATION && granted) requestLocationUpdate();
        if (requestCode == REQ_RECORD_AUDIO && wakeEnabled && granted) startWakeListening();
        if (requestCode == REQ_RECORD_AUDIO && pendingWebPermission != null) {
            if (granted) {
                pendingWebPermission.grant(pendingWebPermission.getResources());
            } else {
                pendingWebPermission.deny();
            }
            pendingWebPermission = null;
        }
        String key = requestCode == REQ_LOCATION ? "gps_location"
            : requestCode == REQ_CAMERA ? "camera_vision"
            : requestCode == REQ_RECORD_AUDIO ? "microphone"
            : requestCode == REQ_CONTACTS ? "contacts_readonly"
            : requestCode == REQ_CALENDAR ? "google_calendar_tasks" : null;
        if (key != null && webView != null) {
            String js = "window.__bazPermissionResult && window.__bazPermissionResult("
                + JSONObject.quote(key) + "," + granted + ");";
            runOnUiThread(() -> webView.evaluateJavascript(js, null));
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    public class AndroidModelBridge {
        @JavascriptInterface
        public boolean hasEmbeddedModel() {
            try (InputStream is = getAssets().open("fatiman-onnx/bundle.json")) {
                return is != null;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String getBaseUrl() {
            return "https://baz-local-model.internal/fatiman-onnx/";
        }
    }

    private void dispatchTtsEvent(String id, String type, String voiceId, String error) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id); o.put("type", type); o.put("voiceId", voiceId); o.put("error", error);
            String js = "window.__bazNativeTtsEvent && window.__bazNativeTtsEvent(" + o.toString() + ");";
            runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
        } catch (Exception e) { Log.w(FatimanNativeEngine.TAG, "dispatchTtsEvent: " + e); }
    }

    private String permissionFor(String name) {
        if (name == null) return null;
        switch (name) {
            case "camera": case "CAMERA": return Manifest.permission.CAMERA;
            case "calendar": case "READ_CALENDAR": return Manifest.permission.READ_CALENDAR;
            case "contacts": case "READ_CONTACTS": return Manifest.permission.READ_CONTACTS;
            case "mic": case "microphone": case "RECORD_AUDIO":
                return Manifest.permission.RECORD_AUDIO;
            case "location": case "gps":
                return Manifest.permission.ACCESS_FINE_LOCATION;
            default: return null;
        }
    }
    // Session-only GPS: in-memory + sessionStorage, never persisted/logged.
    // Legacy SharedPreferences coords are purged, never read back.
    private void persistLocation(Location loc) {
        try {
            JSONObject o = new JSONObject();
            o.put("lat", loc.getLatitude()); o.put("lon", loc.getLongitude());
            o.put("at", System.currentTimeMillis());
            sessionCoordsJson = o.toString();
            getSharedPreferences("baz_location", Context.MODE_PRIVATE).edit()
                .remove("coords_json").apply();
            pushPersistedLocationToWeb();
        } catch (Exception e) { Log.w("BAZ_LOC", "session: " + e); }
    }
    private void pushPersistedLocationToWeb() {
        getSharedPreferences("baz_location", Context.MODE_PRIVATE).edit()
            .remove("coords_json").apply();
        if (sessionCoordsJson == null || sessionCoordsJson.isEmpty() || webView == null) return;
        String js = "try{localStorage.removeItem('baz_last_coords');"
            + "sessionStorage.setItem('baz_session_coords',"
            + JSONObject.quote(sessionCoordsJson) + ");}catch(e){}";
        runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
    }
    private void requestLocationUpdate() {
        boolean fine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarse = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!fine && !coarse) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
            return;
        }
        try {
            LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return;
            Location last = null;
            for (String prov : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                try { Location l = lm.getLastKnownLocation(prov);
                    if (l != null && (last == null || l.getTime() > last.getTime())) last = l;
                } catch (Exception ignored) {}
            }
            if (last != null) persistLocation(last);
            LocationListener once = new LocationListener() {
                public void onLocationChanged(Location loc) {
                    persistLocation(loc);
                    try { lm.removeUpdates(this); } catch (Exception ignored) {}
                }
                public void onProviderDisabled(String p) {}
                public void onProviderEnabled(String p) {}
                public void onStatusChanged(String p, int st, Bundle ex) {}
            };
            String prov = lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                ? LocationManager.GPS_PROVIDER : LocationManager.NETWORK_PROVIDER;
            lm.requestLocationUpdates(prov, 0, 0, once, Looper.getMainLooper());
            mainHandler.postDelayed(() -> { try { lm.removeUpdates(once); } catch (Exception ignored) {} }, 15000);
        } catch (Exception e) { Log.w("BAZ_LOC", "requestLocationUpdate: " + e); }
    }

    // ---- Bug 4: native "Hey Baz" wake word (SpeechRecognizer + AudioFocus) ----
    private void setNativeWakeEnabled(boolean enabled) {
        sideButtonEnabled = getSharedPreferences("baz_mic", Context.MODE_PRIVATE).getBoolean("side_button", false);
        wakeEnabled = enabled;
        Log.i("BAZ_WAKE", "setWakeWordEnabled=" + enabled
            + " recognizerAvailable=" + SpeechRecognizer.isRecognitionAvailable(this));
        if (enabled) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
                return;
            }
            startWakeListening();
        } else stopWakeListening();
    }
    private boolean requestWakeAudioFocus() {
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            wakeFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setOnAudioFocusChangeListener(focus -> {
                    if (focus == AudioManager.AUDIOFOCUS_LOSS) stopWakeListening();
                }).build();
            return am.requestAudioFocus(wakeFocusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        }
        return am.requestAudioFocus(null, AudioManager.STREAM_MUSIC,
            AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }
    private void abandonWakeAudioFocus() {
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && wakeFocusRequest != null)
            am.abandonAudioFocusRequest(wakeFocusRequest);
        else am.abandonAudioFocus(null);
    }
    private void startWakeListening() {
        if (!isForeground || !wakeEnabled || wakeListening || jsSpeaking || sttListening) return;
        if (!micTransition("WAKE_ARMED", "wake-start")) {
            mainHandler.postDelayed(() -> { if (isForeground && wakeEnabled && !wakeListening && !jsSpeaking && !sttListening) startWakeListening(); }, 420);
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            Log.e("BAZ_WAKE", "SpeechRecognizer unavailable on device");
            dispatchWakeEvent("error", "SpeechRecognizer pa disponib sou aparèy sa a");
            return;
        }
        // No transient audio-focus grab per cycle (that ducked/chimed).
        wakeGen = micGeneration; // 1.8.0 fix: listener reused across cycles
        if (wakeRecognizer == null) {
            wakeRecognizer = (Build.VERSION.SDK_INT >= 31
                && SpeechRecognizer.isOnDeviceRecognitionAvailable(this))
                ? SpeechRecognizer.createOnDeviceSpeechRecognizer(this)
                : SpeechRecognizer.createSpeechRecognizer(this);
            wakeRecognizer.setRecognitionListener(new RecognitionListener() {
                public void onResults(Bundle b) { if (wakeGen != micGeneration) return; handleWakeResults(b, true); if (isForeground && wakeEnabled && !wakeListening && !jsSpeaking && !sttListening) restartWakeSoon(0); }
                public void onPartialResults(Bundle b) { if (wakeGen != micGeneration) return; handleWakeResults(b, false); }
                public void onError(int error) {
                    if (wakeGen != micGeneration) return;
                    wakeListening = false;
                    Log.w("BAZ_WAKE", "recognizer error=" + error);
                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        dispatchWakeEvent("error", "Pèmisyon mikwo bloke");
                        return;
                    }
                    restartWakeSoon(error);
                }
                public void onReadyForSpeech(Bundle b) { Log.i("BAZ_WAKE", "silent WAKE_ARMED (no chime)"); }
                public void onBeginningOfSpeech() {}
                public void onRmsChanged(float rms) { if (rms > wakeRmsPeak) wakeRmsPeak = rms; }
                public void onBufferReceived(byte[] buf) {}
                public void onEndOfSpeech() {}
                public void onEvent(int t, Bundle b) {}
            });
        }
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ht-HT");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "ht-HT");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 4000);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 4000);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 15000);
        suppressRecognizerBeep();
        try {
            wakeRecognizer.startListening(intent);
            wakeListening = true;
            wakeSessionStartedAt = System.currentTimeMillis();
        } catch (Exception e) {
            Log.e("BAZ_WAKE", "startListening failed: " + e);
            restartWakeSoon(-1);
        }
    }
    private void restartWakeSoon(int errorCode) {
        wakeListening = false;
        if (!isForeground || !wakeEnabled || jsSpeaking || sttListening) { micTransition("IDLE", "wake-off-or-bg", "system"); return; }
        // Exponential backoff: 3s,6s,12s,24s,30s cap. Retries reset ONLY on
        // a true wake or a session that lived >60s - never onReady (that
        // reset made the old 800ms loop infinite + audible).
        if (System.currentTimeMillis() - wakeSessionStartedAt > 60000) micRetries = 0;
        long delay = Math.min(30000L, 3000L << Math.min(micRetries, 4));
        micRetries++;
        Log.i("BAZ_MIC", "WAKE_ARMED silent-restart delayMs=" + delay
            + " error=" + errorCode + " retries=" + micRetries + " trigger=system");
        final int gen = micGeneration;
        mainHandler.postDelayed(() -> { if (isForeground && wakeEnabled && !jsSpeaking && !sttListening && gen == micGeneration && !wakeListening) startWakeListening(); }, delay);
    }
    private void stopWakeListening() {
        wakeListening = false;
        micGeneration++; // stale callbacks from this session are now inert
        if (wakeRecognizer != null) {
            try { wakeRecognizer.stopListening(); wakeRecognizer.cancel(); wakeRecognizer.destroy(); }
            catch (Exception ignored) {}
            wakeRecognizer = null;
        }
        abandonWakeAudioFocus();
        if (!wakeEnabled) micTransition("IDLE", "wake-stop");
    }
    private void suppressRecognizerBeep() {
        // Mute notification/system streams only around startListening so the
        // recognizer beep is inaudible; restore right after. On-device
        // recognizer (preferred above) does not beep at all.
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            am.adjustStreamVolume(AudioManager.STREAM_NOTIFICATION, AudioManager.ADJUST_MUTE, 0);
            am.adjustStreamVolume(AudioManager.STREAM_SYSTEM, AudioManager.ADJUST_MUTE, 0);
            mainHandler.postDelayed(() -> {
                try {
                    am.adjustStreamVolume(AudioManager.STREAM_NOTIFICATION, AudioManager.ADJUST_UNMUTE, 0);
                    am.adjustStreamVolume(AudioManager.STREAM_SYSTEM, AudioManager.ADJUST_UNMUTE, 0);
                } catch (Exception ignored) {}
            }, 700);
        } catch (Exception ignored) {}
    }
    @Override public boolean onKeyDown(int keyCode, android.view.KeyEvent event) {
        if (keyCode == android.view.KeyEvent.KEYCODE_HEADSETHOOK
            || keyCode == android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            || keyCode == android.view.KeyEvent.KEYCODE_VOICE_ASSIST) {
            Log.i("BAZ_MIC", "sidebutton key=" + keyCode + " enabled=" + sideButtonEnabled + " trigger=sidebutton");
            if (!sideButtonEnabled) return true; // ignore accidental press
            dispatchWakeEvent("wake", "");
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }
    private long lastWakeAt = 0;
    // 2.0.4 sustained wake: partial "hey baz" alone (own TTS echo / TV /
    // ambient) must NOT cut reading. Require the phrase in 2 partials
    // spanning >=600ms, or a final result, before dispatching wake.
    private long wakePhraseFirstSeenAt = 0; private int wakePhraseHits = 0;
    private float wakeRmsPeak = -99f;
    private void handleWakeResults(Bundle b, boolean isFinal) {
        if (b == null) return;
        ArrayList<String> texts = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (texts == null) return;
        String sens = wakeSensitivity != null ? wakeSensitivity : "normal";
        String pat = "easy".equals(sens)
            ? "(?i)\\b(hey\\s+baz|ok\\s+baz|bonjou\\s+baz|hey\\s+boss|hey\\s+bas|ey\\s+baz|eh\\s+baz|ay\\s+baz|hey\\s+buzz|e\\s+baz)\\b[,!?.:\\s]*(.*)"
            : ("strict".equals(sens)
                ? "(?i)\\b(hey\\s+baz|ok\\s+baz|bonjou\\s+baz)\\b[,!?.:\\s]*(.*)"
                : "(?i)\\b(hey\\s+baz|ok\\s+baz|bonjou\\s+baz|hey\\s+boss|hey\\s+bas|ey\\s+baz)\\b[,!?.:\\s]*(.*)");
        long minSustainMs = "easy".equals(sens) ? 180L : ("strict".equals(sens) ? 600L : 350L);
        int minHits = "easy".equals(sens) ? 1 : 2;
        for (String t : texts) {
            if (t == null) continue;
            java.util.regex.Matcher m = java.util.regex.Pattern.compile(pat).matcher(t.trim());
            if (!m.find()) continue;
            long now = System.currentTimeMillis();
            if (now < wakeCooldownUntil) { Log.i("BAZ_WAKE", "ignored during TTS echo cooldown"); return; }
            if (now - lastWakeAt < 2000) return;
            if (!isFinal) { // sustained-speech gate for partials
                if (wakePhraseFirstSeenAt == 0 || now - wakePhraseFirstSeenAt > 2500) {
                    wakePhraseFirstSeenAt = now; wakePhraseHits = 1;
                    if (minHits > 1) {
                        Log.i("BAZ_WAKE", "partial wake held for sustain confirm sens=" + sens + " rmsPeak=" + wakeRmsPeak);
                        return;
                    }
                } else {
                    wakePhraseHits++;
                }
                if (wakePhraseHits < minHits || (minHits > 1 && now - wakePhraseFirstSeenAt < minSustainMs)) return;
            }
            wakePhraseFirstSeenAt = 0; wakePhraseHits = 0; wakeRmsPeak = -99f;
            micRetries = 0;
            lastWakeAt = now;
            String trailing = m.group(2) != null ? m.group(2).trim() : "";
            Log.i("BAZ_WAKE", "wake heard (" + sens + "): \"" + t + "\" trailing=\"" + trailing + "\"");
            micTransition("LISTENING", "wake-heard-release");
            stopWakeListening(); // wake listener RELEASES mic; JS listening turn owns it now
            dispatchWakeEvent("wake", trailing);
            return;
        }
    }

    // ---- 1.6.8 STT speed: on-device-first hybrid, streaming partials ----
    // Native SpeechRecognizer (on-device preferred API31+, ht-HT, partials)
    // is the instant draft; JS shows words while speaking and submits the
    // final draft immediately. Server Whisper refinement never blocks.
    // Silence extras 800ms (was wake 4000ms); JS watchdog caps the turn.
    private void dispatchSttEvent(String type, String text, float conf, int err) {
        try {
            JSONObject o = new JSONObject();
            o.put("type", type); o.put("text", text == null ? "" : text);
            o.put("confidence", conf); o.put("error", err);
            o.put("onDevice", sttOnDevice); o.put("online", sttOnline);
            o.put("engine", sttOnDevice ? "android-ondevice-ht" : "android-cloud-ht");
            o.put("rmsAvg", sttRmsCount > 0 ? sttRmsSum / sttRmsCount : -99);
            o.put("elapsedMs", sttStartedAt > 0 ? System.currentTimeMillis() - sttStartedAt : 0);
            o.put("rmsPeak", sttRmsPeak); o.put("lang", "ht-HT");
            sttDiag = "engine=" + o.optString("engine") + " online=" + sttOnline
                + " lang=ht-HT rmsPeakDb=" + String.format(Locale.US, "%.1f", sttRmsPeak)
                + " rmsAvgDb=" + String.format(Locale.US, "%.1f", sttRmsCount > 0 ? sttRmsSum / sttRmsCount : -99)
                + " error=" + err + " type=" + type;
            String js = "window.__bazSttEvent && window.__bazSttEvent(" + o.toString() + ");";
            runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
        } catch (Exception ignored) {}
    }
    private void startNativeSttTurn() {
        runOnUiThread(() -> {
            if (sttListening) return;
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
                dispatchSttEvent("error", "", 0f, SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS);
                return;
            }
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                dispatchSttEvent("error", "", 0f, SpeechRecognizer.ERROR_CLIENT); return;
            }
            stopWakeListening(); // single mic owner: wake releases first
            micTransition("LISTENING", "native-stt-start", "tap");
            // 1.8.0 ROOT-CAUSE FIX: listener was created once capturing the
            // first turn's generation; micTransition increments it every
            // turn, so partial/final/error of every later turn were dropped
            // (STT "not taking voice"). Generation is now a per-turn field.
            sttGen = micGeneration;
            sttStartedAt = System.currentTimeMillis(); sttLastPartial = "";
            sttRmsPeak = -99f; sttRmsSum = 0; sttRmsCount = 0;
            // 1.8.1 engine audit: on-device ht-HT was preferred even online
            // (weak, phone-to-mouth). Online -> cloud recognizer ht-HT
            // (stronger model/AGC); offline/airplane -> on-device ht-HT.
            try { ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
                NetworkCapabilities nc = cm != null ? cm.getNetworkCapabilities(cm.getActiveNetwork()) : null;
                sttOnline = nc != null && nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            } catch (Exception e) { sttOnline = false; }
            boolean wantOnDevice = !sttOnline && Build.VERSION.SDK_INT >= 31
                && SpeechRecognizer.isOnDeviceRecognitionAvailable(this);
            if (sttRecognizer != null && wantOnDevice != sttOnDevice) {
                try { sttRecognizer.destroy(); } catch (Exception ignored) {} sttRecognizer = null; }
            sttOnDevice = wantOnDevice;
            if (sttRecognizer == null) {
                sttRecognizer = wantOnDevice
                    ? SpeechRecognizer.createOnDeviceSpeechRecognizer(this)
                    : SpeechRecognizer.createSpeechRecognizer(this);
                sttRecognizer.setRecognitionListener(new RecognitionListener() {
                    public void onResults(Bundle b) {
                        if (sttGen != micGeneration) return;
                        sttListening = false;
                        ArrayList<String> t = b != null ? b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
                        float[] c = b != null ? b.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES) : null;
                        String text = (t != null && !t.isEmpty()) ? t.get(0) : sttLastPartial;
                        Log.i("BAZ_STT", "final ms=" + (System.currentTimeMillis()-sttStartedAt) + " text=" + text);
                        dispatchSttEvent("final", text, (c != null && c.length > 0) ? c[0] : -1f, 0);
                    }
                    public void onPartialResults(Bundle b) {
                        if (sttGen != micGeneration) return;
                        ArrayList<String> t = b != null ? b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
                        if (t == null || t.isEmpty() || t.get(0) == null) return;
                        sttLastPartial = t.get(0);
                        dispatchSttEvent("partial", sttLastPartial, -1f, 0);
                    }
                    public void onError(int error) {
                        if (sttGen != micGeneration) return;
                        sttListening = false;
                        Log.w("BAZ_STT", "error=" + error + " partial=" + sttLastPartial);
                        // Partial already heard = usable draft, never hang.
                        if (!sttLastPartial.trim().isEmpty()
                            && error != SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS)
                            dispatchSttEvent("final", sttLastPartial, -1f, error);
                        else dispatchSttEvent("error", "", 0f, error);
                    }
                    public void onReadyForSpeech(Bundle b) { dispatchSttEvent("ready", "", 0f, 0); }
                    public void onBeginningOfSpeech() { dispatchSttEvent("speech", "", 0f, 0); }
                    public void onRmsChanged(float rms) {
                        if (rms > sttRmsPeak) sttRmsPeak = rms;
                        sttRmsSum += rms; sttRmsCount++;
                        long now = System.currentTimeMillis();
                        if (now - sttRmsLastDispatch >= 80) { sttRmsLastDispatch = now;
                            dispatchSttEvent("rms", sttLastPartial, rms, 0); }
                    }
                    public void onBufferReceived(byte[] buf) {}
                    public void onEndOfSpeech() { dispatchSttEvent("end", sttLastPartial, 0f, 0); }
                    public void onEvent(int t, Bundle b) {}
                });
            }
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ht-HT");
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "ht-HT");
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1800);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1800);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 0);
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, sttOnDevice);
            if (Build.VERSION.SDK_INT >= 33) intent.putStringArrayListExtra(
                "android.speech.extra.BIASING_STRINGS", new ArrayList<>(java.util.Arrays.asList(
                "BAZ","Hey Baz","Kreyòl Ayisyen","kijan ou ye","sak pase","mèsi","kanpe","ase","orevwa",
                "ventnef","twa mil dola","used car","job","Pòtoprens","Ayiti","de zan","konbyen kòb",
                "nouvèl sou Ayiti","Fanm","Gason","tanpri","Bondye","legliz")));
            suppressRecognizerBeep();
            try {
                sttRecognizer.startListening(intent);
                sttListening = true;
                Log.i("BAZ_STT", "start engine=" + (sttOnDevice ? "android-ondevice-ht" : "android-cloud-ht") + " online=" + sttOnline);
            } catch (Exception e) {
                sttListening = false;
                dispatchSttEvent("error", "", 0f, SpeechRecognizer.ERROR_CLIENT);
            }
        });
    }
    private void stopNativeSttTurn(boolean deliver) {
        runOnUiThread(() -> {
            if (sttRecognizer != null) {
                try { if (deliver) sttRecognizer.stopListening(); else sttRecognizer.cancel(); }
                catch (Exception ignored) {}
            }
            if (!deliver) { sttListening = false; micGeneration++; }
        });
    }
    private void dispatchWakeEvent(String type, String trailing) {
        String js = "window.__bazWakeWord && window.__bazWakeWord("
            + JSONObject.quote(type) + "," + JSONObject.quote(trailing) + ");";
        runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
    }

    @Override
    protected void onResume() {
        super.onResume();
        isForeground = true;
        // Re-evaluate live connectivity on resume so sticky offlineMode can never persist
        boolean online = hasNetwork();
        if (online && offlineMode) {
            offlineMode = false;
            if (webView != null) {
                webView.post(() -> webView.evaluateJavascript("window.__bazOnNetworkOnline && window.__bazOnNetworkOnline();", null));
            }
        }
        // Keep phone screen awake while BAZ is open and active (prevents timeout mid-reading)
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (wakeEnabled && !jsSpeaking && !sttListening && !wakeListening) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                startWakeListening();
            }
        }
    }

    @Override
    protected void onPause() {
        isForeground = false;
        // Release microphone immediately so other apps (phone, recorder, Gemini, etc.) have full access
        stopNativeSttTurn(false);
        stopWakeListening();
        getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        super.onPause();
    }

    @Override
    protected void onStop() {
        isForeground = false;
        stopNativeSttTurn(false);
        stopWakeListening();
        getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        wakeEnabled = false;
        if (networkCallback != null) {
            try {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm != null) cm.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {}
            networkCallback = null;
        }
        stopNativeSttTurn(false);
        if (sttRecognizer != null) { sttRecognizer.destroy(); sttRecognizer = null; }
        stopWakeListening();
        if (wakeRecognizer != null) { wakeRecognizer.destroy(); wakeRecognizer = null; }
        if (fatiman != null) fatiman.stop();
        if (nativeTts != null) {
            nativeTts.stop();
            nativeTts.shutdown();
            nativeTts = null;
        }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_FILE_CHOOSER || filePathCallback == null) return;
        Uri[] results = null;
        if (resultCode == Activity.RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                results = new Uri[n];
                for (int i = 0; i < n; i++) results[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                results = new Uri[]{ data.getData() };
            }
        }
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    @Override
    public void onBackPressed() {
        if (customVideoView != null) {
            exitFullscreenCustomView();
            return;
        }
        if (webView == null) { super.onBackPressed(); return; }
        if (isExternalPage) {
            if (webView.canGoBack()) webView.goBack();
            else returnToBazHome();
            return;
        }
        // In-app history stack first (panel/modal/frame, root double-toast);
        // only a JS "exit" verdict closes the app.
        webView.evaluateJavascript(
            "(window.__bazBack ? window.__bazBack() : 'exit')",
            value -> {
                if (value != null && value.contains("exit")) {
                    MainActivity.super.onBackPressed();
                }
            });
    }
}
