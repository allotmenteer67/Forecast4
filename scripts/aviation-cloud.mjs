// aviation-cloud.mjs — learns how the forecasters get cloud wrong, from
// real airfield reports, so Cloude can correct its cloud forecast for
// nearby places. Runs hourly in a GitHub Action (no CORS limits there).
//
// What it does each run (Dec 2026, see DECISIONS.md "Aviation cloud"):
//  1. Fetches recent METARs and current TAFs for a list of UK airfields
//     from aviationweather.gov (free, no key).
//  2. Every 6 hours, fetches the forecasters' own low/mid/high cloud for
//     every airfield in ONE Open-Meteo request (all airfields, all
//     Cloude's forecasters), blended by median exactly as the app does.
//  3. Turns each new METAR into observed low and mid cloud, IN HEIGHTS
//     ABOVE SEA LEVEL: a METAR base is above the airfield, so the
//     airfield's own height is added before sorting layers into
//     Open-Meteo's bands (low up to 3 km, mid 3-8 km, high above 8 km).
//     A hilltop airfield's 800 ft layer is therefore counted at its real
//     height, not as if it were 800 ft above the Somerset Levels.
//  4. Compares observed with forecast for that hour and keeps running,
//     slowly fading totals of the difference, split by how much cloud
//     was forecast (four bands) and day/night. That's the "slow"
//     correction: the models' habits around each airfield.
//  5. Keeps the latest report and the forecast for that hour, for the
//     app's "fast" correction (nudging the next few hours).
//  6. Pulls CB / TCU / thunder groups out of each TAF, for the app's
//     cloud-type second opinion.
// Everything goes in data/aviation/cloud-corrections.json — small,
// because it holds running totals, not an archive of reports.
//
// High cloud is never learned: METARs rarely report it (and automatic
// stations can't see it), so there's nothing reliable to learn from.

import fs from "node:fs";
import path from "node:path";

const OUT = path.join("data", "aviation", "cloud-corrections.json");

// UK airfields with regular METARs. Positions and heights come from the
// reports themselves (lat/lon/elev in each METAR); this list only says
// which to ask for and whether each sits by the sea (within a few km of
// open coast or a wide estuary), since coastal and inland cloud behave
// differently — sea fog and stratus especially.
export const AIRFIELDS = [
  ["EGDY", false], ["EGGD", false], ["EGTE", false], ["EGFF", true], ["EGHH", true], ["EGHI", true],
  ["EGDC", true], ["EGFH", true], ["EGHQ", true], ["EGHC", true], ["EGHE", true], ["EGDR", true],
  ["EGDM", false], ["EGVN", false], ["EGBJ", false], ["EGBP", false], ["EGTK", false], ["EGUB", false],
  ["EGLL", false], ["EGKK", false], ["EGSS", false], ["EGGW", false], ["EGLC", false], ["EGMC", true],
  ["EGKB", false], ["EGLF", false], ["EGVO", false], ["EGKA", true], ["EGMD", true], ["EGUW", false],
  ["EGSH", false], ["EGYM", false], ["EGUL", false], ["EGUN", false], ["EGXC", false], ["EGNJ", false],
  ["EGBB", false], ["EGNX", false], ["EGOS", false], ["EGNR", false], ["EGGP", true], ["EGCC", false],
  ["EGNH", true], ["EGNO", true], ["EGNM", false], ["EGXE", false], ["EGNV", false], ["EGNT", false],
  ["EGOV", true], ["EGNS", true], ["EGPH", true], ["EGPF", false], ["EGPK", true], ["EGPN", true],
  ["EGPD", false], ["EGQS", true], ["EGPE", true], ["EGPC", true], ["EGPO", true], ["EGPA", true],
  ["EGPB", true], ["EGPI", true], ["EGAA", false], ["EGAC", true], ["EGAE", true], ["EGJJ", true], ["EGJB", true]
];

// Cloude's own forecasters (app.js REAL_SOURCES), same model strings.
const MODELS = [
  "ukmo_global_deterministic_10km", "ecmwf_ifs025", "gfs_seamless", "icon_seamless",
  "gem_seamless", "meteofrance_seamless", "jma_seamless", "cma_grapes_global"
];

export const LOW_TOP_M = 3000;  // Open-Meteo: low cloud and fog up to 3 km
export const MID_TOP_M = 8000;  // mid 3-8 km, high above 8 km
const FT_TO_M = 0.3048;
// Okta groups as a fraction of the sky (middle of each group's range).
const COVER_FRACTION = { FEW: 1.5 / 8, SCT: 3.5 / 8, BKN: 6 / 8, OVC: 1 };
const FORECAST_REFETCH_MS = 6 * 3600 * 1000;
const HALF_LIFE_HOURS = 30 * 24; // older comparisons fade, half weight after 30 days
const NOWCAST_MAX_AGE_MS = 2 * 3600 * 1000;

export function bucketFor(forecastPct) {
  if (forecastPct < 25) return 0;
  if (forecastPct < 50) return 1;
  if (forecastPct < 75) return 2;
  return 3;
}

// Rough sun height (degrees) — only needs to tell day from night.
export function sunElevationDeg(date, lat, lon) {
  const rad = Math.PI / 180;
  const day = (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5;
  const decl = 23.44 * Math.sin(rad * (360 / 365) * (day - 81));
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + lon / 15;
  const hourAngle = (hours - 12) * 15;
  const s = Math.sin(lat * rad) * Math.sin(decl * rad) + Math.cos(lat * rad) * Math.cos(decl * rad) * Math.cos(hourAngle * rad);
  return Math.asin(s) / rad;
}

// Observed low and mid cloud (%) from one METAR, with heights turned
// into metres above sea level using the airfield's own height.
// Returns { low, mid } where mid can be null (couldn't be seen).
export function observedBands(rawOb, elevM) {
  if (!rawOb) return null;
  const body = rawOb.split(/\s(?:RMK|TEMPO|BECMG|NOSIG)\b/)[0];
  const auto = /\bAUTO\b/.test(body);
  const layers = [];
  const re = /\b(FEW|SCT|BKN|OVC)(\d{3})(CB|TCU|\/\/\/)?(?=\s|$)/g;
  let m;
  while ((m = re.exec(body))) layers.push({ cover: m[1], amslM: elevM + parseInt(m[2], 10) * 100 * FT_TO_M });
  const vv = body.match(/\bVV(\d{3}|\/\/\/)\b/);
  const clearManned = /\b(SKC|CLR)\b/.test(body);
  const noSig = /\b(NSC|NCD|CAVOK)\b/.test(body);
  if (!layers.length && !vv && !clearManned && !noSig) return null; // no cloud group at all
  const combine = fracs => 100 * (1 - fracs.reduce((p, f) => p * (1 - f), 1));
  if (vv) return { low: 100, mid: null };
  const lowFr = layers.filter(l => l.amslM < LOW_TOP_M).map(l => COVER_FRACTION[l.cover]);
  const midFr = layers.filter(l => l.amslM >= LOW_TOP_M && l.amslM < MID_TOP_M).map(l => COVER_FRACTION[l.cover]);
  const low = combine(lowFr);
  let mid = null;
  if (midFr.length) mid = combine(midFr);
  // Nothing reported in mid: only trust that as "no mid cloud" when an
  // observer could see up there — a manned report, not overcast below.
  else if (clearManned) mid = 0;
  else if (!auto && !noSig && low < 75) mid = 0;
  return { low, mid };
}

// CB / TCU / thunder periods from a TAF's decoded forecast groups.
export function tafConvectivePeriods(taf) {
  const out = [];
  (taf?.fcsts || []).forEach(f => {
    const types = (f.clouds || []).map(c => c.type).filter(Boolean);
    const ts = /TS/.test(f.wxString || "");
    const type = (ts || types.includes("CB")) ? "CB" : types.includes("TCU") ? "TCU" : null;
    if (!type) return;
    out.push({ from: f.timeFrom * 1000, to: f.timeTo * 1000, type, prob: f.probability ?? null, change: f.fcstChange ?? null });
  });
  return out;
}

export function median(values) {
  const v = values.filter(x => x !== null && x !== undefined && !Number.isNaN(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

function emptyLearn() {
  const z = () => [[0, 0], [0, 0], [0, 0], [0, 0]]; // [weight, weighted sum of (observed - forecast)] per bucket
  return { low: { day: z(), night: z() }, mid: { day: z(), night: z() }, updatedAt: null };
}

// Fold one comparison into the running totals, fading older ones.
export function learnFrom(learn, band, isDay, forecastPct, diff, whenMs) {
  if (learn.updatedAt) {
    const hours = Math.max(0, (whenMs - learn.updatedAt) / 3600000);
    const k = Math.pow(0.5, hours / HALF_LIFE_HOURS);
    for (const b of ["low", "mid"]) for (const dn of ["day", "night"]) learn[b][dn].forEach(cell => { cell[0] *= k; cell[1] *= k; });
  }
  learn.updatedAt = Math.max(learn.updatedAt || 0, whenMs);
  const cell = learn[band][isDay ? "day" : "night"][bucketFor(forecastPct)];
  cell[0] += 1;
  cell[1] += diff;
}

// Forecast (median of the forecasters) for the hour nearest a time.
export function forecastAt(fc, whenMs) {
  if (!fc || !fc.start) return null;
  const i = Math.round((whenMs - Date.parse(fc.start)) / 3600000);
  if (i < 0 || i >= fc.low.length) return null;
  return { low: fc.low[i], mid: fc.mid[i], high: fc.high[i] };
}

// Process new reports for one airfield into its state.
export function processMetars(st, metars) {
  const fresh = metars
    .filter(r => r.obsTime && r.rawOb && r.obsTime * 1000 > (st.lastProcessed || 0))
    .sort((a, b) => a.obsTime - b.obsTime);
  fresh.forEach(r => {
    const when = r.obsTime * 1000;
    const obs = observedBands(r.rawOb, st.elevM ?? r.elev ?? 0);
    st.lastProcessed = when;
    if (!obs) return;
    const fc = forecastAt(st.forecast, when);
    const isDay = sunElevationDeg(new Date(when), st.lat, st.lon) > 0;
    if (fc) {
      if (fc.low !== null) learnFrom(st.learn, "low", isDay, fc.low, obs.low - fc.low, when);
      if (fc.mid !== null && obs.mid !== null) learnFrom(st.learn, "mid", isDay, fc.mid, obs.mid - fc.mid, when);
    }
    st.latest = { obsTime: when, low: obs.low, mid: obs.mid, fcLow: fc?.low ?? null, fcMid: fc?.mid ?? null, raw: r.rawOb };
  });
  if (st.latest && Date.now() - st.latest.obsTime > NOWCAST_MAX_AGE_MS * 6) st.latest = null; // long silent (airfield closed)
}

async function getJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": "Cloude weather app (github.com/allotmenteer67/Forecast4)" } });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res.json();
}

async function fetchForecasts(stations) {
  const list = stations.filter(s => s.lat !== undefined);
  if (!list.length) return;
  const params = new URLSearchParams({
    latitude: list.map(s => s.lat.toFixed(4)).join(","),
    longitude: list.map(s => s.lon.toFixed(4)).join(","),
    hourly: "cloud_cover_low,cloud_cover_mid,cloud_cover_high",
    models: MODELS.join(","),
    past_days: "1",
    forecast_days: "3",
    timezone: "GMT"
  });
  const data = await getJson(`https://api.open-meteo.com/v1/forecast?${params}`);
  const arr = Array.isArray(data) ? data : [data];
  arr.forEach((d, idx) => {
    const st = list[idx];
    if (!d?.hourly?.time) return;
    const band = key => d.hourly.time.map((_, i) => median(MODELS.map(m => d.hourly[`${key}_${m}`]?.[i] ?? (MODELS.length === 1 ? d.hourly[key]?.[i] : null))));
    const fc = { start: d.hourly.time[0] + ":00Z", low: band("cloud_cover_low"), mid: band("cloud_cover_mid"), high: band("cloud_cover_high") };
    if (!fc.low.some(v => v !== null)) {
      // Key names not as expected (Open-Meteo names each model's values
      // <variable>_<model>): say so loudly rather than learn nothing.
      console.error(`${st.icao}: no forecast cloud values found in Open-Meteo reply — keys: ${Object.keys(d.hourly).slice(0, 6).join(", ")}`);
      return;
    }
    st.forecast = fc;
    st.forecastFetchedAt = Date.now();
  });
}

async function main() {
  const state = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { stations: {} };
  state.stations ||= {};
  AIRFIELDS.forEach(([icao, coastal]) => {
    state.stations[icao] ||= { icao, coastal, learn: emptyLearn(), lastProcessed: 0 };
    state.stations[icao].coastal = coastal;
  });
  const ids = AIRFIELDS.map(a => a[0]);

  let metars = [], tafs = [];
  try { metars = await getJson(`https://aviationweather.gov/api/data/metar?ids=${ids.join(",")}&format=json&hours=3`); }
  catch (e) { console.error("METAR fetch failed:", e.message); }
  try { tafs = await getJson(`https://aviationweather.gov/api/data/taf?ids=${ids.join(",")}&format=json`); }
  catch (e) { console.error("TAF fetch failed:", e.message); }
  if (!Array.isArray(metars)) metars = [];
  if (!Array.isArray(tafs)) tafs = [];

  // Positions and heights from the reports themselves.
  [...metars, ...tafs].forEach(r => {
    const st = state.stations[r.icaoId];
    if (!st || r.lat === undefined) return;
    st.lat = r.lat; st.lon = r.lon;
    if (Number.isFinite(r.elev)) st.elevM = r.elev;
    if (r.name) st.name = String(r.name).split(",")[0].replace(/\)$/, "").replace(/\s+(Arpt|Airport|Intl|Int'l)$/i, "").trim();
  });

  const due = Object.values(state.stations).filter(s => s.lat !== undefined && (!s.forecastFetchedAt || Date.now() - s.forecastFetchedAt > FORECAST_REFETCH_MS));
  if (due.length) {
    try { await fetchForecasts(Object.values(state.stations)); }
    catch (e) { console.error("Forecast fetch failed:", e.message); }
  }

  const byStation = {};
  metars.forEach(r => (byStation[r.icaoId] ||= []).push(r));
  Object.entries(byStation).forEach(([icao, list]) => { if (state.stations[icao]) processMetars(state.stations[icao], list); });

  const tafBy = {};
  tafs.forEach(t => { if (t.mostRecent !== 0) tafBy[t.icaoId] = t; });
  Object.values(state.stations).forEach(st => {
    const t = tafBy[st.icao];
    st.taf = t ? tafConvectivePeriods(t) : [];
    st.tafIssued = t?.issueTime ?? null;
  });

  state.updated = new Date().toISOString();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(state));
  const counts = Object.values(state.stations).filter(s => s.latest).length;
  console.log(`Aviation cloud: ${metars.length} METARs, ${tafs.length} TAFs, ${counts} airfields with a current report.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
