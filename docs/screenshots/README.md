# BAZ master-spec proof screenshots — BLOCKED in this VM (2026-12-31)

Required: rendered PNG proof at 390x844 and 360x740 before next signed APK.
Attempted: staged `web/` locally (version tokens -> 2.5.22/272), served on
127.0.0.1, headless `/opt/meta-chromium/chrome --screenshot` at both sizes.
Result: Chrome refuses startup in this VM:
`Hatch WebGL domain policy is required for browser startup` (no PNG written).
No wkhtmltoimage/weasyprint/playwright available. No fake PNG was created.

Capture (Antigravity/Fred, before signed APK):
  chrome --headless=new --window-size=390,844 --screenshot=baz-master-spec-390x844.png <staged-url>
  chrome --headless=new --window-size=360,740 --screenshot=baz-master-spec-360x740.png <staged-url>
Label each: viewport, 2.5.22/272 master-spec head, no deploy/build.
