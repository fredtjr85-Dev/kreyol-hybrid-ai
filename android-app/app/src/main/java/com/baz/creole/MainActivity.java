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
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.speech.tts.TextToSpeech;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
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
    private WebView webView;
    private PermissionRequest pendingWebPermission;
    private TextToSpeech nativeTts;
    private boolean ttsReady = false;
    private String activeVoiceInfo = "unavailable";

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        nativeTts = new TextToSpeech(this, this);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#071826"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#071826"));
        webView.setLayoutParams(new FrameLayout.LayoutParams(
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

        // Native on-system bridges required by Master Spec
        webView.addJavascriptInterface(new AndroidTTSBridge(), "AndroidTTS");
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
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    String offlineHtml = "<!DOCTYPE html><html lang='ht'><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                            + "<style>body{background:#071826;color:#FFF8EE;font-family:sans-serif;display:flex;flex-direction:column;"
                            + "align-items:center;justify-content:center;height:90vh;margin:0;text-align:center;padding:24px;}"
                            + "button{margin-top:18px;padding:14px 28px;border:none;border-radius:12px;background:#0B4F6C;"
                            + "color:#FFF8EE;font-size:16px;font-weight:700;}</style></head><body>"
                            + "<h1>BAZ</h1><p>Pale ak Baz ou.</p>"
                            + "<p style='opacity:.75'>Pa gen koneksyon entènèt kounye a. Verifye Wi-Fi ou epi eseye ankò.</p>"
                            + "<button onclick=\"location.href='" + BAZ_URL + "'\">Eseye ankò</button>"
                            + "</body></html>";
                    view.loadDataWithBaseURL(null, offlineHtml, "text/html", "UTF-8", null);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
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

        root.addView(webView);
        setContentView(root);

        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
        }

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
            webView.loadUrl(BAZ_URL + "?v=" + getInstalledVersionName() + "&t=" + System.currentTimeMillis());
        }
        checkForAppUpdate(false);
    }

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
        public void stop() {
            if (nativeTts != null) {
                nativeTts.stop();
            }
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

    private String getInstalledVersionName() {
        try {
            PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
            return pInfo.versionName != null ? pInfo.versionName : "1.5.0";
        } catch (Exception e) {
            return "1.5.0";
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
            return 150;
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
                if (loc == null) return "";
                JSONObject obj = new JSONObject();
                obj.put("lat", loc.getLatitude());
                obj.put("lon", loc.getLongitude());
                return obj.toString();
            } catch (Exception e) {
                return "";
            }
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
            runOnUiThread(() -> {
                if (webView != null) {
                    webView.clearCache(true);
                    webView.loadUrl(BAZ_URL + "?t=" + System.currentTimeMillis());
                }
            });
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
        if (requestCode == REQ_RECORD_AUDIO && pendingWebPermission != null) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                pendingWebPermission.grant(pendingWebPermission.getResources());
            } else {
                pendingWebPermission.deny();
            }
            pendingWebPermission = null;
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

    @Override
    protected void onDestroy() {
        if (nativeTts != null) {
            nativeTts.stop();
            nativeTts.shutdown();
            nativeTts = null;
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
