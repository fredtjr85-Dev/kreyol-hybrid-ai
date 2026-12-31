# BAZ 2.5.12/262 — weather no-coords + league tag at source

Past `127788e6` (2.5.11) on `feat/baz-mockups-exact-ui`. Function only.
No APK build, no `/app-version` bump, no Treg, no merge main.

## Weather: 0,0 never labeled Pòtoprens
- Root cause: worker `Number(null) === 0`, so missing coords became
  lat/lon 0,0 (Gulf of Guinea) while place defaulted to "Pòtoprens, Ayiti".
- Worker `_coord()` treats null/undefined/"" as missing; `_validCoords()`
  rejects out-of-range and the 0,0 sentinel.
- No coords + no place, explicit 0,0, or geocode miss ->
  `400 {error:"choose_location", needs_location:true}` with **no upstream
  fetch** and no invented place. Device coords without a city label
  honestly as "Kote w ye a".
- Client: `getWxCities()` no longer invents Pòtoprens — setting chain
  `baz_wx_cities` -> `baz_weather_city` -> `baz_setup.city` ->
  `baz_region_profile.place`; else device coords (`baz_last_coords` /
  AndroidSystem.getLocation, 0,0 rejected); else honest choose-location
  card with "Chwazi kote" opening the location manager. Manager supports
  empty list / removing the last place. Carousel boot sends setting city
  or cached device coords and only mounts weather with real `current`.

## Sports: league tag fixed at source (worker)
- Root cause: games were tagged with the *requested* league name, so a
  Spain–Argentina FIFA match requested via "foutbòl Ayiti / Grenadye"
  was labeled Grenadye (client had a relabel patch; worker/spoken didn't).
- Worker resolves the Grenadye/Haiti alias to `soccer/fifa.world`, dedupes
  identical paths (alias + Koup di Monn fetch once), and tags per event:
  Haiti team -> "Foutbòl Ayiti / Grenadye"; otherwise canonical label by
  path (FIFA -> "Foutbòl Entènasyonal", etc.), ESPN league name fallback.
  `league` and `competition` both carry the corrected tag; spoken uses it.

## Tests / gates
- New `tests/test_baz262_weather_league.mjs` **12/12**: no-coords, explicit
  0,0, null coords, geocode miss, device coords, Spain–Argentina vs Haiti
  tagging, spoken tag, path dedupe (mocked upstream fetch).
- node vectors 526/526, python 263/263, corpus 10/10, STT 6/6,
  hooks 10/10, baz261 22/22, syntax OK, Ayibobo 0.
- Java/aapt2 unchanged (no Java/res edits) — Antigravity harness pending,
  expected 263/263. Device proof pending.

## Antigravity after Fred approval
Pull head, permanent-signed in-place 2.5.12/262, verify cold-open diag,
weather with no setting (choose-location, not Pòtoprens), device-coords
weather, Spain–Argentina label; upload/report. `/app-version`/Treg only
after Fred device pass.
