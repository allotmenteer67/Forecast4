# Cloude — decisions

The choices behind the app, so they don't get undone by accident. README.md
says how things work; this file says what was decided and why. Read it
before changing anything, and add to it whenever something is settled.

Newest at the top of each section. "Rejected" means considered and turned
down on purpose: don't bring it back without asking.

## How changes are made

- The owner works on an iPad and iPhone only: no computer, no command line,
  no code editing. Since Nov 2026 Claude commits changes straight to `main`
  itself (GitHub Pages deploys from there) and, at the end of each session,
  lists the files that changed so the owner can download copies from GitHub.
  Never send snippets or hand-edit instructions.
- The repo is public. Claude can fetch the latest code from GitHub itself, so
  files don't need sending to it.
- Discuss first when there's a real design trade-off; build straight away when
  the request is concrete. State caveats and limitations plainly.
- Every release bumps `SHELL_CACHE_NAME` in `sw.js`; the number is the version
  shown in Settings. Say the new version number.
- Test with `tests/run_tests.py` (see the top of that file) and add a check for
  every bug fixed.
- Mockups go in the chat as plain pictures, not on a design canvas.
- Fixes must work for every user without them changing phone settings.

## Privacy (public repo)

- No exact locations, place names or personal details committed. Shared
  favourites are stored as postcode outward codes only (e.g. "TA6").
- Daily collection reads its location from repo secrets and commits only
  anonymous dates and numbers.
- No tokens or keys in this repo, ever. Workers that need a GitHub token live
  in private repos. (A token once leaked here; it was revoked, Oct 2026.)
- Each user keeps their own Admiralty Discovery API key; the shared relay
  Worker stores no keys and just forwards each request's own.

## Front page

- Space on a small phone is hard-won: no fix may push the front page down.
- Headline units go on the label line ("RAIN MM"), so only the number changes
  width. Labels are shortened to fit one line on a phone: Temp, Press, Feels,
  Sun hrs, Vis km/mi.
- Visibility cell: bold number, word (Good / Moderate / Poor / Very poor) in
  smaller text beside it. The number rounds **down** so it never disagrees
  with the word (9.6 km shows "9 Moderate").
- Hour slider stays wherever it's left; it resets only when the Date slider is
  touched or the app goes to the background (an auto-revert was rejected as
  irritating).
- Ground-frost threshold is 4 °C, not 2 °C.
- No notification-style nagging; passive visual cues only.
- Switching place never waits for the previous place's load: the new load
  starts at once and late results from the old one are dropped, never
  shown or cached under the new place (21 Nov 2026: "jumps back to the
  wrong place and weather doesn't load"). A place's snapshot is only
  cached once both the daily and hourly data have loaded.
- Sun hrs and Cloud (today) come from the latest model runs over the same
  24/48h window as the sheet, not yesterday's daily figure (that sat on
  "2 hrs" and a grey cloud all through a clear day, Nov 2026). Sun hrs on
  48h shows rest of today / tomorrow ("3/8"); on 24h, one figure for the
  next 24 h. Capped at daylight hours. Cloud averages daylight hours only.

## Forecasts and accuracy

- Merge as many user-selected forecasters' FFV-corrected data as possible.
- Met Office Spot (Nov 2026, v151): the Met Office's own site forecast via
  Weather DataHub ("Site Specific – Global Spot", free, 360 calls/day), as a
  tenth forecaster separate from the raw "metoffice" model. Each person uses
  their own key, saved in Settings on their device only — never in the repo.
  Their API allows direct browser calls, so no relay. The Met Office keeps no
  past forecasts, so Cloude records its own (per area, from each refresh)
  and learns fudge factors from that, once per past date; it joins the
  blend after the usual 14 days. Provides rain, wind, temperature, pressure
  and feels-like only. Not on the map (single points, not a grid).
- Met Office Spot gap-filling (Nov 2026, v152): a daily GitHub job
  (collect-mo-spot.yml, 20:41 UTC) records the forecast for the shared
  places into data/mo-spot-record.json, using the owner's key as the repo
  secret MO_SPOT_KEY. Places are keyed like the app's areas (outward code
  or one-decimal coordinates); nothing about the Met Office site is stored.
  A device's own record always wins; the shared one only fills missed days.
- Sources by place (Nov 2026, v153): the front page always blends all nine
  forecasters (the GitHub precache now fetches nine too, so it no longer
  switches between four and nine). Rain everywhere, including the map and
  the front-page strip, uses all nine. The map's other layers use the top
  four (precache-config.json topForecasters) to keep its cost down. Callout
  and Coast wind is the nine-forecaster median (wind-blend.js), not
  corrected, with the plain single-model download kept as a fallback and
  for visibility (most forecasters don't provide visibility).
- Only real forecasters, ever (Nov 2026, v150). Eleven placeholder names
  with made-up numbers (BBC, Meteoblue, YR, AccuWeather, Netweather,
  XCWeather, Weather Underground, WeatherAPI, Windy, OpenWeatherMap,
  Tomorrow.io) were removed along with the demo formula: after 14 days they
  had been qualifying for the daily blend like real sources. Where no real
  figure exists the app shows a blank, never an invented number. A name
  comes back only with a real data feed, starting its own record and
  joining the blend after the usual two weeks. Possible: YR (MET Norway's
  free API, needs a relay), OpenWeatherMap / WeatherAPI / Tomorrow.io (free
  keyed tiers, but mostly built from the same national models). Not
  realistic: BBC, Netweather, XCWeather (no public feed), Weather
  Underground (station owners only), AccuWeather, Meteoblue, Windy (paid).
- UV is not offered on Compare: no source keeps past UV forecasts.
- Everything shown is that blend — maps included. The map page and the
  front-page map strip use the same top forecasters as the precached front
  page (precache-config.json `topForecasters`), each FFV-corrected for the
  current place, then the median (Nov 2026, v149). Before that both maps
  asked Open-Meteo for its default "best match", which in the UK is the Met
  Office UKV model alone, and disagreed with the rain graph. Any Open-Meteo
  request whose numbers are shown as Cloude's forecast must name its models.
- FFV is tracked per postcode area. Temperature correction is additive (not a
  ratio scale); other conditions multiplicative.
- Units are chosen per condition, not one metric/imperial switch.
- Accuracy work goes one step at a time: rain against Environment Agency
  gauges first, then Met Office station temperatures. Amateur observer data
  only from the highest-rated observers, and not yet.
- Precache budget: about 28 Open-Meteo requests a day (3 weather favourites x
  top 4 forecasters daily, 4 fishing spots x 1 source four times daily).
  Shared favourites: 4 per person, 8 shared slots per list; duplicates share
  a slot; removing a local place doesn't remove it from the shared list.
- **Rejected:** third-party radar imagery (RainViewer) — single-supplier
  dependency and a required credit that advertises a rival app. The map is
  built from Cloude's own gridded forecast data instead.
- **Rejected:** advertising of any kind.
- Map waterways: rivers and canals only, from OpenStreetMap, with the OSM
  credit in Help. Town markers stay simple circles.

## Tide and fishing

- Tide predictions are fitted to about a year of each gauge's hourly
  readings (data/tide-gauges, kept by the daily collect-tide-gauges job from
  the EA's daily archive files), plus the live last four weeks; the live API
  alone keeps only ~4 weeks, which drifted up to 38 min at neaps at Milford
  Haven. With a year, more constituents (TIDE_CONSTITUENTS_LONG). All ~43
  gauges are kept (one archive download covers them all). (Nov 2026)
- St Brides Bay times use Admiralty's published time differences from
  Milford Haven (port's tide tables): Little Haven for the bay, Martin's
  Haven, Skomer, Dale, Solva, Ramsey Sound; the tide model only for range.
  Applied on the coast map, the Callout tide box, and tide places within
  6 km not checked against Admiralty. No published height differences, so
  heights stay Milford's. Porthgain/Fishguard are not used: places there are
  on the Fishguard gauge. (Nov 2026)
- Weymouth and Bournemouth gauges are only used within 25 km of them; further
  off, Plymouth (west of Weymouth) or Portsmouth (east) instead, as Admiralty
  does for Lyme Regis. Replacement gauges are named, not "next nearest":
  the next nearest to Charmouth is Hinkley Point, on the wrong sea. (Nov 2026,
  after Charmouth showed a false low ~3 h after high water.)
- A place's Admiralty-corrected tide follows the gauge's curve between the
  place's own corrected high and low; where the gauge has a stand (double
  low/high), a smooth half cosine. **Rejected:** blending the high- and
  low-water corrections across the half-cycle — it makes false highs/lows.
- Tide and fishing share one location list.
- Heights can be shown on Chart Datum using NTSLF's per-station offsets.
- The "are you sure?" warning for a tide/fishing location uses height above
  sea level AND distance from the sea together (a clifftop is fine; Snowdon
  isn't).
- Moon influence on fishing is framed as spring/neap tidal range, not folklore.

## Callout screen and Coast map

Used on inshore lifeboat callouts, mostly glanced at while kitting up, often
at night, sometimes with poor signal.

- Callout mode is opt-in from Settings, so other users' app looks unchanged.
- Positions are entered however they're reported: lat/long (typed any common
  way, including dashes, dots or run together), OS grid reference, distance
  and direction from a named place, or a bearing (lines A, B, C, with the
  crossing circled). Nautical miles and magnetic bearings by default; "miles"
  means land miles.
- A typed position outside the map is flagged, not silently pinned.
- Pin card (Nov 2026):
  - full screen width, resting on the time slider;
  - a coloured button per pin — red, teal, white, by pin number — matching
    the pin and its name tag on the map; colours chosen to differ in
    brightness so they still tell apart in night mode;
  - the selected pin's position shown once, the way it was reported (a grid
    ref stays a grid ref; anything else is lat/long);
  - bearings as small A/B/C buttons; the letter is also drawn where each line
    comes on screen, because at night every line is red;
  - the crossing circle is centred in the clear map above the card;
  - no distance between pins — the scale line is enough.
- Nearest dry ground and way off follow the time slider, and the "now"
  figures update as time passes. The Callout screen always shows "now".
- Weather allowance (Nov 2026): everything that asks "is this covered?" —
  map colours, cut-offs, dry ground, ways off — uses the predicted tide
  **plus surge plus wave run-up**. Surge = Milford Haven gauge's measured
  level minus its prediction over the last hour, raised sea only (≥10 cm),
  held 6 h then fading to nothing at 24 h. Run-up = Stockdon (2006) from
  Open-Meteo marine wave height and peak period offshore and the beach's
  own slope from the LiDAR. The tide box still shows the predicted tide,
  with "sea +0.8 m" beside it. **Rejected:** a fixed safety margin — it
  ignores the weather (0.5 m means something very different in a force 7).
- Estimated beach (heights the LiDAR missed, filled in) counts as dry
  ground, marked "Estimated beach" on the card; it used to be skipped,
  which sent people the long way round.
- Way off is the nearest **open** one (not just the nearest); if all are cut,
  the nearest, marked "all cut".
- No dry-ground answer without the tide (it used to point at seabed); a pin
  on land says "On dry ground".
- The Time / Now / clock row under the map was removed: the box on the map
  says "Now" or "In 2 h · 07:30" (tap it to return to now), and the phone
  shows the time anyway. Only +12h / +24h stay under the slider.
- Night mode is a dim red filter over the whole page.
- **Rejected:** tidal stream data (free models too coarse for the Sounds;
  charts and local knowledge are the tool for that).
- **Rejected for now:** a weather-warnings banner on the Callout screen (the
  Beaufort force is enough); may revisit if asked.
- Coast areas: St Brides Bay; Lyme Regis & Charmouth (small area first).
  Covering the whole South West was rejected as too big.
- Place names come from OS and OpenStreetMap; local names vary, so the list
  is checked locally before being trusted. Villages are labelled before
  hamlets.

## Repos

- Forecast4 is the live repo. Forecast2 is archived (Nov 2026).

## Precache: stale places no longer shown as "now" (15 Nov 2026)
- Open-Meteo was answering many GitHub precache requests with 429. A failed place kept last run's data, but the file's dataAsOf still moved on, so the app trusted it. TA7's rain graph started at 06:00 when it was 14:00.
- The precache job now retries 429/5xx (waits 4s, 12s, 30s), fetches one place at a time, and stamps each place with its own fetchedAt.
- The app rejects a precached place if its fetchedAt is over 30 min old, or its first hour is over 90 min in the past, and does a live fetch instead.
- Follow-up the same day: the app also refuses a precached place holding fewer than seven of the nine forecasters (live fetch instead); fishing spots carry their own fetchedAt and are judged by it; the My Plot feed's "updated" is the TA7 place's own fetch time, not the file's.

## Overnight precache slowdown (15 Nov 2026)
- 22:00-03:00 UK time, GitHub refreshes each saved weather place hourly instead of every 20 min (about 500 fewer Open-Meteo requests a night). The My Plot feed's place (TA7) is exempt: My Plot's frost warning matters most overnight and it only trusts the feed for 40 min.
- The app accepts a place's data up to 75 min old in that window (30 min otherwise), and always trims hours that have already passed, so graphs still start at the current hour.
- Considered and rejected: fetching sunrise/sunset or soil temperature separately/less often. Open-Meteo counts each request as at least one call, so splitting items off adds calls rather than saving them. Same reason a GitHub-vs-phone split by item doesn't help.

## Sky pictures use blended cloud (16 Nov 2026)
- The Sunshine/Cloud sheet strip, the hour slider's sky icon and the frost-risk cloud check read Met Office cloud alone, while SUN HRS blends every source. On 16 Nov Met Office alone forecast thick cloud all day while six of seven sources expected 4-7 h of sun, so the sheet showed overcast beside "7/6".
- All of them now read state.hourly.skyLow/Mid/High: the blended cloud bands, falling back to Met Office per hour only where the blend has no value.

## Shared corrections (FFV) for shared places (16 Nov 2026)
- Why: each device learned its own FFV. On 16 Nov the phone showed 23.6 mm rain for Zoy (TA7) and the iPad 17.4 mm from the same forecasts. TA7 learned only from the yearly backfill file, and each device replayed that on top of what it already had, at different times — drift, plus double counting.
- Now: .github/workflows/backfill-weather.yml runs nightly at 03:40 UTC. backfill-weather.mjs tops each shared area up with its last 14 days (or back to the file's last date), or fetches a full year for a new area (max one new area per run, ~2,000 calls). build-shared-ffv.mjs then replays each area's history from scratch with app.js's own applyHistoryFileToFFV (lifted out of app.js at run time, so the maths can't drift) and writes data/shared-ffv/<area>.json. Also covers history.json's area (TA6).
- App: loadCommittedHistory / backfillRealSourceHistory use the shared file when one exists, replacing the nine Open-Meteo sources' FFV and eligibility for that area, then re-blend the front page. Unreachable file: last applied set stays. File older than 21 days: ignored. Met Office Spot still learns on the device.
- Safeguards: an area's file is only written with ≥60 days of actuals and ≥5 sources reporting in the last 30 days; otherwise the previous file stays.
- Also fixed: the per-device backfill-file path now rebuilds instead of adding the year on top again.
- Known gap: Cloud bands and Soil Temp have no past-forecast values from the Previous Runs API (always null), so they never get FFV — the Cloud cell's "Collecting data" never clears. Separate job.
- Taunton/Tiree/Teesside in precache-config.json have no areaCode, so they get no backfill or shared corrections until one is added.

## Removed Taunton/Tiree/Teesside from the precache (16 Nov 2026)
- They were hand-picked test places nobody uses, costing about 1,900 Open-Meteo requests a day in the 20-minute weather precache (plus Met Office Spot calls). weatherLocations is now empty; the shared favourites (TA7, SA62, CM7) carry on as before.
- Same day: removed the three test fishing spots too (Lowestoft, Lyme Regis, Liverpool), picked for spread and alliteration, not real use. None fed the Charmouth card (Lyme Regis is 2.7 km away, outside the 2 km match).

## BOM paused (23 Nov 2026)
- Open-Meteo sends BOM (bom_access_global) as blanks for every field, everywhere (checked TA7 and Sydney). The whole year of backfill and every day of history.json hold no BOM figures, so it never learned a correction and never joined a blend. Cloude has really been blending eight forecasters.
- Blanks were already handled safely: the blend, the per-device learning and the nightly shared-FFV job all skip a missing value rather than treating it as 0 mm.
- Paused, not deleted: every BOM line is commented out with a "PAUSED 23 Nov 2026" note (app.js x2, settings.js, wind-blend.js, scripts/precache-weather.mjs, collect-weather.mjs, backfill-weather.mjs) and its forecast-config.json entry removed. To bring it back: uncomment those lines, re-add `{ "id": "bom", "name": "BOM (Australia)", "enabled": true }` to forecast-config.json, and put the tests back to nine sources (map median 5, callout wind 14 from 9, ten Settings boxes).
- Saves about one Open-Meteo request in nine for the precache and daily jobs.

## Zero forecasts are scored, not learned from (23 Nov 2026)
- Before: recordFFVSample (and its real-source and Spot callers) skipped any forecast of exactly 0, because the correction divides actual by forecast. So "said 0 mm, 9 mm fell" never counted against a model, and every correct dry call was left out too.
- Now (option 1 of 5 discussed): a 0 forecast is scored for accuracy (raw and corrected error) but leaves count, ratio and offset untouched, so the correction still learns only from days a model forecast some amount. A missing (null) forecast is still skipped completely. Applies to every condition (a 0.0 degC temperature forecast too).
- Effect on TA7 rain, day 1: correction factors unchanged; average errors fall (e.g. Met Office 2.54 -> 1.73 mm), because most dry calls were right. Over the year each model said 0 mm on 136-176 days and 1 mm or more fell on 5-16 of them (Met Office/ECMWF/CMA 5, Meteo-France 16).
- Rejected: counting 0 as 0.1 mm (one wet day blows the ratio up) and a fixed mm top-up (shows drizzle on every dry day). Possible follow-on: a separate "missed rain" score per model on Compare.

## Data checks (23 Nov 2026)
- Why: BOM sent only blanks for months, and 0 mm forecasts were skipped by the learning, and nothing showed either. The tests use tidy made-up data, so they can't see problems in the real data.
- Nightly (backfill-weather.yml, after the shared corrections): `node scripts/data-checks.mjs health` writes data/health.json. Flags a source that sends nothing; a field a source normally sends that has gone blank on over 25% of the last 7 days (judged per lead day, so Meteo-France's 3-day range or Met Office's day-1-only sunshine never look broken); impossible figures (e.g. negative rain); the same next-day rain/temp/wind/pressure/dew point 7 days running; missing actuals; EA gauges with gaps. Also keeps per-source counts of what the learning used and left out (blank / zero / out of range) over 30 days.
- Weekly (weekly-check.yml, Mondays 04:37 UTC): `node scripts/data-checks.mjs weekly` writes data/weekly-check.json. For each shared place, last 7 days: the blended next-day forecast (median of corrected sources, as the app does) against the actual for rain (miss if off by more than 3 mm or 50%), temperature (3 degC) and wind (8 mph); any forecaster more than twice as far off as the rest; and where EA gauges exist, whether the rain "actual" agrees with them.
- Shown quietly in Settings > Data checks: one line when all's well, an amber headline and a tap-to-open list when not. No notifications or badges.
- First run already found: the rain "actual" (Open-Meteo's archive) for TA6 was well under the EA gauges on 15, 19 and 20 Nov (5 vs 10.4, 5.8 vs 15.9, 0.3 vs 3.7 mm). Every rain correction learns against that archive figure. Not acted on yet.
- Used occasionally, not as rules: an edge-case pass on a calculation (zero, blank, negative, first-ever day, midnight and clock changes, one source wildly out), and a fresh separate review of a bigger change before it goes live. The user asks, or Claude suggests one for a big or risky change.

## Saved start (15 Dec 2026, v185)
- Cause of 20-25 s starts: after more than 15 minutes away, the front page waited for every forecaster's full daily data (Open-Meteo's previous-runs service, ~98 values per hour over 15 days, per forecaster) before showing anything. The GitHub pre-load only covers the hourly figures. Not caused by the cloud or airfield changes (those load after the front page).
- Fix: the last complete load for a place is also kept on the phone (localStorage, up to 3 places). If it's no more than 24 hours old (SAVED_START_MAX_MS in app.js — the one number to change if it shows too much dated weather; no setting, by choice), the front page opens straight away from it, moved on to NOW: each forecaster's days shifted so "today" is today (so it shows what Cloude had forecast for today), recorded weather shifted the same way, hours already gone dropped so the hour slider starts at the current hour. Hourly figures switch to fresh as soon as they arrive (usually at once from the GitHub pre-load).
- A quiet "updating" cue beside the date until the fresh load lands and replaces it. If the fresh load fails (no signal), the saved forecast stays, marked "not updated", rather than a blank page.
- A poor load (no recorded weather, or under half the forecasters) never replaces a good saved copy.

## Coast map time (15 Dec 2026, v184)
- Brother-in-law's feedback: on the coast map's info bar, "In 1 h 40" and the clock time are now two separate pieces with a clear gap (no "·"), and the clock time is red by day (#ff5a4f) and white in night mode (red would vanish under the night filter; white becomes its brightest red).

## Aviation cloud corrections (15 Dec 2026, v179)
- METARs and TAFs (aviationweather.gov, free, no key) are used to CORRECT the forecasters' cloud, never shown on their own: an airfield's weather isn't a nearby place's weather.
- GitHub job `scripts/aviation-cloud.mjs` (workflow "Aviation cloud", hourly at :41): ~65 UK airfields. Every 6 h it fetches the forecasters' low/mid/high cloud at all airfields in one Open-Meteo request (all eight forecasters, median like the app). Each new METAR is turned into observed low and mid cloud in HEIGHTS ABOVE SEA LEVEL (base above airfield + airfield height), sorted into Open-Meteo's bands (low up to 3 km, mid 3-8 km). Observed minus forecast goes into running totals per airfield, split by forecast amount (0-25, 25-50, 50-75, 75-100 %) and day/night, fading with a 30-day half-life. High cloud is never learned (not reported reliably). Mid is only learned when it could be seen (a reported mid layer, or a manned report not overcast below). TAF CB/TCU/thunder periods are kept. Output: data/aviation/cloud-corrections.json (running totals, not an archive, so it stays small).
- App: airfields within 40 km count, weighted by distance (1 - km/40) x height similarity (exp(-height difference / 100 m)) x coast match (1 same, 0.4 different; coastal = within 8 km of the coastline). Up to 4 airfields; weights under 0.05 ignored; total weight under 0.5 gives only part of a correction. Bristol (~190 m) barely counts for Zoy; Yeovilton (~20 m) counts a lot; a hill place at Bristol's height would use Bristol.
- Slow correction: the learned habit for that amount of forecast cloud, day or night, once 10+ comparisons; shrunk towards 0 while few (n/(n+40)).
- Fast correction: a report under 2 h old that shows the forecast off now nudges the next hours the same way, fading to nothing over 6 h.
- Applies to the hourly low and mid cloud (expanded Cloud view and the front-page Cloud box on the hour slider). The daily Cloud box is unchanged.
- TAF second opinion on type only: CB or thunder in a TAF from a similar airfield within 30 km (weight 0.2+) turns "likely cumulus" into cumulonimbus, TCU into towering cumulus (drawn taller). Never invents convective cloud the models don't have.
- The Cloud view's footnote names the airfields used.
- Older dormant files aviation.js, aviation-proxy-worker.js and scripts/collect-aviation.mjs are not used by any of this (never loaded or run).
- Checks: tests/aviation-cloud.test.mjs (collector logic) and aviation_cloud_corrections in tests/run_tests.py (app side). aviationweather.gov wasn't reachable from Claude's workspace, so the collector was built from the documented/observed JSON format and is first proven by its first GitHub runs.

## Cloud view panorama (15 Dec 2026, v180) — replaces the v177 grid
- (v181) Fitted to the screen width for the whole 24 or 48 hours, like the other hourly graphs, and read the same way: press and drag anywhere along it, the readout follows; lift and it returns to "Now". No sideways scrolling. Clouds are placed at fixed spacings so they keep their shape at any hour width.
- (v181) No explanatory text on the sheet (none of the other graphs have any, except the rain total). The explanation, including which airfields corrected the cloud, is behind a small (i) button at the bottom.
- (v183) Same on the Callout screen and coast map pages (whole page; typing boxes still work). Travel shares the main styling so its sheet was already covered.
- (v182) Text selection and the iOS long-press copy menu are switched off on all graph sheets, so dragging along a graph never selects text. The footnote and the (i) explanation stay selectable.
- (v181) Captions that don't fit drop ", showers", then use the TAF short form (Cb, Cu, TCu, St, Sc, As, Ac, Ci, Cs), then disappear; neighbours showing the same words merge.
- The expanded Cloud view is ONE continuous panorama of the sky, 22 px per hour, swiped sideways like the other hourly views (24 h about one phone width, 48 h about three swipes). The grid of separate pictures was too much to scan on a phone, and separate boxes looked too sectional.
- Sky shades from day blue into a soft slate at night (#5a6a8c, not near-black), with a warm tint at dawn and dusk. Clouds run on from hour to hour: stratus, altostratus, cirrostratus and fog as continuous bands; stratocumulus as a lumpy row; cumulus as heaps (taller for towering cumulus); cumulonimbus as one anvil over its spell, with lightning only where thunder is forecast; rain or snow under wet hours only (same blended rain as the rain view). One crescent moon per clear-ish night stretch.
- Captions under the sky name each spell (just the cloud, plus showers/rain when wet). A one-hour spell that isn't wet or thundery folds into its neighbour's caption; captions shorten or drop rather than overlap. Hour marks every 3 h, day name at midnight.
- Touch anywhere: a line marks the hour and the readout gives e.g. "Stratus · cover 96%", "Cumulus, showers · cover 70%", "Clear · cover 4%". No "Likely" (it's a forecast; the footnote says the type is a best guess). "Cover" is the total for all levels combined (random overlap). A second, different layer is named when it has 40%+, e.g. "Stratocumulus, cirrus above · cover 80%", because 100% thin cirrus and 100% thick stratus are very different skies.

## Cloud view (15 Dec 2026, v177)
- Front-page Cloud box unchanged (the all-on-one-page front page is valued). Only the expanded view (tap the Cloud box) changed.
- Expanded view: a grid of sky pictures (every 2 h over 24 h, every 3 h over 48 h, four to a row), drawn the same way day and night. No sun anywhere (Sunshine has its own sheet). Night: dark sky, clouds still drawn, a crescent moon that hides behind thick low cloud or altostratus. First picture of a new day carries the day name.
- Each picture shows the three layers in place: high at the top, mid in the middle, low at the bottom, drawn as the likely type.
- Likely type is Cloude's guess (labelled "Likely"): fog / thunder from the weather code; low cloud with showers or daytime CAPE >= 150 is cumulus (cumulonimbus if CAPE >= 1000 with heavy showers, or thunder); otherwise stratus (drizzle or 90%+) or stratocumulus. Mid: altostratus (70%+ or steady rain) or altocumulus. High: cirrostratus (75%+) or cirrus. A layer needs 20% to count. Clues (weather code, showers, CAPE) from the Met Office source only, like UV; layer amounts are the usual blend.
- Readout bar on touch: likely type plus ONE total cloud figure (layers combined assuming random overlap). Per-layer percentages left out on purpose: too many figures.
- Sunshine's own sheet keeps its sun/moon strip.
- (v178) Rain or snow is drawn in a cloud picture only when Cloude's blended rain view (rain only) or snow figure has some in those hours, so the two views always agree on when it's wet. The Met Office clues decide only the cloud's shape and type; "showers" appears in the readout only when wet. Lightning still follows a thunder weather code.

## Tide and fishing speed, fishing band style (10 Dec 2026, v176)
- Bug: opening Fishing took ~9-10 s and Tide ~2 s. Every chart point re-scanned the tide curve minute by minute for nearby highs and lows (fishing's springs/neaps score scanned a whole month per point: ~6 million tide calculations). findTideExtremes now works the highs and lows out once per fit on a fixed 2-minute grid and reuses them. Now ~0.15 s for Tide, ~0.1 s plus any forecast download for Fishing. Same times and heights as before.
- The fishing band ("Excellent now") is plain bold text in the band's colour, no pale pill behind it: the green surround looked odd on the chosen card colours.
- Fishing chart: when the first (part-day) date label would overlap the next midnight's, the first one is dropped.

## Snow (6 Dec 2026, v175)
- The Rain box turns into a Snow box when snow is due (about 0.5 cm in the day, or about 1 mm in an hour on the hour slider). Passive only: a light outline and a snowflake, never an alert, banner or notification. No flood warnings anywhere.
- Snow is shown in the same unit as rain (mm or in), as asked. No separate snow unit.
- Any rain that day sits beside the snow figure in small type: "then rain 7.0" when the rain comes after the snow, "+ rain" otherwise. On the same line, so the box is never taller than an ordinary one.
- The rain figure on a snowy day is rain only. Open-Meteo's precipitation includes the melted snow; counting it as rain too would double count.
- Snow depth is Cloude's own estimate: Open-Meteo's snowfall (fixed 7 cm snow = 10 mm water) is turned back into water, then into depth at a temperature-based ratio: about 6:1 just above 0 °C, 7:1 at 0 °C, 9:1 at -2 °C, 12:1 at -5 °C, 16:1 at -10 °C, 20:1 at -15 °C and colder. Plain average of the forecasters, no FFV corrections (no reliable snow record to learn from; rain gauges don't measure snow properly).
- Worked out hour by hour, so a changeover shows on the hour slider. The tap-for-detail chart becomes "Snow and rain": snow bars (outlined) and rain bars (solid) on one axis in the rain unit, with the temperature line and 0 °C dashed.
- Days beyond the live hourly window use each forecaster's daily snow from the previous-runs data.
- Not shown: water content of the snow (a slow thaw isn't a flood risk worth flagging), forecaster agreement ("6/9"), ensemble probability (too many requests).
- Unchanged: FFV learning, accuracy scoring and the My Plot feed still use total precipitation (melted snow does water the plot). Travel page not yet done.

## Travel page (agreed 26 Nov 2026, built v167)

Simplified worldwide weather on its own page (travel.html, travel.js, travel-fields.js, travel-map.js, airquality.js), so the UK front page and its machinery are untouched. Tests: travel_* and air_quality_* in tests/run_tests.py.

### Getting there and places
- One extra line, "Abroad…", in the place menu (postcode chip). No new front-page button.
- Worldwide place search with a pick list (there are several Parises).
- Saved destinations kept on the phone only, separate from UK places.

### Forecast
- Plain blend: no FFV corrections, no two-week "collecting data" wait, no rain gauges, no Met Office Spot, no shared corrections.
- Four forecasters chosen by region (fixed table, no settings), asked for in one multi-model request:
  - Europe: ECMWF, ICON, Meteo-France, Met Office global
  - North America: ECMWF, GFS, GEM, ICON
  - East Asia: ECMWF, JMA, CMA, ICON
  - Everywhere else: ECMWF, GFS, ICON, Met Office global
- Date slider: today to +4 days only, for everything. Hour slider as on the UK page.

### Page layout
- Local time at the top, in the destination's own time zone with DST handled, plus "Xh ahead/behind you". Hour slider and date labels in destination local time.
- Locator map: a small continent map (about 5,500 km across) beside the local time, always shown: country borders, big lakes, water always blue, a red dot on the destination. Natural Earth 110m (public domain, no credit needed), data/world-countries.json (renamed from world-110m.json in v170: phones kept v167's old-format file and drew only sea), saved on the phone: no weather data, no API calls.
  - v167 had a detailed 560 km map (coast, borders, state lines, rivers, cities) as a pale background behind the time, with the continent map only as an inset for inland places. Changed in v168 at the user's request: the continent map is the more useful one, and water should be blue. data/world-50m.json removed.
- Headline boxes slightly slimmer than the UK page. All ticked boxes show if the page fits the screen; only if it wouldn't does the grid scroll, cut at a row end, never fewer than 8 showing (v171; v167 always stopped at 8, which wasted room on an iPad).
- Left out: weather map, sunrise/sunset, moon times, tide, fishing, coast, callout, night moon-icon swap, footnote.
- Hourly graphs (v172): tapping Rain, Temp, Wind, Pressure, Sunshine, Cloud, Dew Point or Feels Like opens the front page's own graph sheet (openHourlySheet), fed the destination's blended hours as local clock times (state.hourly.localTodayKey makes the date labels judge "today" there). UV, visibility, air quality and pollen have no graph (no ">"). Swipe across the weather card moves between destinations, like UK places.
- The last forecast downloaded for each destination is kept on the phone (key cloude-travelcache:<id>, outside backups) so it shows on landing with no signal, with "Updated Xh ago". Re-downloaded when over 20 minutes old.

### Look
- Uses the colour theme picked under Appearance (same as every other page), the same fixed box order and look as the UK front page (slightly slimmer), and the UK unit choices (mm, °C, mph). No user box ordering.

### Fields
- Travel has its own set of ticks in Settings, independent of the UK set. First time: a copy of the UK ticks with UV and air quality switched on (pollen too, since it hides itself outside Europe). One set for all destinations. Soil Temp not offered on Travel (v170, on request). With more than 8 ticked, a line under the grid names the boxes still below ("Scroll the boxes for UV, Air…") until scrolled to them.
- How each box reads: Today = the next 24/48h (as the UK page); another day = that whole local day (rain total, temp high/low, wind at the peak hour, pressure/dew point/feels like/soil the day's mean, sun hours capped at daylight, cloud over daylight, UV the day's peak, visibility the lowest in daylight). Hour slider = that hour (Sunshine as Sunny/Some/None, "–" at night).

### Air quality
- Open-Meteo Air Quality API (CAMS). Local index where it can be matched properly (UK DAQI 1–10, India AQI, China AQI, US AQI), worked out from pollutant levels. European AQI elsewhere. Say it's a close match, not the official figure.
- Show the main pollutant. Pollen only in Europe, in season. Box coloured by band.
- Also an optional air quality condition (DAQI) on the normal UK front page, off by default.

### Fresh review (26 Nov 2026, v173)
A separate reviewer went through v167–v172. AQ breakpoints confirmed against Defra DAQI, CPCB India and China HJ 633-2012; no XSS (names always via textContent); date-line maps fine; UK page and other app.js pages unaffected. Fixed in v173:
- A saved forecast entirely in the past now says it has run out (it showed its last hour as Today).
- A finished download is always saved, even after switching destination mid-download (needed for no-signal use).
- One download per destination at a time (iOS fires several resume events together).
- Date heading and slider date labels come from local days, so they're right across clock changes (were a day out).
- A swipe no longer swallows the next tap (Travel, and the same old bug on the UK front page).
- While left open, Today's boxes and the hour label move on when the hour changes (checked each minute).
- The world map file is retried if it failed to load; near the poles the map narrows so the wrap-round cut doesn't show.
- Adding a destination with storage full says so; UK air quality cell no longer clears on a same-place refresh; Settings → Compare → Settings no longer keeps "Back to Travel"; soil temperature no longer downloaded for Travel; v167's unused map files removed from the phone's saved geo files.
Not changed (noted): slider labels for screen readers (same gap as the UK page); graph hour labels can look odd for a destination hour falling in the UK's own spring-forward hour (rare).

### Shared destinations (GitHub precache) — LEFT OUT FOR NOW (26 Nov 2026)
User's call before the build: not worth it yet (other users are unlikely to want each other's destinations). Nothing below is built; no relay Worker change. Kept for if it comes back:
- Any user can add a destination through the favourites relay. Stored as rounded coordinates. Sticky: never removed automatically.
- New additions written to the repo only in a weekly batch at a fixed time, so commit times don't reveal when anyone travels.
- All entries refreshed equally every 2 hours, with a simple one-tap switch (Actions "Run workflow" choice) to every 4 hours if Open-Meteo limits get close.
- Which destination a phone is using stays on the phone.
- Needs a new version of the favourites relay Worker (Cloudflare, not in the repo): a "destination" type, KV for pending entries, a weekly cron. Give the user the complete replacement file and the Cloudflare steps.

### Rejected
- Usage tracking of any kind (which postcodes are looked at, how often).
- For now: a weather map abroad (too many Open-Meteo calls on the free plan); request counters (only if "too many requests" errors appear).

## How the app's saved files are used (26 Nov 2026, v166)
- Bug: opening the app after a few hours took 20+ seconds. The service worker served every file "saved copy first, check in the background", including data/precache-weather.json. After a long gap the saved copy was hours old, the app rejected it as stale, and fetched all nine forecasters live.
- Now: data/*.json files GitHub refreshes (precache-weather, precache-config, shared-ffv, history, backfill, health, weekly-check, mo-spot-record, tide-gauges...) come from the network first, falling back to the saved copy after 5 seconds or when offline.
- Geo files (waterways, elevation, coastline, lakes, places, data/coast/) come from the saved copy and are checked for a newer one at most once a day, not on every open. That was the v58 intent; the every-open check was a leftover, never chosen.
- App files (pages, scripts, styles) unchanged: saved copy first, fresh copy for next time.

## Ratio corrections learn from running totals (23 Nov 2026)
- Bug: for rain, wind, cloud and sunshine, each day's actual/forecast was averaged. That average is lopsided (0.3 mm forecast, 3 mm fell = "10x too low", capped at 5; 6 mm forecast, 3 mm fell = only "0.5x"), so rain factors at TA7 came out 1.3-1.9 when the models' own totals were within about 10% of reality.
- Now: each entry keeps recency-weighted running totals of forecast (emaForecast) and actual (emaActual), same 30-day weighting as before, and the factor is actual total / forecast total (still capped 0.1-5). A 0 forecast is part of the total, so dry calls are learned from (supersedes "Zero forecasts are scored, not learned from" above). While the running forecast total is under RATIO_FORECAST_FLOOR (rain 0.2 mm, sunshine 0.2 h, wind 0.5 mph, cloud 1%) the factor is held. Temperature and the other additive conditions are unchanged.
- Changed in app.js recordFFVSample and, to match, scripts/ffv-core.mjs (My Plot feed) and build-shared-ffv.mjs's borrowed constants.
- Year replay (each day using only what was known by then), blended next-day rain vs archive actual: TA7 752 -> 600 mm against 643, average miss 1.09 -> 0.96 mm; SA62 1288 -> 961 against 1005, miss 1.86 -> 1.33; CM7 525 -> 395 against 447, miss 0.77 -> 0.67. Against TA7's EA gauges (55 days): 214 -> 154 mm against 166, miss 1.77 -> 1.49. Wind and sunshine misses also fell slightly at all three places.
- Next (step 2): learn rain against the EA gauge average where gauges exist, since the archive reads about 8% low at TA7.

## Rain actual from EA gauges; rain blended by average (23 Nov 2026)
- The rain "actual" was Open-Meteo's archive (a model reconstruction). Now, for shared places in England, backfill-weather.mjs fetches 15-minute readings from EA gauges within 10 km (scripts/ea-gauge-rain.mjs, EA Hydrology API, free, no key), sums them into UK calendar days (BST handled; the EA's own 9am-9am daily totals aren't used), drops Suspect/Rejected readings and days under 90% complete, and uses the average of the usable gauges (at least 2 where 2+ exist). actual.rain = gauges, actual.rainModel = archive, actual.rainSource = "gauges" | "model". Wales (SA62) has no EA gauges and keeps the archive. TA7: Gold Corner, Rivers House, West Sedgemoor. CM7: Bocking, Wethersfield, White Notley, Sible Hedingham. The year was filled in once by hand; each night tops up the last 14 days. The API's own distance search is loose (returned 14-16 km gauges for 10 km), so distance is checked in code.
- Over the year the archive read 13% (TA7) and 16% (CM7) more rain than the gauges; over the last two months it read less (19 Nov: archive 3 mm, gauges 14.4 mm).
- Rain is now blended by (weighted) average, not the middle value, everywhere: front page/hourly (blendFor), daily and Compare (weightedBlend in mergedValueFor and What-if), map grid, My Plot feed, weekly check. Everything else stays on the median. Why: with gauge actuals, the median blend came out 9% (TA7) and 17% (CM7) under what fell over the year; the average 2% over and 5% under. The user's point: a lean either way lets someone down (watering vs washing).
- Year replay vs gauges, next-day rain, TA7: before tonight 752 mm vs 563 fell, miss 1.28 mm/day; now 573 mm, miss 1.11. CM7: 525 vs 391, miss 0.86; now 372, miss 0.72.
- Last month alone (since 23 Oct) is roughly even: the gauges measured more than the models forecast at TA7 (108 vs 83 mm raw), so the old inflated factors happened to land closer there. Current TA7 factors are 1.0-2.0 as a result. Watch with the weekly check; a longer memory than 30 days may be steadier (not tested yet).
- Not yet done: the home history.json (TA6) still learns rain from the archive.

## Cloud learns from total cloud (29 Nov 2026)
- Why: the Cloud cell said "Collecting data" for ever at every place (noticed on a favourite saved for weeks). The Previous Runs API keeps no past low/mid/high cloud forecasts: a year of backfill and history.json held blanks for every forecaster, so the bands never learned or became eligible (the known gap noted under Shared corrections).
- Fix 1: the front-page Cloud cell no longer waits. It shows the blend at once (mergedValueFor already falls back to uncorrected real sources when none is eligible).
- Fix 2: total cloud ("cloudTotal": forecasters' cloud_cover_previous_dayN vs the archive's hourly cloudcover, daily mean) is recorded by collect-weather.mjs, backfill-weather.mjs and the device's own year backfill. It is learnt only (LEARN_ONLY_CONDITIONS), never shown. The three bands borrow its correction and 14-day eligibility (learntConditionFor in app.js and ffv-core.mjs), so the My Plot feed's cloud uses it too. Corrected cloud is capped at 100%.
- Existing backfill files get one year of total cloud re-fetched, one area per night (shares the one-full-year allowance; ~2,000 calls), merged on: older days only gain total cloud, measured rain is kept. Marked cloudTotalTried so it happens once. TA6 (history.json) builds up from its daily runs.
- Safety: if Open-Meteo ever refuses cloud_cover_previous_dayN (400), each model request is repeated without it, so the night's collection carries on.
- Known gaps: Compare's Accuracy rows for the cloud bands stay empty (accuracy is scored per learnt condition, and the bands learn nothing of their own). Soil Temp still has no past forecasts.
