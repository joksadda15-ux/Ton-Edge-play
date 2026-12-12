// FILE PATH: lib/settings.js
// Settings the ADMIN can change from the Telegram admin panel (⚙️ Settings) — no code edit, no restart.
// Saved in MongoDB (collection "settings", one document _id "app"). If nothing is saved yet, DEFAULTS below are used.
// Cached for 15 seconds, so a change reaches every user within ~15 seconds.
export const DEFAULTS = {
  egPerUsd: 50000,     // how many MM$ = $1
  feePercent: 10,      // withdraw fee (%)
  minWithdraw: 2000,   // minimum withdraw (MM$)
  farmClaims: 3,       // farm claims needed since the last withdrawal
  tasks: 10,           // tasks needed (lifetime). 0 = off
  ads: 1,              // AdsGram ads needed inside the last `adsHours` hours. 0 = off
  adsHours: 24,
  ref2: 2,             // hidden rule: total referrals needed for the 2nd 15,000 MM$-step ($0.30–$0.60 at default rate)
  ref3: 5,             // …and for the 3rd step
  farmRewards: [30, 50, 100, 200, 300, 500],   // MM$ per claim for Farm 1..6
  popupSec: 120,       // popup ads (AdsGram interstitial): 0 = off, anything else = on. Timing is fixed in index.html
  adCfg: {},           // per-ad overrides set in the admin panel (📺 Ad Rewards): { network: { reward, limit } }. Empty = the numbers written in api/ads.js
};

// field → [label, min, max, integer?]  (also used by the admin panel to validate what the admin types)
export const LIMITS = {
  egPerUsd: ['MM$ per $1', 1000, 10000000, true],
  feePercent: ['Withdraw fee %', 0, 90, false],
  minWithdraw: ['Minimum withdraw (MM$)', 1, 100000000, true],
  farmClaims: ['Farm claims required', 0, 100, true],
  tasks: ['Tasks required', 0, 1000, true],
  ads: ['AdsGram ads required', 0, 50, true],
  adsHours: ['Ads time window (hours)', 1, 720, true],
  popupSec: ['Popup ads (0 = off, 1 = on)', 0, 3600, true],
  ref2: ['Referrals needed (step 2)', 0, 1000, true],
  ref3: ['Referrals needed (step 3)', 0, 1000, true],
};
export const FARM_REWARD_LIMIT = [0, 100000000];

let cache = null, cacheAt = 0;

export function clean(raw) {
  const out = { ...DEFAULTS, farmRewards: [...DEFAULTS.farmRewards] };
  if (!raw || typeof raw !== 'object') return out;
  for (const k of Object.keys(LIMITS)) {
    const v = Number(raw[k]);
    const [, lo, hi, int] = LIMITS[k];
    if (Number.isFinite(v) && v >= lo && v <= hi) out[k] = int ? Math.floor(v) : v;
  }
  out.adCfg = {};
  if (raw.adCfg && typeof raw.adCfg === 'object') {
    for (const [net, v] of Object.entries(raw.adCfg)) {
      if (!/^[a-z0-9_]{3,40}$/.test(net) || !v || typeof v !== 'object') continue;
      const o = {};
      const rw = Number(v.reward), lm = Number(v.limit);
      if (Number.isFinite(rw) && rw >= 0 && rw <= 1000000) o.reward = Math.floor(rw);
      if (Number.isFinite(lm) && lm >= 0 && lm <= 1000) o.limit = Math.floor(lm);
      if (Object.keys(o).length) out.adCfg[net] = o;
    }
  }
  if (Array.isArray(raw.farmRewards)) {
    out.farmRewards = DEFAULTS.farmRewards.map((d, i) => {
      const v = Number(raw.farmRewards[i]);
      return Number.isFinite(v) && v >= FARM_REWARD_LIMIT[0] && v <= FARM_REWARD_LIMIT[1] ? Math.floor(v) : d;
    });
  }
  return out;
}

export async function getCfg(db) {
  if (cache && Date.now() - cacheAt < 15000) return cache;
  try {
    const doc = await db.collection('settings').findOne({ _id: 'app' });
    cache = clean(doc);
  } catch (e) {
    console.error('settings read failed, using last/default:', e?.message || e);
    cache = cache || clean(null);
  }
  cacheAt = Date.now();
  return cache;
}

// field = one of LIMITS keys, or 'farm1'..'farm6'. Returns { ok, error?, cfg? }
export async function setCfg(db, field, value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return { ok: false, error: 'Please send a number.' };
  let $set;
  const m = /^farm([1-6])$/.exec(field);
  const am = /^ad:([a-z0-9_]{3,40}):(reward|limit)$/.exec(field);
  if (am) {   // ad reward / daily limit, e.g. "ad:adsun_reward:reward"
    const max = am[2] === 'reward' ? 1000000 : 1000;
    if (v < 0 || v > max) return { ok: false, error: `Allowed: 0 to ${max}.` };
    $set = { [`adCfg.${am[1]}.${am[2]}`]: Math.floor(v) };
  } else if (m) {
    if (v < FARM_REWARD_LIMIT[0] || v > FARM_REWARD_LIMIT[1]) return { ok: false, error: 'Number out of range.' };
    $set = { [`farmRewards.${Number(m[1]) - 1}`]: Math.floor(v) };
    const cur = await db.collection('settings').findOne({ _id: 'app' }, { projection: { farmRewards: 1 } });
    if (!cur || !Array.isArray(cur.farmRewards)) $set = { farmRewards: DEFAULTS.farmRewards.map((d, i) => (i === Number(m[1]) - 1 ? Math.floor(v) : d)) };
  } else if (LIMITS[field]) {
    const [label, lo, hi, int] = LIMITS[field];
    if (v < lo || v > hi) return { ok: false, error: `${label}: allowed ${lo} to ${hi}.` };
    $set = { [field]: int ? Math.floor(v) : v };
  } else return { ok: false, error: 'Unknown setting.' };
  await db.collection('settings').updateOne({ _id: 'app' }, { $set }, { upsert: true });
  cache = null;
  return { ok: true, cfg: await getCfg(db) };
}

// ── 🖼 Popup poster (made in the admin panel → "🖼 Popup Poster") ─────────────
// One active poster: { pid, fileId, btnText, btnUrl, maxViews }. Stored in settings document _id "poster".
let pCache, pAt = 0;
export async function getPoster(db) {
  if (pCache !== undefined && Date.now() - pAt < 15000) return pCache;
  try { pCache = (await db.collection('settings').findOne({ _id: 'poster' })) || null; }
  catch (e) { console.error('poster read failed:', e?.message || e); if (pCache === undefined) pCache = null; }
  pAt = Date.now();
  return pCache;
}
export async function savePoster(db, doc) {
  await db.collection('settings').updateOne({ _id: 'poster' }, { $set: { ...doc, createdAt: new Date() } }, { upsert: true });
  pCache = undefined;
}
export async function deletePoster(db) {
  await db.collection('settings').deleteOne({ _id: 'poster' });
  pCache = undefined;
}
