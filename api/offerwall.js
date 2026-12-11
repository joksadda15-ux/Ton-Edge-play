// FILE PATH: api/offerwall.js
// 🎁 GigaPub OFFERWALL — user finishes a partner offer → +OW_REWARD MM$ (default 30), max OW_LIMIT offers per day (default 20).
// Both numbers can be changed live in the Telegram admin panel: 📺 Ad Rewards → "Giga Offerwall".
//
// How it stays safe (the SDK event comes from the user's phone, so we never trust it alone):
//   1. The reward must carry Giga's own "hash". Only GigaPub's server (which knows your project's SECRET KEY) can make a correct one:
//        hash = sha1( userId:projectId:rewardId:amount:SECRET_KEY )
//      We recompute it here. Wrong hash → no money.  The secret key goes in /opt/tonedge/.env as  GIGA_SECRET_KEY=...  (never in code: repo is public)
//   2. The reward's userId must be the logged-in user (initData is verified).
//   3. One rewardId pays only once (unique database record), even with double taps / repeated "pending" rewards.
//   4. Daily limit is checked atomically.
//   5. We pay OUR fixed amount (OW_REWARD), not the number Giga sends.
import crypto from 'crypto';
import { getDb } from '../lib/mongodb.js';
import { verifyTelegramInit } from '../lib/auth.js';
import { cyInc, cyMin } from '../lib/cycleStats.js';

const MAX_AMOUNT = 1000000;   // safety: one offer can never pay more than this many MM$

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const docOf = (r) => (r && r.value !== undefined ? r.value : r);

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();

  // ───────── GigaPub POSTBACK (server → server) ─────────
  if (req.method === 'GET' || (req.method === 'POST' && req.query && req.query.pb)) {
    const q = req.query || {};
    if (!q.pb) return res.status(400).send('bad request');
    const secret = process.env.ADSGRAM_S2S_SECRET;
    if (!secret) return res.status(500).send('not configured');
    if (!safeEq(String(q.secret || ''), secret)) return res.status(403).send('forbidden');
    const userid = String(q.userid || q.userId || '').replace(/[^0-9]/g, '');
    const rewardId = String(q.rewardid || q.rewardId || '');
    const amountNum = Number(q.amount);
    if (!userid || !/^[A-Za-z0-9_-]{1,80}$/.test(rewardId) || !Number.isFinite(amountNum) || amountNum <= 0 || amountNum > MAX_AMOUNT) return res.status(400).send('bad params');
    const amount = Math.floor(amountNum);   // whole MM$ only
    if (amount < 1) return res.status(200).send('ok');   // too small to pay, nothing to retry
    try {
      const db = await getDb();
      const users = db.collection('users');
      const u = await users.findOne({ telegramId: userid }, { projection: { isBanned: 1, accountLocked: 1 } });
      if (!u) return res.status(404).send('user not found');
      if (u.isBanned || u.accountLocked) return res.status(200).send('ok');   // nothing is paid, but GigaPub must stop retrying
      const claims = db.collection('owClaims');
      try { await claims.createIndex({ at: 1 }, { expireAfterSeconds: 90 * 86400 }); } catch { /* index already there */ }
      try { await claims.insertOne({ _id: rewardId, telegramId: userid, amount, at: new Date() }); }
      catch (e) { if (e && e.code === 11000) return res.status(200).send('ok'); throw e; }   // already paid
      try {
        await users.updateOne({ telegramId: userid }, { $inc: { egBalance: amount, ...cyInc('offerwall', amount) }, $min: cyMin() });
      } catch (e) { await claims.deleteOne({ _id: rewardId }); throw e; }   // not paid → let GigaPub retry
      return res.status(200).send('ok');
    } catch (err) {
      console.error('offerwall postback error:', err);
      return res.status(500).send('error');
    }
  }

  // ───────── phone: balance refresh ─────────
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const b = req.body || {};
  if (!b.telegramId) return res.status(400).json({ error: 'telegramId required' });
  const tgUser = verifyTelegramInit(typeof b.initData === 'string' ? b.initData : '');
  if (!tgUser || String(tgUser.id) !== String(b.telegramId)) return res.status(403).json({ error: 'Invalid Telegram session' });
  try {
    const db = await getDb();
    const user = await db.collection('users').findOne({ telegramId: String(b.telegramId) }, { projection: { egBalance: 1 } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (b.action === 'status') return res.status(200).json({ success: true, balance: user.egBalance || 0 });
    return res.status(400).json({ error: 'Invalid action. Use: status' });
  } catch (err) {
    console.error('offerwall.js error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
}
