// FILE PATH: api/tgrass.js
// (GitHub repo te ei path e file ta rakhbe: api/tgrass.js)
// ⭐ SPECIAL REWARD — Tgrass sponsor tasks (join a channel / open a bot) → 40-80 MM$.
//
// How Tgrass works (same as the Python example Tgrass gave):
//   POST https://tgrass.space/offers   header  Auth: <TGRASS_API_KEY>
//   • status "not_ok"  → the user still has tasks, answer carries  offers: [{ link, type }]
//   • status "ok"      → the user finished the tasks (this is what we pay for)
//
// This file talks to the app with ONE endpoint:   /api/tgrass
//   action "offers" → show the sponsor tasks (and remember that THIS user was shown tasks)
//   action "check"  → ask Tgrass again; if all done → pay a random reward between REWARD_MIN and REWARD_MAX
//
// 🔑 The Tgrass API key is NOT in the code (this GitHub repo is public). Put it on the VPS in /opt/tonedge/.env:
//        TGRASS_API_KEY=your-key-here
//
// 🛡 Free-reward protection (so nobody can farm MM$ with fake clicks):
//   1. A reward is paid ONLY if the user was shown real tasks first ("pending" record) and Tgrass now says "ok".
//   2. The check must come at least MIN_WAIT_SEC after the tasks were shown (instant "ok" = not paid).
//   3. One reward per pending record (atomic delete — a double tap can never pay twice).
//   4. Max DAILY_LIMIT rewards per user per Bangladesh day.
//   5. A user can call "check" only every CHECK_COOLDOWN_SEC seconds. Banned / locked users get nothing.
//
// Telegram language: the real language of the user comes from the signed initData (it cannot be faked by the app).
// Tgrass tasks only complete for Russian-language Telegram users, so the app shows a "switch Telegram to Russian" button
// (t.me/setlanguage/ru) when the language is not Russian. We never fake the language when talking to Tgrass.
import crypto from 'crypto';
import { getDb } from '../lib/mongodb.js';
import { verifyTelegramInit } from '../lib/auth.js';
import { bdTodayKey } from '../lib/dateUtils.js';
import { cyInc, cyMin } from '../lib/cycleStats.js';

// ===== EDIT HERE =====
const REWARD_MIN = 40;            // MM$ — every success pays a random whole number between REWARD_MIN and REWARD_MAX
const REWARD_MAX = 100;
const DAILY_LIMIT = 30;           // max special rewards per user per Bangladesh day
const MIN_WAIT_SEC = 8;           // check must come at least this long after the tasks were shown
const PENDING_TTL_MIN = 360;      // tasks shown more than 6 hours ago do not count any more (user must open the card again)
const CHECK_COOLDOWN_SEC = 3;     // one "check" every 3 seconds per user at most
const MAX_OFFERS = 10;            // show at most this many sponsor tasks
// =====================
const TGRASS_URL = 'https://tgrass.space/offers';

let idxDone = false;
async function ensureIdx(db) {   // pending records clean themselves after 1 day (MongoDB TTL index)
  if (idxDone) return;
  idxDone = true;
  try { await db.collection('tgrassPending').createIndex({ createdAt: 1 }, { expireAfterSeconds: 86400 }); }
  catch (e) { console.error('tgrassPending index:', e?.message || e); }
}

async function callTgrass(tgUser) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(TGRASS_URL, {
      method: 'POST',
      signal: ctl.signal,
      headers: { accept: 'application/json', 'Content-Type': 'application/json', Auth: process.env.TGRASS_API_KEY },
      body: JSON.stringify({
        tg_user_id: Number(tgUser.id),
        tg_login: tgUser.username || null,
        lang: tgUser.language_code || 'ru',
        is_premium: !!tgUser.is_premium,
      }),
    });
    let json = null;
    try { json = await r.json(); } catch { /* not json */ }
    return { status: r.status, json };
  } catch (e) {
    console.error('tgrass request failed:', e?.message || e);
    return { status: 0, json: null };
  } finally {
    clearTimeout(to);
  }
}

// Only plain https links, short text: the app puts these on buttons.
function cleanOffers(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const o of list) {
    if (!o || typeof o.link !== 'string' || !/^https?:\/\//i.test(o.link)) continue;
    out.push({
      link: o.link.slice(0, 300),
      type: o.type === 'channel' ? 'channel' : 'link',
      title: String(o.name || o.title || '').slice(0, 60),
    });
    if (out.length >= MAX_OFFERS) break;
  }
  return out;
}

const docOf = (r) => (r && r.value !== undefined ? r.value : r);   // works with both MongoDB driver result styles
const isRu = (tgUser) => String(tgUser.language_code || '').toLowerCase().split('-')[0] === 'ru';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const src = req.method === 'GET' ? (req.query || {}) : (req.body || {});
  const { telegramId, initData, action } = src;
  if (!telegramId) return res.status(400).json({ error: 'telegramId required' });

  const tgUser = verifyTelegramInit(typeof initData === 'string' ? initData : '');
  if (!tgUser || String(tgUser.id) !== String(telegramId)) return res.status(403).json({ error: 'Invalid Telegram session' });
  if (!process.env.TGRASS_API_KEY) return res.status(200).json({ success: false, error: 'not_configured' });

  try {
    const db = await getDb();
    await ensureIdx(db);
    const users = db.collection('users');
    const pending = db.collection('tgrassPending');
    const id = String(telegramId);

    const user = await users.findOne({ telegramId: id }, { projection: { isBanned: 1, accountLocked: 1, tgrass: 1 } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.isBanned) return res.status(403).json({ error: 'Account banned' });
    if (user.accountLocked) return res.status(403).json({ error: 'account_locked' });

    const today = bdTodayKey();
    const used = user.tgrass && user.tgrass.day === today ? (user.tgrass.count || 0) : 0;
    const meta = { rewardMin: REWARD_MIN, rewardMax: REWARD_MAX, limit: DAILY_LIMIT, used, ru: isRu(tgUser), lang: String(tgUser.language_code || '') };
    const now = Date.now();

    // ───────────────── action: offers (show the tasks) ─────────────────
    if (action === 'offers') {
      if (used >= DAILY_LIMIT) return res.status(200).json({ success: true, status: 'limit', ...meta });
      const t = await callTgrass(tgUser);
      if (t.status !== 200 || !t.json) return res.status(200).json({ success: false, error: 'tgrass_unavailable' });
      const offers = t.json.status === 'not_ok' ? cleanOffers(t.json.offers) : [];
      if (!offers.length) return res.status(200).json({ success: true, status: 'none', ...meta });
      // remember: this user was really shown tasks (an old record from long ago is replaced)
      await pending.deleteOne({ _id: id, createdAt: { $lt: new Date(now - PENDING_TTL_MIN * 60000) } });
      await pending.updateOne({ _id: id }, { $setOnInsert: { createdAt: new Date(now) }, $set: { offersAt: new Date(now), n: offers.length } }, { upsert: true });
      return res.status(200).json({ success: true, status: 'offers', offers, ...meta });
    }

    // ───────────────── action: check (verify + pay) ─────────────────
    if (action === 'check') {
      // 1 check per CHECK_COOLDOWN_SEC seconds (atomic stamp)
      const stamp = docOf(await users.findOneAndUpdate(
        { telegramId: id, $or: [{ tgrassCheckAt: { $exists: false } }, { tgrassCheckAt: { $lt: new Date(now - CHECK_COOLDOWN_SEC * 1000) } }] },
        { $set: { tgrassCheckAt: new Date(now) } }
      ));
      if (!stamp) return res.status(200).json({ success: false, error: 'too_fast', ...meta });
      if (used >= DAILY_LIMIT) return res.status(200).json({ success: false, error: 'limit', ...meta });

      const t = await callTgrass(tgUser);
      if (t.status !== 200 || !t.json) return res.status(200).json({ success: false, error: 'tgrass_unavailable', ...meta });
      const st = t.json.status;

      if (st === 'not_ok') {   // still tasks left (or not subscribed yet)
        return res.status(200).json({ success: false, error: 'not_completed', offers: cleanOffers(t.json.offers), ...meta });
      }
      if (st !== 'ok') return res.status(200).json({ success: false, error: 'tgrass_unavailable', ...meta });

      // Tgrass says "ok" → pay only if this user was shown tasks first, long enough ago. ONE reward per record.
      const taken = docOf(await pending.findOneAndDelete({
        _id: id,
        createdAt: { $lte: new Date(now - MIN_WAIT_SEC * 1000), $gte: new Date(now - PENDING_TTL_MIN * 60000) },
      }));
      if (!taken) {
        const exists = await pending.findOne({ _id: id }, { projection: { createdAt: 1 } });
        return res.status(200).json({ success: false, error: exists ? 'too_early' : 'no_tasks_shown', ...meta });
      }

      // new Bangladesh day → counter starts again
      await users.updateOne(
        { telegramId: id, $or: [{ tgrass: { $exists: false } }, { 'tgrass.day': { $ne: today } }] },
        { $set: { tgrass: { day: today, count: 0 } } }
      );
      const reward = crypto.randomInt(REWARD_MIN, REWARD_MAX + 1);   // whole number, REWARD_MIN … REWARD_MAX
      const updated = docOf(await users.findOneAndUpdate(
        { telegramId: id, isBanned: { $ne: true }, 'tgrass.day': today, 'tgrass.count': { $lt: DAILY_LIMIT } },
        { $inc: { egBalance: reward, 'tgrass.count': 1, ...cyInc('tgrass', reward) }, $min: cyMin() },
        { returnDocument: 'after' }
      ));
      if (!updated) return res.status(200).json({ success: false, error: 'limit', ...meta });
      return res.status(200).json({ success: true, reward, balance: updated.egBalance, ...meta, used: updated.tgrass.count });
    }

    return res.status(400).json({ error: 'Invalid action. Use: offers | check' });
  } catch (err) {
    console.error('tgrass.js error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
}
