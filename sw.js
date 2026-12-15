// Cloude service worker — makes the installed app shell (HTML/CSS/JS)
// available instantly and offline, so opening the app never shows a
// blank "not connected" screen. Only live weather/postcode data needs a
// real connection, and the app already shows its own inline status
// messages when that's unavailable — this only covers the app's own
// files, nothing more.
//
// Strategy: stale-while-revalidate for every same-origin app-shell file —
// serve whatever's cached immediately (fast, and works with no
// connection at all), then fetch a fresh copy in the background to
// update the cache for next time. Deliberately needs no manual "bump the
// cache version" step on every deploy — each update to app.js/style.css
// gets picked up automatically the next time the app opens online.
//
// BUT: "picked up automatically" only means the NEXT open gets a fresh
// copy in the background — THIS open still serves whatever was cached
// from before, stale-while-revalidate's whole point. That's invisible
// for small tweaks, but map.js isn't even in SHELL_FILES below (it's
// still cached anyway — the fetch handler applies this strategy to
// every same-origin request, not just the precached list) and a
// substantial change to it (new layers, new fetch/dedupe logic) landing
// on top of an old cached copy is a real way for things to look like
// they've silently broken or reverted after a deploy, with no error
// anywhere to explain why. Bumping this version string forces every
// old cache to be dropped on the next activate (see below) and
// everything refetched fresh — do this on any deploy where "it looks
// like an old version" is a live possibility, not just for
// SHELL_FILES changes.
//
// Bumped to v6: waterways/lakes rendering (the new "waterways" layer,
// lakes folded into clipToLand, the river palette colour) and the
// place-label rank caps all landed in map.js AFTER v5 was set — v5 was
// bumped specifically to clear the drag-diagnostics removal, one
// message before waterways got built, so it never actually included
// any of this. Textbook case of exactly what these version bumps
// exist to prevent: real new code sitting unseen behind a cache that
// looks current but predates it.
//
// Bumped to v7: the river/estuary clip fix in map.js (rivers were
// drawing out into the sea at estuary mouths — clipToLand now applied
// to the waterways layer) and the iOS status-bar relayout fix in
// app.js (forceIOSStatusBarRelayout, replacing the scroll-only nudge
// that was confirmed on a real device NOT to clear the grey strip).
// Both are files already in SHELL_FILES, so both would otherwise be
// served from the v6 cache indefinitely — the exact failure mode the
// v6 note below describes, one deploy later. The status-bar fix in
// particular would be impossible to evaluate from behind a stale
// cache: it'd look like the fix simply didn't work.
//
// Bumped to v8: the same river/estuary clip fix now applied to
// map-strip.js as well. v7 covered map.js's own waterways layer, but
// the front-page strip draws rivers through its own separate code
// path and was missed — confirmed on a real device, where the
// expanded map came out correct and the strip still showed rivers
// running into the sea. map-strip.js is in SHELL_FILES, so without
// this bump the strip would keep being served from the v7 cache and
// the fix would look like it hadn't worked.
//
// Bumped to v9: tide sheet now opens scrolled to the last past tide
// event instead of the raw left edge of the 24h-past/72h-future
// window — previously every open started a full day back, showing
// tides that had already happened before you could see what's still
// ahead. tide-ui.js is in SHELL_FILES, so without this bump it would
// keep being served from the v8 cache and the fix would look like it
// hadn't worked.
// Bumped to v10: apple-mobile-web-app-status-bar-style changed from
// "default" to "black-translucent" on every page (index/compare/
// settings/help/map .html) — "default" was iOS painting its own solid
// grey bar behind the status-bar icons on every launch, unrelated to
// the sheet-close grey-strip issue noted in v7 above. All five .html
// files are in SHELL_FILES, so without this bump they'd keep being
// served from the v9 cache and the fix would look like it hadn't
// worked.
// Bumped to v16: map.js now persists its weather grid to localStorage
// (same MAP_STALE_MS window its in-memory checks already use, keyed on
// rounded centre + radius, values rounded to 1dp to keep the worst-case
// 150km grid under ~0.9MB). map.html is its own document, so every
// arrival previously started with an empty grid and refetched 81-361
// locations — the same per-location billing that caused the daily-limit
// error, now closed on the map page as well as the strip.
//
// Bumped to v15: the title strip overlapping the status bar, now with
// a cause. viewport-fit=cover lets the page draw under the status bar,
// and .app relied on env(safe-area-inset-top) to clear it — but in
// standalone (installed PWA) mode iOS does not reliably report that
// inset, and when it resolves to 0 the calc collapsed to 2px, putting
// the title and chips straight on top of the clock. style.css now uses
// max(calc(2px + env(...)), 44px) under a display-mode: standalone
// query, so a real inset still wins and a missing one gets a floor.
//
// Bumped to v14: map-strip.js now caches its grid fetch (localStorage,
// 60 min, keyed on the rounded centre). That one call asks Open-Meteo
// for 256 locations and Open-Meteo bills per location, so every
// uncached front-page load spent ~256 of the 10,000/day free-tier
// allowance — about 39 launches — which is what produced the "Daily API
// request limit exceeded" error on device.
//
// Bumped to v13: the grey status-bar strip, now diagnosed properly —
// iOS samples the page colour under the status bar WHILE the sheet
// backdrop is open (the blend computes to exactly the reported grey)
// and never re-samples on close. forceIOSStatusBarRelayout in app.js
// now toggles theme-color, which is the meta iOS actually re-reads,
// instead of the viewport meta the v11 attempt toggled; .sheet-backdrop
// in style.css also now goes visibility:hidden when closed.
//
// Bumped to v12: the black-translucent status-bar experiment from v10
// reverted on all five .html files (it fixed the grey strip but pushed
// the title under the notch — the spacing under "default" was already
// right), plus the real map-strip fix in style.css: .app-home had
// min-height: 100svh with no matching max-height, so flex-shrink never
// engaged and the strip could grow into spare space but never give it
// back. style.css and all five .html files are in SHELL_FILES.
//
// Bumped to v11: closeHourlySheet's grey-status-bar-strip workaround
// replaced — a no-op scroll (v6-era) was confirmed on a real device to
// NOT clear it; forceIOSStatusBarRelayout() (a viewport-meta toggle)
// replaces it in app.js. app.js is in SHELL_FILES, so without this bump
// it would keep being served from the v10 cache and the fix would look
// like it hadn't worked.
//
// Bumped to v17: adding a tide/fishing location now checks it against
// the same elevation-uk.json and coastline-50m.json data map.js already
// uses, and warns (doesn't block) when a location is BOTH far from the
// sea AND well above it — genuinely inland/upland spots like Snowdon,
// not high-but-coastal ones like a clifftop path, which stay unflagged
// on purpose. tide.js and tide-ui.js are both in SHELL_FILES, so
// without this bump they'd keep being served from the v16 cache and the
// warning would never appear.
// Bumped to v18: a batch of front-page/map/tide fixes — (1) the map
// strip's rain grid no longer leaves blank rectangles either side (the
// projection was scaling to the strip's shorter dimension, so the
// wider one showed more real distance than the fetched grid covered —
// now scales to the longer dimension instead); (2) the coastline
// outline is bolder (1 -> 1.5px) and, on the strip, now gets a
// stroke-only redraw AFTER the rain layer the same way the full map
// already does, so rain can no longer bury it entirely; (3) the map's
// time/conditions pill moved from bottom-right to top-right and no
// longer shows the zoom-distance figure or the word "Now"; (4)
// map.html's header now matches the front page's own icon/title/
// back-link layout instead of a separate stacked arrangement, and its
// now-redundant bottom Settings link is gone; (5) the divider between
// the headline grid and the Hour slider is bolder (1 -> 2px); (6) the
// tide sheet's scrollable window widened from 24h-past/72h-future to a
// full 7 days each way — no technical or licensing reason was ever
// found for the old, narrower figure; (7) the map's zoom buttons no
// longer stay visually "pressed" after a tap (blur() plus tap-
// highlight suppression); (8) the temperature legend now previews the
// SAME partial-opacity blend the layer itself actually paints with,
// instead of a full-strength colour nothing on the map ever shows —
// the mismatch between those two was the real cause of a reported
// reading looking like it belonged to a noticeably warmer swatch than
// its own true value. map.js, map-strip.js, style.css, map.html and
// tide-ui.js are all in SHELL_FILES, so without this bump every one of
// these would keep being served from the v17 cache and look like none
// of it had worked.
// Bumped to v19: the real fix for rivers drawing out into the sea at
// estuary mouths (#17) — a previous session's handover notes claimed
// this was already done (clipToLand applied to the waterways layer),
// but the actual code never called it for that layer at all, on either
// map.js or map-strip.js; confirmed still broken even after a full
// Safari "delete website data" wipe ruled out a stale cache as the
// explanation. Both files' waterways layers now clip to land the same
// way their terrain layers already did. Cross-checked the other two
// "already fixed" items (#2's forceIOSStatusBarRelayout, #3's
// .app-home max-height) against the real files while here — both
// genuinely exist in the code, unlike waterways' clip, so if either is
// still misbehaving it's a real remaining edge case, not another
// phantom fix.
// Bumped to v20: two changes. (1) The tide overlay on the fishing
// graph no longer auto-scales to the full plot height alongside the
// score curve — it was reading as a second, equally-weighted data
// series rather than the background timing reference it's meant to be;
// now confined to a band at the bottom of the chart instead. (2) The
// front page's tide/fishing swipe-to-switch-location gesture now works
// from either card, not just the tide card — it used to live on
// tideRow alone, and the small place-dot icons below the pair existed
// specifically because there was no other way to switch location from
// the fishing side. Both the tide-only restriction and the dots are
// gone; swiping either card in the pair now switches both. index.html,
// style.css, tide-ui.js and fishing-ui.js are all in SHELL_FILES.
// Bumped to v21: the expanded map's Hour slider now steps in half-hours
// (MAP_HOUR_STEP in map.js) — a client-side blend between the two
// nearest hourly grid values already in memory, not genuinely finer
// weather data (Open-Meteo has none to offer here). Deliberately built
// around one single constant: every part of it (slider step, hour
// rounding, sampleGrid/sampleWindDir's interpolation, mapHourClock's
// readout, the autoplay increment) collapses back to its old exact
// behaviour at whole hours, so setting MAP_HOUR_STEP back to 1 is a
// complete, one-line revert if this reads as too smooth or misleading.
// Wind direction and the pressure/isobar contours still snap to the
// nearest whole hour rather than attempting to blend an angle or a
// traced contour line — the same call already made for wind direction,
// extended to isobars, which was a genuine crash risk otherwise (that
// layer indexes the grid array directly, not through sampleGrid).
// Bumped to v22: two changes, working together. (1) The front page's
// recent-location cache (app.js) widened from 5 to 15 minutes and now
// actually SKIPS the Open-Meteo fetch within that window, rather than
// only painting a cached snapshot instantly while still refetching
// behind it every time — this is the change that makes switching
// between a couple of saved places feel instant on repeat visits AND
// cuts real request count. (2) The map strip and headline card are now
// swipeable to switch between saved weather places, same pointer-based
// technique as tide/fishing's own swipe, with the hour slider
// explicitly excluded from the headline's tracking so its own native
// drag is untouched. Two separate swipe targets rather than one shared
// wrapper, deliberately — wrapping them together would have pulled
// .map-strip out from being a direct child of .app-home, breaking the
// flex-shrink sizing that keeps the date bar on screen. app.js and
// style.css are both in SHELL_FILES.
// Bumped to v23: two changes. (1) The place name now shows on the front
// page's own headline card, to the right of "Today and Tomorrow" — a
// new currentPlaceLabel() helper (app.js) is shared with the header's
// place chip, so the two can never show a different name for the same
// place. (2) Verified (not just assumed) that the recent-location cache
// genuinely covers a second, third, etc. saved place, not just the
// first — cacheCurrentLocationSnapshot() is keyed by postcode into a
// plain dictionary, and every completed load calls it for whatever
// place that load was actually for, so switching between several places
// builds up a genuinely multi-entry cache. No code change was needed
// for that part, only confirmation. index.html, app.js and style.css
// are all in SHELL_FILES.
// Bumped to v24: tide's fit-building (tide.js) now coalesces a
// station's very first build the same way its weekly background
// refresh already did — swiping to a never-before-cached station,
// swiping away, then back again before that first EA fetch finishes no
// longer fires a second, fully redundant fetch. tide.js is in
// SHELL_FILES.
// Bumped to v25: the map strip's own re-centring depends entirely on
// the "cloude:location-ready" event (map-strip.js has no other way to
// learn where to move to) — which the new caching guard in
// loadLocationData() (app.js, v22) was bypassing on every cache hit,
// since that event is normally only dispatched from inside
// runLoadLocationData(), which the cache-skip path never calls. That's
// the actual explanation for the map strip silently showing the wrong
// place after switching — permanently, since nothing else was ever
// going to prompt a redraw. The cache-skip path now dispatches the same
// event itself, using state.lat/state.lon already restored by
// resetForLocationChange() a few lines earlier. app.js is in
// SHELL_FILES.
// Bumped to v26: two changes to the front page's place name (chip +
// headline card). (1) County dropped from both — currentPlaceLabel()
// (app.js) now trims to before the first comma, same treatment
// tide/fishing's own cards already had, just not previously extended
// here. Settings' places list and the switch-place dropdown menu are
// deliberately left showing full labels still, for the same reason
// tide/fishing's own version keeps them full: telling apart two
// same-named places in different counties matters exactly where you're
// choosing between them. (2) The headline card's place name now pins to
// the right via margin-left: auto rather than the row's own
// justify-content: space-between — functionally the same result for
// two items, but more direct and not dependent on exactly two items
// being in the row. If "Today and TomorrowSomerset" (no gap at all) was
// showing on a real device despite the CSS already being correct for
// that case, it strongly suggests the style.css from the batch that
// added this (v23) didn't actually make it into that deploy — worth
// double-checking all files from a batch land together. app.js and
// style.css are both in SHELL_FILES.
// Bumped to v27: stage 2 of GitHub precaching — app.js and fishing.js
// now actually READ data/precache-weather.json, not just the GitHub
// Action that writes it. fetchHourlyForecast (the 9-source fetch that
// drives the front page's headline) and fishing.js's own forecast fetch
// both check the precache first, matched by PROXIMITY to the resolved
// coordinates (not postcode/id string, which would be fragile against
// however this device's own geocoding happens to round). A genuine hit
// skips the live Open-Meteo call(s) entirely and populates state
// through the exact same blend/correction code a live fetch uses
// (applyHourlyBlend, extracted from fetchHourlyForecast so there's one
// implementation, not two that could drift). Everywhere else falls
// through to the live fetch completely unaffected.
//
// Scope, stated plainly: this covers the hourly/headline fetch and
// fishing's own fetch — the two costs this feature was actually sized
// against. fetchActualWeather and the nine parallel fetchRealSourceLive
// calls (accuracy tracking / FFV learning, not the instant display)
// still run live on every switch, untouched — short-circuiting those
// safely needs more care than this pass, given they feed the learning
// system rather than just what's on screen. app.js and fishing.js are
// both in SHELL_FILES.
// Bumped to v28: refresh buttons for weather and fishing. Weather's
// sits on the headline's own date row, immediately left of the place
// name (index.html/style.css); fishing's sits in its card's top-right
// corner as a sibling of fishingRow, since a <button> can't nest another
// interactive control inside it. Both use var(--accent) — confirmed
// against the Gold theme specifically (the one where "will this stand
// out" was a real question) that it still reads as a distinct filled
// circle, same as the existing Play button already does on that theme.
//
// Wired via a new `force` parameter threaded through loadLocationData
// -> runLoadLocationData -> fetchHourlyForecast (app.js) and
// renderFishingRow -> fetchFishingForecast (fishing-ui.js/fishing.js) —
// force=true skips both the live 15/30-minute caches AND the GitHub
// precache entirely, going straight to a genuine live fetch. Also
// excluded both new buttons from their respective swipe-to-switch
// trackers' pointerdown handling (the headline's own, and the
// tide+fishing pair's), matching the same exclusion the Hour slider
// already had, so a tap on either button can't be misread as a swipe
// gesture starting there. index.html, style.css, app.js, fishing.js,
// fishing-ui.js and tide-ui.js are all in SHELL_FILES.
//
// Bumped to v58: split into two caches instead of one. Everything
// above this point was one CACHE_NAME shared by the app-shell files
// AND the static geo data files (data/waterways.json — 8+MB on its
// own — plus elevation-uk.json, coastline-50m.json, lakes-50m.json,
// places.json). That meant every shell bump above, including ones
// for a one-line CSS tweak with nothing to do with maps, wiped the geo
// data out of the cache too (activate deletes anything that isn't the
// current CACHE_NAME) and forced a full re-fetch of 10MB+ on the next
// map open — on a phone, possibly on poor signal, for data that never
// actually changed.
//
// SHELL_CACHE_NAME still bumps on every deploy exactly as CACHE_NAME
// always did. GEO_CACHE_NAME is new and versioned completely
// separately — it should only ever be bumped when the underlying data
// files themselves are regenerated (a new elevation build, more
// waterways coverage), never for an ordinary app-code deploy. The
// activate handler below now keeps both names alive, so a shell bump
// no longer touches the geo cache at all.
//
// The geo files are also now precached proactively (GEO_DATA_FILES,
// added to install alongside SHELL_FILES) rather than only being
// cached lazily the first time map.html happens to be opened — so a
// fresh install downloads them once, up front, and every map open
// after that is offline-safe even if the map page itself was never
// visited yet. Guarded by caches.has(GEO_CACHE_NAME) first, so a
// routine shell-only deploy (GEO_CACHE_NAME unchanged) doesn't
// re-trigger that whole fetch on every single install — only a
// genuinely fresh geo cache (first install ever, or a deliberate
// GEO_CACHE_NAME bump) does.
// Bumped to v59: removed solar.html/solar.js/solar-ui.js from
// SHELL_FILES. They were added in v58 on the untested assumption that
// they existed, because every page's bottom nav links to solar.html —
// never actually confirmed the files themselves had been built (the
// solar feature was spec'd, not built, as of that session). If any one
// of them 404s, cache.addAll() fails its ENTIRE install, which can
// silently stop a service worker update from ever taking effect at
// all — not just fail to precache those three files. Real risk: this
// may be why v58 never actually activated, reported as the expanded
// map going blank with no error shown anywhere. Re-add once solar's
// files are confirmed to exist; everything not in this list still
// works fine via ordinary lazy caching in the meantime.
// This is also the app's VERSION NUMBER. The number after "-v" is what
// Settings shows at the bottom ("Cloude version 63"), so bumping it here
// on every deploy - as always - is the only place it ever needs changing.
// Bumped to v68: map.js/map.html gain the Environment Agency rain gauge
// picker (a "Rain gauges" toggle; markers at the closest zoom; tap to
// choose, saved on this device for now). data/rain-gauges.json is NOT
// added to the precache list on purpose — it's written by the daily
// collector and changes on its own schedule, so it's left to the
// ordinary stale-while-revalidate fetch handler below, which caches it
// the first time the layer is switched on.
// Bumped to v69: "Save gauge choice" on the map sends the chosen rain
// gauges through the favourite relay to data/rain-gauge-choice.json.
// Bumped to v70: help.html gains a "Rain gauges" section, and its Map
// section is corrected (no double-tap zoom any more; Cloud listed).
// Bumped to v71: style.css stops the tide/fishing cards (and headline
// cells) staying in their "hovered" colour after a tap, swipe or refresh
// on iPhone/iPad — hover styles now only apply to real pointers.
// Bumped to v72: larger arrowhead on the front page pressure trend arrow.
// Bumped to v73: map wind arrows graded by colour (near-black calm to
// red gale) as well as size, with thicker shafts, proportional heads
// and an outline; the wind key matches.
// Bumped to v74: the expanded map fits its height to the screen, so the
// layer checkboxes and hour slider stay visible on an iPad.
// Bumped to v75: fixes v74's map fitting setting off a chain of
// "ResizeObserver loop" notices in the red crash banner on iPad.
// Bumped to v76: the install step now fetches every shell file fresh
// from the server (cache: "reload"), bypassing the browser's own HTTP
// cache. GitHub Pages tells browsers they may reuse a file for up to
// 10 minutes, so an update opened soon after uploading could install
// the NEW version number with some OLD files still inside it — which
// is how v75 showed in Settings while still running v74's map.js.
// Bumped to v77: bolder, haloed coastline on the map whenever a weather
// layer is showing, so it isn't lost among the rain and wind arrows.
// Bumped to v78: new Callout screen (callout.html/callout.js, added to
// SHELL_FILES below), a "Show Callout button" tick box in Settings, the
// Callout button and callout-mode redirect on the front page, and a
// Callout section in Help.
// Bumped to v79: callout screen box titles larger; Beaufort force and
// name added to the Wind box; Help updated to match.
// Bumped to v80: sunrise, sunset and visibility line on the front page
// under the headline cells (new sunvis.js, added to SHELL_FILES below).
// Bumped to v81: sunrise/sunset and visibility become optional front
// page cells (Settings → Front page cells) instead of a fixed line;
// Visibility gets its own km/miles choice in Settings → Units, which the
// callout screen follows too.
// Bumped to v82: callout Sea box shows the official sea state (WMO /
// Douglas sea scale) and swell (Douglas swell scale) in words.
// Bumped to v83: no code change — forces phones to fetch fresh copies of
// every file, so a re-uploaded sunvis.js (missed from v81) is picked up
// rather than the old copy staying in the cache.
// Bumped to v84: new Coast map page (coast.html/coast.js, added to
// SHELL_FILES below), opened from the callout screen's Coast map button.
// The coast data under data/coast/ goes in the long-lived geo cache (see
// isGeoDataRequest) so a map viewed once stays available offline across
// app updates.
// Bumped to v85: coast map — slider moved to the bottom, big time and
// tide drawn on the map, Back moved top right, unsurveyed foreshore
// hatched grey, plain-land shade matched to detailed land.
// Bumped to v86: coast map laid out like the weather map — buttons
// above the map, time pill top right, Time slider section below.
// Bumped to v87: coast map step 3b — ways off the beach with cut
// times, each beach's last way off, and the pink cut-off overlay.
// Bumped to v88: coast map — unsurveyed foreshore walkable around low
// water (fixes false cut-offs), tidier way-off and beach labels.
// Bumped to v89: coast map — cut-off pink only for stranded ground that
// reaches the shore, not isolated patches out in the bay.
// Bumped to v90: coast map step 3c — Pin and Me (own position), the
// pin card, and the pin line with Clear on the callout screen.
// Bumped to v91: coast map — tap the pin card's dry-ground or way-off
// line to draw it on the map.
// Bumped to v92: coast map step 3d — rescue position entry (lat/long,
// or distance and direction/bearing from a place, or a bearing line),
// and bearings shown magnetic (WMM2025).
// Bumped to v93: coast map — hatched foreshore now from Ordnance Survey
// (dries at low tide, height unknown); key, credits and Help updated.
// Bumped to v110: front page Callout button moves into the title bar as
// a small red pill (between the place name and settings) when switched
// on, instead of a full-width bar.
// v109: "Can't do pickup" can send a plain "called out"
// message when no pickup is named or ticked (wording under More options).
// v108: coast map data credits moved from the Key to Help
// ("Coast map credits", help.html#coast-credits), linked from the
// coast map footer.
// v107: coast map card drops the crossing details and "Set pin
// here" (tap the circle to pin its middle); footer cut to the one
// safety line, credits and notes moved into the Key.
// v106: phone compass on the coast map (coast-compass.js, in
// SHELL_FILES): take a bearing from Me by pointing the phone, plus a
// heading wedge on the Me dot.
// v105: coast map's time box becomes a two-line bar across the
// top (tide, next high/low, wind with arrow and force; no clock), and
// place names always show, with town names and pointers to the nearest
// off-screen ones.
// v104: coast map bearing lines lose their "n nm" labels for
// ticks at the scale-bar spacing; with Me on they hide, leaving the track
// (ticked, with distance and bearing) to the circle's middle or the pin;
// bearings can be reopened and changed; practice position for Me.
// v103: coast map takes up to three pins (named, one selected)
// and up to three bearing lines A-C; where lines cross is circled
// (cocked hat with three), with "Set pin here" and a poor-cut warning.
// v102: night mode (night.js, added to SHELL_FILES): a Night
// button on the Callout screen and the Coast map turns both pages dim
// red to keep night vision; one shared setting.
// v101: OS grid references on the coast map (Grid ref tab in
// Position, and the pin's and your own grid ref on the card; osgrid.js),
// and the moon on the Callout screen's Light box (moon.js). Both added
// to SHELL_FILES.
// v100: callout refresh button matches the front page's
// (filled theme-colour circle, same arrow); tap-a-box view cut to the
// next 12 hours with larger graph and list text.
// v99: Callout boxes (wind, sea, tide, visibility) open a
// next-24-hours graph and list (callout-detail.js, added to SHELL_FILES);
// callout and coast pages no longer zoom the whole page on a double tap
// or pinch, and the coast map fits the visible screen (100dvh).
// v98: Coast map's time box puts "Now" / "In 2 h" beside the
// time instead of on its own line.
// v97: Coast map's time box shows the next high or low water
// after the time shown, as a small bar (coast.js renderNextTide).
// v96: Callout screen "Can't do pickup" button (pickup.js,
// added to SHELL_FILES): saved wording plus a pickup time, handed to the
// "Cloude Pickup" iPhone Shortcut which sends it by text and email.
// v95: asks the browser to keep Cloude's data when space is
// short (navigator.storage.persist, app.js), and Settings shows when a
// backup was last copied, highlighted when there's none or it's over two
// weeks old.
// v94: coast map — Ordnance Survey mean low water line drawn
// as a white dotted line (data/coast/stbrides/low-water.json, made by
// the coast-heights workflow); key and Help updated.
// Bumped to v111: coast map — foreshore the survey couldn't see now has
// estimated heights (blue 3 in the tiles, from build-coast-heights.py):
// coloured with the tide but hatched, walkable when dry, never pink,
// never the pin's "nearest dry ground". Key and Help updated.
// Bumped to v112: callout.html — the Cloude Pickup shortcut set-up steps
// match the current Shortcuts app ("Send Message to 0 +", the blue ⌄
// arrow, Show Compose Sheet, ⓘ → Show in Share Sheet).
// Bumped to v113: shortcut steps end with Show Notification and Go to
// Home Screen, so Shortcuts doesn't stay on screen after sending.
// Bumped to v114: callout.html — shortcut steps rewritten after watching
// a first-time user: six headed steps (rename via ⌄ › Rename; "In Search
// Actions, type …" for each action; the Receive…from Nowhere box is
// normal; Recipients then +; the blue circle arrow; Subject and From;
// Go to Home Screen as its own step; save with ‹, not ▶), plus a
// "Changing who gets it" section (••• on the tile, ⌫ to remove).
// Bumped to v115: Callout visibility box turns amber when visibility is
// under 1 nm now or forecast to drop under it within 3 hours ("Under 1
// nm by 14:00"); stays white in night mode. Help updated.
// Bumped to v116: coast map tide zones — near Solva and Ramsey Sound the
// Milford Haven tide is shifted in time and range by the difference
// Open-Meteo's tide model gives between there and the bay (worked out
// every 21 days, stored as cloude-coast:tideZones); "Tide for …" under
// the scale bar. Help's coast map area and tide wording updated.
// Bumped to v117: a second stretch of coast — Lyme Regis & Charmouth
// (Environment Agency LIDAR). New coast-areas.js (the list of areas,
// loaded by coast.html and index.html); the Coast map's title picks the
// area; the tide sheet links to the map; .html pages are matched in the
// cache without their ?query, so coast.html?area=… works offline.
// Bumped to v118: style.css — hover looks on the tide/fishing cards and
// headline cells only with a mouse or trackpad ((hover: hover) and
// (pointer: fine)); on an iPad a tapped fishing card kept a stuck
// accent-coloured box inside it.
// Bumped to v119: mapstrip3.js — the front-page map's hour now starts
// from the same hour as the headline's slider (state.hourly.times[0])
// instead of working out "now" for itself, which could leave the map's
// time and rain an hour ahead of the slider.
// Bumped to v120: map.js — tapping a rain gauge now shows what it has
// measured (last 1/6/24 hours, today so far, yesterday), fetched live
// from the Environment Agency; choosing is a button in that readout.
// Bumped to v121: callout.html/pickup.js — "Can't do pickup" now sends
// through one shared "Cloude Send" shortcut (added from an iCloud link,
// nothing to edit), with the mobile numbers and email addresses typed
// into Cloude's own "Set up sending" box, plus a "Send a test" button.
// Bumped to v122: callout.html/pickup.js — no shortcut any more. Send
// now opens Messages filled in (tap Send), then "Now send the email"
// opens Mail filled in. Recipients still typed into Cloude.
// Bumped to v124: callout.html/pickup.js — "Can't do pickup" is texts
// only, sent through a six-action shared "Cloude Send" shortcut (see
// pickup.js), with "Didn't send?" opening Messages filled in. No time
// set now says "Check pickup time"; "please reply to everyone" removed.
// Bumped to v125: callout.html/pickup.js — Send now copies the message
// and opens the share panel; the one-action "Cloude Send" shortcut runs
// inside it, so Cloude is never left. See the top of pickup.js.
// Bumped to v126: pickup.js — the shared one-action Cloude Send
// shortcut's iCloud link added, so "Get the shortcut" now shows.
// Bumped to v127: callout.html/pickup.js wording — "If no time set",
// and the fallback button now reads "If not sent, open it in Messages".
// Bumped to v128: pickup.js — new iCloud link for the Cloude Send
// shortcut (the v126 link had stopped working: "Shortcut Not Found").
// Bumped to v129: callout.html/pickup.js — first-time set-up card at the
// top of "Can't do pickup" (get the shortcut, numbers, test with the
// share-panel Favourites steps), hidden once a test has gone through.
// Bumped to v130: callout.html — set-up steps reworded, with little
// drawings of the share panel for step 3 (a: Edit Actions, b: green +,
// c: tap Cloude Send).
// Bumped to v131: callout.html/pickup.js — "Hide these steps" button,
// so the set-up box can always be closed (it used to stay until a test
// had gone through).
// Bumped to v132: app.js restored. The 7-8 Nov iPad top-fade fix was
// built on an out-of-date copy of app.js (from before the fishing
// precache work), so uploading it removed loadPrecacheData and other
// newer code, and the fishing card showed "Can't find variable:
// loadPrecacheData" until refreshed. app.js is now the 25 Oct version
// with the iPad fix added on top; this bump makes sure nobody keeps
// being served the broken copy from cache.
// Bumped to v133: app.js iPad top gap tightened (the oversized
// iOS-reported top spacing dropped on iPad, clear line set to 72px).
// Bumped to v134: app.js iPad top gap now measured from the page header.
// Bumped to v135: app.js iPad fix gets a wider iPad check and a
// temporary on-screen check line.
// Bumped to v136: iPad clear line corrected to 40px and the temporary
// check line removed.
// Bumped to v137: front-page Visibility / Sunrise cells no longer go
// missing after returning from the map or Callout.
// Bumped to v138: Visibility cell shows a bold number like the other
// cells, with the word in smaller text.
// Bumped to v139: front-page Sunshine label shortened to "Sun hrs".
// Bumped to v140: Visibility label shortened to "Vis km" so it can't
// wrap on a narrow phone; its number now rounds down so it always
// agrees with the word beside it; solar.html / solar.js / solar-ui.js /
// apple-touch-icon.png added to SHELL_FILES now they're confirmed to
// exist (see the v59 note), so Solar works offline without having to
// be opened online first. Coast map, same version: "nearest dry ground"
// no longer guesses with no tide, says "On dry ground" for a pin on
// land, and no longer depends on whether a tile was mid-load; lat/long
// typed with dashes, dots or run together is read correctly, impossible
// minutes are refused, and a position off the map is flagged; "Set pin"
// says "Move Pin 1 here" when that's what it will do; Little Haven is
// labelled on the opening view. Callout says "on dry ground" to match.
// Bumped to v141: Coast map's Time / Now / "Now · 05:10" row removed
// (the box on the map says Now, or "In 2 h · 07:30" — tap it to come back
// to now); "now" catches up as soon as the map comes back to the front
// instead of showing the time it was left at.
// Bumped to v142: Coast map pin card redesigned — a coloured button per
// pin (same colour as the pin and its name tag on the map), the selected
// pin's position shown once as reported, bearings as small A/B/C buttons,
// the card full width on the time slider, the crossing circle centred in
// the clear map above it, and bearing letters where each line comes on
// screen (so A and B tell apart at night).
// Bumped to v143: Coast map's nearest dry ground and way off follow the
// slider ("Nearest dry ground at 11:50", "cut by then"), and the "now"
// figures are worked out again as time passes instead of staying as
// they were when the pin was set.
// Bumped to v144: "Nearest open way off" — the nearest way off that's
// still open (now, or at the slider's time), not just the nearest; if
// every one is cut, the nearest, marked "all cut". Callout matches.
// Bumped to v145: Coast map allows for weather — predicted tide plus
// surge (from the gauge) plus wave run-up (from the marine forecast and
// the beach's slope) — for its colours, cut-offs, dry ground and ways
// off; estimated beach now counts as dry ground (marked on the card).
// Bumped to v146: tide — Charmouth (and anywhere else more than 25 km
// from Weymouth or Bournemouth that was using them) now works from
// Plymouth, or Portsmouth to the east, as Admiralty does; a saved place
// is moved over and needs "Check against Admiralty" again. A place's
// curve now follows the gauge between its own corrected high and low
// instead of blending the two corrections (which drew false lows); the
// tide graph's readout shows the time tapped; the curve is drawn every
// half hour; the tide card looks 3 hours back for its next event.
// Bumped to v147: tide predictions fitted to about a year of each
// gauge's hourly readings (data/tide-gauges, kept by the new daily
// collect-tide-gauges job from the EA archive) with more constituents,
// instead of the live API's four weeks — Milford Haven's neap timing
// error drops from up to 38 to about 10 minutes. St Brides Bay uses
// Admiralty's published time differences from Milford Haven (Little
// Haven, Martin's Haven, Skomer, Dale, Solva, Ramsey Sound) on the coast
// map, the Callout tide box and unchecked tide places nearby.
// Bumped to v148: front-page Sun hrs and Cloud follow the latest runs
// over the 24/48h window (Sun hrs as "rest of today/tomorrow" on 48h)
// instead of sitting on yesterday's daily figure all day.
// Bumped to v160: weather map refetches its grid when the zoom changes
// (zooming out used to leave the data in the old, smaller square).
// Bumped to v161: switching place while the previous one is still
// loading starts the new place straight away and ignores the old load's
// late results (it used to jump back to the old place and stall).
// Bumped to v166: slow start after a long gap (26 Nov 2026). Every file,
// including the GitHub-refreshed data/*.json (precache-weather.json,
// shared-ffv, history.json...), was served "saved copy first, check in
// the background". After hours away the saved precache-weather.json was
// hours old, so the app rejected it as stale and fetched all nine
// forecasters live: 20+ seconds. Those data files now come from the
// network first (saved copy only if there's no answer within
// DATA_NETWORK_TIMEOUT_MS). The map/geo files are now checked for a newer
// copy at most once a day instead of on every open. See DECISIONS.md.
// Bumped to v167: Travel page (travel.html and its scripts, the world
// locator map files) and the optional UK air quality cell
// (airquality.js). See DECISIONS.md.
// Bumped to v168: Travel map is now just the continent map beside the
// time (blue water), not a detailed map behind it.
// Bumped to v169: Settings opened from Travel goes back to Travel.
// Bumped to v170: Travel map file renamed (old cached copy drew only sea),
// Soil Temp dropped from Travel, "more boxes below" hint on Travel.
// Bumped to v171: Travel shows every box when the page fits the screen.
// Bumped to v172: hourly graphs on the Travel page.
// Bumped to v173: fixes from the 26 Nov fresh review of the Travel page
// (expired saved forecast, downloads kept when switching, one download at
// a time, date labels across clock changes, tap after a swipe, "now"
// moving on while open, map retry, poles). See DECISIONS.md.
// Bumped to v174: Cloud shows straight away, and learns from total cloud.
// Bumped to v175: snow (6 Dec 2026). The Rain box turns into a Snow box
// when snow is due (same unit as rain, rain-only figure beside it), the
// rain detail chart shows snow and rain bars with the temperature, and
// snow depth is Cloude's own estimate from the temperature.
// Bumped to v176: tide and fishing screens open fast again (10 Dec 2026)
// — highs and lows worked out once per tide fit and reused, instead of
// rescanned for every chart point (fishing took ~9 s, tide ~2 s). Also
// the fishing band is plain coloured text (no green pill) and the
// fishing chart's first day label gives way when it would overlap.
// Bumped to v177: new expanded Cloud view (15 Dec 2026) — layered sky
// pictures day and night, likely cloud type and total cover.
// Bumped to v178: cloud pictures draw rain/snow only where the blended
// rain view has some (15 Dec 2026).
// Bumped to v179: airfield cloud corrections (15 Dec 2026) — low and mid
// cloud corrected from nearby, similar airfields' METARs; TAF CB/TCU as
// a second opinion on cloud type.
// Bumped to v180: the expanded Cloud view is one continuous, swipeable
// sky panorama with a softer night; readout "Stratus · cover 96%" with a
// second layer named when there's 40%+ of it (15 Dec 2026).
// Bumped to v181: cloud panorama fitted to the screen and read by
// dragging, like the other hourly graphs; explanation behind an (i)
// button (15 Dec 2026).
// Bumped to v182: no text selection / copy menu when dragging along the
// graph sheets on iOS (15 Dec 2026).
// Bumped to v183: no text selection / copy menu on the Callout and coast
// map pages either (15 Dec 2026).
// Bumped to v184: coast map's "In 1 h 40" and clock time separated, the
// clock time red by day / white at night (15 Dec 2026).
// Bumped to v185: saved start — the front page opens at once from the
// last complete load (up to 24 h old) moved on to now, while the fresh
// load runs (15 Dec 2026).
const SHELL_CACHE_NAME = "cloude-shell-v185";
const SHELL_FILES = [
  "index.html",
  "solar.html",
  "solar.js",
  "solar-ui.js",
  "apple-touch-icon.png",
  "compare.html",
  "settings.html",
  "help.html",
  // map.html/map.js/map-strip.js added to the precache list. They were
  // always cached anyway (the fetch handler applies to every
  // same-origin request, not just this list), but only lazily, on first
  // visit — so the map page alone didn't work offline until it had been
  // opened once online. No reason for it to be the one page that
  // doesn't, especially now it's a main destination rather than an
  // afterthought.
  "map.html",
  "map.js",
  "callout.html",
  "callout.js",
  "wind-blend.js",
  "pickup.js",
  "callout-detail.js",
  "moon.js",
  "osgrid.js",
  "night.js",
  "coast-compass.js",
  "sunvis.js",
  "coast.html",
  "coast.js",
  "coast-areas.js",
  "mapstrip3.js",
  "app.js",
  "settings.js",
  "tide.js",
  "tide-ui.js",
  "fishing.js",
  "fishing-ui.js",
  // Travel page (v167)
  "travel.html",
  "travel.js",
  "travel-fields.js",
  "travel-map.js",
  "airquality.js",
  "style.css",
  "manifest.json"
];

// Bump this only when the DATA underneath actually changes (a fresh
// elevation build, a wider waterways extract, a places.json update) —
// never for an app-code deploy. Bumping it is exactly like bumping
// SHELL_CACHE_NAME: it makes activate() below drop the old geo cache
// and install() repopulate it fresh, the same "force a clean refetch"
// escape hatch SHELL_CACHE_NAME has always given the app files.
const GEO_CACHE_NAME = "cloude-geo-v1";

// Rivers/canals, terrain, coastline, lakes, place points — see the
// v58 note above for why these are cached separately from the app
// shell. Matched by exact filename in the fetch handler below, not a
// blanket "anything under data/" rule, because data/ also holds
// precache-config.json / precache-weather.json / history.json, which
// are refreshed daily by GitHub Actions and need the ordinary
// frequently-revalidated shell treatment, not this rarely-bumped one.
const GEO_DATA_FILES = [
  "data/waterways.json",
  "data/elevation-uk.json",
  "data/coastline-50m.json",
  "data/lakes-50m.json",
  "data/places.json",
  // Travel page locator map, Natural Earth, never changes. (v170: new
  // name, as phones held v167's old-format world-110m.json.)
  "data/world-countries.json"
];

function isGeoDataRequest(pathname) {
  // Coast map data (LIDAR tiles, names, ways off) changes only when the
  // coast workflows are re-run, so it lives with the geo data and
  // survives app updates. Still refreshed in the background when online.
  if (pathname.includes("/data/coast/")) return true;
  return GEO_DATA_FILES.some(file => pathname.endsWith("/" + file));
}

self.addEventListener("install", event => {
  event.waitUntil(
    (async () => {
      const shellCache = await caches.open(SHELL_CACHE_NAME);
      await shellCache.addAll(SHELL_FILES.map(file => new Request(file, { cache: "reload" })));

      // Only populate the geo cache if it doesn't exist yet under its
      // current name — a plain shell deploy (GEO_CACHE_NAME unchanged)
      // means it's already sitting there from an earlier install, so
      // skip re-downloading 10MB+ of rivers/terrain/coastline for
      // nothing. This only actually fetches on a genuinely fresh
      // install (new device, cleared site data) or right after a
      // deliberate GEO_CACHE_NAME bump.
      const hasGeoCache = await caches.has(GEO_CACHE_NAME);
      if (!hasGeoCache) {
        const geoCache = await caches.open(GEO_CACHE_NAME);
        await geoCache.addAll(GEO_DATA_FILES.map(file => new Request(file, { cache: "reload" })));
      } else {
        // v167: a geo file added since this phone's geo cache was made
        // (the Travel page's world map) is fetched on its own, without
        // re-downloading everything else. A failure here mustn't stop the
        // update installing: the file is then saved on first use instead.
        const geoCache = await caches.open(GEO_CACHE_NAME);
        for (const file of GEO_DATA_FILES) {
          if (await geoCache.match(file)) continue;
          try { await geoCache.add(new Request(file, { cache: "reload" })); } catch {}
        }
      }

      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(
        names
          .filter(n => n !== SHELL_CACHE_NAME && n !== GEO_CACHE_NAME)
          .map(n => caches.delete(n))
      ))
      // v173: v167's Travel map files, no longer used, out of the geo cache.
      .then(() => caches.open(GEO_CACHE_NAME))
      .then(geo => Promise.all(["data/world-110m.json", "data/world-50m.json"].map(f => geo.delete(f))))
      .catch(() => {})
      .then(() => self.clients.claim())
  );
});

// Settings asks the running service worker which version it is, so the
// number shown is the version actually serving the app's files, not
// just whatever a file on disk happens to say.
self.addEventListener("message", event => {
  if (event.data && event.data.type === "getVersion" && event.ports && event.ports[0]) {
    const match = SHELL_CACHE_NAME.match(/-v(\d+)$/);
    event.ports[0].postMessage({ version: match ? match[1] : null });
  }
});

// Data files GitHub keeps refreshing (anything under data/ that isn't a
// geo file): network first, because a saved copy from the last visit is
// usually too old to use. Falls back to the saved copy if the network
// hasn't answered within this time, or there is no connection.
const DATA_NETWORK_TIMEOUT_MS = 5000;
// Geo files (rivers, terrain, coastline, coast map tiles) change only when
// they're rebuilt, so they're served straight from the saved copy and
// checked for a newer one at most once a day.
const GEO_RECHECK_MS = 24 * 60 * 60 * 1000;
const GEO_CHECKED_HEADER = "x-cloude-checked";

function isRefreshedDataRequest(pathname) {
  return pathname.includes("/data/") && !isGeoDataRequest(pathname);
}

// Fetch and save. Resolves to the response, or null if offline/failed.
function fetchAndStore(cache, request, stamp) {
  return fetch(request)
    .then(async response => {
      if (response.ok) {
        if (stamp) {
          // Record when this copy was checked, so the daily re-check knows.
          const body = await response.clone().blob();
          const headers = new Headers(response.headers);
          headers.set(GEO_CHECKED_HEADER, String(Date.now()));
          await cache.put(request, new Response(body, { status: response.status, statusText: response.statusText, headers }));
        } else {
          await cache.put(request, response.clone());
        }
      }
      return response;
    })
    .catch(() => null);
}

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);

  // Only this app's own GET requests are handled here. Everything else —
  // Open-Meteo, postcodes.io, any cross-origin call — passes straight
  // through untouched, so live weather data behaves exactly as it
  // already does: works online, fails with the app's own status message
  // offline. This service worker is deliberately never in that path.
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  // Refreshed data files: network first, saved copy as the fallback.
  if (isRefreshedDataRequest(url.pathname)) {
    event.respondWith(
      caches.open(SHELL_CACHE_NAME).then(async cache => {
        const network = fetchAndStore(cache, event.request, false);
        // Let a slow download finish and update the saved copy even if
        // the app has already been handed the old one.
        event.waitUntil(network);
        const timeout = new Promise(resolve => setTimeout(() => resolve(null), DATA_NETWORK_TIMEOUT_MS));
        const first = await Promise.race([network, timeout]);
        if (first) return first;
        const cached = await cache.match(event.request, { ignoreSearch: true });
        return cached || (await network) || Response.error();
      })
    );
    return;
  }

  // Geo files: saved copy first; look for a newer one at most once a day.
  if (isGeoDataRequest(url.pathname)) {
    event.respondWith(
      caches.open(GEO_CACHE_NAME).then(async cache => {
        const cached = await cache.match(event.request);
        if (!cached) return (await fetchAndStore(cache, event.request, true)) || Response.error();
        const checked = Number(cached.headers.get(GEO_CHECKED_HEADER));
        if (!Number.isFinite(checked) || checked <= 0) {
          // Saved by an older version with no date: count it as checked now
          // rather than downloading it all again straight away.
          const body = await cached.clone().blob();
          const headers = new Headers(cached.headers);
          headers.set(GEO_CHECKED_HEADER, String(Date.now()));
          event.waitUntil(cache.put(event.request, new Response(body, { status: cached.status, statusText: cached.statusText, headers })));
        } else if (Date.now() - checked > GEO_RECHECK_MS) {
          event.waitUntil(fetchAndStore(cache, event.request, true));
        }
        return cached;
      })
    );
    return;
  }

  // App files (pages, scripts, styles, icons): stale-while-revalidate as
  // before — saved copy straight away, fresh copy fetched for next time.
  event.respondWith(
    caches.open(SHELL_CACHE_NAME).then(async cache => {
      // Pages are the same file whatever follows the "?" (coast.html?area=…),
      // so a page is found in the cache without it — otherwise a page
      // opened with a new ?query wouldn't load offline.
      const cached = await cache.match(event.request) ||
        (url.pathname.endsWith(".html") && url.search ? await cache.match(event.request, { ignoreSearch: true }) : undefined);
      const network = fetchAndStore(cache, event.request, false);
      return cached || (await network) || Response.error();
    })
  );
});
