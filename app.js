// ---- iPad top-edge fade fix ----
//
// From iPadOS 27.2, a home-screen web app on the iPad gets a soft fade
// across the top strip of its window (part of Apple's "glass" look), and
// the window controls (the three coloured dots) sit in that strip too.
// Anything placed there comes out washed out. Reduce Transparency clears
// it, but most people won't change a system setting for one app.
//
// Phones running 27.2 were checked and do NOT get the fade, and the front
// page on a small phone has no room to spare, so this only acts on an
// iPad running Cloude as a home-screen app. Phones and Safari tabs are
// untouched.
//
// History, so this isn't re-tried:
//  - A flat 48px push-down worked but wasted space on the front page.
//  - A flat 30px was then fine on the front page but NOT on Callout,
//    whose top row has no spacing of its own and stayed in the fade.
//  - A solid bar pinned at the top (a tip reported for iOS 26 web apps)
//    did not stop the fade on 27.2 and clipped the Callout top row.
// So instead this measures each page: it finds where the first real
// content (text, buttons, pictures) starts, and pushes the page down
// only as far as needed for that to clear the faded strip. A page that
// already has room at the top gets no push at all. Headers pinned to the
// top (which a push-down can't move) get their pinned position lowered
// the same way.
//
// Done from here because app.js is loaded by every page, so this needs
// no edit to any of the HTML files or style.css.
(function iPadTopFadeFix() {
  const ua = navigator.userAgent || "";
  const touch = navigator.maxTouchPoints || 0;
  const shortSide = Math.min(screen.width || 0, screen.height || 0);
  const mm = q => !!(window.matchMedia && window.matchMedia(q).matches);
  // Three ways of recognising an iPad, any one is enough: the user agent
  // says iPad; it says Mac but has a touch screen (newer iPads do this);
  // or it's a touch screen whose short side is iPad-sized (phones are
  // well under 600). The third was added 9 Nov as a spare; the check
  // line then showed the Mac-plus-touch test was already working.
  const uaIPad = /iPad/.test(ua);
  const macTouch = /Macintosh/.test(ua) && touch > 1;
  const bigTouch = touch > 1 && shortSide >= 700;
  const isIPad = uaIPad || macTouch || bigTouch;
  const isHomeScreenApp = navigator.standalone === true ||
    mm("(display-mode: standalone)") || mm("(display-mode: fullscreen)") ||
    mm("(display-mode: minimal-ui)");
  const active = isIPad && isHomeScreenApp;

  if (!active) return;

  // Where the fade and the window dots end, measured from the top of the
  // PAGE (not the window). A check line shown on the iPad on 9 Nov proved
  // the page itself starts about 33px below the top of an iPad window:
  // the window was 835px tall but the page only 802px. So the dots,
  // which end about 65px down the window, end about 32px down the page.
  // 40 keeps a small margin below that. (64 and then 72 were set earlier
  // by measuring from the window top, which left a ~32px empty gap.)
  const CLEAR_LINE = 40;

  document.documentElement.classList.add("ipad-app");
  const style = document.createElement("style");
  // border-box keeps full-height pages (like the map) the same overall
  // height, so the time slider at the bottom isn't pushed off-screen.
  style.textContent =
    "html.ipad-app body {" +
    "  padding-top: var(--ipad-push, 0px) !important;" +
    "  box-sizing: border-box !important;" +
    "}" +
    // style.css gives .app a top padding of the iOS-reported safe area
    // (and a 44px floor on narrow windows). In an iPad window iOS reports
    // far more than the dots need, which left a big empty gap above
    // "Cloude" (9 Nov screenshots). On the iPad that padding is dropped
    // and the measured push below does the clearing instead, by exactly
    // as much as each page needs. Phones keep style.css's rule unchanged.
    "html.ipad-app .app { padding-top: 0px !important; }" +
    "html.ipad-app .title-bar { padding-top: 0px !important; }";
  (document.head || document.documentElement).appendChild(style);

  let push = 0;
  const originalTop = new WeakMap(); // pinned header -> its own top value

  function isContent(el) {
    if (/^(BUTTON|A|INPUT|SELECT|TEXTAREA|LABEL|H1|H2|H3|H4|IMG|SVG|CANVAS|VIDEO)$/i.test(el.tagName)) return true;
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.textContent.trim()) return true;
    }
    return false;
  }
  function visibleRect(el) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    return { cs, r };
  }

  // Headers pinned to the top: fixed or sticky, short (so not a full-
  // screen backdrop or sheet), and sitting at or near the top.
  function pinnedHeaders() {
    const out = [];
    for (const el of document.body.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" && cs.position !== "sticky") continue;
      if (cs.top === "auto" || cs.display === "none") continue;
      const r = el.getBoundingClientRect();
      if (r.height < 1 || r.height > window.innerHeight * 0.4) continue;
      const nearTop = cs.position === "sticky" ? parseFloat(cs.top) <= CLEAR_LINE : r.top <= CLEAR_LINE;
      if (nearTop) out.push(el);
    }
    return out;
  }

  // Where, in the window, the first real content inside el starts.
  function firstContentTop(root) {
    let min = Infinity;
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (!isContent(el)) continue;
      const v = visibleRect(el);
      if (v && v.r.top < min) min = v.r.top;
    }
    return min;
  }

  function adjust() {
    if (!document.body) return;
    const headers = pinnedHeaders();
    const fixedHeaders = headers.filter(h => getComputedStyle(h).position === "fixed");

    // 1. The page itself: find where its first content starts (ignoring
    //    fixed headers, which a push-down can't move), then push down by
    //    just enough to clear the line. The current push is taken off
    //    first, so running this again never adds up.
    //    Pages with a normal <header> (front page, map, settings,
    //    compare, help) are measured from the header itself: it's the
    //    top row by definition. Scanning every element there was thrown
    //    off by something sitting above the header (9 Nov: the front page
    //    came out ~28px lower than intended). Pages without one (Callout)
    //    still use the full scan, which worked there.
    let min = Infinity;
    const header = document.querySelector("main > header") || document.querySelector("header");
    const hv = header ? visibleRect(header) : null;
    if (hv && hv.cs.position !== "fixed") {
      min = hv.r.top + window.scrollY;
    } else {
      for (const el of document.body.querySelectorAll("*")) {
        if (!isContent(el)) continue;
        if (fixedHeaders.some(f => f.contains(el))) continue;
        const v = visibleRect(el);
        if (!v || v.cs.position === "fixed") continue;
        // Ignore anything parked entirely above the page (slid-away
        // banners and the like): it isn't on screen, so it needs no
        // clearing.
        if (v.r.bottom + window.scrollY <= 0) continue;
        const top = v.r.top + window.scrollY;
        if (top < min) min = top;
      }
    }
    if (min !== Infinity) {
      const natural = min - push;
      // Never push by more than the clear line itself: content starting
      // at the very top of the page needs exactly CLEAR_LINE, so anything
      // bigger can only be a measuring mistake.
      const next = Math.min(CLEAR_LINE, Math.max(0, Math.ceil(CLEAR_LINE - natural)));
      if (next !== push) {
        push = next;
        document.documentElement.style.setProperty("--ipad-push", push + "px");
      }
    }

    // 2. Pinned headers: lower where they pin to, by just enough that
    //    their own first content clears the line.
    for (const h of headers) {
      if (!originalTop.has(h)) originalTop.set(h, parseFloat(getComputedStyle(h).top) || 0);
      const base = originalTop.get(h);
      const hr = h.getBoundingClientRect();
      const inner = firstContentTop(h);
      if (inner === Infinity) continue;
      const offsetInside = inner - hr.top;
      const want = Math.max(base, Math.ceil(CLEAR_LINE - offsetInside));
      if (parseFloat(h.style.top) !== want) h.style.setProperty("top", want + "px", "important");
    }
  }

  function safeAdjust() {
    try { adjust(); } catch (e) { /* never let this break the page */ }
  }

  // Run once the page is built, again once everything has loaded, and a
  // couple more times for content that arrives late (weather, tides).
  // Also after the iPad window is resized.
  let resizeTimer = null;
  function start() {
    safeAdjust();
    window.addEventListener("load", safeAdjust);
    setTimeout(safeAdjust, 700);
    setTimeout(safeAdjust, 2500);
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(safeAdjust, 250);
    });
  }
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start);
})();

const CONFIG = {
  // Real forecasters only (Nov 2026). Eleven placeholder names (BBC,
  // Meteoblue, YR, AccuWeather, Netweather, XCWeather, Weather
  // Underground, WeatherAPI, Windy, OpenWeatherMap, Tomorrow.io) used to
  // sit here with made-up numbers from a demo formula. After 14 days they
  // qualified for the daily blend like any real source, so invented
  // figures were feeding the Date slider, Compare's App column and the
  // app's own accuracy score. Removed outright — see DECISIONS.md for
  // which could ever come back with a real feed.
  forecasters: [
    { id: "metoffice", name: "Met Office", enabled: true },
    { id: "ecmwf", name: "ECMWF", enabled: true },
    { id: "gfs", name: "GFS (US)", enabled: true },
    { id: "icon", name: "ICON (Germany)", enabled: true },
    { id: "gem", name: "GEM (Canada)", enabled: true },
    { id: "meteofrance", name: "Météo-France", enabled: true },
    { id: "jma", name: "JMA (Japan)", enabled: true },
    // PAUSED 23 Nov 2026: Open-Meteo sends BOM as all blanks. Uncomment to bring back (see DECISIONS.md).
    // { id: "bom", name: "BOM (Australia)", enabled: true },
    { id: "cma", name: "CMA (China)", enabled: true },
    // The Met Office's own site forecast via Weather DataHub (needs a free
    // key in Settings) — see the Met Office Spot section.
    { id: "mospot", name: "Met Office Spot", enabled: true }
  ],
  conditions: {
    rain: { name: "Rain", unit: "mm" },
    // Split into three real, independently-tracked conditions rather
    // than one blended "Cloud" — see REAL_DATA_CONDITIONS below for the
    // full reasoning. "cloud" itself is deliberately NOT an entry here
    // any more: it lives on as a headline-only virtual condition (same
    // pattern as tide/fishing below), combining these three at render
    // time rather than being tracked as a fourth real condition in its
    // own right — see the headline cell's own "cloud" branch in
    // renderHeadline, and LEARN_ONLY_CONDITIONS for how the bands learn.
    cloudLow: { name: "Cloud (low)", unit: "%" },
    cloudMid: { name: "Cloud (mid)", unit: "%" },
    cloudHigh: { name: "Cloud (high)", unit: "%" },
    wind: { name: "Wind", unit: "mph" },
    temperature: { name: "Temperature", unit: "°C" },
    pressure: { name: "Pressure", unit: "hPa" },
    sunshine: { name: "Sunshine", unit: "hrs" },
    uv: { name: "UV", unit: "index" },
    soilTemperature: { name: "Soil Temp", unit: "°C" },
    dewPoint: { name: "Dew Point", unit: "°C" },
    // Open-Meteo provides this natively (apparent_temperature) for every
    // real source and the actual-weather archive alike — no separate
    // fetch or calculation of our own needed, same free-ride soilTemp/
    // dewPoint already get. °C-scale like Temperature, so it follows the
    // exact same unit/correction treatment those two already set up —
    // see conditionUnit(), convertForDisplay() and isRatioCondition().
    feelsLike: { name: "Feels Like", unit: "°C" },
    tide: { name: "Tide", unit: "m" }
  }
};

// ---- Colour themes ----
// Applies to every page via the same four CSS variables (--accent,
// --accent-dark, --accent-light, --headline-bg) each theme overrides in
// style.css — see the comment there for how the colours themselves were
// picked. This function is also called directly from Settings for an
// immediate live preview when a swatch is tapped, not just on page load.
// The actual anti-flash application happens via a small inline script in
// each HTML file's <head> (duplicated per page, since this is a plain
// multi-page site with no shared <head>) — this call here just keeps
// state consistent on every page load and is what Settings reuses.
const THEME_KEY = "forecast-compare:theme";
const THEMES = [
  { id: "mint", name: "Mint" },
  { id: "gold", name: "Gold" },
  { id: "sand", name: "Sand" },
  { id: "red", name: "Red" },
  { id: "blue", name: "Blue" },
  { id: "teal", name: "Teal" },
  { id: "olive", name: "Olive" }
];

function loadTheme() {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw && THEMES.some(t => t.id === raw)) return raw;
  } catch {
    // fall through to default
  }
  return "mint";
}

function saveTheme(themeId) {
  try {
    localStorage.setItem(THEME_KEY, themeId);
  } catch {
    // Storage unavailable — choice just won't persist between visits.
  }
}

function applyTheme(themeId) {
  // Mint is :root's own untouched default (see style.css) — removing the
  // attribute for it rather than setting data-theme="mint" means the
  // most common case matches the fewest selectors, and also cleanly
  // undoes a previous non-Mint choice.
  if (themeId === "mint") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.dataset.theme = themeId;
  }
  // Keeps the browser's own chrome (address bar / status bar tint) in
  // step with whatever's on screen — manifest.json's theme_color only
  // ever applies at install time, so without this an installed icon's
  // splash colour could drift from whatever theme is actually active.
  const themeColorEl = document.querySelector('meta[name="theme-color"]');
  if (themeColorEl) {
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    if (accent) themeColorEl.setAttribute("content", accent);
  }
}

applyTheme(loadTheme());

// ---- Backup: export / import ----
// Everything this app stores — FFV history, eligibility, saved places,
// the theme choice, all of it — lives only in this browser's localStorage
// on this one device. Clearing Safari's site data, or moving to a new
// phone, silently loses all of it with no warning. This is a plain
// key/value dump of every prefixed key rather than a hand-maintained
// list of specific keys — new features that add their own storage key
// (like accuracy-trend above did) are included automatically without
// this needing to be updated to know about them. Two prefixes: the
// original weather-side storage, and tide's own (added later, under its
// own prefix since it's a genuinely separate feature — see tide.js).
// cloude-pickup: is the Callout screen's saved "Can't do pickup" wording
// (pickup.js); the recipients live in the iPhone Shortcut, not here.
const BACKUP_KEY_PREFIXES = ["forecast-compare:", "cloude-tide:", "cloude-pickup:", "cloude-travel:"];

// Bump this whenever a backup's own SHAPE changes in a way an older
// importer couldn't handle (a renamed field, a restructured store) —
// not for ordinary feature additions, which the plain key/value dump
// above already absorbs automatically. exportedAt (below) says WHEN a
// backup was taken, which is useful on its own but doesn't say WHAT
// SHAPE it's in; this does. Checked on import so a backup from a newer
// Cloude than the code reading it understands is refused outright
// rather than silently misapplied — there's nothing yet that needs a
// difference between reading an OLDER shape's backup (nothing has
// broken backward compatibility so far) and this only guards the
// direction that actually matters today.
const BACKUP_FORMAT_VERSION = 1;

// ---- Keeping this device's data safe ----
// When an iPhone or iPad runs short of space, iOS may clear website
// data, and a Home Screen web app counts as website data, so
// everything above can vanish. Two guards:
//
// 1. Ask the browser to treat Cloude's storage as "persistent" (keep
//    it, don't clear it when space is short). Safari decides for itself
//    whether to agree and doesn't ask the user; it isn't a promise, but
//    it makes clearing less likely. Asked once per page load; harmless
//    if already granted or unsupported.
//
// 2. Remember when a whole-device backup was last copied, so Settings
//    can nudge when it's getting old. The key deliberately sits OUTSIDE
//    BACKUP_KEY_PREFIXES: it's about THIS device's backups, so it isn't
//    copied into a backup or carried across by a restore (a restored
//    phone shouldn't claim the other device's backup date).
const LAST_BACKUP_KEY = "cloude-device:lastBackup";
const BACKUP_OVERDUE_DAYS = 14;

function markBackupTaken() {
  try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch { /* ignore */ }
}

function lastBackupTime() {
  try {
    const t = Date.parse(localStorage.getItem(LAST_BACKUP_KEY) || "");
    return Number.isFinite(t) ? t : null;
  } catch {
    return null;
  }
}

// Resolves true / false, or null where the browser can't say.
async function storageIsKept() {
  try {
    if (!navigator.storage || !navigator.storage.persisted) return null;
    if (await navigator.storage.persisted()) return true;
    // Not yet: ask now (the page-load request may still be in flight)
    // and report the browser's answer.
    return navigator.storage.persist ? await navigator.storage.persist() : false;
  } catch {
    return null;
  }
}

(async function askToKeepData() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return;
    if (await navigator.storage.persisted()) return;
    await navigator.storage.persist();
  } catch { /* not supported, or refused: backups are the fallback */ }
})();

function exportAppData() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && BACKUP_KEY_PREFIXES.some(prefix => key.startsWith(prefix))) {
      data[key] = localStorage.getItem(key);
    }
  }
  return JSON.stringify({ app: "Cloude", formatVersion: BACKUP_FORMAT_VERSION, exportedAt: new Date().toISOString(), data }, null, 2);
}

// Returns { ok: true, keyCount } on success, or { ok: false, error } on
// failure — never throws, so the caller can show a plain message either
// way rather than needing its own try/catch around this.
function importAppData(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "That doesn't look like valid backup text — check it was copied in full." };
  }
  if (!parsed || typeof parsed.data !== "object" || parsed.data === null) {
    return { ok: false, error: "That text isn't a Cloude backup (missing expected data)." };
  }
  if (parsed.formatVersion && parsed.formatVersion > BACKUP_FORMAT_VERSION) {
    return { ok: false, error: "This backup is from a newer version of Cloude and can't be read here — update the app first." };
  }

  const entries = Object.entries(parsed.data).filter(([key]) => BACKUP_KEY_PREFIXES.some(prefix => key.startsWith(prefix)));
  if (!entries.length) {
    return { ok: false, error: "That backup doesn't contain any Cloude data to restore." };
  }

  try {
    entries.forEach(([key, value]) => localStorage.setItem(key, value));
  } catch {
    return { ok: false, error: "Storage is unavailable right now — nothing was restored." };
  }
  return { ok: true, keyCount: entries.length };
}

// ---- Backup: share learned accuracy for one area ----
// exportAppData/importAppData above are whole-device: importing one
// overwrites THIS phone's own settings, saved places, and theme too,
// which is wrong for "hand my wife what I've learned about TA6" — her
// own saved places and theme shouldn't get overwritten by a file that's
// really only about forecaster accuracy. Same idea as above, scoped to
// just the FFV + eligibility store for one area, and MERGED on import
// rather than replaced — see importFFVShare.
const FFV_SHARE_TYPE = "cloude-ffv-share";

function exportFFVShare(areaCode) {
  return JSON.stringify({
    app: "Cloude",
    type: FFV_SHARE_TYPE,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    areaCode,
    ffv: loadFFVStore(areaCode),
    eligibility: loadEligibilityStore(areaCode)
  }, null, 2);
}

// Picks the more informative of two FFV entries for the same
// condition/source/day. "More informative" means "has the lower
// emaErrorCorrected" — this app's own existing measure of how well a
// source's correction has actually been doing, the same figure the
// Accuracy table and the underperformance check both already use, not
// a new metric invented for this. An entry that hasn't been scored yet
// (fewer than FFV_MIN_SAMPLES) has no emaErrorCorrected at all — that
// always loses to one that does, since there's nothing there to
// meaningfully compare; between two unscored entries, whichever has
// seen more samples is simply the closer of the two to being scored.
function pickBetterFFVEntry(local, imported) {
  if (!local) return imported;
  if (!imported) return local;
  const localScored = local.emaErrorCorrected !== undefined;
  const importedScored = imported.emaErrorCorrected !== undefined;
  if (localScored && importedScored) {
    return imported.emaErrorCorrected < local.emaErrorCorrected ? imported : local;
  }
  if (localScored !== importedScored) return localScored ? local : imported;
  return (imported.count || 0) > (local.count || 0) ? imported : local;
}

// Merges a shared FFV export into this device's own store for that same
// area — never a blind overwrite. Per entry, the more accurate side
// wins outright (see pickBetterFFVEntry) rather than averaging the two:
// an EMA built from two only-partially-overlapping day sequences has no
// honest way to combine into a genuine third number. Eligibility (which
// dates a source/condition has actually been watched on) is a plain
// UNION of both sides instead — there's no "better" side there, only a
// fuller or thinner picture, so combining the two date sets loses
// nothing either way.
//
// Deliberately NOT filtered by this device's own current forecaster
// selection (state.selected) — a source someone has unticked in
// Settings keeps its learned history regardless, in case the untick
// was only ever meant to be temporary. Selection only ever affects
// what's currently shown, never what's remembered.
function importFFVShare(parsed) {
  if (parsed.formatVersion && parsed.formatVersion > BACKUP_FORMAT_VERSION) {
    return { ok: false, error: "This accuracy share is from a newer version of Cloude and can't be read here — update the app first." };
  }
  if (!parsed.areaCode || typeof parsed.areaCode !== "string") {
    return { ok: false, error: "That doesn't look like a Cloude accuracy share (missing area)." };
  }
  if (!parsed.ffv || typeof parsed.ffv !== "object") {
    return { ok: false, error: "That doesn't look like a Cloude accuracy share (missing data)." };
  }

  const areaCode = parsed.areaCode;
  const store = loadFFVStore(areaCode);
  const eligStore = loadEligibilityStore(areaCode);
  let entriesMerged = 0;

  Object.keys(parsed.ffv).forEach(conditionName => {
    store[conditionName] ??= {};
    Object.keys(parsed.ffv[conditionName]).forEach(sourceId => {
      store[conditionName][sourceId] ??= {};
      Object.keys(parsed.ffv[conditionName][sourceId]).forEach(day => {
        const imported = parsed.ffv[conditionName][sourceId][day];
        const local = store[conditionName][sourceId][day];
        store[conditionName][sourceId][day] = pickBetterFFVEntry(local, imported);
        entriesMerged += 1;
      });
    });
  });

  if (parsed.eligibility && typeof parsed.eligibility === "object") {
    Object.keys(parsed.eligibility).forEach(conditionName => {
      eligStore[conditionName] ??= {};
      Object.keys(parsed.eligibility[conditionName]).forEach(sourceId => {
        eligStore[conditionName][sourceId] = {
          ...(eligStore[conditionName][sourceId] ?? {}),
          ...parsed.eligibility[conditionName][sourceId]
        };
        // Same 400-date cap markDateSeen already enforces elsewhere — a
        // merge is exactly the kind of moment that could push an entry
        // past it.
        const keys = Object.keys(eligStore[conditionName][sourceId]);
        if (keys.length > 400) {
          keys.sort().slice(0, keys.length - 400).forEach(k => delete eligStore[conditionName][sourceId][k]);
        }
      });
    });
  }

  saveFFVStore(areaCode, store);
  saveEligibilityStore(areaCode, eligStore);
  return { ok: true, areaCode, entriesMerged };
}

// Settings has one paste box for both kinds of backup text — this reads
// whichever was pasted and routes to the right importer, so the person
// pasting never has to know or choose which kind it is themselves; the
// file's own content already says.
function importBackupText(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "That doesn't look like valid backup text — check it was copied in full." };
  }
  if (parsed?.type === FFV_SHARE_TYPE) {
    return { ...importFFVShare(parsed), kind: "ffv-share" };
  }
  return { ...importAppData(jsonText), kind: "full-backup" };
}

// Everything is stored and computed internally in these native units —
// rain in mm, wind in mph, temperature in °C, pressure in hPa — regardless
// of the display choice below. Only formatValue() and unit labels convert
// for display; FFV, accuracy, and all other math always operate on native
// values, so the display choice can never skew the numbers themselves,
// only how they're shown.
//
// Units are chosen PER CONDITION rather than one global Metric/Imperial
// toggle — someone can genuinely want mm for Rain, °C for Temperature, and
// mph for Wind all at once, which a single switch could never express.
// CONDITION_UNIT_TOGGLES lists which conditions actually have a choice
// (Cloud's three bands/Sunshine/UV are unitless/universal either way, so
// they're left out rather than offering a toggle that does nothing).
const CONDITION_UNITS_KEY = "forecast-compare:conditionUnits";
// visibility added v81: km or miles. It has no CONFIG.conditions entry
// (it isn't a scored condition), so Settings names its row from
// UNIT_ROW_NAMES in settings.js instead.
const CONDITION_UNIT_TOGGLES = ["rain", "temperature", "wind", "pressure", "visibility"];
const DEFAULT_CONDITION_UNITS = {
  rain: "metric", // mm
  temperature: "metric", // °C
  wind: "imperial", // mph
  pressure: "metric", // hPa
  visibility: "metric" // km
  // soilTemperature and dewPoint deliberately not listed — see
  // conditionUnit(), which redirects them to Temperature's own setting.
};
const CONDITION_UNIT_LABELS = {
  rain: { metric: "mm", imperial: "in" },
  cloudLow: { metric: "%", imperial: "%" },
  cloudMid: { metric: "%", imperial: "%" },
  cloudHigh: { metric: "%", imperial: "%" },
  wind: { metric: "km/h", imperial: "mph" },
  temperature: { metric: "°C", imperial: "°F" },
  pressure: { metric: "hPa", imperial: "inHg" },
  visibility: { metric: "km", imperial: "miles" },
  sunshine: { metric: "hrs", imperial: "hrs" },
  uv: { metric: "index", imperial: "index" },
  soilTemperature: { metric: "°C", imperial: "°F" },
  dewPoint: { metric: "°C", imperial: "°F" },
  feelsLike: { metric: "°C", imperial: "°F" }
};

function loadConditionUnits() {
  let stored = {};
  try {
    const raw = localStorage.getItem(CONDITION_UNITS_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    // fall through to defaults
  }
  return { ...DEFAULT_CONDITION_UNITS, ...stored };
}

function saveConditionUnit(conditionName, system) {
  const units = loadConditionUnits();
  units[conditionName] = system;
  try {
    localStorage.setItem(CONDITION_UNITS_KEY, JSON.stringify(units));
  } catch {
    // Storage unavailable — choice just won't persist between visits.
  }
  state.conditionUnits = units;
}

// The unit system ("metric" | "imperial") in effect for one condition —
// conditions without a toggle (Cloud's bands, Sunshine, UV) always read
// as metric, which is harmless since their labels are identical either way.
function conditionUnit(conditionName) {
  // Soil Temp, Dew Point and Feels Like are all °C-scale like Temperature
  // and don't get their own choice in Settings — asking three times over
  // for the same metric/imperial decision would just be clutter, so they
  // follow whatever Temperature is already set to.
  const key = (conditionName === "soilTemperature" || conditionName === "dewPoint" || conditionName === "feelsLike") ? "temperature" : conditionName;
  return state.conditionUnits[key] ?? "metric";
}

function unitLabel(conditionName) {
  return CONDITION_UNIT_LABELS[conditionName]?.[conditionUnit(conditionName)] ?? CONFIG.conditions[conditionName].unit;
}

// Same band edges as map.js's own RAIN_BAND_THRESHOLDS (the map's Rain
// legend swatches) — deliberately kept numerically identical by hand so
// a reading that paints as the map's "4" swatch reads as the same word
// here, not a different threshold set someone has to learn twice. NOT
// the same variable, though, on purpose: app.js loads on every page,
// including map.html, which ALSO loads map.js — two top-level `const
// RAIN_BAND_THRESHOLDS` declarations in that shared global scope is a
// fatal SyntaxError, not a harmless redeclaration, and it silently took
// map.js down entirely (blank map, no legends, nothing — the page never
// got far enough to report an error anywhere). Originally named the
// same as map.js's constant on the wrong assumption that the two files
// were never loaded together; they are, so this one is named
// differently instead of relying on the two scripts never actually
// meeting.
const RAIN_INTENSITY_THRESHOLDS = [0.1, 0.5, 1, 2, 4, 8];
const RAIN_INTENSITY_LABELS = ["Dry", "Drizzle", "Light rain", "Rain", "Heavy rain", "Very heavy rain", "Torrential rain"];

// Always classifies against the true mm/hr figure, never the
// display-converted one — a reading shown as 0.04in/hr because the
// person's on imperial units should still say "Drizzle", not silently
// shift band edges that only ever existed in mm.
function rainIntensityLabel(mmPerHour) {
  if (mmPerHour === null || mmPerHour === undefined) return null;
  let band = 0;
  for (; band < RAIN_INTENSITY_THRESHOLDS.length; band++) {
    if (mmPerHour < RAIN_INTENSITY_THRESHOLDS[band]) break;
  }
  return RAIN_INTENSITY_LABELS[band];
}

// Converts a native-unit value (mm / mph / °C / hPa) to whichever system
// this condition's own toggle is set to. isDelta matters only for
// temperature: a DIFFERENCE (badge deltas, accuracy error magnitudes)
// scales by 9/5 with no +32 offset — converting a 2°C gap should give a
// 3.6°F gap, not 2×9/5+32.
function convertForDisplay(value, conditionName, isDelta = false) {
  if (value === null || value === undefined) return value;
  const system = conditionUnit(conditionName);
  if (system === "imperial") {
    if (conditionName === "rain") return value / 25.4; // mm -> in
    if (conditionName === "temperature" || conditionName === "soilTemperature" || conditionName === "dewPoint" || conditionName === "feelsLike") {
      return isDelta ? value * 9 / 5 : value * 9 / 5 + 32; // °C -> °F
    }
    if (conditionName === "pressure") return value / 33.8639; // hPa -> inHg
    return value; // wind is already mph natively
  }
  // metric
  if (conditionName === "wind") return value * 1.60934; // mph -> km/h
  return value; // rain (mm), temperature/soilTemperature/dewPoint/feelsLike (°C) and pressure (hPa) are already metric natively
}

// ---- Actual weather (Open-Meteo, no API key) ----
// Geocoding: api.postcodes.io (UK postcodes -> lat/lon), or Open-Meteo's
// own free geocoding search for a plain place name — see resolveLocation.
// Weather: api.open-meteo.com/v1/forecast with past_days to pull recent
// recorded days alongside today. No key required for either.
const GEOCODE_URL = "https://api.postcodes.io/outcodes/";
const PLACE_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";

// ---- Shared favourites (GitHub precache) ----
// Lets a ★ tap in Settings add a saved place to the shared GitHub
// precache (see favourite-relay-worker.js) without anyone touching
// GitHub themselves — see that file's own header for the full design
// (privacy boundary, dedup, shared cap). Paste your deployed Worker's
// URL here once — everyone using this build of the app then shares the
// same relay, the same repo, and the same 8-slot cap per list.
// FAVOURITE_RELAY_SECRET is optional (leave "" to skip it entirely) —
// it's a mild deterrent against casual abuse, not real security, since
// anything here is visible in the browser. See the Worker file's own
// "honest limitation" note.
const FAVOURITE_RELAY_URL = "https://cflaresomtimng.snick-mica-9l.workers.dev";
const FAVOURITE_RELAY_SECRET = "";
const FAVOURITES_ADDED_KEY = "forecast-compare:favouritesAdded";
const FAVOURITES_PER_PERSON_CAP = 4;

// Tracked ONLY on this device — there's no account system, so this is
// what enforces "4 favourites per person" (a shared cap of 8 is also
// enforced server-side by the Worker, protecting the list itself
// regardless of any one device's own count — see that file). Losing
// this (clearing site data, a new phone) just resets this device's own
// count to zero; it doesn't remove anything already committed to
// GitHub, which is the sticky behaviour agreed on.
function loadFavouritesAdded() {
  try {
    const raw = localStorage.getItem(FAVOURITES_ADDED_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // fall through to default
  }
  return [];
}
function saveFavouritesAdded(list) {
  try {
    localStorage.setItem(FAVOURITES_ADDED_KEY, JSON.stringify(list));
  } catch {
    // Storage unavailable — this device's own favourite count just
    // won't persist across a reload; harmless, just re-derives to zero.
  }
}

// A UK postcode outward code only (e.g. "TA6" out of "TA6 1AB") — the
// same shape looksLikePostcode already accepts, reduced to just the
// area part. Deliberately never a full postcode or a plain place name;
// see the Worker's own comment for why that boundary matters here.
// The outward code (the part before the space) of whatever was typed:
// a full postcode ("SA62 3AB", "SA623AB"), a postcode sector ("SA62 3",
// "SA623"), or just the outward code itself ("SA62", "TA6").
//
// Fixed: this used to grab the first 3-4 characters greedily, and the
// geocoder separately chopped everything to 3 characters - so any
// 4-character outward code (SA62, BS21, SW1A...) was looked up as a
// different, shorter one (SA6 = Swansea instead of Pembrokeshire, BS2 =
// central Bristol instead of Clevedon), and a typed sector like "SA623"
// wasn't recognised as a postcode at all.
function outwardCodeOf(input) {
  const raw = String(input || "").trim().toUpperCase();
  const outward = "[A-Z]{1,2}\\d[A-Z\\d]?";
  // Typed with a space: everything before it is the outward code.
  const spaced = raw.match(new RegExp(`^(${outward})\\s+\\d([A-Z]{2})?$`));
  if (spaced) return spaced[1];
  const s = raw.replace(/\s+/g, "");
  // Full postcode without a space: the last 3 characters (digit + two
  // letters) are always the inward code, so the rest is the outward.
  const full = s.match(new RegExp(`^(${outward})\\d[A-Z]{2}$`));
  if (full) return full[1];
  // Outward code + sector digit, no space ("SA623"). Only read this way
  // when the outward part is unmistakably 4 characters - "BS21" on its
  // own must stay BS21, not become BS2 + sector 1.
  const sector = s.match(/^([A-Z]{1,2}\d[A-Z\d])(\d)$/);
  if (sector && s.length === 5) return sector[1];
  // Otherwise the whole thing is the outward code (or not a postcode).
  const whole = s.match(new RegExp(`^(${outward})$`));
  return whole ? whole[1] : null;
}

// POSTs one favourite to the shared relay. Returns
// { ok, alreadyExists?, full?, message?, error? } — the caller decides
// what to show; this never throws.
async function postFavourite(type, outcode, markType) {
  if (!FAVOURITE_RELAY_URL) {
    return { error: "Favourites aren't set up yet — add FAVOURITE_RELAY_URL in app.js once the Worker's deployed." };
  }
  try {
    const res = await fetchWithTimeout(FAVOURITE_RELAY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(FAVOURITE_RELAY_SECRET ? { "X-Cloude-App": FAVOURITE_RELAY_SECRET } : {})
      },
      body: JSON.stringify({ type, outcode, ...(markType ? { markType } : {}) })
    }, 15000);
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.error === "full") {
      return { full: true, message: data.message || "List full for now — delete a favourite to add more." };
    }
    if (!res.ok) {
      return { error: data.error || `Request failed (${res.status})` };
    }
    return { ok: true, alreadyExists: !!data.alreadyExists };
  } catch (err) {
    return { error: err.message || "Couldn't reach the favourites relay." };
  }
}
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
const PREVIOUS_RUNS_URL = "https://previous-runs-api.open-meteo.com/v1/forecast";
// Reverse geocoding only — turning a dropped map pin's raw lat/lon back
// into a nearby place name. Nominatim (OpenStreetMap) rather than
// Open-Meteo's own geocoder, since that one only searches BY name; it
// has no reverse direction at all. Free and keyless, matching the
// no-API-key rule the rest of this app follows, but a shared public
// service rather than one built for this kind of traffic — kept to
// this one call site, never polled or looped.
const REVERSE_GEOCODE_URL = "https://nominatim.openstreetmap.org/reverse";
const MAX_ROLLBACK = 7; // days into the past the slider (and Actual) can reach
const MAX_FUTURE = 7; // days into the future the slider (and Met Office's live forecast) can reach

// Real data (Open-Meteo's Previous Runs API) covers these directly for
// every source. Sunshine is ALSO real, but derived rather than read
// straight off the API: that endpoint has no sunshine_duration field at
// all, only the raw Direct Normal Irradiance it would be calculated
// from — see sunshineHoursByDay above, applying the same DNI > 120 W/m²
// rule Open-Meteo's own archive-side sunshine_duration field itself
// uses. UV is the one genuine gap left: no real source here provides it
// at all, in any form, so it still falls back to the demo formula.
//
// Cloud is three separate real conditions (cloudLow/cloudMid/cloudHigh)
// rather than one blended "cloud" — each gets its own FFV correction,
// eligibility window, and Compare row, same as every other real
// condition here. The single "cloud" name lives on ONLY as a
// headline-only virtual condition that combines these three at render
// time (see the headline cell's own "cloud" branch) — it deliberately has no entry in this
// Set, since it has no real data of its own to be eligible for.
const REAL_DATA_CONDITIONS = new Set(["rain", "cloudLow", "cloudMid", "cloudHigh", "wind", "temperature", "pressure", "soilTemperature", "dewPoint", "feelsLike", "sunshine"]);

// ---- Cloud learns from total cloud (29 Nov 2026) ----
// Open-Meteo's Previous Runs API keeps no past low/mid/high cloud
// forecasts (a year of history came back blank for every forecaster),
// so the three bands could never learn a correction or clear "Collecting
// data". It does keep TOTAL cloud cover, so that is recorded and learnt
// instead ("cloudTotal": history files and device backfill only, never
// shown as a condition of its own), and each band borrows its
// correction and its 14-day eligibility. Until then the bands blend
// uncorrected, like any condition with no history yet.
const LEARN_ONLY_CONDITIONS = ["cloudTotal"];

function learntConditionFor(conditionName) {
  return conditionName === "cloudLow" || conditionName === "cloudMid" || conditionName === "cloudHigh"
    ? "cloudTotal"
    : conditionName;
}

// Every source with genuine data behind it. Adding another real source
// later is just another entry here — everything downstream (fetching,
// FFV, accuracy, the headline) already loops over this rather than
// naming a specific source.
const REAL_SOURCES = [
  // The pure global 10km model (rather than the seamless UKV+global
  // blend) so every lead-time offset 1-7 is available on equal footing —
  // UKV 2km only forecasts 2 days out, which would make longer lead
  // times inconsistent.
  { id: "metoffice", model: "ukmo_global_deterministic_10km" },
  { id: "ecmwf", model: "ecmwf_ifs025" },
  // Seven more independent national models — genuinely different
  // physics/data-assimilation per source, which is what actually
  // improves an ensemble median (blending more demo/synthetic sources
  // can't do this, since they're not independent observations of
  // anything real).
  { id: "gfs", model: "gfs_seamless" },        // NOAA (US)
  { id: "icon", model: "icon_seamless" },      // DWD (Germany)
  { id: "gem", model: "gem_seamless" },        // Environment Canada
  { id: "meteofrance", model: "meteofrance_seamless" },
  // Three more, chosen for genuinely different geography/assimilation
  // rather than just adding numbers — East Asia, Southern Hemisphere,
  // and China had no representation at all before these. Confirmed
  // against Open-Meteo's own current model list rather than assumed,
  // since a wrong model string here would silently fall back to demo
  // data with no obvious error.
  { id: "jma", model: "jma_seamless" },        // Japan Meteorological Agency
  // PAUSED 23 Nov 2026: Open-Meteo sends BOM as all blanks. Uncomment to bring back (see DECISIONS.md).
  // { id: "bom", model: "bom_access_global" },   // Australian Bureau of Meteorology
  { id: "cma", model: "cma_grapes_global" }    // China Meteorological Administration
];
// Met Office Spot constants — see the "Met Office Spot" section below.
const MO_SPOT_ID = "mospot";
const MO_SPOT_KEY_STORAGE = "forecast-compare:moSpotKey";
const MO_SPOT_URL = "https://data.hub.api.metoffice.gov.uk/sitespecific/v0/point";
const MO_SPOT_CACHE_KEY = "forecast-compare:moSpotCache";
const MO_SPOT_CACHE_MS = 60 * 60 * 1000;
const MO_SPOT_ARCHIVE_DAYS = MAX_ROLLBACK + 10; // issue dates kept: enough for every lead of every past date on Compare
// What this source genuinely provides. No cloud, soil temperature,
// sunshine or (beyond 48h) dew point — those stay blank for it.
const MO_SPOT_CONDITIONS = new Set(["rain", "wind", "temperature", "pressure", "feelsLike"]);
const MS_TO_MPH = 2.236936;

function realSourceIds() {
  return REAL_SOURCES.map(s => s.id);
}

// Forecaster selection now lives on its own page (settings.html) so it
// isn't cluttering the day-to-day view. Both pages read/write this same
// localStorage key to stay in sync.
const SELECTED_FORECASTERS_KEY = "forecast-compare:selectedForecasters";
const ACCURACY_MODE_KEY = "forecast-compare:accuracyMode";

function loadAccuracyMode() {
  try {
    const raw = localStorage.getItem(ACCURACY_MODE_KEY);
    if (raw === "units" || raw === "percent" || raw === "both") return raw;
  } catch {
    // fall through to default
  }
  return "both";
}

// Current postcode and a short list of saved "places" (e.g. home,
// allotment) are shared across all three pages via localStorage, so
// switching between them doesn't need retyping and reuses whatever FFV
// history that area has already built up rather than looking like a
// brand new location every time.
const CURRENT_POSTCODE_KEY = "forecast-compare:currentPostcode";
const PLACES_KEY = "forecast-compare:places";

function loadCurrentPostcode() {
  try {
    const raw = localStorage.getItem(CURRENT_POSTCODE_KEY);
    if (raw) return raw;
  } catch {
    // fall through to default
  }
  return "TA6";
}

function saveCurrentPostcode(pc) {
  try {
    localStorage.setItem(CURRENT_POSTCODE_KEY, pc);
  } catch {
    // Storage unavailable — current postcode just won't persist.
  }
}

function loadPlaces() {
  try {
    const raw = localStorage.getItem(PLACES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Migrate the old format (a saved place used to be just a plain
      // postcode string) transparently — now it's {postcode, label} so
      // it can be renamed to something memorable (Home, Work, the
      // allotment, etc). savePlaces always writes the new shape, so
      // this only ever needs to convert once, on the first read after
      // an update.
      return parsed.map(entry =>
        typeof entry === "string" ? { postcode: entry, label: entry } : entry
      );
    }
  } catch {
    // fall through to default
  }
  return [];
}

function savePlaces(places) {
  try {
    localStorage.setItem(PLACES_KEY, JSON.stringify(places));
  } catch {
    // Storage unavailable — saved places just won't persist.
  }
}

function loadSelectedForecasters() {
  try {
    const raw = localStorage.getItem(SELECTED_FORECASTERS_KEY);
    if (raw) return withoutKeylessSpot(new Set(JSON.parse(raw)));
  } catch {
    // fall through to default
  }
  return withoutKeylessSpot(new Set(CONFIG.forecasters.filter(f => f.enabled).map(f => f.id)));
}

// Met Office Spot can't contribute anything without a key, so without
// one it's simply not selected (no empty "Collecting data" column).
function withoutKeylessSpot(selected) {
  if (!loadMoSpotKey()) selected.delete(MO_SPOT_ID);
  return selected;
}

// ---- One-off tidy-up: the eleven placeholder forecasters (Nov 2026) ----
// Removes their ids from the saved selection and their learned history
// (FFV, 14-day eligibility, underperformance flags) from every area on
// this device. Runs on every page load but only does anything when an
// old id is actually found, so a restored backup gets tidied too.
//
// Deliberately left alone: the App's own accuracy record and its
// "accuracy over time" graph. Those measured the old blend, which did
// include placeholder figures — they stay as an honest record of what
// the app said then, and will move as the real-only blend replaces it.
const REMOVED_PLACEHOLDER_IDS = ["bbc", "meteo", "yr", "accuweather", "netweather", "xcweather", "wunderground", "weatherapi", "windy", "openweather", "tomorrow"];

function removePlaceholderForecasterData() {
  try {
    const raw = localStorage.getItem(SELECTED_FORECASTERS_KEY);
    if (raw) {
      const list = JSON.parse(raw);
      const kept = list.filter(id => !REMOVED_PLACEHOLDER_IDS.includes(id));
      if (kept.length !== list.length) localStorage.setItem(SELECTED_FORECASTERS_KEY, JSON.stringify(kept));
    }
    const prefixes = ["forecast-compare:ffv:", "forecast-compare:eligibility:", "forecast-compare:underperform:"];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !prefixes.some(p => key.startsWith(p))) continue;
      let store;
      try { store = JSON.parse(localStorage.getItem(key)); } catch { continue; }
      if (!store || typeof store !== "object") continue;
      let changed = false;
      Object.values(store).forEach(bySource => {
        if (!bySource || typeof bySource !== "object") return;
        REMOVED_PLACEHOLDER_IDS.forEach(id => {
          if (id in bySource) { delete bySource[id]; changed = true; }
        });
      });
      if (changed) localStorage.setItem(key, JSON.stringify(store));
    }
  } catch {
    // Storage unavailable — nothing to tidy, and nothing reads these ids
    // any more anyway, since they're gone from CONFIG.forecasters.
  }
}
removePlaceholderForecasterData();

function emptyLeadDayData() {
  const byLeadDay = {};
  for (let d = 1; d <= 7; d++) {
    byLeadDay[d] = { tempMax: [], tempMin: [], tempAvg: [], precip: [], wind: [], windGust: [], windDirection: [], cloudLow: [], cloudMid: [], cloudHigh: [], pressure: [], soilTemp: [], dewPoint: [], feelsLike: [], sunshine: [], snowWater: [], snowDepth: [], snowThenRain: [] };
  }
  return byLeadDay;
}

function emptyRealSourcesState() {
  const bySource = {};
  REAL_SOURCES.forEach(({ id }) => {
    bySource[id] = {
      status: "idle", // idle | loading | ready | error
      error: null,
      dates: [],
      byLeadDay: emptyLeadDayData()
    };
  });
  bySource.mospot = { status: "idle", error: null, dates: [], byLeadDay: emptyLeadDayData() };
  return bySource;
}

// ---- Settings / Solar / Help tab bar ----
//
// These three sit together as "the occasional pages": things you visit
// now and then rather than every time you open the app. Grouping them
// behind one nav entry gets the front page's bottom row back to a single
// line, and makes the relationship between them visible once you are
// there.
//
// Built here rather than added to each page's HTML because app.js is
// already loaded by every page — so this needs no edit to settings.html,
// solar.html or help.html, and a future fourth page joins by adding one
// line below rather than by touching three files that would then have to
// be kept in sync by hand.
const OCCASIONAL_PAGES = [
  { file: "settings.html", label: "Settings" },
  { file: "compare.html", label: "Compare" },
  { file: "solar.html", label: "Solar" },
  { file: "help.html", label: "Help" }
];

(function renderPageTabs() {
  const here = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const current = OCCASIONAL_PAGES.find(page => page.file === here);
  if (!current) return; // every other page is left alone

  const header = document.querySelector("header");
  if (!header) return;

  const nav = document.createElement("nav");
  nav.className = "page-tabs";
  nav.setAttribute("aria-label", "Settings, Solar and Help");

  OCCASIONAL_PAGES.forEach(page => {
    const isCurrent = page.file === here;
    // The current page is a span, not a self-referential link: tapping
    // the tab you are already on and watching the page reload is a small
    // but real annoyance.
    const el = document.createElement(isCurrent ? "span" : "a");
    if (!isCurrent) el.href = page.file;
    el.className = "page-tab" + (isCurrent ? " is-current" : "");
    if (isCurrent) el.setAttribute("aria-current", "page");
    el.textContent = page.label;
    nav.appendChild(el);
  });

  header.appendChild(nav);
})();

const state = {
  condition: "rain",
  rollback: 0,
  postcode: loadCurrentPostcode(),
  selected: loadSelectedForecasters(),
  conditionUnits: loadConditionUnits(),
  areaCode: "",
  lat: null,
  lon: null,
  actual: {
    status: "idle", // idle | loading | ready | error
    error: null,
    coordLabel: "",
    // Parallel arrays, oldest first, length 7: today-6 ... today
    dates: [],
    temperature_2m_max: [],
    temperature_2m_min: [],
    precipitation_sum: [],
    windspeed_10m_max: [],
    windgusts_10m_max: [],
    sunshine_duration: [],
    uv_index_max: [],
    cloudLow_mean: [],
    cloudMid_mean: [],
    cloudHigh_mean: [],
    pressure_mean: [],
    soilTemp_mean: [],
    dewPoint_mean: [],
    feelsLike_mean: [],
    // Raw hourly pressure (not day-aggregated) covering the past window
    // through "now" — kept only to compute the pressure trend arrow
    // (see pressureTrend()), which needs a real few-hours-ago comparison
    // point that a daily mean can't give.
    pressure_hourly_times: [],
    pressure_hourly_values: []
  },
  realSources: emptyRealSourcesState(),
  backfill: {
    status: "idle", // idle | loading | done | error
    error: null,
    samplesAdded: 0
  },
  history: {
    status: "idle", // idle | loading | ready | error
    error: null,
    dayCount: 0,
    areaMismatch: false // true when the collected file exists but is for a different postcode area
  },
  hourly: {
    status: "idle", // idle | loading | ready | error
    error: null,
    times: [], // ISO datetime strings, aligned across all arrays below
    temperature: [],
    precipitation: [],
    windSpeed: [],
    windGust: [],
    windDirection: [],
    pressure: [],
    soilTemperature: [],
    dewPoint: [],
    feelsLike: [],
    snowWater: [], // mm of water per hour from snow (blend, uncorrected)
    snowDepth: [], // mm of fresh snow per hour, at Cloude's own ratio
    rainOnly: [],  // mm of rain per hour, not counting snow
    uvIndex: [],
    cloudCoverLow: [],
    cloudCoverMid: [],
    cloudCoverHigh: [],
    sunriseByDate: {}, // "YYYY-MM-DD" -> ISO datetime
    sunsetByDate: {},
    uvMaxByDate: {} // "YYYY-MM-DD" -> that day's peak UV index
  },
  hourIndex: 0, // 0 = now; the hour slider's current position
  hourlyActive: false, // true while the hour slider is showing a specific hour rather than "Now"
  whatIf: null // Set of source ids for the Compare page's what-if merge; null until first initialised for the current condition
};

const postcode = document.getElementById("postcode");
const condition = document.getElementById("condition");
const rollback = document.getElementById("rollback");
const rollbackFromDate = document.getElementById("rollbackFromDate");
const rollbackToDate = document.getElementById("rollbackToDate");
const table = document.getElementById("forecastTable");
const conditionTitle = document.getElementById("conditionTitle");
const locationLabel = document.getElementById("locationLabel");
const actualLine = document.getElementById("actualLine");
const actualStatus = document.getElementById("actualStatus");
const realSourceStatus = document.getElementById("metOfficeStatus");
const backfillButton = document.getElementById("backfillButton");
const backfillStatus = document.getElementById("backfillStatus");
const accuracyMode = document.getElementById("accuracyMode");
const accuracyBody = document.getElementById("accuracyBody");
const historyStatus = document.getElementById("historyStatus");
const headlineGrid = document.getElementById("headlineGrid");
const headlineDateText = document.getElementById("headlineDateText");
const headlineDatePlace = document.getElementById("headlineDatePlace");
const headlineRefreshButton = document.getElementById("headlineRefreshButton");
if (headlineRefreshButton) {
  headlineRefreshButton.addEventListener("click", async () => {
    // Disabling for the duration is just belt-and-braces against a
    // rapid double-tap firing two overlapping forced fetches — the
    // existing "only one fetch at a time" queueing in loadLocationData
    // would already prevent them actually running concurrently, this
    // just stops the button itself inviting a second tap in the
    // meantime.
    headlineRefreshButton.disabled = true;
    try {
      await loadLocationData(true);
    } finally {
      headlineRefreshButton.disabled = false;
    }
  });
}
const headlineStatus = document.getElementById("headlineStatus");
const headlineStatusBlock = document.getElementById("headlineStatusBlock");
const headlineRetry = document.getElementById("headlineRetry");
const hourSlider = document.getElementById("hourSlider");
const hourLabel = document.getElementById("hourLabel");
const sheetBackdrop = document.getElementById("sheetBackdrop");
const sheet = document.getElementById("sheet");
const sheetClose = document.getElementById("sheetClose");
const sheetTitle = document.getElementById("sheetTitle");
const sheetRange = document.getElementById("sheetRange");
const sheetReadout = document.getElementById("sheetReadout");
const readoutTime = document.getElementById("readoutTime");
const readoutCycle = document.getElementById("readoutCycle");
const readoutValue = document.getElementById("readoutValue");
const sheetBody = document.getElementById("sheetBody");
const sheetFootnote = document.getElementById("sheetFootnote");
const placeChip = document.getElementById("placeChip");
const placeChipLabel = document.getElementById("placeChipLabel");
const placeMenu = document.getElementById("placeMenu");
const placeMenuList = document.getElementById("placeMenuList");
const placesList = document.getElementById("placesList");
const addCurrentPlaceButton = document.getElementById("addCurrentPlace");
const useMyLocationButton = document.getElementById("useMyLocation");
const geoStatus = document.getElementById("geoStatus");
const whatIfChecks = document.getElementById("whatIfSources");
const whatIfResult = document.getElementById("whatIfResult");

if (postcode) postcode.value = state.postcode;

const HOUR_RANGE_KEY = "forecast-compare:hourRange";
function loadHourRange() {
  try {
    const raw = localStorage.getItem(HOUR_RANGE_KEY);
    if (raw === "24" || raw === "48") return Number(raw);
  } catch {
    // fall through to default
  }
  return 48;
}

function formatValue(rawValue, conditionName, isDelta = false) {
  if (rawValue === null || rawValue === undefined || Number.isNaN(rawValue)) return "–";
  const value = convertForDisplay(rawValue, conditionName, isDelta);
  if (conditionName === "rain") {
    // Rain values are typically well under 1 unit — whole numbers would
    // read as "0" on most days, so this keeps decimal precision even
    // though everything else has been simplified to whole numbers.
    return conditionUnit("rain") === "imperial" ? value.toFixed(2) : value.toFixed(1);
  }
  if (conditionName === "pressure" && !isDelta) {
    // inHg values sit around 29.9 — rounding to a whole number would
    // erase basically all of the useful precision.
    return conditionUnit("pressure") === "imperial" ? value.toFixed(2) : Math.round(value).toString();
  }
  if (isDelta) {
    // Deltas and accuracy errors are often small numbers near zero —
    // rounding to whole units would hide the precision that makes an
    // accuracy score meaningful in the first place.
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
  return Math.round(value).toString();
}

// ---- Target date helpers ----

// ---- Snow (Dec 2026) ----
// Open-Meteo gives each forecaster's snowfall in cm using one fixed
// ratio for every snowfall: 7 cm of snow = 10 mm of water. Real snow
// isn't like that: wet snow near 0 °C is dense, cold dry snow is
// fluffy. So Cloude turns Open-Meteo's figure back into water and works
// out its own depth from the temperature at the time it falls. These
// are rule-of-thumb ratios (cm of snow per cm of water), interpolated
// in between: about 6:1 just above freezing, 7:1 at 0 °C (Open-Meteo's
// own figure), 10:1 around -2 to -3 °C, up to 20:1 in very cold, dry
// air. Still an estimate, never corrected (there's no reliable snow
// record to learn from, and rain gauges don't measure snow properly).
//
// Snow is shown in the SAME unit as rain (mm or in), as asked, and the
// rain figure on a snowy day is rain only — never the melted snow too,
// which would count the same precipitation twice. Nothing here alerts
// or nags: the rain box simply turns into a snow box when snow is due.
const SNOW_RATIO_POINTS = [[-15, 20], [-10, 16], [-5, 12], [-2, 9], [0, 7], [1, 6]];
const SNOW_DAY_MIN_MM = 5;   // a day needs ~0.5 cm of snow for the box to turn to snow
const SNOW_HOUR_MIN_MM = 1;  // an hour needs ~1 mm of snow to count as a snowy hour
const RAIN_AFTER_SNOW_MIN_MM = 0.1;

function snowRatioFor(tempC) {
  const t = Number.isFinite(tempC) ? tempC : 0;
  const pts = SNOW_RATIO_POINTS;
  if (t <= pts[0][0]) return pts[0][1];
  if (t >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  for (let i = 1; i < pts.length; i++) {
    if (t <= pts[i][0]) {
      const [t0, r0] = pts[i - 1], [t1, r1] = pts[i];
      return r0 + (r1 - r0) * (t - t0) / (t1 - t0);
    }
  }
  return 7;
}
// Open-Meteo snowfall (cm, at its fixed 7:1) -> mm of water.
function snowWaterFromOpenMeteoCm(cm) {
  return cm === null || cm === undefined ? null : cm * 10 / 7;
}
// mm of water -> mm of fresh snow, at Cloude's own temperature ratio.
function snowDepthFromWater(waterMm, tempC) {
  return waterMm === null || waterMm === undefined ? null : waterMm * snowRatioFor(tempC);
}
// Snow depth (mm) in the rain unit: whole mm once it's 10 mm or more,
// inches to one decimal place.
function formatSnow(depthMm) {
  if (depthMm === null || depthMm === undefined || Number.isNaN(depthMm)) return "–";
  if (conditionUnit("rain") === "imperial") return (depthMm / 25.4).toFixed(1);
  return depthMm >= 10 ? String(Math.round(depthMm)) : depthMm.toFixed(1);
}
// One day's snow from an hourly series (water mm per hour, rain-only mm
// per hour, temperature per hour): depth and water totals, and whether
// rain falls after the last snowy hour ("then rain") or not ("and rain").
function snowSummaryFromHours(waterHours, rainOnlyHours, tempHours) {
  let depth = 0, water = 0, lastSnow = -1, rainAfter = 0, rainTotal = 0, any = false;
  waterHours.forEach((w, i) => {
    if (w === null || w === undefined) return;
    any = true;
    water += w;
    const d = snowDepthFromWater(w, tempHours[i]);
    depth += d;
    if (d >= SNOW_HOUR_MIN_MM) lastSnow = i;
  });
  rainOnlyHours.forEach((r, i) => {
    if (!r) return;
    rainTotal += r;
    if (i > lastSnow) rainAfter += r;
  });
  if (!any) return null;
  return { depth, water, rain: rainTotal, thenRain: lastSnow >= 0 && rainAfter >= RAIN_AFTER_SNOW_MIN_MM && rainAfter >= rainTotal / 2 };
}

function todayAtMidnight() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function targetDateForRollback(rollbackDays) {
  return addDays(todayAtMidnight(), -rollbackDays);
}

function formatDateShort(date) {
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function formatDateLong(date) {
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short"
  });
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

// A stalled network request never resolves or rejects on its own, and
// plain fetch() has no built-in time limit — left unbounded, one genuinely
// stuck request (flaky wifi/cellular handoff, iOS pausing a backgrounded
// PWA's connections, etc.) can hang an entire load indefinitely, freezing
// the headline and leaving the guard in loadLocationData() with nothing
// to ever clear it. Every fetch in this file goes through this wrapper so
// a stall fails cleanly within a bounded time instead — that's what lets
// the existing per-source error handling, and the Retry button, actually
// do their job.
const DEFAULT_FETCH_TIMEOUT_MS = 20000;

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("Timed out — check your connection and try again");
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

// ---- Open-Meteo concurrency gate + 429 backoff ----
//
// Added after real rate-limiting was confirmed in practice — the map's
// weather grid AND its terrain elevation batches both came back 429 in
// the same session. Open-Meteo's own published limit is generous
// (600/minute), but a single Cloude page load already fires a lot at
// once by design: nine independent forecast sources on the front page
// (each fetched separately so its own FFV correction can be tracked),
// plus Actual, plus the hourly blend — all roughly simultaneously — and
// the map page adds its own weather grid plus, when terrain loads,
// another 7-16 sequential elevation requests on top. None of that is
// wasteful individually, but bursting it all at once (especially on a
// mobile connection, where a carrier's shared NAT'd IP means Cloude
// isn't necessarily the only thing consuming that limit) is a realistic
// way to trip it. This doesn't reduce how much Cloude fetches — it
// paces WHEN each request actually goes out, and retries a genuine 429
// with backoff instead of surfacing it as a hard failure straight away.
//
// The cap was originally 4, which turned out to be too conservative:
// Open-Meteo's own documented limit (600/min) has no problem with a
// burst of ~19 requests, so capping that hard down to 4-at-a-time just
// forced them into 5 sequential waves — adding real wall-clock delay of
// its own on top of whatever the actual rate-limiting cause is, without
// good evidence it was helping. Raised to 8: still meaningfully gentler
// than firing all 19 simultaneously, without serialising a load that
// Open-Meteo's own stated policy says should be fine in one burst.
//
// If 429s are still persistent even at this pace, that points away from
// "Cloude's own burst pattern" and toward something outside this code's
// control — a shared/congested IP (mobile carrier NAT), or a temporary
// block from Open-Meteo's own abuse detection after a lot of testing in
// a short window — neither of which more retry logic here can fix.
//
// Every Open-Meteo call site (this file, map.js, map-strip.js, solar.js)
// goes through fetchOpenMeteo instead of calling fetchWithTimeout
// directly. Non-Open-Meteo calls (postcodes.io, Nominatim) are
// deliberately NOT routed through this gate — they're occasional
// single lookups, not the bursty multi-source pattern this exists for.
const OPEN_METEO_MAX_CONCURRENT = 8;
let openMeteoActive = 0;
const openMeteoQueue = [];

function openMeteoAcquire() {
  if (openMeteoActive < OPEN_METEO_MAX_CONCURRENT) {
    openMeteoActive++;
    return Promise.resolve();
  }
  return new Promise(resolve => openMeteoQueue.push(resolve)).then(() => { openMeteoActive++; });
}

function openMeteoRelease() {
  openMeteoActive--;
  const next = openMeteoQueue.shift();
  if (next) next();
}

// Open-Meteo doesn't just return a bare status on a refusal — the body
// is JSON with a "reason" field naming the actual cause, e.g. which of
// the minutely/hourly/daily limits was hit, or that a parameter was
// invalid. That string is the single most useful piece of diagnostic
// information available here, and it was being thrown away: every
// failure surfaced as just "rate limited", which says a 429 happened
// but not WHY, and the three limits have completely different
// implications (a minutely limit clears in seconds; a daily one means
// waiting until UTC midnight).
//
// Stashed here rather than threaded through every caller's own error
// handling — the call sites all just check res.ok and throw their own
// message, and rewriting all of them to carry a reason through would be
// a much larger change than the diagnosis warrants.
let lastOpenMeteoErrorReason = null;

function openMeteoErrorSuffix() {
  return lastOpenMeteoErrorReason ? ` — Open-Meteo says: ${lastOpenMeteoErrorReason}` : "";
}

async function fetchOpenMeteo(url, options = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
  await openMeteoAcquire();
  try {
    const maxAttempts = 3; // one real attempt + up to two backed-off retries
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const res = await fetchWithTimeout(url, options, timeoutMs);

      if (!res.ok) {
        // Read from a clone so the caller can still consume the real
        // response body itself — reading it here would otherwise leave
        // them with an already-used stream.
        try {
          const body = await res.clone().json();
          if (body && body.reason) lastOpenMeteoErrorReason = String(body.reason);
        } catch {
          // Not JSON, or unreadable — leave whatever reason was last
          // captured rather than clearing it to null, since a previous
          // real reason is more useful than nothing.
        }
      } else {
        lastOpenMeteoErrorReason = null; // a success means whatever went wrong before is over
      }

      if (res.status !== 429 || attempt === maxAttempts - 1) return res;
      // Respects the server's own Retry-After when it sends one, rather
      // than guessing — falls back to a short exponential backoff
      // (1s, then 2s) when it doesn't.
      const retryAfter = parseFloat(res.headers.get("Retry-After"));
      const waitMs = Number.isFinite(retryAfter) ? retryAfter * 1000 : 1000 * Math.pow(2, attempt);
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  } finally {
    openMeteoRelease();
  }
}

// ---- Actual weather fetching ----

// Reverse of geocodePostcode: given the device's raw coordinates (from
// navigator.geolocation), finds the nearest real postcode via postcodes.io's
// reverse-lookup endpoint. Everything else in the app (FFV storage, saved
// places, the area-code label) is keyed on a postcode string, so this just
// feeds a postcode into the existing switchToPostcode() flow rather than
// needing a separate lat/lon-based code path.
async function reverseGeocodeCoords(lat, lon) {
  const url = `https://api.postcodes.io/postcodes?lon=${lon}&lat=${lat}&limit=1`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error("Could not look up a postcode for your location");
  const data = await res.json();
  const nearest = data.result?.[0]?.postcode;
  if (!nearest) throw new Error("No postcode found near your location");
  return nearest;
}

async function geocodePostcode(pc) {
  // Location is resolved from the postcode's outward code (area-level,
  // not the exact address) via postcodes.io's outcode lookup. Was the
  // first 3 characters regardless, which silently swapped every
  // 4-character outward code for a different area - see outwardCodeOf.
  const areaCode = outwardCodeOf(pc) || pc.replace(/\s+/g, "").toUpperCase();
  const res = await fetchWithTimeout(GEOCODE_URL + encodeURIComponent(areaCode));
  if (!res.ok) throw new Error(`Area code "${areaCode}" not found`);
  const data = await res.json();
  if (!data.result) throw new Error(`Area code "${areaCode}" not found`);
  const district = Array.isArray(data.result.admin_district)
    ? data.result.admin_district[0]
    : data.result.admin_district;
  return {
    lat: data.result.latitude,
    lon: data.result.longitude,
    label: district || areaCode,
    areaCode
  };
}

// A UK postcode or outward code (e.g. "TA6" or "TA6 1AB") — deliberately
// permissive rather than a strict full-postcode pattern, since a bare
// outcode is valid input on its own. Anything that doesn't match this
// shape is treated as a place name instead.
function looksLikePostcode(input) {
  // The inward part is optional, and so are its two letters - so a
  // postcode sector ("SA62 3", "SA623") counts too.
  return /^[A-Z]{1,2}\d[A-Z\d]?(\s*\d([A-Z]{2})?)?$/i.test(input.trim());
}

// Thrown instead of a plain Error when a plain place name genuinely
// matches more than one distinct UK place (Gillingham in Kent vs
// Dorset; Newport in Wales vs the Isle of Wight; Richmond in London vs
// North Yorkshire — there are plenty). Carries the candidates so the
// caller can offer a picker rather than just failing or silently
// guessing — silently guessing is exactly what caused the Taunton/
// Massachusetts mix-up this replaces.
class AmbiguousLocationError extends Error {
  constructor(candidates) {
    super("More than one UK place matches that name");
    this.name = "AmbiguousLocationError";
    this.candidates = candidates;
  }
}

// Straight-line distance in km — good enough to tell "basically the same
// result reported twice" (a duplicate DB entry, a nearby hamlet with the
// same name as its parish) apart from two genuinely different towns,
// without needing a full geodesic library for what's just a threshold
// check.
function distanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Collapses candidates within 15km of one another (comfortably wider
// than the weather models' own ~10-25km grid, so two "duplicates" this
// close couldn't produce a meaningfully different forecast anyway) down
// to the first, so a genuine single place that happens to appear twice
// in the geocoder's own database doesn't trigger a pointless picker.
function distinctPlaces(candidates) {
  const kept = [];
  candidates.forEach(c => {
    if (!kept.some(k => distanceKm(k.latitude, k.longitude, c.latitude, c.longitude) < 15)) {
      kept.push(c);
    }
  });
  return kept;
}

// Resolves EITHER a UK postcode/outcode (via postcodes.io, as above) OR a
// plain place name (via Open-Meteo's own free geocoding search) to the
// same {lat, lon, label, areaCode} shape either way. Everything
// downstream — FFV storage, eligibility, saved places, the daily
// collector's history.json match — treats areaCode as an opaque
// per-location key, not specifically a postcode, so a place name slots
// into the exact same machinery without any of it needing to change.
//
// This doesn't cost any real accuracy: the app already only used a
// postcode's first 3 characters (a whole area, not a precise address),
// and the actual ceiling on precision is the weather models' own grid —
// 10-25km for Met Office/ECMWF — which swallows the difference between a
// postcode-area centre point and a place name's centre point regardless.
// "51.130,-2.990" — a pair of plain decimal coordinates. Only the map
// page produces these, when a spot is adopted by dragging rather than
// named. Deliberately narrow: it requires a decimal point in the
// latitude, so it can never swallow a real place name, and it is checked
// BEFORE the postcode test because a postcode can never contain a comma.
function looksLikeCoordinates(input) {
  return /^-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(input.trim());
}

// Best-effort "what's this point actually called" for a dropped map
// pin — nearest village/town/suburb, in that order, since a village
// name is more useful than "the town 8 miles away" when both are
// technically valid containing places. Returns null rather than
// throwing on anything short of success (no result, offshore, a slow
// or failed request) — the caller already has a perfectly honest plain
// coordinate label to fall back to, so this only ever makes that label
// nicer, never blocks on it.
async function reverseGeocodeLabel(lat, lon) {
  try {
    const params = new URLSearchParams({
      format: "jsonv2",
      lat: String(lat),
      lon: String(lon),
      addressdetails: "1",
      zoom: "14"
    });
    const res = await fetchWithTimeout(`${REVERSE_GEOCODE_URL}?${params.toString()}`, {}, 8000);
    if (!res.ok) return null;
    const data = await res.json();
    const addr = data.address || {};
    return addr.village || addr.town || addr.suburb || addr.hamlet || addr.city || null;
  } catch {
    return null; // offline, timed out, or genuinely nothing there (open water) — the plain lat/lon label covers all three honestly
  }
}

async function resolveLocation(input) {
  const trimmed = input.trim();
  if (!trimmed) throw new Error("Enter a postcode or place name");

  if (looksLikeCoordinates(trimmed)) {
    const [lat, lon] = trimmed.split(",").map(part => parseFloat(part));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error("Those coordinates didn't make sense");
    }
    // Rounded to ~11km, matching what a place-name lookup already does
    // for its own areaCode — so a spot adopted from the map shares its
    // learned FFV history with any other location that rounds to the
    // same cell, rather than starting from nothing every time the map is
    // dragged a few hundred metres.
    const areaCode = `${lat.toFixed(1)},${lon.toFixed(1)}`;
    // One extra network call on a path that already has one — but this
    // runs alongside loadLocationData()'s own fetches (the caller
    // re-renders the place chip the moment this resolves, without
    // waiting for the weather itself), so it costs no extra time the
    // person actually notices. Falls back to the plain coordinates
    // exactly as before if nothing comes back — still true at sea,
    // offline, or if Nominatim itself is ever unreachable.
    const place = await reverseGeocodeLabel(lat, lon);
    return {
      lat,
      lon,
      label: place || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      areaCode
    };
  }

  if (looksLikePostcode(trimmed)) {
    return geocodePostcode(trimmed);
  }

  // A comma-qualified input (from a disambiguation pick below, or
  // someone typing "Gillingham, Kent" themselves) is matched entirely on
  // this app's OWN side, against every admin field a candidate has —
  // deliberately NOT sent to Open-Meteo's own qualifier syntax, since
  // that only ever matches at the admin1 level, and Open-Meteo's own
  // documented example shows a UK admin1 is just "England" — far too
  // coarse to tell two same-named English towns apart. Always querying
  // by the base name and filtering locally means "Kent" or "Dorset"
  // actually works, regardless of which admin level GeoNames happens to
  // file a UK county under.
  const commaIndex = trimmed.indexOf(",");
  const baseName = commaIndex === -1 ? trimmed : trimmed.slice(0, commaIndex).trim();
  const qualifier = commaIndex === -1 ? null : trimmed.slice(commaIndex + 1).trim().toLowerCase();
  if (!baseName) throw new Error("Enter a postcode or place name");

  // countryCode=GB matters more than it looks: plenty of British place
  // names are shared with towns elsewhere in the world (Taunton,
  // Massachusetts; Richmond, Virginia; Cambridge, Ontario — the list is
  // long), and without this the geocoder has no way to prefer the UK
  // match over a bigger, more "relevant" same-named place abroad. This
  // app has no use for a non-UK result anywhere else in it (postcodes,
  // Met Office, mph-first units), so scoping the search here is a
  // straightforward, safe fix rather than a trade-off.
  //
  // count is higher than 1 specifically to catch ambiguity — a name
  // shared by more than one distinct UK town (see AmbiguousLocationError
  // above) needs to be told apart, not silently resolved to whichever
  // one the geocoder's own relevance ranking happens to prefer.
  const res = await fetchWithTimeout(`${PLACE_GEOCODE_URL}?name=${encodeURIComponent(baseName)}&count=8&language=en&format=json&countryCode=GB`);
  if (!res.ok) throw new Error(`"${baseName}" not found`);
  const data = await res.json();
  let results = data.results || [];
  if (!results.length) throw new Error(`"${baseName}" not found in the UK`);

  if (qualifier) {
    // Checked both ways (field contains qualifier, or qualifier contains
    // field) since admin field wording can be slightly more or less
    // specific than what got stored — "Kent" matching a field of exactly
    // "Kent", and a qualifier of "Kent, South East England" still
    // matching a field of just "Kent", both need to succeed.
    const filtered = results.filter(r =>
      [r.admin1, r.admin2, r.admin3, r.country].some(field => {
        if (!field) return false;
        const lower = field.toLowerCase();
        return lower.includes(qualifier) || qualifier.includes(lower);
      })
    );
    // If nothing matched (a renamed county, wording drift), fall through
    // to the full unfiltered list below rather than failing outright —
    // the ambiguity check further down will still catch it if more than
    // one distinct place remains genuinely unresolved.
    if (filtered.length) results = filtered;
  } else {
    const distinct = distinctPlaces(results);
    if (distinct.length > 1) throw new AmbiguousLocationError(distinct);
  }

  const match = results[0];

  // Deliberately just name + county (admin2) — admin1/country ("England,
  // United Kingdom") add nothing for a UK-only app and were overflowing
  // tight spots like the tide row on the front page. The disambiguation
  // picker above still shows the fuller [name, admin2, admin1, country]
  // form, since that context genuinely needs it to tell places apart.
  const label = [...new Set([match.name, match.admin2].filter(Boolean))].join(", ");
  // A place name has no natural short "area code" the way a postcode
  // does — coordinates rounded to ~11km (matching the weather models'
  // own resolution, so anything finer would be false precision anyway)
  // make a stable, storage-safe key for the same place typed again later.
  const areaCode = `${match.latitude.toFixed(1)},${match.longitude.toFixed(1)}`;

  return { lat: match.latitude, lon: match.longitude, label, areaCode };
}

// Groups an hourly series into per-day aggregates (max/min/sum/mean), in
// the same oldest-first order as a matching daily array. Used both for the
// live 7-day windows and the year-long Met Office backfill.
function aggregateHourlyByDay(hourlyTimes, values, dayCount, mode) {
  const buckets = Array.from({ length: dayCount }, () => []);
  hourlyTimes.forEach((t, i) => {
    const dayIndex = Math.floor(i / 24);
    const v = values[i];
    if (dayIndex < dayCount && v !== null && v !== undefined) {
      buckets[dayIndex].push(v);
    }
  });
  return buckets.map(vals => {
    if (!vals.length) return null;
    switch (mode) {
      case "max": return Math.max(...vals);
      case "min": return Math.min(...vals);
      case "sum": return vals.reduce((a, b) => a + b, 0);
      case "mean":
      default:
        return vals.reduce((a, b) => a + b, 0) / vals.length;
    }
  });
}

function averageCloudByDay(hourlyTimes, hourlyCloud, dayCount) {
  return aggregateHourlyByDay(hourlyTimes, hourlyCloud, dayCount, "mean");
}

// Real WMO definition, the same one Open-Meteo's own daily
// sunshine_duration field is built from: an hour counts as "sunshine"
// when Direct Normal Irradiance exceeds 120 W/m². Needed here for the
// same reason collect-weather.js has its own copy of this exact logic —
// the previous-runs endpoint (used for both the live per-visit fetch
// below and the one-off year backfill further down) has no
// sunshine_duration field of its own, only the raw DNI it would have
// been calculated from. Not shared as an import: this is a plain
// multi-page static site with no build step, so small duplicated
// helpers like this are the established pattern here rather than a
// shared module.
const SUNSHINE_DNI_THRESHOLD_WM2 = 120;
function sunshineHoursByDay(hourlyTimes, hourlyDni, dayCount) {
  const buckets = Array.from({ length: dayCount }, () => ({ lit: 0, seen: false }));
  hourlyTimes.forEach((t, i) => {
    const dayIndex = Math.floor(i / 24);
    const v = hourlyDni[i];
    if (dayIndex >= dayCount || v === null || v === undefined) return;
    buckets[dayIndex].seen = true;
    if (v > SUNSHINE_DNI_THRESHOLD_WM2) buckets[dayIndex].lit += 1;
  });
  // null (not zero) for a day with no DNI reading at all — matches how
  // every other aggregator here distinguishes "genuinely zero" from
  // "no data", which matters downstream: threeDayMean and the FFV
  // sample recorder both skip null rather than treating it as a real
  // zero-hour day.
  return buckets.map(b => (b.seen ? b.lit : null));
}

// Direction can't be averaged (0° and 360° are the same direction but
// average to a meaningless 180°), so this reports the direction AT the
// hour the day's peak wind speed occurred, paired with it rather than
// blended across the day.
function directionAtPeakHour(hourlyTimes, speedValues, directionValues, dayCount) {
  const buckets = Array.from({ length: dayCount }, () => []);
  hourlyTimes.forEach((t, i) => {
    const dayIndex = Math.floor(i / 24);
    if (dayIndex < dayCount && speedValues[i] !== null && speedValues[i] !== undefined) {
      buckets[dayIndex].push({ speed: speedValues[i], direction: directionValues[i] });
    }
  });
  return buckets.map(entries => {
    if (!entries.length) return null;
    // Prefer the day's genuine peak-speed hour, but if THAT specific
    // hour's direction field happens to be missing — seen in practice on
    // "today" specifically, where the model's direction field for the
    // most recent hour(s) can lag slightly behind its own speed field
    // and fill in a little later — fall back to the next-highest-speed
    // hour that actually has one, rather than giving up on direction for
    // the whole day just because its single busiest hour hasn't got a
    // reading yet. This is exactly why the wind arrow could sit missing
    // at "Now" and then appear later with no other change: the peak
    // hour's direction backfilled upstream in the meantime.
    const withDirection = entries
      .filter(e => e.direction !== null && e.direction !== undefined)
      .sort((a, b) => b.speed - a.speed);
    return withDirection.length ? withDirection[0].direction : null;
  });
}

const COMPASS_POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
function compassLabel(degrees) {
  if (degrees === null || degrees === undefined) return null;
  const index = Math.round(degrees / 22.5) % 16;
  return COMPASS_POINTS[index];
}

// Meteorological wind direction is the direction the wind blows FROM.
// The arrow instead points where it's blowing TO (downwind) — more
// directly useful for "which way will this push me," given the app's
// watersports use case — so it's rotated 180° from the raw reading.
function windArrowRotation(degrees) {
  if (degrees === null || degrees === undefined) return null;
  return (degrees + 180) % 360;
}

async function fetchActualWeather(lat, lon) {
  const gen = loadLocationGeneration;
  state.actual.status = "loading";
  state.actual.error = null;
  renderActualStatus();

  try {
    const params = new URLSearchParams({
      latitude: lat,
      longitude: lon,
      daily: [
        "temperature_2m_max",
        "temperature_2m_min",
        "precipitation_sum",
        "windspeed_10m_max",
        "windgusts_10m_max",
        "sunshine_duration",
        "uv_index_max"
      ].join(","),
      hourly: "cloudcover_low,cloudcover_mid,cloudcover_high,pressure_msl,soil_temperature_0cm,dewpoint_2m,apparent_temperature",
      past_days: MAX_ROLLBACK,
      forecast_days: 1,
      wind_speed_unit: "mph",
      timezone: "auto"
    });

    const res = await fetchOpenMeteo(`${WEATHER_URL}?${params.toString()}`);
    if (!res.ok) throw new Error("Weather lookup failed");
    const data = await res.json();
    if (loadSupersededSince(gen)) return;

    const dayCount = data.daily.time.length; // MAX_ROLLBACK + 1, oldest first

    state.actual.dates = data.daily.time;
    state.actual.temperature_2m_max = data.daily.temperature_2m_max;
    state.actual.temperature_2m_min = data.daily.temperature_2m_min;
    state.actual.precipitation_sum = data.daily.precipitation_sum;
    state.actual.windspeed_10m_max = data.daily.windspeed_10m_max;
    state.actual.windgusts_10m_max = data.daily.windgusts_10m_max;
    state.actual.sunshine_duration = data.daily.sunshine_duration;
    state.actual.uv_index_max = data.daily.uv_index_max;
    state.actual.pressure_hourly_times = data.hourly.time;
    state.actual.pressure_hourly_values = data.hourly.pressure_msl;
    state.actual.cloudLow_mean = averageCloudByDay(
      data.hourly.time,
      data.hourly.cloudcover_low,
      dayCount
    );
    state.actual.cloudMid_mean = averageCloudByDay(
      data.hourly.time,
      data.hourly.cloudcover_mid,
      dayCount
    );
    state.actual.cloudHigh_mean = averageCloudByDay(
      data.hourly.time,
      data.hourly.cloudcover_high,
      dayCount
    );
    state.actual.pressure_mean = aggregateHourlyByDay(
      data.hourly.time,
      data.hourly.pressure_msl,
      dayCount,
      "mean"
    );
    state.actual.soilTemp_mean = aggregateHourlyByDay(
      data.hourly.time,
      data.hourly.soil_temperature_0cm,
      dayCount,
      "mean"
    );
    state.actual.dewPoint_mean = aggregateHourlyByDay(
      data.hourly.time,
      data.hourly.dewpoint_2m,
      dayCount,
      "mean"
    );
    state.actual.feelsLike_mean = aggregateHourlyByDay(
      data.hourly.time,
      data.hourly.apparent_temperature,
      dayCount,
      "mean"
    );
    state.actual.status = "ready";
  } catch (err) {
    if (loadSupersededSince(gen)) return;
    state.actual.status = "error";
    state.actual.error = err.message || "Could not load actual weather";
  }

  renderActualStatus();
  renderTable();
}

// Live real data for the same rolling window as Actual (extended into
// the future too) — one lead-time series (previous_day1..7) per
// condition, all sharing the same valid-time axis as state.actual, so
// the same rollback index works for both. Called once per REAL_SOURCES
// entry, in parallel, from loadLocationData.
// Per-day snow for one forecaster from its hourly snowfall (cm, Open-
// Meteo's fixed ratio), total precipitation (mm, includes the snow's
// water) and temperature. A model that doesn't send snowfall gives
// nulls throughout, which simply means "no snow figure from this one".
function snowByDay(snowCm, precip, temps, dayCount) {
  const snowWater = [], snowDepth = [], snowThenRain = [];
  for (let day = 0; day < dayCount; day++) {
    const from = day * 24, to = from + 24;
    if (!Array.isArray(snowCm)) { snowWater.push(null); snowDepth.push(null); snowThenRain.push(false); continue; }
    const water = snowCm.slice(from, to).map(snowWaterFromOpenMeteoCm);
    const rainOnly = (precip || []).slice(from, to).map((p, i) => p === null || p === undefined ? null : Math.max(0, p - (water[i] ?? 0)));
    const summary = snowSummaryFromHours(water, rainOnly, (temps || []).slice(from, to));
    snowWater.push(summary ? summary.water : null);
    snowDepth.push(summary ? summary.depth : null);
    snowThenRain.push(summary ? summary.thenRain : false);
  }
  return { snowWater, snowDepth, snowThenRain };
}

async function fetchRealSourceLive(sourceId, model, lat, lon) {
  const gen = loadLocationGeneration;
  const slot = state.realSources[sourceId];
  slot.status = "loading";
  slot.error = null;
  renderRealSourceStatus();

  try {
    const hourlyVars = [];
    for (let d = 1; d <= 7; d++) {
      hourlyVars.push(
        `temperature_2m_previous_day${d}`,
        `precipitation_previous_day${d}`,
        `wind_speed_10m_previous_day${d}`,
        `wind_direction_10m_previous_day${d}`,
        `wind_gusts_10m_previous_day${d}`,
        `cloud_cover_low_previous_day${d}`,
        `cloud_cover_mid_previous_day${d}`,
        `cloud_cover_high_previous_day${d}`,
        `pressure_msl_previous_day${d}`,
        `soil_temperature_0cm_previous_day${d}`,
        `dewpoint_2m_previous_day${d}`,
        `apparent_temperature_previous_day${d}`,
        `direct_normal_irradiance_previous_day${d}`,
        `snowfall_previous_day${d}`
      );
    }

    const params = new URLSearchParams({
      latitude: lat,
      longitude: lon,
      hourly: hourlyVars.join(","),
      past_days: MAX_ROLLBACK,
      forecast_days: MAX_FUTURE + 1,
      models: model,
      wind_speed_unit: "mph",
      timezone: "auto"
    });

    const res = await fetchOpenMeteo(`${PREVIOUS_RUNS_URL}?${params.toString()}`);
    if (!res.ok) throw new Error("Data lookup failed");
    const data = await res.json();
    if (loadSupersededSince(gen)) return;

    const hourlyTimes = data.hourly.time;
    const dayCount = Math.floor(hourlyTimes.length / 24);
    const byLeadDay = emptyLeadDayData();

    for (let d = 1; d <= 7; d++) {
      const tempMax = aggregateHourlyByDay(hourlyTimes, data.hourly[`temperature_2m_previous_day${d}`], dayCount, "max");
      const tempMin = aggregateHourlyByDay(hourlyTimes, data.hourly[`temperature_2m_previous_day${d}`], dayCount, "min");
      const windSpeedHourly = data.hourly[`wind_speed_10m_previous_day${d}`];
      byLeadDay[d] = {
        tempMax,
        tempMin,
        tempAvg: tempMax.map((max, i) => (max !== null && tempMin[i] !== null) ? (max + tempMin[i]) / 2 : null),
        precip: aggregateHourlyByDay(hourlyTimes, data.hourly[`precipitation_previous_day${d}`], dayCount, "sum"),
        wind: aggregateHourlyByDay(hourlyTimes, windSpeedHourly, dayCount, "max"),
        windGust: aggregateHourlyByDay(hourlyTimes, data.hourly[`wind_gusts_10m_previous_day${d}`], dayCount, "max"),
        windDirection: directionAtPeakHour(hourlyTimes, windSpeedHourly, data.hourly[`wind_direction_10m_previous_day${d}`], dayCount),
        cloudLow: aggregateHourlyByDay(hourlyTimes, data.hourly[`cloud_cover_low_previous_day${d}`], dayCount, "mean"),
        cloudMid: aggregateHourlyByDay(hourlyTimes, data.hourly[`cloud_cover_mid_previous_day${d}`], dayCount, "mean"),
        cloudHigh: aggregateHourlyByDay(hourlyTimes, data.hourly[`cloud_cover_high_previous_day${d}`], dayCount, "mean"),
        pressure: aggregateHourlyByDay(hourlyTimes, data.hourly[`pressure_msl_previous_day${d}`], dayCount, "mean"),
        soilTemp: aggregateHourlyByDay(hourlyTimes, data.hourly[`soil_temperature_0cm_previous_day${d}`], dayCount, "mean"),
        dewPoint: aggregateHourlyByDay(hourlyTimes, data.hourly[`dewpoint_2m_previous_day${d}`], dayCount, "mean"),
        feelsLike: aggregateHourlyByDay(hourlyTimes, data.hourly[`apparent_temperature_previous_day${d}`], dayCount, "mean"),
        sunshine: sunshineHoursByDay(hourlyTimes, data.hourly[`direct_normal_irradiance_previous_day${d}`], dayCount),
        ...snowByDay(data.hourly[`snowfall_previous_day${d}`], data.hourly[`precipitation_previous_day${d}`], data.hourly[`temperature_2m_previous_day${d}`], dayCount)
      };
    }

    // One date label per day-bucket, taken straight from the hourly
    // timeline already being fetched — not a separate `daily` field,
    // which was never requested in the params above and so was always
    // missing from the response. That left `dates` permanently empty,
    // which in turn made every live real-source lookup (today's figures,
    // wind direction, the Compare table's Raw column) fail its bounds
    // check and silently fall back to the placeholder formula — for
    // every date, not just today. This is the actual fix for the
    // frozen/placeholder headline, separate from the render-timing
    // change made previously.
    slot.dates = Array.from({ length: dayCount }, (_, i) => isoDate(new Date(hourlyTimes[i * 24])));
    slot.byLeadDay = byLeadDay;
    slot.status = "ready";
  } catch (err) {
    if (loadSupersededSince(gen)) return;
    slot.status = "error";
    slot.error = err.message || "Could not load data";
  }

  renderRealSourceStatus();
  renderTable();
}

// ---- Met Office Spot: the Met Office's own site forecast (Nov 2026) ----
// Weather DataHub's "Site Specific – Global Spot" service: the Met
// Office's own post-processed forecast for the nearest of its forecast
// sites, as opposed to the raw global model ("metoffice") that comes via
// Open-Meteo. A genuinely separate opinion: it blends the Met Office's
// models (UKV included) and applies their own corrections.
//
// Each person uses their own free key (Settings), 360 calls a day. Two
// calls per refresh (hourly for 48h, three-hourly for 7 days), cached for
// an hour per place, so ordinary use stays far inside that. Their API
// allows direct browser calls, so no relay is needed.
//
// No past forecasts are available from the Met Office, so Cloude keeps
// its own record (the "archive"): every refresh stores what this
// forecast says for each of the next six days, per postcode area. That
// record becomes the same lead-day shape the Open-Meteo sources have, so
// Compare, fudge factors, accuracy and the 14-day wait all work on it
// unchanged. The record only grows on days the app is opened for that
// place.
// (Constants for this section live next to REAL_SOURCES, so code that
// runs while the page is still loading can use them.)

function loadMoSpotKey() {
  try { return (localStorage.getItem(MO_SPOT_KEY_STORAGE) || "").trim(); } catch { return ""; }
}

function saveMoSpotKey(key) {
  try {
    if (key) localStorage.setItem(MO_SPOT_KEY_STORAGE, key.trim());
    else localStorage.removeItem(MO_SPOT_KEY_STORAGE);
  } catch {}
}

function moSpotArchiveKey(areaCode) {
  return `forecast-compare:moSpotArchive:${areaCode}`;
}

function loadMoSpotArchive(areaCode) {
  try {
    const raw = localStorage.getItem(moSpotArchiveKey(areaCode));
    const a = raw ? JSON.parse(raw) : {};
    return { issued: a.issued || {}, scored: a.scored || {} };
  } catch {
    return { issued: {}, scored: {} };
  }
}

function saveMoSpotArchive(areaCode, archive) {
  try { localStorage.setItem(moSpotArchiveKey(areaCode), JSON.stringify(archive)); } catch {}
}

function addDaysIso(isoDay, n) {
  const d = new Date(`${isoDay}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

async function fetchMoSpotJson(kind, lat, lon, key) {
  const params = new URLSearchParams({ latitude: lat.toFixed(4), longitude: lon.toFixed(4), dataSource: "BD1" });
  const res = await fetchWithTimeout(`${MO_SPOT_URL}/${kind}?${params}`, {
    headers: { apikey: key, accept: "application/json" }
  }, 20000);
  if (res.status === 401 || res.status === 403) throw new Error("Met Office key not accepted — check it in Settings");
  if (res.status === 429) throw new Error("Met Office daily allowance used up — back tomorrow");
  if (!res.ok) throw new Error(`Met Office lookup failed (${res.status})`);
  const data = await res.json();
  return data?.features?.[0]?.properties?.timeSeries || [];
}

// Hourly series kept small: epoch ms plus the fields the blend uses,
// already in Cloude's units (mph, hPa).
function compactMoSpotHourly(series) {
  return series.map(h => ({
    t: Date.parse(h.time),
    p: h.totalPrecipAmount ?? null,
    T: h.screenTemperature ?? null,
    w: h.windSpeed10m != null ? h.windSpeed10m * MS_TO_MPH : null,
    g: h.windGustSpeed10m != null ? h.windGustSpeed10m * MS_TO_MPH : null,
    d: h.windDirectionFrom10m ?? null,
    pr: h.mslp != null ? h.mslp / 100 : null,
    fl: h.feelsLikeTemperature ?? null,
    dp: h.screenDewPointTemperature ?? null
  }));
}

// Daily summaries per local date from the three-hourly series, built the
// same way the Open-Meteo sources' daily figures are: rain total, wind
// peak, temperature max/min, pressure and feels-like means. A slot's time
// marks the END of its three hours, so it's bucketed by the period's
// middle. Only complete days (all eight periods) are kept.
function moSpotDailyFromThreeHourly(series) {
  const byDay = {};
  series.forEach(s => {
    const mid = new Date(Date.parse(s.time) - 90 * 60 * 1000);
    const day = isoDate(mid);
    (byDay[day] ??= []).push(s);
  });
  const out = {};
  Object.entries(byDay).forEach(([day, slots]) => {
    if (slots.length < 8) return;
    const nums = f => slots.map(f).filter(v => v !== null && v !== undefined && !Number.isNaN(v));
    const sum = a => a.reduce((x, y) => x + y, 0);
    const winds = slots.map(s => s.windSpeed10m);
    const peakIdx = winds.reduce((best, w, i) => (w != null && (best < 0 || w > winds[best]) ? i : best), -1);
    const tMax = nums(s => s.maxScreenAirTemp), tMin = nums(s => s.minScreenAirTemp);
    const precip = nums(s => s.totalPrecipAmount), pr = nums(s => s.mslp), fl = nums(s => s.feelsLikeTemp);
    const w = nums(s => s.windSpeed10m), g = nums(s => s.windGustSpeed10m ?? s.max10mWindGust);
    out[day] = {
      p: precip.length ? Math.round(sum(precip) * 100) / 100 : null,
      tx: tMax.length ? Math.max(...tMax) : null,
      tn: tMin.length ? Math.min(...tMin) : null,
      w: w.length ? Math.max(...w) * MS_TO_MPH : null,
      g: g.length ? Math.max(...g) * MS_TO_MPH : null,
      d: peakIdx >= 0 ? slots[peakIdx].windDirectionFrom10m ?? null : null,
      pr: pr.length ? sum(pr) / pr.length / 100 : null,
      fl: fl.length ? sum(fl) / fl.length : null
    };
  });
  return out;
}

// Turns the archive into the same slot shape fetchRealSourceLive builds:
// 15 dates (7 back, today, 7 ahead), and for each lead day d the figure
// this forecast gave for that date when issued d days earlier.
function moSpotSlotFromArchive(archive) {
  const today = isoDate(new Date());
  const dates = Array.from({ length: MAX_ROLLBACK + MAX_FUTURE + 1 }, (_, i) => addDaysIso(today, i - MAX_ROLLBACK));
  const byLeadDay = emptyLeadDayData();
  for (let d = 1; d <= 7; d++) {
    const b = byLeadDay[d];
    dates.forEach(target => {
      const e = archive.issued[addDaysIso(target, -d)]?.[target] || null;
      const tx = e?.tx ?? null, tn = e?.tn ?? null;
      b.tempMax.push(tx);
      b.tempMin.push(tn);
      b.tempAvg.push(tx !== null && tn !== null ? (tx + tn) / 2 : null);
      b.precip.push(e?.p ?? null);
      b.wind.push(e?.w ?? null);
      b.windGust.push(e?.g ?? null);
      b.windDirection.push(e?.d ?? null);
      b.pressure.push(e?.pr ?? null);
      b.feelsLike.push(e?.fl ?? null);
      b.cloudLow.push(null); b.cloudMid.push(null); b.cloudHigh.push(null);
      b.soilTemp.push(null); b.dewPoint.push(null); b.sunshine.push(null);
    });
  }
  return { status: "ready", error: null, dates, byLeadDay };
}

async function fetchMoSpot(lat, lon) {
  const gen = loadLocationGeneration;
  const key = loadMoSpotKey();
  const areaCode = state.areaCode;
  if (!key) {
    state.moSpot = { status: "off", hourly: null };
    state.realSources[MO_SPOT_ID] = { status: "off", error: null, dates: [], byLeadDay: emptyLeadDayData() };
    return;
  }
  state.moSpot = { status: "loading", hourly: null };
  try {
    const where = `${lat.toFixed(3)},${lon.toFixed(3)}`;
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(MO_SPOT_CACHE_KEY) || "null"); } catch {}
    let hourly, daily;
    if (cached && cached.where === where && Date.now() - cached.at < MO_SPOT_CACHE_MS) {
      ({ hourly, daily } = cached);
    } else {
      const [h, t] = await Promise.all([
        fetchMoSpotJson("hourly", lat, lon, key),
        fetchMoSpotJson("three-hourly", lat, lon, key)
      ]);
      hourly = compactMoSpotHourly(h);
      daily = moSpotDailyFromThreeHourly(t);
      if (loadSupersededSince(gen)) return;
      try { localStorage.setItem(MO_SPOT_CACHE_KEY, JSON.stringify({ where, at: Date.now(), hourly, daily })); } catch {}
    }

    // Record today's forecast for the days ahead (latest refresh of the
    // day wins), and trim issue dates too old to matter.
    const today = isoDate(new Date());
    const archive = areaCode ? loadMoSpotArchive(areaCode) : { issued: {}, scored: {} };
    const ahead = {};
    Object.entries(daily).forEach(([day, v]) => { if (day > today) ahead[day] = v; });
    if (Object.keys(ahead).length) archive.issued[today] = ahead;
    // Fill days this device missed from the daily GitHub record (shared
    // places only — see scripts/collect-mo-spot.mjs). This device's own
    // record always wins where it has one.
    const shared = areaCode ? await loadMoSpotSharedRecord(areaCode) : null;
    if (loadSupersededSince(gen)) return;
    Object.entries(shared || {}).forEach(([issueDay, targets]) => {
      if (!archive.issued[issueDay] && issueDay <= today) archive.issued[issueDay] = targets;
    });
    const oldest = addDaysIso(today, -MO_SPOT_ARCHIVE_DAYS);
    Object.keys(archive.issued).forEach(day => { if (day < oldest) delete archive.issued[day]; });
    Object.keys(archive.scored).forEach(day => { if (day < oldest) delete archive.scored[day]; });
    if (areaCode) saveMoSpotArchive(areaCode, archive);

    state.realSources[MO_SPOT_ID] = moSpotSlotFromArchive(archive);
    state.moSpot = { status: "ready", hourly };
  } catch (err) {
    if (loadSupersededSince(gen)) return;
    state.moSpot = { status: "error", error: err.message, hourly: null };
    state.realSources[MO_SPOT_ID] = { status: "error", error: err.message, dates: [], byLeadDay: emptyLeadDayData() };
  }
  // Fold it into the hourly figures if they're already showing.
  if (state.hourly?.lastInputs && state.hourly.status === "ready") {
    const { perSource, sharedTimes, extras } = state.hourly.lastInputs;
    applyHourlyBlend(perSource, sharedTimes, extras);
    if (typeof renderHeadline === "function" && headlineGrid) renderHeadline();
  }
}

// The GitHub job's record for this area (data/mo-spot-record.json),
// keyed the same way the app keys areas: outward code for a postcode
// place ("TA7"), one-decimal coordinates otherwise. Missing file or
// place: null, and the device's own record is used alone.
async function loadMoSpotSharedRecord(areaCode) {
  try {
    const res = await fetchWithTimeout("data/mo-spot-record.json", {}, 10000);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.places?.[areaCode]?.issued || null;
  } catch {
    return null;
  }
}

// Hourly arrays for the blend, lined up with the front page's own hours.
function moSpotPerSource(sharedTimes) {
  const hourly = state.moSpot?.hourly;
  if (!hourly?.length) return null;
  const byTime = new Map(hourly.map(h => [h.t, h]));
  const pick = f => sharedTimes.map(t => {
    const h = byTime.get(new Date(t).getTime());
    return h ? (h[f] ?? null) : null;
  });
  return {
    temperature: pick("T"), precipitation: pick("p"), windSpeed: pick("w"), windGust: pick("g"),
    windDirection: pick("d"), pressure: pick("pr"), feelsLike: pick("fl"), dewPoint: pick("dp")
  };
}

// Whether the Met Office Spot figure may join the live blend for this
// condition: ticked, providing it, and past its 14 days of record.
function moSpotJoinsBlend(conditionName) {
  if (!state.selected?.has(MO_SPOT_ID)) return false;
  if (!MO_SPOT_CONDITIONS.has(conditionName)) return false;
  const source = CONFIG.forecasters.find(s => s.id === MO_SPOT_ID);
  return !!source && isForecasterEligible(source, conditionName);
}

// Learns this source's fudge factors from its own record — once per past
// date, never twice (the Open-Meteo sources get theirs from history
// replays instead). Runs from updateFFVHistory.
function recordMoSpotSamples(store, eligStore) {
  if (!state.areaCode || state.realSources[MO_SPOT_ID]?.status !== "ready") return;
  const archive = loadMoSpotArchive(state.areaCode);
  const source = CONFIG.forecasters.find(s => s.id === MO_SPOT_ID);
  if (!source) return;
  let changed = false;
  for (let rollbackDays = 1; rollbackDays <= MAX_ROLLBACK; rollbackDays++) {
    const dateKey = isoDate(targetDateForRollback(rollbackDays));
    if (archive.scored[dateKey]) continue;
    let any = false;
    MO_SPOT_CONDITIONS.forEach(conditionName => {
      const actual = actualValueFor(conditionName, rollbackDays);
      if (actual === null || actual === undefined) return;
      for (let day = 1; day <= 7; day++) {
        const mean = threeDayMean(day, source, conditionName, rollbackDays);
        if (mean === null || mean === undefined) continue; // 0 is scored, see recordFFVSample
        recordFFVSample(store, conditionName, MO_SPOT_ID, day, mean, actual, eligStore, dateKey);
        any = true;
      }
    });
    if (any) { archive.scored[dateKey] = true; changed = true; }
  }
  if (changed) saveMoSpotArchive(state.areaCode, archive);
}

// The daily GitHub Action commits data/history.json — no location info in
// it, just dates and numbers. This is Met Office's authoritative FFV
// source: every load, its store entries are rebuilt from scratch by
// replaying the whole file, so there's no incremental double-counting no
// matter how often the page is opened. This is the "consistent collection
// even if the app is barely opened" guarantee — the Action runs daily
// regardless, and whatever it collected is just replayed here.
const HISTORY_URL = "./data/history.json";

// ---- Moon phase & day/night (for the Sunshine cell while the hour
// slider is active) ----
// Standard synodic-month approximation: days since a known new moon,
// mod the ~29.53-day cycle. Accurate to within about a day, plenty for
// a decorative icon rather than a navigation instrument.
const KNOWN_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14); // 2000-01-06 18:14 UTC
const SYNODIC_MONTH_MS = 29.530588 * 24 * 60 * 60 * 1000;

// Returns 0–1: 0/1 = new moon, 0.5 = full moon, 0.25 = first quarter, etc.
function moonPhaseFraction(date) {
  const age = ((date.getTime() - KNOWN_NEW_MOON) % SYNODIC_MONTH_MS + SYNODIC_MONTH_MS) % SYNODIC_MONTH_MS;
  return age / SYNODIC_MONTH_MS;
}

// A real SVG rather than an emoji — the 🌕 Full Moon emoji renders as a
// plain pale disc on most platforms, easy to mistake for the Sun icon at
// a glance (which is exactly the "looks like false data" problem this
// replaces). This draws the ACTUAL current phase via a dark shadow
// circle offset and clipped over a light disc, so it's always
// recognisably "moon" — even at full, a sliver of the shadow's edge
// still shows — and it's genuinely informative rather than decorative.
function moonPhaseSvg(date) {
  const fraction = moonPhaseFraction(date);
  // Waxing (0 → 0.5): shadow retreats off the LEFT edge as it fills.
  // Waning (0.5 → 1): shadow advances back over from the LEFT edge.
  // Offset of the shadow circle's center from the moon's center, as a
  // multiple of the radius: +2r (shadow fully clear, moon fully lit) at
  // fraction 0.5, down to 0 (shadow dead-center, moon fully dark) at
  // fraction 0 or 1.
  const litAmount = 1 - Math.abs(fraction - 0.5) * 2; // 0 at new, 1 at full
  const waxing = fraction < 0.5;
  const shadowOffset = litAmount * 2 * (waxing ? 1 : -1) * -1; // sign flips which side the lit crescent is on
  const r = 9;
  const cx = 12;
  const cy = 12;
  const shadowCx = cx + shadowOffset * r;
  return (
    `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">` +
    `<defs><clipPath id="moonclip-${Math.round(fraction * 1000)}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath></defs>` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#cfd8e3"/>` +
    `<circle cx="${shadowCx}" cy="${cy}" r="${r * 0.97}" fill="#1b2430" clip-path="url(#moonclip-${Math.round(fraction * 1000)})"/>` +
    `</svg>`
  );
}

function isDaytime(date) {
  const dateKey = isoDate(date);
  const sunrise = state.hourly.sunriseByDate[dateKey];
  const sunset = state.hourly.sunsetByDate[dateKey];
  if (!sunrise || !sunset) return true; // no data yet — default to day, safest fallback
  const t = date.getTime();
  return t >= new Date(sunrise).getTime() && t < new Date(sunset).getTime();
}

// Real hourly UV expressed as a percentage of that day's peak UV, rather
// than a raw index number — more intuitive for a single hour ("75% of
// today's strongest UV") than an absolute figure, and a natural way to
// combine UV with Sunshine into one hourly reading (Sunshine itself has
// no hourly concept — see hourlyValueFor). Null at night is expected and
// handled by the moon swap instead, not shown as 0%.
function hourlyUVPercent(idx) {
  const uv = state.hourly.uvIndex?.[idx];
  const iso = state.hourly.times?.[idx];
  if (uv === null || uv === undefined || !iso) return null;
  const dayMax = state.hourly.uvMaxByDate[isoDate(new Date(iso))];
  if (!dayMax) return null;
  return Math.round((uv / dayMax) * 100);
}

// The hourly slider's data source. Deliberately NOT the previous_dayN
// lead-time data used elsewhere — that answers "what was forecast N days
// ago," which isn't what "what's happening in the next 24-48h" needs.
// This is a plain live forecast: what the model currently thinks, right
// now, for the hours immediately ahead.
// Extracted from fetchHourlyForecast below so the exact same
// correction/blend logic can also run against precached data (see
// tryPrecachedHourlyForecast) — one implementation either way, not a
// second copy that could quietly drift from what a live fetch does.
//
// perSource: { [sourceId]: { temperature, precipitation, windSpeed,
// windGust, windDirection, pressure, soilTemperature, dewPoint } } —
// doesn't need all nine REAL_SOURCES present; blend() below already
// tolerates a source being absent (precache only ever carries a
// hand-picked subset, see data/precache-config.json's topForecasters).
// sharedTimes: array of ISO time strings, already sliced to the
// "from now" window. metofficeExtras: { uvIndex, cloudCoverLow,
// cloudCoverMid, cloudCoverHigh, dailyByDate: { [date]: {sunrise,
// sunset, uvMax} } } — metoffice-only fields, required either way since
// metoffice is the one source both the live fetch and the precache
// config always include (see the precache config's own metoffice
// constraint).
function applyHourlyBlend(perSource, sharedTimes, metofficeExtras) {
  // Kept so a late-arriving Met Office Spot result can re-blend without
  // refetching everything (see fetchMoSpot).
  state.hourly.lastInputs = { perSource, sharedTimes, extras: metofficeExtras };
  const spotSeries = moSpotPerSource(sharedTimes);
  state.hourly.times = sharedTimes;
  state.hourly.uvIndex = metofficeExtras.uvIndex;
  state.hourly.cloudCoverLow = metofficeExtras.cloudCoverLow;
  state.hourly.cloudCoverMid = metofficeExtras.cloudCoverMid;
  state.hourly.cloudCoverHigh = metofficeExtras.cloudCoverHigh;
  state.hourly.showers = metofficeExtras.showers || [];
  state.hourly.weatherCode = metofficeExtras.weatherCode || [];
  state.hourly.cape = metofficeExtras.cape || [];
  state.hourly.elevation = metofficeExtras.elevation ?? null;
  state.hourly.sunriseByDate = {};
  state.hourly.sunsetByDate = {};
  state.hourly.uvMaxByDate = {};
  Object.entries(metofficeExtras.dailyByDate || {}).forEach(([date, d]) => {
    state.hourly.sunriseByDate[date] = d.sunrise;
    state.hourly.sunsetByDate[date] = d.sunset;
    state.hourly.uvMaxByDate[date] = d.uvMax;
  });

  const count = sharedTimes.length;

  // Each real source's own FFV correction is applied per hour first
  // (same day-bucket convention used throughout the hourly view — an
  // hour before midnight tonight is "day 1", the next day is "day 2"),
  // then the corrected values are medianed together across sources —
  // mirroring exactly how the daily table blends Met Office and ECMWF.
  function blend(field, conditionName) {
    return Array.from({ length: count }, (_, i) => {
      const day = i < 24 ? 1 : 2;
      const ids = REAL_SOURCES.map(({ id }) => id);
      if (spotSeries && moSpotJoinsBlend(conditionName)) ids.push(MO_SPOT_ID);
      const values = ids.map(id => {
        const raw = (id === MO_SPOT_ID ? spotSeries : perSource[id])?.[field]?.[i];
        if (raw === null || raw === undefined) return null;
        const source = CONFIG.forecasters.find(s => s.id === id);
        const ffv = ffvFor(source, conditionName, day);
        return ffv !== null ? applyCorrection(raw, ffv, conditionName) : raw;
      }).filter(v => v !== null && v !== undefined);
      return blendFor(values, conditionName);
    });
  }

  state.hourly.temperature = blend("temperature", "temperature");
  state.hourly.precipitation = blend("precipitation", "rain");
  // Snow: a plain average of the forecasters' snow water (no corrections),
  // turned into a depth at Cloude's own temperature ratio. Rain-only is
  // the (corrected) precipitation less that snow water, never below 0.
  state.hourly.snowWater = Array.from({ length: count }, (_, i) => {
    const vals = REAL_SOURCES.map(({ id }) => perSource[id]?.snowfall?.[i]).filter(v => v !== null && v !== undefined);
    return vals.length ? snowWaterFromOpenMeteoCm(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  });
  state.hourly.windSpeed = blend("windSpeed", "wind");
  // Gust has no FFV history of its own — there's no dedicated Gust
  // condition to compare against Actual the way Wind/Rain/etc. do, so
  // this reuses Wind's own learned ratio as the closest available
  // correction rather than showing the raw model figure uncorrected.
  state.hourly.windGust = blend("windGust", "wind");
  state.hourly.pressure = blend("pressure", "pressure");
  state.hourly.soilTemperature = blend("soilTemperature", "soilTemperature");
  state.hourly.dewPoint = blend("dewPoint", "dewPoint");
  state.hourly.snowDepth = state.hourly.snowWater.map((w, i) => snowDepthFromWater(w, state.hourly.temperature[i]));
  state.hourly.rainOnly = state.hourly.precipitation.map((p, i) =>
    p === null || p === undefined ? null : Math.max(0, p - (state.hourly.snowWater[i] ?? 0)));
  // Precached data (tryPrecachedHourlyForecast) doesn't currently carry
  // apparent_temperature — perSource[id].feelsLike will simply be
  // undefined for every source on a precache hit, and blend() already
  // treats that as "no value from this source" the same as any other
  // missing field, so this degrades to a null hourly reading rather than
  // throwing. Genuinely fixing that means adding apparent_temperature to
  // scripts/precache-weather.mjs's own Open-Meteo request — a repo/
  // Action-side change, separate from this file.
  state.hourly.feelsLike = blend("feelsLike", "feelsLike");
  // Cloud bands blended across sources from the latest runs, for the
  // front page's Cloud cell (liveCloudMean) and every sky picture.
  state.hourly.cloudLowBlend = blend("cloudLow", "cloudLow");
  state.hourly.cloudMidBlend = blend("cloudMid", "cloudMid");
  state.hourly.cloudHighBlend = blend("cloudHigh", "cloudHigh");
  // What every sky picture and the frost check read (16 Nov 2026). They
  // used to read Met Office cloud alone while SUN HRS blended all the
  // sources, so on 16 Nov the sheet showed thick cloud all day beside a
  // "7 hours of sun" figure. Blended cloud, hour by hour, falling back
  // to Met Office's own value only for an hour the blend has nothing for.
  const withFallback = (blended, own) => (own || []).map((v, i) => {
    const b = blended?.[i];
    return b !== null && b !== undefined ? b : v;
  });
  state.hourly.skyLow = withFallback(state.hourly.cloudLowBlend, state.hourly.cloudCoverLow);
  state.hourly.skyMid = withFallback(state.hourly.cloudMidBlend, state.hourly.cloudCoverMid);
  state.hourly.skyHigh = withFallback(state.hourly.cloudHighBlend, state.hourly.cloudCoverHigh);
  // Airfield cloud corrections (see applyAviationCloudCorrection): keep
  // the raw blends, then correct from them — straight away if the
  // corrections are already loaded, otherwise once they arrive.
  state.hourly.skyLowRaw = state.hourly.skyLow.slice();
  state.hourly.skyMidRaw = state.hourly.skyMid.slice();
  if (aviationData) applyAviationCloudCorrection();
  else loadAviationCorrections().then(data => {
    if (!data || !state.hourly.skyLowRaw) return;
    applyAviationCloudCorrection();
    if (state.hourly.status === "ready" && typeof renderHeadline === "function") renderHeadline();
  });
  // Kept per source, not blended hour by hour: sunshine is counted as
  // hours per source first, then corrected and medianed (liveSunshineHours).
  state.hourly.sunDniBySource = Object.fromEntries(
    REAL_SOURCES.map(({ id }) => [id, perSource[id]?.sunDni ?? null])
  );
  // Direction can't be medianed the way speed can (it's angular, not
  // linear) — first real source with a reading for that hour, same
  // convention as anyRealWindDirection() uses for the daily table.
  state.hourly.windDirection = Array.from({ length: count }, (_, i) => {
    for (const { id } of REAL_SOURCES) {
      const d = perSource[id]?.windDirection?.[i];
      if (d !== null && d !== undefined) return d;
    }
    return null;
  });

  state.hourly.status = "ready";

  // Tells the map strip's corner readouts (mapstrip3.js, index.html
  // only) to refresh right now, rather than waiting for its own ~60s
  // redraw cycle to catch up. Guarded since this function also runs on
  // pages that never load mapstrip3.js at all (compare.html, map.html).
  // This is the one place applyHourlyBlend actually finishes writing
  // state.hourly — both the live-fetch and precache-hit paths already
  // funnel through here, so hooking in exactly here (rather than after
  // each of those two callers separately) keeps the corners honestly
  // in step with the headline everywhere state.hourly changes, with
  // nothing to keep in sync by hand if a third path is ever added.
  if (typeof updateMapStripCorners === "function") updateMapStripCorners();
}

// ---- GitHub-precached weather ----
// data/precache-weather.json is written on a schedule by a GitHub
// Action (see scripts/precache-weather.mjs) for a small, hand-maintained
// list of places — NOT a general cache of everywhere anyone's ever
// looked, just the handful worth keeping warm (see
// data/precache-config.json). Anywhere else falls straight through to
// the live fetch below, completely unaffected — this only ever SKIPS
// work when there's a genuine match, never blocks or changes behaviour
// otherwise.
//
// Matched by PROXIMITY to the resolved lat/lon (see
// tryPrecachedHourlyForecast), not by postcode string — deliberately:
// the precache config's hand-typed coordinates for "Taunton" will never
// exactly equal wherever this device's own saved place happened to
// geocode to, so an exact-string or exact-coordinate match would be
// fragile in a way that's invisible until it silently never fires.
// Mirrors exactly how fishing.js already matches its own precached
// spots the same way.
const PRECACHE_WEATHER_URL = "data/precache-weather.json";
const PRECACHE_PROXIMITY_KM = 2;
// Looser than RECENT_LOCATION_CACHE_MS's 15 minutes — GitHub's own
// schedule is best-effort (can drift 15-45+ minutes under load, see the
// workflow file's own comment on this), so judging precached data
// "fresh" against that same tight window would mean it's almost always
// borderline-stale the moment it's used. 30 minutes matches the target
// refresh interval plus realistic drift.
const PRECACHE_LOCATION_CACHE_MS = 30 * 60 * 1000;

let precacheDataPromise = null;
// Shared by fishing.js too (loaded after this file, same global scope)
// — one fetch of the one file, not a separate copy per feature.
function loadPrecacheData() {
  if (!precacheDataPromise) {
    precacheDataPromise = fetch(PRECACHE_WEATHER_URL)
      .then(res => res.ok ? res.json() : null)
      .catch(() => null); // missing file, offline, whatever — precache is only ever a bonus, never required
  }
  return precacheDataPromise;
}

// Overnight (22:00-03:00 UK time) GitHub refreshes each place hourly
// rather than every 20 minutes, so its data is allowed to be older then.
const PRECACHE_QUIET_MAX_AGE_MS = 75 * 60 * 1000;
function precacheQuietHour(ms) {
  if (!Number.isFinite(ms)) return false;
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/London" }).format(new Date(ms)));
  return h >= 22 || h < 3;
}

// A copy of a precached place with its first `from` hours removed from
// every hourly series. Never modifies the shared file data itself.
function trimPrecachedEntry(entry, from) {
  const cut = arr => Array.isArray(arr) ? arr.slice(from) : arr;
  const sources = {};
  Object.entries(entry.sources || {}).forEach(([id, series]) => {
    sources[id] = {};
    Object.entries(series).forEach(([key, arr]) => { sources[id][key] = cut(arr); });
  });
  return {
    ...entry,
    times: cut(entry.times),
    uvIndex: cut(entry.uvIndex),
    cloudCoverLow: cut(entry.cloudCoverLow),
    cloudCoverMid: cut(entry.cloudCoverMid),
    cloudCoverHigh: cut(entry.cloudCoverHigh),
    sources
  };
}

async function tryPrecachedHourlyForecast(lat, lon) {
  const data = await loadPrecacheData();
  if (!data?.weather?.length) return null;
  if (Date.now() - Date.parse(data.dataAsOf) > PRECACHE_LOCATION_CACHE_MS) return null;
  let entry = data.weather.find(w => haversineKm(lat, lon, w.lat, w.lon) <= PRECACHE_PROXIMITY_KM);
  if (!entry) return null;
  // The file's dataAsOf moves on every run, but a place whose fetch
  // failed keeps its older data (15 Nov: TA7's rain graph began at 06:00
  // at 14:00). So each place is judged by its own fetchedAt: 30 minutes
  // normally, 75 overnight, when GitHub only refreshes hourly (see
  // isQuietHour in scripts/precache-weather.mjs — keep the two in step).
  const now = Date.now();
  if (entry.fetchedAt) {
    const fetched = Date.parse(entry.fetchedAt);
    const quiet = precacheQuietHour(now) || precacheQuietHour(fetched);
    if (now - fetched > (quiet ? PRECACHE_QUIET_MAX_AGE_MS : PRECACHE_LOCATION_CACHE_MS)) return null;
  }
  // Drop hours that have already passed since GitHub fetched it, so the
  // graphs and the Hour slider always start at the current hour — the
  // same "from now" rule a live fetch uses.
  const from = (entry.times || []).findIndex(t => new Date(t).getTime() >= now - 30 * 60 * 1000);
  if (from < 0) return null;
  if (from > 0) entry = trimPrecachedEntry(entry, from);
  const firstHour = new Date(entry.times[0]).getTime();
  if (!Number.isFinite(firstHour) || now - firstHour > 90 * 60 * 1000) return null;
  // The front page is meant to blend all nine forecasters. On a bad run
  // GitHub only got two for some places — too thin to stand in for the
  // real blend, so fetch live instead. Seven allows the odd miss.
  if (Object.keys(entry.sources || {}).length < Math.min(7, REAL_SOURCES.length)) return null;
  return entry;
}

// ---- Blended map grids (map.html and the front page's map strip) ----
// Nov 2026: both maps used to ask Open-Meteo for its default "best
// match" forecast, which for the UK quietly resolves to the Met Office's
// 2km UKV model — one raw, uncorrected source that isn't one of Cloude's
// own. The map then disagreed with the rain graph whenever UKV disagreed
// with everything else (15 Nov: a 14:00-16:00 rain band only UKV had).
// That broke the app's core rule: everything shown is a blend of your
// chosen forecasters, FFV-corrected.
//
// Now every map point is built exactly the way applyHourlyBlend builds
// the front page: each source's value corrected with its own FFV (same
// day-1/day-2 bucketing from "now"), then the median across sources.
// Wind direction follows the front page too: first source with a value.
//
// Which sources: rain from all nine forecasters, the same as the front
// page. Every other layer from data/precache-config.json's
// topForecasters (four) — all nine for every layer would cost about
// eight times as much across hundreds of map points against the
// 10,000/day limit, and rain is where forecasters disagree most.
// Open-Meteo accepts a comma-separated models list, so that's two
// requests per map load, not one per source.
//
// FFV comes from the place the front page is showing (state.areaCode).
// Further out on the map that's an approximation, but it's the same
// correction the graph uses, so the pin and the graph agree.
const MAP_BLEND_CONFIG_URL = "data/precache-config.json";
const MAP_BLEND_FALLBACK_IDS = ["metoffice", "ecmwf", "gfs", "icon"];
let mapBlendSourcesPromise = null;

function loadMapBlendSources() {
  if (!mapBlendSourcesPromise) {
    mapBlendSourcesPromise = (async () => {
      let ids = MAP_BLEND_FALLBACK_IDS;
      try {
        const res = await fetchWithTimeout(MAP_BLEND_CONFIG_URL, {}, 10000);
        if (res.ok) {
          const config = await res.json();
          if (Array.isArray(config.topForecasters) && config.topForecasters.length) {
            ids = config.topForecasters;
          }
        }
      } catch {
        // Offline or unreadable — the fallback list is the same four.
      }
      let sources = REAL_SOURCES.filter(s => ids.includes(s.id));
      if (!sources.length) sources = REAL_SOURCES.filter(s => MAP_BLEND_FALLBACK_IDS.includes(s.id));
      return sources;
    })();
  }
  return mapBlendSourcesPromise;
}

// map.html never runs the front page's location load, so state.areaCode
// is empty there. Resolve it from the current place so FFV can apply.
// Only ever fills a blank — never overwrites an area the front page set.
async function ensureFfvAreaCode() {
  if (typeof state !== "object" || !state) return;
  if (state.areaCode || !state.postcode) return;
  const wanted = state.postcode;
  try {
    const resolved = await resolveLocation(wanted);
    if (!state.areaCode && state.postcode === wanted && resolved?.areaCode) {
      state.areaCode = resolved.areaCode;
    }
  } catch {
    // Unresolvable — the map is then a blend without correction, which
    // is what the graph shows for a place with no FFV history either.
  }
}

// FFV looked up once per source/condition/day, not per point — a wide
// map is hundreds of points x 72 hours, far too many localStorage reads.
function buildMapFfvTable(sources, conditionNames) {
  const table = {};
  conditionNames.forEach(cond => {
    table[cond] = {};
    sources.forEach(({ id }) => {
      const source = CONFIG.forecasters.find(s => s.id === id);
      table[cond][id] = {
        1: source ? ffvFor(source, cond, 1) : null,
        2: source ? ffvFor(source, cond, 2) : null
      };
    });
  });
  return table;
}

// fields: [{ key: "precipitation", condition: "rain" }, ...]
//   condition: FFV condition name, or null for no correction
//   firstSource: true for angles (wind direction) — no median
// Returns { times, points: [ { [key]: blended array over ALL times } ] }
// so callers can slice from "now" themselves, as they did before.
// fields: [{ key: "precipitation", condition: "rain", allSources: true }, ...]
//   condition: FFV condition name, or null for no correction
//   firstSource: true for angles (wind direction) — no median
//   allSources: blend all nine forecasters (rain), not just the top four
// Fields are fetched in one request per source set, so rain-from-nine
// plus everything-else-from-four costs two requests, not more.
// Returns { times, points: [ { [key]: blended array over ALL times } ] }
// so callers can slice from "now" themselves, as they did before.
async function fetchBlendedGrid(lats, lons, fields, forecastDays, timeoutMs) {
  const topSources = await loadMapBlendSources();
  await ensureFfvAreaCode();

  const groups = [
    { sources: REAL_SOURCES, fields: fields.filter(f => f.allSources) },
    { sources: topSources, fields: fields.filter(f => !f.allSources) }
  ].filter(g => g.fields.length);

  const responses = await Promise.all(groups.map(async group => {
    const params = new URLSearchParams({
      latitude: lats.join(","),
      longitude: lons.join(","),
      hourly: group.fields.map(f => f.key).join(","),
      models: group.sources.map(s => s.model).join(","),
      wind_speed_unit: "mph",
      forecast_days: String(forecastDays),
      timezone: "auto"
    });
    const res = await fetchOpenMeteo(`${WEATHER_URL}?${params.toString()}`, {}, timeoutMs);
    if (!res.ok) throw new Error(`Map weather fetch failed: ${res.status}`);
    const data = await res.json();
    const raw = Array.isArray(data) ? data : [data];
    if (raw.length !== lats.length) {
      throw new Error("Map weather fetch returned an unexpected number of points");
    }
    return raw;
  }));

  const times = responses[0][0].hourly.time;
  const now = Date.now();
  let nowIdx = times.findIndex(t => new Date(t).getTime() >= now - 30 * 60 * 1000);
  if (nowIdx < 0) nowIdx = 0;
  const dayFor = i => (i - nowIdx < 24 ? 1 : 2);

  const points = lats.map(() => ({}));
  groups.forEach((group, g) => {
    const { sources } = group;
    const ffv = buildMapFfvTable(sources, group.fields.map(f => f.condition).filter(Boolean));
    responses[g].forEach((point, p) => {
      const out = points[p];
      group.fields.forEach(({ key, condition, firstSource }) => {
        const perSource = sources.map(s => point.hourly[`${key}_${s.model}`] || []);
        out[key] = times.map((_, i) => {
          if (firstSource) {
            for (const series of perSource) {
              const v = series[i];
              if (v !== null && v !== undefined) return v;
            }
            return null;
          }
          const day = dayFor(i);
          const values = [];
          perSource.forEach((series, s) => {
            const v = series[i];
            if (v === null || v === undefined) return;
            const f = condition ? ffv[condition][sources[s].id][day] : null;
            values.push(f !== null && f !== undefined ? applyCorrection(v, f, condition) : v);
          });
          return blendFor(values, condition);
        });
      });
    });
  });

  return {
    times, points,
    sourceIds: topSources.map(s => s.id),
    rainSourceIds: (fields.find(f => f.key === "precipitation")?.allSources ? REAL_SOURCES : topSources).map(s => s.id)
  };
}

function optionalHourly(data, key, from, length) {
  const arr = data.hourly?.[key];
  return arr ? arr.slice(from, from + length || undefined) : new Array(length).fill(null);
}

async function fetchHourlyForecast(lat, lon, force = false) {
  const gen = loadLocationGeneration;
  state.hourly.status = "loading";
  state.hourly.error = null;

  try {
    // Checked first, before spending any of the nine live requests below
    // — this is the actual point of the precache feature: for a handful
    // of places kept warm by the GitHub Action, the front page's own
    // hourly/headline figures can come from a small local file instead
    // of nine parallel Open-Meteo calls. Everything downstream
    // (applyHourlyBlend, the headline render) treats this identically to
    // a live result — it IS a live result's exact shape, just fetched by
    // GitHub a little earlier rather than by this device right now.
    // Skipped entirely when force is true (the headline's own refresh
    // button) — a deliberate "get me the real current figure" request
    // should never quietly hand back a several-minutes-old file instead.
    const precached = force ? null : await tryPrecachedHourlyForecast(lat, lon);
    if (loadSupersededSince(gen)) return;
    if (precached) {
      applyHourlyBlend(precached.sources, precached.times, {
        uvIndex: precached.uvIndex,
        cloudCoverLow: precached.cloudCoverLow,
        cloudCoverMid: precached.cloudCoverMid,
        cloudCoverHigh: precached.cloudCoverHigh,
        showers: precached.showers,
        weatherCode: precached.weatherCode,
        cape: precached.cape,
        elevation: Number.isFinite(precached.elevation) ? precached.elevation : null,
        dailyByDate: precached.dailyByDate
      });
      return;
    }

    // Fetched in parallel now, not one-at-a-time. Awaiting each of the
    // nine REAL_SOURCES fully before starting the next meant a single
    // slow or hung request added its own full timeout to the wait for
    // every source after it in the list — worst case, up to nine
    // timeouts stacked end to end, which is the actual explanation for
    // loads stretching toward minutes ("weather lookup failed, or
    // taking longer than usual") rather than genuine rate limiting.
    // Fetched together, the whole function is bounded by the SLOWEST
    // single request rather than the sum of all nine.
    const results = await Promise.all(REAL_SOURCES.map(async ({ id, model }) => {
      const params = new URLSearchParams({
        latitude: lat,
        longitude: lon,
        // Sunshine (direct_normal_irradiance) and cloud now come from
        // EVERY source's latest run, not just Met Office's — the front
        // page's Sun hrs and Cloud cells used to read yesterday's runs
        // all day long (Nov 2026: stuck on 2 hrs of sun and a grey cloud
        // under a clear sky), see liveSunshineHours/liveCloudMean.
        hourly: "temperature_2m,precipitation,snowfall,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl,soil_temperature_0cm,dewpoint_2m,apparent_temperature,direct_normal_irradiance,cloud_cover_low,cloud_cover_mid,cloud_cover_high" + (id === "metoffice" ? ",uv_index,showers,weather_code,cape" : ""),
        models: model,
        wind_speed_unit: "mph",
        forecast_days: 3,
        timezone: "auto",
        ...(id === "metoffice" ? { daily: "sunrise,sunset,uv_index_max" } : {})
      });

      const res = await fetchOpenMeteo(`${WEATHER_URL}?${params.toString()}`);
      if (!res.ok) throw new Error(`Hourly forecast lookup failed for ${id}`);
      const data = await res.json();
      return { id, data };
    }));
    if (loadSupersededSince(gen)) return;

    // metoffice sets the shared time axis every other source gets
    // sliced against — pulled out by id rather than relying on
    // request order (parallel requests can settle in any order), but
    // otherwise unchanged: metoffice was always first in REAL_SOURCES
    // and so always the one that set `from`/sharedTimes before.
    const byId = new Map(results.map(({ id, data }) => [id, data]));
    const metofficeData = byId.get("metoffice");

    const now = new Date();
    const startIdx = metofficeData.hourly.time.findIndex(t => new Date(t).getTime() >= now.getTime() - 30 * 60 * 1000);
    const from = startIdx >= 0 ? startIdx : 0;
    const sharedTimes = metofficeData.hourly.time.slice(from);

    const perSource = {};
    REAL_SOURCES.forEach(({ id }) => {
      const data = byId.get(id);
      perSource[id] = {
        temperature: data.hourly.temperature_2m.slice(from, from + sharedTimes.length || undefined),
        precipitation: data.hourly.precipitation.slice(from, from + sharedTimes.length || undefined),
        windSpeed: data.hourly.wind_speed_10m.slice(from, from + sharedTimes.length || undefined),
        windGust: data.hourly.wind_gusts_10m.slice(from, from + sharedTimes.length || undefined),
        windDirection: data.hourly.wind_direction_10m.slice(from, from + sharedTimes.length || undefined),
        pressure: data.hourly.pressure_msl.slice(from, from + sharedTimes.length || undefined),
        soilTemperature: data.hourly.soil_temperature_0cm.slice(from, from + sharedTimes.length || undefined),
        dewPoint: data.hourly.dewpoint_2m.slice(from, from + sharedTimes.length || undefined),
        feelsLike: data.hourly.apparent_temperature.slice(from, from + sharedTimes.length || undefined),
        // A model can lack a field on this endpoint — a missing one
        // becomes "no data from this source" rather than a crash.
        sunDni: optionalHourly(data, "direct_normal_irradiance", from, sharedTimes.length),
        cloudLow: optionalHourly(data, "cloud_cover_low", from, sharedTimes.length),
        cloudMid: optionalHourly(data, "cloud_cover_mid", from, sharedTimes.length),
        cloudHigh: optionalHourly(data, "cloud_cover_high", from, sharedTimes.length),
        snowfall: optionalHourly(data, "snowfall", from, sharedTimes.length)
      };
    });

    applyHourlyBlend(perSource, sharedTimes, {
      uvIndex: metofficeData.hourly.uv_index.slice(from),
      cloudCoverLow: metofficeData.hourly.cloud_cover_low.slice(from),
      cloudCoverMid: metofficeData.hourly.cloud_cover_mid.slice(from),
      cloudCoverHigh: metofficeData.hourly.cloud_cover_high.slice(from),
      showers: (metofficeData.hourly.showers || []).slice(from),
      weatherCode: (metofficeData.hourly.weather_code || []).slice(from),
      cape: (metofficeData.hourly.cape || []).slice(from),
      elevation: Number.isFinite(metofficeData.elevation) ? metofficeData.elevation : null,
      dailyByDate: Object.fromEntries(metofficeData.daily.time.map((date, i) => [date, {
        sunrise: metofficeData.daily.sunrise[i],
        sunset: metofficeData.daily.sunset[i],
        uvMax: metofficeData.daily.uv_index_max[i]
      }]))
    });
  } catch (err) {
    if (loadSupersededSince(gen)) return;
    state.hourly.status = "error";
    state.hourly.error = err.message || "Could not load hourly forecast";
  }

  // Every other fetch in this file redraws on its own completion — this
  // one didn't, which meant "Today" could sit showing the plain daily
  // blend indefinitely even after the live hourly data (which
  // headlineDisplayValueFor prefers once ready) had quietly finished
  // loading in the background. Nothing was wrong with the data itself,
  // just that nothing ever told the page to look at it again — a nudge
  // to the hour slider or opening the graph sheet forced a redraw and
  // "fixed" it, which is what made this look like inconsistent/fake
  // values rather than a stale render.
  renderTable();
}

function meanFromHistoryDay(dayEntry, sourceId, day, conditionName) {
  const leadDays = day === 1 ? [1, 2] : day === 7 ? [6, 7] : [day - 1, day, day + 1];
  const values = leadDays
    .map(d => dayEntry.models?.[sourceId]?.[d]?.[conditionName])
    .filter(v => v !== null && v !== undefined);
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function renderHistoryStatus() {
  if (!historyStatus) return;
  historyStatus.classList.remove("is-error");

  if (state.history.status === "loading") {
    historyStatus.textContent = "Loading collected history…";
  } else if (state.history.status === "error") {
    historyStatus.textContent = `Collected history unavailable: ${state.history.error}`;
    historyStatus.classList.add("is-error");
  } else if (state.history.status === "ready") {
    if (state.history.shared) {
      historyStatus.textContent = `Corrections are shared by every device using this place, worked out each night from ${state.history.shared.dayCount} days of real history.`;
    } else if (state.history.areaMismatch) {
      historyStatus.textContent = "The daily-collected history is for a different postcode area, so it isn't used here — this area relies on its own one-off backfill instead.";
    } else {
      historyStatus.textContent = state.history.dayCount > 0
        ? `Real-source accuracy is built from ${state.history.dayCount} day${state.history.dayCount === 1 ? "" : "s"} collected automatically once a day.`
        : "No collected history yet — the daily Action hasn't run yet, or hasn't been set up.";
    }
  } else {
    historyStatus.textContent = "";
  }
}

// Replays a history-shaped file — { areaCode, days: { <date>: { actual,
// models: { <sourceId>: { <day 1-7>: {...} } } } } }, the exact shape
// both data/history.json (collect-weather.mjs, one area, daily) and
// data/backfill/<areaCode>.json (backfill-weather.mjs, many areas,
// monthly) already share — into (mean, actual) FFV samples. Shared by
// loadCommittedHistory below and backfillRealSourceHistory's
// precomputed-file path further down, so there's one implementation of
// "how a collected file becomes FFV samples", not two that could drift
// apart the way fetchHourlyForecast's blend logic once nearly did (see
// applyHourlyBlend's own comment).
function applyHistoryFileToFFV(data, store, eligStore) {
  let samplesAdded = 0;
  Object.keys(data.days || {}).forEach(date => {
    const dayEntry = data.days[date];
    if (!dayEntry.actual) return;

    realSourceIds().forEach(sourceId => {
      if (!dayEntry.models?.[sourceId]) return;

      [...REAL_DATA_CONDITIONS, ...LEARN_ONLY_CONDITIONS].forEach(conditionName => {
        const actual = dayEntry.actual[conditionName];
        if (actual === null || actual === undefined) return;

        for (let day = 1; day <= 7; day++) {
          const mean = meanFromHistoryDay(dayEntry, sourceId, day, conditionName);
          if (mean === null || mean === undefined) continue; // 0 is scored, see recordFFVSample
          recordFFVSample(store, conditionName, sourceId, day, mean, actual, eligStore, date);
          samplesAdded += 1;
        }
      });
    });
  });
  return samplesAdded;
}

// ---- Shared corrections (Nov 2026) ----
// GitHub works out every shared place's corrections nightly
// (scripts/build-shared-ffv.mjs, using this file's own
// applyHistoryFileToFFV) and publishes data/shared-ffv/<area>.json.
// Where one exists it replaces this device's own learnt corrections for
// the nine Open-Meteo sources, so every device shows the same figures
// for the same place. Met Office Spot is still learnt on the device.
// If the file can't be reached, the last set applied stays in use.
const SHARED_FFV_DIR = "./data/shared-ffv/";
// Fresh enough to replace what's here; older than this and the nightly
// job has evidently stopped, so it's ignored rather than trusted.
const SHARED_FFV_MAX_AGE_MS = 21 * 24 * 60 * 60 * 1000;

function sharedFfvStampKey(areaCode) {
  return `forecast-compare:sharedFfvApplied:${areaCode}`;
}

function sharedFfvAppliedStamp(areaCode) {
  try { return localStorage.getItem(sharedFfvStampKey(areaCode)); } catch { return null; }
}

// Returns { data, changed } when a usable shared file exists for the
// current area (changed: it differed from what this device last
// applied), or null when there isn't one.
async function loadSharedFfv() {
  const areaCode = state.areaCode;
  if (!areaCode) return null;
  let data;
  try {
    const res = await fetchWithTimeout(`${SHARED_FFV_DIR}${encodeURIComponent(areaCode)}.json`, { cache: "no-cache" }, 15000);
    if (!res.ok) return null;
    data = await res.json();
  } catch {
    return null;
  }
  if (data?.version !== 1 || data.areaCode !== areaCode || !data.ffv || !data.elig) return null;
  if (!(Date.now() - Date.parse(data.updated) < SHARED_FFV_MAX_AGE_MS)) return null;
  if (state.areaCode !== areaCode) return null; // place changed while fetching

  const changed = sharedFfvAppliedStamp(areaCode) !== data.updated;
  if (changed) {
    const store = loadFFVStore(areaCode);
    const eligStore = loadEligibilityStore(areaCode);
    const realIds = realSourceIds();
    [store, eligStore].forEach(target => {
      Object.values(target).forEach(bySource => realIds.forEach(id => { delete bySource[id]; }));
    });
    const copyInto = (target, from) => {
      Object.entries(from).forEach(([conditionName, bySource]) => {
        target[conditionName] ??= {};
        Object.entries(bySource).forEach(([id, value]) => {
          if (realIds.includes(id)) target[conditionName][id] = value;
        });
      });
    };
    copyInto(store, data.ffv);
    copyInto(eligStore, data.elig);
    saveFFVStore(areaCode, store);
    saveEligibilityStore(areaCode, eligStore);
    try { localStorage.setItem(sharedFfvStampKey(areaCode), data.updated); } catch { /* storage full or blocked */ }
  }
  return { data, changed };
}

// Re-runs the hourly blend with new corrections, if the front page's
// figures are already showing (same as a late Met Office Spot result).
function reblendHourly() {
  if (state.hourly?.lastInputs && state.hourly.status === "ready") {
    const { perSource, sharedTimes, extras } = state.hourly.lastInputs;
    applyHourlyBlend(perSource, sharedTimes, extras);
    if (typeof renderHeadline === "function" && headlineGrid) renderHeadline();
  }
}

async function loadCommittedHistory() {
  const gen = loadLocationGeneration;
  if (!state.areaCode) return;

  const shared = await loadSharedFfv();
  if (loadSupersededSince(gen)) return;
  if (shared) {
    state.history.status = "ready";
    state.history.error = null;
    state.history.areaMismatch = false;
    state.history.shared = { dayCount: shared.data.dayCount, to: shared.data.to };
    state.history.dayCount = shared.data.dayCount;
    renderHistoryStatus();
    renderTable();
    if (shared.changed) reblendHourly();
    return;
  }
  state.history.shared = null;
  // This area has used shared corrections before but the file couldn't
  // be reached just now: keep them, rather than rebuilding over them.
  if (sharedFfvAppliedStamp(state.areaCode)) return;

  state.history.status = "loading";
  state.history.error = null;
  state.history.areaMismatch = false;
  renderHistoryStatus();

  try {
    const res = await fetchWithTimeout(HISTORY_URL, { cache: "no-store" });
    if (!res.ok) throw new Error("history.json not found");
    const data = await res.json();
    if (loadSupersededSince(gen)) return;

    // This file is only ever collected for ONE fixed postcode area (set
    // once via the GitHub Action's secrets) — it is not per-visitor. If
    // the current postcode's area doesn't match, applying it anyway
    // would silently treat one location's real weather history as
    // another's. Skip it entirely rather than risk that; this area's
    // real-source accuracy then relies solely on its own one-off
    // backfill (see anyRealSourceHasHistory / backfillRealSourceHistory)
    // instead of the shared daily collection.
    if (!data.areaCode || data.areaCode !== state.areaCode) {
      state.history.status = "ready";
      state.history.dayCount = 0;
      state.history.areaMismatch = true;
      renderHistoryStatus();
      renderTable();
      return;
    }

    const dayCount = Object.keys(data.days || {}).length;

    const store = loadFFVStore(state.areaCode);
    const eligStore = loadEligibilityStore(state.areaCode);
    // Rebuild every real source's entries from scratch — this file is the
    // single source of truth for them, so a partial/incremental merge
    // would risk exactly the double-counting this mechanism exists to avoid.
    Object.keys(CONFIG.conditions).forEach(conditionName => {
      realSourceIds().forEach(sourceId => {
        if (store[conditionName]) delete store[conditionName][sourceId];
        if (eligStore[conditionName]) delete eligStore[conditionName][sourceId];
      });
    });

    applyHistoryFileToFFV(data, store, eligStore);

    saveFFVStore(state.areaCode, store);
    saveEligibilityStore(state.areaCode, eligStore);
    state.history.status = "ready";
    state.history.dayCount = dayCount;
  } catch (err) {
    if (loadSupersededSince(gen)) return;
    state.history.status = "error";
    state.history.error = err.message || "Could not load collected history";
  }

  renderHistoryStatus();
  renderTable();
}

// Geocodes once, then kicks off Actual and the live Met Office fetch from
// the same coordinates rather than each resolving location separately.
function anyRealSourceHasHistory() {
  if (!state.areaCode) return false;
  const store = loadFFVStore(state.areaCode);
  return realSourceIds().some(sourceId =>
    Object.keys(CONFIG.conditions).some(conditionName => {
      const bySource = store[conditionName]?.[sourceId];
      if (!bySource) return false;
      return Object.values(bySource).some(entry => entry.count > 0);
    })
  );
}

// Guards against overlapping runs of loadLocationData — with NINE real
// sources now fetched (each sequentially awaited inside
// fetchHourlyForecast/fetchRealSourceLive), a single full load can
// genuinely take long enough that the 30-second retry timer, the
// "online" listener, or a rapid re-tap of Update could start a SECOND
// run before the first has finished. Both would then be writing into
// the same shared state.hourly/state.actual/state.realSources fields at
// once, and whichever happened to finish last would silently overwrite
// the other's — for Rain's running total specifically, this could show
// as the figure appearing to climb, then snap to a smaller "final"
// number once every overlapping run had actually settled. Any call
// while one is already in flight just reuses that same in-flight
// promise instead of starting a second, competing run.
let loadLocationDataPromise = null;
let loadLocationPromisePostcode = null;
let loadLocationQueuedPostcode = null;
let loadLocationGeneration = 0;

// 21 Nov 2026: switching place while the previous place was still
// loading (opening the app and straight away tapping the place chip)
// left the new place stuck: the switch queued behind the whole old
// load (up to ~20 Open-Meteo calls, each allowed 20s), the old load's
// late results were written into the shared state under the new
// place's name, and its snapshot could then be cached under the wrong
// place, so the map strip and figures jumped back to the old location.
// Now a switch starts the new load straight away and bumps the
// generation; every fetcher captures the generation when it starts and
// drops its result if a newer load has begun since.
function loadSupersededSince(gen) {
  return gen !== loadLocationGeneration;
}

// This used to race the real fetch against a timeout and, when the
// timeout won, treat the real fetch as abandoned — freeing
// loadLocationDataPromise back to null even though the real work was
// STILL genuinely running in the background. That was the actual cause
// of the flickering: the freed guard let the 30-second background retry
// (and any other trigger) start a brand new, fully independent second
// fetch on top of the still-running first one — and with six real
// sources now fetched, sometimes a third or fourth — each eventually
// finishing at its own staggered time and overwriting whatever the
// previous one had just shown, which is exactly the repeated
// error/data/error/different-data cycling that could take minutes to
// finally settle.
//
// This version never abandons the real request — loadLocationDataPromise
// stays pointing at it for as long as it's genuinely running, however
// long that takes, so the guard actually guards. The timer below only
// ever updates what's ON SCREEN if things are taking a while; it never
// starts a second fetch or gives up on the first one.
const LOAD_SLOW_WARNING_MS = 45000;

// Runs fn only once EVERY classic <script> on the page has executed.
//
// This exists because setTimeout(fn, 0) does NOT guarantee that, which
// is a genuinely easy thing to get wrong: a zero-delay timer queued
// while app.js is still executing can be run by the browser BETWEEN two
// following <script> tags, since the parser is free to yield there. In
// index.html, app.js is first and tide-ui.js is fourth — so a timer
// queued from app.js frequently fired while renderTideRow simply did
// not exist yet. The `typeof renderTideRow === "function"` guard at the
// call site then skipped it silently, with no error anywhere, and the
// tide card stayed hidden exactly as its static HTML defines it. That
// was reproducible on every page load after the first (the cache
// fast-path below is only taken when a recent snapshot exists), which
// is precisely the "tide vanishes after visiting Settings or the map"
// report.
//
// DOMContentLoaded is the event that actually means what was wanted
// here: it fires after the parser has finished and every classic script
// has run, so anything defined by any of them is guaranteed present.
// If the document has already finished parsing by the time this is
// called (any later, user-triggered switch), there is nothing to wait
// for and a plain timer is correct.
function whenAllScriptsReady(fn) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", fn, { once: true });
  } else {
    setTimeout(fn, 0);
  }
}

function loadLocationData(force = false) {
  // Skip the fetch ENTIRELY when a still-fresh cached snapshot already
  // covers this exact postcode — resetForLocationChange() (always called
  // immediately before this, by every caller: Switch button, saved-place
  // tap, header chip, geolocation, page bootstrap, and swiping between
  // saved places) already restored and painted it, a few lines up the
  // call stack. This is what turns the recent-location cache into a
  // genuine request-saving cache rather than only a "show something
  // instantly while still fetching anyway" one — see
  // RECENT_LOCATION_CACHE_MS's own comment for the full reasoning.
  // Every caller gets this for free without knowing anything about it;
  // none of them need to change.
  //
  // force=true (the headline's own refresh button — see
  // headlineRefreshButton below) skips this AND the precache check
  // inside fetchHourlyForecast, going straight to a genuine live fetch
  // regardless of either cache's age.
  if (!force) {
    const cache = loadRecentLocationCache();
    const snap = cache[state.postcode];
    if (snap && Date.now() - snap.cachedAt <= RECENT_LOCATION_CACHE_MS) {
      // Any load still running for another place must stop writing into
      // the state this snapshot has just restored.
      loadLocationGeneration++;
      loadLocationDataPromise = null;
      loadLocationPromisePostcode = null;
      // cloude:location-ready is normally dispatched from inside
      // runLoadLocationData() below, once a real fetch resolves — the
      // map strip (map-strip.js) has no other way to learn where to
      // re-centre itself, and this skip path bypasses that function
      // entirely. Without firing it here too, the strip silently kept
      // showing wherever it was before the switch — permanently, since
      // nothing else was ever going to prompt it to move — which is
      // exactly the "map strip doesn't match the place chip" bug this
      // fixes. state.lat/state.lon are already correct at this point
      // (restored from the very same cached snapshot by
      // resetForLocationChange(), just before this function was
      // called), so this is genuine, not a guess.
      // Deferred with setTimeout rather than dispatched immediately: on
      // a fresh page load (not just an in-page switch) this whole branch
      // runs synchronously as part of app.js's own top-level script
      // execution, which happens BEFORE the browser even reaches the
      // <script src="mapstrip3.js"> tag further down index.html.
      // Dispatching immediately meant the event fired and was gone
      // before mapstrip3.js's own listener had been registered to hear
      // it — the map strip then sat showing nothing until something
      // else nudged it. A zero-delay timeout runs only once every
      // script tag on the page has finished its own initial synchronous
      // execution, so every listener — mapstrip3.js's included — is
      // guaranteed to already be in place by the time this actually
      // fires.
      // Both the event dispatch AND the tide render below are deferred
      // into the same zero-delay timeout, for the same reason: on a
      // fresh page load (not just an in-page switch) this whole branch
      // runs synchronously as part of app.js's own top-level script
      // execution — which happens BEFORE the browser has reached
      // mapstrip3.js's <script> tag (so it hasn't registered its
      // listener yet) AND before tide-ui.js's <script> tag (so
      // renderTideRow doesn't exist as a function yet either — calling
      // it immediately here silently did nothing, every single time,
      // since `typeof renderTideRow` was "undefined" at this exact
      // point in the page's load sequence). A zero-delay timeout runs
      // only once every script tag on the page has finished its own
      // initial synchronous execution, so both the map strip's listener
      // and tide-ui.js's function are guaranteed to exist by the time
      // this actually fires.
      whenAllScriptsReady(() => {
        document.dispatchEvent(new CustomEvent("cloude:location-ready", { detail: { lat: state.lat, lon: state.lon } }));
        if (typeof renderTideRow === "function") renderTideRow();
        // Redraw the headline cells too. On this fast path the cells were
        // first drawn from the saved snapshot while app.js was still
        // loading, before sunvis.js (which builds the Visibility and
        // Sunrise/set cells) existed, so those two cells were silently
        // left out. Nothing else redraws the headline on this path, so
        // they stayed missing: the 9 Nov "Visibility vanishes after
        // visiting the map or Callout, back after a relaunch" report (a
        // relaunch usually finds the snapshot too old for this path and
        // takes the full load instead, which draws after everything has
        // loaded). Same cause and same cure as the earlier tide fix just
        // above.
        if (typeof renderHeadline === "function") renderHeadline();
      });
      return Promise.resolve();
    }
  }

  // Only ever one fetch actually runs at a time — every fetch function
  // (fetchActualWeather, fetchRealSourceLive, fetchHourlyForecast)
  // writes straight into this same shared state.actual/state.realSources/
  // state.hourly, so two genuinely concurrent fetches for two DIFFERENT
  // places could interleave their writes into that one shared object —
  // reopening the exact "flash of mixed-up data" problem fixed earlier,
  // just via a new route.
  //
  // But a switch that arrives while another is still in flight is
  // QUEUED rather than dropped — remembered here, and automatically
  // re-issued the moment the current fetch finishes. Before this, it was
  // silently discarded entirely: nothing else ever re-triggered it, so a
  // second place switched to quickly could get stuck on "Loading
  // weather…" indefinitely, only recovering if something else happened
  // to nudge it (a manual retry, or switching away and back again).
  // resetForLocationChange has already updated what's ON SCREEN for the
  // new place immediately either way (its cached snapshot, or a plain
  // loading state) — queueing only affects how soon its FRESH data
  // actually arrives, never what's shown in the meantime.
  //
  // A forced refresh that arrives mid-flight is queued the same way —
  // its own "force" doesn't carry through the requeue below, so it
  // falls back to normal caching rules on retry. Rare in practice (the
  // button is only reachable when the page is already showing settled
  // data, i.e. nothing mid-flight), and not worth the extra complexity
  // of threading force through the requeue for that edge case alone.
  // Same place already loading: share that load. A DIFFERENT place
  // starts now rather than queueing behind it (see loadSupersededSince).
  if (loadLocationDataPromise && loadLocationPromisePostcode === state.postcode) {
    return loadLocationDataPromise;
  }

  const myGeneration = ++loadLocationGeneration;
  const myPostcode = state.postcode;
  loadLocationPromisePostcode = myPostcode;
  loadLocationQueuedPostcode = null;

  const warnTimeoutId = setTimeout(() => {
    // Only touches the display if this is still the current attempt for
    // whatever place is actually on screen right now.
    if (loadLocationGeneration === myGeneration && state.postcode === myPostcode) {
      state.actual.status = "error";
      state.actual.error = "Taking longer than usual to load — still trying in the background.";
      renderActualStatus();
      renderTable();
    }
  }, LOAD_SLOW_WARNING_MS);

  const thisLoad = runLoadLocationData(force, myGeneration).finally(() => {
    clearTimeout(warnTimeoutId);
    // Only clear the bookkeeping if a newer load hasn't replaced it.
    if (loadLocationDataPromise === thisLoad) {
      loadLocationDataPromise = null;
      loadLocationPromisePostcode = null;
    }
  });
  loadLocationDataPromise = thisLoad;

  return thisLoad;
}

async function runLoadLocationData(force = false, gen = loadLocationGeneration) {
  // Captured up front so a late-arriving result from an abandoned or
  // timed-out request can tell it's been superseded by a newer switch —
  // and skip committing/rendering itself over the newer, correct data.
  const requestedFor = state.postcode;
  try {
    const { lat, lon, label, areaCode } = await resolveLocation(state.postcode);

    // resolveLocation is itself a network round-trip (postcodes.io or
    // Open-Meteo's geocoder) — if a newer switch has already taken over
    // by the time this one resolves, committing these coordinates to the
    // shared state.lat/lon/areaCode anyway would silently overwrite
    // whatever the CURRENT, correctly-displayed location is using with
    // this old, now-irrelevant one's. Every fetch below reads lat/lon
    // straight off this closure (not back off state), so nothing past
    // this point actually needs the shared fields updated to keep
    // running correctly for THIS request — checking here rather than
    // only after the fetches finish (as below) closes the gap where a
    // slow, superseded resolve could corrupt a newer, already-displayed
    // location's identity for anything else that reads state.areaCode in
    // the meantime (FFV lookups, the eligibility store, and so on).
    if (state.postcode !== requestedFor || loadSupersededSince(gen)) return;

    state.lat = lat;
    state.lon = lon;
    state.areaCode = areaCode;
    state.actual.coordLabel = label;
    // The chip may currently be showing a bare "51.13, -2.99" (or
    // nothing at all, on first paint) — this is what actually replaces
    // it with the reverse-geocoded name the instant it's known, rather
    // than waiting for the weather fetches below (which can take
    // noticeably longer) to finish first.
    renderPlaceChip();
    // Tide and fishing depend on none of the fetches below — not the
    // headline forecast, not the nine parallel FFV accuracy-tracking
    // calls, nothing. They only get their own coordinates and hit their
    // own, entirely separate sources (EA/Admiralty for tide, Open-Meteo
    // wind/pressure for fishing). Previously they were only ever reached
    // via renderHeadlineGrid at the very end of this function, meaning
    // every launch made them wait behind the full Promise.all below —
    // up to eleven unrelated fetches — for no correctness reason at all.
    // Firing them here, right when lat/lon become known, lets both start
    // their own (independently cached) work immediately. renderTideRow
    // cascades into renderFishingRow itself. The later call still made
    // from renderHeadlineGrid becomes a cheap, harmless re-render of
    // whatever's now settled — getOrBuildTideFit/fetchFishingForecast
    // already coalesce a second call while the first's still in flight,
    // so this never triggers a duplicate fetch.
    if (typeof renderTideRow === "function") renderTideRow();
    await Promise.all([
      fetchActualWeather(lat, lon),
      ...REAL_SOURCES.map(({ id, model }) => fetchRealSourceLive(id, model, lat, lon)),
      fetchMoSpot(lat, lon),
      loadCommittedHistory(),
      fetchHourlyForecast(lat, lon, force)
    ]);

    // Superseded: a newer load owns the shared state now, so nothing
    // here is this place's any more — don't render it and don't cache
    // it (caching it under requestedFor is what made a later switch
    // back "jump" to the wrong location, 21 Nov 2026).
    if (state.postcode !== requestedFor || loadSupersededSince(gen)) return;

    // The map strip (map-strip.js, front page only) starts its own,
    // separate fetch here — deliberately AFTER the actual weather above
    // has already landed, not alongside it, so a slow map fetch can
    // never delay the headline figures someone actually came for. Fired
    // as a DOM event rather than a direct function call so this file
    // doesn't need to know map-strip.js exists at all; on any other page
    // there's simply no listener and this is a no-op.
    document.dispatchEvent(new CustomEvent("cloude:location-ready", { detail: { lat, lon } }));

    // Saved start: the fresh load has finished. If it actually got data,
    // it replaces the saved forecast; if it failed (no signal, say), the
    // saved forecast stays, marked "not updated" instead of "updating".
    if (savedStartView) {
      if (freshLoadGotData()) savedStartView = null;
      else savedStartView.failed = true;
    }

    // Mark the display settled and cache the snapshot HERE — the moment
    // the data itself is complete — rather than only at the very bottom
    // of this function, after all the bookkeeping below has finished.
    //
    // This was a real and badly-timed gap. Everything below is
    // bookkeeping, and some of it (the one-off backfill for a genuinely
    // new area) is many more network round trips that can run for a long
    // time on a real connection. Until it finished, currentDisplayIsComplete
    // stayed false and no snapshot was written — so a place that had
    // visibly finished loading on screen still had nothing cached for it.
    // Switching to it (swipe, chip, saved-place tap) therefore found no
    // snapshot, took the cold path, blanked the headline, and re-fetched
    // everything from scratch: measured at 6-10s even against a fast
    // local mock, and far worse on a phone. From the outside that reads
    // as "the chip name changed and nothing else did".
    //
    // The superseded branch a few lines above ALREADY caches at exactly
    // this point, for exactly this reason ("this fetch genuinely
    // completed for requestedFor"). The same is just as true when the
    // request was not superseded — so this makes the two paths agree
    // rather than leaving the normal, successful case as the only one
    // that waits.
    //
    // The identical block at the bottom of this function is deliberately
    // left in place: it re-renders and re-caches once the bookkeeping has
    // genuinely finished, refreshing the snapshot's timestamp. This is a
    // strictly earlier addition, not a move.
    currentDisplayIsComplete = true;
    renderActualStatus();
    renderRealSourceStatus();
    renderHeadline();
    renderTable();
    cacheCurrentLocationSnapshot();

    // Everything from here on is bookkeeping (learning FFV, and the
    // one-off backfill for a genuinely new area) rather than data the
    // page needs to show. If any of it throws, the fetches above still
    // succeeded — so the render at the bottom must still run with
    // whatever real data did load, rather than being skipped entirely.
    // Previously an error here fell through to the outer catch, which
    // only shows a status message (and only on pages that have that
    // element) without ever redrawing the headline/table — leaving the
    // page stuck showing stale/placeholder figures with no visible sign
    // anything had gone wrong.
    try {
      if (loadSupersededSince(gen)) return;
      updateFFVHistory();

      // First time this postcode area has ever been seen (no real-source
      // samples at all yet, even after the committed-history replay
      // above): pull a year of real history automatically for every real
      // source rather than leaving it to be found via the advanced
      // backfill button. Only ever fires once per area — after it runs,
      // count > 0 and this is skipped on future loads.
      if (!anyRealSourceHasHistory()) {
        await backfillRealSourceHistory();
      }

      // Refresh which sources currently count as underperforming here —
      // cheap (pure localStorage math, no fetching) and needs to run on
      // every page, not just Compare, so the front page's escalation
      // banner always reflects the latest accuracy comparison too.
      syncUnderperformFlags();

      // One snapshot of the app's own merged accuracy per calendar day —
      // must run after updateFFVHistory() above, which is what actually
      // records today's samples into appAccuracyStore in the first place.
      updateAccuracyTrend();
    } catch (bookkeepingErr) {
      console.error("FFV bookkeeping failed (data itself still loaded fine):", bookkeepingErr);
    }

    if (state.postcode !== requestedFor || loadSupersededSince(gen)) return; // superseded partway through bookkeeping — same reasoning as above

    // The final render of a load always reveals what was actually
    // fetched — this is what currentDisplayIsComplete flips true for,
    // marking the display as genuinely settled for this postcode from
    // here on, protected from being blanked by anything else that
    // happens to trigger a render afterwards.
    currentDisplayIsComplete = true;
    renderActualStatus();
    renderRealSourceStatus();
    renderTable();
    cacheCurrentLocationSnapshot();
  } catch (err) {
    if (state.postcode !== requestedFor || loadSupersededSince(gen)) return; // the newer request's own success/error handling owns the display now
    state.actual.status = "error";
    state.actual.error = err.message || "Could not resolve location";
    renderActualStatus();
    renderTable();
    if (savedStartView) { savedStartView.failed = true; renderHeadline(); }
  }
}

// Actual can only ever be past or today — the array is never extended
// into the future (there's nothing to fetch: it hasn't happened), so any
// future rollbackDays correctly falls outside these bounds.
function actualIndexForRollback(rollbackDays) {
  if (rollbackDays < 0) return null;
  const idx = state.actual.dates.length - 1 - rollbackDays;
  return idx >= 0 && idx < state.actual.dates.length ? idx : null;
}

function actualValueFor(conditionName, rollbackDays) {
  const idx = actualIndexForRollback(rollbackDays);
  if (idx === null) return null;

  switch (conditionName) {
    case "rain":
      return state.actual.precipitation_sum[idx];
    case "cloudLow":
      return state.actual.cloudLow_mean[idx];
    case "cloudMid":
      return state.actual.cloudMid_mean[idx];
    case "cloudHigh":
      return state.actual.cloudHigh_mean[idx];
    case "wind":
      return state.actual.windspeed_10m_max[idx];
    case "temperature": {
      const max = state.actual.temperature_2m_max[idx];
      const min = state.actual.temperature_2m_min[idx];
      return max !== null && min !== null ? (max + min) / 2 : null;
    }
    case "sunshine": {
      const seconds = state.actual.sunshine_duration[idx];
      return seconds !== null && seconds !== undefined ? seconds / 3600 : null;
    }
    case "uv":
      return state.actual.uv_index_max[idx];
    case "pressure":
      return state.actual.pressure_mean[idx];
    case "soilTemperature":
      return state.actual.soilTemp_mean[idx];
    case "dewPoint":
      return state.actual.dewPoint_mean[idx];
    case "feelsLike":
      return state.actual.feelsLike_mean[idx];
    default:
      return null;
  }
}

// Each real source's live window spans MAX_ROLLBACK days back through
// MAX_FUTURE days ahead (see fetchRealSourceLive) — wider than Actual's,
// since it also carries today's live forecast for upcoming dates. Index
// MAX_ROLLBACK is always "today", same convention as
// actualIndexForRollback but over a longer array.
function realSourceIndexForRollback(sourceId, rollbackDays) {
  const idx = MAX_ROLLBACK - rollbackDays;
  const dates = state.realSources[sourceId]?.dates ?? [];
  return idx >= 0 && idx < dates.length ? idx : null;
}

// Real value for a given source/condition/lead-day/target-date, or null
// if not loaded, not covered, or out of the fetched window.
function realSourceValueFor(sourceId, conditionName, day, rollbackDays) {
  const slot = state.realSources[sourceId];
  if (!slot || slot.status !== "ready" || day > 7) return null;
  const idx = realSourceIndexForRollback(sourceId, rollbackDays);
  if (idx === null) return null;
  const byDay = slot.byLeadDay[day];
  if (!byDay) return null;

  switch (conditionName) {
    case "rain": return byDay.precip[idx] ?? null;
    case "wind": return byDay.wind[idx] ?? null;
    case "cloudLow": return byDay.cloudLow[idx] ?? null;
    case "cloudMid": return byDay.cloudMid[idx] ?? null;
    case "cloudHigh": return byDay.cloudHigh[idx] ?? null;
    case "temperature": return byDay.tempAvg[idx] ?? null;
    case "pressure": return byDay.pressure[idx] ?? null;
    case "soilTemperature": return byDay.soilTemp[idx] ?? null;
    case "dewPoint": return byDay.dewPoint[idx] ?? null;
    case "feelsLike": return byDay.feelsLike[idx] ?? null;
    case "sunshine": return byDay.sunshine[idx] ?? null;
    default: return null;
  }
}

// Wind direction for a given real source — no demo source has direction
// data, so unlike speed there's no fallback here.
function realSourceWindDirectionFor(sourceId, day, rollbackDays) {
  const slot = state.realSources[sourceId];
  if (!slot || slot.status !== "ready" || day > 7) return null;
  const idx = realSourceIndexForRollback(sourceId, rollbackDays);
  if (idx === null) return null;
  const byDay = slot.byLeadDay[day];
  return byDay?.windDirection?.[idx] ?? null;
}

// Whether this source has genuine real data behind it for this
// condition. Shared between forecastValueFor (per-cell fallback) and the
// headline (which filters to real sources only, so demo noise can't
// dilute it).
function isRealSource(source, conditionName) {
  if (source.id === MO_SPOT_ID) return MO_SPOT_CONDITIONS.has(conditionName);
  return realSourceIds().includes(source.id) && REAL_DATA_CONDITIONS.has(conditionName);
}

// The single point where a cell's forecast value is decided: real data
// for Rain/Cloud (each band)/Wind/Temperature when it's loaded for this
// source, the demo formula for everything else (including a real
// source's own Sunshine/UV, and as a fallback while real data is
// loading or if it errors). Day > 7 always returns null for a real
// source rather than falling back to demo, so threeDayMean's day-7 edge
// case never mixes real and demo values in the same average — see
// threeDayMean below.
function forecastValueFor(day, source, conditionName, rollbackDays) {
  if (isRealSource(source, conditionName)) {
    if (day > 7) return null;
    const real = realSourceValueFor(source.id, conditionName, day, rollbackDays);
    if (real !== null) return real;
  }
  // No real figure (not issued yet, fetch failed, or a condition like UV
  // that no source forecasts): show nothing rather than an invented one.
  return null;
}

function renderRealSourceStatus() {
  if (!realSourceStatus) return;
  realSourceStatus.classList.remove("is-error");
  const errorOnly = realSourceStatus.classList.contains("status-error-only");

  const errored = REAL_SOURCES.filter(({ id }) => state.realSources[id].status === "error");
  const loading = REAL_SOURCES.filter(({ id }) => state.realSources[id].status === "loading");
  const ready = REAL_SOURCES.filter(({ id }) => state.realSources[id].status === "ready");

  if (errored.length > 0) {
    const names = errored.map(({ id }) => CONFIG.forecasters.find(f => f.id === id)?.name || id);
    realSourceStatus.textContent = `${names.join(", ")} real data unavailable — shown blank until it loads`;
    realSourceStatus.classList.add("is-error");
  } else if (errorOnly) {
    realSourceStatus.textContent = "";
  } else if (loading.length > 0) {
    realSourceStatus.textContent = "Loading real forecast data…";
  } else if (ready.length > 0) {
    const names = ready.map(({ id }) => CONFIG.forecasters.find(f => f.id === id)?.name || id);
    // Built from REAL_DATA_CONDITIONS itself rather than a hand-written
    // list — the hand-written version had already drifted stale before
    // Sunshine's own addition (it named only Rain/Cloud/Wind/Temperature,
    // missing Pressure/Soil Temp/Dew Point despite those already being
    // real). Reading the actual Set means this can't silently go out of
    // date again the next time a condition's real/demo status changes —
    // including Cloud's own later split into three separate bands.
    const realConditionNames = [...REAL_DATA_CONDITIONS].map(c => CONFIG.conditions[c].name);
    realSourceStatus.textContent =
      `Real data for ${realConditionNames.join(", ")} from: ${names.join(", ")}. No forecast UV from these sources.`;
  } else {
    realSourceStatus.textContent = "";
  }
}

function renderActualStatus() {
  if (headlineStatus) {
    headlineStatus.classList.remove("is-error");
    if (state.actual.status === "error") {
      headlineStatus.textContent = `Couldn't load weather: ${state.actual.error}${openMeteoErrorSuffix()}`;
      headlineStatus.classList.add("is-error");
      if (headlineStatusBlock) headlineStatusBlock.hidden = false;
    } else {
      headlineStatus.textContent = "";
      if (headlineStatusBlock) headlineStatusBlock.hidden = true;
    }
  }

  if (!actualStatus) return;
  actualStatus.classList.remove("is-error");
  const errorOnly = actualStatus.classList.contains("status-error-only");

  if (state.actual.status === "error") {
    actualStatus.textContent = `Actual weather unavailable: ${state.actual.error}`;
    actualStatus.classList.add("is-error");
  } else if (errorOnly) {
    actualStatus.textContent = "";
  } else if (state.actual.status === "loading") {
    actualStatus.textContent = "Loading actual weather…";
  } else if (state.actual.status === "ready") {
    const samples = ffvSampleTotal(state.condition);
    const ffvNote = samples > 0
      ? ` · FFV data: ${samples} sample${samples === 1 ? "" : "s"} for ${CONFIG.conditions[state.condition].name} in ${state.areaCode}`
      : "";
    actualStatus.textContent = `Actual weather via Open-Meteo for ${state.actual.coordLabel}${ffvNote}`;
  } else {
    actualStatus.textContent = "";
  }
}

// ---- Fudge Factor (FFV): 3-day mean of forecast values, corrected by a
// per-area, per-source, per-condition, per-lead-time ratio learned from
// past forecast-vs-actual comparisons. Stored in localStorage, keyed by
// postcode area so different gardens build their own correction history.

const FFV_MIN_SAMPLES = 3;
const FFV_RATIO_CLAMP = [0.1, 5]; // guards against near-zero means blowing up the ratio
const FFV_OFFSET_CLAMP = [-15, 15]; // °C or hPa — generous but rules out a single wild sample skewing things

// FFV used to be a plain lifetime average (every sample ever recorded
// counted equally) — a source's bias from 8 months ago held exactly as
// much sway as yesterday's. This makes it recency-weighted instead: an
// exponential moving average with roughly a 30-day "memory", so a source
// that's genuinely drifted (a model update, a change in local skew)
// gets picked up within about a month rather than being diluted by
// everything that came before. The classic N-period EMA smoothing
// constant, 2/(N+1), with N=30.
const FFV_EMA_ALPHA = 2 / (30 + 1);

// An existing entry (recorded before this change) has count/sumRatio/
// sumOffset but no ema fields yet — this seeds them ONCE from the
// lifetime average as a starting point, so switching to EMA doesn't
// throw away everything already learned; every sample after this point
// updates via the EMA blend instead of the plain running mean.
function ensureFFVEmaSeeded(entry) {
  if (entry.emaRatio === undefined) {
    entry.emaRatio = entry.count > 0 ? entry.sumRatio / entry.count : 1;
  }
  if (entry.emaOffset === undefined) {
    entry.emaOffset = entry.count > 0 ? entry.sumOffset / entry.count : 0;
  }
}

// Same recency-weighting, same reasoning, applied to the accuracy
// figures (raw and corrected error) rather than the correction itself —
// see recordFFVSample. Sharing FFV_EMA_ALPHA rather than a second
// constant is deliberate: there's no reason accuracy should have a
// shorter or longer memory than the correction it's judging.
const ACCURACY_EMA_ALPHA = FFV_EMA_ALPHA;

function ensureAccuracyEmaSeeded(entry) {
  if (entry.emaErrorRaw === undefined) {
    entry.emaErrorRaw = entry.count > 0 ? entry.sumAbsErrorRaw / entry.count : undefined;
  }
  if (entry.emaErrorCorrected === undefined) {
    entry.emaErrorCorrected = (entry.scoredCount ?? 0) > 0 ? entry.sumAbsErrorCorrected / entry.scoredCount : undefined;
  }
}

// Rain/Cloud (each band)/Wind are ratio quantities ("20% too high" is
// meaningful) so a multiplicative correction (mean × FFV) is right for
// them. Temperature in °C has no true zero — 20°C isn't "twice as hot"
// as 10°C — so a ratio correction can behave oddly near/below freezing.
// It gets an additive correction instead (mean + FFV), tracked as a
// separate running average alongside the ratio one, rather than
// reinterpreting.
function isRatioCondition(conditionName) {
  // Temperature, Pressure, Soil Temp, Dew Point, and Feels Like all sit
  // on scales without a practically-meaningful zero for this purpose —
  // same reasoning as Temperature/Pressure above, applied consistently
  // to every °C-scale condition since.
  return !["temperature", "pressure", "soilTemperature", "dewPoint", "feelsLike"].includes(conditionName);
}

function applyCorrection(mean, ffv, conditionName) {
  if (!isRatioCondition(conditionName)) return mean + ffv;
  // Cloud is a percentage: a factor above 1 must not push it past 100.
  return conditionName.startsWith("cloud") ? Math.min(100, mean * ffv) : mean * ffv;
}

// ---- In-memory read cache for the five per-area localStorage stores
// (FFV, eligibility, underperform, app-accuracy, accuracy-trend) ----
// Every one of these follows the exact same load-parses-JSON /
// save-stringifies-JSON shape, and every headline/table render calls
// several of them PER FORECASTER PER CONDITION — the Compare page alone
// re-derives Eligibility, FFV, and Underperform status for up to 20
// forecasters across 7 rows on every single render. None of that is a
// problem in isolation, but the Date and Hour sliders fire a full
// re-render on every "input" event while being dragged — not just on
// release — so a drag gesture could trigger this same expensive
// JSON.parse-from-localStorage fan-out dozens of times a second, on
// stores that only grow over a testing session (FFV/eligibility keep
// per-source-per-condition-per-day entries capped at 400). That's the
// real explanation for sliders, the "back to Cloude" link, and Compare's
// date scroller all feeling like they're wading through treacle: none of
// them are doing anything expensive themselves, they're just triggering
// a render that re-reads and re-parses megabytes' worth of localStorage
// from scratch, repeatedly, for data that hasn't actually changed since
// the last render.
//
// None of these five stores are ever mutated except through their own
// saveXStore() below (bookkeeping after a location load, or the
// Backfill action) — never read-modify-write via a stale intermediate,
// and never touched directly by anything else (Restore backup replaces
// localStorage wholesale but then forces a full page reload, which wipes
// this cache along with everything else in memory). So a simple
// per-areaCode cache, kept in sync by having saveXStore() write straight
// into it, is safe: a read either returns the same object last handed
// back for this areaCode (no disk hit at all), or — the first time this
// areaCode is asked for, or after a hard reload — does the one real
// parse and remembers it for next time.
const _perAreaStoreCache = new Map(); // "<kind>:<areaCode>" -> parsed store object

function cachedLoadStore(kind, areaCode, storageKey) {
  const cacheKey = `${kind}:${areaCode}`;
  if (_perAreaStoreCache.has(cacheKey)) return _perAreaStoreCache.get(cacheKey);
  let store;
  try {
    const raw = localStorage.getItem(storageKey);
    store = raw ? JSON.parse(raw) : {};
  } catch {
    store = {};
  }
  _perAreaStoreCache.set(cacheKey, store);
  return store;
}

function cachedSaveStore(kind, areaCode, storageKey, store) {
  _perAreaStoreCache.set(`${kind}:${areaCode}`, store);
  try {
    localStorage.setItem(storageKey, JSON.stringify(store));
  } catch {
    // Storage unavailable (e.g. private browsing) — this just won't
    // persist to the NEXT page load, but the cache above still keeps it
    // correct for the rest of THIS session rather than silently
    // reverting every read back to empty.
  }
}

function ffvStorageKey(areaCode) {
  return `forecast-compare:ffv:${areaCode}`;
}

function loadFFVStore(areaCode) {
  return cachedLoadStore("ffv", areaCode, ffvStorageKey(areaCode));
}

function saveFFVStore(areaCode, store) {
  cachedSaveStore("ffv", areaCode, ffvStorageKey(areaCode), store);
}

// ---- Eligibility: how many distinct CALENDAR DATES a source/condition
// pair has actually been compared against Actual for — kept as its own
// small store (separate from the FFV averages above) purely to avoid
// disturbing the existing day-keyed (1-7) shape those already use.
// This is deliberately dates, not sample count: updateFFVHistory can
// process the same rollback window more than once (e.g. reopening the
// app the same day), and a demo source has no backfill, so real time has
// to pass for this to grow — which is exactly what "2 weeks of data"
// should mean. Real sources cross the threshold immediately after their
// one-off backfill, since that already covers a year of distinct dates.
const ELIGIBILITY_MIN_DAYS = 14;

function eligibilityStorageKey(areaCode) {
  return `forecast-compare:eligibility:${areaCode}`;
}

function loadEligibilityStore(areaCode) {
  return cachedLoadStore("eligibility", areaCode, eligibilityStorageKey(areaCode));
}

function saveEligibilityStore(areaCode, store) {
  cachedSaveStore("eligibility", areaCode, eligibilityStorageKey(areaCode), store);
}

// ---- App's own accuracy ----
// Tracks how the app's own merged/weighted figure (the Compare table's
// "App" column) has actually done against real Actual — separate from
// any individual forecaster's FFV, since the merge isn't itself
// corrected against anything further (that would be circular); this is
// pure measurement, answering "is all this blending and weighting
// actually working?" rather than feeding back into it.
//
// Honest limitation: unlike real sources, there's no equivalent backfill
// for this — retroactively computing "what would the merge have said a
// year ago" would need the exact weights/eligibility that applied back
// then, which aren't preserved. So this only ever builds up from the
// same rolling 7-day live window everything else here uses, at roughly
// the same pace as a demo forecaster earning its own eligibility.
function appAccuracyStorageKey(areaCode) {
  return `forecast-compare:appAccuracy:${areaCode}`;
}

function loadAppAccuracyStore(areaCode) {
  return cachedLoadStore("appAccuracy", areaCode, appAccuracyStorageKey(areaCode));
}

function saveAppAccuracyStore(areaCode, store) {
  cachedSaveStore("appAccuracy", areaCode, appAccuracyStorageKey(areaCode), store);
}

// Recency-weighted the same way FFV itself is (see FFV_EMA_ALPHA below) —
// this used to be a plain lifetime average, which is exactly what the
// 370-day simulation exposed as misleading: a source (or, here, the
// app's own merge) that had a genuinely bad multi-month stretch would
// barely recover for MONTHS afterward even once behaving perfectly,
// because a few dozen good days can't meaningfully dilute a sum going
// back to day one. An EMA answers "how's it doing lately" instead of
// "how's it done ever", which is what "accuracy" should mean here.
function recordAppAccuracySample(store, conditionName, day, forecastValue, actual) {
  if (forecastValue === null || forecastValue === undefined) return;
  store[conditionName] ??= {};
  const entry = (store[conditionName][day] ??= { count: 0, sumAbsError: 0 });
  // An entry recorded before this change has count/sumAbsError but no
  // emaError yet — seed it ONCE from the lifetime average so switching
  // to EMA doesn't throw away everything already measured.
  if (entry.emaError === undefined) {
    entry.emaError = entry.count > 0 ? entry.sumAbsError / entry.count : undefined;
  }
  const error = Math.abs(forecastValue - actual);
  entry.emaError = entry.emaError === undefined ? error : FFV_EMA_ALPHA * error + (1 - FFV_EMA_ALPHA) * entry.emaError;
  entry.count += 1;
}

function appAccuracyStatsFor(conditionName) {
  if (!state.areaCode) return null;
  const store = loadAppAccuracyStore(state.areaCode);
  const byDay = store[conditionName];
  if (!byDay) return null;

  // Each lead-day (1-7) has its own EMA — combined here as a
  // count-weighted average across them, so a lead-day with barely any
  // samples yet doesn't pull the combined figure as hard as one with a
  // long track record.
  let count = 0, weightedSum = 0;
  Object.values(byDay).forEach(entry => {
    if (entry.emaError === undefined) {
      entry.emaError = entry.count > 0 ? entry.sumAbsError / entry.count : undefined;
    }
    count += entry.count;
    if (entry.emaError !== undefined) weightedSum += entry.emaError * entry.count;
  });
  if (count === 0) return null;
  return { count, avgError: weightedSum / count };
}

// ---- Accuracy over time ----
// appAccuracyStatsFor above only ever answers "what's the app's accuracy
// right now" — it has no memory of what that number used to be, so there
// was no way to see whether the merge is actually improving over time,
// which is a big part of the point of learning FFV in the first place.
// This keeps a separate, small time series: one snapshot of that same
// avgError per condition, once per calendar day, capped so it can't grow
// forever. Deliberately just the App's own merged figure rather than
// every individual forecaster too — that would multiply the storage and
// the graph's complexity a lot for a question ("is my blend of everyone
// actually getting better") this already answers on its own.
const ACCURACY_TREND_MAX_POINTS = 120; // roughly 4 months of daily snapshots

function accuracyTrendStorageKey(areaCode) {
  return `forecast-compare:accuracyTrend:${areaCode}`;
}

function loadAccuracyTrendStore(areaCode) {
  return cachedLoadStore("accuracyTrend", areaCode, accuracyTrendStorageKey(areaCode));
}

function saveAccuracyTrendStore(areaCode, store) {
  cachedSaveStore("accuracyTrend", areaCode, accuracyTrendStorageKey(areaCode), store);
}

// Appends today's snapshot for every condition that has an accuracy
// figure yet, once per calendar day (checked against the series' own
// last entry, not a separate "last run" flag, so it self-corrects if a
// day is skipped rather than drifting out of step with what's actually
// stored). Called once per page load, after updateFFVHistory() has
// already recorded today's samples into appAccuracyStore.
function updateAccuracyTrend() {
  if (!state.areaCode) return;
  const today = isoDate(new Date());
  const store = loadAccuracyTrendStore(state.areaCode);
  let changed = false;

  Object.keys(CONFIG.conditions).forEach(conditionName => {
    const stats = appAccuracyStatsFor(conditionName);
    if (!stats) return;
    const series = (store[conditionName] ??= []);
    if (series.length && series[series.length - 1].date === today) return; // already snapshotted today
    const point = { date: today, avgError: stats.avgError };
    // rawAvgError may not exist yet (e.g. right after a reset, before any
    // forecaster has raw history again) — omit the key entirely rather
    // than storing null, so renderAccuracyTrend can tell "no data yet"
    // apart from a genuine zero when it draws the raw-average line.
    const rawAvgError = rawAverageErrorFor(conditionName);
    if (rawAvgError !== null) point.rawAvgError = rawAvgError;
    series.push(point);
    if (series.length > ACCURACY_TREND_MAX_POINTS) {
      series.splice(0, series.length - ACCURACY_TREND_MAX_POINTS);
    }
    changed = true;
  });

  if (changed) saveAccuracyTrendStore(state.areaCode, store);
}

function markDateSeen(eligStore, conditionName, sourceId, dateKey) {
  if (!dateKey) return;
  eligStore[conditionName] ??= {};
  eligStore[conditionName][sourceId] ??= {};
  eligStore[conditionName][sourceId][dateKey] = true;
  // Cap so a long-running real source's entry can't grow forever —
  // nothing beyond ELIGIBILITY_MIN_DAYS is ever needed for the threshold
  // check, so trimming the oldest dates loses nothing meaningful.
  const keys = Object.keys(eligStore[conditionName][sourceId]);
  if (keys.length > 400) {
    keys.sort().slice(0, keys.length - 400).forEach(k => delete eligStore[conditionName][sourceId][k]);
  }
}

function daysSeenCount(eligStore, conditionName, sourceId) {
  return Object.keys(eligStore[conditionName]?.[sourceId] ?? {}).length;
}

function daysSeenFor(source, conditionName) {
  if (!state.areaCode) return 0;
  return daysSeenCount(loadEligibilityStore(state.areaCode), learntConditionFor(conditionName), source.id);
}

// Whether this source has earned a place in the live merge/Compare view
// for this condition yet — see ELIGIBILITY_MIN_DAYS above. Deliberately
// separate from ffvFor's own FFV_MIN_SAMPLES gate (which only asks "is
// there enough to compute a correction at all") — this is the stricter,
// user-facing "has this been watched for two weeks" bar.
function isForecasterEligible(source, conditionName) {
  return daysSeenFor(source, conditionName) >= ELIGIBILITY_MIN_DAYS;
}

// 3-day mean for a given day-out row, at whatever target date the current
// rollback resolves to. Day 1 averages with day 2 only (no "day 0"
// forecast exists). Day 7 tries an invisible day 8 point — for demo
// sources that's just the formula one step further out; for real Met
// Office data there's no day-8 lead time, so forecastValueFor returns
// null for it and this quietly falls back to a 2-point mean instead,
// without ever mixing real and demo values in the same average.
function threeDayMean(day, source, conditionName, rollbackDays) {
  const days = day === 1 ? [1, 2] : day === 7 ? [6, 7, 8] : [day - 1, day, day + 1];
  const values = days
    .map(d => forecastValueFor(d, source, conditionName, rollbackDays))
    .filter(v => v !== null && v !== undefined);
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function clampRatio(ratio) {
  return Math.min(FFV_RATIO_CLAMP[1], Math.max(FFV_RATIO_CLAMP[0], ratio));
}

function clampOffset(offset) {
  return Math.min(FFV_OFFSET_CLAMP[1], Math.max(FFV_OFFSET_CLAMP[0], offset));
}

// Records one (mean, actual) sample into the FFV store, extended to also
// track accuracy: the raw error is straightforward (|mean - actual|).
// The corrected error is scored using the FFV as it stood BEFORE this
// sample is folded in — an honest, non-circular "how would today's
// correction have done on this one" rather than retroactively applying
// the final FFV to old data. Scoring only starts once FFV_MIN_SAMPLES is
// already met, since there's no meaningful correction before that.
//
// Both error figures are EMA-tracked (see FFV_EMA_ALPHA), same as the
// correction itself — this used to be a plain lifetime average, which a
// 370-day simulation showed was genuinely misleading: a source that had
// one bad multi-month stretch stayed flagged as underperforming for
// months after it had gone back to being perfectly fine, since a lifetime
// sum can't be meaningfully diluted by a comparatively short good streak.
// An EMA answers "how's it been doing lately", which is what both the
// Accuracy table and the underperformance check actually want to know.
//
// Ratio conditions learn from running TOTALS (23 Nov 2026). Before, each
// day's actual/forecast was worked out and those daily ratios averaged.
// That average is lopsided: a day forecast 0.3 mm that saw 3 mm counts as
// "10x too low" (capped at 5), a day forecast 6 mm that saw 3 mm only as
// "0.5x". At TA7 the learned rain factors came out at 1.3-1.9 when the
// models' own totals were within about 10% of what fell, so the
// correction was turning near-right forecasts into over-forecasts (55-day
// replay against EA gauges: 214 mm forecast vs 166 mm fell). Now each
// entry keeps a recency-weighted running total of forecasts (emaForecast)
// and of actuals (emaActual), and the factor is one divided by the other.
// A 0 mm forecast is simply part of the total, so dry calls (right or
// wrong) are learned from properly too. While a source's running
// forecast total is tiny (a long dry spell), the factor is held where it
// was rather than divided by almost nothing. Additive conditions
// (temperature etc.) are unchanged: the average offset was already right.
const RATIO_FORECAST_FLOOR = { rain: 0.2, sunshine: 0.2, wind: 0.5, cloudLow: 1, cloudMid: 1, cloudHigh: 1, cloudTotal: 1 };

function recordFFVSample(store, conditionName, sourceId, day, mean, actual, eligStore, dateKey) {
  if (mean === null || mean === undefined || !Number.isFinite(mean)) return;
  if (eligStore) markDateSeen(eligStore, conditionName, sourceId, dateKey);

  store[conditionName] ??= {};
  store[conditionName][sourceId] ??= {};
  const entry = (store[conditionName][sourceId][day] ??= {
    count: 0,
    sumRatio: 0,
    sumOffset: 0,
    sumAbsErrorRaw: 0,
    scoredCount: 0,
    sumAbsErrorCorrected: 0
  });
  ensureFFVEmaSeeded(entry);
  ensureAccuracyEmaSeeded(entry);

  const rawError = Math.abs(mean - actual);
  entry.emaErrorRaw = entry.emaErrorRaw === undefined ? rawError : ACCURACY_EMA_ALPHA * rawError + (1 - ACCURACY_EMA_ALPHA) * entry.emaErrorRaw;

  if (entry.count >= FFV_MIN_SAMPLES) {
    const currentFFV = isRatioCondition(conditionName) ? entry.emaRatio : entry.emaOffset;
    const correctedError = Math.abs(applyCorrection(mean, currentFFV, conditionName) - actual);
    entry.emaErrorCorrected = entry.emaErrorCorrected === undefined ? correctedError : ACCURACY_EMA_ALPHA * correctedError + (1 - ACCURACY_EMA_ALPHA) * entry.emaErrorCorrected;
    entry.scoredCount += 1;
  }

  if (isRatioCondition(conditionName)) {
    // An entry from before this change: start the totals so they give
    // its old factor back, weighted as a single 1-unit day, so new days
    // take over quickly. (Real sources are rebuilt from history anyway.)
    if (entry.emaForecast === undefined && entry.count > 0) {
      entry.emaForecast = 1;
      entry.emaActual = entry.emaRatio;
    }
    entry.emaForecast = entry.emaForecast === undefined ? mean : FFV_EMA_ALPHA * mean + (1 - FFV_EMA_ALPHA) * entry.emaForecast;
    entry.emaActual = entry.emaActual === undefined ? actual : FFV_EMA_ALPHA * actual + (1 - FFV_EMA_ALPHA) * entry.emaActual;
    const floor = RATIO_FORECAST_FLOOR[conditionName] ?? 0.1;
    if (entry.emaForecast > floor) entry.emaRatio = clampRatio(entry.emaActual / entry.emaForecast);
    else if (entry.count === 0) entry.emaRatio = 1;
  } else {
    const newOffset = clampOffset(actual - mean);
    // EMA blend — the very first sample simply becomes the starting value
    // rather than being diluted by the neutral 0 default.
    entry.emaOffset = entry.count === 0 ? newOffset : FFV_EMA_ALPHA * newOffset + (1 - FFV_EMA_ALPHA) * entry.emaOffset;
  }

  // Kept for eligibility gating and as the one-time seed for an entry
  // recorded before the EMA change — not used for the correction itself.
  if (mean !== 0) entry.sumRatio += clampRatio(actual / mean);
  entry.sumOffset += clampOffset(actual - mean);
  entry.count += 1;
}

// Sweeps every rollback position with a known Actual value and folds each
// (mean, actual) pair into the running per-day FFV average for this area,
// for every DEMO source. Real sources are deliberately excluded here —
// their FFV data comes from the committed history file instead (see
// loadCommittedHistory), which is the single, de-duplicated source of
// truth for them. Re-running this for the same rollback window on every
// page load WOULD double-count if real sources were included, since a
// revisit re-adds the same days; the committed-history replay avoids
// that by rebuilding from scratch each time rather than incrementing.
//
// Demo sources don't get that same protection, though — this function's
// own EMA (see recordFFVSample) has no equivalent rebuild-from-scratch
// step, so calling it twice on the same day's data folds that day into
// the rolling average twice. Nothing previously stopped that: this runs
// once per completed weather load, which — since the fast-path caching
// fix — is roughly once per 15-minute cache window, or on every manual
// refresh, so a day visited several times could get meaningfully
// over-weighted relative to one visited once. updateAccuracyTrend()
// just below already solves this exact problem for its own store by
// checking its last entry's date before writing — this borrows that
// same "once per calendar day" idea via its own small marker store,
// following the project's existing convention (see the eligibility
// store's own comment) of a separate small store rather than adding an
// oddly-shaped field into the FFV store itself.
function ffvRunDateStorageKey(areaCode) {
  return `forecast-compare:ffvRunDate:${areaCode}`;
}

function updateFFVHistory() {
  if (!state.areaCode || state.actual.status !== "ready") return;

  const today = isoDate(new Date());
  const runDateStore = cachedLoadStore("ffvRunDate", state.areaCode, ffvRunDateStorageKey(state.areaCode));
  if (runDateStore.date === today) return; // already learnt from today's actual values for this area

  const store = loadFFVStore(state.areaCode);
  const eligStore = loadEligibilityStore(state.areaCode);
  const appStore = loadAppAccuracyStore(state.areaCode);
  const realIds = realSourceIds();

  for (let rollbackDays = 1; rollbackDays <= MAX_ROLLBACK; rollbackDays++) {
    const dateKey = isoDate(targetDateForRollback(rollbackDays));
    Object.keys(CONFIG.conditions).forEach(conditionName => {
      const actual = actualValueFor(conditionName, rollbackDays);
      if (actual === null || actual === undefined) return;

      // The app's own merge, scored at every lead-time — same figure the
      // Compare table's App column shows for that row, checked directly
      // against what actually happened.
      for (let day = 1; day <= 7; day++) {
        const forecast = mergedValueFor(conditionName, day, rollbackDays);
        recordAppAccuracySample(appStore, conditionName, day, forecast, actual);
      }

      CONFIG.forecasters
        .filter(source => !realIds.includes(source.id) && source.id !== MO_SPOT_ID)
        .forEach(source => {
          for (let day = 1; day <= 7; day++) {
            const mean = threeDayMean(day, source, conditionName, rollbackDays);
            if (!mean) continue; // skip zero/near-zero means, avoids ratio blow-ups
            recordFFVSample(store, conditionName, source.id, day, mean, actual, eligStore, dateKey);
          }
        });
    });
  }

  recordMoSpotSamples(store, eligStore);

  saveFFVStore(state.areaCode, store);
  saveEligibilityStore(state.areaCode, eligStore);
  saveAppAccuracyStore(state.areaCode, appStore);
  cachedSaveStore("ffvRunDate", state.areaCode, ffvRunDateStorageKey(state.areaCode), { date: today });
}

// Returns the learned FFV for this source/condition/day, or null if there
// isn't enough history yet to trust it. For Temperature this is an
// additive offset (°C); for everything else, a multiplicative ratio —
// see applyCorrection for how each gets used.
function ffvFor(source, conditionName, day) {
  if (!state.areaCode) return null;
  const store = loadFFVStore(state.areaCode);
  const learnt = learntConditionFor(conditionName); // cloud bands use total cloud's correction
  const entry = store[learnt]?.[source.id]?.[day];
  if (!entry || entry.count < FFV_MIN_SAMPLES) return null;
  ensureFFVEmaSeeded(entry); // handles reading an entry untouched since this update
  return isRatioCondition(learnt) ? entry.emaRatio : entry.emaOffset;
}

// The corrected (FFV-adjusted) value now gets its own column to the left
// of each forecaster's raw column (see renderTable). This inline per-cell
// hint predates that and is now redundant — kept in code, just not
// rendered, rather than deleted outright.
const SHOW_INLINE_FFV_HINT = false;

function ffvSampleTotal(conditionName) {
  if (!state.areaCode) return 0;
  const store = loadFFVStore(state.areaCode);
  const bySource = store[conditionName];
  if (!bySource) return 0;
  return Object.values(bySource).reduce((sum, byDay) => {
    return sum + Object.values(byDay).reduce((s, e) => s + e.count, 0);
  }, 0);
}

// Approximate 0-100 closeness scale per condition — the error (in real
// units) at which the score bottoms out at 0. Deliberately simple, not a
// formal statistic; the average-error-in-units figure is the primary one.
const ACCURACY_SCALE = { rain: 5, cloudLow: 60, cloudMid: 60, cloudHigh: 60, wind: 15, temperature: 8, pressure: 8, sunshine: 4, uv: 3, soilTemperature: 4, dewPoint: 6, feelsLike: 8 };

function accuracyPercent(avgError, conditionName) {
  if (avgError === null) return null;
  const scale = ACCURACY_SCALE[conditionName] ?? 10;
  return Math.max(0, Math.min(100, 100 * (1 - avgError / scale)));
}

// Weighted average error across all 7 lead-time days for one source and
// condition — a single "how far off is this source, typically" figure
// rather than 7 separate per-day numbers. Weighted by sample count, not
// averaged-of-averages, so days with more history count proportionally.
function accuracyStatsFor(source, conditionName) {
  if (!state.areaCode) return null;
  const store = loadFFVStore(state.areaCode);
  const byDay = store[conditionName]?.[source.id];
  if (!byDay) return null;

  // Each lead-day (1-7) has its own EMA — combined here as a
  // count-weighted average across them, same reasoning as
  // appAccuracyStatsFor: a lead-day with barely any samples yet
  // shouldn't pull the combined figure as hard as one with a long track
  // record.
  let count = 0, weightedRawSum = 0, scoredCount = 0, weightedCorrectedSum = 0;
  Object.values(byDay).forEach(entry => {
    ensureAccuracyEmaSeeded(entry); // handles an entry untouched since this change
    count += entry.count;
    if (entry.emaErrorRaw !== undefined) weightedRawSum += entry.emaErrorRaw * entry.count;
    const sCount = entry.scoredCount ?? 0;
    scoredCount += sCount;
    if (entry.emaErrorCorrected !== undefined) weightedCorrectedSum += entry.emaErrorCorrected * sCount;
  });

  if (count === 0) return null;

  return {
    count,
    avgErrorRaw: weightedRawSum / count,
    scoredCount,
    avgErrorCorrected: scoredCount > 0 ? weightedCorrectedSum / scoredCount : null
  };
}

// ---- Raw baseline: "if you'd just believed an arbitrary forecaster" ----
// Averages accuracyStatsFor(...).avgErrorRaw across every forecaster that
// currently has raw error data for this condition. Deliberately a plain
// mean across sources rather than sample-count-weighted like the FFV
// combine does — the question here is "how would an ordinary uncorrected
// forecast have looked", and letting one long-running source dominate
// would defeat that. Feeds the "Accuracy over time" graph's raw-average
// line — see updateAccuracyTrend/renderAccuracyTrend.
function rawAverageErrorFor(conditionName) {
  if (!state.areaCode) return null;
  const errors = CONFIG.forecasters
    .map(source => accuracyStatsFor(source, conditionName)?.avgErrorRaw)
    .filter(v => v !== null && v !== undefined);
  if (!errors.length) return null;
  return errors.reduce((a, b) => a + b, 0) / errors.length;
}

function formatError(avgError, conditionName, mode) {
  if (avgError === null) return "–";
  const unitsText = `±${formatValue(avgError, conditionName, true)}${unitLabel(conditionName)}`;
  const percentText = `${Math.round(accuracyPercent(avgError, conditionName))}%`;

  if (mode === "units") return unitsText;
  if (mode === "percent") return percentText;
  return `${unitsText} (${percentText})`;
}

// Rain is blended by AVERAGE, everything else by the middle value
// (23 Nov 2026). Rain amounts are lopsided — most models a little,
// one or two a lot — so the middle value sat low: replaying a year
// against EA gauges, the median blend came out 9-17% under what fell,
// the average within about 5% either way. A forecast that leans either
// way lets someone down (watering vs. washing), so rain uses the
// average. Temperature, wind, pressure etc. keep the median, which
// shrugs off one wild model.
function blendFor(values, conditionName) {
  if (!values.length) return null;
  if (conditionName === "rain") return values.reduce((a, b) => a + b, 0) / values.length;
  return median(values);
}

function weightedBlend(entries, conditionName) {
  if (conditionName !== "rain") return weightedMedian(entries);
  const valid = entries.filter(e => e.value !== null && e.value !== undefined && e.weight > 0);
  if (!valid.length) return null;
  const total = valid.reduce((sum, e) => sum + e.weight, 0);
  return valid.reduce((sum, e) => sum + e.value * e.weight, 0) / total;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// The headline figure: for each of the four displayed conditions, the
// median across every CHOSEN forecaster's day-1 value (Corrected where
// enough samples exist, Raw otherwise) at the current target date. Median
// rather than mean deliberately — a single wildly-off value (e.g. a stray
// 45°C in November) gets outvoted rather than dragging an average off
// course, with no arbitrary rejection threshold needed.
// Rain/Temperature/Wind are always shown — the "obvious" ones nobody
// would want to hide. Pressure, Sunshine, Soil Temp, and Dew Point are
// each individually toggleable from Settings, so the front page only
// shows what a given person actually finds useful — Sunshine matters a
// lot to a gardener, barely at all to someone else, and there's no
// reason to force either way.
// One small icon per headline cell, sat to the left of its label/value
// — hand-drawn inline SVG (stroke="currentColor", same 1.4-1.6 stroke
// weight as the settings/hour-play icons already use elsewhere),
// matching this project's existing convention of never pulling in an
// icon font or external asset for something this small. Coloured via
// currentColor from .headline-cell-icon (style.css), not hardcoded per
// icon, so it always matches var(--accent-dark) for whichever theme is
// active, same as the cell's own background now does.
// Headline-only shortened names for the two conditions long enough to
// wrap their label onto a second line once HEADLINE_CELL_ICONS' icon
// started eating into the same width — see the label-building code
// below for the full reasoning. CONFIG.conditions[name].name (the full
// "Temperature"/"Pressure") is untouched and still used everywhere else.
// Sunshine added 10 Nov: "SUNSHINE HRS" wrapped onto two lines on a phone,
// making that cell taller than its neighbours; "SUN HRS" fits on one.
const HEADLINE_LABEL_NAME = { temperature: "Temp", pressure: "Press", feelsLike: "Feels", sunshine: "Sun" };

const HEADLINE_CELL_ICONS = {
  snow: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M9 1.5 V16.5 M2.5 5.25 L15.5 12.75 M2.5 12.75 L15.5 5.25"/><path d="M7 3 L9 4.6 L11 3 M7 15 L9 13.4 L11 15"/></svg>',
  // Half sun on the horizon with up/down ticks: sunrise and sunset.
  sun: '<svg viewBox="0 0 18 18" fill="none"><path d="M4.5 12 a4.5 4.5 0 0 1 9 0" stroke="currentColor" stroke-width="1.4"/><line x1="1.5" y1="12" x2="16.5" y2="12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M7 15 L9 16.5 L11 15" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 4 L9 2.5 L11 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // An eye: visibility.
  visibility: '<svg viewBox="0 0 18 18" fill="none"><path d="M1.5 9 C4 4.5 14 4.5 16.5 9 C14 13.5 4 13.5 1.5 9 Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="9" cy="9" r="2.3" stroke="currentColor" stroke-width="1.4"/></svg>',
  rain: '<svg viewBox="0 0 18 18" fill="none"><path d="M9 2 C9 2 4 8 4 11.5 C4 14 6.5 16 9 16 C11.5 16 14 14 14 11.5 C14 8 9 2 9 2 Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  temperature: '<svg viewBox="0 0 18 18" fill="none"><line x1="9" y1="3" x2="9" y2="11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="9" cy="13" r="2.3" stroke="currentColor" stroke-width="1.4"/></svg>',
  wind: '<svg viewBox="0 0 18 18" fill="none"><path d="M2 6 h8 a2 2 0 1 0 -2 -2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M2 10 h11 a2 2 0 1 1 -2 2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M2 14 h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  pressure: '<svg viewBox="0 0 18 18" fill="none"><path d="M3 12 a6 6 0 1 1 12 0" stroke="currentColor" stroke-width="1.4"/><line x1="9" y1="12" x2="12" y2="8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="9" cy="12" r="1" fill="currentColor"/></svg>',
  sunshine: '<svg viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="3" stroke="currentColor" stroke-width="1.4"/><line x1="9" y1="1.5" x2="9" y2="3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="9" y1="14.5" x2="9" y2="16.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="1.5" y1="9" x2="3.5" y2="9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="14.5" y1="9" x2="16.5" y2="9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="3.6" y1="3.6" x2="5" y2="5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="13" y1="13" x2="14.4" y2="14.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="14.4" y1="3.6" x2="13" y2="5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="5" y1="13" x2="3.6" y2="14.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  cloud: '<svg viewBox="0 0 18 18" fill="none"><path d="M5.5 13 a3 3 0 0 1 0 -6 a4 4 0 0 1 7.6 -1 a3.2 3.2 0 0 1 -0.6 7 Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  soilTemperature: '<svg viewBox="0 0 18 18" fill="none"><path d="M9 16 V9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M9 9 C9 5 12 4 14 4 C14 7 12 9 9 9 Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M9 11 C9 8.5 7 7.5 5 7.5 C5 10 7 11 9 11 Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  dewPoint: '<svg viewBox="0 0 18 18" fill="none"><path d="M9 2 C9 2 4 8 4 11.5 C4 14 6.5 16 9 16 C11.5 16 14 14 14 11.5 C14 8 9 2 9 2 Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><line x1="5.5" y1="11" x2="12.5" y2="11" stroke="currentColor" stroke-width="1.2"/></svg>',
  // Temperature's own thermometer bulb/stem, with two short curved lines
  // either side suggesting air moving around it — the wind/humidity
  // effect "feels like" is actually about, distinguishing it at a glance
  // from plain Temperature's bare thermometer.
  feelsLike: '<svg viewBox="0 0 18 18" fill="none"><line x1="9" y1="3" x2="9" y2="11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="9" cy="13" r="2.3" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 6 C4 6 4 8 2.5 8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M15.5 6 C14 6 14 8 15.5 8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>'
};

const HEADLINE_CORE_CONDITIONS = ["rain", "temperature", "wind"];
// "sun" (sunrise / sunset) and "visibility" added v81 — like tide and
// fishing they aren't scored weather conditions; their cells are built by
// sunvis.js (see the branch in renderHeadline).
// "airQuality" added 26 Nov 2026: UK DAQI, built by airquality.js (same
// pattern as sun/visibility). Off by default.
const HEADLINE_OPTIONAL_CONDITIONS = ["pressure", "sunshine", "cloud", "soilTemperature", "dewPoint", "feelsLike", "sun", "visibility", "airQuality", "tide", "fishing"];
const HEADLINE_TOGGLES_KEY = "forecast-compare:headlineToggles";
const DEFAULT_HEADLINE_TOGGLES = {
  pressure: true,
  sunshine: true,
  soilTemperature: false,
  dewPoint: false,
  feelsLike: false,
  sun: false,
  visibility: false,
  airQuality: false,
  tide: false,
  fishing: false
};

function loadHeadlineToggles() {
  let stored = {};
  try {
    const raw = localStorage.getItem(HEADLINE_TOGGLES_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    // fall through to defaults
  }
  return { ...DEFAULT_HEADLINE_TOGGLES, ...stored };
}

function saveHeadlineToggle(conditionName, enabled) {
  const toggles = loadHeadlineToggles();
  toggles[conditionName] = enabled;
  try {
    localStorage.setItem(HEADLINE_TOGGLES_KEY, JSON.stringify(toggles));
  } catch {
    // Storage unavailable — choice just won't persist between visits.
  }
}

function activeHeadlineConditions() {
  const toggles = loadHeadlineToggles();
  return [...HEADLINE_CORE_CONDITIONS, ...HEADLINE_OPTIONAL_CONDITIONS.filter(c => toggles[c])];
}

// The freshest available real forecast for the current target date. For
// past/today (rollback >= 0) that's always day 1 — the closest forecast
// issued before the target. For a future target, day 1 doesn't exist yet
// (it'd need to be issued after today) — the freshest REAL data is
// whichever lead-time equals how far ahead the target is, since that's
// the one issued today. Using day 1 unconditionally would silently fall
// back to demo data for anything more than a day ahead.
function freshestDayFor(rollbackDays) {
  if (rollbackDays >= 0) return 1;
  return Math.min(7, Math.max(1, -rollbackDays));
}

function weightedMedian(entries) {
  const valid = entries.filter(e => e.value !== null && e.value !== undefined && e.weight > 0);
  if (!valid.length) return null;
  const sorted = [...valid].sort((a, b) => a.value - b.value);
  const totalWeight = sorted.reduce((sum, e) => sum + e.weight, 0);
  let cumulative = 0;
  for (const entry of sorted) {
    cumulative += entry.weight;
    if (cumulative >= totalWeight / 2) return entry.value;
  }
  return sorted[sorted.length - 1].value;
}

// A source's say in the merged figure, based on its own Corrected
// accuracy — lower error means more weight, higher error means less,
// rather than every eligible source getting an equal vote regardless of
// track record. Falls back to a flat weight (1) whenever there isn't
// enough scored history to trust the comparison yet (under 5 scored
// samples), so a source never gets down-weighted on a fluke before it's
// had a fair chance to prove itself either way.
function sourceWeight(source, conditionName) {
  const stats = accuracyStatsFor(source, conditionName);
  if (!stats || stats.avgErrorCorrected === null || stats.scoredCount < 5) return 1;
  const scale = ACCURACY_SCALE[conditionName] ?? 1;
  return 1 / (0.2 + stats.avgErrorCorrected / scale);
}

// ---- Underperformance tracking ----
// A source that's been notably worse than its peers for a sustained
// stretch is quietly left out of the merge — not removed from the
// user's selection, just not counted here, at THIS location, for THIS
// condition. Tracked separately per postcode area (like FFV itself),
// so a source that struggles in hilly terrain but is fine somewhere
// flat isn't penalised everywhere just because of one place.
const POOR_ACCURACY_MIN_DAYS = 30; // deliberately well past the 14-day eligibility bar — long enough to be a pattern, not a bad fortnight
const POOR_ACCURACY_RATIO = 1.5; // must be at least this many times worse than the peer median to count as underperforming
const HOME_ESCALATION_DAYS = 14; // if a flagged notice sits unacknowledged this long, it also surfaces on the front page

function underperformStorageKey(areaCode) {
  return `forecast-compare:underperform:${areaCode}`;
}

function loadUnderperformStore(areaCode) {
  return cachedLoadStore("underperform", areaCode, underperformStorageKey(areaCode));
}

function saveUnderperformStore(areaCode, store) {
  cachedSaveStore("underperform", areaCode, underperformStorageKey(areaCode), store);
}

function daysSince(dateStr) {
  const then = new Date(dateStr + "T00:00:00Z").getTime();
  return Math.floor((Date.now() - then) / (24 * 60 * 60 * 1000));
}

// Recomputes, from accuracy stats alone, which selected sources currently
// qualify as underperforming for one condition. Needs at least 2 peers
// with their own scored history — "worse than the others" is meaningless
// with no others to compare against.
function computeUnderperformingIds(conditionName) {
  const selectedSources = CONFIG.forecasters.filter(source => state.selected.has(source.id));
  const scored = selectedSources
    .filter(source => daysSeenFor(source, conditionName) >= POOR_ACCURACY_MIN_DAYS)
    .map(source => ({ source, stats: accuracyStatsFor(source, conditionName) }))
    .filter(entry => entry.stats && entry.stats.avgErrorCorrected !== null);

  if (scored.length < 3) return [];

  return scored
    .filter(entry => {
      const peerErrors = scored.filter(e => e.source.id !== entry.source.id).map(e => e.stats.avgErrorCorrected);
      const peerMedian = median(peerErrors);
      return peerMedian !== null && peerMedian > 0 && entry.stats.avgErrorCorrected > peerMedian * POOR_ACCURACY_RATIO;
    })
    .map(entry => entry.source.id);
}

// Runs once per page load (see loadLocationData) so the flag store stays
// current everywhere — Compare's notice and the front page's escalation
// banner both just read whatever this last wrote, rather than each
// recomputing the accuracy comparison themselves.
function syncUnderperformFlags() {
  if (!state.areaCode) return;
  const store = loadUnderperformStore(state.areaCode);
  const today = isoDate(new Date());

  Object.keys(CONFIG.conditions).forEach(conditionName => {
    const badIds = new Set(computeUnderperformingIds(conditionName));
    store[conditionName] ??= {};

    badIds.forEach(id => {
      store[conditionName][id] ??= { firstFlagged: today, dismissed: null };
    });
    // A source no longer underperforming clears entirely — if it slips
    // again later, that's treated as a fresh episode with its own timer.
    Object.keys(store[conditionName]).forEach(id => {
      if (!badIds.has(id)) delete store[conditionName][id];
    });
  });

  saveUnderperformStore(state.areaCode, store);
}

function isUnderperforming(source, conditionName) {
  if (!state.areaCode) return false;
  const store = loadUnderperformStore(state.areaCode);
  return !!store[conditionName]?.[source.id];
}

// ---- Compare page: quiet per-condition notice ----
// Shows for whichever condition is currently selected — matches "in the
// accuracy table" framing, since that's where the comparison this is
// based on lives. Only the oldest undismissed flag for this condition is
// shown at once, to avoid stacking up notices.
function renderUnderperformNotice() {
  const el = document.getElementById("underperformNotice");
  if (!el) return;
  if (!state.areaCode) { el.hidden = true; return; }

  const store = loadUnderperformStore(state.areaCode);
  const entries = Object.entries(store[state.condition] ?? {}).filter(([, flag]) => !flag.dismissed);
  if (!entries.length) { el.hidden = true; return; }

  entries.sort((a, b) => a[1].firstFlagged.localeCompare(b[1].firstFlagged));
  const [sourceId, flag] = entries[0];
  const source = CONFIG.forecasters.find(s => s.id === sourceId);
  const conditionData = CONFIG.conditions[state.condition];

  el.hidden = false;
  el.innerHTML = "";
  const text = document.createElement("p");
  text.textContent = `${source ? source.name : sourceId}'s ${conditionData.name} forecasts have been notably less accurate than the others here for over ${POOR_ACCURACY_MIN_DAYS} days, so it's being left out of the merged figure for ${conditionData.name} for now.`;
  el.appendChild(text);

  const dismissBtn = document.createElement("button");
  dismissBtn.type = "button";
  dismissBtn.textContent = "Got it";
  dismissBtn.addEventListener("click", () => {
    const freshStore = loadUnderperformStore(state.areaCode);
    if (freshStore[state.condition]?.[sourceId]) {
      freshStore[state.condition][sourceId].dismissed = isoDate(new Date());
      saveUnderperformStore(state.areaCode, freshStore);
    }
    renderUnderperformNotice();
  });
  el.appendChild(dismissBtn);
}

// ---- Front page: escalation banner ----
// Only reached if a Compare notice has sat undismissed for
// HOME_ESCALATION_DAYS — a quiet nudge that's been ignored long enough
// to warrant a more visible one, not a duplicate of the same message.
function findEscalatedUnderperformance() {
  if (!state.areaCode) return null;
  const store = loadUnderperformStore(state.areaCode);
  for (const conditionName of Object.keys(CONFIG.conditions)) {
    for (const [sourceId, flag] of Object.entries(store[conditionName] ?? {})) {
      if (!flag.dismissed && daysSince(flag.firstFlagged) >= HOME_ESCALATION_DAYS) {
        return { conditionName, sourceId, flag };
      }
    }
  }
  return null;
}

function renderUnderperformBanner() {
  const el = document.getElementById("underperformBanner");
  if (!el) return;

  const found = findEscalatedUnderperformance();
  if (!found) { el.hidden = true; return; }

  const source = CONFIG.forecasters.find(s => s.id === found.sourceId);
  const conditionData = CONFIG.conditions[found.conditionName];

  el.hidden = false;
  el.innerHTML = "";
  const text = document.createElement("p");
  text.textContent = `${source ? source.name : found.sourceId} has been a consistently weaker ${conditionData.name} forecaster here for a while now.`;
  el.appendChild(text);

  const actions = document.createElement("div");
  actions.className = "underperform-banner-actions";

  const reviewLink = document.createElement("a");
  reviewLink.href = "compare.html";
  reviewLink.textContent = "Review in Compare";
  actions.appendChild(reviewLink);

  const dismissBtn = document.createElement("button");
  dismissBtn.type = "button";
  dismissBtn.textContent = "Dismiss";
  dismissBtn.addEventListener("click", () => {
    const freshStore = loadUnderperformStore(state.areaCode);
    if (freshStore[found.conditionName]?.[found.sourceId]) {
      freshStore[found.conditionName][found.sourceId].dismissed = isoDate(new Date());
      saveUnderperformStore(state.areaCode, freshStore);
    }
    renderUnderperformBanner();
  });
  actions.appendChild(dismissBtn);

  el.appendChild(actions);
}

// The app's own weighted-merge figure at a SPECIFIC lead-time (day) for
// a specific target date (rollbackDays) — the core merge logic, shared
// by the headline (which always wants the freshest lead-time) and the
// Compare table's own "App" column (which wants this at every lead-time
// row, so each forecaster's Raw/Corrected can be checked directly
// against what the app itself would have said at that same lead-time).
function mergedValueFor(conditionName, day, rollbackDays) {
  const sourcesToUse = eligibleOrFallbackSources(conditionName);

  const entries = sourcesToUse.map(source => {
    const ffv = ffvFor(source, conditionName, day);
    let value = null;
    if (ffv !== null) {
      const mean = threeDayMean(day, source, conditionName, rollbackDays);
      if (mean !== null) value = applyCorrection(mean, ffv, conditionName);
    }
    if (value === null || value === undefined) {
      value = forecastValueFor(day, source, conditionName, rollbackDays);
    }
    return { value, weight: sourceWeight(source, conditionName) };
  });
  return weightedBlend(entries, conditionName);
}

// The day's snow from the forecasters' own daily figures (plain average,
// no corrections), for dates beyond the live hourly window.
function mergedSnowFor(day, rollbackDays) {
  const sources = eligibleOrFallbackSources("rain").filter(s => realSourceIds().includes(s.id));
  const depths = [], waters = [];
  let thenVotes = 0;
  sources.forEach(source => {
    const slot = state.realSources[source.id];
    if (!slot || slot.status !== "ready" || day > 7) return;
    const idx = realSourceIndexForRollback(source.id, rollbackDays);
    if (idx === null) return;
    const byDay = slot.byLeadDay[day];
    const depth = byDay?.snowDepth?.[idx];
    const water = byDay?.snowWater?.[idx];
    if (depth === null || depth === undefined || water === null || water === undefined) return;
    depths.push(depth);
    waters.push(water);
    if (byDay.snowThenRain?.[idx]) thenVotes++;
  });
  if (!depths.length) return null;
  const avg = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
  return { depth: avg(depths), water: avg(waters), thenRain: thenVotes > depths.length / 2 };
}

// What the Rain box should show for snow, or null for an ordinary rain
// box. Hour slider: that one hour. Today (live): the shown window of
// hours. Other days: the forecasters' daily figures.
// Returns { depth, rain, thenRain } — depth in mm of snow, rain in mm
// of rain only.
function headlineSnowInfo(showHourly) {
  const h = state.hourly;
  if (showHourly) {
    const idx = state.hourIndex;
    const depth = h.snowDepth?.[idx];
    if (depth === null || depth === undefined || depth < SNOW_HOUR_MIN_MM) return null;
    return { depth, rain: h.rainOnly?.[idx] ?? 0, thenRain: false, hour: true };
  }
  if (state.rollback === 0 && h.status === "ready" && h.snowWater?.length) {
    const count = displayWindowHourCount();
    const summary = snowSummaryFromHours(h.snowWater.slice(0, count), (h.rainOnly || []).slice(0, count), h.temperature.slice(0, count));
    if (!summary || summary.depth < SNOW_DAY_MIN_MM) return null;
    return { depth: summary.depth, rain: summary.rain, thenRain: summary.thenRain };
  }
  const snow = mergedSnowFor(freshestDayFor(state.rollback), state.rollback);
  if (!snow || snow.depth < SNOW_DAY_MIN_MM) return null;
  const total = headlineValueFor("rain");
  const rain = total === null || total === undefined ? 0 : Math.max(0, total - snow.water);
  return { depth: snow.depth, rain, thenRain: snow.thenRain };
}

function headlineValueFor(conditionName) {
  return mergedValueFor(conditionName, freshestDayFor(state.rollback), state.rollback);
}

function currentHourDate() {
  const iso = state.hourly.times[state.hourIndex];
  return iso ? new Date(iso) : new Date();
}

// Reuses the existing daily FFV rather than a new hour-specific one —
// day 1's correction for the first 24h, day 2's beyond that. Slower to
// mature would mean starting from zero across dozens of buckets instead
// of borrowing history that's already there.
function hourlyValueFor(conditionName) {
  if (state.hourly.status !== "ready") return null;
  const idx = state.hourIndex;
  if (idx === null || idx === undefined) return null;

  // state.hourly.{precipitation,temperature,windSpeed} are already a
  // median across every real source, each corrected by its own FFV —
  // built once in fetchHourlyForecast so every consumer (this readout,
  // the graphs, wind direction) shares the same figures rather than
  // each applying correction separately.
  switch (conditionName) {
    case "rain": return state.hourly.precipitation[idx] ?? null;
    case "wind": return state.hourly.windSpeed[idx] ?? null;
    case "temperature": return state.hourly.temperature[idx] ?? null;
    case "pressure": return state.hourly.pressure[idx] ?? null;
    case "soilTemperature": return state.hourly.soilTemperature[idx] ?? null;
    case "dewPoint": return state.hourly.dewPoint[idx] ?? null;
    case "feelsLike": return state.hourly.feelsLike[idx] ?? null;
    default: return null; // Sunshine has no hourly reading — see renderHeadline
  }
}

// Direction can't be medianed across sources the way speed can (it's
// angular, not linear) — this just takes the first real source that has
// a direction available, in REAL_SOURCES order.
function anyRealWindDirection(day, rollbackDays) {
  for (const { id } of REAL_SOURCES) {
    const direction = realSourceWindDirectionFor(id, day, rollbackDays);
    if (direction !== null) return direction;
  }
  return null;
}

// ---- "Today" specifically: forward-looking, matching the graph ----
// Every other date on the slider (past or future) has to use a fixed
// forecast snapshot — FFV training needs a stable "this was forecast,
// this is what happened" pair, and a constantly-shifting live number
// would make that comparison meaningless. "Today" doesn't need to be a
// training sample to be shown, so it uses the freshest information
// instead — but it must show the SAME thing the graph/hour-slider show,
// or the two can silently disagree (this used to blend in what had
// already happened today, which could make the headline read higher —
// or the low read warmer — than anything actually still forecast,
// confusingly, since the graph never included that past portion).
// Purely forward-looking now: the next 24 or 48 hours from right now
// (matching the Settings hour-range choice), nothing before it.
function displayWindowHourCount() {
  return Math.min(loadHourRange(), state.hourly.times.length);
}

// ---- Sun hrs and Cloud from the latest runs (Nov 2026) ----
// Both cells used to show the daily figure built from yesterday's and
// the day before's runs, so they never changed during the day: Sun hrs
// sat on 2 and Cloud on a grey cloud all through a cloudless day while
// the sheet's strip (latest Met Office run) showed sun. Now both follow
// the same 24/48h window as the strip, from every source's latest run.

// Whether the hour ENDING at this time (Open-Meteo's convention for
// radiation) overlaps daylight. null when sunrise/sunset isn't known.
function hourIsDaylight(t) {
  const date = t.slice(0, 10);
  const rise = state.hourly.sunriseByDate?.[date];
  const set = state.hourly.sunsetByDate?.[date];
  if (!rise || !set) return null;
  const end = new Date(t).getTime();
  const start = end - 60 * 60 * 1000;
  return end > new Date(rise).getTime() && start < new Date(set).getTime();
}

const LIVE_SUNSHINE_DNI_THRESHOLD_WM2 = 120; // same WMO rule as sunshineHoursByDay

function sunshineSourcesWithLiveData() {
  const hasData = id => (state.hourly.sunDniBySource?.[id] || []).some(v => v !== null && v !== undefined);
  const chosen = eligibleOrFallbackSources("sunshine").filter(s => hasData(s.id));
  if (chosen.length) return chosen;
  return REAL_SOURCES
    .filter(({ id }) => hasData(id))
    .map(({ id }) => CONFIG.forecasters.find(s => s.id === id))
    .filter(Boolean);
}

// Sun hours over the given hour indices: counted per source, corrected
// by that source's own learned Sunshine ratio, capped at the daylight
// hours in the span (the ratio can otherwise push a clear day past
// sunset), then a weighted median across sources.
function blendedSunHours(indices, day) {
  const times = state.hourly.times;
  const daylightHours = indices.filter(i => hourIsDaylight(times[i]) !== false).length;
  const entries = sunshineSourcesWithLiveData().map(source => {
    const dni = state.hourly.sunDniBySource[source.id];
    let seen = false;
    let lit = 0;
    indices.forEach(i => {
      const v = dni[i];
      if (v === null || v === undefined) return;
      seen = true;
      if (v > LIVE_SUNSHINE_DNI_THRESHOLD_WM2) lit += 1;
    });
    if (!seen) return { value: null, weight: 0 };
    const ffv = ffvFor(source, "sunshine", day);
    const corrected = ffv !== null ? applyCorrection(lit, ffv, "sunshine") : lit;
    return { value: Math.min(corrected, daylightHours), weight: sourceWeight(source, "sunshine") };
  });
  return weightedMedian(entries) ?? weightedMedian(entries.map(e => ({ ...e, weight: 1 })));
}

// 24h setting: one figure, the next 24 hours. 48h setting: the rest of
// today and all of tomorrow ("3/8"), matching "Today and Tomorrow".
function liveSunshineHours() {
  if (state.hourly.status !== "ready" || !state.hourly.sunDniBySource) return null;
  const times = state.hourly.times || [];
  if (!times.length) return null;
  if (loadHourRange() === 48) {
    const todayKey = times[0].slice(0, 10);
    const tomorrowKey = times.find(t => t.slice(0, 10) !== todayKey)?.slice(0, 10);
    const todayIdx = [];
    const tomorrowIdx = [];
    times.forEach((t, i) => {
      const key = t.slice(0, 10);
      if (key === todayKey) todayIdx.push(i);
      else if (key === tomorrowKey) tomorrowIdx.push(i);
    });
    const today = blendedSunHours(todayIdx, 1);
    const tomorrow = tomorrowIdx.length ? blendedSunHours(tomorrowIdx, 2) : null;
    if (today === null || tomorrow === null) return null;
    return { today, tomorrow };
  }
  const indices = Array.from({ length: displayWindowHourCount() }, (_, i) => i);
  const total = blendedSunHours(indices, 1);
  return total === null ? null : { total };
}

// Mean of one cloud band over the daylight hours in the 24/48h window
// (night cloud doesn't change the day's look; with no daylight known,
// every hour counts).
function liveCloudMean(band) {
  const values = state.hourly[`${band}Blend`];
  if (!values) return null;
  const times = state.hourly.times || [];
  const count = displayWindowHourCount();
  let indices = Array.from({ length: count }, (_, i) => i);
  const daylight = indices.filter(i => hourIsDaylight(times[i]) === true);
  if (daylight.length) indices = daylight;
  const vals = indices.map(i => values[i]).filter(v => v !== null && v !== undefined);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

// Returns null for anything without a live path (Sunshine has its own,
// liveSunshineHours, because it can be a pair) so the caller can
// fall back to the usual snapshot. Temperature and Wind aren't handled
// here — they have their own dedicated range/pair functions below,
// reached first in renderHeadline.
function liveTodayValueFor(conditionName) {
  const count = displayWindowHourCount();

  switch (conditionName) {
    case "rain":
      return state.hourly.precipitation
        .slice(0, count)
        .reduce((sum, v) => sum + (v ?? 0), 0);
    case "pressure":
      return state.hourly.pressure[0] ?? null;
    // Same shape as Pressure: both are point-in-time readings, not a
    // running total the way Rain is, so "now" is the right figure — this
    // was simply missed when Soil Temp/Dew Point were added as headline
    // conditions, leaving them stuck on the older daily-snapshot figure
    // even once the live hourly data (fetched for both already, see
    // fetchHourlyForecast) was sitting there ready to use.
    case "soilTemperature":
      return state.hourly.soilTemperature[0] ?? null;
    case "dewPoint":
      return state.hourly.dewPoint[0] ?? null;
    case "feelsLike":
      return state.hourly.feelsLike[0] ?? null;
    case "cloudLow":
    case "cloudMid":
    case "cloudHigh":
      return liveCloudMean(conditionName);
    default:
      return null;
  }
}

// Shared by the headline and the range/pair helpers below: prefer
// sources that have earned their place (eligibility) AND aren't
// currently flagged as underperforming here, fall back progressively
// looser only when that leaves nothing to work with.
function eligibleOrFallbackSources(conditionName) {
  const selectedSources = CONFIG.forecasters.filter(source => state.selected.has(source.id));
  const eligibleSources = selectedSources.filter(source => isForecasterEligible(source, conditionName));
  const goodSources = eligibleSources.filter(source => !isUnderperforming(source, conditionName));
  if (goodSources.length > 0) return goodSources;
  // Every eligible source happens to be flagged — better to still use
  // them than collapse all the way back to unfiltered/demo fallback.
  if (eligibleSources.length > 0) return eligibleSources;
  const realSources = selectedSources.filter(source => isRealSource(source, conditionName));
  return realSources.length > 0 ? realSources : selectedSources;
}

// ---- Temperature high/low ----
// rollbackDays follows the same convention as the rest of the app:
// positive = N days ago (genuine actual), 0 = today, negative = N days
// ahead (forecast only).
function temperatureRangeFor(rollbackDays) {
  if (rollbackDays > 0) {
    const idx = actualIndexForRollback(rollbackDays);
    const max = idx !== null ? state.actual.temperature_2m_max[idx] : null;
    const min = idx !== null ? state.actual.temperature_2m_min[idx] : null;
    if (max === null || max === undefined || min === null || min === undefined) return null;
    return { low: min, high: max };
  }

  if (rollbackDays === 0 && state.hourly.status === "ready") {
    // Purely forward-looking — the same next-24/48h window the graph and
    // hour slider show, so this can never disagree with them the way
    // blending in what already happened today used to.
    const count = displayWindowHourCount();
    const windowTemps = state.hourly.temperature.slice(0, count).filter(v => v !== null && v !== undefined);
    if (windowTemps.length) return { low: Math.min(...windowTemps), high: Math.max(...windowTemps) };
  }

  // Future (or today with hourly not ready yet): merge every eligible
  // source's own forecast high/low, each corrected by Temperature's own
  // learned offset — there's no separate FFV history for the spread
  // itself, so the mean's own correction is the closest available.
  const day = freshestDayFor(rollbackDays);
  const highs = [];
  const lows = [];
  eligibleOrFallbackSources("temperature").forEach(source => {
    const weight = sourceWeight(source, "temperature");
    const ffv = ffvFor(source, "temperature", day);
    if (isRealSource(source, "temperature") && day <= 7) {
      const slot = state.realSources[source.id];
      const idx = realSourceIndexForRollback(source.id, rollbackDays);
      const byDay = slot?.byLeadDay?.[day];
      if (slot?.status === "ready" && idx !== null && byDay) {
        const max = byDay.tempMax[idx];
        const min = byDay.tempMin[idx];
        if (max !== null && max !== undefined) highs.push({ value: ffv !== null ? applyCorrection(max, ffv, "temperature") : max, weight });
        if (min !== null && min !== undefined) lows.push({ value: ffv !== null ? applyCorrection(min, ffv, "temperature") : min, weight });
        return;
      }
    }
  });
  if (!highs.length || !lows.length) return null;
  return { low: weightedMedian(lows), high: weightedMedian(highs) };
}

// ---- Frost risk (Temperature cell tint, Today only) ----
// A simple, well-established combination rather than a bare temperature
// threshold: ground frost forms when it's cold AND skies are clear AND
// wind is light — clear skies let heat radiate away overnight, and wind
// mixing prevents that radiative cooling. A low reading alone, with
// cloud holding heat in or wind keeping the air stirred, often doesn't
// actually frost. Deliberately just a colour tint — no text, no
// notification — the "gentle nudge" this was asked for, not another
// warning to grow fatigued by.
const FROST_TEMP_THRESHOLD = 4; // °C — ground frost can form even when air temp reads a few degrees above freezing
const FROST_CLOUD_THRESHOLD = 40; // % — below this counts as "clear enough"
const FROST_WIND_THRESHOLD = 8; // mph — below this counts as "light enough"

// A single "how overcast does this actually look/feel" figure from the
// three real cloud bands — used here, by the headline sky icon's day
// icon, and by the map's Cloud layer, so the weighting only lives in one
// place. Low cloud is what actually blocks outgoing radiation and greys
// out the sky; high cirrus is thin enough that even a high percentage of
// it barely registers — max() rather than a plain average, so a thick
// low layer alone still reads as "properly overcast" even if mid/high
// both happen to be clear.
function effectiveCloudCover(low, mid, high) {
  return Math.max(low ?? 0, (mid ?? 0) * 0.7, (high ?? 0) * 0.4);
}

function frostRiskTonight() {
  if (state.hourly.status !== "ready") return false;
  const count = displayWindowHourCount();
  const temps = state.hourly.temperature.slice(0, count);
  if (!temps.length) return false;

  let minIdx = -1;
  let minTemp = Infinity;
  temps.forEach((v, i) => {
    if (v !== null && v !== undefined && v < minTemp) {
      minTemp = v;
      minIdx = i;
    }
  });
  if (minIdx === -1 || minTemp > FROST_TEMP_THRESHOLD) return false;

  const low = state.hourly.skyLow?.[minIdx];
  const mid = state.hourly.skyMid?.[minIdx];
  const high = state.hourly.skyHigh?.[minIdx];
  const wind = state.hourly.windSpeed?.[minIdx];
  if (low === null || low === undefined || wind === null || wind === undefined) return false;

  const cloud = effectiveCloudCover(low, mid, high);
  return cloud < FROST_CLOUD_THRESHOLD && wind < FROST_WIND_THRESHOLD;
}

// ---- Wind speed / gust pairing ----
// A gust reading only earns its own callout (headline's "gust X" line,
// the graph's scrubber readout) once it's genuinely higher than sustained
// speed — always in native mph regardless of the display unit, so the
// bar doesn't quietly shift depending on someone's mph/km-h setting. A
// couple of mph either side of sustained speed is well within normal
// noise for a model's own gust parameter, not a "gust" worth naming. The
// gust LINE on the graph itself still draws throughout — this only
// gates the text callouts, since the line is useful context for the
// whole day's shape even on an otherwise calm one.
const GUST_NOTABLE_MARGIN_MPH = 5;

function windGustValueFor(day, source, rollbackDays) {
  if (isRealSource(source, "wind") && day <= 7) {
    const slot = state.realSources[source.id];
    const idx = realSourceIndexForRollback(source.id, rollbackDays);
    const byDay = slot?.byLeadDay?.[day];
    if (slot?.status === "ready" && idx !== null && byDay) {
      const gust = byDay.windGust[idx];
      if (gust !== null && gust !== undefined) {
        const ffv = ffvFor(source, "wind", day); // Gust has no FFV history of its own — Wind's ratio is the nearest available correction.
        return ffv !== null ? applyCorrection(gust, ffv, "wind") : gust;
      }
    }
  }
  return null;
}

function windSpeedGustFor(rollbackDays) {
  if (rollbackDays > 0) {
    const idx = actualIndexForRollback(rollbackDays);
    const speed = idx !== null ? state.actual.windspeed_10m_max[idx] : null;
    const gust = idx !== null ? state.actual.windgusts_10m_max[idx] : null;
    if (speed === null || speed === undefined) return null;
    return { speed, gust: gust ?? null };
  }

  if (rollbackDays === 0 && state.hourly.status === "ready") {
    // Purely forward-looking, same window as the graph/slider — see
    // temperatureRangeFor's comment for why this no longer blends in
    // what's already happened today.
    const count = displayWindowHourCount();
    const windowSpeeds = state.hourly.windSpeed.slice(0, count).filter(v => v !== null && v !== undefined);
    const windowGusts = state.hourly.windGust.slice(0, count).filter(v => v !== null && v !== undefined);
    if (windowSpeeds.length) {
      return {
        speed: Math.max(...windowSpeeds),
        gust: windowGusts.length ? Math.max(...windowGusts) : null
      };
    }
  }

  const day = freshestDayFor(rollbackDays);
  const speeds = [];
  const gusts = [];
  eligibleOrFallbackSources("wind").forEach(source => {
    const weight = sourceWeight(source, "wind");
    const speed = forecastValueFor(day, source, "wind", rollbackDays);
    const ffv = ffvFor(source, "wind", day);
    if (speed !== null && speed !== undefined) {
      speeds.push({ value: ffv !== null ? applyCorrection(speed, ffv, "wind") : speed, weight });
    }
    const gust = windGustValueFor(day, source, rollbackDays);
    if (gust !== null && gust !== undefined) gusts.push({ value: gust, weight });
  });
  if (!speeds.length) return null;
  return { speed: weightedMedian(speeds), gust: gusts.length ? weightedMedian(gusts) : null };
}

// ---- Pressure trend ----
// Today gets a genuine live trend from real recorded hourly pressure
// (the last ~3 hours). Every other date on the slider uses a coarser
// day-over-day trend instead (that day's figure vs. the day before it) —
// less precise, but still a real, date-appropriate comparison rather
// than no trend at all outside of Today.
function pressureTrendFor(rollbackDays) {
  if (rollbackDays === 0 && state.actual.pressure_hourly_values.length) {
    const times = state.actual.pressure_hourly_times;
    const values = state.actual.pressure_hourly_values;
    const now = new Date();
    let nowIdx = -1;
    for (let i = times.length - 1; i >= 0; i--) {
      if (new Date(times[i]).getTime() <= now.getTime()) { nowIdx = i; break; }
    }
    if (nowIdx >= 3 && values[nowIdx] !== null && values[nowIdx - 3] !== null) {
      return { delta: values[nowIdx] - values[nowIdx - 3], hours: 3 };
    }
  }

  // Day-over-day fallback: this date's merged pressure vs. the day
  // immediately before it, using the same source-merge as the headline.
  const valueFor = rb => {
    const day = freshestDayFor(rb);
    if (rb > 0) {
      const idx = actualIndexForRollback(rb);
      return idx !== null ? state.actual.pressure_mean[idx] : null;
    }
    const values = eligibleOrFallbackSources("pressure").map(source => {
      const raw = forecastValueFor(day, source, "pressure", rb);
      const ffv = ffvFor(source, "pressure", day);
      const value = raw !== null && raw !== undefined ? (ffv !== null ? applyCorrection(raw, ffv, "pressure") : raw) : null;
      return { value, weight: sourceWeight(source, "pressure") };
    });
    return weightedMedian(values);
  };
  const current = valueFor(rollbackDays);
  const previous = valueFor(rollbackDays > 0 ? rollbackDays - 1 : rollbackDays + 1); // "the day before" — subtract a day either side of the past/future divide
  if (current === null || previous === null) return null;
  return { delta: current - previous, hours: 24 };
}

// Maps a pressure delta to an arrow: angle away from horizontal (bigger
// or faster change = steeper, up to fully vertical) and stroke weight
// (bigger/faster = bolder). hoursSpan lets the 3-hour live comparison and
// the 24-hour fallback comparison share one scale, normalised to "per 3h".
function pressureTrendArrowSvg({ delta, hours }) {
  const per3h = delta / (hours / 3);
  const magnitude = Math.min(Math.abs(per3h), 4); // clamp — beyond this it's already about as bold/steep as it gets
  const angle = 15 + (magnitude / 4) * 75; // 15°(barely inclined) .. 90°(vertical)
  const weight = 1.8 + (magnitude / 4) * 2.2; // 1.8 (thin) .. 4 (bold)
  const rotation = per3h >= 0 ? -angle : angle; // negative (CCW) = up-right when rising, positive (CW) = down-right when falling
  // Arrowhead enlarged on request (was a fixed 5 long x 7.5 tall, which
  // looked small next to the bolder shafts). Now 8 long, and its height
  // grows a little with the shaft weight so a bold arrow still has a
  // head in proportion: 10 tall on the thinnest arrow, 12 on the boldest.
  // The shaft stops just inside the head's base so its round cap
  // doesn't poke out either side of the point.
  const headLen = 8;
  const headHalf = 4.2 + weight * 0.45; // 5.0 .. 6.0
  const baseX = 24 - headLen;
  return (
    `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" style="transform: rotate(${rotation}deg)">` +
    `<line x1="2" y1="12" x2="${baseX + 1}" y2="12" stroke="currentColor" stroke-width="${weight.toFixed(1)}" stroke-linecap="round"/>` +
    `<polygon points="${baseX},${(12 - headHalf).toFixed(1)} 24,12 ${baseX},${(12 + headHalf).toFixed(1)}" fill="currentColor"/>` +
    `</svg>`
  );
}

// Today gets the live treatment above where one exists; every other date
// (and Sunshine, which has none) keeps the existing snapshot.
function headlineDisplayValueFor(conditionName) {
  if (state.rollback === 0 && state.hourly.status === "ready") {
    const live = liveTodayValueFor(conditionName);
    if (live !== null && live !== undefined) return live;
  }
  return headlineValueFor(conditionName);
}

function sunshineHeadlineStillCollecting() {
  const selectedSources = CONFIG.forecasters.filter(source => state.selected.has(source.id));
  return !selectedSources.some(source => isForecasterEligible(source, "sunshine"));
}

// forecastValueFor() deliberately falls back to a real source's demo
// formula while that source's own real data is still loading — a
// sensible default for the Compare table, which wants something to show
// per cell as sources stream in. But headlineValueFor()'s merge reads
// straight from that same fallback, which meant the headline could
// render a "final-looking" figure that was actually part real, part
// demo stand-in — then visibly shift over the next few seconds as each
// real source's own load finished and replaced its stand-in. Gating on
// this (alongside the state.actual.status check below) means the
// headline only ever shows one number: the one every selected real
// source actually settles on, never a partway blend.
function selectedRealSourcesStillLoading() {
  return REAL_SOURCES.some(
    ({ id }) => state.selected.has(id) && state.realSources[id].status === "loading"
  );
}

// Tracks whether what's currently on screen is a complete, correct
// render for state.postcode as it stands right now — true once either a
// cache restore or a fully finished load has shown something, false the
// moment a switch to somewhere not yet shown happens. The gate below
// keys off this rather than raw status flags for a reason: during a
// background refresh behind an already-displayed cached snapshot, each
// fetch function still flips its OWN status back to "loading" the
// instant it starts (fetchActualWeather, fetchRealSourceLive,
// fetchHourlyForecast all do this, unconditionally, right at their own
// top) — entirely correctly, since that status still needs to reflect
// reality for other things that read it. Gating the blank-out purely on
// those statuses meant ANY render triggered during that window — not
// just the fetch functions' own progressive ones, but genuinely anything
// else in the app that calls renderHeadline(), like the visibility/
// resume handlers — would see "loading" and blank over perfectly good,
// still-valid cached data, undoing the entire point of showing it
// instantly. This flag is the one thing that actually needs checking:
// "do we already have something complete to show", independent of
// whatever happens to be mid-flight underneath it.
let currentDisplayIsComplete = false;

function actualNotYetReady() {
  return state.actual.status === "idle" || state.actual.status === "loading";
}

function renderHeadline() {
  if (!headlineGrid) return;
  // While the saved copy is on screen (see "Saved start"), draw from it;
  // runLoadLocationData decides when the fresh load replaces it.
  if (savedStartView) {
    const live = { actual: state.actual, realSources: state.realSources, hourly: state.hourly };
    state.actual = savedStartView.actual;
    state.realSources = savedStartView.realSources;
    if (live.hourly.status !== "ready") state.hourly = savedStartView.hourly;
    try { renderHeadlineCore(); }
    finally { Object.assign(state, live); }
    headlineGrid.closest(".headline")?.classList.add("is-updating");
    if (headlineDateText && !headlineDateText.querySelector(".headline-updating")) {
      const cue = document.createElement("span");
      cue.className = "headline-updating";
      headlineDateText.appendChild(cue);
    }
    const cueEl = headlineDateText?.querySelector(".headline-updating");
    if (cueEl) cueEl.textContent = savedStartView.failed ? "not updated" : "updating";
    return;
  }
  headlineGrid.closest(".headline")?.classList.remove("is-updating");
  renderHeadlineCore();
}

function renderHeadlineCore() {

  // True while ANY selected real source, actual, or hourly fetch is
  // still mid-flight for whatever's currently on screen — regardless of
  // whether that's a fresh load with nothing shown yet, or a background
  // refresh running quietly behind an already-displayed cached snapshot.
  const stillSettling = actualNotYetReady() || selectedRealSourcesStillLoading() || state.hourly.status === "idle" || state.hourly.status === "loading";

  // A location switch just started (see resetForLocationChange) with
  // nothing valid to show yet — refuse to build cells from whatever's
  // still sitting in state.hourly/state.actual at this exact moment,
  // since that's the PREVIOUS place's data and the new fetch hasn't
  // landed. Better to show nothing briefly than numbers that belong
  // somewhere else.
  if (!currentDisplayIsComplete && stillSettling) {
    headlineGrid.innerHTML = "";
    if (headlineDateText) headlineDateText.textContent = "";
    if (headlineDatePlace) headlineDatePlace.textContent = "";
    const loadingMsg = document.createElement("p");
    loadingMsg.className = "headline-loading";
    loadingMsg.textContent = "Loading weather…";
    headlineGrid.appendChild(loadingMsg);
    return;
  }

  // There IS already something valid on screen (a cache restore, or a
  // load that finished earlier) but a background refresh for the SAME
  // place is still incomplete — e.g. only 4 of 9 real sources have
  // landed so far. Rebuilding now would blend whichever sources happen
  // to be ready yet against the rest's still-loading placeholders, which
  // is exactly the "flickers through partial data" bug: each source
  // finishing at its own staggered time would repaint the headline with
  // a slightly different partial mix, and whatever partial mix happened
  // to be on screen when the user looked could then sit there until
  // something else (like nudging the Hour slider) forced a fresh
  // rebuild. Leaving the DOM completely untouched here — not even
  // clearing it — means the existing (cache or prior load's) render just
  // keeps showing as-is until the refresh is FULLY done, at which point
  // the fetch that finishes last calls this again with stillSettling now
  // false and rebuilds once, atomically, with the complete new data.
  if (currentDisplayIsComplete && stillSettling) return;

  headlineGrid.innerHTML = "";

  const day = freshestDayFor(state.rollback);

  if (headlineDateText) {
    headlineDateText.textContent = state.rollback === 0
      // "Today" now means "the next 24/48h from now" (see
      // displayWindowHourCount) rather than the calendar day — with 48h
      // selected that window genuinely spans into tomorrow, so the
      // title says so rather than silently showing tomorrow's figures
      // under a title that still just says "Today".
      ? (loadHourRange() === 48 ? "Today and Tomorrow" : "Today")
      : formatDateLong(targetDateForRollback(state.rollback));
  }
  // The current place name, to the right of the date/window text — same
  // currentPlaceLabel() the header's own place chip uses, so the two
  // can never disagree about what the current place is called.
  if (headlineDatePlace) headlineDatePlace.textContent = currentPlaceLabel();

  const hourDate = currentHourDate();
  const showHourly = state.hourlyActive && state.hourly.status === "ready";
  const night = showHourly && !isDaytime(hourDate);

  activeHeadlineConditions().forEach(conditionName => {
    // Wraps this whole per-condition body — same principle already
    // applied to a per-source failure elsewhere in this file ("a source
    // that fails here just sits out this run"), generalised to every
    // condition rather than just tide/fishing's own explicit guard just
    // below. Without this, an uncaught throw partway through ONE
    // condition's cell (a genuine bug, a null the code didn't expect)
    // doesn't just lose that one cell — forEach has no per-iteration
    // isolation of its own, so it silently stops the ENTIRE loop right
    // there, and every condition after it in HEADLINE_OPTIONAL_CONDITIONS'
    // fixed order (pressure, sunshine, cloud, soilTemperature, dewPoint)
    // never renders at all. Reported as: enabling Cloud alone made Soil
    // Temp and Dew Point vanish too, leaving only the 3 core cells plus
    // Pressure (the ones already built before Cloud's turn) — exactly
    // what a bug in Cloud's own rendering, with no isolation, would do
    // to whatever's queued after it.
    try {

    // Tide and Fishing don't go through this generic per-forecaster cell
    // loop at all — each has its own data source, own full-width card,
    // and its own render path (renderTideRow/renderFishingRow, called
    // separately below). They're still listed in
    // HEADLINE_OPTIONAL_CONDITIONS so they share Settings' existing
    // "Front page cells" toggle UI exactly the way Dew Point and Soil
    // Temp do, rather than needing a bespoke toggle built from scratch —
    // but neither is a real weather condition, so CONFIG.conditions has
    // no entry for either one, and reaching the CONFIG.conditions[...]
    // lookup below for either would throw and break this entire loop.
    if (conditionName === "tide" || conditionName === "fishing") return;

    // Sunrise/sunset and Visibility: own data, own cell builder in
    // sunvis.js (loaded after this file, hence the guard). Same reason as
    // tide/fishing above: no CONFIG.conditions entry to look up.
    if (conditionName === "sun" || conditionName === "visibility") {
      if (typeof buildSunVisHeadlineCell === "function") {
        const extraCell = buildSunVisHeadlineCell(conditionName);
        if (extraCell) headlineGrid.appendChild(extraCell);
      }
      return;
    }

    // Air quality (UK DAQI): own data and cell builder in airquality.js,
    // loaded after this file, hence the guard.
    if (conditionName === "airQuality") {
      if (typeof buildAirQualityHeadlineCell === "function") {
        const aqCell = buildAirQualityHeadlineCell();
        if (aqCell) headlineGrid.appendChild(aqCell);
      }
      return;
    }

    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "headline-cell";
    cell.addEventListener("click", () => {
      // savedPlaceSwiped is set by the swipe-to-switch-place handling
      // near switchToPostcode below — a swipe that started on this cell
      // still generates a click afterwards, which needs swallowing the
      // same way tide/fishing's own swipe already does for their rows.
      if (savedPlaceSwiped) { savedPlaceSwiped = false; return; }
      openHourlySheet(conditionName);
    });

    const label = document.createElement("span");
    label.className = "headline-label";

    const valueEl = document.createElement("span");
    valueEl.className = "headline-value";
    let snowInfo = null;
    let snowThenEl = null;

    // Sunshine shows UV as a % while hourly is active during the day —
    // the label needs to reflect that, not Sunshine's usual "hrs" unit.
    // Cloud is a plain "Cloud" label with no unit suffix — it's an icon,
    // not a number, and has no CONFIG.conditions entry of its own to
    // read a unit from (see the branch below).
    const showingUVPercent = conditionName === "sunshine" && showHourly && !night;
    // Shortened here ONLY — CONFIG.conditions[name].name (the full
    // "Temperature"/"Pressure") still shows everywhere else: Compare's
    // dropdown, Settings' units list, the detail sheet title. This is
    // purely about fitting THIS cell now that its icon (see
    // HEADLINE_CELL_ICONS) eats into the same width the label has to
    // fit in — confirmed on a real device that "Temperature °C" and
    // "Pressure hPa" were the two long enough to wrap onto a second
    // line, pushing those two cells to 3 lines tall against every
    // other cell's 2, breaking the grid's own row rhythm. Every other
    // condition's name was already short enough not to need this.
    const headlineName = HEADLINE_LABEL_NAME[conditionName] || CONFIG.conditions[conditionName]?.name;
    if (conditionName === "cloud") {
      label.textContent = "Cloud";
    } else if (showingUVPercent) {
      label.textContent = `${headlineName} %`;
    } else if (conditionName === "pressure") {
      // hPa specifically kept mixed-case (a lowercase h, capital P) —
      // .headline-label otherwise uppercases everything via CSS
      // (text-transform), which is exactly what was turning this into
      // "HPA". unitLabel("pressure") already returns the correct "hPa"
      // string; text-transform: none on this one span is what actually
      // lets it render as typed rather than the parent's uppercase
      // silently overriding it. Every other condition's unit (mm, mph,
      // °C) reads fine uppercased, so this exemption stays scoped to
      // just this one span rather than turning off uppercase for the
      // whole label.
      label.append(`${headlineName} `);
      const unitSpan = document.createElement("span");
      unitSpan.className = "headline-label-unit-cased";
      unitSpan.textContent = unitLabel("pressure");
      label.appendChild(unitSpan);
    } else {
      label.textContent = `${headlineName} ${unitLabel(conditionName)}`;
    }

    if (conditionName === "sunshine") {
      // Sunshine itself has no hourly concept — a daily total doesn't
      // decompose into an hour's reading. While the hour slider is
      // active, this cell shows real hourly UV instead, expressed as %
      // of that day's peak (see hourlyUVPercent) — genuinely informative
      // hour-by-hour, unlike a flat daily Sunshine figure, and a natural
      // way to combine UV with Sunshine into one reading rather than a
      // fifth headline cell. At night the UV% would just be a boring
      // string of zeros, so the moon phase takes over there instead.
      if (showHourly) {
        if (night) {
          valueEl.innerHTML = moonPhaseSvg(hourDate);
          valueEl.classList.add("headline-moon");
        } else {
          const percent = hourlyUVPercent(state.hourIndex);
          valueEl.textContent = percent !== null ? String(percent) : "–";
        }
      } else if (sunshineHeadlineStillCollecting()) {
        // Every OTHER real condition here has had actual daily
        // collection running for a long time (see collect-weather.js),
        // so a brand-new postcode area's own 14-day window is the only
        // bootstrap period that ever shows up in practice for them.
        // Sunshine is different: it started collecting from scratch
        // today, so EVERY existing area — however long-established —
        // starts this one condition at zero. An early, not-yet-learned
        // real number on an otherwise mature app's front page would
        // have read as wrong more than as "still learning", so this
        // keeps the headline cell itself quiet until at least one
        // selected source has real, watched history for it — the same
        // 14-day bar Compare already shows per forecaster, applied
        // here to the headline as a whole rather than one row at a time.
        valueEl.textContent = "Collecting data";
        valueEl.classList.add("headline-value-collecting");
      } else {
        const live = state.rollback === 0 ? liveSunshineHours() : null;
        if (live && live.total !== undefined) {
          valueEl.textContent = formatValue(live.total, "sunshine");
        } else if (live) {
          // No spaces round the slash, same as Wind's speed/gust.
          valueEl.textContent = `${formatValue(live.today, "sunshine")}/${formatValue(live.tomorrow, "sunshine")}`;
        } else {
          const value = headlineDisplayValueFor(conditionName);
          valueEl.textContent = formatValue(value, conditionName);
        }
      }
    } else if (conditionName === "cloud") {
      // A sky icon rather than a number — three bands don't reduce to
      // one meaningful percentage the way every other headline figure
      // does, and an icon is what was actually asked for. Night reuses
      // the exact same real moon-phase SVG Sunshine's own hourly state
      // already shows (moonPhaseSvg), rather than the sheet strip's
      // simpler crescent (sheetCloudIcon's own night shape) — so the
      // two icon-bearing headline cells match each other, even though
      // the detail sheet underneath still uses the simpler crescent.
      if (showHourly) {
        if (night) {
          valueEl.innerHTML = moonPhaseSvg(hourDate);
          valueEl.classList.add("headline-moon");
        } else {
          const low = state.hourly.skyLow?.[state.hourIndex];
          const mid = state.hourly.skyMid?.[state.hourIndex];
          const high = state.hourly.skyHigh?.[state.hourIndex];
          if (low === null || low === undefined) {
            valueEl.textContent = "–";
          } else {
            valueEl.appendChild(sheetCloudIcon(low, mid ?? 0, high ?? 0, false));
            valueEl.classList.add("headline-cloud-icon");
          }
        }
      } else {
        // No "Collecting data" wait for cloud (29 Nov 2026): the bands
        // never had past forecasts to learn from (see
        // LEARN_ONLY_CONDITIONS), so the cell sat on "Collecting data"
        // for ever. It shows the forecasters' blend straight away,
        // uncorrected until total cloud has 14 days of history.
        const low = headlineDisplayValueFor("cloudLow");
        const mid = headlineDisplayValueFor("cloudMid");
        const high = headlineDisplayValueFor("cloudHigh");
        if (low === null || low === undefined) {
          valueEl.textContent = "–";
        } else {
          valueEl.appendChild(sheetCloudIcon(low, mid ?? 0, high ?? 0, false));
          valueEl.classList.add("headline-cloud-icon");
        }
      }
    } else if (conditionName === "rain" && (snowInfo = headlineSnowInfo(showHourly))) {
      // Snow due: the Rain box becomes a Snow box, in the same unit as
      // rain, with any rain (rain only, not the melted snow) beside it.
      label.textContent = `Snow ${unitLabel("rain")}`;
      valueEl.textContent = formatSnow(snowInfo.depth);
      cell.classList.add("headline-cell-snow");
      if (snowInfo.rain >= RAIN_AFTER_SNOW_MIN_MM) {
        snowThenEl = document.createElement("span");
        snowThenEl.className = "headline-snow-then";
        snowThenEl.textContent = `${snowInfo.thenRain ? "then" : "+"} rain ${formatValue(snowInfo.rain, "rain")}`;
      }
    } else if (conditionName === "rain" && showHourly) {
      // Rain only for the hour — the hour's snow (below the snow
      // threshold) isn't counted again as rain.
      const value = state.hourly.rainOnly?.[state.hourIndex] ?? hourlyValueFor("rain");
      valueEl.textContent = value !== null && value !== undefined ? formatValue(value, "rain") : "–";
    } else if (showHourly) {
      const value = hourlyValueFor(conditionName);
      valueEl.textContent = value !== null ? formatValue(value, conditionName) : "–";
    } else if (conditionName === "temperature") {
      // High/low for the period rather than one single figure — mirrors
      // how a normal weather app frames a day's temperature. See
      // temperatureRangeFor for how past/today/future each source this.
      const range = temperatureRangeFor(state.rollback);
      valueEl.textContent = range
        ? `${formatValue(range.high, "temperature")} / ${formatValue(range.low, "temperature")}`
        : "–";
      if (state.rollback === 0 && frostRiskTonight()) {
        cell.classList.add("headline-cell-frost");
      }
    } else if (conditionName === "wind") {
      // Same one-line shape as Temperature's high/low — a plain speed
      // figure most days, "speed / gust" only once gust is genuinely
      // notable (see GUST_NOTABLE_MARGIN_MPH). This used to be a
      // separate small line appended below the cell, which meant the
      // cell's own height changed depending on whether a given hour or
      // day happened to have a notable gust — visibly jumping the whole
      // grid while scrubbing the Hour or Date slider. Folding it into
      // the one line that's always there removes the jump entirely,
      // the same way direction was already kept in the value row rather
      // than its own line for exactly this reason (see below).
      const pair = windSpeedGustFor(state.rollback);
      if (!pair) {
        valueEl.textContent = "–";
      } else if (pair.gust !== null && pair.gust > pair.speed + GUST_NOTABLE_MARGIN_MPH) {
        // No spaces around the slash, so the two numbers read as one
        // compact figure rather than wrapping mid-number ("19 /" / "32").
        valueEl.textContent = `${formatValue(pair.speed, "wind")}/${formatValue(pair.gust, "wind")}`;
      } else {
        valueEl.textContent = formatValue(pair.speed, "wind");
      }
    } else {
      const value = headlineDisplayValueFor(conditionName);
      valueEl.textContent = formatValue(value, conditionName);
    }

    const valueRow = document.createElement("div");
    valueRow.className = "headline-value-row";
    valueRow.appendChild(valueEl);
    if (snowThenEl) valueRow.appendChild(snowThenEl);

    const icon = document.createElement("span");
    icon.className = "headline-cell-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = (snowInfo ? HEADLINE_CELL_ICONS.snow : HEADLINE_CELL_ICONS[conditionName]) || "";

    const textWrap = document.createElement("div");
    textWrap.className = "headline-cell-text";
    textWrap.append(label, valueRow);

    cell.append(icon, textWrap);

    if (conditionName === "wind") {
      const direction = showHourly
        ? state.hourly.windDirection?.[state.hourIndex] ?? null
        : anyRealWindDirection(day, state.rollback);
      const compass = compassLabel(direction);
      const rotation = windArrowRotation(direction);
      if (compass !== null && rotation !== null) {
        const arrow = document.createElement("span");
        arrow.className = "wind-arrow";
        // A hand-drawn shape, not a font glyph — arrow characters like "↑"
        // aren't actually centered within their own em-box in most fonts,
        // so even a perfectly centered CSS box rotates an off-center
        // picture. This SVG's geometry is centered on the viewBox
        // deliberately, so rotation has no font-rendering ambiguity to
        // go wrong. A single notched-kite shape (the same family as a
        // map/compass "current heading" glyph) rather than a plain
        // line-and-triangle — reads as more considered at a glance while
        // staying just as plain and legible as before.
        arrow.innerHTML =
          '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">' +
          '<path d="M12 2.5 L18 20 L12 16 L6 20 Z" fill="currentColor"/>' +
          '</svg>';
        arrow.style.transform = `rotate(${rotation}deg)`;
        arrow.setAttribute("aria-hidden", "true");

        // Just the arrow, not the compass letters — the arrow alone
        // already encodes direction at a glance, and dropping the text
        // label leaves the value free to sit at full size instead of the
        // smaller is-compact treatment this cell used to need to fit
        // everything in. The letters are still available on the hourly
        // graph's scrubber readout for anyone who wants the precise
        // heading.
        valueRow.append(arrow);
      }
    }

    if (conditionName === "pressure" && !showHourly) {
      // See pressureTrendFor: a genuine live 3-hour trend for Today,
      // a day-over-day trend for every other date on the slider.
      const trend = pressureTrendFor(state.rollback);
      if (trend && Math.abs(trend.delta) > 0.05) {
        const arrow = document.createElement("span");
        arrow.className = "pressure-arrow";
        arrow.innerHTML = pressureTrendArrowSvg(trend);
        valueRow.appendChild(arrow);
      }
    }

    headlineGrid.appendChild(cell);

    } catch (err) {
      // This one condition is skipped — nothing rendered for it this
      // pass — but every OTHER condition still gets its normal turn,
      // which is the entire point of this wrapper. No on-screen error
      // (a missing headline cell isn't worth interrupting the page
      // over), but still surfaced somewhere real rather than silently
      // swallowed entirely — if the error-catcher pattern from map.html
      // ever gets added to the front page too, this is exactly the kind
      // of throw it would want to catch.
      console.error(`Headline cell for "${conditionName}" failed to render:`, err);
    }
  });

  renderUnderperformBanner();

  // Defined in tide-ui.js, loaded after this file — guarded since this
  // function is also reachable from pages that don't include the tide
  // scripts at all (compare.html, settings.html).
  if (typeof renderTideRow === "function") renderTideRow();
}

// ---- Hourly graph sheet ----
// Tapping a headline figure opens this bottom sheet with that condition
// plotted across the next 24 or 48 hours (per the Settings choice),
// built from the same live hourly data already fetched for the "Hour"
// slider — nothing extra to load. Charts are hand-drawn SVG rather than
// a library, consistent with the rest of this dependency-free app.

const SHEET_SVG_NS = "http://www.w3.org/2000/svg";
const SHEET_W = 320, SHEET_H = 140, SHEET_PAD_L = 34, SHEET_PAD_B = 18, SHEET_PAD_T = 10;

function sheetSvgEl(tag, attrs) {
  const el = document.createElementNS(SHEET_SVG_NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}

// Mirrors formatValue()'s rounding rules but skips the unit conversion,
// since callers here already converted the value via convertForDisplay —
// running it through formatValue again would convert it twice.
function formatConverted(displayValue, conditionName) {
  if (displayValue === null || displayValue === undefined || Number.isNaN(displayValue)) return "–";
  if (conditionName === "rain") {
    return conditionUnit("rain") === "imperial" ? displayValue.toFixed(2) : displayValue.toFixed(1);
  }
  if (conditionName === "pressure") {
    return conditionUnit("pressure") === "imperial" ? displayValue.toFixed(2) : Math.round(displayValue).toString();
  }
  return Math.round(displayValue).toString();
}

// The four y-axis gridlines on the hourly graphs are spaced by whatever
// niceStep() comes up with for the data's own range — which, on a very
// light rain day (or any other unusually flat range), can end up far
// smaller than the one decimal place formatConverted() normally uses.
// Two adjacent gridlines (say 0.04mm and 0.06mm) then both round to the
// same displayed text ("0.0"), which is exactly what showed up as
// apparently-duplicate labels. This adds decimal places on top of
// formatConverted's own baseline, but only as many as the step itself
// actually needs to keep every gridline visually distinct.
function decimalsNeededForStep(step) {
  if (!(step > 0)) return 0;
  return Math.max(0, -Math.floor(Math.log10(step)));
}

function formatAxisTick(value, conditionName, step) {
  if (value === null || value === undefined || Number.isNaN(value)) return "–";
  const baseline = formatConverted(0, conditionName).includes(".") ? formatConverted(0, conditionName).split(".")[1].length : 0;
  const decimals = Math.min(3, Math.max(baseline, decimalsNeededForStep(step)));
  return value.toFixed(decimals);
}

function sheetClockLabel(iso) {
  const d = new Date(iso);
  const time = `${String(d.getHours()).padStart(2, "0")}:00`;
  // With 48h selected, dragging through the graph reaches well into
  // tomorrow — a bare "02:00" partway along doesn't say whether that's
  // later tonight or the small hours of the next day. Same pattern the
  // Hour slider's own label already uses.
  // The Travel page (travel.js) fills state.hourly with the destination's
  // own local clock times and sets localTodayKey to the destination's
  // date, so "today" there is judged in the destination, not here.
  const today = (state.hourly && state.hourly.localTodayKey) || isoDate(new Date());
  const crossesDay = isoDate(d) !== today;
  return crossesDay ? `${time}, ${formatDateShort(d)}` : time;
}

function niceStep(rawStep) {
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
  const norm = rawStep / mag;
  // A finer set of "nice" multipliers than the old 1/2/5/10 — that
  // coarser set could nearly double the needed range (e.g. a raw step of
  // 1.1 rounding straight up to 2), leaving a lot of empty headroom above
  // the actual data. Picking the smallest candidate that still covers the
  // range keeps the axis snug against the real values.
  const candidates = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const step = candidates.find(c => c >= norm) ?? 10;
  return step * mag;
}

// hourTimes: array of ISO strings, one per point — everything else is
// derived from its length so 24h vs 48h needs no special-casing.
function sheetXFor(i, count) {
  const plotW = SHEET_W - SHEET_PAD_L - 10;
  return SHEET_PAD_L + (i / Math.max(1, count - 1)) * plotW;
}

// Axis ticks along the bottom always stay plain time-only — with 8 major
// ticks across a 48h graph there's no room for a date on top without the
// exact overlap this used to cause. The date only matters when actually
// scrubbing a specific point (see sheetClockLabel below), not for the
// static axis, which reads fine as a repeating 24h clock either way.
function sheetAxisTickLabel(iso) {
  return `${String(new Date(iso).getHours()).padStart(2, "0")}:00`;
}

function sheetBaseSvg(hourTimes, extraHeight = 16) {
  const wrap = document.createElement("div");
  wrap.className = "graph-wrap";
  const svg = sheetSvgEl("svg", { class: "graph-svg", viewBox: `0 0 ${SHEET_W} ${SHEET_H + extraHeight}` });
  wrap.appendChild(svg);
  const baseline = SHEET_H - SHEET_PAD_B;
  const count = hourTimes.length;
  // A labelled tick every 6 hours, with a short unlabelled tick every
  // hour in between — a sense of the hour-by-hour grid without 24+
  // separate text labels crowding the axis.
  hourTimes.forEach((iso, i) => {
    const hourOfDay = new Date(iso).getHours();
    const isMajor = hourOfDay % 6 === 0;
    const x = sheetXFor(i, count);
    svg.appendChild(sheetSvgEl("line", {
      x1: x, x2: x, y1: baseline, y2: baseline + (isMajor ? 5 : 3),
      class: "graph-tick"
    }));
    if (isMajor) {
      const t = sheetSvgEl("text", { x, y: SHEET_H + 12, class: "graph-axis-label", "text-anchor": "middle" });
      t.textContent = sheetAxisTickLabel(iso);
      svg.appendChild(t);
    }
  });
  return { wrap, svg, count };
}

// Three horizontal gridlines at 0 / mid / max (rounded to a tidy step),
// each labelled on the left — topPad lets a graph (e.g. wind) reserve
// extra room above the plot without shifting the plot itself down into
// the x-axis labels' space.
function sheetRenderYAxis(svg, minValue, maxValue, decimals, conditionName, topPad = SHEET_PAD_T) {
  const plotH = SHEET_H - topPad - SHEET_PAD_B;
  const step = niceStep((maxValue - minValue) / 3) || 1;
  const topValue = minValue + step * 3;
  [0, 1, 2, 3].forEach(i => {
    const value = minValue + step * i;
    const y = SHEET_H - SHEET_PAD_B - ((value - minValue) / (topValue - minValue)) * plotH;
    svg.appendChild(sheetSvgEl("line", { x1: SHEET_PAD_L, x2: SHEET_W - 6, y1: y, y2: y, class: "graph-gridline" }));
    const label = sheetSvgEl("text", { x: SHEET_PAD_L - 6, y: y + 3, class: "graph-axis-value", "text-anchor": "end" });
    label.textContent = formatAxisTick(value, conditionName, step);
    svg.appendChild(label);
  });
  return { topValue, minValue, plotH };
}

function sheetRenderBar(hourTimes, displayValues, color, conditionName) {
  const { wrap, svg, count } = sheetBaseSvg(hourTimes);
  const { topValue, plotH } = sheetRenderYAxis(svg, 0, Math.max(0.001, ...displayValues), true, conditionName);
  const barW = (SHEET_W - SHEET_PAD_L - 10) / count * 0.62;
  const pts = displayValues.map((v, i) => {
    const x = sheetXFor(i, count) - barW / 2;
    const barH = (v / topValue) * plotH;
    const y = SHEET_H - SHEET_PAD_B - barH;
    svg.appendChild(sheetSvgEl("rect", { x, y, width: barW, height: Math.max(1, barH), rx: 2, fill: color, opacity: i === 0 ? 1 : 0.72 }));
    return [sheetXFor(i, count), y];
  });
  return { wrap, svg, pts, extraHeight: 16 };
}

// Rain chart on a snowy stretch: snow bars (outlined, pale) and rain
// bars (solid) on ONE axis in the rain unit, plus the temperature as a
// thin line with 0 °C dashed, so the changeover is visible at a glance.
// Snow depth is much bigger than rain for the same precipitation, so
// rain bars look small beside snow — that's honest, not a mistake.
function sheetRenderSnowRain(hourTimes, rainDisplay, snowDisplay, temps) {
  const { wrap, svg, count } = sheetBaseSvg(hourTimes);
  const tops = rainDisplay.map((r, i) => (r ?? 0) + (snowDisplay[i] ?? 0));
  const { topValue, plotH } = sheetRenderYAxis(svg, 0, Math.max(0.001, ...tops), true, "rain");
  const barW = (SHEET_W - SHEET_PAD_L - 10) / count * 0.62;
  const base = SHEET_H - SHEET_PAD_B;
  const validT = temps.filter(t => t !== null && t !== undefined);
  const tMin = Math.min(-2, ...validT), tMax = Math.max(2, ...validT);
  const yT = t => base - ((t - tMin) / (tMax - tMin)) * plotH;
  const zeroY = yT(0);
  svg.appendChild(sheetSvgEl("line", { x1: SHEET_PAD_L, x2: SHEET_W - 6, y1: zeroY, y2: zeroY, stroke: "#c0392b", "stroke-width": 0.8, "stroke-dasharray": "3 3", opacity: 0.6 }));
  const pts = tops.map((_, i) => {
    const x = sheetXFor(i, count) - barW / 2;
    const rainH = ((rainDisplay[i] ?? 0) / topValue) * plotH;
    const snowH = ((snowDisplay[i] ?? 0) / topValue) * plotH;
    if (rainH > 0) svg.appendChild(sheetSvgEl("rect", { x, y: base - rainH, width: barW, height: Math.max(1, rainH), rx: 2, fill: "#2f6f4f", opacity: i === 0 ? 1 : 0.72 }));
    if (snowH > 0) svg.appendChild(sheetSvgEl("rect", { x: x + 0.5, y: base - rainH - snowH + 0.5, width: Math.max(0, barW - 1), height: Math.max(1, snowH - 1), rx: 2, fill: "#ffffff", stroke: "#4c7a8a", "stroke-width": 1 }));
    return [sheetXFor(i, count), base - rainH - snowH];
  });
  const tPts = temps.map((t, i) => t === null || t === undefined ? null : [sheetXFor(i, count), yT(t)]).filter(Boolean);
  if (tPts.length > 1) {
    svg.appendChild(sheetSvgEl("path", { d: "M" + tPts.map(p => p.join(",")).join(" L"), fill: "none", stroke: "#c0392b", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  }
  const legend = document.createElement("div");
  legend.className = "graph-legend";
  legend.innerHTML =
    '<span class="graph-legend-item"><span class="graph-legend-swatch" style="background:#fff;border:1px solid #4c7a8a"></span>Snow</span>' +
    '<span class="graph-legend-item"><span class="graph-legend-swatch" style="background:#2f6f4f"></span>Rain</span>' +
    '<span class="graph-legend-item"><span class="graph-legend-swatch" style="background:#c0392b"></span>Temp (dashed 0 °C)</span>';
  wrap.insertBefore(legend, svg);
  return { wrap, svg, pts, extraHeight: 16 };
}

function sheetRenderLine(hourTimes, displayValues, color, conditionName) {
  const { wrap, svg, count } = sheetBaseSvg(hourTimes);
  const dataMin = Math.min(...displayValues);
  const { topValue, minValue, plotH } = sheetRenderYAxis(svg, dataMin, Math.max(...displayValues), false, conditionName);
  const range = Math.max(1, topValue - minValue);
  const pts = displayValues.map((v, i) => [sheetXFor(i, count), SHEET_H - SHEET_PAD_B - ((v - minValue) / range) * plotH]);
  const areaPath = `M${pts[0][0]},${SHEET_H - SHEET_PAD_B} ` + pts.map(p => `L${p[0]},${p[1]}`).join(" ") + ` L${pts[pts.length-1][0]},${SHEET_H-SHEET_PAD_B} Z`;
  svg.appendChild(sheetSvgEl("path", { d: areaPath, fill: color, opacity: 0.12 }));
  const linePath = "M" + pts.map(p => p.join(",")).join(" L");
  svg.appendChild(sheetSvgEl("path", { d: linePath, fill: "none", stroke: color, "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  return { wrap, svg, pts, extraHeight: 16 };
}

// Dew point plus air temperature on one graph — genuinely useful
// together, not just decorative: whenever the two lines meet or nearly
// meet, relative humidity is at or near 100% (fog/dew/frost territory),
// and dew point's own height on a day when they stay well apart is a
// better "how muggy will it feel" read than raw humidity. Both share the
// same °C/°F scale, so there's no dual-axis awkwardness to work around.
// Temperature is always the higher of the two, drawn as a plain red line
// with no fill underneath — filling it too would just paint over dew
// point's own fill and muddy exactly the convergence this exists to show.
function sheetRenderDewPointWithTemp(hourTimes, dewDisplay, tempDisplay) {
  const { wrap, svg, count } = sheetBaseSvg(hourTimes);
  const dataMin = Math.min(...dewDisplay, ...tempDisplay);
  const dataMax = Math.max(...dewDisplay, ...tempDisplay);
  const { topValue, minValue, plotH } = sheetRenderYAxis(svg, dataMin, dataMax, false, "dewPoint");
  const range = Math.max(1, topValue - minValue);
  const yFor = v => SHEET_H - SHEET_PAD_B - ((v - minValue) / range) * plotH;

  const dewPts = dewDisplay.map((v, i) => [sheetXFor(i, count), yFor(v)]);
  const tempPts = tempDisplay.map((v, i) => [sheetXFor(i, count), yFor(v)]);

  const areaPath = `M${dewPts[0][0]},${SHEET_H - SHEET_PAD_B} ` + dewPts.map(p => `L${p[0]},${p[1]}`).join(" ") + ` L${dewPts[dewPts.length - 1][0]},${SHEET_H - SHEET_PAD_B} Z`;
  svg.appendChild(sheetSvgEl("path", { d: areaPath, fill: "#4c7a8a", opacity: 0.12 }));

  const tempLinePath = "M" + tempPts.map(p => p.join(",")).join(" L");
  svg.appendChild(sheetSvgEl("path", { d: tempLinePath, fill: "none", stroke: "#c0392b", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }));

  // Dew point drawn last so it stays the visually primary line, on top
  // at the moments the two converge.
  const dewLinePath = "M" + dewPts.map(p => p.join(",")).join(" L");
  svg.appendChild(sheetSvgEl("path", { d: dewLinePath, fill: "none", stroke: "#4c7a8a", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" }));

  const legend = document.createElement("div");
  legend.className = "graph-legend";
  const dewKey = document.createElement("span");
  dewKey.className = "graph-legend-item";
  dewKey.innerHTML = '<span class="graph-legend-swatch" style="background:#4c7a8a"></span>Dew point';
  const tempKey = document.createElement("span");
  tempKey.className = "graph-legend-item";
  tempKey.innerHTML = '<span class="graph-legend-swatch" style="background:#c0392b"></span>Temperature';
  legend.append(dewKey, tempKey);
  wrap.insertBefore(legend, svg);

  return { wrap, svg, pts: dewPts, extraHeight: 16 };
}

function sheetRenderWind(hourTimes, speedsDisplay, gustsDisplay, dirs) {
  // Arrow row needs its own clear space above the speed line — reserved
  // as extra top padding within the normal chart height (same baseline
  // as every other graph), rather than shifting the plotted line down
  // into the x-axis labels' space.
  const WIND_TOP_PAD = 34;
  const { wrap, svg, count } = sheetBaseSvg(hourTimes);
  const { topValue, plotH } = sheetRenderYAxis(svg, 0, Math.max(0.001, ...speedsDisplay, ...gustsDisplay), false, "wind", WIND_TOP_PAD);

  // Speed's own area fill, drawn first so it sits at the back of the
  // stack — same treatment every other line graph gets (see
  // sheetRenderLine): a solid fill under the primary line, in its own
  // colour at low opacity. Filled from speed only, not gust — gust is
  // the dashed secondary context line, filling under it too would just
  // muddy the one fill this graph needs.
  const pts = speedsDisplay.map((v, i) => [sheetXFor(i, count), SHEET_H - SHEET_PAD_B - (v / topValue) * plotH]);
  const areaPath = `M${pts[0][0]},${SHEET_H - SHEET_PAD_B} ` + pts.map(p => `L${p[0]},${p[1]}`).join(" ") + ` L${pts[pts.length - 1][0]},${SHEET_H - SHEET_PAD_B} Z`;
  svg.appendChild(sheetSvgEl("path", { d: areaPath, fill: "#4c6a58", opacity: 0.12 }));

  // Gust drawn next (and dashed) so the solid speed line still sits
  // visually on top of it — gust is the secondary/context figure here,
  // speed is still the primary reading the cell and scrubber dot are
  // built around. Model gust is itself an hourly figure like everything
  // else in this graph, so a single sharp convective gust can still get
  // smoothed into its hour rather than standing out as a spike — worth
  // knowing, not a reason to leave it off.
  const gustPts = gustsDisplay.map((v, i) => [sheetXFor(i, count), SHEET_H - SHEET_PAD_B - (v / topValue) * plotH]);
  const gustPath = "M" + gustPts.map(p => p.join(",")).join(" L");
  svg.appendChild(sheetSvgEl("path", {
    d: gustPath, fill: "none", stroke: "#c0392b", "stroke-width": 1.8,
    "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-dasharray": "4 3"
  }));

  const linePath = "M" + pts.map(p => p.join(",")).join(" L");
  svg.appendChild(sheetSvgEl("path", { d: linePath, fill: "none", stroke: "#4c6a58", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }));

  // Direction arrows spaced out along the top strip — no connecting
  // lines down to the axis, just the arrow on a plain halo so the row
  // reads cleanly at a glance. Roughly every 4 hours for 24h, every 8
  // for 48h, so the row never gets crowded regardless of range.
  const step = Math.max(1, Math.round(count / 6));
  const arrowY = 15;
  dirs.forEach((deg, i) => {
    if (i % step !== 0 || deg === null || deg === undefined) return;
    const x = sheetXFor(i, count);
    svg.appendChild(sheetSvgEl("circle", { cx: x, cy: arrowY, r: 11, class: "wind-dir-halo" }));
    const rotation = windArrowRotation(deg);
    const g = sheetSvgEl("g", { transform: `translate(${x},${arrowY}) rotate(${rotation})` });
    g.appendChild(sheetSvgEl("path", { d: "M0,-7 L5,6 L0,2.5 L-5,6 Z", fill: "#2f6f4f" }));
    svg.appendChild(g);
  });

  const legend = document.createElement("div");
  legend.className = "graph-legend";
  const speedKey = document.createElement("span");
  speedKey.className = "graph-legend-item";
  speedKey.innerHTML = '<span class="graph-legend-swatch" style="background:#4c6a58"></span>Speed';
  const gustKey = document.createElement("span");
  gustKey.className = "graph-legend-item";
  gustKey.innerHTML = '<span class="graph-legend-swatch" style="background:#c0392b"></span>Gust';
  legend.append(speedKey, gustKey);
  wrap.insertBefore(legend, svg);

  return { wrap, svg, pts, extraHeight: 16 };
}

// Takes the three real bands rather than one blended percentage — low
// and mid are close enough in visual effect at this size to read as
// "the same grey blob" (mid weighted down slightly, since it's higher
// and thinner in practice), drawn exactly as the old single-value icon
// was. High cloud (cirrus) is drawn separately: real high cloud doesn't
// thicken or darken the sky the way low cloud does, it just hazes it —
// folding it into the same blended number would lose exactly the
// distinction splitting cloud cover into bands was for, so it gets its
// own thin streaks layered on top, with opacity (not size or shape)
// scaling with its own percentage.
function sheetCloudIcon(low, mid, high, isNight) {
  const c = document.createElementNS(SHEET_SVG_NS, "svg");
  c.setAttribute("viewBox", "0 0 32 32");
  c.classList.add("sun-icon");

  if (isNight) {
    c.appendChild(sheetSvgEl("path", { d: "M20 6a10 10 0 1 0 8 16 8 8 0 0 1-8-16z", fill: "#3b4a63" }));
    return c;
  }

  const blobPct = Math.max(low, mid * 0.8);

  if (blobPct < 15) {
    c.appendChild(sheetSvgEl("circle", { cx: 16, cy: 16, r: 8, fill: "#e8a83c" }));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x1 = 16 + Math.cos(a) * 11, y1 = 16 + Math.sin(a) * 11;
      const x2 = 16 + Math.cos(a) * 14, y2 = 16 + Math.sin(a) * 14;
      c.appendChild(sheetSvgEl("line", { x1, y1, x2, y2, stroke: "#e8a83c", "stroke-width": 2, "stroke-linecap": "round" }));
    }
  } else {
    // Cloud shading darkens with cover; a peek of sun behind it if partial.
    // Built from overlapping ellipses rather than a single fiddly path.
    const shade = 0.35 + (blobPct / 100) * 0.55;
    const grey = Math.round(230 - shade * 130);
    if (blobPct < 60) {
      c.appendChild(sheetSvgEl("circle", { cx: 12, cy: 13, r: 6, fill: "#e8a83c", opacity: 0.85 }));
    }
    const g = sheetSvgEl("g", {});
    g.appendChild(sheetSvgEl("ellipse", { cx: 13, cy: 19, rx: 7, ry: 5.5, fill: `rgb(${grey},${grey+6},${grey+8})` }));
    g.appendChild(sheetSvgEl("ellipse", { cx: 19, cy: 17, rx: 6, ry: 5.2, fill: `rgb(${grey},${grey+6},${grey+8})` }));
    g.appendChild(sheetSvgEl("ellipse", { cx: 16, cy: 21.5, rx: 9, ry: 4.2, fill: `rgb(${grey},${grey+6},${grey+8})` }));
    c.appendChild(g);
  }

  // High/cirrus streaks, independent of the low/mid blob above — only
  // drawn once genuinely present, since a faint haze under 20% wouldn't
  // read as anything other than visual noise at this size.
  if (high >= 20) {
    const streaks = sheetSvgEl("g", { opacity: Math.min(0.6, 0.15 + (high / 100) * 0.45) });
    [[4, 6, 13, 5], [8, 9, 15, 4], [17, 5, 12, 3.5]].forEach(([x, y, w, h]) => {
      streaks.appendChild(sheetSvgEl("ellipse", { cx: x + w / 2, cy: y, rx: w / 2, ry: h / 2, fill: "#e9edf2" }));
    });
    c.appendChild(streaks);
  }

  return c;
}

// ---- Cloud view: layered sky pictures and likely cloud type (Dec 2026) ----
// The Cloud sheet used to reuse Sunshine's strip (a sun, or a moon at
// night), so the two said the same thing. Now each picture shows the
// sky in its three layers — high at the top, mid in the middle, low at
// the bottom — drawn as the likely kind of cloud, day and night alike.
// No sun anywhere: Sunshine has its own sheet. A clear night is a
// crescent moon on a dark sky; the moon hides behind thick low cloud.
//
// Nobody forecasts the cloud TYPE, so it's an educated guess from clues
// the forecasts do give: which layer the cloud is in, showers versus
// steady rain or drizzle, the weather code (fog, thunder), and CAPE
// (how strongly the air wants to rise). The clues come from the Met
// Office source alone, like UV; the layer amounts are the usual blend.
// The front page's Cloud box is deliberately unchanged.
const CLOUD_TYPE_NAMES = {
  Cb: "cumulonimbus", Cu: "cumulus", St: "stratus", Sc: "stratocumulus", Fog: "fog",
  As: "altostratus", Ac: "altocumulus", Cs: "cirrostratus", Ci: "cirrus"
};
const CLOUD_LAYER_MIN = 20; // % before a layer counts as having cloud in it

// Total cover from the three layers, assuming they overlap at random
// (cloud in one layer is as likely over a gap as over cloud below).
function cloudTotalFrom(low, mid, high) {
  const f = v => Math.max(0, Math.min(100, v ?? 0)) / 100;
  return 100 * (1 - (1 - f(low)) * (1 - f(mid)) * (1 - f(high)));
}

// The likely cloud in each layer for one hour, plus the one to name.
function likelyCloudTypes({ low, mid, high, weatherCode, showers, cape, daytime }) {
  low = low ?? 0; mid = mid ?? 0; high = high ?? 0;
  const wc = Number.isFinite(weatherCode) ? weatherCode : null;
  const sh = Number.isFinite(showers) ? showers : 0;
  const cp = Number.isFinite(cape) ? cape : null;
  const thunder = wc !== null && wc >= 95;
  const showery = sh >= 0.2 || (wc !== null && wc >= 80 && wc <= 86);
  const drizzle = wc !== null && wc >= 51 && wc <= 57;
  const steadyRain = wc !== null && wc >= 61 && wc <= 67;
  let lowType = null, midType = null, highType = null;
  if (wc === 45 || wc === 48) lowType = "Fog";
  else if (thunder) lowType = "Cb";
  else if (low >= CLOUD_LAYER_MIN) {
    const convective = showery || (cp !== null && cp >= 150 && daytime);
    if (convective) lowType = (cp !== null && cp >= 1000 && sh >= 1) ? "Cb" : "Cu";
    else lowType = (drizzle || low >= 90) ? "St" : "Sc";
  }
  if (mid >= CLOUD_LAYER_MIN) midType = (mid >= 70 || steadyRain) ? "As" : "Ac";
  if (high >= CLOUD_LAYER_MIN) highType = high >= 75 ? "Cs" : "Ci";
  const main = lowType === "Cb" || lowType === "Fog" ? lowType
    : lowType && low >= Math.max(mid, high) * 0.6 ? lowType
    : midType && mid >= high * 0.6 ? midType
    : highType || lowType || midType;
  return { lowType, midType, highType, main, thunder, showery: showery || lowType === "Cb" };
}

// Readout text for one hour: the main cloud, a second layer when
// there's a fair amount of it (40%+), and the total cover. No "Likely":
// it's a forecast, and the footnote says the type is a best guess.
const CLOUD_SECOND_LAYER_MIN = 40;
function cloudReadoutText(types, total, wet = false, snowy = false, layers = {}) {
  const cover = `cover ${Math.round(total)}%`;
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  if (types.main === "Fog") return `Fog · ${cover}`;
  if (!types.main || total < 10) return `Clear · ${cover}`;
  let name = CLOUD_TYPE_NAMES[types.main];
  if (types.main === "Cu" && types.towering) name = "towering cumulus";
  if (types.main === "Cb" && types.thunder) name += ", thunder possible";
  else if ((types.main === "Cu" || types.main === "Cb") && wet) name += snowy ? ", snow showers" : ", showers";
  else if (wet && ["St", "Sc", "As"].includes(types.main)) name += snowy ? ", snow" : ", rain";
  // A second, different layer worth mentioning.
  const order = [["low", types.lowType], ["mid", types.midType], ["high", types.highType]];
  const mainIdx = order.findIndex(([, t]) => t === types.main);
  const other = order
    .map(([band, t], i) => ({ band, t, i, pct: layers[band] ?? 0 }))
    .filter(o => o.t && o.i !== mainIdx && o.t !== types.main && o.pct >= CLOUD_SECOND_LAYER_MIN)
    .sort((x, y) => y.pct - x.pct)[0];
  if (other) name += `, ${CLOUD_TYPE_NAMES[other.t]} ${other.i > mainIdx ? "above" : "below"}`;
  return `${cap(name)} · ${cover}`;
}

// ---- Airfield cloud corrections (Dec 2026) ----
// A GitHub job (scripts/aviation-cloud.mjs) compares the forecasters'
// cloud with real METAR reports at UK airfields and keeps running
// totals of how wrong they are there, in heights above sea level. Here
// those lessons are carried to the place being viewed — but only from
// airfields that are like it:
//  - near: within 40 km, nearer counts for more;
//  - similar height: an airfield 100 m higher counts for about a third
//    as much, 200 m higher about a seventh (Bristol, ~190 m on the
//    Mendip edge, barely affects Zoy on the Levels; Yeovilton, ~20 m on
//    flat open country, counts for a lot);
//  - same side of the coast: coastal and inland airfields don't swap.
// Two corrections, both only for low and mid cloud (high cloud isn't
// reported well enough to learn from):
//  - slow: the models' learned habit for that amount of forecast cloud,
//    day or night, once there are enough comparisons;
//  - fast: if the latest report (under 2 h old) shows the forecast is
//    off right now, the next hours are nudged the same way, fading to
//    nothing over 6 hours.
// TAFs give a second opinion on cloud type only: CB or thunder in a
// nearby airfield's TAF turns "likely cumulus" into cumulonimbus, TCU
// into towering cumulus. They never invent cloud the models don't have.
const AVIATION_FILE = "data/aviation/cloud-corrections.json";
const AVIATION_MAX_KM = 40;
const AVIATION_TAF_KM = 30;
const AVIATION_ELEV_SCALE_M = 100;
const AVIATION_COAST_KM = 8;
const AVIATION_MIN_SAMPLES = 10;
const AVIATION_SHRINK = 40;
const AVIATION_NOWCAST_HOURS = 6;
const AVIATION_NOWCAST_MAX_AGE_MS = 2 * 3600 * 1000;
let aviationData = null;
let aviationLoad = null;
let aviationCoastline = null;

function loadAviationCorrections() {
  if (!aviationLoad) {
    aviationLoad = (async () => {
      try {
        const res = await fetchWithTimeout(AVIATION_FILE, {}, 10000);
        if (res.ok) aviationData = await res.json();
      } catch { /* no corrections this time — cloud stays as forecast */ }
      try {
        if (aviationData && !aviationCoastline) {
          const res = await fetchWithTimeout("data/coastline-50m.json", {}, 15000);
          if (res.ok) aviationCoastline = await res.json();
        }
      } catch { /* coast unknown: coastal matching just counts for less */ }
      return aviationData;
    })();
  }
  return aviationLoad;
}

function aviationDistanceKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

// The airfields that count for a place, each with its weight (0-1).
function aviationStationsFor(lat, lon, elevM) {
  if (!aviationData?.stations || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  let placeCoastal = null;
  if (aviationCoastline && typeof distanceToCoastKm === "function") {
    const km = distanceToCoastKm(aviationCoastline, lat, lon, 30);
    placeCoastal = km !== null && km <= AVIATION_COAST_KM;
  }
  return Object.values(aviationData.stations)
    .filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon))
    .map(s => {
      const km = aviationDistanceKm(lat, lon, s.lat, s.lon);
      if (km > AVIATION_MAX_KM) return null;
      const wDist = 1 - km / AVIATION_MAX_KM;
      const wElev = Number.isFinite(elevM) && Number.isFinite(s.elevM)
        ? Math.exp(-Math.abs(elevM - s.elevM) / AVIATION_ELEV_SCALE_M) : 0.5;
      const wCoast = placeCoastal === null ? 0.7 : (placeCoastal === !!s.coastal ? 1 : 0.4);
      return { station: s, km, weight: wDist * wElev * wCoast };
    })
    .filter(x => x && x.weight >= 0.05)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4);
}

function aviationBucket(pct) { return pct < 25 ? 0 : pct < 50 ? 1 : pct < 75 ? 2 : 3; }

// The learned (observed - forecast) for this amount of forecast cloud,
// shrunk towards 0 while there are few comparisons; 0 below 10.
function aviationOffset(station, band, isDay, forecastPct) {
  const cell = station.learn?.[band]?.[isDay ? "day" : "night"]?.[aviationBucket(forecastPct)];
  if (!cell || !(cell[0] >= AVIATION_MIN_SAMPLES)) return 0;
  return (cell[1] / cell[0]) * (cell[0] / (cell[0] + AVIATION_SHRINK));
}

// Rewrites state.hourly.skyLow / skyMid from their raw blends with the
// airfield corrections (or leaves them raw when none apply).
function applyAviationCloudCorrection() {
  const h = state.hourly;
  if (!h.skyLowRaw) return;
  h.skyLow = h.skyLowRaw.slice();
  h.skyMid = h.skyMidRaw.slice();
  h.aviationUsed = [];
  const picks = aviationStationsFor(state.lat, state.lon, h.elevation);
  if (!picks.length) return;
  const totalW = picks.reduce((a, p) => a + p.weight, 0);
  const norm = Math.max(totalW, 0.5); // little weight in total -> only part of a correction
  const now = Date.now();
  let used = false;
  ["low", "mid"].forEach(band => {
    const key = band === "low" ? "skyLow" : "skyMid";
    const raw = band === "low" ? h.skyLowRaw : h.skyMidRaw;
    raw.forEach((f, i) => {
      if (f === null || f === undefined) return;
      const when = new Date(h.times[i]);
      const isDay = isDaytime(when);
      let slow = 0, nudge = 0;
      picks.forEach(({ station, weight }) => {
        const off = aviationOffset(station, band, isDay, f);
        if (off) used = true;
        slow += weight * off;
        const L = station.latest;
        const obs = L?.[band], fcThen = band === "low" ? L?.fcLow : L?.fcMid;
        if (L && obs !== null && obs !== undefined && fcThen !== null && fcThen !== undefined && now - L.obsTime <= AVIATION_NOWCAST_MAX_AGE_MS) {
          const obsIsDay = isDaytime(new Date(L.obsTime));
          const expected = Math.max(0, Math.min(100, fcThen + aviationOffset(station, band, obsIsDay, fcThen)));
          const hoursAhead = (when.getTime() - L.obsTime) / 3600000;
          const fade = hoursAhead <= 0 ? 1 : Math.max(0, 1 - hoursAhead / AVIATION_NOWCAST_HOURS);
          if (fade > 0) { nudge += weight * (obs - expected) * fade; used = true; }
        }
      });
      h[key][i] = Math.max(0, Math.min(100, f + (slow + nudge) / norm));
    });
  });
  if (used) h.aviationUsed = picks.filter(p => p.weight >= 0.15).map(p => ({ name: p.station.name || p.station.icao, km: p.km }));
}

// "CB" / "TCU" / null: a nearby, similar airfield's TAF for this time.
function aviationTafTypeAt(whenMs) {
  const picks = aviationStationsFor(state.lat, state.lon, state.hourly.elevation)
    .filter(p => p.km <= AVIATION_TAF_KM && p.weight >= 0.2);
  let found = null;
  picks.forEach(({ station }) => (station.taf || []).forEach(t => {
    if (whenMs >= t.from && whenMs < t.to) {
      if (t.type === "CB") found = "CB";
      else if (!found) found = "TCU";
    }
  }));
  return found;
}

// The expanded Cloud view (Dec 2026): one continuous panorama of the
// sky across the whole 24 or 48 hours, fitted to the screen width like
// the app's other hourly graphs, and read the same way — drag a finger
// along it and the readout shows that hour; lift and it returns to
// "Now". The sky shades from day blue into a soft slate at night (not
// near-black), warmer at dawn and dusk; clouds run on from hour to hour
// and every layer is drawn at its own height. Clouds are placed at fixed
// spacings along the strip (not one per hour), so they keep their shape
// whether an hour is 13 px wide (24 h) or 7 px (48 h). Spell names sit
// underneath as captions. Drawn only from numbers, never from text the
// app was given. The explanation lives behind the (i) button, keeping
// this sheet as uncluttered as the others.
const CLOUD_PANO_W = 320;      // drawing width (scaled to the screen)
const CLOUD_PANO_SKY_H = 78;
function cloudPanoramaHours(hourTimes, count) {
  const h = state.hourly;
  const out = [];
  for (let i = 0; i < count; i++) {
    const date = new Date(hourTimes[i]);
    const low = h.skyLow?.[i] ?? 0, mid = h.skyMid?.[i] ?? 0, high = h.skyHigh?.[i] ?? 0;
    const night = !isDaytime(date);
    const types = likelyCloudTypes({ low, mid, high, weatherCode: h.weatherCode?.[i], showers: h.showers?.[i], cape: h.cape?.[i], daytime: !night });
    if (types.lowType === "Cu") {
      const taf = aviationTafTypeAt(date.getTime());
      if (taf === "CB") { types.lowType = "Cb"; if (types.main === "Cu") types.main = "Cb"; }
      else if (taf === "TCU") types.towering = true;
    }
    // Wet only where Cloude's own blended rain view (rain only) or snow
    // figure has some, so this view always agrees with the rain view.
    const snowy = (h.snowDepth?.[i] ?? 0) >= SNOW_HOUR_MIN_MM;
    const wet = snowy || (h.rainOnly?.[i] ?? h.precipitation?.[i] ?? 0) >= 0.1;
    const total = cloudTotalFrom(low, mid, high);
    out.push({ i, iso: hourTimes[i], date, low, mid, high, night, types, wet, snowy, total,
      text: cloudReadoutText(types, total, wet, snowy, { low, mid, high }) });
  }
  return out;
}

// Runs of consecutive hours sharing a key -> [{from, to, key}] (to exclusive).
function cloudRuns(hours, keyFn) {
  const runs = [];
  hours.forEach((hr, idx) => {
    const key = keyFn(hr);
    const last = runs[runs.length - 1];
    if (last && last.key === key && last.to === idx) last.to = idx + 1;
    else runs.push({ from: idx, to: idx + 1, key });
  });
  return runs;
}

function cloudPanoramaSvg(hours) {
  const n = hours.length, W = CLOUD_PANO_W, SKY = CLOUD_PANO_SKY_H, PX = W / n;
  const DAY = "#dbe8f7", NIGHT = "#5a6a8c", DAWN = "#ead8c6";
  const x = idx => idx * PX;
  const hourAt = px => hours[Math.max(0, Math.min(n - 1, Math.floor(px / PX)))];
  // Positions every `step` px along the strip, each with the hour under it.
  const slots = (step, offset = step / 2) => {
    const out = [];
    for (let px = offset; px < W; px += step) out.push({ px, hr: hourAt(px), k: out.length });
    return out;
  };
  let defs = `<linearGradient id="cloud-pano-sky" x1="0" x2="1" y1="0" y2="0">`;
  hours.forEach((hr, idx) => {
    const prev = hours[idx - 1];
    if (prev && prev.night !== hr.night) defs += `<stop offset="${(idx / n).toFixed(4)}" stop-color="${DAWN}"/>`;
    defs += `<stop offset="${((idx + 0.5) / n).toFixed(4)}" stop-color="${hr.night ? NIGHT : DAY}"/>`;
  });
  defs += `</linearGradient>`;
  let s = `<defs>${defs}</defs><rect width="${W}" height="${SKY}" rx="8" fill="url(#cloud-pano-sky)"/>`;
  const col = night => night
    ? { hi: "#aeb8cc", mid: "#8793ab", st: "#7a859c", stDark: "#66708a", cu: "#8a95ad", cuWet: "#7a859c", edge: "#9aa5bb", rain: "#a9c0dc", flash: "#f2c35a", fog: "#9aa4b8", cb: "#6e7890", cbBase: "#545d72" }
    : { hi: "#b4bec8", mid: "#aab4be", st: "#9aa4ad", stDark: "#7b858e", cu: "#ffffff", cuWet: "#b9c2ca", edge: "#c3ccd5", rain: "#6f8fb3", flash: "#e8a83c", fog: "#c9d1d8", cb: "#8c97a2", cbBase: "#4d5761" };
  const band = (from, to, y, h, fill, op = 1) =>
    `<rect x="${(x(from) - 3).toFixed(1)}" y="${y}" width="${(x(to) - x(from) + 6).toFixed(1)}" height="${h}" rx="${h / 2}" fill="${fill}" opacity="${op}"/>`;

  // Moon: one per stretch of night (2 h+) not hidden by thick low cloud
  // or a mid-level veil.
  cloudRuns(hours, hr => hr.night && !(hr.types.lowType && hr.low >= 70) && hr.types.midType !== "As" && hr.types.lowType !== "Cb" && hr.types.lowType !== "Fog")
    .filter(r => r.key && r.to - r.from >= 2 && x(r.to) - x(r.from) >= 16)
    .forEach(r => { const cx = x((r.from + r.to) / 2); s += `<path d="M${cx.toFixed(1)} 9a9 9 0 1 0 8 13 7 7 0 0 1-8-13z" fill="#f1ead0"/>`; });

  // High layer: cirrostratus veil as a band, cirrus as streaks.
  cloudRuns(hours, hr => hr.types.highType === "Cs" ? `Cs${hr.night}` : null).filter(r => r.key)
    .forEach(r => { s += band(r.from, r.to, 6, 12, col(r.key.endsWith("true")).hi, 0.55); });
  slots(30).forEach(({ px, hr, k }) => {
    if (hr.types.highType !== "Ci") return;
    const op = Math.min(0.95, 0.35 + hr.high / 100).toFixed(2);
    s += `<path d="M${(px - 13).toFixed(1)} ${12 + (k % 2) * 5} q13 -5 26 2" fill="none" stroke="${col(hr.night).hi}" stroke-width="1.8" stroke-linecap="round" opacity="${op}"/>`;
  });
  // Mid layer: altostratus as a band, altocumulus as small puffs.
  cloudRuns(hours, hr => hr.types.midType === "As" ? `As${hr.night}` : null).filter(r => r.key)
    .forEach(r => { s += band(r.from, r.to, 22, 12, col(r.key.endsWith("true")).mid, 0.75); });
  slots(16).forEach(({ px, hr, k }) => {
    if (hr.types.midType !== "Ac" || (hr.mid <= 50 && k % 2)) return;
    s += `<ellipse cx="${px.toFixed(1)}" cy="${27 + (k % 2) * 2}" rx="6.5" ry="3.4" fill="${col(hr.night).mid}" opacity="${(0.45 + hr.mid / 150).toFixed(2)}"/>`;
  });
  // Low layer: stratus and fog as bands, stratocumulus as a lumpy row,
  // cumulus as heaps, cumulonimbus as one anvil over its spell.
  cloudRuns(hours, hr => hr.types.lowType === "St" ? `St|${hr.night}|${hr.low >= 90}` : null).filter(r => r.key).forEach(r => {
    const [, night, dark] = r.key.split("|");
    const c = col(night === "true");
    s += band(r.from, r.to, 40, 22, dark === "true" ? c.stDark : c.st);
  });
  cloudRuns(hours, hr => hr.types.lowType === "Fog" ? `Fog${hr.night}` : null).filter(r => r.key).forEach(r => {
    const c = col(r.key.endsWith("true"));
    s += band(r.from, r.to, 48, 5, c.fog, 0.6) + band(r.from, r.to, 56, 5, c.fog, 0.8) + band(r.from, r.to, 64, 6, c.fog, 0.9);
  });
  slots(13).forEach(({ px, hr, k }) => {
    if (hr.types.lowType !== "Sc") return;
    const c = col(hr.night), big = hr.low > 60;
    s += `<ellipse cx="${px.toFixed(1)}" cy="${51 - (k % 2)}" rx="${big ? 9 : 7}" ry="${big ? 7 : 5.5}" fill="${big ? c.stDark : c.st}"/>`;
  });
  slots(24).forEach(({ px, hr }) => {
    if (hr.types.lowType !== "Cu") return;
    const c = col(hr.night);
    const k = (0.75 + Math.min(1, hr.low / 100) * 0.45) * (hr.types.towering ? 1.35 : 1);
    s += `<path transform="translate(${(px - 12 * k).toFixed(1)} 60) scale(${k.toFixed(2)})" d="M0 0 H24 a6 6 0 0 0 -3 -11 a8 8 0 0 0 -14 -3 a6 6 0 0 0 -7 7 a5 5 0 0 0 0 7 z" fill="${hr.wet ? c.cuWet : c.cu}" stroke="${c.edge}" stroke-width="0.8"/>`;
  });
  cloudRuns(hours, hr => hr.types.lowType === "Cb" ? `Cb${hr.night}` : null).filter(r => r.key).forEach(r => {
    const c = col(r.key.endsWith("true"));
    const cx = x((r.from + r.to) / 2);
    const w = Math.max(14, Math.min(60, (x(r.to) - x(r.from)) * 0.6 + 10)); // half-width of the anvil
    s += `<path d="M${cx - w} 9 Q${cx} 3 ${cx + w} 8 Q${cx + w * 0.55} 13 ${cx + w * 0.3} 14 L${cx + w * 0.25} 24 Q${cx + w * 0.5} 30 ${cx + w * 0.45} 40 Q${cx + w * 0.6} 48 ${cx + w * 0.5} 58 H${cx - w * 0.5} Q${cx - w * 0.65} 48 ${cx - w * 0.45} 40 Q${cx - w * 0.55} 30 ${cx - w * 0.2} 24 L${cx - w * 0.2} 14 Q${cx - w * 0.6} 13 ${cx - w} 9 z" fill="${c.cb}"/>`;
    s += `<rect x="${cx - w * 0.52}" y="56" width="${w * 1.04}" height="6" rx="3" fill="${c.cbBase}"/>`;
  });
  // Rain or snow under wet hours; lightning where thunder is forecast.
  slots(6).forEach(({ px, hr }) => {
    if (!hr.wet) return;
    const top = hr.types.lowType ? 64 : hr.types.midType ? 38 : null;
    if (top === null) return;
    const c = col(hr.night);
    s += hr.snowy
      ? `<circle cx="${px.toFixed(1)}" cy="${top + 5}" r="1.3" fill="#ffffff" stroke="${c.rain}" stroke-width="0.5"/>`
      : `<line x1="${px.toFixed(1)}" y1="${top}" x2="${(px - 2).toFixed(1)}" y2="${top + 8}" stroke="${c.rain}" stroke-width="1.2" stroke-linecap="round"/>`;
  });
  slots(26).forEach(({ px, hr }) => {
    if (!(hr.types.thunder && hr.types.lowType === "Cb")) return;
    s += `<path d="M${px.toFixed(1)} 62 l-4 6 h4 l-3 7" fill="none" stroke="${col(hr.night).flash}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`;
  });

  // Captions: spell names under the sky. A one-hour spell that isn't
  // wet or thundery folds into its neighbour's; captions shorten or drop
  // rather than overlap (dragging along still gives every hour's detail).
  const caption = hr => {
    const t = hr.types;
    if (t.main === "Fog") return "Fog";
    if (!t.main || hr.total < 10) return "Clear";
    let name = t.main === "Cu" && t.towering ? "towering cumulus" : CLOUD_TYPE_NAMES[t.main];
    if (hr.wet && t.main !== "Cb") name += (t.main === "Cu" ? (hr.snowy ? ", snow showers" : ", showers") : (hr.snowy ? ", snow" : ", rain"));
    return name.charAt(0).toUpperCase() + name.slice(1);
  };
  const merged = [];
  cloudRuns(hours, caption).forEach(r => {
    const hr = hours[r.from];
    if (r.to - r.from === 1 && !hr.wet && !hr.types.thunder && merged.length) merged[merged.length - 1].to = r.to;
    else merged.push({ ...r });
  });
  // Work out each caption's shown text, then merge neighbours that end
  // up showing the same words (e.g. "Sc" and "Sc" once ", rain" is cut).
  const fitLabel = (text, w) => {
    const maxChars = Math.floor((w - 6) / 6.2);
    if (text.length <= maxChars) return text;
    // Too long: drop the ", showers" part, then fall back to the
    // standard short form used on TAFs (Cb, Cu, St...), then nothing.
    const short = text.split(",")[0];
    const abbr = { Cumulonimbus: "Cb", Cumulus: "Cu", "Towering cumulus": "TCu", Stratus: "St", Stratocumulus: "Sc",
      Altostratus: "As", Altocumulus: "Ac", Cirrus: "Ci", Cirrostratus: "Cs" }[short];
    return short.length <= maxChars ? short : abbr && abbr.length <= Math.max(maxChars, 3) ? abbr : "";
  };
  const shown = [];
  merged.forEach(r => {
    const label = fitLabel(r.key, x(r.to) - x(r.from));
    const last = shown[shown.length - 1];
    if (last && label && last.label === label) { last.to = r.to; last.label = fitLabel(last.key === r.key ? r.key : label, x(last.to) - x(last.from)); }
    else shown.push({ ...r, label });
  });
  shown.forEach(r => {
    const label = r.label;
    if (label) s += `<text x="${((x(r.from) + x(r.to)) / 2).toFixed(1)}" y="${SKY + 14}" font-size="10.5" text-anchor="middle" fill="#6b7d70">${label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>`;
    if (r.from > 0) s += `<line x1="${x(r.from).toFixed(1)}" x2="${x(r.from).toFixed(1)}" y1="${SKY + 4}" y2="${SKY + 18}" stroke="#d3dbd5" stroke-width="1"/>`;
  });
  // Hour marks (every 3 h over 24 h, every 6 h over 48 h), day name at midnight.
  const every = n > 30 ? 6 : 3;
  hours.forEach((hr, idx) => {
    const hh = hr.date.getHours();
    if (hh % every !== 0) return;
    const midnight = hh === 0 && idx > 0;
    const label = midnight ? hr.date.toLocaleDateString(undefined, { weekday: "short" }) : String(hh).padStart(2, "0");
    const cx = Math.max(8, Math.min(W - 8, x(idx)));
    s += `<text x="${cx.toFixed(1)}" y="${SKY + 32}" font-size="10" text-anchor="middle" fill="${midnight ? "#2f6f4f" : "#8a968d"}" font-weight="${midnight ? 600 : 400}">${label}</text>`;
    if (midnight) s += `<line x1="${x(idx).toFixed(1)}" x2="${x(idx).toFixed(1)}" y1="0" y2="${SKY}" stroke="#ffffff" stroke-width="1" opacity="0.6" stroke-dasharray="3 3"/>`;
  });
  s += `<line class="cloud-pano-cursor" x1="0" x2="0" y1="0" y2="${SKY}" stroke="#2f6f4f" stroke-width="1.5" style="display:none"/>`;
  return `<svg class="cloud-pano-svg" viewBox="0 0 ${W} ${SKY + 40}" width="100%" role="img" aria-label="Cloud for the next ${n} hours">${s}</svg>`;
}

function renderCloudSkyGrid(hourTimes, count) {
  const hours = cloudPanoramaHours(hourTimes, count);
  const wrap = document.createElement("div");
  wrap.className = "graph-wrap cloud-pano";
  wrap.innerHTML = cloudPanoramaSvg(hours);
  const svg = wrap.querySelector("svg");
  const cursor = wrap.querySelector(".cloud-pano-cursor");
  const PX = CLOUD_PANO_W / Math.max(1, hours.length);
  const defaultReadout = { time: "Now", value: hours[0]?.text ?? "–" };
  const showAt = idx => {
    const hr = hours[idx];
    if (!hr) return;
    const cx = idx * PX + PX / 2;
    cursor.setAttribute("x1", cx); cursor.setAttribute("x2", cx);
    cursor.style.display = "";
    readoutTime.textContent = idx === 0 ? "Now" : sheetClockLabel(hr.iso);
    readoutValue.textContent = hr.text;
  };
  const reset = () => {
    cursor.style.display = "none";
    readoutTime.textContent = defaultReadout.time;
    readoutValue.textContent = defaultReadout.value;
  };
  wrap.cloudSelect = showAt; // for tests
  wrap.cloudReset = reset;
  reset();
  // Same feel as every other hourly graph: press and drag anywhere on the
  // sheet below the readout, the readout follows the finger, lifting
  // returns to "Now". Same clean-up as attachSheetScrubber.
  if (activeSheetScrubCleanup) activeSheetScrubCleanup();
  requestAnimationFrame(() => {
    const sheetEl = svg.closest(".sheet") || svg;
    const bodyEl = svg.closest("#sheetBody") || sheetEl;
    let dragging = false;
    const idxAt = clientX => {
      const r = svg.getBoundingClientRect();
      return Math.max(0, Math.min(hours.length - 1, Math.floor(((clientX - r.left) / r.width) * hours.length)));
    };
    const onDown = e => {
      if (!svg.isConnected) { cleanup(); return; }
      if (e.target.closest && e.target.closest("button, a, input, select, textarea, label")) return;
      if (e.clientY < svg.getBoundingClientRect().top) return;
      dragging = true;
      try { sheetEl.setPointerCapture(e.pointerId); } catch { /* fine without it */ }
      showAt(idxAt(e.clientX));
    };
    const onMove = e => { if (dragging) showAt(idxAt(e.clientX)); };
    const onEnd = () => { if (!dragging) return; dragging = false; reset(); };
    const endEvents = ["pointerup", "pointercancel", "lostpointercapture"];
    sheetEl.addEventListener("pointerdown", onDown);
    sheetEl.addEventListener("pointermove", onMove);
    endEvents.forEach(evt => sheetEl.addEventListener(evt, onEnd));
    sheetEl.style.touchAction = "pan-y";
    const observer = new MutationObserver(() => { if (!svg.isConnected) cleanup(); });
    observer.observe(bodyEl, { childList: true, subtree: true });
    function cleanup() {
      sheetEl.removeEventListener("pointerdown", onDown);
      sheetEl.removeEventListener("pointermove", onMove);
      endEvents.forEach(evt => sheetEl.removeEventListener(evt, onEnd));
      sheetEl.style.touchAction = "";
      observer.disconnect();
      if (activeSheetScrubCleanup === cleanup) activeSheetScrubCleanup = null;
    }
    activeSheetScrubCleanup = cleanup;
  });
  // The explanation, tucked behind a small (i) button at the bottom.
  const info = document.createElement("div");
  info.className = "cloud-info";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "cloud-info-button";
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-label", "About this view");
  btn.textContent = "i";
  const text = document.createElement("p");
  text.className = "cloud-info-text";
  text.hidden = true;
  const used = state.hourly.aviationUsed || [];
  text.textContent = "The sky in layers: high cloud at the top, mid in the middle, low at the bottom. Drag along it for any hour's cloud and total cover. " +
    "The cloud type is Cloude's best guess from the forecasts, not a report." +
    (used.length ? ` Low and mid cloud corrected using airfield reports from ${used.map(a => `${a.name} (${Math.round(a.km)} km)`).join(", ")}.` : "");
  btn.addEventListener("click", () => {
    text.hidden = !text.hidden;
    btn.setAttribute("aria-expanded", String(!text.hidden));
  });
  info.append(btn, text);
  wrap.appendChild(info);
  return wrap;
}

function sheetRenderSunStrip(hourTimes, lowSeries, midSeries, highSeries) {
  const wrap = document.createElement("div");
  wrap.className = "graph-wrap";
  const strip = document.createElement("div");
  strip.className = "sun-strip";
  // Every 2 hours keeps a 48h range from feeling cramped; 24h just shows
  // every other hour too, which is plenty of resolution for cloud cover.
  hourTimes.forEach((iso, i) => {
    if (i % 2 !== 0) return;
    const date = new Date(iso);
    const isNight = !isDaytime(date);
    const cell = document.createElement("div");
    cell.className = "sun-cell";
    cell.appendChild(sheetCloudIcon(lowSeries[i] ?? 0, midSeries[i] ?? 0, highSeries[i] ?? 0, isNight));
    const label = document.createElement("span");
    label.className = "sun-hour-label";
    label.textContent = sheetAxisTickLabel(iso);
    cell.appendChild(label);
    strip.appendChild(cell);
  });
  wrap.appendChild(strip);
  return wrap;
}

// Runs a finger along the time axis: a vertical line tracks the nearest
// hour and a dot marks the exact data point, while the actual time+value
// readout lives in the fixed bar above the graph rather than under the
// finger — the one place guaranteed not to get covered by the hand doing
// the dragging.
// Undoes the previous graph's sheet-wide scrub listeners - see the end
// of attachSheetScrubber.
let activeSheetScrubCleanup = null;

function attachSheetScrubber({ svg, pts, extraHeight, formatReadout, defaultReadout }) {
  const touchArea = sheetSvgEl("rect", { x: 0, y: 0, width: SHEET_W, height: SHEET_H + extraHeight, class: "graph-touch-area" });
  svg.appendChild(touchArea);

  const crosshair = sheetSvgEl("line", { x1: 0, x2: 0, y1: 0, y2: SHEET_H + extraHeight, class: "scrub-line" });
  const dot = sheetSvgEl("circle", { r: 4.5, class: "scrub-dot" });
  crosshair.style.display = "none";
  dot.style.display = "none";
  svg.appendChild(crosshair);
  svg.appendChild(dot);

  function hourFromClientX(clientX) {
    const rect = svg.getBoundingClientRect();
    const localX = ((clientX - rect.left) / rect.width) * SHEET_W;
    const plotW = SHEET_W - SHEET_PAD_L - 10;
    const ratio = (localX - SHEET_PAD_L) / plotW;
    return Math.max(0, Math.min(pts.length - 1, Math.round(ratio * (pts.length - 1))));
  }

  function showAt(i) {
    const [x, y] = pts[i];
    crosshair.setAttribute("x1", x);
    crosshair.setAttribute("x2", x);
    dot.setAttribute("cx", x);
    dot.setAttribute("cy", y);
    crosshair.style.display = "";
    dot.style.display = "";
    const readout = formatReadout(i);
    readoutTime.textContent = readout.time;
    readoutValue.textContent = readout.value;
  }

  function reset() {
    crosshair.style.display = "none";
    dot.style.display = "none";
    readoutTime.textContent = defaultReadout.time;
    readoutValue.textContent = defaultReadout.value;
  }

  // The finger can now scrub from anywhere between the top of the graph
  // and the bottom of the screen, not just on the graph itself - so a
  // finger held BELOW the graph leaves the whole graph, its times and the
  // readout bar above it in view. Only sideways movement scrubs: up/down
  // still scrolls the sheet (touch-action pan-y, set on the sheet while
  // this graph is showing), exactly as the graph area already behaved.
  // Buttons and links are left alone. Listeners live on the sheet itself
  // and remove themselves the moment this graph is replaced - another
  // condition, or the tide/fishing sheets, which reuse the same sheet
  // without knowing anything about this.
  if (activeSheetScrubCleanup) activeSheetScrubCleanup();
  const sheetEl = svg.closest(".sheet") || svg;
  const bodyEl = svg.closest("#sheetBody") || sheetEl;
  let dragging = false;

  const onDown = e => {
    if (!svg.isConnected) { cleanup(); return; }
    if (e.target.closest && e.target.closest("button, a, input, select, textarea, label")) return;
    if (e.clientY < svg.getBoundingClientRect().top) return;
    dragging = true;
    try { sheetEl.setPointerCapture(e.pointerId); } catch { /* fine without it */ }
    showAt(hourFromClientX(e.clientX));
  };
  const onMove = e => {
    if (!dragging) return;
    showAt(hourFromClientX(e.clientX));
  };
  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    reset();
  };
  const endEvents = ["pointerup", "pointercancel", "lostpointercapture"];

  sheetEl.addEventListener("pointerdown", onDown);
  sheetEl.addEventListener("pointermove", onMove);
  endEvents.forEach(evt => sheetEl.addEventListener(evt, onEnd));
  sheetEl.style.touchAction = "pan-y";

  const observer = new MutationObserver(() => { if (!svg.isConnected) cleanup(); });
  observer.observe(bodyEl, { childList: true, subtree: true });

  function cleanup() {
    sheetEl.removeEventListener("pointerdown", onDown);
    sheetEl.removeEventListener("pointermove", onMove);
    endEvents.forEach(evt => sheetEl.removeEventListener(evt, onEnd));
    sheetEl.style.touchAction = "";
    observer.disconnect();
    if (activeSheetScrubCleanup === cleanup) activeSheetScrubCleanup = null;
  }
  activeSheetScrubCleanup = cleanup;

  reset();
}

// Clears the grey strip that iOS leaves over the status-bar area after
// a sheet closes. Mechanism, now confirmed rather than guessed: iOS
// tints the standalone-PWA status bar by sampling the page colour
// beneath it, and it takes that sample WHILE .sheet-backdrop is open —
// the backdrop being rgba(20,30,24,.35) over the page background. On
// the Gold theme that blend computes to #aaaa9e, which is exactly the
// grey-green reported on-device. iOS then never re-samples on close, so
// the stale tint sits there until a real page navigation forces one.
//
// That also explains why the previous attempt here (toggling the
// viewport meta) did nothing: it forced a layout recompute, but the
// status-bar tint isn't a layout property — nothing about it asked iOS
// to re-read the colour it had already latched onto. theme-color is the
// lever that does, because iOS re-evaluates the bar whenever that meta
// changes. Setting it to a deliberately different value and then back
// on the next frame is a no-op as far as the final state goes, but the
// change event itself is what triggers the re-read.
function forceIOSStatusBarRelayout() {
  const themeColorEl = document.querySelector('meta[name="theme-color"]');
  if (!themeColorEl) return;
  const original = themeColorEl.getAttribute("content");
  if (!original) return;
  // Any value distinct from the current one will do — the page
  // background is the natural choice, since it's what the bar should be
  // sampling against anyway once the backdrop is gone.
  const pageBg = getComputedStyle(document.documentElement).backgroundColor;
  themeColorEl.setAttribute("content", pageBg && pageBg !== original ? pageBg : "#ffffff");
  requestAnimationFrame(() => {
    requestAnimationFrame(() => themeColorEl.setAttribute("content", original));
  });
}

function closeHourlySheet() {
  if (!sheet) return;
  sheetBackdrop.classList.remove("is-open");
  sheet.classList.remove("is-open");
  window.setTimeout(() => {
    if (!sheet.classList.contains("is-open")) sheet.hidden = true;
    forceIOSStatusBarRelayout();
  }, 280);
}

function openHourlySheet(conditionName) {
  if (!sheet) return;

  const hourRange = Number(loadHourRange());
  // "cloud" is a headline-only virtual condition (see the headline
  // cell's own "cloud" branch) with no CONFIG.conditions entry of its
  // own — same reasoning as tide/fishing not having one.
  sheetTitle.textContent = conditionName === "cloud" ? "Cloud" : CONFIG.conditions[conditionName].name;
  sheetRange.textContent = `Next ${hourRange}h`;
  sheetBody.innerHTML = "";
  sheetReadout.hidden = conditionName === "sunshine";
  // readoutCycle is tide-specific (spring/neap phase) — every other
  // condition shares this same readout row, so it needs hiding here
  // defensively; tide-ui.js is the only place that ever un-hides it.
  if (readoutCycle) readoutCycle.hidden = true;
  // Dew Point's readout carries its own figure plus Temperature
  // alongside it, and Wind's carries speed plus gust plus direction —
  // both routinely longer than every other condition's plain single
  // number, so they get a slightly smaller readout size to keep them
  // comfortably on one line instead of the default full size.
  // Rain added alongside dewPoint/wind's existing reasons for this —
  // "2.3mm/hr · Very heavy rain" is real width, and this bar was never
  // sized with a phrase that long in mind.
  readoutValue.classList.toggle("is-compact", conditionName === "dewPoint" || conditionName === "wind" || conditionName === "rain" || conditionName === "cloud");

  if (state.hourly.status !== "ready") {
    const empty = document.createElement("p");
    empty.className = "sheet-empty";
    empty.textContent = state.hourly.status === "error"
      ? "Hourly forecast isn't available right now."
      : "Loading hourly forecast…";
    // Same fix as tide/fishing's own sheets (see openTideSheet in
    // tide-ui.js for the full reasoning) — this is a brief single line
    // while state.hourly loads, far shorter than the chart about to
    // replace it, and left alone would leave a bigger-than-usual gap
    // above the sheet for however long that takes.
    sheetBody.style.minHeight = "260px";
    sheetBody.appendChild(empty);
    sheetFootnote.textContent = "";
  } else {
    sheetBody.style.minHeight = ""; // real chart content is about to exceed it anyway
    try {
      const count = Math.min(hourRange, state.hourly.times.length);
      const hourTimes = state.hourly.times.slice(0, count);

      const snowDepths = (state.hourly.snowDepth || []).slice(0, count);
      const anySnow = conditionName === "rain" && snowDepths.some(d => d !== null && d !== undefined && d >= SNOW_HOUR_MIN_MM);
      if (anySnow) {
        // Snow somewhere in the shown hours: snow and rain bars together.
        sheetTitle.textContent = "Snow and rain";
        const rainRaw = (state.hourly.rainOnly || []).slice(0, count).map(v => v ?? 0);
        const snowRaw = snowDepths.map(v => (v !== null && v !== undefined && v >= 0.05) ? v : 0);
        const rainDisp = rainRaw.map(v => convertForDisplay(v, "rain"));
        const snowDisp = snowRaw.map(v => convertForDisplay(v, "rain"));
        const temps = state.hourly.temperature.slice(0, count);
        const g = sheetRenderSnowRain(hourTimes, rainDisp, snowDisp, temps);
        sheetBody.appendChild(g.wrap);
        const u = unitLabel("rain");
        const readoutLabel = i => {
          const parts = [];
          if (snowRaw[i] >= SNOW_HOUR_MIN_MM) parts.push(`${formatSnow(snowRaw[i])}${u} snow`);
          if (rainRaw[i] >= 0.05) {
            const word = rainIntensityLabel(rainRaw[i]);
            parts.push(`${formatConverted(rainDisp[i], "rain")}${u} rain${word && !parts.length ? ` · ${word}` : ""}`);
          }
          const t = temps[i];
          if (t !== null && t !== undefined) parts.push(`${formatValue(t, "temperature")}${unitLabel("temperature")}`);
          return parts.length ? parts.join(" · ") : "Dry";
        };
        attachSheetScrubber({
          ...g,
          formatReadout: i => ({ time: sheetClockLabel(hourTimes[i]), value: readoutLabel(i) }),
          defaultReadout: { time: "Now", value: readoutLabel(0) }
        });
        const snowTotal = snowRaw.reduce((a, b) => a + b, 0);
        const rainTotal = rainRaw.reduce((a, b) => a + b, 0);
        sheetFootnote.textContent =
          `Across shown ${count}h: snow ${formatSnow(snowTotal)}${u}, rain ${formatValue(rainTotal, "rain")}${u}. Snow depth is Cloude's own estimate from the temperature, uncorrected.`;
      } else if (conditionName === "rain") {
        const raw = state.hourly.precipitation.slice(0, count);
        const display = raw.map(v => convertForDisplay(v, "rain"));
        const g = sheetRenderBar(hourTimes, display, "#2f6f4f", "rain");
        sheetBody.appendChild(g.wrap);
        // Intensity word alongside the figure, not instead of it — the
        // number is still what a returning user actually compares day to
        // day, "Heavy rain" just gives a newcomer (or anyone not
        // fluent in mm/hr) an instant read without doing that
        // conversion in their head. Classified from raw[i] (true mm/hr)
        // rather than display[i], so it never shifts with the person's
        // own unit choice — see rainIntensityLabel's own comment.
        const readoutLabel = i => {
          const word = rainIntensityLabel(raw[i]);
          return `${formatConverted(display[i], "rain")}${unitLabel("rain")}${word ? ` · ${word}` : ""}`;
        };
        attachSheetScrubber({
          ...g,
          formatReadout: i => ({ time: sheetClockLabel(hourTimes[i]), value: readoutLabel(i) }),
          defaultReadout: { time: "Now", value: readoutLabel(0) }
        });
        // Each bar is that ONE hour's rainfall, not a running total — on
        // its own that reads oddly next to the headline's whole-day
        // figure (e.g. a 5.7mm day made of many small hourly amounts, no
        // single bar anywhere near 5.7). Spelling out the sum across the
        // visible window closes that gap without needing a second chart.
        const total = display.reduce((a, b) => a + (b ?? 0), 0);
        sheetFootnote.textContent =
          `Total across shown ${count}h: ${formatConverted(total, "rain")}${unitLabel("rain")}`;
      } else if (conditionName === "temperature") {
        const raw = state.hourly.temperature.slice(0, count);
        const display = raw.map(v => convertForDisplay(v, "temperature"));
        const g = sheetRenderLine(hourTimes, display, "#b5651d", "temperature");
        sheetBody.appendChild(g.wrap);
        attachSheetScrubber({
          ...g,
          formatReadout: i => ({ time: sheetClockLabel(hourTimes[i]), value: `${formatConverted(display[i], "temperature")}${unitLabel("temperature")}` }),
          defaultReadout: { time: "Now", value: `${formatConverted(display[0], "temperature")}${unitLabel("temperature")}` }
        });
      } else if (conditionName === "wind") {
        const raw = state.hourly.windSpeed.slice(0, count);
        const display = raw.map(v => convertForDisplay(v, "wind"));
        const gustRaw = state.hourly.windGust.slice(0, count);
        const gustDisplay = gustRaw.map(v => convertForDisplay(v, "wind"));
        const dirs = state.hourly.windDirection.slice(0, count);
        const g = sheetRenderWind(hourTimes, display, gustDisplay, dirs);
        sheetBody.appendChild(g.wrap);
        // Same "bare number most of the time, speed / gust only when
        // notable" convention as the headline (see GUST_NOTABLE_MARGIN_MPH)
        // — compared in native mph (raw/gustRaw), not the display-converted
        // arrays, so the threshold doesn't shift with the mph/km-h setting.
        const speedText = i => gustRaw[i] !== null && gustRaw[i] !== undefined && gustRaw[i] > raw[i] + GUST_NOTABLE_MARGIN_MPH
          ? `${formatConverted(display[i], "wind")} / ${formatConverted(gustDisplay[i], "wind")}`
          : formatConverted(display[i], "wind");
        attachSheetScrubber({
          ...g,
          formatReadout: i => ({
            time: sheetClockLabel(hourTimes[i]),
            value: `${speedText(i)}${unitLabel("wind")} ${compassLabel(dirs[i]) ?? ""}`.trim()
          }),
          defaultReadout: {
            time: "Now",
            value: `${speedText(0)}${unitLabel("wind")} ${compassLabel(dirs[0]) ?? ""}`.trim()
          }
        });
      } else if (conditionName === "sunshine") {
        sheetBody.appendChild(sheetRenderSunStrip(
          hourTimes,
          state.hourly.skyLow.slice(0, count),
          state.hourly.skyMid.slice(0, count),
          state.hourly.skyHigh.slice(0, count)
        ));
      } else if (conditionName === "cloud") {
        // Its own layered picture of the sky (Dec 2026), no longer the
        // Sunshine strip — see renderCloudSkyGrid.
        sheetBody.appendChild(renderCloudSkyGrid(hourTimes, count));
      } else if (conditionName === "pressure") {
        const raw = state.hourly.pressure.slice(0, count);
        const display = raw.map(v => convertForDisplay(v, "pressure"));
        const g = sheetRenderLine(hourTimes, display, "#5b6b7a", "pressure");
        sheetBody.appendChild(g.wrap);
        attachSheetScrubber({
          ...g,
          formatReadout: i => ({ time: sheetClockLabel(hourTimes[i]), value: `${formatConverted(display[i], "pressure")}${unitLabel("pressure")}` }),
          defaultReadout: { time: "Now", value: `${formatConverted(display[0], "pressure")}${unitLabel("pressure")}` }
        });
      } else if (conditionName === "soilTemperature") {
        const raw = state.hourly.soilTemperature.slice(0, count);
        const display = raw.map(v => convertForDisplay(v, "soilTemperature"));
        const g = sheetRenderLine(hourTimes, display, "#8a6d4f", "soilTemperature");
        sheetBody.appendChild(g.wrap);
        attachSheetScrubber({
          ...g,
          formatReadout: i => ({ time: sheetClockLabel(hourTimes[i]), value: `${formatConverted(display[i], "soilTemperature")}${unitLabel("soilTemperature")}` }),
          defaultReadout: { time: "Now", value: `${formatConverted(display[0], "soilTemperature")}${unitLabel("soilTemperature")}` }
        });
      } else if (conditionName === "feelsLike") {
        const raw = state.hourly.feelsLike.slice(0, count);
        const display = raw.map(v => convertForDisplay(v, "feelsLike"));
        const g = sheetRenderLine(hourTimes, display, "#c1440e", "feelsLike");
        sheetBody.appendChild(g.wrap);
        attachSheetScrubber({
          ...g,
          formatReadout: i => ({ time: sheetClockLabel(hourTimes[i]), value: `${formatConverted(display[i], "feelsLike")}${unitLabel("feelsLike")}` }),
          defaultReadout: { time: "Now", value: `${formatConverted(display[0], "feelsLike")}${unitLabel("feelsLike")}` }
        });
      } else if (conditionName === "dewPoint") {
        const dewRaw = state.hourly.dewPoint.slice(0, count);
        const dewDisplay = dewRaw.map(v => convertForDisplay(v, "dewPoint"));
        const tempRaw = state.hourly.temperature.slice(0, count);
        const tempDisplay = tempRaw.map(v => convertForDisplay(v, "temperature"));
        const g = sheetRenderDewPointWithTemp(hourTimes, dewDisplay, tempDisplay);
        sheetBody.appendChild(g.wrap);
        attachSheetScrubber({
          ...g,
          formatReadout: i => ({
            time: sheetClockLabel(hourTimes[i]),
            value: `${formatConverted(dewDisplay[i], "dewPoint")}${unitLabel("dewPoint")} · temp ${formatConverted(tempDisplay[i], "temperature")}${unitLabel("temperature")}`
          }),
          defaultReadout: {
            time: "Now",
            value: `${formatConverted(dewDisplay[0], "dewPoint")}${unitLabel("dewPoint")} · temp ${formatConverted(tempDisplay[0], "temperature")}${unitLabel("temperature")}`
          }
        });
      }

      sheetFootnote.textContent = conditionName === "cloud"
        ? "" // explanation is behind the (i) button (renderCloudSkyGrid)
        : conditionName === "sunshine"
        ? "Low and mid cloud shown as shading, high cloud as faint streaks — a full sun means clear skies. Night hours show a moon instead."
        : conditionName === "rain"
        ? sheetFootnote.textContent // already set above with the running total
        : "";
    } catch (err) {
      // Whatever went wrong building the graph, the sheet still needs to
      // open and say so — a silent failure here previously meant tapping
      // a headline figure looked like it did nothing at all.
      console.error("Hourly graph failed to render:", err);
      sheetBody.innerHTML = "";
      const empty = document.createElement("p");
      empty.className = "sheet-empty";
      empty.textContent = "Couldn't build this graph right now.";
      sheetBody.appendChild(empty);
      sheetFootnote.textContent = "";
    }
  }

  sheet.hidden = false;
  // Force layout before adding the open class, so the slide-up actually
  // transitions instead of snapping straight to open (removing [hidden]
  // and adding a transform in the same tick can get collapsed into one
  // paint otherwise).
  requestAnimationFrame(() => {
    sheetBackdrop.classList.add("is-open");
    // Weather sheets use the plain sheet background. Cleared explicitly
    // because the tide and fishing sheets set it (see tide-ui.js), and
    // the sheet element is shared — without this, opening Rain straight
    // after Tide would inherit Tide's card colour.
    delete sheet.dataset.color;
    sheet.classList.add("is-open");
  });
}

if (sheetClose) sheetClose.addEventListener("click", closeHourlySheet);
if (sheetBackdrop) sheetBackdrop.addEventListener("click", closeHourlySheet);

function renderAccuracy() {
  if (!accuracyBody) return;
  accuracyBody.innerHTML = "";

  const mode = accuracyMode ? accuracyMode.value : "both";
  const selectedSources = CONFIG.forecasters.filter(source => state.selected.has(source.id));

  // The app's own merged output, measured the same way every forecaster
  // is — shown first and visually set apart, since it's not one of the
  // choices in Settings, it's the answer to "is all the blending and
  // weighting actually working better than any single source?"
  const appStats = appAccuracyStatsFor(state.condition);
  const appRow = document.createElement("tr");
  appRow.className = "accuracy-app-row";
  const appNameCell = document.createElement("td");
  appNameCell.textContent = "App (merged)";
  appRow.appendChild(appNameCell);
  if (appStats) {
    const appSamplesCell = document.createElement("td");
    appSamplesCell.textContent = appStats.count;
    appRow.appendChild(appSamplesCell);
    const appRawCell = document.createElement("td");
    appRawCell.textContent = "–"; // no separate Raw for the merge — it IS the corrected output
    appRow.appendChild(appRawCell);
    const appCorrectedCell = document.createElement("td");
    appCorrectedCell.textContent = formatError(appStats.avgError, state.condition, mode);
    appRow.appendChild(appCorrectedCell);
  } else {
    const collectingCell = document.createElement("td");
    collectingCell.colSpan = 3;
    collectingCell.className = "col-collecting";
    collectingCell.textContent = "Collecting data";
    appRow.appendChild(collectingCell);
  }
  accuracyBody.appendChild(appRow);

  selectedSources.forEach(source => {
    const stats = accuracyStatsFor(source, state.condition);
    const row = document.createElement("tr");

    const nameCell = document.createElement("td");
    nameCell.textContent = source.name;
    row.appendChild(nameCell);

    if (!isForecasterEligible(source, state.condition)) {
      // Under ELIGIBILITY_MIN_DAYS: an accuracy score from a handful of
      // samples is mostly noise — showing it (good or bad) before it
      // means anything would be misleading either way. "Collecting
      // data" replaces the whole stats block until it's earned trust.
      const seen = daysSeenFor(source, state.condition);
      const collectingCell = document.createElement("td");
      collectingCell.colSpan = 3;
      collectingCell.className = "col-collecting";
      collectingCell.textContent = `Collecting data (${seen}/${ELIGIBILITY_MIN_DAYS} days)`;
      row.appendChild(collectingCell);
      accuracyBody.appendChild(row);
      return;
    }

    const samplesCell = document.createElement("td");
    samplesCell.textContent = stats ? stats.count : "0";
    row.appendChild(samplesCell);

    const rawCell = document.createElement("td");
    rawCell.textContent = stats ? formatError(stats.avgErrorRaw, state.condition, mode) : "–";
    row.appendChild(rawCell);

    const correctedCell = document.createElement("td");
    correctedCell.textContent = stats ? formatError(stats.avgErrorCorrected, state.condition, mode) : "–";
    row.appendChild(correctedCell);

    accuracyBody.appendChild(row);
  });

  renderAccuracyTrend();
}

// Small standalone line graph, deliberately not reusing the hourly
// sheet's chart helpers — those are built around a fixed-count hourly
// x-axis (see sheetXFor/sheetBaseSvg), whereas this one has a variable
// number of daily points that only grows over time, and needs date
// labels rather than clock times. Simple enough to just draw directly.
function renderAccuracyTrend() {
  const container = document.getElementById("accuracyTrend");
  if (!container) return;
  container.innerHTML = "";

  if (!state.areaCode) return;
  const store = loadAccuracyTrendStore(state.areaCode);
  const series = store[state.condition] ?? [];

  const heading = document.createElement("h3");
  heading.className = "accuracy-trend-heading";
  heading.textContent = "Accuracy over time";
  container.appendChild(heading);

  if (series.length < 2) {
    const note = document.createElement("p");
    note.className = "actual-status";
    note.textContent = "Not enough history yet for a trend — one snapshot is recorded each day the app is opened.";
    container.appendChild(note);
    return;
  }

  const svgNS = "http://www.w3.org/2000/svg";
  const correctedValues = series.map(pt => pt.avgError);

  // Raw-average line: only the points that actually have a rawAvgError
  // recorded (older snapshots, from before this line existed or from a
  // gap in raw history, won't). Kept as {index, value} pairs rather than
  // a dense array so a gap doesn't have to be faked as zero or
  // interpolated — it's drawn as separate contiguous segments below,
  // so a break in the data shows as a break in the line.
  const rawPoints = series
    .map((pt, i) => ({ i, v: pt.rawAvgError }))
    .filter(pt => pt.v !== undefined && pt.v !== null);

  // Needs at least two points to draw a line at all, same reasoning as
  // the "not enough history" guard above for the corrected series.
  const showRaw = rawPoints.length >= 2;

  if (showRaw) {
    const legend = document.createElement("div");
    legend.className = "accuracy-trend-legend";
    legend.innerHTML =
      '<span class="accuracy-trend-legend-item"><span class="accuracy-trend-swatch accuracy-trend-swatch-corrected"></span>App corrected</span>' +
      '<span class="accuracy-trend-legend-item"><span class="accuracy-trend-swatch accuracy-trend-swatch-raw"></span>Raw average</span>';
    container.appendChild(legend);
  }

  const W = 320, H = 90, PAD_L = 34, PAD_B = 16, PAD_T = 8;
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "graph-svg");

  // Shared scale across both lines, so the raw line's position is
  // genuinely comparable to the corrected line's rather than each being
  // scaled to its own range.
  const allValues = showRaw ? correctedValues.concat(rawPoints.map(p => p.v)) : correctedValues;
  const minV = Math.min(...allValues);
  const maxV = Math.max(...allValues);
  const range = Math.max(0.001, maxV - minV);
  const plotW = W - PAD_L - 10;
  const plotH = H - PAD_T - PAD_B;
  const xFor = i => PAD_L + (i / Math.max(1, series.length - 1)) * plotW;
  const yFor = v => H - PAD_B - ((v - minV) / range) * plotH;

  // Just the min/max gridlines — this is a small at-a-glance shape, not
  // a precision instrument, so a middle line would add clutter without
  // adding anything worth reading.
  [minV, maxV].forEach(v => {
    const y = yFor(v);
    const line = document.createElementNS(svgNS, "line");
    line.setAttribute("x1", PAD_L); line.setAttribute("x2", String(W - 6));
    line.setAttribute("y1", String(y)); line.setAttribute("y2", String(y));
    line.setAttribute("class", "graph-gridline");
    svg.appendChild(line);

    const label = document.createElementNS(svgNS, "text");
    label.setAttribute("x", String(PAD_L - 6));
    label.setAttribute("y", String(y + 3));
    label.setAttribute("class", "graph-axis-value");
    label.setAttribute("text-anchor", "end");
    label.textContent = formatValue(v, state.condition, true);
    svg.appendChild(label);
  });

  // Raw-average line drawn first (underneath the corrected line), in
  // contiguous segments so a gap in the raw history shows as a break
  // rather than a misleading straight line jumping across days with no
  // data at all.
  if (showRaw) {
    let segment = [];
    let lastI = null;
    const flushSegment = () => {
      if (segment.length >= 2) {
        const segPath = document.createElementNS(svgNS, "path");
        segPath.setAttribute("d", "M" + segment.map(p => p.join(",")).join(" L"));
        segPath.setAttribute("fill", "none");
        segPath.setAttribute("stroke", "var(--amber)");
        segPath.setAttribute("stroke-width", "2");
        segPath.setAttribute("stroke-dasharray", "5,4");
        segPath.setAttribute("stroke-linecap", "round");
        segPath.setAttribute("stroke-linejoin", "round");
        svg.appendChild(segPath);
      }
      segment = [];
    };
    rawPoints.forEach(pt => {
      if (lastI !== null && pt.i !== lastI + 1) flushSegment();
      segment.push([xFor(pt.i), yFor(pt.v)]);
      lastI = pt.i;
    });
    flushSegment();
  }

  const correctedPts = correctedValues.map((v, i) => [xFor(i), yFor(v)]);
  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("d", "M" + correctedPts.map(p => p.join(",")).join(" L"));
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "var(--accent)");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);

  const startLabel = document.createElementNS(svgNS, "text");
  startLabel.setAttribute("x", String(PAD_L));
  startLabel.setAttribute("y", String(H - 2));
  startLabel.setAttribute("class", "graph-axis-label");
  startLabel.textContent = formatDateShort(new Date(series[0].date));
  svg.appendChild(startLabel);

  const endLabel = document.createElementNS(svgNS, "text");
  endLabel.setAttribute("x", String(W - 6));
  endLabel.setAttribute("y", String(H - 2));
  endLabel.setAttribute("class", "graph-axis-label");
  endLabel.setAttribute("text-anchor", "end");
  endLabel.textContent = formatDateShort(new Date(series[series.length - 1].date));
  svg.appendChild(endLabel);

  const wrap = document.createElement("div");
  wrap.className = "graph-wrap accuracy-trend-graph";
  wrap.appendChild(svg);
  container.appendChild(wrap);

  // Callout: a 7-day rolling average of (raw − corrected), i.e. how much
  // error the FFV correction is currently saving vs an uncorrected
  // forecast. Averaged over the trailing week rather than just today's
  // point — a single day's gap is noisy, and the callout is meant to be
  // a stable "is this actually helping" read rather than a jumpy one.
  if (showRaw) {
    const recentRaw = rawPoints.filter(pt => pt.i >= series.length - 7);
    if (recentRaw.length) {
      const diffs = recentRaw.map(pt => pt.v - correctedValues[pt.i]);
      const avgDiff = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const valueText = formatValue(Math.abs(avgDiff), state.condition, true) + unitLabel(state.condition);
      const callout = document.createElement("div");
      if (avgDiff > 0) {
        callout.className = "accuracy-trend-callout";
        callout.textContent = `Currently adding ${valueText} of accuracy vs raw`;
      } else {
        // Honest rather than flattering — if the correction isn't
        // currently beating a plain raw average, that's worth surfacing,
        // not smoothing over.
        callout.className = "accuracy-trend-callout accuracy-trend-callout-warning";
        callout.textContent = `Not yet beating raw average (${valueText} behind)`;
      }
      container.appendChild(callout);
    }
  }

  const caption = document.createElement("p");
  caption.className = "sheet-footnote accuracy-trend-caption";
  caption.textContent =
    `App's own merged accuracy for ${CONFIG.conditions[state.condition].name} — average error in ${unitLabel(state.condition)}, one point per day, ${series.length} day${series.length === 1 ? "" : "s"} tracked so far. Lower is better.`;
  container.appendChild(caption);
}

if (accuracyMode) {
  accuracyMode.value = loadAccuracyMode();
  accuracyMode.addEventListener("change", () => {
    try {
      localStorage.setItem(ACCURACY_MODE_KEY, accuracyMode.value);
    } catch {
      // display-only preference, fine if it doesn't persist
    }
    renderAccuracy();
  });
}

// ---- What-if merge (Compare page) ----
// Recomputes the merged figure with specific forecasters ticked in/out,
// using each forecaster's full learned FFV history via ffvFor/threeDayMean
// exactly as the live headline does — those already ignore the 14-day
// eligibility gate (that's a separate, stricter "is this still noisy"
// check — see isForecasterEligible), so no extra plumbing is needed to
// make this a genuine hindsight comparison rather than a live decision.
//
// ONE selection, shared across every condition and persisted — picking
// which forecasters to compare is a single ongoing choice, not something
// to redo every time you switch from Rain to Wind. Only the very first
// time this is ever opened does it default itself (to whichever selected
// sources are eligible for the condition on screen at that moment); every
// choice after that is exactly what was left checked, everywhere.
const WHAT_IF_KEY = "forecast-compare:whatIf";

function loadWhatIf() {
  try {
    const raw = localStorage.getItem(WHAT_IF_KEY);
    if (raw) return new Set(JSON.parse(raw));
  } catch {
    // fall through — treat as "never set" so the caller can default it
  }
  return null;
}

function saveWhatIf(set) {
  try {
    localStorage.setItem(WHAT_IF_KEY, JSON.stringify([...set]));
  } catch {
    // Storage unavailable — selection just won't persist between visits.
  }
}

function initWhatIfIfNeeded() {
  if (!whatIfChecks) return;
  if (state.whatIf) return;

  const stored = loadWhatIf();
  if (stored) {
    state.whatIf = stored;
    return;
  }

  const selectedSources = CONFIG.forecasters.filter(source => state.selected.has(source.id));
  state.whatIf = new Set(
    selectedSources.filter(source => isForecasterEligible(source, state.condition)).map(source => source.id)
  );
  saveWhatIf(state.whatIf);
}

function whatIfMergedValue() {
  const day = freshestDayFor(state.rollback);
  const chosen = CONFIG.forecasters.filter(source => state.whatIf?.has(source.id));
  // Weighted the same way the live merge is — otherwise this preview
  // could show a different figure than the real headline would actually
  // produce for the same selection, which would defeat the point of a
  // "what if" comparison.
  const entries = chosen.map(source => {
    const ffv = ffvFor(source, state.condition, day);
    let value = null;
    if (ffv !== null) {
      const mean = threeDayMean(day, source, state.condition, state.rollback);
      if (mean !== null) value = applyCorrection(mean, ffv, state.condition);
    }
    if (value === null || value === undefined) {
      value = forecastValueFor(day, source, state.condition, state.rollback);
    }
    return { value, weight: sourceWeight(source, state.condition) };
  });
  return weightedBlend(entries, state.condition);
}

function renderWhatIfResult() {
  if (!whatIfResult) return;
  const value = whatIfMergedValue();
  whatIfResult.textContent = value !== null
    ? `Merged figure with this selection: ${formatValue(value, state.condition)} ${unitLabel(state.condition)}`
    : "Merged figure with this selection: – (nothing selected, or no data yet)";
}

function renderWhatIf() {
  if (!whatIfChecks) return;
  initWhatIfIfNeeded();
  whatIfChecks.innerHTML = "";
  const selectedSources = CONFIG.forecasters.filter(source => state.selected.has(source.id));

  selectedSources.forEach(source => {
    const label = document.createElement("label");
    label.className = "check";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = state.whatIf.has(source.id);
    input.addEventListener("change", () => {
      if (input.checked) state.whatIf.add(source.id);
      else state.whatIf.delete(source.id);
      saveWhatIf(state.whatIf);
      renderWhatIfResult();
    });

    const text = document.createElement("span");
    const eligible = isForecasterEligible(source, state.condition);
    text.textContent = source.name + (eligible ? "" : ` (under ${ELIGIBILITY_MIN_DAYS} days)`);

    label.append(input, text);
    whatIfChecks.appendChild(label);
  });

  renderWhatIfResult();
}

function renderTable() {
  // The comparison table only exists on the Compare page — the front
  // page and Settings share this same script but don't render it, so
  // everything table-specific is skipped there rather than throwing on
  // missing elements. renderAccuracy() and renderHeadline() still run
  // unconditionally at the end of this function since they guard
  // themselves and need to update independently (e.g. the front page's
  // headline reacting to its own Date slider).
  if (!table) {
    renderAccuracy();
    renderHeadline();
    return;
  }

  // Same principle as renderHeadline: refuse to build the table from
  // whatever's still sitting in state at this exact moment if a location
  // switch just started — that's the previous place's data, not this
  // one's — unless the display is already marked complete (see
  // currentDisplayIsComplete), in which case a mid-flight status flag
  // from a background refresh shouldn't be able to blank it either.
  if (!currentDisplayIsComplete && actualNotYetReady()) {
    table.innerHTML = "";
    if (actualStatus) actualStatus.textContent = "Loading weather…";
    if (metOfficeStatus) metOfficeStatus.textContent = "";
    renderAccuracy();
    renderHeadline();
    return;
  }

  const selectedSources = CONFIG.forecasters.filter(
    source => state.selected.has(source.id)
  );

  const conditionData = CONFIG.conditions[state.condition];

  conditionTitle.textContent = conditionData.name;
  locationLabel.textContent = state.postcode || "Location";

  // Column widths are fixed per-cell (see style.css) but the number of
  // forecaster columns varies with how many are selected. table-layout:
  // fixed only respects those per-cell widths up to the table's own
  // width — anything narrower than the real content width just
  // compresses every column proportionally, which is what was making
  // the table unreadable on a phone (numbers overlapping). Setting the
  // table's min-width here to the actual required width (day column +
  // 2 columns per selected forecaster) guarantees table-layout:fixed
  // always has enough room, so .table-wrap's horizontal scroll kicks in
  // properly instead.
  const DAY_COLUMN_WIDTH = 70;
  const APP_COLUMN_WIDTH = 64;
  const FORECASTER_PAIR_WIDTH = 96 * 2;
  table.style.minWidth = `${DAY_COLUMN_WIDTH + APP_COLUMN_WIDTH + FORECASTER_PAIR_WIDTH * selectedSources.length}px`;

  table.innerHTML = "";

  const thead = document.createElement("thead");

  const sourceRow = document.createElement("tr");
  const dayHead = document.createElement("th");
  dayHead.textContent = "Day out";
  dayHead.rowSpan = 2;
  dayHead.className = "day-head";
  sourceRow.appendChild(dayHead);

  // Fixed alongside Day out (not scrolled away with the forecaster
  // columns) so the app's own merged figure is always visible right next
  // to whichever row you're looking at — the point being an easy,
  // constant visual check of each forecaster against the app's own
  // output, not just against Actual at the bottom.
  const appHead = document.createElement("th");
  appHead.textContent = "App";
  appHead.rowSpan = 2;
  appHead.className = "app-head";
  sourceRow.appendChild(appHead);

  const subRow = document.createElement("tr");

  selectedSources.forEach((source, index) => {
    const tintClass = index % 2 === 1 ? " forecaster-tint" : "";

    const th = document.createElement("th");
    th.colSpan = 2;
    th.className = "th-source";
    th.textContent = source.name;
    sourceRow.appendChild(th);

    const correctedTh = document.createElement("th");
    correctedTh.className = "sub-corrected" + tintClass;
    const correctedLabel = document.createElement("span");
    correctedLabel.textContent = "Corrected";
    const correctedUnit = document.createElement("small");
    correctedUnit.textContent = unitLabel(state.condition);
    correctedTh.append(correctedLabel, correctedUnit);
    subRow.appendChild(correctedTh);

    const rawTh = document.createElement("th");
    rawTh.className = "sub-raw" + tintClass;
    const rawLabel = document.createElement("span");
    rawLabel.textContent = "Raw";
    const rawUnit = document.createElement("small");
    rawUnit.textContent = unitLabel(state.condition);
    rawTh.append(rawLabel, rawUnit);
    subRow.appendChild(rawTh);
  });

  thead.append(sourceRow, subRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  const targetDate = targetDateForRollback(state.rollback);
  const rollbackDays = state.rollback;
  const freshestDay = freshestDayFor(rollbackDays);
  const actualToday = actualValueFor(state.condition, 0);
  const actual = actualValueFor(state.condition, rollbackDays);
  const actualKnown = state.actual.status === "ready" && rollbackDays > 0 && actual !== null;

  [1, 2, 3, 4, 5, 6, 7].forEach(day => {
    const row = document.createElement("tr");
    if (day === freshestDay) row.classList.add("row-final");

    const issueDate = addDays(targetDate, -day);

    const dayCell = document.createElement("td");
    dayCell.className = "day";

    const dayNum = document.createElement("span");
    dayNum.textContent = day;

    const dayDate = document.createElement("small");
    dayDate.textContent = formatDateShort(issueDate);

    dayCell.append(dayNum, dayDate);
    row.appendChild(dayCell);

    const appCell = document.createElement("td");
    appCell.className = "app";
    const appValue = mergedValueFor(state.condition, day, rollbackDays);
    appCell.textContent = appValue !== null && appValue !== undefined
      ? formatValue(appValue, state.condition)
      : "–";
    row.appendChild(appCell);

    selectedSources.forEach((source, index) => {
      const tintClass = index % 2 === 1 ? " forecaster-tint" : "";

      if (!isForecasterEligible(source, state.condition)) {
        // Under ELIGIBILITY_MIN_DAYS of its own history, this forecaster's
        // Raw/Corrected figures are placeholders that would just read as
        // "false diversity" — a single merged cell says so plainly
        // instead of showing numbers that don't mean anything yet.
        const seen = daysSeenFor(source, state.condition);
        const collectingCell = document.createElement("td");
        collectingCell.className = "col-collecting" + tintClass;
        collectingCell.colSpan = 2;
        collectingCell.textContent = `Collecting data (${seen}/${ELIGIBILITY_MIN_DAYS})`;
        row.appendChild(collectingCell);
        return;
      }

      const value = forecastValueFor(day, source, state.condition, rollbackDays);
      const ffv = ffvFor(source, state.condition, day);

      const correctedCell = document.createElement("td");
      correctedCell.className = "col-corrected" + tintClass;
      if (ffv !== null) {
        const mean = threeDayMean(day, source, state.condition, rollbackDays);
        correctedCell.textContent = mean !== null ? formatValue(applyCorrection(mean, ffv, state.condition), state.condition) : "–";
      } else {
        correctedCell.textContent = "–";
      }
      row.appendChild(correctedCell);

      const cell = document.createElement("td");
      cell.className = "col-raw" + tintClass;
      cell.textContent = formatValue(value, state.condition);

      if (SHOW_INLINE_FFV_HINT && ffv !== null) {
        const mean = threeDayMean(day, source, state.condition, rollbackDays);
        const adjusted = document.createElement("small");
        adjusted.className = "ffv-hint";
        adjusted.textContent = mean !== null ? `≈${formatValue(applyCorrection(mean, ffv, state.condition), state.condition)} adj.` : "";
        cell.appendChild(adjusted);
      }

      if (day === freshestDay && actualKnown) {
        const delta = value - actual;
        const badge = document.createElement("span");
        badge.className =
          "delta " + (Math.abs(delta) <= Math.abs(actual) * 0.15 + 0.3 ? "delta-close" : "delta-off");
        badge.textContent = (delta >= 0 ? "+" : "") + formatValue(delta, state.condition, true);
        cell.appendChild(badge);
      }

      row.appendChild(cell);
    });

    tbody.appendChild(row);
  });

  table.appendChild(tbody);

  // Actual weather — deliberately NOT a row inside the horizontally
  // scrolling table. With enough forecasters selected the table scrolls
  // wide, and a colspan cell's text scrolls away with it — this sits
  // below the table-wrap instead, so it's always visible regardless of
  // scroll position.
  if (actualLine) {
    if (state.actual.status === "loading") {
      actualLine.textContent = "Actual: loading…";
    } else if (state.actual.status === "error") {
      actualLine.textContent = "Actual: unavailable";
    } else if (rollbackDays < 0) {
      actualLine.textContent = `Actual: hasn't happened yet — ${formatDateLong(targetDate)} is ${-rollbackDays} day${rollbackDays === -1 ? "" : "s"} away`;
    } else if (rollbackDays === 0) {
      actualLine.textContent = actualToday !== null
        ? `Actual: ${formatValue(actualToday, state.condition)} ${unitLabel(state.condition)} so far today (still recording)`
        : "Actual: still recording today";
    } else if (actual !== null) {
      actualLine.textContent = `Actual: ${formatValue(actual, state.condition)} ${unitLabel(state.condition)} on ${formatDateLong(targetDate)}`;
    } else {
      actualLine.textContent = "Actual: –";
    }
  }

  renderAccuracy();
  renderUnderperformNotice();
  renderWhatIf();
  renderHeadline();
}

// ---- One-off real-source history backfill ----
// A year of real (mean, actual) pairs for every real source, so FFV
// starts from a genuine base instead of building up one day at a time.
// Manually triggered — this is a large request, not something to re-run
// on every page load. UV isn't covered (see REAL_DATA_CONDITIONS) —
// no real source here provides it in any form — so it's skipped
// entirely here; Sunshine IS covered now, derived from DNI the same
// way the live per-visit fetch and collect-weather.js's daily
// collection both already do (see sunshineHoursByDay).
const BACKFILL_DAYS = 365;
const BACKFILL_FIELD_FOR_CONDITION = {
  rain: "precip",
  wind: "wind",
  cloudLow: "cloudLow",
  cloudMid: "cloudMid",
  cloudHigh: "cloudHigh",
  cloudTotal: "cloudTotal",
  temperature: "tempAvg",
  pressure: "pressure",
  soilTemperature: "soilTemp",
  dewPoint: "dewPoint",
  feelsLike: "feelsLike",
  sunshine: "sunshine"
};

function renderBackfillStatus() {
  if (!backfillStatus) return;
  backfillStatus.classList.remove("is-error");

  if (state.backfill.status === "loading") {
    backfillStatus.textContent = "Fetching a year of real data — this is a big request, may take a little while…";
  } else if (state.backfill.status === "error") {
    backfillStatus.textContent = `Backfill failed: ${state.backfill.error}`;
    backfillStatus.classList.add("is-error");
  } else if (state.backfill.status === "done") {
    const failed = state.backfill.failedSourceIds || [];
    const failedNames = failed
      .map(id => CONFIG.forecasters.find(f => f.id === id)?.name || id)
      .join(", ");
    backfillStatus.textContent = failed.length
      ? `Done — added ${state.backfill.samplesAdded} real samples to ${state.areaCode || "this area"}'s FFV history. ${failedNames} couldn't be reached this time and will build up gradually instead.`
      : `Done — added ${state.backfill.samplesAdded} real samples to ${state.areaCode || "this area"}'s FFV history.`;
  } else {
    backfillStatus.textContent = "";
  }
  if (backfillButton) backfillButton.disabled = state.backfill.status === "loading";
}

async function fetchYearOfModelData(sourceId, model, start, end, dayCount) {
  const hourlyVars = [];
  for (let d = 1; d <= 7; d++) {
    hourlyVars.push(
      `temperature_2m_previous_day${d}`,
      `precipitation_previous_day${d}`,
      `wind_speed_10m_previous_day${d}`,
      `cloud_cover_low_previous_day${d}`,
      `cloud_cover_mid_previous_day${d}`,
      `cloud_cover_high_previous_day${d}`,
      `cloud_cover_previous_day${d}`,
      `pressure_msl_previous_day${d}`,
      `soil_temperature_0cm_previous_day${d}`,
      `dewpoint_2m_previous_day${d}`,
      `apparent_temperature_previous_day${d}`,
      `direct_normal_irradiance_previous_day${d}`
    );
  }
  const params = new URLSearchParams({
    latitude: state.lat,
    longitude: state.lon,
    hourly: hourlyVars.join(","),
    start_date: isoDate(start),
    end_date: isoDate(end),
    models: model,
    wind_speed_unit: "mph",
    timezone: "auto"
  });
  const res = await fetchOpenMeteo(`${PREVIOUS_RUNS_URL}?${params.toString()}`, {}, 30000);
  if (!res.ok) throw new Error(`${sourceId} history lookup failed`);
  const data = await res.json();
  const hourlyTime = data.hourly.time;

  const byLeadDay = {};
  for (let d = 1; d <= 7; d++) {
    const tempMax = aggregateHourlyByDay(hourlyTime, data.hourly[`temperature_2m_previous_day${d}`], dayCount, "max");
    const tempMin = aggregateHourlyByDay(hourlyTime, data.hourly[`temperature_2m_previous_day${d}`], dayCount, "min");
    byLeadDay[d] = {
      tempAvg: tempMax.map((max, i) => (max !== null && tempMin[i] !== null) ? (max + tempMin[i]) / 2 : null),
      precip: aggregateHourlyByDay(hourlyTime, data.hourly[`precipitation_previous_day${d}`], dayCount, "sum"),
      wind: aggregateHourlyByDay(hourlyTime, data.hourly[`wind_speed_10m_previous_day${d}`], dayCount, "max"),
      cloudLow: aggregateHourlyByDay(hourlyTime, data.hourly[`cloud_cover_low_previous_day${d}`], dayCount, "mean"),
      cloudMid: aggregateHourlyByDay(hourlyTime, data.hourly[`cloud_cover_mid_previous_day${d}`], dayCount, "mean"),
      cloudHigh: aggregateHourlyByDay(hourlyTime, data.hourly[`cloud_cover_high_previous_day${d}`], dayCount, "mean"),
      cloudTotal: aggregateHourlyByDay(hourlyTime, data.hourly[`cloud_cover_previous_day${d}`] || [], dayCount, "mean"),
      pressure: aggregateHourlyByDay(hourlyTime, data.hourly[`pressure_msl_previous_day${d}`], dayCount, "mean"),
      soilTemp: aggregateHourlyByDay(hourlyTime, data.hourly[`soil_temperature_0cm_previous_day${d}`], dayCount, "mean"),
      dewPoint: aggregateHourlyByDay(hourlyTime, data.hourly[`dewpoint_2m_previous_day${d}`], dayCount, "mean"),
      feelsLike: aggregateHourlyByDay(hourlyTime, data.hourly[`apparent_temperature_previous_day${d}`], dayCount, "mean"),
      sunshine: sunshineHoursByDay(hourlyTime, data.hourly[`direct_normal_irradiance_previous_day${d}`], dayCount)
    };
  }
  return byLeadDay;
}

async function backfillRealSourceHistory() {
  if (!state.lat || !state.lon || !state.areaCode) {
    state.backfill = { status: "error", error: "Load a location on the main page first", samplesAdded: 0 };
    renderBackfillStatus();
    return;
  }

  state.backfill = { status: "loading", error: null, samplesAdded: 0 };
  renderBackfillStatus();

  // Check for a precomputed year of real-source history for this exact
  // area first — collected monthly by a GitHub Action (see
  // scripts/backfill-weather.mjs) for the app's own known saved places
  // and favourites, in the exact same shape data/history.json already
  // uses (see applyHistoryFileToFFV). A hit turns this from "run the
  // full live year-long fetch, one source at a time, on the phone" into
  // "download one small file" — the same speed-up the daily history
  // collection already gives the single FORECAST_AREA_CODE area, just
  // extended to every precached area. A genuinely new area (never added
  // to data/precache-config.json) has no file here and falls straight
  // through to the live fetch below, completely unchanged.
  // A place with shared corrections uses those — the same set every
  // other device has — rather than learning its own.
  const shared = await loadSharedFfv();
  if (shared) {
    state.backfill = { status: "done", error: null, samplesAdded: shared.data.samples || 0, failedSourceIds: [] };
    renderBackfillStatus();
    renderTable();
    if (shared.changed) reblendHourly();
    return;
  }

  try {
    const res = await fetchWithTimeout(`./data/backfill/${state.areaCode}.json`, { cache: "no-store" }, 15000);
    if (res.ok) {
      const data = await res.json();
      if (data.areaCode === state.areaCode && data.days && Object.keys(data.days).length) {
        const store = loadFFVStore(state.areaCode);
        const eligStore = loadEligibilityStore(state.areaCode);
        // Rebuild from the file rather than adding it on top: replaying
        // it a second time used to count the whole year twice, one of
        // the ways two devices drifted apart (16 Nov 2026).
        const realIds = realSourceIds();
        [store, eligStore].forEach(target => {
          Object.values(target).forEach(bySource => realIds.forEach(id => { delete bySource[id]; }));
        });
        const samplesAdded = applyHistoryFileToFFV(data, store, eligStore);
        saveFFVStore(state.areaCode, store);
        saveEligibilityStore(state.areaCode, eligStore);
        state.backfill = { status: "done", error: null, samplesAdded, failedSourceIds: [] };
        renderBackfillStatus();
        renderTable();
        return;
      }
    }
  } catch {
    // No precomputed file for this area, or it failed to load/parse —
    // fall through to the live fetch below exactly as before.
  }

  try {
    const end = todayAtMidnight();
    const start = addDays(end, -BACKFILL_DAYS);

    // Real actual weather for the year (ERA5-backed archive) — fetched
    // once and shared across every real source, since Actual doesn't
    // depend on which forecast model is being scored against it.
    const actualParams = new URLSearchParams({
      latitude: state.lat,
      longitude: state.lon,
      daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,windspeed_10m_max,sunshine_duration",
      hourly: "cloudcover_low,cloudcover_mid,cloudcover_high,cloudcover,pressure_msl,soil_temperature_0cm,dewpoint_2m,apparent_temperature",
      start_date: isoDate(start),
      end_date: isoDate(end),
      wind_speed_unit: "mph",
      timezone: "auto"
    });
    const actualRes = await fetchOpenMeteo(`${ARCHIVE_URL}?${actualParams.toString()}`, {}, 30000);
    if (!actualRes.ok) throw new Error("Actual weather archive lookup failed");
    const actualData = await actualRes.json();
    const dayCount = actualData.daily.time.length;

    const yearActual = {
      precip: actualData.daily.precipitation_sum,
      wind: actualData.daily.windspeed_10m_max,
      cloudLow: aggregateHourlyByDay(actualData.hourly.time, actualData.hourly.cloudcover_low, dayCount, "mean"),
      cloudMid: aggregateHourlyByDay(actualData.hourly.time, actualData.hourly.cloudcover_mid, dayCount, "mean"),
      cloudHigh: aggregateHourlyByDay(actualData.hourly.time, actualData.hourly.cloudcover_high, dayCount, "mean"),
      cloudTotal: aggregateHourlyByDay(actualData.hourly.time, actualData.hourly.cloudcover || [], dayCount, "mean"),
      pressure: aggregateHourlyByDay(actualData.hourly.time, actualData.hourly.pressure_msl, dayCount, "mean"),
      soilTemp: aggregateHourlyByDay(actualData.hourly.time, actualData.hourly.soil_temperature_0cm, dayCount, "mean"),
      dewPoint: aggregateHourlyByDay(actualData.hourly.time, actualData.hourly.dewpoint_2m, dayCount, "mean"),
      feelsLike: aggregateHourlyByDay(actualData.hourly.time, actualData.hourly.apparent_temperature, dayCount, "mean"),
      tempAvg: actualData.daily.temperature_2m_max.map((max, i) => {
        const min = actualData.daily.temperature_2m_min[i];
        return (max !== null && min !== null) ? (max + min) / 2 : null;
      }),
      // Real archive field, in seconds — Open-Meteo has already applied
      // the DNI > 120 W/m² rule for us here, unlike the per-model side
      // above where sunshineHoursByDay has to do it. Converted to hours
      // to match the unit the rest of the app uses for Sunshine.
      sunshine: actualData.daily.sunshine_duration
        ? actualData.daily.sunshine_duration.map(s => (s === null || s === undefined ? null : s / 3600))
        : actualData.daily.temperature_2m_max.map(() => null)
    };

    // Real lead-time forecasts for the same year, one fetch per source.
    // Each source's fetch is isolated — with nine real sources now (see
    // REAL_SOURCES), the odds that at least one has a bad day (a timeout,
    // a transient 5xx, a rate limit) are much higher than they were with
    // six, and a single failure here used to abort the whole function
    // before anything was saved — discarding every OTHER source's
    // perfectly good year of data too, and leaving every source stuck on
    // "Collecting data (0/14 days)" until a fully clean run happened to
    // succeed. A source that fails here just sits out this run and
    // stays on demo data until eligibility builds up the normal way (or
    // a later backfill succeeds for it) — it doesn't take the other
    // eight down with it.
    const byLeadDayBySource = {};
    const failedSourceIds = [];
    for (const { id, model } of REAL_SOURCES) {
      try {
        byLeadDayBySource[id] = await fetchYearOfModelData(id, model, start, end, dayCount);
      } catch (err) {
        console.error(`Backfill: ${id} failed, continuing with the remaining sources`, err);
        failedSourceIds.push(id);
      }
    }

    // Fold every (mean, actual) pair straight into the same FFV store the
    // day-to-day app reads from.
    const store = loadFFVStore(state.areaCode);
    const eligStore = loadEligibilityStore(state.areaCode);
    let samplesAdded = 0;

    for (let i = 0; i < dayCount; i++) {
      const dateKey = isoDate(addDays(start, i));
      [...REAL_DATA_CONDITIONS, ...LEARN_ONLY_CONDITIONS].forEach(conditionName => {
        const actual = yearActual[BACKFILL_FIELD_FOR_CONDITION[conditionName]][i];
        if (actual === null || actual === undefined) return;

        REAL_SOURCES.forEach(({ id: sourceId }) => {
          const byLeadDay = byLeadDayBySource[sourceId];
          if (!byLeadDay) return; // this source failed its fetch above — sits out this run
          for (let day = 1; day <= 7; day++) {
            const leadDays = day === 1 ? [1, 2] : day === 7 ? [6, 7] : [day - 1, day, day + 1];
            const field = BACKFILL_FIELD_FOR_CONDITION[conditionName];
            const values = leadDays
              .map(d => byLeadDay[d]?.[field]?.[i])
              .filter(v => v !== null && v !== undefined);
            if (!values.length) return;
            const mean = values.reduce((a, b) => a + b, 0) / values.length;
            if (mean === null || mean === undefined) return; // 0 is scored, see recordFFVSample

            recordFFVSample(store, conditionName, sourceId, day, mean, actual, eligStore, dateKey);
            samplesAdded += 1;
          }
        });
      });
    }

    saveFFVStore(state.areaCode, store);
    saveEligibilityStore(state.areaCode, eligStore);
    state.backfill = {
      status: "done",
      error: null,
      samplesAdded,
      failedSourceIds
    };
  } catch (err) {
    state.backfill = { status: "error", error: err.message || "Backfill failed", samplesAdded: 0 };
  }

  renderBackfillStatus();
  renderTable();
}

// Populates the two fixed end-of-range dates ("7 days ago"/"7 days ahead",
// in real terms) on the single line above the slider — see index.html's
// own comment on .rollback for why this replaced a dynamic per-drag label.
// Unlike that old label, these two never change while dragging: -7/+7 are
// the slider's fixed min/max, so this only needs setting once, not on
// every "input" event. formatDateShort (no weekday) to keep this line no
// wider than the old plain "7 days ago"/"7 days ahead" caption was.
function updateRollbackRangeDates() {
  if (rollbackFromDate) rollbackFromDate.textContent = formatDateShort(targetDateForRollback(7));
  if (rollbackToDate) rollbackToDate.textContent = formatDateShort(targetDateForRollback(-7));
}

if (condition) {
  condition.addEventListener("change", () => {
    state.condition = condition.value;
    renderTable();
  });
}

// The slider's raw input runs min-to-max left-to-right as normal, but we
// want LEFT = past and RIGHT = future — so the raw value is negated to
// get rollbackDays (positive = past, negative = future), keeping that
// existing convention unchanged everywhere else in the app.
function updateSliderFill(el) {
  const min = Number(el.min);
  const max = Number(el.max);
  const percent = ((Number(el.value) - min) / (max - min)) * 100;
  el.style.setProperty("--fill", `${percent}%`);
}

if (rollback) {
  rollback.addEventListener("input", () => {
    state.rollback = -Number(rollback.value);
    updateSliderFill(rollback);
    resetHourly();
    renderTable();
  });
}

function updateHourLabel() {
  if (!hourLabel) return;
  if (state.hourIndex === 0) {
    // At rest, this cell isn't showing one instant anymore — it's
    // showing the whole Today range (see liveTodayValueFor). "+24h" /
    // "+48h" describes that span itself, matching whichever the
    // Settings hour-range choice is; dragging away from here switches to
    // an actual clock time for the specific hour landed on, unchanged.
    hourLabel.textContent = `+${loadHourRange()}h`;
    return;
  }
  const iso = state.hourly.times[state.hourIndex];
  if (!iso) {
    hourLabel.textContent = `+${state.hourIndex}h`;
    return;
  }
  const d = new Date(iso);
  const crossesDay = isoDate(d) !== isoDate(new Date());
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  hourLabel.textContent = crossesDay ? `${time}, ${formatDateShort(d)}` : time;
}

// No timer-based revert — a dragged position stays put indefinitely so
// there's never a countdown pressuring someone still fine-tuning a
// specific time. Only resets on an explicit signal: touching the Date
// slider (below), or the page being backgrounded/closed (see the
// visibilitychange listener below) — "off screen" is treated as "done
// looking," not "5 seconds have passed."
function resetHourly() {
  state.hourlyActive = false;
  state.hourIndex = 0;
  stopHourPlay(false);
  if (hourSlider) {
    hourSlider.value = 0;
    updateSliderFill(hourSlider);
  }
  updateHourLabel();
}

// Every place the hourly view resets (touching the Date slider,
// backgrounding/closing the page — see resetHourly's own note above)
// also stops Play. The same "an explicit signal wins over an automatic
// one" rule map.js's Play already follows, applied here too: leaving
// this running after the view itself has reset would keep silently
// advancing a slider that no longer means what it did a moment ago.
let hourPlayTimer = null;
const hourPlayButton = document.getElementById("hourPlayButton");

// Holds Play's own smooth position (0, 0.5, 1, 1.5, ...) independently
// of hourSlider.value. Confirmed on a real device that assigning a
// fractional value to hourSlider.value directly does NOT reliably hold
// — the map's own scrub-time pill and debug readout only ever showed
// whole numbers back, and the 48h range specifically overran to double
// its real max (96) rather than stopping at 48, an asymmetry neither
// spec reading nor reasoning from here fully explains. Rather than
// chase exactly why a range input's own value resists holding a
// fractional intermediate, this stops depending on it doing that at
// all: hourSlider.value now only ever gets set to a genuine whole
// number (Math.round of this), so it behaves completely normally for
// every purpose that already reads it (state.hourIndex, native
// dragging, keyboard steps). The true fractional position is handed to
// anything that wants smoother motion (currently just the map strip)
// through a dedicated event instead of through the slider element at
// all — see the CustomEvent dispatch below and mapstrip3.js's own
// listener for it.
let hourPlayRaw = 0;

// settle: pass false when the caller is about to put the slider
// somewhere else itself (resetHourly), so this doesn't first announce a
// stray "settled on hour N" that the reset then contradicts. Anything
// else - including the pointerdown listener, which passes an Event -
// settles as normal.
function stopHourPlay(settle) {
  if (hourPlayTimer) {
    clearTimeout(hourPlayTimer);
    hourPlayTimer = null;
  }
  // Play lets the knob glide through half-hours (see
  // scheduleHourPlayStep), so on stopping, put the slider back to
  // whole-hour steps for dragging, and settle the knob on the hour the
  // headline is already showing (rounded DOWN, matching the input
  // handler below) - the map strip is told too, so everything ends on
  // the same hour. Only when actually mid-glide: pointerdown calls this
  // on every touch, and a plain drag shouldn't trigger an extra render.
  if (hourSlider) {
    const current = Number(hourSlider.value) || 0;
    const whole = Math.floor(current);
    if (current !== whole && settle !== false) {
      hourSlider.value = whole;
      updateSliderFill(hourSlider);
      hourSlider.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  // Resyncs to wherever the slider actually is (a whole number, always)
  // rather than leaving a stale fractional position behind — if Play is
  // started again later, possibly after a manual drag moved things
  // on, it should resume smoothly from THAT point, not silently jump.
  if (hourSlider) hourPlayRaw = Number(hourSlider.value) || 0;
  if (hourPlayButton) {
    hourPlayButton.setAttribute("aria-label", "Play");
    // .hidden rather than a class or plain style.display would be the
    // obvious choice, but confirmed by direct testing that it silently
    // does nothing on an <svg> — .hidden is an HTMLElement property,
    // and inline SVG elements are SVGElement, which doesn't reflect it
    // the same way. The attribute (and CSS's [hidden] selector) still
    // exist, but the JS property that's meant to toggle them doesn't
    // work here — style.display sidesteps that gap entirely rather
    // than relying on a reflection that doesn't apply to this element.
    hourPlayButton.querySelector(".hour-play-icon-play").style.display = "";
    hourPlayButton.querySelector(".hour-play-icon-pause").style.display = "none";
  }
}

// Self-scheduling setTimeout, not a fixed-cadence setInterval — the
// same fix map.js's own Play button needed after being confirmed
// on-device to silently skip hours under a heavier render (temperature/
// pressure layers). This headline card has nothing that expensive to
// draw, so the failure mode this avoids is unlikely to bite here in
// practice — but the fix costs nothing to apply up front, and it's one
// less thing to have to debug twice.
//
// Advances hourPlayRaw by 0.5 at half the previous delay — same total
// time to play through the full range, twice as many frames.
// hourSlider.value itself only ever receives Math.round(hourPlayRaw) —
// always a genuine whole number — so the ordinary "input" handler below
// (and everything downstream of state.hourIndex) needs no change at
// all and behaves exactly as it always has. The map strip gets the true
// fractional position via a separate CustomEvent instead, dispatched
// only when hourPlayRaw actually lands on a genuine half-hour, so a
// drag-triggered stop mid-step never leaves a stray smoothed frame
// on screen.
// Pause between Play steps on the front page, in milliseconds. Was
// 350; cut to 292 (20% faster) on request - smaller = faster. Each step
// is half an hour, so this is about 0.58s per hour of forecast.
const HOUR_PLAY_DELAY_MS = 292;

function scheduleHourPlayStep() {
  hourPlayTimer = setTimeout(() => {
    const max = Number(hourSlider.max) || 0;
    const next = hourPlayRaw + 0.5;
    if (next > max) {
      // Stops at the end rather than looping back to "Now" — this is a
      // look-ahead through the day, not a radar-style loop, so running
      // out at +48h and quietly restarting would look like a glitch
      // more than a feature.
      stopHourPlay();
      return;
    }
    hourPlayRaw = next;
    // The knob itself now glides through every half-hour along with
    // the map strip's rain, rather than jumping once an hour. The
    // earlier on-device finding that the slider "wouldn't hold" a
    // fractional value was the slider's own step="1" snapping it back
    // to a whole number - the slider now uses fine steps all the time
    // (HOUR_SLIDER_FINE_STEP, below), for dragging as well as Play.
    const previousHour = Math.floor(Number(hourSlider.value) || 0);
    hourSlider.value = hourPlayRaw;
    updateSliderFill(hourSlider);
    // The headline's figures still only change on a genuine new whole
    // hour - rounded DOWN, so they change as the knob reaches the hour
    // mark, not half an hour early as Math.round used to.
    const wholeHour = Math.floor(hourPlayRaw);
    if (previousHour !== wholeHour) {
      // Dispatched rather than calling the "input" handler above
      // directly, so Play stays a second caller of that existing logic
      // rather than a fork of it — anything that changes there (unit
      // handling, label formatting) is picked up automatically. Only
      // fired on a tick that actually lands on a new whole hour, not
      // every half-hour tick — the headline itself has nothing finer
      // than hourly data to show, so re-running its render on every
      // half-hour tick would just repeat the same numbers for no
      // reason.
      hourSlider.dispatchEvent(new Event("input", { bubbles: true }));
    }
    // The map strip's own smoother reading — fired every tick,
    // including the half-hour ones the block above deliberately skips.
    hourSlider.dispatchEvent(new CustomEvent("cloude:hour-play-raw", { detail: { raw: hourPlayRaw }, bubbles: true }));
    scheduleHourPlayStep();
  }, HOUR_PLAY_DELAY_MS);
}

function startHourPlay() {
  if (hourPlayTimer || !hourSlider) return;
  hourPlayRaw = Number(hourSlider.value) || 0;
  scheduleHourPlayStep();
  if (hourPlayButton) {
    hourPlayButton.setAttribute("aria-label", "Pause");
    hourPlayButton.querySelector(".hour-play-icon-play").style.display = "none";
    hourPlayButton.querySelector(".hour-play-icon-pause").style.display = "";
  }
}

hourPlayButton?.addEventListener("click", () => {
  if (hourPlayTimer) stopHourPlay(); else startHourPlay();
});

// Genuine manual dragging always wins over Play, the same rule the map
// page's own Play already follows. Listened for on "pointerdown"
// specifically, not "input" — Play's own steps above also fire
// "input" (that's how they reuse the existing handler), so "input"
// alone can't tell a real touch apart from Play advancing itself;
// pointerdown only ever happens from an actual touch.
hourSlider?.addEventListener("pointerdown", stopHourPlay);

// The slider moves in tenths of an hour rather than whole hours, so the
// knob follows a finger smoothly instead of clicking from notch to
// notch (each hour is only a few pixels of track, which made a manual
// drag feel jerky). The figures still only ever show whole hours (see
// the input handler below), the map strip blends its rain between the
// two real hours either side - exactly as it already does for Play -
// and letting go settles the knob on the nearest whole hour.
// Overrides the step="1" in index.html.
const HOUR_SLIDER_FINE_STEP = "0.1";

if (hourSlider) {
  hourSlider.step = HOUR_SLIDER_FINE_STEP;
  hourSlider.max = String(loadHourRange());
  updateSliderFill(hourSlider);

  // Letting go of a manual drag: settle on the nearest whole hour, which
  // is the hour the figures are already showing (rounded, see below), so
  // nothing on screen changes except the knob tidying itself up.
  // "change" fires on release for a range input, not during the drag.
  hourSlider.addEventListener("change", () => {
    if (hourPlayTimer) return;
    const current = Number(hourSlider.value) || 0;
    const whole = Math.round(current);
    if (current !== whole) {
      hourSlider.value = whole;
      hourSlider.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });

  hourSlider.addEventListener("input", () => {
    // Rounded, not a direct read of hourSlider.value — Play now steps
    // by 0.5 (see scheduleHourPlayStep) so the raw value can be
    // fractional between whole-hour frames. Every hourly array this
    // indexes into is still genuinely hourly data, so rounding here
    // (rather than trying to interpolate every reader of
    // state.hourIndex) is what keeps the headline's own numbers honest
    // — the map strip reads hourSlider.value directly for its own
    // smoother rain-colour interpolation instead (see mapstrip3.js),
    // so nothing is lost by rounding it here for this card's purposes.
    // Math.floor (was Math.round): during Play the knob glides through
    // half-hours, and the figures should change as it reaches each hour
    // mark rather than half an hour before. A manual drag only ever
    // lands on whole numbers, where floor and round are identical.
    //
    // Rounded (to the nearest hour) for a manual drag, so the figures
    // agree with where letting go will settle the knob. Play keeps
    // Math.floor so its figures change as the knob reaches each hour.
    const sliderValue = Number(hourSlider.value);
    const newHourIndex = hourPlayTimer ? Math.floor(sliderValue) : Math.round(sliderValue);
    updateSliderFill(hourSlider);
    // The slider now reports many positions per hour (see
    // HOUR_SLIDER_FINE_STEP). Rebuilding the headline for each one would
    // repeat identical work and make the drag stutter - only a genuinely
    // different hour needs it. The map strip listens separately.
    if (newHourIndex === state.hourIndex && state.hourlyActive === (newHourIndex !== 0)) return;
    state.hourIndex = newHourIndex;
    // Only a genuinely different hour switches to the hourly reading —
    // landing back on "Now" (0) behaves as if the slider was never
    // touched, so it matches what's shown on launch instead of jumping
    // to a different, single-source calculation that looks the same
    // ("Now") but isn't.
    state.hourlyActive = state.hourIndex !== 0;
    updateSliderFill(hourSlider);
    updateHourLabel();
    renderHeadline();
    // Keeps the map strip's corner figures tracking whichever hour this
    // card itself is now showing (see MAP_STRIP_CORNERS, mapstrip3.js)
    // — on request, so they move together with the headline rather than
    // the corners sitting frozen on an old hour while everything else
    // moves. Guarded since this file also runs on pages that never load
    // mapstrip3.js at all (compare.html, map.html).
    if (typeof updateMapStripCorners === "function") updateMapStripCorners();
  });
}

// Resets the hourly slider once the page is backgrounded or closed, so
// it's back at "Now" whenever it's next opened — without needing a
// countdown that could interrupt someone still actively looking at it.
document.addEventListener("visibilitychange", () => {
  if (document.hidden && state.hourlyActive) {
    resetHourly();
    renderHeadline();
  }
});

// visibilitychange above is the primary signal, but iOS doesn't reliably
// fire it for a web app added to the home screen — background/resume
// there can leave the page's JS running untouched with no hide event at
// all, so hourlyActive could stay stuck true indefinitely across
// separate "launches" rather than resetting as documented. pageshow
// fires whenever the page becomes visible again regardless of how it
// got there (fresh load, back-forward cache restore, or an iOS
// standalone-app resume), so it catches what visibilitychange misses.
// Harmless to call unconditionally — resetHourly() is a no-op if hourly
// mode wasn't active.
window.addEventListener("pageshow", () => {
  if (state.hourlyActive) {
    resetHourly();
    renderHeadline();
  }
});

// The Retry button (see renderActualStatus) only ever fires on a tap —
// nothing previously noticed if connectivity came back on its own while
// the app stayed open, so the "couldn't load weather" block could sit
// there indefinitely even once the network was genuinely fine again.
// The browser's own "online" event catches exactly that case. Guarded to
// only re-fetch when there's an actual error showing, so a spurious or
// redundant "online" firing (some browsers fire it more than strictly
// necessary) doesn't trigger pointless extra network requests.
window.addEventListener("online", () => {
  if (state.actual.status === "error") {
    loadLocationData();
  }
});

// Belt-and-braces alongside the listener above: "online" only fires on a
// genuine OS-level network transition (e.g. leaving airplane mode) — it
// never fires if the original failure was a one-off fetch hiccup while
// the device stayed continuously connected the whole time, which would
// leave the error block stuck with no transition to catch. This just
// tries again periodically for as long as an error is actually showing,
// so it clears itself either way without needing a manual tap. Cheap and
// harmless when there's nothing wrong — it's a no-op unless
// state.actual.status is genuinely "error".
//
// Forced (loadLocationData(true)), not a bare loadLocationData() call —
// unforced, the very first thing it does is check for a fresh recent-
// location cache snapshot and, if one exists, short-circuit straight to
// re-announcing that SAME cached data (re-dispatching cloude:location-
// ready, re-running renderTideRow) without ever attempting a real fetch
// or touching state.actual.status at all. Since a cache snapshot from
// before the error usually still exists and stays "fresh" for several
// minutes, that shortcut was being taken on every single tick — meaning
// this retry could never actually resolve the error it exists to clear,
// only repeat the same cached announcement forever, every 30 seconds,
// for as long as the tab stayed open. That's what was actually behind
// tide's own value visibly recalculating (from a fresh Date.now()) once
// every cycle with nothing else on screen changing, and occasionally
// blanking outright from two of those announcements landing close
// together. force=true skips the cache shortcut entirely, so this now
// does what its own name implies — a genuine retry, not a repeating
// no-op dressed up as one.
setInterval(() => {
  if (state.actual.status === "error") {
    loadLocationData(true);
  }
}, 30000);

const placeAmbiguityPicker = document.getElementById("placeAmbiguityPicker");

function clearPlaceAmbiguityPicker() {
  if (!placeAmbiguityPicker) return;
  placeAmbiguityPicker.hidden = true;
  placeAmbiguityPicker.innerHTML = "";
}

// Shared by Switch and Save — both take a plain typed name and both need
// to stop and ask, rather than silently resolving to whichever same-
// named place the geocoder ranks first, when a name genuinely matches
// more than one distinct UK town (Gillingham in Kent vs Dorset, and
// plenty of others). Returns true if it found (and is now displaying) a
// choice the caller should wait on; false means the caller can proceed
// normally — either the name was never ambiguous, or the network check
// itself failed, in which case the caller's own existing lookup will
// surface that same failure in its own error handling rather than this
// duplicating it.
async function checkPlaceAmbiguity(trimmed, onChosen) {
  clearPlaceAmbiguityPicker();
  if (!trimmed || looksLikePostcode(trimmed) || trimmed.includes(",")) return false;

  try {
    await resolveLocation(trimmed);
    return false; // resolved cleanly — not ambiguous
  } catch (err) {
    if (!(err instanceof AmbiguousLocationError)) return false; // let the caller's own lookup hit and report this
    if (!placeAmbiguityPicker) return false; // nowhere to show it — proceed and let the caller's own lookup pick one

    const heading = document.createElement("p");
    heading.className = "place-ambiguity-heading";
    heading.textContent = `More than one "${trimmed}" in the UK — which one?`;
    placeAmbiguityPicker.appendChild(heading);

    err.candidates.forEach(candidate => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "place-ambiguity-option";
      // admin2 is preferred over admin1 here since, for the UK, admin1
      // is usually just "England"/"Scotland"/"Wales" — not specific
      // enough to actually distinguish two same-named English towns —
      // whereas admin2 is typically the county (Kent, Dorset, etc.),
      // which is.
      const qualified = [candidate.name, candidate.admin2 || candidate.admin1].filter(Boolean).join(", ");
      button.textContent = [candidate.name, candidate.admin2, candidate.admin1, candidate.country].filter(Boolean).join(", ");
      button.addEventListener("click", () => {
        postcode.value = qualified;
        clearPlaceAmbiguityPicker();
        onChosen(qualified);
      });
      placeAmbiguityPicker.appendChild(button);
    });

    placeAmbiguityPicker.hidden = false;
    return true;
  }
}

const updateLocationButton = document.getElementById("updateLocation");
async function performSwitch() {
  const trimmed = postcode.value.trim();
  const isAmbiguous = await checkPlaceAmbiguity(trimmed, performSwitch);
  if (isAmbiguous) return;

  // Only postcodes get uppercased (their conventional display form,
  // and how looksLikePostcode expects to match them either way) — a
  // place name keeps whatever capitalisation was typed, since forcing
  // "LONDON" would just look wrong for no benefit.
  state.postcode = looksLikePostcode(trimmed) ? trimmed.toUpperCase() : trimmed;
  postcode.value = state.postcode;
  saveCurrentPostcode(state.postcode);
  resetForLocationChange();
  renderPlaceChip();
  renderPlacesList();
  loadLocationData();
}
if (updateLocationButton) {
  updateLocationButton.addEventListener("click", performSwitch);
}

if (backfillButton) {
  backfillButton.addEventListener("click", backfillRealSourceHistory);
}

// ---- Saved places: quick-switch chip (front page header) and the
// manage-places list (Settings). Both read/write the same PLACES_KEY /
// CURRENT_POSTCODE_KEY, so a place saved on one page shows up on the
// other without needing a shared framework.

// ---- Recent-location cache ----
// Switching between a couple of saved places to compare (checking beach
// vs hills for tomorrow, say) used to mean a full blank-then-reload every
// single time, even switching straight back to somewhere just looked at
// moments ago. This keeps a short-lived snapshot of the last
// successfully completed load per place, so switching back within the
// window below shows that data immediately.
//
// Used to also kick off a fresh fetch silently behind every cached
// display, every time, regardless — which meant this only ever helped
// perceived speed, not actual request count, and was a big part of why
// ordinary use (a few place switches, a few scrolls) could still hit
// Open-Meteo's daily/hourly limits. loadLocationData() now checks this
// same cache itself and skips the fetch ENTIRELY while it's still within
// RECENT_LOCATION_CACHE_MS — see the guard at the top of that function.
// Widened from 5 to 15 minutes to go with that change: a 5-minute
// skip-window would have meant "swipe over to compare, swipe back a
// minute later" still refiring the full nine-source fetch most of the
// time, which defeats the point of caching for a quick back-and-forth
// comparison between two or three places.
//
// It only ever stores a genuinely COMPLETE, already-rendered snapshot,
// never a partial one, so this doesn't reopen the "flash of
// inconsistent data" problem fixed earlier — it's showing data that was
// fully correct up to 15 minutes ago, not live-to-the-second, which is
// the actual trade-off being made here in exchange for the fewer
// requests and the instant redisplay.
//
// Backed by sessionStorage rather than a plain in-memory variable — this
// is a plain multi-page site (index.html, compare.html, settings.html,
// help.html are each separate documents), so a variable would be wiped
// on every single navigation between them, and iOS reloads a backgrounded
// PWA's page fairly readily too. sessionStorage survives both of those
// (cleared only when the browser tab/window itself actually closes),
// which is the lifetime this feature is actually meant to have — a
// plain variable was silently making the buffer far less reliable than
// it looked like it should be. Deliberately NOT localStorage: this is
// meant to cover a session of comparing a handful of places, not "every
// place ever looked at" — see the session's own discussion on why that
// wider idea was shelved.
const RECENT_LOCATION_CACHE_MS = 15 * 60 * 1000;
const RECENT_LOCATION_CACHE_KEY = "forecast-compare:recentLocationCache";

function loadRecentLocationCache() {
  try {
    const raw = sessionStorage.getItem(RECENT_LOCATION_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveRecentLocationCache(cache) {
  try {
    sessionStorage.setItem(RECENT_LOCATION_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Storage unavailable or full — the buffer just won't persist this
    // time, no different from it never having been cached at all.
  }
}

// While a background refresh is running behind an already-displayed
// cached snapshot, currentDisplayIsComplete (see renderHeadline) is set
// true immediately — which is what actually stops the screen blanking
// mid-refresh, regardless of what triggers a render during that window.
// The final render at the end of a load always sets it true again too
// (whether or not this cache path was involved), so the screen still
// updates once fresh data is genuinely ready.

// A location switch is always strictly queued, never run concurrently
// with another (see loadLocationData's own promise-reuse/queueing) — so
// when a fetch's own "am I still current" check fails below because a
// newer switch already took over, state.actual/state.hourly at THIS
// exact moment still genuinely holds THIS fetch's own, fully correct
// result: the next (superseding) location's fetch can't have started
// yet, since it's queued strictly behind this one finishing. That made
// it safe to accept an explicit postcode here instead of always reading
// state.postcode — see the call site right before the "stale, leave it
// alone" guard in runLoadLocationData, which is what actually needed
// this: a completed fetch was being abandoned right at the finish line,
// with nothing ever caching it for its OWN postcode purely because
// display had already moved on to somewhere else by the time it landed.
// Confirmed as the cause of a real report: swiping to a second place
// and back again within seconds forced a full reload rather than a
// cache hit, because the FIRST place's fetch — despite completing
// successfully — never got the chance to cache itself if the swipe away
// happened before it finished.
function cacheCurrentLocationSnapshot(forPostcode = state.postcode) {
  if (state.actual.status !== "ready") return; // only a fully completed load is worth caching
  // A snapshot with the hourly forecast still loading or failed used to
  // be cached too, and then reused for 15 minutes without refetching —
  // the front page sat on "loading" for that whole time.
  if (state.hourly.status !== "ready") return;
  const cache = loadRecentLocationCache();
  cache[forPostcode] = {
    actual: state.actual,
    realSources: state.realSources,
    hourly: state.hourly,
    areaCode: state.areaCode,
    lat: state.lat,
    lon: state.lon,
    cachedAt: Date.now()
  };
  saveRecentLocationCache(cache);
  saveStartSnapshot(forPostcode, cache[forPostcode]);
}

// Restores state from a cached snapshot if one exists for this exact
// postcode/place string and is still within the buffer window. Returns
// true if it did (caller should render immediately and can rely on a
// background refresh to update things further), false if there was
// nothing usable (caller should fall back to its normal blank-and-load
// behaviour).
function restoreFromRecentLocationCache(pc) {
  const cache = loadRecentLocationCache();
  const snap = cache[pc];
  if (!snap || Date.now() - snap.cachedAt > RECENT_LOCATION_CACHE_MS) return false;
  // structuredClone here (rather than using snap's own nested objects
  // directly) matters: snap came straight out of JSON.parse, so it's
  // already a fresh, unshared set of objects — but state.actual etc. get
  // mutated in place by the fetch functions the moment a background
  // refresh starts, and cloning keeps this restored copy from being
  // affected if the SAME cache object were ever reused elsewhere.
  state.actual = structuredClone(snap.actual);
  state.realSources = structuredClone(snap.realSources);
  state.hourly = structuredClone(snap.hourly);
  state.areaCode = snap.areaCode;
  state.lat = snap.lat;
  state.lon = snap.lon;
  return true;
}

// A location switch just started (see resetForLocationChange) — refuse
// to build cells from whatever's still sitting in state.hourly/
// state.actual at this exact moment, since that's the PREVIOUS place's
// data and the new fetch hasn't landed yet. Better to show nothing
// briefly than to silently keep showing numbers that belong somewhere
// else while the switch is still in flight — UNLESS a fresh-enough
// cached snapshot for the NEW place exists, in which case there's no
// need to show nothing at all.
// ---- Saved start (Dec 2026) ----
// Opening Cloude after more than 15 minutes used to mean a blank front
// page for 20+ seconds: it waited for every forecaster's full daily data
// (the heaviest requests the app makes) before showing anything. Now
// the last complete load for a place is also kept on the phone, and if
// it's no more than SAVED_START_MAX_MS old the front page opens straight
// away from it — not frozen as it was, but moved on to NOW: "today" is
// today (each forecaster's days shifted along if the date has changed),
// the hour slider starts at the current hour, so what's shown is what
// Cloude had forecast for this time. A small "updating" cue shows until
// the fresh load lands and replaces it. Hourly figures switch to fresh
// as soon as they arrive (usually at once, from the GitHub pre-load).
// To show less dated weather, shorten SAVED_START_MAX_MS (one number).
const SAVED_START_MAX_MS = 24 * 3600 * 1000;
const SAVED_START_KEY = "forecast-compare:savedStart";
const SAVED_START_MAX_PLACES = 3;
let savedStartView = null; // { actual, realSources, hourly } while showing the saved copy

// A load worth showing (and worth saving for next time): recorded
// weather in, and at least half the forecasters.
function freshLoadGotData() {
  const ids = realSourceIds();
  const ready = ids.filter(id => state.realSources[id]?.status === "ready").length;
  return state.actual.status === "ready" && ready >= Math.ceil(ids.length / 2);
}

function saveStartSnapshot(pc, snap) {
  if (!freshLoadGotData()) return; // never replace a good saved copy with a poor one
  const write = all => localStorage.setItem(SAVED_START_KEY, JSON.stringify(all));
  try {
    const all = JSON.parse(localStorage.getItem(SAVED_START_KEY) || "{}");
    all[pc] = snap;
    Object.keys(all).sort((a, b) => (all[b].cachedAt || 0) - (all[a].cachedAt || 0))
      .slice(SAVED_START_MAX_PLACES).forEach(k => delete all[k]);
    try { write(all); } catch { write({ [pc]: snap }); } // storage full: keep just this place
  } catch { /* best effort: without it the app just waits as before */ }
}

// Moves a saved copy on to now. Returns false if it can't be lined up.
function rebaseSavedSnapshot(snap) {
  const today = isoDate(new Date());
  const shiftArrays = (obj, len, k) => {
    Object.keys(obj).forEach(key => {
      const v = obj[key];
      if (Array.isArray(v) && v.length === len) obj[key] = v.slice(k).concat(Array(k).fill(null));
    });
  };
  // Each forecaster: dates[MAX_ROLLBACK] must be today.
  for (const slot of Object.values(snap.realSources || {})) {
    if (!slot || !Array.isArray(slot.dates) || !slot.dates.length) continue;
    const at = slot.dates.indexOf(today);
    const k = at - MAX_ROLLBACK;
    if (at < 0 || k < 0) { slot.status = "error"; continue; } // can't line up: leave this forecaster out
    if (k > 0) {
      const len = slot.dates.length;
      Object.values(slot.byLeadDay || {}).forEach(byDay => byDay && shiftArrays(byDay, len, k));
      const last = new Date(slot.dates[len - 1] + "T12:00:00");
      const added = Array.from({ length: k }, (_, i) => isoDate(new Date(last.getTime() + (i + 1) * 864e5)));
      slot.dates = slot.dates.slice(k).concat(added);
    }
  }
  // Actual (recorded weather): its last date must be today.
  const a = snap.actual;
  if (a && Array.isArray(a.dates) && a.dates.length) {
    const lastDate = a.dates[a.dates.length - 1];
    if (lastDate !== today) {
      const k = Math.round((Date.parse(today + "T12:00:00") - Date.parse(lastDate + "T12:00:00")) / 864e5);
      if (k < 0 || k > 2) return false;
      const len = a.dates.length;
      shiftArrays(a, len, k);
      Object.values(a).forEach(v => { if (v && typeof v === "object" && !Array.isArray(v)) shiftArrays(v, len, k); });
      const added = Array.from({ length: k }, (_, i) => isoDate(new Date(Date.parse(lastDate + "T12:00:00") + (i + 1) * 864e5)));
      a.dates = a.dates.slice(k).concat(added);
    }
  }
  // Hourly: start at the current hour.
  const h = snap.hourly;
  if (!h || !Array.isArray(h.times) || !h.times.length) return false;
  const nowHour = new Date(); nowHour.setMinutes(0, 0, 0);
  const start = h.times.findIndex(t => new Date(t).getTime() >= nowHour.getTime());
  if (start < 0 || h.times.length - start < 12) return false;
  if (start > 0) {
    const len = h.times.length;
    Object.keys(h).forEach(key => { const v = h[key]; if (Array.isArray(v) && v.length === len) h[key] = v.slice(start); });
  }
  h.hourIndex = 0;
  return true;
}

function restoreFromSavedStart(pc) {
  let snap;
  try { snap = JSON.parse(localStorage.getItem(SAVED_START_KEY) || "{}")[pc]; } catch { return false; }
  if (!snap || !snap.cachedAt || Date.now() - snap.cachedAt > SAVED_START_MAX_MS) return false;
  try {
    if (!rebaseSavedSnapshot(snap)) return false;
  } catch { return false; }
  state.actual = snap.actual;
  state.realSources = snap.realSources;
  state.hourly = snap.hourly;
  state.areaCode = snap.areaCode;
  state.lat = snap.lat;
  state.lon = snap.lon;
  state.hourIndex = 0;
  // A separate copy: the fresh load fills in state.* in place, which must
  // never scramble what's on screen meanwhile.
  savedStartView = structuredClone({ actual: snap.actual, realSources: snap.realSources, hourly: snap.hourly });
  savedStartView.cachedAt = snap.cachedAt;
  return true;
}

function resetForLocationChange() {
  savedStartView = null;
  if (restoreFromRecentLocationCache(state.postcode)) {
    currentDisplayIsComplete = true;
    renderActualStatus();
    renderRealSourceStatus();
    renderHeadline();
    renderTable();
    return;
  }
  if (restoreFromSavedStart(state.postcode)) {
    currentDisplayIsComplete = true;
    renderHeadline();
    return;
  }

  currentDisplayIsComplete = false;
  state.actual.status = "loading";
  state.hourly.status = "loading";
  renderActualStatus();
  renderHeadline();
  renderTable();
}

function switchToPostcode(pc) {
  if (!pc || pc === state.postcode) return;
  state.postcode = pc;
  if (postcode) postcode.value = pc;
  saveCurrentPostcode(pc);
  resetForLocationChange();
  renderPlaceChip();
  renderPlacesList();
  loadLocationData();
}

// ---- Swipe-to-switch-saved-place (map strip + headline card) ----
// Same technique as tide/fishing's own swipe (see tide-ui.js) — pointer
// tracking used ONLY to detect a genuine swipe, which sets a flag to
// swallow the click/tap that follows it; everything else falls through
// to native tap handling untouched.
//
// Two separate swipe targets (the map strip, and the headline card)
// rather than one shared wrapper around both: wrapping them in a new
// parent div would pull .map-strip out from being a DIRECT child of
// .app-home, which is exactly what the .app-home > *:not(.map-strip) /
// .map-strip flex-shrink rule (see style.css) depends on to size the
// strip correctly — breaking that was the one thing this needed to
// avoid, since it's what keeps the date bar on screen.
//
// #hourSlider (and its Play button) are explicitly excluded from the
// headline card's own tracking, rather than given a swipe-friendly
// touch-action. CSS touch-action cascades down to descendants — an
// ancestor's value can only ever be narrowed further by a child, never
// widened back out — so giving .headline itself a pan-y touch-action
// would have narrowed what's available to the slider inside it too,
// right where it needs its own native drag least disturbed. Bailing out
// of tracking entirely the moment a gesture starts on the slider
// sidesteps that risk rather than trying to tune CSS around it.
let savedPlaceSwiped = false;

function switchToAdjacentSavedPlace(direction) {
  const places = loadPlaces();
  if (places.length < 2) return;
  const currentIndex = places.findIndex(p => p.postcode === state.postcode);
  // Not currently on a saved place at all (an adopted map coordinate, or
  // a Switch that was never saved) — no sensible "adjacent" place to
  // compute, so just land on the first saved one regardless of swipe
  // direction, rather than doing nothing.
  if (currentIndex === -1) {
    switchToPostcode(places[0].postcode);
    return;
  }
  const nextIndex = (currentIndex + direction + places.length) % places.length;
  switchToPostcode(places[nextIndex].postcode);
}

function attachSavedPlaceSwipe(el, excludeSelector) {
  if (!el) return;
  const SWIPE_THRESHOLD_PX = 32;
  let startX = null, startY = null, pointerId = null;

  el.addEventListener("pointerdown", e => {
    // A swipe produces no click on iOS, so a leftover flag would swallow
    // the next real tap on a cell (found in the 26 Nov review).
    savedPlaceSwiped = false;
    if (pointerId !== null) return;
    if (excludeSelector && e.target.closest(excludeSelector)) return; // let this control handle its own gesture entirely
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    // NO setPointerCapture here — same load-bearing omission, and same
    // reason, as tide-ui.js's own pair swipe (see the long note there).
    // Capturing on pointerdown, before a swipe-vs-tap decision has been
    // made, retargets the whole rest of the gesture — the final `click`
    // included — onto THIS element. Since this is attached to ancestors
    // (.headline, which wraps every headline cell, and .map-strip), that
    // meant a plain tap on a headline cell fired its click on .headline
    // instead of on the cell, so the cell's own click listener never ran
    // and its hourly graph sheet never opened. Verified in a real
    // browser: all eight headline cells reported an empty sheet title
    // and zero sheet content on tap with capture in place, and opened
    // correctly the moment it was removed.
    //
    // Capture was never needed for the swipe: touch pointers get
    // implicit capture on their own target, and since this element is an
    // ancestor of whatever gets tapped, pointermove events bubble up to
    // these handlers regardless.
  });

  el.addEventListener("pointermove", e => {
    if (startX === null || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) > SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
      switchToAdjacentSavedPlace(dx < 0 ? 1 : -1);
      savedPlaceSwiped = true;
      startX = null; startY = null; pointerId = null; // one switch per gesture — don't re-trigger on further movement
    }
  });

  el.addEventListener("pointerup", e => {
    if (e.pointerId === pointerId) { startX = null; startY = null; pointerId = null; }
  });
  el.addEventListener("pointercancel", e => {
    if (e.pointerId === pointerId) { startX = null; startY = null; pointerId = null; }
  });
}

const mapStripEl = document.querySelector(".map-strip");
attachSavedPlaceSwipe(mapStripEl);
if (mapStripEl) {
  // The strip is a plain <a href="map.html">, not a JS click handler —
  // preventDefault() is what swallows a swipe-generated click here,
  // rather than simply not calling a function the way tide/fishing's
  // buttons do.
  mapStripEl.addEventListener("click", e => {
    if (savedPlaceSwiped) { savedPlaceSwiped = false; e.preventDefault(); }
  });
}

// Front page only: the Travel page has its own .headline card, and a
// swipe there must not switch UK places (it switches destinations, see
// travel.js).
attachSavedPlaceSwipe(headlineGrid ? document.querySelector(".headline") : null, "#hourSlider, #hourPlayButton, #headlineRefreshButton");

// Trims a label down to before its first comma ("Bridgwater, Somerset"
// -> "Bridgwater") — a separate copy of tide/fishing's own
// shortPlaceLabel() (tide-ui.js), not a shared call to it: tide-ui.js
// isn't loaded on every page this could eventually run on, and this
// file is meant to work standalone. A label with no comma (a custom
// rename, or a plain postcode) is returned unchanged.
function trimPlaceLabelCounty(label) {
  const text = String(label || "");
  const comma = text.indexOf(",");
  return comma === -1 ? text : text.slice(0, comma).trim();
}

// Shared by the header's place chip and the headline card's own place
// label (see renderHeadline) — one source of truth for "what do we call
// the current place right now", so the two can never show a different
// name for the same place.
//
// A saved place's own label wins if there is one; otherwise fall back
// to whatever resolveLocation() last resolved this postcode to — for an
// adopted map coordinate, that's the reverse-geocoded village/town name
// once it's back (or the plain lat/lon before it arrives, or if it
// never finds one) — before falling back to the raw postcode/coordinate
// string itself, which only shows if neither of those exist yet (e.g.
// the very first paint, before any lookup has had a chance to run at
// all). County dropped from whichever of those wins — deliberately only
// HERE, not in the dropdown menu (renderPlaceMenu) or Settings' own
// list (renderPlacesList), which both still show a place's full label
// directly: two same-named places in different counties need to stay
// tellable apart exactly where you're choosing between them, same
// reasoning tide/fishing's own county-dropping already follows.
function currentPlaceLabel() {
  const match = loadPlaces().find(place => place.postcode === state.postcode);
  return trimPlaceLabelCounty(match ? match.label : (state.actual.coordLabel || state.postcode || "Set location"));
}

function renderPlaceChip() {
  if (!placeChipLabel) return;
  placeChipLabel.textContent = currentPlaceLabel();
}

function closePlaceMenu() {
  if (!placeMenu) return;
  placeMenu.hidden = true;
  if (placeChip) placeChip.setAttribute("aria-expanded", "false");
}

function renderPlaceMenu() {
  if (!placeMenuList) return;
  placeMenuList.innerHTML = "";
  const places = loadPlaces();
  if (!places.length) {
    const hint = document.createElement("p");
    hint.className = "place-menu-empty";
    hint.textContent = "No saved places yet.";
    placeMenuList.appendChild(hint);
  }
  places.forEach(place => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "place-menu-item" + (place.postcode === state.postcode ? " is-current" : "");
    item.textContent = place.label;
    item.addEventListener("click", () => {
      closePlaceMenu();
      switchToPostcode(place.postcode);
    });
    placeMenuList.appendChild(item);
  });
  // Travel page (26 Nov 2026): worldwide weather on its own page, so
  // nothing on this page changes. One line here is the only way in.
  const abroad = document.createElement("a");
  abroad.className = "place-menu-item place-menu-abroad";
  abroad.href = "travel.html";
  abroad.textContent = "Abroad\u2026";
  placeMenuList.appendChild(abroad);
}

if (placeChip) {
  renderPlaceChip();
  placeChip.addEventListener("click", () => {
    if (!placeMenu) return;
    if (placeMenu.hidden) {
      renderPlaceMenu();
      placeMenu.hidden = false;
      placeChip.setAttribute("aria-expanded", "true");
    } else {
      closePlaceMenu();
    }
  });
  document.addEventListener("click", event => {
    // A tap on the chip almost never lands on the <button> element
    // itself — it lands on the label span or the caret span inside it,
    // since that's where the visible content (and so the actual tap
    // target) is. event.target !== placeChip is true for exactly those
    // taps, since the target is the CHILD span, not the button — so this
    // "close if the click was outside the chip" check was true for the
    // very same click that had just opened the menu a moment earlier in
    // the listener above, closing it again in the same event cycle
    // before it could ever actually be seen or used. Checking
    // placeChip.contains(event.target) instead correctly treats a click
    // anywhere inside the chip (button or either of its child spans) as
    // "inside", so opening and the outside-close check agree with each
    // other.
    if (placeMenu && !placeMenu.hidden && !placeMenu.contains(event.target) && !placeChip.contains(event.target)) {
      closePlaceMenu();
    }
  });
}

function renderPlacesList() {
  if (!placesList) return;
  placesList.innerHTML = "";
  const places = loadPlaces();

  if (!places.length) {
    const empty = document.createElement("p");
    empty.className = "note";
    empty.textContent = "No saved places yet — save your current location below.";
    placesList.appendChild(empty);
  }

  places.forEach(place => {
    const row = document.createElement("div");
    row.className = "place-row" + (place.postcode === state.postcode ? " is-current" : "");

    const info = document.createElement("div");
    info.className = "place-row-info";

    const nameLine = document.createElement("div");
    nameLine.className = "place-row-name-line";

    // Editable inline rather than a separate rename mode — defaults to
    // the postcode itself until changed, so a saved place is always
    // usable straight away and renaming is purely optional.
    const labelInput = document.createElement("input");
    labelInput.type = "text";
    labelInput.className = "place-row-label";
    labelInput.value = place.label;
    labelInput.maxLength = 24;
    labelInput.setAttribute("aria-label", `Name for ${place.postcode}`);
    labelInput.addEventListener("change", () => {
      place.label = labelInput.value.trim() || place.postcode;
      labelInput.value = place.label;
      renderPostcodeSub();
      savePlaces(places);
      renderPlaceMenu();
      renderPlaceChip();
    });
    nameLine.appendChild(labelInput);

    // Only shown once a place has actually been given a real nickname —
    // if the label is still just the postcode itself, showing the
    // postcode a second time right next to it would be pure repetition.
    const postcodeSub = document.createElement("small");
    postcodeSub.className = "place-row-postcode";
    function renderPostcodeSub() {
      postcodeSub.textContent = place.label !== place.postcode ? place.postcode : "";
    }
    renderPostcodeSub();
    nameLine.appendChild(postcodeSub);

    info.appendChild(nameLine);

    row.appendChild(info);

    // Only offered for a real postcode-shaped place — a plain place name
    // resolves to rounded coordinates (see resolveLocation), not an
    // outward code, and the whole point of the shared favourite list is
    // never putting anything less anonymous than that in the public
    // repo. See outwardCodeOf() and favourite-relay-worker.js.
    const outcode = outwardCodeOf(place.postcode);
    if (outcode) {
      const favouritesAdded = loadFavouritesAdded();
      const alreadyFavourited = favouritesAdded.includes(outcode);
      const atLocalCap = favouritesAdded.length >= FAVOURITES_PER_PERSON_CAP;

      // A filled star alone was too easy to miss at a glance (confirmed
      // in testing) — this text badge makes "already favourited" legible
      // without needing to notice a colour change. info is already
      // appended to row above, but it's still a live reference, so
      // appending to it here still lands in the right place.
      if (alreadyFavourited) {
        const badge = document.createElement("span");
        badge.className = "place-row-favourite-badge";
        badge.textContent = "★ Shared favourite";
        info.appendChild(badge);
      }

      const favBtn = document.createElement("button");
      favBtn.type = "button";
      favBtn.className = "place-row-favourite" + (alreadyFavourited ? " is-favourited" : "");
      favBtn.textContent = alreadyFavourited ? "★" : "☆";
      favBtn.setAttribute("aria-label", alreadyFavourited
        ? `${outcode} is in the shared favourites`
        : `Add ${outcode} to shared favourites`);
      favBtn.disabled = alreadyFavourited || (atLocalCap && !alreadyFavourited);
      favBtn.title = alreadyFavourited
        ? "Already in the shared favourites"
        : atLocalCap
          ? `You've added your ${FAVOURITES_PER_PERSON_CAP} favourites already`
          : "Add to shared favourites (visible to everyone using this app)";
      favBtn.addEventListener("click", async () => {
        favBtn.disabled = true;
        favBtn.textContent = "…";
        const result = await postFavourite("weather", outcode);
        if (result.ok || result.alreadyExists) {
          saveFavouritesAdded([...loadFavouritesAdded(), outcode]);
          renderPlacesList();
        } else {
          favBtn.disabled = false;
          favBtn.textContent = "☆";
          alert(result.full ? result.message : (result.error || "Couldn't add that favourite."));
        }
      });
      row.appendChild(favBtn);
    }

    const switchBtn = document.createElement("button");
    switchBtn.type = "button";
    switchBtn.className = "place-row-switch";
    switchBtn.textContent = place.postcode === state.postcode ? "Current" : "Switch";
    switchBtn.disabled = place.postcode === state.postcode;
    switchBtn.addEventListener("click", () => switchToPostcode(place.postcode));
    row.appendChild(switchBtn);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "place-row-remove";
    removeBtn.setAttribute("aria-label", `Remove ${place.label}`);
    removeBtn.textContent = "✕";
    removeBtn.addEventListener("click", () => {
      // Deliberately does NOT touch the shared favourites list or this
      // device's own favouritesAdded record — favourites are sticky by
      // design (agreed: removing a locally saved place shouldn't pull
      // it out from under anyone else relying on the same shared slot).
      savePlaces(loadPlaces().filter(saved => saved.postcode !== place.postcode));
      renderPlacesList();
      renderPlaceMenu();
    });
    row.appendChild(removeBtn);

    placesList.appendChild(row);
  });
}

// Save reads directly from the same shared field Switch uses — typing a
// place and tapping Save works on its own, with no need to Switch first.
// Deliberately doesn't change what's currently shown (see the note in
// the markup): adding a place and looking at it right now are two
// different things, and someone adding a family member's postcode while
// wanting to keep looking at their own weather shouldn't have the view
// yanked away.
const addPlaceStatus = document.getElementById("addPlaceStatus");

function renderAddPlaceStatus(message, isError) {
  if (!addPlaceStatus) return;
  addPlaceStatus.textContent = message || "";
  addPlaceStatus.classList.toggle("is-error", !!isError);
}

async function performSave() {
  const rawInput = (postcode?.value || "").trim();
  if (!rawInput) {
    renderAddPlaceStatus("Enter a postcode or place name first.", true);
    return;
  }

  const isAmbiguous = await checkPlaceAmbiguity(rawInput, performSave);
  if (isAmbiguous) return;

  // Same rule as Switch: only postcodes get uppercased, a place name
  // keeps its natural capitalisation. This is also the string stored
  // as the place's postcode/query going forward, so it's what
  // switchToPostcode later feeds back into resolveLocation.
  const pc = looksLikePostcode(rawInput) ? rawInput.toUpperCase() : rawInput;

  const places = loadPlaces();
  if (places.some(place => place.postcode === pc)) {
    renderAddPlaceStatus(`${pc} is already saved.`, true);
    return;
  }

  addCurrentPlaceButton.disabled = true;
  renderAddPlaceStatus("Checking…", false);

  try {
    // Validates it actually resolves to a real place before saving it —
    // the same lookup Switch itself relies on — without loading full
    // weather data for it (that only happens once it's switched to).
    await resolveLocation(pc);
  } catch (err) {
    addCurrentPlaceButton.disabled = false;
    renderAddPlaceStatus(err.message || "Not found.", true);
    return;
  }

    // No separate name field any more — the saved places list already
    // lets you rename any entry inline after adding it, so there's no
    // need to ask for one upfront too.
    places.push({ postcode: pc, label: pc });
    savePlaces(places);

    addCurrentPlaceButton.disabled = false;
    renderAddPlaceStatus("", false);
    renderPlacesList();
    renderPlaceMenu();
}
if (addCurrentPlaceButton) {
  addCurrentPlaceButton.addEventListener("click", performSave);
}

function renderGeoStatus(message, isError) {
  if (!geoStatus) return;
  geoStatus.classList.toggle("is-error", !!isError);
  geoStatus.textContent = message || "";
}

if (headlineRetry) {
  headlineRetry.addEventListener("click", () => {
    headlineRetry.disabled = true;
    loadLocationData().finally(() => {
      headlineRetry.disabled = false;
    });
  });
}

if (useMyLocationButton) {
  useMyLocationButton.addEventListener("click", () => {
    if (!("geolocation" in navigator)) {
      renderGeoStatus("Geolocation isn't available in this browser.", true);
      return;
    }
    renderGeoStatus("Finding your location…", false);
    navigator.geolocation.getCurrentPosition(
      async position => {
        try {
          const pc = await reverseGeocodeCoords(position.coords.latitude, position.coords.longitude);
          renderGeoStatus("", false);
          state.postcode = pc;
          if (postcode) postcode.value = pc;
          saveCurrentPostcode(pc);
          // This used to skip straight to loadLocationData() without ever
          // calling resetForLocationChange() — every OTHER way of
          // changing location (Switch button, saved-place tap, swipe,
          // header chip) goes through it, but this one didn't. Two real
          // consequences: (1) it never even checked the recent-location
          // cache, so "Use my location" always did a full cold reload
          // even when you'd looked at this exact spot moments ago; (2)
          // far worse, currentDisplayIsComplete was left exactly as it
          // was for the PREVIOUS place — usually true — so the headline
          // kept confidently showing the previous location's numbers
          // (not blanked, not marked mid-switch) while state.postcode
          // had already silently moved on to the new one underneath it.
          // Once the background fetch started flipping sources to
          // "loading", the mid-refresh guard in renderHeadline() (which
          // exists to stop a partial blend flickering into view) would
          // then refuse to repaint AT ALL until every source finished —
          // freezing the previous location's stale display on screen for
          // the whole fetch, with nothing forcing a repaint once it
          // finished either. Touching the Hour or Date slider afterwards
          // called renderHeadline() directly, which by then found
          // everything genuinely settled and finally painted the correct
          // figures — which is exactly why the data only ever seemed to
          // "fix itself" once a slider was nudged.
          resetForLocationChange();
          renderPlaceChip();
          renderPlacesList();
          loadLocationData();
        } catch (err) {
          renderGeoStatus(err.message || "Could not find a postcode for your location.", true);
        }
      },
      error => {
        renderGeoStatus(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied."
            : "Could not get your location.",
          true
        );
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  });
}

if (placesList) renderPlacesList();

// Frees up this device's favourite slots when a favourite has since been
// removed from the shared list (by hand-editing data/precache-config.json
// on GitHub - there's no in-app delete). Without this, each device kept
// counting a removed favourite against its own 4-per-person limit
// forever, and kept showing it as "★ Shared favourite".
//
// Reads the same copy of precache-config.json the site itself serves
// (a plain relative path, so it keeps working if the repo is ever
// renamed or moved again). The service worker hands back its cached copy
// first and refreshes it in the background, so a removal may take one
// extra app-open to show up. Offline or any failure: does nothing, and
// the device's list stays exactly as it was.
async function syncFavouritesAddedWithShared() {
  const local = loadFavouritesAdded();
  if (!local.length) return;
  try {
    const res = await fetchWithTimeout("data/precache-config.json");
    if (!res.ok) return;
    const config = await res.json();
    const shared = new Set(
      [...(config.weatherFavourites || []), ...(config.fishingFavourites || [])]
        .map(f => String(f.outcode || "").toUpperCase())
    );
    // A list with nothing in it at all is more likely a bad read than a
    // genuine "everything was deleted" - leave things alone rather than
    // wipe every slot on a fluke.
    if (!shared.size) return;
    const kept = local.filter(code => shared.has(String(code).toUpperCase()));
    if (kept.length !== local.length) {
      saveFavouritesAdded(kept);
      if (placesList) renderPlacesList();
    }
  } catch {
    // offline or unreadable - leave this device's list as it is
  }
}
syncFavouritesAddedWithShared();

if (rollback) {
  updateSliderFill(rollback);
  updateRollbackRangeDates();
}
updateHourLabel();

// The front page (headlineGrid) and Compare page (table) both need live
// weather data; Settings doesn't display anything weather-dependent, so
// it skips the fetch entirely rather than making wasted API calls.
//
// This used to call renderTable() directly here, which always shows the
// plain "Loading weather…" blank state and never once checked the
// recent-location cache — resetForLocationChange() (which DOES check it)
// was only ever called from the explicit in-page switch actions (Switch
// button, saved-place tap, swipe, header chip). But this is a plain
// multi-page site: index.html, compare.html, settings.html, and
// help.html are each a full separate document, so EVERY navigation
// between them re-runs this entire script from scratch and hits this
// exact line — there is no other bootstrap path. That made the recent-
// location cache effectively dead for the single most common case it
// was actually built for (per its own comments): switching pages, or
// backgrounding/resuming the app, for the SAME place you were just
// looking at. Calling resetForLocationChange() here instead means a
// fresh page load or navigation gets exactly the same cache check as an
// explicit switch — instant display from a fresh-enough snapshot if one
// exists for the current postcode, a plain loading blank otherwise —
// before the background fetch (still always run, to keep things
// current) kicks off underneath it.
if (headlineGrid || table) {
  resetForLocationChange();
  loadLocationData();
}
