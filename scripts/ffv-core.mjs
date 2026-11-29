// ---- FFV correction math, ported from app.js ----
//
// app.js's own FFV store lives in each phone's localStorage, built by
// replaying data/history.json or data/backfill/<areaCode>.json through
// applyHistoryFileToFFV / recordFFVSample. Both of those files are
// public, committed data — so the exact same replay can run here in
// Node, with no dependency on any one phone's browser storage.
//
// Kept in sync BY HAND with the matching constants/functions in app.js
// (FFV_MIN_SAMPLES, FFV_RATIO_CLAMP, FFV_OFFSET_CLAMP, FFV_EMA_ALPHA,
// isRatioCondition, applyCorrection, recordFFVSample, effectiveCloudCover)
// — same duplication convention collect-weather.mjs/precache-weather.mjs/
// backfill-weather.mjs already use for REAL_SOURCES, not a shortcut
// invented for this file. If any of those change in app.js, mirror the
// change here too.

export const FFV_MIN_SAMPLES = 3;
export const FFV_RATIO_CLAMP = [0.1, 5];
export const FFV_OFFSET_CLAMP = [-15, 15];
export const FFV_EMA_ALPHA = 2 / (30 + 1);
export const RATIO_FORECAST_FLOOR = { rain: 0.2, sunshine: 0.2, wind: 0.5, cloudLow: 1, cloudMid: 1, cloudHigh: 1, cloudTotal: 1 };

// Same set as app.js's REAL_DATA_CONDITIONS minus sunshine/pressure/soil/
// dew point — this module only ever needs to correct the conditions the
// weather feed actually uses (rain, wind, temperature, and the three
// cloud bands), but the functions below work for any condition name.
export function isRatioCondition(conditionName) {
  return !["temperature", "pressure", "soilTemperature", "dewPoint"].includes(conditionName);
}

export function applyCorrection(mean, ffv, conditionName) {
  if (!isRatioCondition(conditionName)) return mean + ffv;
  // Cloud is a percentage: a factor above 1 must not push it past 100.
  return conditionName.startsWith("cloud") ? Math.min(100, mean * ffv) : mean * ffv;
}

// Mirrors app.js learntConditionFor (29 Nov 2026): no past low/mid/high
// cloud forecasts exist to learn from, so each band uses total cloud's
// correction.
export function learntConditionFor(conditionName) {
  return conditionName === "cloudLow" || conditionName === "cloudMid" || conditionName === "cloudHigh"
    ? "cloudTotal"
    : conditionName;
}

function clampRatio(ratio) {
  return Math.min(FFV_RATIO_CLAMP[1], Math.max(FFV_RATIO_CLAMP[0], ratio));
}

function clampOffset(offset) {
  return Math.min(FFV_OFFSET_CLAMP[1], Math.max(FFV_OFFSET_CLAMP[0], offset));
}

// Simplified from app.js's own recordFFVSample — this only ever needs to
// learn the current correction (emaRatio/emaOffset/count), not also track
// accuracy/eligibility bookkeeping, which is a browser-only concern.
function recordSample(entry, conditionName, mean, actual) {
  // Mirrors app.js recordFFVSample (23 Nov 2026): ratio conditions learn
  // from recency-weighted running totals (forecast vs actual), not an
  // average of daily ratios, which ran 30-90% high for rain. A 0 forecast
  // is part of the total; the factor is held while the running forecast
  // total is below the floor.
  if (isRatioCondition(conditionName)) {
    entry.emaForecast = entry.emaForecast === undefined ? mean : FFV_EMA_ALPHA * mean + (1 - FFV_EMA_ALPHA) * entry.emaForecast;
    entry.emaActual = entry.emaActual === undefined ? actual : FFV_EMA_ALPHA * actual + (1 - FFV_EMA_ALPHA) * entry.emaActual;
    const floor = RATIO_FORECAST_FLOOR[conditionName] ?? 0.1;
    if (entry.emaForecast > floor) entry.emaRatio = clampRatio(entry.emaActual / entry.emaForecast);
  } else {
    const newOffset = clampOffset(actual - mean);
    entry.emaOffset = entry.count === 0 ? newOffset : FFV_EMA_ALPHA * newOffset + (1 - FFV_EMA_ALPHA) * entry.emaOffset;
  }
  entry.count += 1;
  return entry;
}

// meanFromHistoryDay, ported from app.js: the forecast a given source
// made `day` lead-days ahead of `date`, read back out of a history-
// shaped file's per-date, per-lead-day storage.
function meanFromHistoryDay(dayEntry, sourceId, day, conditionName) {
  const modelDay = dayEntry.models?.[sourceId]?.[day];
  if (!modelDay) return null;
  const v = modelDay[conditionName];
  return v === null || v === undefined ? null : v;
}

// Replays a history-shaped file — { areaCode, days: { <date>: { actual,
// models: { <sourceId>: { <1-7>: {...} } } } } }, the exact shape both
// data/history.json and data/backfill/<areaCode>.json already use — into
// an FFV store: { [conditionName]: { [sourceId]: { [day]: { emaRatio,
// emaOffset, count } } } }.
export function buildFFVStore(historyData, conditionNames, sourceIds) {
  const store = {};
  const days = historyData?.days || {};
  Object.keys(days).forEach(date => {
    const dayEntry = days[date];
    if (!dayEntry.actual) return;

    sourceIds.forEach(sourceId => {
      if (!dayEntry.models?.[sourceId]) return;

      conditionNames.forEach(conditionName => {
        const actual = dayEntry.actual[conditionName];
        if (actual === null || actual === undefined) return;

        for (let day = 1; day <= 7; day++) {
          const mean = meanFromHistoryDay(dayEntry, sourceId, day, conditionName);
          if (mean === null || mean === undefined) continue; // 0 is part of the running total
          store[conditionName] ??= {};
          store[conditionName][sourceId] ??= {};
          const entry = (store[conditionName][sourceId][day] ??= { emaRatio: 1, emaOffset: 0, count: 0 });
          recordSample(entry, conditionName, mean, actual);
        }
      });
    });
  });
  return store;
}

// Returns the learned FFV for this source/condition/day, or null if
// there isn't enough history yet to trust it — same FFV_MIN_SAMPLES gate
// app.js's own ffvFor uses.
export function ffvFor(store, sourceId, conditionName, day) {
  const learnt = learntConditionFor(conditionName);
  const entry = store[learnt]?.[sourceId]?.[day];
  if (!entry || entry.count < FFV_MIN_SAMPLES) return null;
  return isRatioCondition(learnt) ? entry.emaRatio : entry.emaOffset;
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Ported from app.js: a single "how overcast does this actually look"
// figure from the three real cloud bands. Low cloud blocks outgoing
// radiation and greys out the sky; high cirrus is thin enough that even
// a high percentage barely registers — max() rather than a plain
// average, so a thick low layer alone still reads as properly overcast
// even if mid/high are both clear.
export function effectiveCloudCover(low, mid, high) {
  return Math.max(low ?? 0, (mid ?? 0) * 0.7, (high ?? 0) * 0.4);
}
