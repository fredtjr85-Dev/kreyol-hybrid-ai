# BAZ 2.5.1/251 hotfix — crash + branding redo (Fred approval BEFORE build)

## Crash root cause (2.5.0 wont open)
Bisect 624ca98 (2.0.6 working) -> 70b8bae/e9c38d1 (2.5.0) -> 3473ecd (PNG regen) -> dbb00c7.
No Java/manifest/native/WebView-init changes in 2.5.0; app.js syntax OK; all 9 PNGs valid.
Only launch-path change: styles.xml windowBackground @color/baz_navy -> @drawable/baz_splash,
new baz_splash.xml = layer-list with `<bitmap android:src="@mipmap/ic_launcher"/>`,
plus new mipmap-anydpi-v26/ic_launcher.xml adaptive-icon.
On API 26+ @mipmap/ic_launcher resolves to adaptive-icon XML, not a bitmap.
AOSP BitmapDrawable.inflate: src drawable is not a BitmapDrawable -> mBitmap stays null ->
verifyRequiredAttributes throws XmlPullParserException "<bitmap> requires a valid src
attribute" while inflating windowBackground, before MainActivity/WebView/Fatiman.
Expected logcat: FATAL EXCEPTION main, InflateException/XmlPullParserException in
DrawableInflater/BitmapDrawable.inflate via Resources.getDrawable / PhoneWindow setBackground.
Fix: baz_splash layer item android:drawable="@drawable/ic_launcher_foreground"
gravity=center width/height=144dp. No <bitmap> anywhere. roundIcon -> ic_launcher_round.

## Branding redo (hand-traced, sheet wins)
Geometry 120 space: B 16..104 x 10..112, counter 37..73 x 30..51,
slice polygon 88,0 94,0 72,42 67,38, frozen bars x35/43/51/60/68 w5/5/6/5/5
heights 10/17/28/18/13 + dot x76 w4 h6, center y=73.
Gradient #0ABA7A -> #186BFF (0.38) -> #FF5A2A (0.85) diagonal.
Applied: baz_variant2/mono_blan/mono_nwa/lockup/favicon/splash SVG, index.html
watermark + mic B inline, Android ic_launcher_foreground vector (gradient,
slice in bg color #041915), tools/render_brand_pngs.py + regenerated PNGs.

## Fred approval gate
Screenshots: launcher 48/32, splash, header, mic B, mono blan/nwa, sheet vs traced
side-by-side + overlay. NO approval = NO Antigravity build.

## Antigravity (only after Fred approves branding)
Pull this head, build permanent-signed 2.5.1/251 over 2.5.0, verify diag
app=2.5.1 native loaded=true, cold-open (crash fixed), upload, bump /app-version,
report size/sha256. If still crashes: full logcat stack back to Muse, no guessing.
