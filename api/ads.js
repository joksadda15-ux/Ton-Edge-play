// FILE PATH: api/ads.js
// (GitHub repo te ei path e file ta rakhbe: api/ads.js)

import { cyInc, cyMin } from '../lib/cycleStats.js';
import { getDb } from '../lib/mongodb.js';
import { verifyTelegramInit } from '../lib/auth.js';
import { bdTodayKey } from '../lib/dateUtils.js';
import crypto from 'crypto';
import { refCheck } from '../lib/refReward.js';
import { detectBotPattern, lockForBotPattern, AD_CLAIM_HISTORY_KEEP } from '../lib/botGuard.js';
import { trapHit, decoyFieldsIn } from '../lib/traps.js';
import { humanNeeded } from '../lib/humanCheck.js';
import { AD_SAFETY_DAYS } from '../lib/adCleanup.js';
import { getCfg } from '../lib/settings.js';

// Anti-cheat (ported from NEWTUBE): the app must call action:'start' when an ad is tapped; the server signs
// the start time. A claim is only paid if the signed token is genuine, one-time, fresh, and the ad was on screen long enough.
const MIN_WATCH_SECONDS = 10;     // min ad on-screen time
const VIEW_TOLERANCE_SECONDS = 1.5;
const COOLDOWN_SECONDS = 10;      // min gap between two claims
const TOKEN_MAX_AGE_SECONDS = 300;
const signStart = (tgId, network, t) =>
  crypto.createHmac('sha256', crypto.createHash('sha256').update('adtoken:' + process.env.BOT_TOKEN).digest()).update(`${tgId}:${network}:${t}`).digest('hex');

// Play → Ad Tasks. Each network has its own daily watch limit and MM$
// reward per ad (50,000 MM$ = $1). Counters reset every day at Bangladesh midnight (bdTodayKey).
export const AD_NETWORKS = {   // reward / limit written here are the defaults; the admin panel (📺 Ad Rewards) can override them live
  gigapub:       { label: 'GigaPub Ads',        limit: 5,  reward: 10 },
  adsgram_init:  { label: 'AdsGram Ads',        limit: 5,  reward: 10 },

  // ===== Tasks → Daily ads (EDIT HERE: limit = times per day, reward = MM$ per ad) =====
  // Adsgram Task block (task-56002): user completes an Adsgram task, no video view time needed.
  daily_adsgram_task: { label: 'Adsgram Task', limit: 10, reward: 40, minWatch: 3, noView: true, tokenMaxAge: 1800, s2s: true },
  // GigaPub rewarded ad
  daily_gigapub:      { label: 'GigaPub Ad',   limit: 10, reward: 20 },
  // Adsgram rewarded video (block id 37275)
  daily_adsgram:      { label: 'Adsgram Ad',   limit: 10, reward: 20, s2s: true },
  // ===== ADSUN (adsun.io) — block ids come from the Adsun dashboard =====
  // Watch Ads  (Reward block 50479):       15 per day, 20 MM$ each. Adsun's server confirms it (S2S) before we pay.
  adsun_reward: { label: 'Watch Ads',          limit: 15, reward: 20, minWatch: 5, noView: true, tokenMaxAge: 1800, s2s: true },
  // Claim Spacial Task (Task block 50480): 30 per day, 30 MM$ each. Adsun's server confirms it (S2S) before we pay.
  adsun_task:   { label: 'Claim Spacial Task', limit: 30, reward: 30, minWatch: 3, noView: true, tokenMaxAge: 1800, s2s: true },
  // Watch ads  (Interstitial block 50481): 10 per day, 10 MM$ each. Interstitial blocks have no reward callback, so by default
  //   this one is only checked in the app (token + minimum time). If your Adsun interstitial block has a "Reward URL" field, paste the
  //   same URL there and add  ADSUN_INIT_S2S=1  to /opt/tonedge/.env  → then it is confirmed by Adsun's server too.
  adsun_init:   { label: 'Watch ads',          limit: 10, reward: 10, minWatch: 4, noView: true, tokenMaxAge: 900, s2s: process.env.ADSUN_INIT_S2S === '1' },
  // =====================================================================================
};
// reward / daily limit = admin-panel override if one was set, otherwise the numbers above
const effCfg = (network, C) => {
  const base = AD_NETWORKS[network];
  if (!base) return base;
  const o = (C && C.adCfg && C.adCfg[network]) || {};
  return { ...base, ...(o.reward != null ? { reward: o.reward } : {}), ...(o.limit != null ? { limit: o.limit } : {}) };
};
// Adsun block id → our network name (used by the Adsun reward callback)
const ADSUN_BLOCKS = { '50479': 'adsun_reward', '50480': 'adsun_task', '50481': 'adsun_init' };


// ===== ADSGRAM S2S (server-to-server reward confirmation) =====
// Adsgram calls  GET /api/ads?s2s=1&network=<network>&userid=[userId]&secret=<ADSGRAM_S2S_SECRET>  after a user finishes an ad.
// We store one "credit". The app can only be paid for an Adsgram ad when a fresh credit from Adsgram exists for that user.
// Env (Render):  ADSGRAM_S2S_SECRET = any long random text (also written inside the Reward URL in the Adsgram dashboard)
//                ADSGRAM_S2S_OFF    = optional, comma list of networks to NOT enforce, e.g. daily_adsgram_task
const safeEq = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
const s2sEnforced = (network, cfg) =>
  !!(cfg.s2s && process.env.ADSGRAM_S2S_SECRET &&
     !String(process.env.ADSGRAM_S2S_OFF || '').split(',').map(v => v.trim()).includes(network));
let s2sIndexDone = false;
async function handleS2S(req, res) {
  const secret = process.env.ADSGRAM_S2S_SECRET;
  if (!secret) return res.status(503).json({ error: 's2s_not_configured' });
  if (!safeEq(req.query.secret || '', secret)) return res.status(403).json({ error: 'forbidden' });
  // Adsun calls:  /api/ads?s2s=1&provider=adsun&secret=...&userid=[userId]&block=[blockId]   (the network is found from the block id)
  const network = req.query.provider === 'adsun'
    ? (ADSUN_BLOCKS[String(req.query.block || req.query.blockId || '').replace(/\D/g, '')] || '')
    : String(req.query.network || '');
  const cfg = AD_NETWORKS[network];
  if (!cfg || !cfg.s2s) return res.status(400).json({ error: 'invalid_network' });
  const userid = String(req.query.userid || req.query.user || '');
  if (!/^\d{3,15}$/.test(userid)) return res.status(400).json({ error: 'invalid_userid' });
  const db = await getDb();
  const col = db.collection('adsgramS2S');
  if (!s2sIndexDone) { s2sIndexDone = true; col.createIndex({ at: 1 }, { expireAfterSeconds: 86400 }).catch(() => {}); } // credits auto-delete after 1 day
  const open = await col.countDocuments({ telegramId: userid, network, used: false });
  if (open >= 20) return res.status(200).json({ ok: true, ignored: true });
  await col.insertOne({ telegramId: userid, network, used: false, at: new Date() });
  return res.status(200).json({ ok: true });
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();

  if (req.method === 'GET' && req.query?.s2s) {
    try { return await handleS2S(req, res); }
    catch (err) { console.error('ads s2s error:', err); return res.status(500).json({ error: 'Server error' }); }
  }

  const telegramId = req.query?.telegramId || req.body?.telegramId;
  const initData   = req.query?.initData   || req.body?.initData || '';

  if (!telegramId) return res.status(400).json({ error: 'telegramId required' });

  const tgUser = verifyTelegramInit(initData);
  if (!tgUser || String(tgUser.id) !== String(telegramId)) {
    return res.status(403).json({ error: 'Invalid Telegram session' });
  }

  const tgId = String(telegramId);
  const today = bdTodayKey();

  try {
    const db = await getDb();
    const users = db.collection('users');
    const user = await users.findOne({ telegramId: tgId });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.isBanned) return res.status(403).json({ error: 'Account banned' });

    if (req.method === 'GET') {
      const watchedToday = user.adTasks?.[today] || {};
      const C0 = await getCfg(db);
      const status = Object.keys(AD_NETWORKS).map((key) => { const cfg = effCfg(key, C0); return {
        network: key,
        label: cfg.label,
        reward: cfg.reward,
        limit: cfg.limit,
        watched: watchedToday[key] || 0,
      }; });
      return res.status(200).json({ success: true, networks: status });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const { network, action, startTime, signature, viewMs } = req.body;
    const decoys = decoyFieldsIn(req.body); // 🪤 the app never sends a reward / amount field with an ad
    if (decoys.length) { await trapHit(db, tgId, 'tampered_request', `ads: ${decoys.join(',')}`); return res.status(400).json({ error: 'Bad request' }); }
    const cfg = effCfg(network, await getCfg(db));
    if (!cfg) { await trapHit(db, tgId, 'bad_ad_network', String(network).slice(0, 40)); return res.status(400).json({ error: 'Invalid network' }); }
    if (user.accountLocked) return res.status(403).json({ error: 'account_locked' });
    if (humanNeeded(user, 'claim')) return res.status(403).json({ error: 'human_check_required' }); // 🧑 bot fighter

    // step 1: tap -> server issues a signed start token
    if (action === 'start') {
      const t = Date.now();
      return res.status(200).json({ success: true, startTime: t, signature: signStart(tgId, network, t) });
    }

    // step 2: claim -> verify token, timing, cooldown, bot pattern
    if (!startTime || !signature) return res.status(400).json({ error: 'missing_ad_token' });
    const startNum = Number(startTime);
    if (signStart(tgId, network, startNum) !== signature) return res.status(400).json({ error: 'invalid_ad_token' });
    const elapsed = (Date.now() - startNum) / 1000;
    if (!(elapsed >= 0)) return res.status(400).json({ error: 'invalid_ad_token' });
    const maxAge = cfg.tokenMaxAge || TOKEN_MAX_AGE_SECONDS;
    const minWatch = cfg.minWatch || MIN_WATCH_SECONDS;
    if (elapsed > maxAge) return res.status(400).json({ error: 'ad_token_expired' });
    if (elapsed < minWatch) return res.status(400).json({ error: 'watch_time_too_short' });
    const view = Number(viewMs) / 1000;
    if (!cfg.noView) {
      if (!Number.isFinite(view) || view < MIN_WATCH_SECONDS) return res.status(400).json({ error: 'watch_time_too_short' });
      if (view > elapsed + VIEW_TOLERANCE_SECONDS) return res.status(400).json({ error: 'invalid_view_time' });
    }
    if (user.lastAdClaimAt && Date.now() - new Date(user.lastAdClaimAt).getTime() < COOLDOWN_SECONDS * 1000)
      return res.status(400).json({ error: 'ad_cooldown' });

    const sample = { s: startNum, c: Date.now(), w: Math.round(elapsed * 10) / 10, v: Math.round((cfg.noView ? elapsed : view) * 10) / 10 };
    if (!cfg.noView) {
      const hit = detectBotPattern([...(user.recentAdClaims || []), sample]);
      if (hit) {
        const lk = await lockForBotPattern(db, tgId, hit, `Network: ${network}`, [...(user.recentAdClaims || []), sample]);
        if (lk === true) return res.status(403).json({ error: 'account_locked' });
        if (lk === 'human') return res.status(403).json({ error: 'human_check_required' });
      }
    }

    // Adsgram S2S: only pay when Adsgram's own server confirmed this ad (credit created by handleS2S). Reserve it atomically.
    let credit = null;
    if (s2sEnforced(network, cfg)) {
      const r = await db.collection('adsgramS2S').findOneAndUpdate(
        { telegramId: tgId, network, used: false, at: { $gte: new Date(startNum - 3000) } },
        { $set: { used: true, usedAt: new Date() } },
        { sort: { at: 1 } }
      );
      credit = r?.value || r;
      if (!credit || !credit._id) return res.status(409).json({ error: 's2s_pending' }); // callback not here yet — app retries
    }
    const releaseCredit = () => credit ? db.collection('adsgramS2S').updateOne({ _id: credit._id }, { $set: { used: false } }).catch(() => {}) : null;

    const path = `adTasks.${today}.${network}`;

    // Atomic: only succeeds if today's count for this network is still
    // under the daily limit at the moment of the update.
    const result = await users.findOneAndUpdate(
      {
        telegramId: tgId,
        $and: [
          { $or: [{ [path]: { $exists: false } }, { [path]: { $lt: cfg.limit } }] },
          { $or: [{ lastAdStartUsed: { $exists: false } }, { lastAdStartUsed: { $lt: startNum } }] }, // token is one-time
        ],
      },
      {
        $inc: { egBalance: cfg.reward, [path]: 1, totalAdsWatched: 1, ...(network === 'daily_adsgram_task' ? { adsgramTaskTotal: 1 } : {}), ...cyInc(network, cfg.reward) },
        $min: cyMin(), // cycle report counters (lib/cycleStats.js)
        $set: { lastAdClaimAt: new Date(), lastAdStartUsed: startNum },
        // $push: ad history for the bot guard + AdsGram claim times (the withdraw requirement "5 AdsGram ads in the last 24h")
        ...((!cfg.noView || /adsgram/.test(network)) ? { $push: {
          ...(cfg.noView ? {} : { recentAdClaims: { $each: [sample], $slice: -AD_CLAIM_HISTORY_KEEP } }),
          ...(/adsgram/.test(network) ? { adsgramClaimTimes: { $each: [Date.now()], $slice: -30 } } : {}),
        } } : {}),
      },
      { returnDocument: 'after' }
    );
    const updated = result?.value || result;
    if (!updated) {
      await releaseCredit();
      return res.status(400).json({ error: `Daily limit reached for ${cfg.label}` });
    }
    const watched = updated.adTasks?.[today]?.[network] || 0;

    // Prune adTasks day-keys older than 30 days — once a day's counters are
    // read here, nothing ever looks at them again, so left alone this
    // object grows by one key per day forever. Cheap: only writes when
    // there's actually something stale (string comparison works because
    // the keys are YYYY-MM-DD, which sorts lexically like a real date).
    const cutoffKey = new Date(Date.now() - AD_SAFETY_DAYS * 86400000).toISOString().slice(0, 10);
    const staleKeys = Object.keys(updated.adTasks || {}).filter(k => k < cutoffKey);
    if (staleKeys.length) {
      const unset = {};
      for (const k of staleKeys) unset[`adTasks.${k}`] = '';
      await users.updateOne({ telegramId: tgId }, { $unset: unset });
    }

    if (network === 'daily_adsgram_task') await refCheck(db, updated); // referral milestone: friend finished 10 Adsgram tasks
    return res.status(200).json({ success: true, reward: cfg.reward, watched, limit: cfg.limit });
  } catch (err) {
    console.error('ads.js error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
        }
