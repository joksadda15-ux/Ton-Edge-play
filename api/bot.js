// FILE PATH: api/bot.js
// (GitHub repo te ei path e file ta rakhbe: api/bot.js)

import { getDb } from '../lib/mongodb.js';
import { handleSignupCallback } from '../lib/signupBursts.js';
import { handleFraudCallback } from '../lib/fraudScans.js';
import { handleDbHealthCallback } from '../lib/dbHealth.js';
import { markBanned, markUnbanned } from '../lib/banRegistry.js';
import { ObjectId } from 'mongodb';
import { GEN1_PCT } from '../lib/refReward.js';
import { wdNo, nextWithdrawSerial } from '../lib/wdSerial.js';
import { buildCycleReport, renderCycleShort, renderCycleFull, makeCycleSnapshot, renderCycleSnapshotLine, fmtBDDate, fmtBDDateTime, cyInc, cyMin } from '../lib/cycleStats.js';
import { bdTodayKey } from '../lib/dateUtils.js';
import { AD_NETWORKS as AD_BASE } from './ads.js';
const AD_NETWORKS = { ...AD_BASE };   // (GigaPub offerwall pays whatever GigaPub says, so it is not listed here)
import { getCfg, setCfg, LIMITS, getPoster, savePoster, deletePoster } from '../lib/settings.js';
import { loadWdInfo, renderWdInfo, fmtBDFull } from '../lib/wdInfo.js';
const escH = (v) => String(v ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const ADMIN_ID = process.env.ADMIN_ID;
const BOT_TOKEN = process.env.BOT_TOKEN;
const MINI_APP_URL = 'http://t.me/TonEdge_play_bot/playearn';
// 📢 Every promo code made in the admin panel is also posted here automatically (the bot must be an ADMIN of this channel with "Post messages").
const PROMO_CHANNEL = process.env.PROMO_CHANNEL || '@Zero_Team_reedem';
const APP_URL = 'https://ton-edge-play.vercel.app';
// Every approved withdrawal is posted here as a payment proof. The bot must be an ADMIN of this channel (can post messages).
const USDT_MASTER = process.env.TON_USDT_MASTER || 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const tonkeeperPayUrl = (addr, usd) => `https://app.tonkeeper.com/transfer/${encodeURIComponent(addr)}?jetton=${USDT_MASTER}&amount=${Math.round(Number(usd) * 1e6)}`;
// Full details for the ADMIN (name, ID, amount, full wallet address). Only ever sent to the admin chat, never to the channel.
function wdBlock(w, u) {
  const nm = `${escH(u?.firstName || 'User')}${u?.username ? ' (@' + escH(u.username) + ')' : ''}`;
  return `${w.serial ? `🔢 <b>Withdraw ${wdNo(w)}</b>\n` : ''}👤 <b>${nm}</b> · ID <code>${w.telegramId}</code>\n💰 ${w.egAmount} MM$ → <b>$${Number(w.usdtAmount || 0).toFixed(4)} USDT</b>\n📤 ${escH(w.method)}\n📍 <code>${escH(w.address)}</code>`;
}
const PROOF_CHANNEL = process.env.PROOF_CHANNEL || '@gramedge_farm';
async function postPaymentProof(w, tgUser, txLink) {
  try {
    const name = escH(tgUser?.firstName || tgUser?.username || 'User');
    // no transaction hash (paid by hand): show the receiving wallet on Tonviewer instead
    const link = txLink || `https://tonviewer.com/${encodeURIComponent(String(w.address || '').trim())}`;
    const botName = (MINI_APP_URL.match(/t\.me\/([^/?]+)/) || [])[1] || 'TonEdge_play_bot';
    const text =
      `🎉 <b>New payout paid ${wdNo(w)}</b> 🎉\n\n` +
      `👤 <b>User:</b> ${name}\n` +
      `💰 <b>Amount:</b> ${Number(w.egAmount).toLocaleString('en')} MM$ (${Number(w.usdtAmount).toFixed(4)} USDT)\n` +
      `💳 <b>Wallet address:</b>\n<code>${escH(w.address)}</code>\n` +
      `🔗 <b>Transaction id:</b> <a href="${escH(link)}">View Transaction</a>\n\n` +
      `BOT ---> @${botName}`;
    // link_preview_options shows the Tonviewer card (amount, from → to, Success) under the post
    await send(PROOF_CHANNEL, text, {
      link_preview_options: { url: link, prefer_large_media: true },
      reply_markup: { inline_keyboard: [[{ text: `🚀 Open @${botName}`, url: MINI_APP_URL }]] },
    });
  } catch (e) { console.error('payment proof post failed:', e); }
}
const START_PHOTO = 'https://i.postimg.cc/7Yvq0Mvk/file-000000003a68720caa1783ce4ae59cb7.png';

import { checkBotAdmin } from '../lib/tg.js';
const CAT_LABEL = { exclusive: '⭐ Exclusive', daily: '📅 Daily', partner: '🤝 Partner' };
const TASK_BOT = '@TonEdge_play_bot';

// Multi-step state storage
const state = {};

// ── Telegram helpers ────────────────────────────────────────────
async function tgApi(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

const send = (chatId, text, extra = {}) =>
  tgApi('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', ...extra });

const sendPhoto = (chatId, photo, caption, extra = {}) =>
  tgApi('sendPhoto', { chat_id: chatId, photo, caption, parse_mode: 'HTML', ...extra });

const edit = (chatId, msgId, text, extra = {}) =>
  tgApi('editMessageText', { chat_id: chatId, message_id: msgId, text, parse_mode: 'HTML', ...extra });

const answer = (id, text = '') =>
  tgApi('answerCallbackQuery', { callback_query_id: id, text });

async function runBroadcast(chatId, usersCol, text, replyMarkup, opts = {}) {
  const filter = { isBanned: { $ne: true }, botBlocked: { $ne: true } };
  const total = await usersCol.countDocuments(filter);
  // a cursor hands over users in small batches, so memory stays tiny however many users there are
  const all = usersCol.find(filter, { projection: { telegramId: 1 } }).batchSize(200);
  let sent = 0, failed = 0;
  await send(chatId, `📢 Broadcasting to <b>${total}</b> users...`);
  const extra = replyMarkup ? { reply_markup: replyMarkup } : {};
  const body = opts.raw ? text : `📢 <b>Gram Edge Farm Update</b>\n\n${text}`;
  for await (const u of all) {
    let r = await send(u.telegramId, body, extra).catch(() => ({ ok: false }));
    if (!r.ok && r.error_code === 429) { await new Promise(x => setTimeout(x, ((r.parameters?.retry_after || 3) + 1) * 1000)); r = await send(u.telegramId, body, extra).catch(() => ({ ok: false })); }
    if (r.ok) sent++;
    else { failed++; if (r.error_code === 403) await usersCol.updateOne({ telegramId: u.telegramId }, { $set: { botBlocked: true } }); }
    await new Promise(x => setTimeout(x, 50));
  }
  await send(chatId, `✅ Done! Sent: <b>${sent}</b> | Failed: <b>${failed}</b>`, { reply_markup: adminKb });
}


// ── Admin list pagination ───────────────────────────────────────
// callback_data = "a_xxx" (first page) or "a_xxx:<cursor>" (next page). Cursor = last _id (queues) or page number (rankings).
const ADM_PAGE = 5;
const cbIs = (data, key) => data === key || data.startsWith(key + ':');
const cbCur = (data) => { const i = data.indexOf(':'); return i < 0 ? '' : data.slice(i + 1); };
const idCursor = (c) => (/^[a-f0-9]{24}$/.test(c) ? new ObjectId(c) : null);
function pageKb(key, nextCursor, firstLabel) {
  const row = [];
  if (nextCursor) row.push({ text: 'Next ▶️', callback_data: `${key}:${nextCursor}` });
  if (firstLabel) row.push({ text: '⏮ First page', callback_data: key });
  return { inline_keyboard: [...(row.length ? [row] : []), [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] };
}

// ── Admin keyboard ──────────────────────────────────────────────
const adminKb = {
  inline_keyboard: [
    [{ text: '📊 Dashboard',     callback_data: 'a_stats'       }, { text: '💸 Withdrawals',   callback_data: 'a_pending'     }],
    [{ text: '👤 User Lookup',   callback_data: 'a_user'        }, { text: '🏆 Top Referrers', callback_data: 'a_toprefer'   }],
    [{ text: '📅 Weekly Refer',  callback_data: 'a_weekly'      }, { text: '📋 Add Task',      callback_data: 'a_addtask'    }],
    [{ text: '📝 Task List',     callback_data: 'a_tasklist'    }, { text: '🎟 Add Promo',     callback_data: 'a_addpromo'   }],
    [{ text: '📢 Broadcast',     callback_data: 'a_broadcast'   }, { text: '🕐 Pending Review', callback_data: 'a_review' }],
    [{ text: '🆕 Signup Bursts', callback_data: 'a_signups'     }, { text: '💳 Payout Wallet', callback_data: 'a_payout' }],
    [{ text: '🧾 Manual Approvals (check unpaid)', callback_data: 'a_manual' }],
    [{ text: '🕵️ Fraud Scans', callback_data: 'a_fraud' }, { text: '🗄 Database Health', callback_data: 'a_dbh' }],
    [{ text: '💰 Send MM$',       callback_data: 'a_sendeg'      }, { text: '👥 All Users',     callback_data: 'a_allusers_0' }],
    [{ text: '⚙️ Settings (withdraw / farms)', callback_data: 'a_cfg' }, { text: '🖼 Popup Poster', callback_data: 'a_poster' }],
    [{ text: '📺 Ad Rewards (Adsun / Adsgram / GigaPub)', callback_data: 'a_adcfg' }],
  ]
};


// ⚙️ Settings screen (withdraw rules, MM$ per $1, farm rewards). Saved in MongoDB, live within ~15 seconds. See lib/settings.js.
const CFG_BTNS = [
  ['egPerUsd', '💱 MM$ per $1'], ['feePercent', '✂️ Fee %'], ['minWithdraw', '⬇️ Minimum withdraw'],
  ['farmClaims', '🌱 Farm claims'], ['tasks', '📋 Tasks'], ['ads', '📺 AdsGram ads'],
  ['adsHours', '⏱ Ads window (h)'], ['popupSec', '📣 Popup ad (sec)'], ['ref2', '👥 Refer: step 2'], ['ref3', '👥 Refer: step 3'],
];
function cfgScreen(C) {
  const usd = (mm) => (mm / C.egPerUsd).toFixed(4);
  const text =
    `⚙️ <b>Settings</b> (live in ~15 seconds)\n\n` +
    `<b>💸 Withdraw</b>\n` +
    `💱 1 $ = <b>${C.egPerUsd.toLocaleString()} MM$</b>\n` +
    `✂️ Fee: <b>${C.feePercent}%</b>\n` +
    `⬇️ Minimum: <b>${C.minWithdraw.toLocaleString()} MM$</b> (= $${usd(C.minWithdraw)})\n` +
    `🌱 Farm claims needed (since last withdraw): <b>${C.farmClaims}</b>\n` +
    `📋 Tasks needed (all time): <b>${C.tasks}</b>${C.tasks ? '' : ' (off)'}\n` +
    `📺 AdsGram ads needed: <b>${C.ads}</b>${C.ads ? '' : ' (off)'} in last <b>${C.adsHours}h</b>\n\n` +
    `📣 Popup ad (AdsGram) every: <b>${C.popupSec ? C.popupSec + ' sec' : 'OFF'}</b>\n\n` +
    `<b>👥 Hidden refer rule</b> (every $0.30 of total withdraw = 1 step)\n` +
    `Step 1 ($0–0.30): 0 · Step 2 ($0.30–0.60): <b>${C.ref2}</b> · Step 3 ($0.60–0.90): <b>${C.ref3}</b> · after that +3 each step\n\n` +
    `<b>🌾 Farm reward per claim</b>\n` +
    C.farmRewards.map((r, i) => `Farm ${i + 1}: <b>${r.toLocaleString()} MM$</b>`).join(' · ') + `\n\nTap a button, then send the new number.`;
  const kb = [];
  for (let i = 0; i < CFG_BTNS.length; i += 2) kb.push(CFG_BTNS.slice(i, i + 2).map(([k, l]) => ({ text: l, callback_data: `cfg_${k}` })));
  kb.push([1, 2, 3].map((n) => ({ text: `🌾 Farm ${n}`, callback_data: `cfg_farm${n}` })));
  kb.push([4, 5, 6].map((n) => ({ text: `🌾 Farm ${n}`, callback_data: `cfg_farm${n}` })));
  kb.push([{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]);
  return { text, kb: { inline_keyboard: kb } };
}
const cfgLabel = (f) => (/^farm[1-6]$/.test(f) ? `Farm ${f.slice(4)} reward (MM$ per claim)` : (LIMITS[f] ? LIMITS[f][0] : f));

// 📺 Ad Rewards screen: reward (MM$ per ad) and daily limit of every ad. Overrides the numbers in api/ads.js, live in ~15 seconds.
const AD_KEYS = Object.keys(AD_NETWORKS);
function adScreen(C) {
  const lines = AD_KEYS.map((k, i) => {
    const o = (C.adCfg && C.adCfg[k]) || {};
    const rw = o.reward != null ? o.reward : AD_NETWORKS[k].reward;
    const lm = o.limit != null ? o.limit : AD_NETWORKS[k].limit;
    return `${i + 1}. <b>${AD_NETWORKS[k].label}</b> <i>(${k})</i>\n    🪙 <b>${rw}</b> MM$ per ad · 🔁 <b>${lm}</b> per day`;
  });
  const kb = AD_KEYS.map((k, i) => [{ text: `${i + 1}. ✏️ Reward`, callback_data: `adr_${i}` }, { text: `${i + 1}. ✏️ Daily limit`, callback_data: `adl_${i}` }]);
  kb.push([{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]);
  return { text: `📺 <b>Ad Rewards</b> (live in ~15 seconds)\n\n${lines.join('\n\n')}\n\nTap ✏️ next to a number, then send the new number.`, kb: { inline_keyboard: kb } };
}

const backKb = { inline_keyboard: [[{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] };

// Buttons under every pending withdrawal: Approve / Reject, plus the SCAM button (Reject + take the balance + Ban in one go).
const wdKb = (w) => ({ inline_keyboard: [
  [{ text: '✅ Approve', callback_data: `wd_approve_${w._id}` }, { text: '❌ Reject', callback_data: `wd_reject_${w._id}` }],
  [{ text: '🚨 Scam: Reject + Zero + Ban', callback_data: `scam_${w.telegramId}` }],
  [{ text: '👤 View User', callback_data: `lookup_${w.telegramId}` }],
] });

// Rejects every pending withdrawal of these users. refund=true gives the MM$ back (normal ban), refund=false keeps it (scam).
async function rejectPending(db, ids, refund) {
  const withdrawals = db.collection('withdrawals'), users = db.collection('users');
  const list = await withdrawals.find({ telegramId: { $in: ids }, status: 'pending', payoutStatus: { $ne: 'sending' } }).toArray();
  let rejected = 0, mm = 0;
  for (const w of list) {
    const c = await withdrawals.findOneAndUpdate({ _id: w._id, status: 'pending', payoutStatus: { $ne: 'sending' } }, { $set: { status: 'rejected', processedAt: new Date(), rejectReason: refund ? 'user_banned' : 'scam' } });
    if (!(c?.value !== undefined ? c.value : c)) continue;
    rejected++; mm += w.egAmount || 0;
    if (refund) await users.updateOne({ telegramId: w.telegramId }, { $inc: { egBalance: w.egAmount }, $set: { withdrawPending: false, ...(w.prevBaseline != null ? { farmClaimsAtWithdraw: w.prevBaseline } : {}) } });
  }
  return { rejected, mm };
}

// ── User Lookup: the FULL user info + moderation panel (ported from NEWTUBE's "👤 User Lookup") ──
// Used by the admin "User Lookup" button, name search results, the Top-referrers / referrals lists and the 🔎 Review buttons in alerts.
// Returns { text, kb }.
async function userPanel(db, target, backCb = 'a_menu') {
  const users = db.collection('users'), wds = db.collection('withdrawals');
  const u = await users.findOne({ telegramId: String(target) });
  if (!u) return { text: '❌ User not found.', kb: { inline_keyboard: [[{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] } };
  const id = u.telegramId;
  const [wl, refBanned, refFlagged, referrer] = await Promise.all([
    wds.find({ telegramId: id }).sort({ createdAt: -1 }).toArray(),
    users.countDocuments({ referredBy: id, isBanned: true }),
    users.countDocuments({ referredBy: id, multiAccountFlag: true }),
    u.referredBy ? users.findOne({ telegramId: u.referredBy }, { projection: { firstName: 1, username: 1 } }) : null,
  ]);
  const cyc = await buildCycleReport(db, u).catch(() => null);
  const approved = wl.filter((w) => w.status === 'approved'), rejected = wl.filter((w) => w.status === 'rejected');
  const pending = wl.filter((w) => w.status === 'pending' || w.status === 'processing');
  const paidMM = approved.reduce((a, w) => a + (w.egAmount || 0), 0), paidUsd = approved.reduce((a, w) => a + (Number(w.usdtAmount) || 0), 0);
  const lastW = wl[0];
  const lastA = [...approved].sort((a, b) => new Date(b.processedAt || b.createdAt) - new Date(a.processedAt || a.createdAt))[0];
  const ageDays = Math.floor((Date.now() - new Date(u.createdAt).getTime()) / 86400000);
  const slots = u.farm2?.slots || [];
  const unlocked = slots.map((s, i) => (s?.unlocked ? i + 1 : 0)).filter(Boolean);
  const readyN = slots.filter((s) => s?.unlocked && (!s.nextClaimAt || new Date(s.nextClaimAt) <= new Date())).length;
  const todayAds = Object.entries(u.adTasks?.[bdTodayKey()] || {}).filter(([, n]) => n > 0);
  const todayTotal = todayAds.reduce((a, [, n]) => a + n, 0);
  const rs = u.refStats || {};
  const sib = (u.multiAccountSiblings || []).length;
  const text =
    `👤 <b>User Info</b>\n\n` +
    `ID: <code>${u.telegramId}</code>\n` +
    `Name: <b>${escH(u.firstName)}</b> (@${escH(u.username || 'none')})\n` +
    `🔗 Refer code: <code>${escH(u.referCode || '-')}</code>\n` +
    (u.referredBy ? `🙋 Invited by: <code>${escH(u.referredBy)}</code>${referrer ? ` (${escH(referrer.firstName || '')}${referrer.username ? ' @' + escH(referrer.username) : ''})` : ''}\n` : '') +
    `\n💰 Balance: <b>${(u.egBalance || 0).toLocaleString()} MM$</b>\n` +
    `🌾 Farms unlocked: <b>${unlocked.length}/${slots.length || '?'}</b>${unlocked.length ? ` (${unlocked.join(', ')})` : ''} · ready now: <b>${readyN}</b>\n` +
    `🌾 Farm claims: <b>${u.farmClaims || 0}</b> (since last withdraw: <b>${Math.max(0, (u.farmClaims || 0) - (u.farmClaimsAtWithdraw || 0))}</b>)\n` +
    `📺 Ads watched: <b>${u.totalAdsWatched || 0}</b> · today: <b>${todayTotal}</b>${todayAds.length ? ` (${todayAds.map(([k, n]) => `${escH(k)} ${n}`).join(', ')})` : ''}\n` +
    `✅ Tasks done: <b>${u.tasksDoneTotal || (u.completedTasks || []).length}</b> · Adsgram tasks: <b>${u.adsgramTaskTotal || 0}</b>\n` +
    `📅 Login streak: <b>${u.loginBonus?.streak || 0}</b> (last ${escH(u.loginBonus?.lastDay || 'never')}) · 🎟 Promos used: <b>${(u.promosUsed || []).length}</b>\n` +
    `\n👥 Referrals: <b>${u.totalReferred || 0}</b> (active: <b>${u.activeReferrals || 0}</b>) · banned: <b>${refBanned}</b> · multi-account flagged: <b>${refFlagged}</b>\n` +
    `🎁 Ref earned: <b>${(u.totalRefEarnedEG || 0).toLocaleString()} MM$</b>` +
    ` (join ${rs.join?.mm || 0} · steps ${['tasks', 'farm3', 'ads', 'unlock'].reduce((a, k) => a + (rs[k]?.mm || 0), 0)} · milestones ${rs.ms?.mm || 0} · withdraw ${u.totalRefWithdrawBonus || 0})\n` +
    `\n📤 Withdrawals: <b>${wl.length}</b> total — ✅ <b>${approved.length}</b> approved (${paidMM.toLocaleString()} MM$ · $${paidUsd.toFixed(2)}) · ⏳ <b>${pending.length}</b> pending · ❌ <b>${rejected.length}</b> rejected\n` +
    `🕒 Last withdraw request: <b>${lastW ? `${fmtBDDateTime(lastW.createdAt)} — ${(lastW.egAmount || 0).toLocaleString()} MM$ (${lastW.status})` : 'Never'}</b>\n` +
    `✅ Last approved payout: <b>${lastA ? `${fmtBDDateTime(lastA.processedAt || lastA.createdAt)} — ${(lastA.egAmount || 0).toLocaleString()} MM$` : 'Never'}</b>\n` +
    `💳 Wallet: ${u.lockedWalletAddress ? `<code>${escH(u.lockedWalletAddress)}</code>` : '<b>not set yet</b>'}${u.walletChangeStatus ? ` · change: <b>${escH(u.walletChangeStatus)}</b>` : ''}${u.walletChangeRequests ? ` · change requests: <b>${u.walletChangeRequests}</b>` : ''}\n` +
    `\n🚫 Banned: <b>${u.isBanned ? 'YES ⛔' : 'No ✅'}</b>${u.bannedReason ? ` (${escH(u.bannedReason)})` : ''}\n` +
    `🔒 Locked: <b>${u.accountLocked ? `YES 🔒 (${escH(u.accountLockedReason || 'unknown')})` : 'No ✅'}</b>\n` +
    (u.velocityFlaggedAt ? `🚩 Velocity flag: <b>${escH(u.velocityFlaggedReason || 'yes')}</b> (${fmtBDDateTime(u.velocityFlaggedAt)})\n` : '') +
    (u.multiAccountFlag ? `🚩 Multi-Account Flag: <b>YES</b> — ${sib} other account(s) on this device${u.multiAccountClearedAt ? ` (cleared ${fmtBDDate(u.multiAccountClearedAt)}, re-flagged since)` : ''}\n`
      : (u.multiAccountClearedAt ? `🚩 Multi-Account Flag: cleared by admin (${fmtBDDate(u.multiAccountClearedAt)})\n` : '')) +
    (u.ipFallbackFlag ? `⚠️ Shares an IP with another account (soft flag)\n` : '') +
    (u.accountSwitchCount ? `🔁 Device switches: <b>${u.accountSwitchCount}</b>\n` : '') +
    `🌐 Signup IP: <code>${escH(u.signupIp || '-')}</code> · app opens: <b>${u.appOpens || 0}</b>\n` +
    (cyc ? `\n${renderCycleShort(cyc)}\n` : '') +
    `\n🕒 Last active: ${fmtBDDateTime(u.lastActive)}\n📅 Joined: ${fmtBDDate(u.createdAt)} (${ageDays} day${ageDays === 1 ? '' : 's'} ago)`;
  const kb = { inline_keyboard: [
    [u.isBanned ? { text: '✅ Unban User', callback_data: `unban_${id}` } : { text: '🚫 Ban User', callback_data: `ban_${id}` }],
    [{ text: '☠️ Ban User + All Referrals', callback_data: `banall_${id}` }],
    [u.accountLocked ? { text: '🔓 Unlock Account', callback_data: `unlock_${id}` } : { text: '🔒 Lock Account', callback_data: `lock_${id}` }],
    [{ text: '🚨 Scam: Reject + Zero + Ban', callback_data: `scam_${id}` }],
    [{ text: '💸 Confiscate Balance', callback_data: `zerobal_${id}` }, { text: '🔄 Reset Referrals', callback_data: `resetrefs_${id}` }],
    [{ text: '👥 View Their Referrals', callback_data: `a_refslist_${id}_0` }, { text: '💰 Send MM$', callback_data: `quickeg_${id}` }],
    [{ text: '📊 Cycle Report', callback_data: `cycle_${id}` }, { text: '💸 Withdraw History', callback_data: `wdhist_${id}` }],
    [{ text: u.lockedWalletAddress ? '✏️ Change Wallet' : '✏️ Set Wallet', callback_data: `wchg_${id}` }, ...(u.lockedWalletAddress ? [{ text: '💳 Reset Wallet', callback_data: `wreset_${id}` }] : [])],
    ...(u.velocityFlaggedAt ? [[{ text: '✅ Clear velocity flag', callback_data: `vclear_${id}` }]] : []),
    ...(u.multiAccountFlag ? [[{ text: '🧹 Clear Multi-Account Flag', callback_data: `clearmaf_${id}` }]] : []),
    [{ text: '◀️ Back to Menu', callback_data: backCb }],
  ] };
  return { text, kb };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(200).json({ ok: true });

  const update = req.body;
  const db = await getDb();
  const users      = db.collection('users');
  const withdrawals = db.collection('withdrawals');
  const tasks      = db.collection('tasks');
  const promos     = db.collection('promos');

  // ══════════════════════════════════════════════════════════════
  // CALLBACK QUERY
  // ══════════════════════════════════════════════════════════════
  if (update.callback_query) {
    const cb     = update.callback_query;
    const fromId = String(cb.from.id);
    const data   = cb.data;
    const chatId = cb.message.chat.id;
    const msgId  = cb.message.message_id;

    await answer(cb.id);

    // All callbacks below — admin only
    if (fromId !== String(ADMIN_ID)) return res.status(200).json({ ok: true });

    // 1) claim the payout (no double pay) 2) global lock (no seqno clash) 3) send USDT 4) only if confirmed -> approve.
    // Failure BEFORE anything was sent -> tap Retry. Unclear outcome -> NEVER retried automatically (double-payment risk).
    async function autoPay(w) {
      const wid = String(w._id);
      const kbFail = { inline_keyboard: [
        [{ text: '🔁 Retry Auto-Pay', callback_data: `wd_approve_${wid}` }],
        [{ text: '✋ Approve Manually', callback_data: `wd_manual_${wid}` }, { text: '❌ Reject', callback_data: `wd_reject_${wid}` }],
        [{ text: '⚠️ Wrong Address', callback_data: `wd_wrongaddr_${wid}` }] ] };
      const wu = await users.findOne({ telegramId: w.telegramId }, { projection: { username: 1, firstName: 1 } });
      const info = wdBlock(w, wu);
      const payBtn = [{ text: '💎 Pay in Tonkeeper', url: tonkeeperPayUrl(w.address, w.usdtAmount) }];
      kbFail.inline_keyboard.unshift(payBtn);
      const kbUnclear = { inline_keyboard: [payBtn, [{ text: '✋ Approve Manually', callback_data: `wd_manual_${wid}` }, { text: '❌ Reject', callback_data: `wd_reject_${wid}` }]] };
      const dayMax = Number(process.env.TON_PAYOUT_DAILY_MAX_USD);
      if (dayMax > 0) {
        const agg = await withdrawals.aggregate([
          { $match: { payoutStatus: { $in: ['sent', 'unknown'] }, payoutStartedAt: { $gte: new Date(Date.now() - 24 * 3600 * 1000) } } },
          { $group: { _id: null, total: { $sum: '$usdtAmount' } } } ]).toArray();
        const used = agg[0]?.total || 0;
        if (used + (w.usdtAmount || 0) > dayMax) {
          await edit(chatId, msgId, `🛡 <b>Daily payout limit reached.</b>\n\n${info}\n\nLast 24h auto-paid: <b>$${used.toFixed(4)}</b> · this one: <b>$${(w.usdtAmount || 0).toFixed(4)}</b> · limit: <b>$${dayMax}</b>\n\nPay by hand and tap Approve Manually, or raise <code>TON_PAYOUT_DAILY_MAX_USD</code>.`, { reply_markup: kbFail });
          return null;
        }
      }
      const claim = await withdrawals.findOneAndUpdate(
        { _id: w._id, status: 'pending', payoutStatus: { $nin: ['sending', 'sent', 'unknown'] } },
        { $set: { payoutStatus: 'sending', payoutStartedAt: new Date() } }, { returnDocument: 'after' });
      if (!(claim?.value !== undefined ? claim.value : claim)) {
        await edit(chatId, msgId, `⚠️ Withdrawal <code>${wid}</code> is already being paid or its payment status is unclear (check the payout wallet).\n\n${info}`, { reply_markup: { inline_keyboard: [[{ text: '✋ Approve Manually', callback_data: `wd_manual_${wid}` }]] } });
        return null;
      }
      const locks = db.collection('botSettings');
      await locks.updateOne({ _id: 'payoutLock' }, { $setOnInsert: { until: 0 } }, { upsert: true });
      const gotLock = await locks.findOneAndUpdate({ _id: 'payoutLock', until: { $lt: Date.now() } }, { $set: { until: Date.now() + 45000 } });
      if (!gotLock) {
        await withdrawals.updateOne({ _id: w._id }, { $set: { payoutStatus: 'failed', payoutError: 'another payout is in progress' } });
        await edit(chatId, msgId, '⏳ Another payout is being sent right now. Wait ~30 seconds and tap Approve again.', { reply_markup: { inline_keyboard: [[{ text: '✅ Approve (auto-pay)', callback_data: `wd_approve_${wid}` }]] } });
        return null;
      }
      try {
        await edit(chatId, msgId, `💸 Sending <b>$${(w.usdtAmount || 0).toFixed(4)} USDT</b> to <code>${escH(w.address)}</code> ...\n\nDo not tap anything, this takes ~15 seconds.`);
        let result;
        try {
          const { sendUsdtPayout } = await import('../lib/tonPayout.js');
          result = await sendUsdtPayout({ toAddress: w.address, amountUsd: w.usdtAmount });
        } catch (e) {
          const m = escH(String(e.message || e).slice(0, 400));
          if (e.safeToRetry === false) {
            await withdrawals.updateOne({ _id: w._id }, { $set: { payoutStatus: 'unknown', payoutError: String(e.message || e).slice(0, 400) } });
            await edit(chatId, msgId, `⚠️ <b>Payment status UNCLEAR</b> for <code>${wid}</code>\n\n${info}\n\n${m}\n\n<b>Do NOT retry.</b> Open the payout wallet and check the latest outgoing USDT transfer. If it reached the user, tap Approve Manually; if not, Reject (refunds).`, { reply_markup: kbUnclear });
          } else {
            await withdrawals.updateOne({ _id: w._id }, { $set: { payoutStatus: 'failed', payoutError: String(e.message || e).slice(0, 400) } });
            let walletNote = '';
            try { const { getPayoutWalletInfo } = await import('../lib/tonPayout.js'); const wi = await getPayoutWalletInfo(); walletNote = `\n\n💼 Payout wallet (top up here):\n<code>${wi.address}</code>\nHas now: <b>${wi.usdt} USDT</b> · <b>${wi.ton.toFixed(3)} TON</b> (TON pays the network fee)`; } catch {}
            await edit(chatId, msgId, `❌ <b>Auto-pay failed — nothing was sent.</b>\n\n${info}\n\n${m}${walletNote}\n\nTop up the payout wallet, then tap Retry. Or pay by hand with the Tonkeeper button, then tap Approve Manually.`, { reply_markup: kbFail });
          }
          return null;
        }
        if (!result.confirmed) {
          await withdrawals.updateOne({ _id: w._id }, { $set: { payoutStatus: 'unknown', payoutError: 'sent, not confirmed within 14s' } });
          await edit(chatId, msgId, `⚠️ <b>Sent, but not confirmed yet</b> for <code>${wid}</code>\n\n${info}\n\nThe transfer was submitted but not visible within 14 seconds. <b>Do NOT retry.</b> Check the payout wallet, then Approve Manually (if it arrived) or Reject.`, { reply_markup: kbUnclear });
          return null;
        }
        await withdrawals.updateOne({ _id: w._id }, { $set: { payoutStatus: 'sent', payoutSeqno: result.seqno, payoutAt: new Date() } });
        return { link: result.txHash ? `https://tonviewer.com/transaction/${result.txHash}` : `https://tonviewer.com/${encodeURIComponent(String(w.address).trim())}` };
      } finally {
        await locks.updateOne({ _id: 'payoutLock' }, { $set: { until: 0 } }).catch(() => {});
      }
    }

    if (data === 'a_manual') {
      const rows = await withdrawals.find({ status: 'approved', method: 'tonkeeper', payoutStatus: { $nin: ['sent', 'manual_paid'] }, processedAt: { $gte: new Date(Date.now() - 7 * 86400000) } }).sort({ processedAt: -1 }).limit(8).toArray();
      if (!rows.length) { await edit(chatId, msgId, '🧾 <b>Manual Approvals</b>\n\nNothing to check: every approved withdrawal of the last 7 days was auto-paid or marked paid.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      const us = await users.find({ telegramId: { $in: rows.map((r) => r.telegramId) } }, { projection: { telegramId: 1, username: 1, firstName: 1 } }).toArray();
      const byId = Object.fromEntries(us.map((x) => [x.telegramId, x]));
      await edit(chatId, msgId, `🧾 <b>Manual Approvals</b> (last 7 days)\n\nThese were approved by hand or the auto-pay did not confirm. If you really sent the money tap <b>Mark paid</b>, otherwise pay with the Tonkeeper button. ${rows.length} below ⬇️`, { reply_markup: backKb });
      for (const r of rows) {
        await send(chatId, `${wdBlock(r, byId[r.telegramId])}\n🕒 ${new Date(r.processedAt).toISOString().replace('T', ' ').slice(0, 16)} UTC`, { reply_markup: { inline_keyboard: [
          [{ text: '💎 Pay in Tonkeeper', url: tonkeeperPayUrl(r.address, r.usdtAmount) }],
          [{ text: '✅ Mark paid', callback_data: `wd_paid_${r._id}` }] ] } });
      }
      return res.status(200).json({ ok: true });
    }
    if (data === 'a_payout') {
      let t;
      if (!process.env.TON_PAYOUT_MNEMONIC) t = '💳 <b>Payout Wallet</b>\n\n❌ <code>TON_PAYOUT_MNEMONIC</code> is not set on Render. Withdrawals stay manual.';
      else {
        try {
          const { getPayoutWalletInfo, payoutMaxUsd } = await import('../lib/tonPayout.js');
          const i = await getPayoutWalletInfo();
          t = `💳 <b>Payout Wallet</b>\n\n⚙️ Auto-pay: <b>${process.env.TON_PAYOUT_ENABLED === '1' ? 'ON ✅' : 'OFF (TON_PAYOUT_ENABLED is not 1)'}</b>\n📍 <code>${i.address}</code> (${i.version})\n💎 TON: <b>${i.ton.toFixed(3)}</b> (≈0.05 needed per payout for gas)\n💵 USDT: <b>${i.usdt.toFixed(2)}</b>\n🛡 Max per payout: <b>$${payoutMaxUsd()}</b>\n📆 Max per 24h: <b>${Number(process.env.TON_PAYOUT_DAILY_MAX_USD) > 0 ? '$' + Number(process.env.TON_PAYOUT_DAILY_MAX_USD) : 'no limit'}</b>`;
        } catch (e) { t = `💳 <b>Payout Wallet</b>\n\n❌ ${escH(String(e.message || e).slice(0, 300))}`; }
      }
      await edit(chatId, msgId, t, { reply_markup: backKb });
      return res.status(200).json({ ok: true });
    }

    // ── Approve / Reject withdrawal ───────────────────────────
    if (data.startsWith('wd_view_')) {            // back to the full details + buttons
      const vw = await withdrawals.findOne({ _id: new ObjectId(data.replace('wd_view_', '')), status: 'pending' });
      if (!vw) { await edit(chatId, msgId, 'ℹ️ This withdrawal was already processed.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      const vu = await users.findOne({ telegramId: vw.telegramId }, { projection: { username: 1, firstName: 1 } });
      const vid = String(vw._id);
      await edit(chatId, msgId, `💸 <b>Withdrawal request</b>\n\n${wdBlock(vw, vu)}`, { reply_markup: { inline_keyboard: [
        [{ text: '✅ Approve (auto-pay)', callback_data: `wd_approve_${vid}` }],
        [{ text: '💎 Pay in Tonkeeper', url: tonkeeperPayUrl(vw.address, vw.usdtAmount) }],
        [{ text: '✋ Approve Manually', callback_data: `wd_manual_${vid}` }, { text: '❌ Reject', callback_data: `wd_reject_${vid}` }],
        [{ text: '⚠️ Wrong Address', callback_data: `wd_wrongaddr_${vid}` }, { text: '🚨 Scam', callback_data: `scam_${vw.telegramId}` }] ] } });
      return res.status(200).json({ ok: true });
    }
    if (data.startsWith('wd_paid_')) {            // from the Manual Approvals list: you sent it, stop showing it
      await withdrawals.updateOne({ _id: new ObjectId(data.replace('wd_paid_', '')) }, { $set: { payoutStatus: 'manual_paid', manualPaidAt: new Date() } });
      await edit(chatId, msgId, '✅ Marked as paid. It will not show in this list again.');
      return res.status(200).json({ ok: true });
    }
    if (data.startsWith('wd_approve_') || data.startsWith('wd_reject_') || data.startsWith('wd_manual_') || data.startsWith('wd_mconfirm_')) {
      const approve = !data.startsWith('wd_reject_');
      const wid = data.replace(/^wd_(approve|reject|manual|mconfirm)_/, '');
      if (approve) {                                // safety: a BANNED user is never paid, even if the old Approve button is tapped
        const pw = await withdrawals.findOne({ _id: new ObjectId(wid), status: 'pending' }, { projection: { telegramId: 1 } });
        const pu = pw ? await users.findOne({ telegramId: pw.telegramId }, { projection: { isBanned: 1 } }) : null;
        if (pu?.isBanned) {
          await edit(chatId, msgId, `🚫 <b>This user is BANNED — nothing was paid.</b>\n\nUser: <code>${pw.telegramId}</code>\nTap Reject (refund) or Scam (no refund).`, { reply_markup: { inline_keyboard: [[{ text: '❌ Reject', callback_data: `wd_reject_${wid}` }, { text: '🚨 Scam', callback_data: `scam_${pw.telegramId}` }], [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] } });
          return res.status(200).json({ ok: true });
        }
      }
      if (data.startsWith('wd_manual_')) {        // ask first: approving posts "Payment Successful" in the public channel
        const mw = await withdrawals.findOne({ _id: new ObjectId(wid), status: 'pending' });
        if (!mw) { await edit(chatId, msgId, 'ℹ️ This withdrawal was already processed.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
        const mu = await users.findOne({ telegramId: mw.telegramId }, { projection: { username: 1, firstName: 1 } });
        await edit(chatId, msgId, `✋ <b>Approve manually?</b>\n\nTap <b>Yes</b> ONLY if you have already sent the USDT yourself. Approving posts a "Payment Successful" proof in the channel and pays the referral commissions.\n\n${wdBlock(mw, mu)}`, { reply_markup: { inline_keyboard: [
          [{ text: '💎 Pay in Tonkeeper first', url: tonkeeperPayUrl(mw.address, mw.usdtAmount) }],
          [{ text: '✅ Yes, I sent it', callback_data: `wd_mconfirm_${wid}` }],
          [{ text: '◀ Back', callback_data: `wd_view_${wid}` }] ] } });
        return res.status(200).json({ ok: true });
      }

      // 💸 AUTO PAYOUT (ported from NEWTUBE). ✅ Approve on a TonKeeper withdrawal pays the USDT automatically when
      // TON_PAYOUT_ENABLED=1; "✋ Approve Manually" approves WITHOUT sending (you paid by hand). Nothing is sent otherwise.
      let txLink = null;
      if (data.startsWith('wd_approve_') && process.env.TON_PAYOUT_ENABLED === '1' && process.env.TON_PAYOUT_MNEMONIC) {
        const pre = await withdrawals.findOne({ _id: new ObjectId(wid), status: 'pending' });
        if (pre && pre.method === 'tonkeeper') {
          const r = await autoPay(pre);
          if (!r) return res.status(200).json({ ok: true });
          txLink = r.link;
        }
      }
      // Atomic claim: flips pending -> approved/rejected in one step, so a
      // double-tap on Approve can never pay the referral bonus twice.
      const claimed = await withdrawals.findOneAndUpdate(
        { _id: new ObjectId(wid), status: 'pending' },
        { $set: { status: approve ? 'approved' : 'rejected', processedAt: new Date(), ...(txLink ? { txLink } : {}), ...(data.startsWith('wd_mconfirm_') ? { payoutStatus: 'manual', manualApprovedAt: new Date() } : {}) } },
        { returnDocument: 'before' }
      );
      const w = claimed?.value || claimed;
      if (!w) {
        await edit(chatId, msgId, 'ℹ️ This withdrawal was already processed.', { reply_markup: backKb });
        return res.status(200).json({ ok: true });
      }
      if (!w.serial) { try { w.serial = await nextWithdrawSerial(db); await withdrawals.updateOne({ _id: w._id }, { $set: { serial: w.serial } }); } catch {} }
      if (!approve) {
        await users.updateOne({ telegramId: w.telegramId }, { $inc: { egBalance: w.egAmount }, $set: { withdrawPending: false, ...(w.prevBaseline != null ? { farmClaimsAtWithdraw: w.prevBaseline } : {}) } }); // rejected: give the 3 farm claims back too
      } else {
        // 📊 cycle report: freeze what the user earned this cycle into the withdrawal, then start a fresh cycle
        try {
          const cu = await users.findOne({ telegramId: w.telegramId }, { projection: { cy: 1, telegramId: 1 } });
          await withdrawals.updateOne({ _id: w._id }, { $set: { cycle: makeCycleSnapshot(await buildCycleReport(db, cu || {})) } });
        } catch (e) { console.error('cycle snapshot failed:', e); }
        await users.updateOne({ telegramId: w.telegramId }, { $set: { withdrawPending: false }, $inc: { withdrawalsApproved: 1, totalWithdrawnMM: w.egAmount }, $unset: { cy: '' } });
      }

      // Withdrawal commission (paid when a withdrawal is APPROVED, on top: nothing is taken from anyone):
      //   whoever referred the withdrawer -> 15%   (no 2nd generation commission anymore)
      // The milestone rewards (lib/refReward.js) stay as they are.
      let bonusInfo = '';
      if (approve) {
        const wUser = await users.findOne({ telegramId: w.telegramId }, { projection: { referredBy: 1 } });
        const g1 = wUser?.referredBy || null;
        const pay = async (to, pct, key, label) => {
          const bonus = Math.floor(w.egAmount * pct * 100) / 100;
          if (!to || bonus <= 0) return 0;
          const r = await users.updateOne(
            { telegramId: to, isBanned: { $ne: true }, accountLocked: { $ne: true } },
            { $inc: { egBalance: bonus, totalRefEarnedEG: bonus, totalRefWithdrawBonus: bonus, [`refStats.${key}.n`]: 1, [`refStats.${key}.mm`]: bonus, ...cyInc('refCommission', bonus) }, $min: cyMin() }
          );
          if (!r.modifiedCount) return 0;
          await send(to, `🎁 <b>${label}</b>\n\nYou earned <b>+${bonus} MM$</b> (${Math.round(pct * 100)}%) from an approved withdrawal.`);
          bonusInfo += `\n🎁 ${label}: ${bonus} MM$ → <code>${to}</code>`;
          return bonus;
        };
        const b1 = await pay(g1, GEN1_PCT, 'g1', 'Friend Withdrawal Bonus');
        if (b1) await withdrawals.updateOne({ _id: new ObjectId(wid) }, { $set: { referralBonus: b1, referralBonusTo: g1 } });
      }

      // the admin MUST see the result: the buttons are replaced by the outcome (the old popup never showed, the query was already answered)
      const ru = await users.findOne({ telegramId: w.telegramId }, { projection: { username: 1, firstName: 1 } });
      await edit(chatId, msgId,
        approve
          ? `✅ <b>Withdrawal ${wdNo(w)} APPROVED</b>\n\n${wdBlock(w, ru)}${txLink ? `\n🔗 <a href="${txLink}">View transaction</a>` : ''}`
          : `❌ <b>Withdrawal ${wdNo(w)} REJECTED</b>\n\n${wdBlock(w, ru)}\n\n💰 ${w.egAmount} MM$ refunded to the user.`,
        { reply_markup: { inline_keyboard: [[{ text: '👤 View User', callback_data: `lookup_${w.telegramId}` }], [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] }, disable_web_page_preview: true }).catch(() => {});
      const notif = approve
        ? `✅ <b>Withdrawal ${wdNo(w)} Approved!</b>\n\n💰 ${w.egAmount} MM$ → ${w.usdtAmount} USDT\n📤 ${w.method}\n📍 <code>${w.address}</code>${txLink ? `\n🔗 <a href="${txLink}">View transaction</a>` : ''}`
        : `❌ <b>Withdrawal ${wdNo(w)} Rejected.</b>\nYour ${w.egAmount} MM$ has been refunded.`;
      await send(w.telegramId, notif);
      if (approve) {
        const pu = await users.findOne({ telegramId: w.telegramId }, { projection: { username: 1, firstName: 1 } });
        await postPaymentProof(w, pu, txLink);
      }
      if (bonusInfo) await send(chatId, `✅ Approved.${bonusInfo}`);
      return res.status(200).json({ ok: true });
    }

    // ── 🚨 SCAM: reject every pending withdrawal (NO refund) + zero the balance + permanent ban, in one tap (step 1 = preview) ──
    if (data.startsWith('scam_')) {
      const target = data.slice(5);
      const su = await users.findOne({ telegramId: target });
      if (!su) { await edit(chatId, msgId, '❌ User not found.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      const pend = await withdrawals.find({ telegramId: target, status: 'pending' }).project({ egAmount: 1 }).toArray();
      const pendMM = pend.reduce((a, x) => a + (x.egAmount || 0), 0);
      await edit(chatId, msgId,
        `🚨 <b>Scam: Reject + Zero + Ban</b>\n\nUser: <code>${target}</code> ${escH(su.firstName || '')}${su.username ? ' (@' + escH(su.username) + ')' : ''}\n` +
        `💰 Balance now: <b>${(su.egBalance || 0).toLocaleString()} MM$</b> → will be 0\n⏳ Pending withdrawals: <b>${pend.length}</b> (${pendMM.toLocaleString()} MM$) → rejected, <b>NOT refunded</b>\n🚫 Account: banned for ever (cannot register again)\n\n⚠️ Make sure you have proof. This cannot be undone with one tap.`,
        { reply_markup: { inline_keyboard: [[{ text: '✅ Yes, do it', callback_data: `scamgo_${target}` }], [{ text: '◀️ Cancel', callback_data: `lookupe_${target}` }]] } });
      return res.status(200).json({ ok: true });
    }
    if (data.startsWith('scamgo_')) {
      const target = data.slice(7);
      const su = await users.findOne({ telegramId: target }, { projection: { egBalance: 1 } });
      if (!su) { await edit(chatId, msgId, '❌ User not found.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      const rp = await rejectPending(db, [target], false);                       // 1) reject pending, keep the money
      const seized = (su.egBalance || 0) + rp.mm;
      await users.updateOne({ telegramId: target }, { $set: { egBalance: 0, isBanned: true, bannedAt: new Date(), bannedReason: 'scam', withdrawPending: false } }); // 2) zero + 3) ban
      await markBanned(db, [target]);                                            // permanent: cannot register again
      await edit(chatId, msgId, `🚨 <b>Done</b>\n\nUser <code>${target}</code>\n🚫 Banned for ever\n💸 Balance zeroed — confiscated <b>${seized.toLocaleString()} MM$</b>\n❌ Pending withdrawals rejected: <b>${rp.rejected}</b> (no refund)`, { reply_markup: { inline_keyboard: [[{ text: '👤 View User', callback_data: `lookupe_${target}` }], [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }

    // ── Ban / Unban from user lookup ──────────────────────────
    if (data.startsWith('ban_') || data.startsWith('unban_')) {
      const isBan  = data.startsWith('ban_');
      const target = isBan ? data.slice(4) : data.slice(6);
      await users.updateOne({ telegramId: target }, isBan ? { $set: { isBanned: true, bannedAt: new Date(), bannedReason: 'admin' } } : { $set: { isBanned: false }, $unset: { bannedAt: '', bannedReason: '' } }); // bannedAt starts the 60-day auto-delete (lib/indexes.js)
      if (isBan) await markBanned(db, [target]); else await markUnbanned(db, [target]); // permanent registry: banned IDs can't re-register
      const rp = isBan ? await rejectPending(db, [target], true) : { rejected: 0 }; // a banned user's pending withdrawals are cancelled (refunded), so they can never be approved by mistake
      await edit(chatId, msgId, `${isBan ? '🚫 Banned' : '✅ Unbanned'}: <code>${target}</code>${rp.rejected ? `\n❌ ${rp.rejected} pending withdrawal(s) rejected + refunded` : ''}`, { reply_markup: { inline_keyboard: [...(isBan ? [[{ text: '💸 Confiscate Balance', callback_data: `zerobal_${target}` }]] : []), [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }

    // ── Withdraw: wrong address -> reject + refund + let the user fix the wallet ──
    if (data.startsWith('wd_wrongaddr_')) {
      const wid = data.replace('wd_wrongaddr_', '');
      const claimed = await withdrawals.findOneAndUpdate({ _id: new ObjectId(wid), status: 'pending' }, { $set: { status: 'rejected', processedAt: new Date(), rejectReason: 'wrong_address' } }, { returnDocument: 'before' });
      const w = claimed?.value || claimed;
      if (!w) { await edit(chatId, msgId, 'Already processed.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      await users.updateOne({ telegramId: w.telegramId }, { $inc: { egBalance: w.egAmount }, $set: { withdrawPending: false, walletChangeStatus: 'approved', ...(w.prevBaseline != null ? { farmClaimsAtWithdraw: w.prevBaseline } : {}) } });
      await edit(chatId, msgId, `⚠️ Rejected (wrong address) + refunded: <code>${w.telegramId}</code>`, { reply_markup: backKb });
      await send(w.telegramId, `⚠️ <b>Withdrawal rejected — wrong address.</b>\n\nYour ${w.egAmount} MM$ was refunded. Open the app → Profile → Withdraw and enter your correct TonKeeper address.`).catch(() => {});
      return res.status(200).json({ ok: true });
    }
    // ── Wallet change: accept / deny ──
    if (data.startsWith('wc_ok_') || data.startsWith('wc_no_')) {
      const ok = data.startsWith('wc_ok_');
      const target = data.slice(6);
      if (ok) await users.updateOne({ telegramId: target, walletChangeStatus: 'pending' }, { $set: { walletChangeStatus: 'approved' } });
      else await users.updateOne({ telegramId: target, walletChangeStatus: 'pending' }, { $unset: { walletChangeStatus: '' } });
      await edit(chatId, msgId, `${ok ? '✅ Wallet change accepted' : '❌ Wallet change denied'}: <code>${target}</code>`, { reply_markup: backKb });
      await send(target, ok ? '✅ <b>Wallet change approved.</b>\n\nOpen Profile → Withdraw and enter your new TonKeeper address.' : '❌ <b>Wallet change denied.</b>').catch(() => {});
      return res.status(200).json({ ok: true });
    }

    // ── Signup Bursts (ported from NEWTUBE) ────────────────────
    if (data === 'a_dbh' || data === 'dbh_fix') {
      await handleDbHealthCallback(data, { db, chatId, msgId, send, edit, backKb });
      return res.status(200).json({ ok: true });
    }
    if (data === 'a_fraud' || data.startsWith('fs_')) {
      await handleFraudCallback(data, { db, chatId, msgId, send, edit, backKb });
      return res.status(200).json({ ok: true });
    }
    if (data === 'a_signups' || data.startsWith('sb_')) {
      await handleSignupCallback(data, { db, chatId, msgId, send, edit, backKb });
      return res.status(200).json({ ok: true });
    }

    // ── Full user panel: lookup_ = send a NEW message (alerts), lookupe_ = edit in place (Back to User buttons) ──
    if (data.startsWith('lookup_') || data.startsWith('lookupe_')) {
      const inPlace = data.startsWith('lookupe_');
      const panel = await userPanel(db, data.slice(inPlace ? 8 : 7));
      if (inPlace) await edit(chatId, msgId, panel.text, { reply_markup: panel.kb });
      else await send(chatId, panel.text, { reply_markup: panel.kb });
      return res.status(200).json({ ok: true });
    }
    const viewKb = (t) => ({ inline_keyboard: [[{ text: '👤 View User', callback_data: `lookupe_${t}` }], [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] });

    // ── ☠️ Ban User + All Referrals (step 1 = preview, step 2 = do it). Only DIRECT referrals (1 level) are banned. ──
    if (data.startsWith('banall_')) {
      const target = data.slice(7);
      const total = await users.countDocuments({ referredBy: target });
      const alreadyBanned = await users.countDocuments({ referredBy: target, isBanned: true });
      const toBan = total - alreadyBanned;
      const withActivity = await users.countDocuments({ referredBy: target, isBanned: { $ne: true }, totalAdsWatched: { $gt: 0 } });
      const tInfo = await users.findOne({ telegramId: target }, { projection: { username: 1, firstName: 1, isBanned: 1 } });
      await edit(chatId, msgId,
        `☠️ <b>Ban User + All Referrals</b>\n\nReferrer: <code>${target}</code> (@${escH(tInfo?.username || 'n/a')})${tInfo?.isBanned ? ' — already banned' : ''}\n` +
        `👥 Total referrals: <b>${total}</b>\n🔒 Already banned: <b>${alreadyBanned}</b>\n⛔ Will be banned now: <b>${toBan}</b> (${withActivity} of them have watched ads)\n\n` +
        `⚠️ Referrer + all ${toBan} referral accounts will be banned permanently. Make sure you have proof — real users invited by this person will be banned too.`,
        { reply_markup: { inline_keyboard: [[{ text: `✅ Yes, ban referrer + ${toBan} referrals`, callback_data: `banallgo_${target}` }], [{ text: '◀️ Cancel', callback_data: `lookupe_${target}` }]] } });
      return res.status(200).json({ ok: true });
    }
    if (data.startsWith('banallgo_')) {
      const target = data.slice(9);
      const now = new Date();
      const refIds = (await users.find({ referredBy: target, isBanned: { $ne: true } }).project({ telegramId: 1 }).toArray()).map((d) => d.telegramId);
      if (refIds.length) await users.updateMany({ telegramId: { $in: refIds } }, { $set: { isBanned: true, bannedAt: now, bannedReason: 'referral_network_ban', bannedViaReferrer: target } });
      await users.updateOne({ telegramId: target }, { $set: { isBanned: true, bannedAt: now, bannedReason: 'referral_network_ban' } });
      const allIds = [target, ...refIds];
      for (let i = 0; i < allIds.length; i += 1000) await markBanned(db, allIds.slice(i, i + 1000)); // permanent registry
      const rp = await rejectPending(db, allIds, true);
      await edit(chatId, msgId, `☠️ <b>Done</b>\n\nReferrer <code>${target}</code> banned.\nReferrals newly banned: <b>${refIds.length}</b>` +
        (rp.rejected ? `\n\n❌ <b>${rp.rejected}</b> pending withdrawal(s) of these accounts were rejected + refunded.` : ''), { reply_markup: backKb });
      return res.status(200).json({ ok: true });
    }

    // ── Confiscate balance (zero the spendable MM$) ──
    if (data.startsWith('zerobal_')) {
      const target = data.slice(8);
      const u = await users.findOne({ telegramId: target }, { projection: { egBalance: 1 } });
      if (!u) { await edit(chatId, msgId, '❌ User not found.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      const seized = u.egBalance || 0;
      await users.updateOne({ telegramId: target }, { $set: { egBalance: 0 } });
      await edit(chatId, msgId, `💸 Confiscated <b>${seized.toLocaleString()} MM$</b> from <code>${target}</code> — balance is now 0.`, { reply_markup: viewKb(target) });
      return res.status(200).json({ ok: true });
    }
    // ── Reset referral counters (fake-referral farms) ──
    if (data.startsWith('resetrefs_')) {
      const target = data.slice(10);
      await users.updateOne({ telegramId: target }, { $set: { totalReferred: 0, activeReferrals: 0 } });
      await edit(chatId, msgId, `🔄 Referral counters reset for <code>${target}</code> (count → 0).`, { reply_markup: viewKb(target) });
      return res.status(200).json({ ok: true });
    }
    // ── 💳 Reset a user's saved wallet (user problem: lost wallet, wrong address ...). Next withdrawal he enters a new address. ──
    if (data.startsWith('wreset_') || data.startsWith('wresetyes_')) {
      const yes = data.startsWith('wresetyes_');
      const target = data.slice(yes ? 10 : 7);
      const wu = await users.findOne({ telegramId: target }, { projection: { lockedWalletAddress: 1, withdrawPending: 1, username: 1 } });
      if (!wu) { await edit(chatId, msgId, '❌ User not found.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      if (!wu.lockedWalletAddress) { await edit(chatId, msgId, `ℹ️ <code>${target}</code> has no saved wallet.`, { reply_markup: viewKb(target) }); return res.status(200).json({ ok: true }); }
      if (wu.withdrawPending) { await edit(chatId, msgId, `⏳ <code>${target}</code> has a withdrawal in progress. Approve or reject it first (use ⚠️ Wrong Address on the request if the address is the problem), then reset the wallet.`, { reply_markup: viewKb(target) }); return res.status(200).json({ ok: true }); }
      if (!yes) {
        await edit(chatId, msgId, `💳 <b>Reset wallet?</b>\n\nUser: <code>${target}</code>${wu.username ? ' @' + escH(wu.username) : ''}\nSaved wallet: <code>${escH(wu.lockedWalletAddress)}</code>\n\nThe saved wallet is removed. On his next withdrawal he types a new address, which is then locked again.`,
          { reply_markup: { inline_keyboard: [[{ text: '✅ Yes, reset wallet', callback_data: `wresetyes_${target}` }], [{ text: '◀️ Cancel', callback_data: `lookup_${target}` }]] } });
        return res.status(200).json({ ok: true });
      }
      const rr = await users.updateOne({ telegramId: target, withdrawPending: { $ne: true } }, { $unset: { lockedWalletAddress: '', walletChangeStatus: '', walletChangeRequestedAt: '' }, $set: { walletResetAt: new Date(), walletResetBy: fromId, walletResetOld: wu.lockedWalletAddress } });
      await edit(chatId, msgId, rr.modifiedCount ? `✅ Wallet reset for <code>${target}</code>.\nOld wallet: <code>${escH(wu.lockedWalletAddress)}</code>` : '⚠️ Could not reset (a withdrawal started just now). Try again later.', { reply_markup: viewKb(target) });
      if (rr.modifiedCount) send(target, '💳 Your saved wallet was reset by the admin. Open <b>Withdraw</b> and enter your new TonKeeper address.').catch(() => {});
      return res.status(200).json({ ok: true });
    }
    // ── ✏️ Change (or set) a user's wallet address by hand: admin types the new address ──
    if (data.startsWith('wchg_')) {
      const target = data.slice(5);
      const wu = await users.findOne({ telegramId: target }, { projection: { lockedWalletAddress: 1, withdrawPending: 1, username: 1 } });
      if (!wu) { await edit(chatId, msgId, '❌ User not found.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      if (wu.withdrawPending) { await edit(chatId, msgId, `⏳ <code>${target}</code> has a withdrawal in progress. Approve or reject it first (use ⚠️ Wrong Address on the request if the address is the problem), then change the wallet.`, { reply_markup: viewKb(target) }); return res.status(200).json({ ok: true }); }
      state[fromId] = { step: 'wchange_addr', targetId: target };
      await edit(chatId, msgId, `✏️ <b>${wu.lockedWalletAddress ? 'Change' : 'Set'} wallet</b>\n\nUser: <code>${target}</code>${wu.username ? ' @' + escH(wu.username) : ''}\nCurrent wallet: ${wu.lockedWalletAddress ? `<code>${escH(wu.lockedWalletAddress)}</code>` : '<b>not set yet</b>'}\n\nSend the <b>new TonKeeper address</b> now (starts with UQ or EQ).`,
        { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: `lookupe_${target}` }]] } });
      return res.status(200).json({ ok: true });
    }
    // ── Clear the multi-account flag (a real shared family device) ──
    if (data.startsWith('clearmaf_')) {
      const target = data.slice(9);
      await users.updateOne({ telegramId: target }, { $set: { multiAccountFlag: false, multiAccountCleared: true, multiAccountClearedAt: new Date(), multiAccountClearedBy: fromId } });
      await edit(chatId, msgId, `🧹 Multi-account flag cleared for <code>${target}</code>.`, { reply_markup: viewKb(target) });
      return res.status(200).json({ ok: true });
    }
    // ── Quick "Send MM$" from the user panel (target already known) ──
    if (data.startsWith('quickeg_')) {
      const target = data.slice(8);
      state[fromId] = { step: 'sendeg_amount', targetId: target };
      await edit(chatId, msgId, `💰 How many <b>MM$</b> to send to <code>${target}</code>? (negative number to deduct)`, { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: `lookupe_${target}` }]] } });
      return res.status(200).json({ ok: true });
    }

    // ── 📊 Cycle report: what this user earned since the last approved withdrawal ──
    if (data.startsWith('cycle_')) {
      const target = data.slice(6);
      const tu = await users.findOne({ telegramId: target });
      if (!tu) { await edit(chatId, msgId, '❌ User not found.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      await edit(chatId, msgId, renderCycleFull(tu, await buildCycleReport(db, tu)), { reply_markup: { inline_keyboard: [
        [{ text: '💸 Withdraw History', callback_data: `wdhist_${target}` }], [{ text: '◀️ Back to User', callback_data: `lookupe_${target}` }]] } });
      return res.status(200).json({ ok: true });
    }
    // ── 💸 Withdraw history (+ a snapshot of what the user earned in each cycle) ──
    if (data.startsWith('wdhist_')) {
      const target = data.slice(7);
      const all = await withdrawals.find({ telegramId: target }).sort({ createdAt: -1 }).toArray();
      const cnt = (st) => all.filter((x) => x.status === st).length;
      const paidMM = all.filter((x) => x.status === 'approved').reduce((a, x) => a + (x.egAmount || 0), 0);
      let out = `💸 <b>Withdraw History</b>\nUser: <code>${target}</code>\nTotal: <b>${all.length}</b> · ✅ approved <b>${cnt('approved')}</b> (${paidMM.toLocaleString()} MM$) · ⏳ pending <b>${cnt('pending') + cnt('processing')}</b> · ❌ rejected <b>${cnt('rejected')}</b>\n\n`;
      out += all.length ? all.slice(0, 12).map((x, i) => {
        const icon = x.status === 'approved' ? '✅' : x.status === 'rejected' ? '❌' : '⏳';
        let line = `${i + 1}) ${icon} <b>${fmtBDDateTime(x.createdAt)}</b> — ${(x.egAmount || 0).toLocaleString()} MM$ ($${Number(x.usdtAmount || 0).toFixed(4)}) · ${x.status}`;
        if (x.processedAt && x.status !== 'pending') line += `\n     decided: ${fmtBDDateTime(x.processedAt)}`;
        if (x.cycle) line += `\n     ${renderCycleSnapshotLine(x.cycle)}`;
        return line;
      }).join('\n') : 'No withdrawals.';
      if (out.length > 3900) out = out.slice(0, 3900) + '…';
      await edit(chatId, msgId, out, { reply_markup: { inline_keyboard: [[{ text: '◀️ Back to User', callback_data: `lookupe_${target}` }]] } });
      return res.status(200).json({ ok: true });
    }

    // ── 👥 A user's referrals (paged) ──
    if (data.startsWith('a_refslist_')) {
      const rest = data.slice(11), cut = rest.lastIndexOf('_');
      const target = rest.slice(0, cut), page = Math.max(0, parseInt(rest.slice(cut + 1), 10) || 0), PER = 15;
      const total = await users.countDocuments({ referredBy: target });
      const list = await users.find({ referredBy: target }).sort({ createdAt: -1 }).skip(page * PER).limit(PER).toArray();
      if (!list.length) { await edit(chatId, msgId, '👥 No referred users found.', { reply_markup: { inline_keyboard: [[{ text: '◀️ Back to User', callback_data: `lookupe_${target}` }]] } }); return res.status(200).json({ ok: true }); }
      let out = `👥 <b>Referrals of <code>${target}</code></b> (${total} total) — page ${page + 1}/${Math.ceil(total / PER)}\n\n`;
      list.forEach((x, i) => {
        out += `<b>${page * PER + i + 1}.</b> <code>${x.telegramId}</code> ${escH(x.firstName || '')} (@${escH(x.username || 'n/a')})${x.isBanned ? ' 🔒 banned' : ''}${x.multiAccountFlag ? ' 🚩' : ''}\n` +
               `   🌾 ${x.farmClaims || 0} claims · 📺 ${x.totalAdsWatched || 0} ads · ✅ ${x.tasksDoneTotal || (x.completedTasks || []).length} tasks · 💰 ${(x.egBalance || 0).toLocaleString()} MM$\n   📅 ${fmtBDDate(x.createdAt)}\n\n`;
      });
      const nav = [];
      if (page > 0) nav.push({ text: '◀️ Prev', callback_data: `a_refslist_${target}_${page - 1}` });
      if ((page + 1) * PER < total) nav.push({ text: 'Next ▶️', callback_data: `a_refslist_${target}_${page + 1}` });
      await edit(chatId, msgId, out.slice(0, 4000), { reply_markup: { inline_keyboard: [
        ...list.map((x) => [{ text: `👤 ${x.firstName || 'User'} (@${x.username || 'n/a'})`, callback_data: `lookup_${x.telegramId}` }]),
        ...(nav.length ? [nav] : []), [{ text: '◀️ Back to User', callback_data: `lookupe_${target}` }]] } });
      return res.status(200).json({ ok: true });
    }
    // ── 👥 All users (newest first) ──
    if (data.startsWith('a_allusers_')) {
      const page = Math.max(0, parseInt(data.slice(11), 10) || 0), PER = 10;
      const total = await users.estimatedDocumentCount();
      const list = await users.find().sort({ createdAt: -1 }).skip(page * PER).limit(PER).toArray();
      if (!list.length) { await edit(chatId, msgId, '📭 No users yet.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      let out = `👥 <b>All Users</b> (${total} total) — page ${page + 1}/${Math.ceil(total / PER)}\n\n`;
      list.forEach((x, i) => { out += `<b>${page * PER + i + 1}.</b> ${escH(x.firstName || 'User')} (@${escH(x.username || 'n/a')})${x.isBanned ? ' 🔒' : ''}\n   ID: <code>${x.telegramId}</code> | 💰 ${(x.egBalance || 0).toLocaleString()} MM$ | 👥 ${x.totalReferred || 0} refs\n\n`; });
      const nav = [];
      if (page > 0) nav.push({ text: '◀️ Prev', callback_data: `a_allusers_${page - 1}` });
      if ((page + 1) * PER < total) nav.push({ text: 'Next ▶️', callback_data: `a_allusers_${page + 1}` });
      await edit(chatId, msgId, out, { reply_markup: { inline_keyboard: [
        ...list.map((x) => [{ text: `👤 ${x.firstName || 'User'} (@${x.username || 'n/a'})`, callback_data: `lookup_${x.telegramId}` }]),
        ...(nav.length ? [nav] : []), [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }
    // ── Clear a velocity flag ─────────────────────────────────────
    if (data.startsWith('vclear_')) {
      const target = data.slice(7);
      await users.updateOne({ telegramId: target }, { $unset: { velocityFlaggedAt: '', velocityFlaggedReason: '' } });
      await edit(chatId, msgId, `✅ Velocity flag cleared: <code>${target}</code>`, { reply_markup: backKb });
      return res.status(200).json({ ok: true });
    }

    // ── Lock / Unlock (bot-pattern alerts) ──────────────────────
    if (/^(un)?lock_/.test(data)) {
      const lk = data.startsWith('lock_');
      const target = data.replace(/^(un)?lock_/, '');
      await users.updateOne({ telegramId: target }, lk
        ? { $set: { accountLocked: true, accountLockedAt: new Date(), accountLockedReason: 'admin' } }
        : { $set: { accountLocked: false, multiAccountCleared: true }, $unset: { accountLockedAt: '', accountLockedReason: '' } }); // multiAccountCleared: admin unlocked it, so the device check will not auto-lock it again
      let restored = 0;
      if (!lk) { // a copy account that was zeroed by the multi-account guard gets its balance back
        const rr = await users.findOneAndUpdate({ telegramId: target, multiAccountBalanceBackup: { $gt: 0 } },
          [{ $set: { egBalance: { $add: [{ $ifNull: ['$egBalance', 0] }, '$multiAccountBalanceBackup'] } } }, { $unset: 'multiAccountBalanceBackup' }], { returnDocument: 'before' });
        restored = (rr?.value !== undefined ? rr.value : rr)?.multiAccountBalanceBackup || 0;
      }
      await edit(chatId, msgId, `${lk ? '🔒 Locked' : '🔓 Unlocked'}: <code>${target}</code>${restored ? `\n💰 Balance restored: <b>${Math.round(restored).toLocaleString()} MM$</b>` : ''}`, { reply_markup: backKb });
      return res.status(200).json({ ok: true });
    }

    // ── User-created tasks: review queue ────────────────────────
    if (cbIs(data, 'a_review')) {
      const cur = idCursor(cbCur(data));
      const q = { reviewStatus: 'pending_review', ...(cur ? { _id: { $gt: cur } } : {}) };
      const rows = await tasks.find(q).sort({ _id: 1 }).limit(ADM_PAGE + 1).toArray();
      const more = rows.length > ADM_PAGE, list = more ? rows.slice(0, ADM_PAGE) : rows;
      await edit(chatId, msgId, list.length ? `🕐 <b>${list.length} task(s) waiting for review</b>${more ? ' (more on next page)' : ''}` : '🕐 No tasks waiting for review.', { reply_markup: pageKb('a_review', more ? String(list[list.length - 1]._id) : null, !!cur) });
      for (const t of list) {
        await send(chatId, `📋 <b>${escH(t.title)}</b>\n🔗 ${escH(t.link)}\n🔧 ${t.verifyType === 'api' ? 'Channel/Group join (API) · ' + escH(t.channelId) : 'Mini App / link'}\n👥 ${t.maxCompletions} slots · 💰 ${t.reward} MM$/person\n👤 Creator: <code>${t.createdBy}</code>`,
          { reply_markup: { inline_keyboard: [[{ text: '✅ Approve', callback_data: `tr_ok_${t.id}` }, { text: '❌ Reject', callback_data: `tr_no_${t.id}` }]] } });
      }
      return res.status(200).json({ ok: true });
    }
    if (data.startsWith('tr_ok_') || data.startsWith('tr_no_')) {
      const ok = data.startsWith('tr_ok_');
      const id = data.slice(6);
      const r = await tasks.findOneAndUpdate({ id, reviewStatus: 'pending_review' },
        { $set: ok ? { reviewStatus: 'approved', active: true, approvedAt: new Date() } : { reviewStatus: 'rejected', active: false, rejectedAt: new Date() } });
      const t = r?.value !== undefined ? r.value : r;
      if (!t) { await edit(chatId, msgId, 'Already reviewed.', { reply_markup: backKb }); return res.status(200).json({ ok: true }); }
      await edit(chatId, msgId, `${ok ? '✅ Approved' : '❌ Rejected'}: <b>${t.title}</b>`, { reply_markup: backKb });
      await send(t.createdBy, ok ? `✅ <b>Your task is live!</b>\n\n📋 ${t.title}\nUsers can now complete it in the Tasks tab.`
        : `❌ <b>Your task was not approved.</b>\n\n📋 ${t.title}\nPlease contact support for a refund or to fix it.`).catch(() => {});
      return res.status(200).json({ ok: true });
    }

    // ── Admin menu buttons ────────────────────────────────────
    // ── 🖼 Popup Poster (shown to users when they open the mini app) ──────
    if (data === 'a_poster') {
      delete state[fromId];
      const po = await getPoster(db);
      const txt = po
        ? `🖼 <b>Popup Poster</b> — <b>ON</b>\n\n🔘 Button: <b>${escH(po.btnText || '(no button)')}</b>\n🔗 Link: ${po.btnUrl ? escH(po.btnUrl) : '—'}\n👁 Each user sees it up to <b>${po.maxViews}</b> time(s)\n🕒 Made: ${fmtBDDateTime ? fmtBDDateTime(po.createdAt) : ''}`
        : `🖼 <b>Popup Poster</b> — <b>OFF</b>\n\nNo poster is running. Tap ➕ New Poster to make one. It appears when a user opens the mini app.`;
      await edit(chatId, msgId, txt, { reply_markup: { inline_keyboard: [
        [{ text: '➕ New Poster', callback_data: 'poster_new' }],
        ...(po ? [[{ text: '👁 Preview', callback_data: 'poster_prev' }, { text: '🗑 Delete (turn off)', callback_data: 'poster_del' }]] : []),
        [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }
    if (data === 'poster_new') {
      state[fromId] = { step: 'poster_photo' };
      await edit(chatId, msgId, '🖼 <b>New poster — step 1/4</b>\n\nSend the <b>poster picture</b> now (send it as a normal PHOTO, not as a file).', { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_poster' }]] } });
      return res.status(200).json({ ok: true });
    }
    if (data === 'poster_prev') {
      const po = await getPoster(db);
      if (po) await sendPhoto(chatId, po.fileId, '👁 Preview', po.btnText && po.btnUrl ? { reply_markup: { inline_keyboard: [[{ text: po.btnText, url: po.btnUrl }]] } } : {});
      return res.status(200).json({ ok: true });
    }
    if (data === 'poster_del') {
      await deletePoster(db);
      await edit(chatId, msgId, '🗑 Poster deleted. Nothing will pop up now (users who already saw it keep nothing).', { reply_markup: { inline_keyboard: [[{ text: '🖼 Popup Poster', callback_data: 'a_poster' }], [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }

    // ── 📺 Ad Rewards ─────────────────────────────────────────
    if (data === 'a_adcfg') {
      delete state[fromId];
      const sc = adScreen(await getCfg(db));
      await edit(chatId, msgId, sc.text, { reply_markup: sc.kb });
      return res.status(200).json({ ok: true });
    }
    {
      const am = /^ad([rl])_(\d{1,2})$/.exec(data);
      if (am && AD_KEYS[Number(am[2])]) {
        const net = AD_KEYS[Number(am[2])], kind = am[1] === 'r' ? 'reward' : 'limit';
        state[fromId] = { step: 'cfg_set', field: `ad:${net}:${kind}`, back: 'ad' };
        await edit(chatId, msgId, `📺 <b>${AD_NETWORKS[net].label}</b> — ${kind === 'reward' ? 'reward (MM$ per ad)' : 'daily limit (ads per user per day)'}\n\nSend the <b>new number</b>:`, { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_adcfg' }]] } });
        return res.status(200).json({ ok: true });
      }
    }

    // ── ⚙️ Settings ───────────────────────────────────────────
    if (data === 'a_cfg') {
      delete state[fromId];
      const sc = cfgScreen(await getCfg(db));
      await edit(chatId, msgId, sc.text, { reply_markup: sc.kb });
      return res.status(200).json({ ok: true });
    }
    if (/^cfg_(farm[1-6]|[A-Za-z0-9]+)$/.test(data) && (LIMITS[data.slice(4)] || /^farm[1-6]$/.test(data.slice(4)))) {
      const field = data.slice(4);
      state[fromId] = { step: 'cfg_set', field };
      const C = await getCfg(db);
      const cur = /^farm/.test(field) ? C.farmRewards[Number(field.slice(4)) - 1] : C[field];
      await edit(chatId, msgId, `⚙️ <b>${cfgLabel(field)}</b>\nNow: <b>${cur}</b>\n\nSend the <b>new number</b>:`, { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_cfg' }]] } });
      return res.status(200).json({ ok: true });
    }

    if (data === 'a_menu') {
      await edit(chatId, msgId, '👑 <b>Gram Edge Farm Admin Panel</b>\n\nSelect an option:', { reply_markup: adminKb });
      return res.status(200).json({ ok: true });
    }

    if (data === 'a_stats') {
      // All "today / this month" numbers use BANGLADESH time (UTC+6), same as the rest of the app (the server clock is UTC).
      const BD = 6 * 3600 * 1000, DAY = 86400000;
      const bdDayStart = (ms) => new Date(Math.floor((ms + BD) / DAY) * DAY - BD);
      const nowMs = Date.now();
      const todayStart = bdDayStart(nowMs);
      const bdNow = new Date(nowMs + BD);
      const monthStart = new Date(Date.UTC(bdNow.getUTCFullYear(), bdNow.getUTCMonth(), 1) - BD);
      const wkAgo = new Date(nowMs - 7 * DAY);
      const sevenStart = new Date(todayStart.getTime() - 6 * DAY);
      const total   = await users.countDocuments();
      const newToday = await users.countDocuments({ createdAt: { $gte: todayStart } });
      const pendingW = await withdrawals.countDocuments({ status: 'pending' });
      const taskCnt = await tasks.countDocuments({ active: true });
      const egAgg   = await users.aggregate([{ $group: { _id: null, t: { $sum: '$egBalance' } } }]).toArray();
      const inR = (d) => ({ $cond: [{ $gte: ['$processedAt', d] }, 1, 0] }), usdR = (d) => ({ $cond: [{ $gte: ['$processedAt', d] }, '$usdtAmount', 0] });
      const pay = (await withdrawals.aggregate([{ $match: { status: 'approved' } }, { $group: { _id: null,
        all: { $sum: 1 }, allUsd: { $sum: '$usdtAmount' }, wk: { $sum: inR(wkAgo) }, wkUsd: { $sum: usdR(wkAgo) }, mo: { $sum: inR(monthStart) }, moUsd: { $sum: usdR(monthStart) },
        td: { $sum: inR(todayStart) }, tdUsd: { $sum: usdR(todayStart) } } }]).toArray())[0] || {};
      // 📅 paid per day, last 7 Bangladesh days (so you see how much you pay every day)
      const perDay = await withdrawals.aggregate([
        { $match: { status: 'approved', processedAt: { $gte: sevenStart } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: { $add: ['$processedAt', BD] } } }, n: { $sum: 1 }, usd: { $sum: '$usdtAmount' } } },
      ]).toArray();
      const perDayMap = Object.fromEntries(perDay.map((r) => [r._id, r]));
      const dayLines = [];
      for (let i = 0; i < 7; i++) {
        const key = bdTodayKey(new Date(nowMs - i * DAY));
        const r = perDayMap[key] || { n: 0, usd: 0 };
        dayLines.push(`${i === 0 ? '▶️' : '▫️'} ${key.slice(5)}: <b>${r.n}</b> · $${(r.usd || 0).toFixed(2)}`);
      }
      const wk7 = perDay.reduce((a, r) => a + (r.usd || 0), 0);
      const avgDaily = wk7 / 7;
      const lastNo = (await withdrawals.find({ serial: { $exists: true } }).sort({ serial: -1 }).limit(1).project({ serial: 1 }).toArray())[0]?.serial;
      await edit(chatId, msgId,
        `📊 <b>Dashboard</b>\n\n` +
        `👥 Total Users: <b>${total}</b>\n` +
        `🆕 Today Joined: <b>${newToday}</b>\n` +
        `📋 Active Tasks: <b>${taskCnt}</b>\n` +
        `⏳ Pending Withdrawals: <b>${pendingW}</b>\n` +
        `💰 Total MM$: <b>${egAgg[0]?.t || 0}</b>\n\n` +
        `💸 <b>Paid withdrawals</b>${lastNo ? ` (last number ${wdNo({ serial: lastNo })})` : ''}\n` +
        `🌞 <b>Today paid</b> (BD time): <b>${pay.td || 0}</b> · <b>$${(pay.tdUsd || 0).toFixed(2)}</b>\n` +
        `📆 Last 7 days: <b>${pay.wk || 0}</b> · $${(pay.wkUsd || 0).toFixed(2)}\n` +
        `🗓 This month: <b>${pay.mo || 0}</b> · $${(pay.moUsd || 0).toFixed(2)}\n` +
        `🧾 All time: <b>${pay.all || 0}</b> · $${(pay.allUsd || 0).toFixed(2)}\n\n` +
        `📅 <b>Paid every day</b> (count · USDT)\n${dayLines.join('\n')}\n` +
        `📈 Average per day (7 days): <b>$${avgDaily.toFixed(2)}</b>`,
        { reply_markup: backKb }
      );
      return res.status(200).json({ ok: true });
    }

    if (cbIs(data, 'a_pending')) {
      const cur = idCursor(cbCur(data));
      const q = { status: 'pending', ...(cur ? { _id: { $gt: cur } } : {}) };
      const rows = await withdrawals.find(q).sort({ _id: 1 }).limit(ADM_PAGE + 1).toArray();
      const more = rows.length > ADM_PAGE, list = more ? rows.slice(0, ADM_PAGE) : rows;
      if (!list.length) {
        await edit(chatId, msgId, '✅ No pending withdrawals.', { reply_markup: pageKb('a_pending', null, !!cur) });
        return res.status(200).json({ ok: true });
      }
      await edit(chatId, msgId, `💸 <b>${list.length} pending withdrawal(s)</b>${more ? ' (more on next page)' : ''} — sending details below:`, { reply_markup: pageKb('a_pending', more ? String(list[list.length - 1]._id) : null, !!cur) });
      const infoMap = await loadWdInfo(db, list.map((w) => w.telegramId)); // joined date + total paid, for the whole page in 2 queries
      for (const w of list) {
        await send(chatId,
          `💸 <b>Withdrawal Request ${wdNo(w)}</b>${w.burstFlag ? '  🌊🚩 <b>BURST</b>' : ''}\n\n` +
          `👤 <code>${w.telegramId}</code> (@${w.username || '?'})\n` +
          renderWdInfo(infoMap.get(String(w.telegramId))) +
          `💰 ${w.egAmount} MM$ → <b>${w.usdtAmount} USDT</b>\n` +
          `📤 Method: <b>${w.method}</b>\n` +
          `📍 Address: <code>${w.address}</code>\n` +
          `🕒 Requested (BD time): <b>${fmtBDFull(w.createdAt)}</b>`,
          { reply_markup: wdKb(w) }
        );
      }
      return res.status(200).json({ ok: true });
    }


    if (data === 'a_user') {
      state[fromId] = { step: 'user_lookup' };
      await edit(chatId, msgId, '👤 Send the <b>Telegram numeric ID</b> (or name / @username) of the user:', { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }

    if (cbIs(data, 'a_toprefer')) {
      const pg = Math.max(0, Math.min(500, parseInt(cbCur(data), 10) || 0));
      const rows = await users.find().sort({ totalReferred: -1, _id: 1 }).skip(pg * 10).limit(11).toArray();
      const more = rows.length > 10, top = more ? rows.slice(0, 10) : rows;
      let out = `🏆 <b>All-time Top Referrers</b> — page ${pg + 1}\n\n`;
      top.forEach((u, i) => { out += `${pg * 10 + i + 1}. @${u.username || u.firstName} — <b>${u.totalReferred || 0}</b> refs\n`; });
      const row = [];
      if (pg > 0) row.push({ text: '◀️ Prev', callback_data: `a_toprefer:${pg - 1}` });
      if (more) row.push({ text: 'Next ▶️', callback_data: `a_toprefer:${pg + 1}` });
      await edit(chatId, msgId, top.length ? out : 'No data yet.', { reply_markup: { inline_keyboard: [...(row.length ? [row] : []), [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }

    if (data === 'a_weekly') {
      const weekAgo = new Date(Date.now() - 7*24*60*60*1000);
      const pipeline = [
        { $match: { createdAt: { $gte: weekAgo }, referredBy: { $ne: null } } },
        { $group: { _id: '$referredBy', count: { $sum: 1 } } },
        { $sort: { count: -1 } }, { $limit: 20 },
      ];
      const weekly = await users.aggregate(pipeline).toArray();
      let out = '📅 <b>Weekly Top 20 Referrers</b>\n\n';
      for (let i = 0; i < weekly.length; i++) {
        const u = await users.findOne({ telegramId: weekly[i]._id });
        out += `${i+1}. @${u?.username || u?.firstName || weekly[i]._id} — <b>${weekly[i].count}</b> refs\n`;
      }
      await edit(chatId, msgId, out || 'No data this week.', { reply_markup: backKb });
      return res.status(200).json({ ok: true });
    }

    if (data === 'a_addtask') {
      state[fromId] = { step: 'task_title' };
      await edit(chatId, msgId,
        `📋 <b>Add Task — Step 1/7</b>\n\nEnter the <b>task title</b> (max 80 characters):`,
        { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } }
      );
      return res.status(200).json({ ok: true });
    }

    // Step 2 — category
    if (data.startsWith('tcat_')) {
      const st = state[fromId];
      if (!st || st.step !== 'task_category') return res.status(200).json({ ok: true });
      st.category = data.slice(5);
      st.step = 'task_verify';
      await edit(chatId, msgId,
        `📋 <b>Step 3/7</b>\n\nTitle: ✅ <b>${escH(st.title)}</b>\nCategory: ✅ <b>${CAT_LABEL[st.category]}</b>\n\nHow is this task verified?\n\n` +
        `🔗 <b>Mini App / Link</b>: users open a link and wait (cannot be proven)\n📢 <b>Channel/Group Join (API)</b>: Telegram proves the join. ${TASK_BOT} must be <b>admin</b> there.`,
        { reply_markup: { inline_keyboard: [
          [{ text: '🔗 Mini App / Link', callback_data: 'tver_link' }],
          [{ text: '📢 Channel/Group Join (API)', callback_data: 'tver_api' }],
          [{ text: '◀️ Cancel', callback_data: 'a_menu' }] ] } });
      return res.status(200).json({ ok: true });
    }
    // Step 3 — verify type
    if (data === 'tver_link' || data === 'tver_api') {
      const st = state[fromId];
      if (!st || st.step !== 'task_verify') return res.status(200).json({ ok: true });
      st.verifyType = data === 'tver_api' ? 'api' : 'link';
      st.step = st.verifyType === 'api' ? 'task_channel' : 'task_link';
      await edit(chatId, msgId, st.verifyType === 'api'
        ? `📋 <b>Step 4/7</b>\n\nSend the channel/group <b>@username</b> (or its t.me link).\n\n⚠️ First add ${TASK_BOT} as <b>admin</b> there, or the join cannot be checked.`
        : `📋 <b>Step 4/7</b>\n\nSend the task <b>link</b> (https://...):`,
        { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }
    // Step 5 — logo skipped
    if (data === 'tlogo_skip') {
      const st = state[fromId];
      if (!st || st.step !== 'task_logo') return res.status(200).json({ ok: true });
      st.step = 'task_reward';
      await edit(chatId, msgId, `📋 <b>Step 6/7</b>\n\nEnter the <b>MM$ reward</b> per user (50,000 MM$ = $1):`, { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }
    // Step 8 — confirm
    if (data === 'tconfirm_yes') {
      const st = state[fromId];
      if (!st || st.step !== 'task_confirm') return res.status(200).json({ ok: true });
      delete state[fromId];
      const taskId = 'task_' + Date.now();
      await tasks.insertOne({
        id: taskId, title: st.title, link: st.link, reward: st.reward, maxCompletions: st.maxCompletions,
        category: st.category, verifyType: st.verifyType, channelId: st.channelId || null,
        ...(st.logoFileId ? { logoFileId: st.logoFileId } : {}), ...(st.logoUrl ? { logoUrl: st.logoUrl } : {}),
        type: st.verifyType, active: true, createdAt: new Date(), completedCount: 0,
      });
      await edit(chatId, msgId, `✅ <b>Task created!</b>\n\n📋 ${escH(st.title)}\n${CAT_LABEL[st.category]} · ${st.verifyType === 'api' ? '📢 API join' : '🔗 Link'}\n💰 ${st.reward} MM$ · 👥 ${st.maxCompletions || 'Unlimited'}`, { reply_markup: adminKb });
      return res.status(200).json({ ok: true });
    }
    // Set / remove a logo on an existing task
    if (data.startsWith('task_logo_')) {
      state[fromId] = { step: 'task_setlogo', taskId: data.slice(10) };
      await send(chatId, `🖼 <b>Task logo</b>\n\nSend a <b>photo</b> (square works best) or an <b>image link</b> (https://...).`,
        { reply_markup: { inline_keyboard: [[{ text: '🗑 Remove logo', callback_data: `tlogo_rm_${data.slice(10)}` }], [{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }
    if (data.startsWith('tlogo_rm_')) {
      delete state[fromId];
      await tasks.updateOne({ id: data.slice(9) }, { $unset: { logoFileId: '', logoUrl: '' } });
      await edit(chatId, msgId, '🗑 Logo removed.', { reply_markup: backKb });
      return res.status(200).json({ ok: true });
    }

    if (cbIs(data, 'a_tasklist')) {
      const cur = idCursor(cbCur(data));
      const q = { active: true, ...(cur ? { _id: { $lt: cur } } : {}) };
      const rows = await tasks.find(q).sort({ _id: -1 }).limit(ADM_PAGE + 1).toArray();
      const more = rows.length > ADM_PAGE, list = more ? rows.slice(0, ADM_PAGE) : rows;
      if (!list.length) {
        await edit(chatId, msgId, '📋 No active tasks.', { reply_markup: pageKb('a_tasklist', null, !!cur) });
        return res.status(200).json({ ok: true });
      }
      await edit(chatId, msgId, `📝 <b>${list.length} active task(s)</b>${more ? ' (more on next page)' : ''} — details below:`, { reply_markup: pageKb('a_tasklist', more ? String(list[list.length - 1]._id) : null, !!cur) });
      for (const t of list) {
        await send(chatId,
          `📋 <b>${escH(t.title)}</b>\n` +
          `${CAT_LABEL[t.category || 'partner']} · ${t.verifyType === 'api' ? '📢 API join ' + escH(t.channelId) : '🔗 Link'}\n` +
          `💰 Reward: <b>${t.reward} MM$</b>\n` +
          `👥 Completed: <b>${t.completedCount || 0}</b>${t.maxCompletions ? ` / ${t.maxCompletions}` : ' / Unlimited'}\n` +
          `🖼 Logo: <b>${t.logoFileId || t.logoUrl ? 'yes' : 'none'}</b>\n` +
          `🔗 ${escH(t.link || 'No link')}`,
          { reply_markup: { inline_keyboard: [[{ text: '🖼 Set logo', callback_data: `task_logo_${t.id}` }, { text: '🗑 Remove Task', callback_data: `task_del_${t.id}` }]] } }
        );
      }
      return res.status(200).json({ ok: true });
    }

    // ── Remove task ────────────────────────────────────────────
    if (data.startsWith('task_del_')) {
      const taskId = data.replace('task_del_', '');
      await tasks.updateOne({ id: taskId }, { $set: { active: false } });
      await edit(chatId, msgId, `🗑 Task removed: <code>${taskId}</code>`, { reply_markup: backKb });
      return res.status(200).json({ ok: true });
    }

    if (data === 'a_addpromo') {
      state[fromId] = { step: 'promo_count' };
      await edit(chatId, msgId,
        '🎟 <b>Create Promo Codes</b>\n\nHow many codes to generate?\n(e.g. 5 = 5 unique codes)',
        { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } }
      );
      return res.status(200).json({ ok: true });
    }

    if (data === 'a_broadcast') {
      state[fromId] = { step: 'broadcast_msg' };
      await edit(chatId, msgId, '📢 Type your <b>broadcast message</b>:', { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }

    if (data === 'bc_addlink') {
      const s = state[fromId];
      if (!s || s.step !== 'broadcast_link_choice') return res.status(200).json({ ok: true });
      s.step = 'broadcast_link_url';
      await edit(chatId, msgId, '🔗 Link-er URL den (http:// othoba https:// diye shuru):');
      return res.status(200).json({ ok: true });
    }

    if (data === 'bc_skip') {
      const s = state[fromId];
      if (!s || s.step !== 'broadcast_link_choice') return res.status(200).json({ ok: true });
      const msgText = s.text;
      delete state[fromId];
      await runBroadcast(chatId, users, msgText, null);
      return res.status(200).json({ ok: true });
    }

    if (data === 'a_sendeg') {
      state[fromId] = { step: 'sendeg_id' };
      await edit(chatId, msgId, '💰 Enter <b>Telegram ID</b> to send MM$ to:', { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }


    return res.status(200).json({ ok: true });
  }

  // ══════════════════════════════════════════════════════════════
  // TEXT MESSAGES
  // ══════════════════════════════════════════════════════════════
  const msg = update.message;
  // The admin can send a PHOTO as the task logo (steps: new task → logo, or "Set logo" on a task)
  if (msg?.photo && msg.from && String(msg.from.id) === String(ADMIN_ID)) {
    const ps = state[String(msg.from.id)];
    if (ps && ps.step === 'poster_photo') {
      // biggest size that is still light (< ~900 KB) so the app loads it fast
      const ok = msg.photo.filter((x) => !x.file_size || x.file_size <= 900 * 1024);
      const pick = ok.length ? ok[ok.length - 1] : msg.photo[0];
      ps.fileId = pick.file_id; ps.step = 'poster_btn';
      await send(msg.chat.id, '🖼 Picture saved ✅\n\n<b>Step 2/4</b> — Type the <b>button text</b> (example: <code>Claim Offer</code>).\nSend <code>-</code> for a poster with NO button.', { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_poster' }]] } });
      return res.status(200).json({ ok: true });
    }
    if (ps && (ps.step === 'task_logo' || ps.step === 'task_setlogo')) {
      const pick = msg.photo[1] || msg.photo[0]; // the ~320px size: small and sharp enough for a logo
      if (ps.step === 'task_logo') {
        ps.logoFileId = pick.file_id; ps.step = 'task_reward';
        await send(msg.chat.id, `🖼 Logo saved ✅

📋 <b>Step 6/7</b>

Enter the <b>MM$ reward</b> per user (50,000 MM$ = $1):`, { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
      } else {
        await tasks.updateOne({ id: ps.taskId }, { $set: { logoFileId: pick.file_id }, $unset: { logoUrl: '' } });
        delete state[String(msg.from.id)];
        await send(msg.chat.id, '🖼 Logo updated ✅', { reply_markup: adminKb });
      }
      return res.status(200).json({ ok: true });
    }
  }
  if (!msg?.text) return res.status(200).json({ ok: true });

  const fromId = String(msg.from.id);
  const chatId = msg.chat.id;
  const text   = msg.text.trim();

  // ── /start ─────────────────────────────────────────────────
  if (text.startsWith('/start')) {
    await users.updateOne({ telegramId: fromId }, { $unset: { botBlocked: '' } }).catch(() => {});
    if (fromId === String(ADMIN_ID)) {
      await send(chatId, `👑 <b>Gram Edge Farm Admin Panel</b>\n\nWelcome back, Admin!`, { reply_markup: adminKb });
      return res.status(200).json({ ok: true });
    }

    const user = await users.findOne({ telegramId: fromId });
    const ref  = user?.referCode || '';
    const first = escH(msg?.from?.first_name || 'friend');
    const welcome =
      `🌅 <b>Welcome, ${first}!</b>\n` +
      `━━━━━━━━━━━━━━\n` +
      `🌱 <b>Gram Edge Farm</b>\n` +
      `<i>Grow your farm. Earn real USDT.</i>\n\n` +
      `🌾 Farm &amp; claim MM$ every 2 hours\n` +
      `✅ Finish simple tasks for MM$\n` +
      `💸 Withdraw real USDT (50,000 MM$ = $1)\n` +
      `👥 Invite friends: earn up to <b>1,200 MM$</b> per friend, <b>15%</b> of their withdrawals\n\n` +
      `👇 <b>Tap below and plant your first seed!</b>`;
    const kb = { inline_keyboard: [
      [{ text: '🚀 Open Gram Edge Farm', web_app: { url: APP_URL } }],
      [{ text: '💸 Payment Proofs', url: `https://t.me/${String(PROOF_CHANNEL).replace(/^@/, '')}` }],
      [{ text: '👥 Share & Earn', url: `https://t.me/share/url?url=${encodeURIComponent(MINI_APP_URL+'?startapp='+ref)}&text=${encodeURIComponent('🌱 Join Gram Edge Farm! Farm, finish tasks and withdraw real USDT!')}` }],
    ]};
    // confetti message effect (private chats); if Telegram refuses it, send the same message without the effect
    let sent = await send(chatId, welcome, { reply_markup: kb, message_effect_id: '5046509860389126442', disable_web_page_preview: true });
    if (!sent?.ok) await send(chatId, welcome, { reply_markup: kb, disable_web_page_preview: true });
    return res.status(200).json({ ok: true });
  }

  // ── Admin multi-step flows ──────────────────────────────────
  if (fromId !== String(ADMIN_ID)) return res.status(200).json({ ok: true });

  const s = state[fromId];
  if (!s) {
    await send(chatId, '👑 <b>Gram Edge Farm Admin Panel</b>', { reply_markup: adminKb });
    return res.status(200).json({ ok: true });
  }

  // 🖼 Poster steps (button text → link → how many times a user sees it)
  if (s.step === 'poster_btn') {
    const t = String(text || '').trim();
    if (t === '-') { s.btnText = ''; s.btnUrl = ''; s.step = 'poster_views'; await send(chatId, '<b>Step 4/4</b> — How many times may ONE user see this poster? (send a number 1–20)'); return res.status(200).json({ ok: true }); }
    if (!t || t.length > 30) { await send(chatId, '❌ Button text must be 1–30 characters. Try again:'); return res.status(200).json({ ok: true }); }
    s.btnText = t; s.step = 'poster_url';
    await send(chatId, '<b>Step 3/4</b> — Send the <b>link</b> the button opens (must start with https://, example: <code>https://t.me/YourBot/app</code>):');
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'poster_url') {
    const u = String(text || '').trim();
    if (!/^https:\/\/\S{4,500}$/.test(u)) { await send(chatId, '❌ The link must start with https:// . Try again:'); return res.status(200).json({ ok: true }); }
    s.btnUrl = u; s.step = 'poster_views';
    await send(chatId, '<b>Step 4/4</b> — How many times may ONE user see this poster? (send a number 1–20)');
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'poster_views') {
    const n = parseInt(String(text || '').trim(), 10);
    if (!(n >= 1 && n <= 20)) { await send(chatId, '❌ Send a number from 1 to 20:'); return res.status(200).json({ ok: true }); }
    const pid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await savePoster(db, { pid, fileId: s.fileId, btnText: s.btnText, btnUrl: s.btnUrl, maxViews: n });
    delete state[fromId];
    await sendPhoto(chatId, s.fileId, `✅ <b>Poster is LIVE</b> (within ~15 seconds)\n\nEach user sees it up to <b>${n}</b> time(s), every time they open the mini app.`, s.btnText && s.btnUrl ? { reply_markup: { inline_keyboard: [[{ text: s.btnText, url: s.btnUrl }]] } } : {});
    await send(chatId, '👑 <b>Gram Edge Farm Admin Panel</b>', { reply_markup: adminKb });
    return res.status(200).json({ ok: true });
  }

  // ⚙️ Settings — the admin typed the new number
  if (s.step === 'cfg_set') {
    const r = await setCfg(db, s.field, String(text || '').trim().replace(/,/g, ''));
    if (!r.ok) { await send(chatId, `❌ ${r.error}\nSend a number again, or tap Cancel.`, { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: s.back === 'ad' ? 'a_adcfg' : 'a_cfg' }]] } }); return res.status(200).json({ ok: true }); }
    delete state[fromId];
    const sc = s.back === 'ad' ? adScreen(r.cfg) : cfgScreen(r.cfg);
    await send(chatId, `✅ Saved\n\n` + sc.text, { reply_markup: sc.kb });
    return res.status(200).json({ ok: true });
  }

  // User lookup
  if (s.step === 'user_lookup') {
    delete state[fromId];
    const q = String(text || '').trim().replace(/^@/, '');
    if (!/^\d+$/.test(q)) {                // not a number -> search by name / @username
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const matches = q ? await users.find({ $or: [{ firstName: re }, { username: re }] }).limit(15).toArray() : [];
      if (!matches.length) { await send(chatId, `❌ No user found matching "${escH(q)}".`, { reply_markup: adminKb }); return res.status(200).json({ ok: true }); }
      let out = `🔍 <b>Search results</b> (${matches.length})\n\nTap a user to see full details & moderation options:\n\n`;
      matches.forEach((x, i) => { out += `<b>${i + 1}.</b> ${escH(x.firstName || 'User')} (@${escH(x.username || 'n/a')})\n   ID: <code>${x.telegramId}</code> | 💰 ${(x.egBalance || 0).toLocaleString()} MM$ | 👥 ${x.totalReferred || 0} refs${x.isBanned ? ' 🔒' : ''}\n`; });
      await send(chatId, out, { reply_markup: { inline_keyboard: [...matches.map((x) => [{ text: `👤 ${x.firstName || 'User'} (@${x.username || 'n/a'})`, callback_data: `lookup_${x.telegramId}` }]), [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] } });
      return res.status(200).json({ ok: true });
    }
    const panel = await userPanel(db, q);
    await send(chatId, panel.text, { reply_markup: panel.kb });
    return res.status(200).json({ ok: true });
  }

  // ✏️ Change wallet: the admin sent the new address
  if (s.step === 'wchange_addr') {
    const target = s.targetId;
    const addr = String(text || '').trim();
    if (!/^(UQ|EQ)[A-Za-z0-9_-]{46}$/.test(addr)) {
      await send(chatId, '❌ Invalid TonKeeper address. It must start with UQ or EQ (48 characters). Send it again, or tap Cancel.', { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: `lookupe_${target}` }]] } });
      return res.status(200).json({ ok: true });
    }
    delete state[fromId];
    const doneKb = { inline_keyboard: [[{ text: '👤 View User', callback_data: `lookupe_${target}` }], [{ text: '◀️ Back to Menu', callback_data: 'a_menu' }]] };
    const wu = await users.findOne({ telegramId: target }, { projection: { lockedWalletAddress: 1, withdrawPending: 1 } });
    if (!wu) { await send(chatId, '❌ User not found.', { reply_markup: adminKb }); return res.status(200).json({ ok: true }); }
    if (wu.withdrawPending) { await send(chatId, `⏳ <code>${target}</code> has a withdrawal in progress. Finish it first, then change the wallet.`, { reply_markup: doneKb }); return res.status(200).json({ ok: true }); }
    if (wu.lockedWalletAddress === addr) { await send(chatId, 'ℹ️ This is already the saved wallet. Nothing changed.', { reply_markup: doneKb }); return res.status(200).json({ ok: true }); }
    // one wallet = one account (same rule as the user's own withdraw)
    const dupUser = await users.findOne({ telegramId: { $ne: target }, lockedWalletAddress: addr }, { projection: { telegramId: 1 } });
    const dupWd = dupUser ? null : await withdrawals.findOne({ telegramId: { $ne: target }, address: addr }, { projection: { telegramId: 1 } });
    if (dupUser || dupWd) { await send(chatId, `🚫 This wallet is already used by another account (<code>${(dupUser || dupWd).telegramId}</code>). One wallet = one account.`, { reply_markup: doneKb }); return res.status(200).json({ ok: true }); }
    let rr;
    try {
      rr = await users.updateOne(
        { telegramId: target, withdrawPending: { $ne: true } },
        { $set: { lockedWalletAddress: addr, walletChangedAt: new Date(), walletChangedBy: fromId, ...(wu.lockedWalletAddress ? { walletChangedOld: wu.lockedWalletAddress } : {}) }, $unset: { walletChangeStatus: '', walletChangeRequestedAt: '' } }
      );
    } catch (e) {
      if (e?.code === 11000) { await send(chatId, '🚫 This wallet is already used by another account.', { reply_markup: doneKb }); return res.status(200).json({ ok: true }); }
      throw e;
    }
    if (!rr.modifiedCount) { await send(chatId, '⚠️ Could not change the wallet (a withdrawal started just now). Try again later.', { reply_markup: doneKb }); return res.status(200).json({ ok: true }); }
    await send(chatId, `✅ Wallet ${wu.lockedWalletAddress ? 'changed' : 'set'} for <code>${target}</code>\n${wu.lockedWalletAddress ? `Old: <code>${escH(wu.lockedWalletAddress)}</code>\n` : ''}New: <code>${escH(addr)}</code>`, { reply_markup: doneKb });
    send(target, `💳 Your wallet was updated by the admin.\n\nNew wallet: <code>${escH(addr)}</code>`).catch(() => {});
    return res.status(200).json({ ok: true });
  }

  // Send MM$
  if (s.step === 'sendeg_id') {
    s.targetId = text; s.step = 'sendeg_amount';
    await send(chatId, `💰 How many <b>MM$</b> to send to <code>${text}</code>?`);
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'sendeg_amount') {
    const amt = parseInt(text);
    if (!amt || isNaN(amt)) { await send(chatId, '❌ Invalid number'); return res.status(200).json({ ok: true }); }
    const u = await users.findOne({ telegramId: s.targetId });
    delete state[fromId];
    if (!u) { await send(chatId, '❌ User not found.', { reply_markup: adminKb }); return res.status(200).json({ ok: true }); }
    await users.updateOne({ telegramId: s.targetId }, { $inc: { egBalance: amt, ...(amt > 0 ? cyInc('adminGift', amt) : {}) }, ...(amt > 0 ? { $min: cyMin() } : {}) });
    await send(chatId, `✅ Sent <b>${amt} MM$</b> to <code>${s.targetId}</code>`, { reply_markup: adminKb });
    await send(s.targetId, `🎁 You received <b>${amt} MM$</b> from admin!`);
    return res.status(200).json({ ok: true });
  }

  // Broadcast — step 1: capture message text, then ask about a link button
  if (s.step === 'broadcast_msg') {
    s.text = text;
    s.step = 'broadcast_link_choice';
    await send(chatId,
      `📢 <b>Message preview:</b>\n\n${text}\n\n` +
      `Ekta link button add korte chan?`,
      { reply_markup: { inline_keyboard: [
        [{ text: '🔗 Add Link Button', callback_data: 'bc_addlink' }],
        [{ text: '⏭ Skip — Send Now', callback_data: 'bc_skip' }],
      ]}}
    );
    return res.status(200).json({ ok: true });
  }

  // Broadcast — step 2a: waiting for the URL
  if (s.step === 'broadcast_link_url') {
    if (!/^https?:\/\//i.test(text)) {
      await send(chatId, '❌ Link ta http:// othoba https:// diye shuru hote hobe. Abar den:');
      return res.status(200).json({ ok: true });
    }
    s.linkUrl = text;
    s.step = 'broadcast_link_text';
    await send(chatId, `🔗 Button-er upor ki lekha thakbe? (e.g. "Open App")`);
    return res.status(200).json({ ok: true });
  }

  // Broadcast — step 2b: waiting for the button label, then send
  if (s.step === 'broadcast_link_text') {
    const btnText = text;
    const linkUrl = s.linkUrl;
    const msgText = s.text;
    delete state[fromId];
    await runBroadcast(chatId, users, msgText, { inline_keyboard: [[{ text: btnText, url: linkUrl }]] });
    return res.status(200).json({ ok: true });
  }

  // Promo — auto generate
  if (s.step === 'promo_count') {
    const count = parseInt(text);
    if (!count || isNaN(count) || count < 1 || count > 50) { await send(chatId, '❌ Enter a number between 1 and 50:'); return res.status(200).json({ ok: true }); }
    s.count = count; s.step = 'promo_reward';
    await send(chatId, `🎟 Generating <b>${count}</b> codes\n\nEnter <b>MM$ reward</b> per code:`, { reply_markup: { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'promo_reward') {
    s.reward = parseInt(text);
    if (!s.reward || isNaN(s.reward)) { await send(chatId, `❌ Invalid. Enter MM$ reward:`); return res.status(200).json({ ok: true }); }
    s.step = 'promo_maxuses';
    await send(chatId, `Reward: <b>${s.reward} MM$</b>\n\nMax uses per code? (0 = unlimited):`);
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'promo_maxuses') {
    const maxUses = parseInt(text) || 9999;
    delete state[fromId];
    const expireAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24hr
    const generated = [];
    for (let i = 0; i < s.count; i++) {
      const code = String(Math.floor(100000 + Math.random() * 900000)); // 6-digit
      await promos.insertOne({ code, reward: s.reward, currency: 'mm', maxUses, usedCount: 0, expiresAt: expireAt, createdAt: new Date() });
      generated.push(code);
    }
    const codeList = generated.map((c, i) => `${i+1}. <code>${c}</code>`).join('\n');
    await send(chatId,
      `✅ <b>${s.count} Promo Code(s) Created!</b>\n\n` +
      `💰 Reward: <b>${s.reward} MM$</b> each\n` +
      `👥 Max uses: <b>${maxUses}</b>\n` +
      `⏰ Expires: <b>24 hours</b>\n\n` +
      `📋 <b>Codes:</b>\n${codeList}`,
      { reply_markup: adminKb }
    );
    // 📢 send the new code(s) to ALL users automatically (runs in the background; you get a summary when done)
    const promoText = `🎁 <b>New Promo Code${generated.length > 1 ? 's' : ''}!</b>\n\n` +
      `${generated.map(c => `<code>${c}</code>`).join('\n')}\n\n` +
      `💰 <b>${s.reward} MM$</b> each · ⏰ valid 24 hours${maxUses < 9999 ? ` · first ${maxUses} users only` : ''}\n\n` +
      `Open the app → <b>Home</b> → <b>Promo Code</b> and enter ${generated.length > 1 ? 'a code' : 'the code'}.`;
    // 1) the channel post (a channel cannot show a web_app button, so it is a normal link button to the mini app)
    // The channel is shared with other projects' codes, so the game name is the FIRST line, right above the codes.
    const chanText = `🌾 <b>GRAM EDGE FARM</b> 🌾\n` +
      `🎁 <b>Promo Code${generated.length > 1 ? 's' : ''}</b>\n\n` +
      `${generated.map(c => `<code>${c}</code>`).join('\n')}\n\n` +
      `💰 <b>${s.reward} MM$</b> each\n⏰ Valid for <b>24 hours</b>${maxUses < 9999 ? `\n👥 First <b>${maxUses}</b> users only` : ''}\n\n` +
      `👉 Tap <b>Open Gram Edge Farm</b> below → <b>Home</b> → <b>Promo Code</b> → paste ${generated.length > 1 ? 'a code' : 'the code'} (tap a code to copy it).\n⚡ Be fast, codes run out!`;
    try {
      const cr = await send(PROMO_CHANNEL, chanText, { reply_markup: { inline_keyboard: [[{ text: '🌾 Open Gram Edge Farm', url: MINI_APP_URL }]] } });
      if (cr?.ok) await send(chatId, `📢 Posted in the promo channel ${PROMO_CHANNEL}`);
      else await send(chatId, `⚠️ <b>Could NOT post in ${escH(PROMO_CHANNEL)}</b>: ${escH(cr?.description || 'unknown error')}\n\nMake the bot an <b>admin</b> of that channel with the "Post messages" right. The codes above are saved and work in the app.`);
    } catch (e) {
      console.error('promo channel post failed:', e);
      await send(chatId, `⚠️ Could not post in the promo channel (network error). The codes above are saved and work in the app.`).catch(() => {});
    }
    // 2) the old broadcast to ALL users stays ON by default. Set PROMO_BROADCAST=off on the server to share codes in the channel only.
    if (String(process.env.PROMO_BROADCAST || 'on').toLowerCase() !== 'off')
      runBroadcast(chatId, users, promoText, { inline_keyboard: [[{ text: '🎁 Open Gram Edge Farm', web_app: { url: APP_URL } }]] }, { raw: true }).catch(e => console.error('promo broadcast failed:', e));
    return res.status(200).json({ ok: true });
  }

  // Task creation: title → category → verify → link/channel → logo → reward → quantity → confirm
  const cancelKb = { inline_keyboard: [[{ text: '◀️ Cancel', callback_data: 'a_menu' }]] };
  if (s.step === 'task_title') {
    s.title = text.slice(0, 80); s.step = 'task_category';
    await send(chatId, `📋 <b>Step 2/7</b>\n\nTitle: ✅ <b>${escH(s.title)}</b>\n\nPick the <b>category</b>:\n⭐ Exclusive: special / premium tasks\n📅 Daily: users can do it again every day\n🤝 Partner: partner projects`,
      { reply_markup: { inline_keyboard: [[{ text: '⭐ Exclusive', callback_data: 'tcat_exclusive' }, { text: '📅 Daily', callback_data: 'tcat_daily' }], [{ text: '🤝 Partner', callback_data: 'tcat_partner' }], [{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
    return res.status(200).json({ ok: true });
  }
  const logoPrompt = () => send(chatId, `🖼 <b>Step 5/7 — Logo</b>\n\nSend a <b>photo</b> or an <b>image link</b> (https://...) to show as the task logo, or skip.`,
    { reply_markup: { inline_keyboard: [[{ text: '⏭ Skip logo', callback_data: 'tlogo_skip' }], [{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
  if (s.step === 'task_link') {
    if (!/^https?:\/\/\S+$/i.test(text)) { await send(chatId, '❌ Send a valid link starting with https://', { reply_markup: cancelKb }); return res.status(200).json({ ok: true }); }
    s.link = text; s.channelId = null; s.step = 'task_logo';
    await logoPrompt();
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'task_channel') {
    let name = text.trim().replace(/^@/, '');
    const m = name.match(/t\.me\/([a-zA-Z0-9_]+)/); if (m) name = m[1];
    if (!/^[a-zA-Z0-9_]{4,}$/.test(name)) { await send(chatId, '❌ Send the @username of the channel/group (example: @mychannel).', { reply_markup: cancelKb }); return res.status(200).json({ ok: true }); }
    const chk = await checkBotAdmin('@' + name);
    if (!chk.ok) {
      await send(chatId, `❌ <b>${TASK_BOT} is not an admin in @${escH(name)}</b> (or the name is wrong).\n\nAdd the bot as admin there, then send the @username again.`, { reply_markup: cancelKb });
      return res.status(200).json({ ok: true });
    }
    s.channelId = '@' + name; s.link = `https://t.me/${name}`; s.step = 'task_logo';
    await send(chatId, `✅ Bot is admin in <b>${escH(chk.title || '@' + name)}</b>`);
    await logoPrompt();
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'task_logo') {
    if (!/^https:\/\/\S+$/i.test(text)) { await send(chatId, '❌ Send a photo, an https image link, or press Skip.', { reply_markup: { inline_keyboard: [[{ text: '⏭ Skip logo', callback_data: 'tlogo_skip' }]] } }); return res.status(200).json({ ok: true }); }
    s.logoUrl = text; s.step = 'task_reward';
    await send(chatId, `🖼 Logo saved ✅\n\n📋 <b>Step 6/7</b>\n\nEnter the <b>MM$ reward</b> per user (50,000 MM$ = $1):`, { reply_markup: cancelKb });
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'task_setlogo') {
    if (!/^https:\/\/\S+$/i.test(text)) { await send(chatId, '❌ Send a photo or an https image link.', { reply_markup: cancelKb }); return res.status(200).json({ ok: true }); }
    await tasks.updateOne({ id: s.taskId }, { $set: { logoUrl: text }, $unset: { logoFileId: '' } });
    delete state[fromId];
    await send(chatId, '🖼 Logo updated ✅', { reply_markup: adminKb });
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'task_reward') {
    s.reward = parseInt(text);
    if (!s.reward || isNaN(s.reward) || s.reward < 1) { await send(chatId, '❌ Invalid reward. Enter a number:'); return res.status(200).json({ ok: true }); }
    s.step = 'task_quantity';
    await send(chatId, `📋 <b>Step 7/7</b>\n\nHow many users can complete this task?\n(Enter a number, or <code>0</code> for unlimited):`, { reply_markup: cancelKb });
    return res.status(200).json({ ok: true });
  }
  if (s.step === 'task_quantity') {
    s.maxCompletions = Math.max(0, parseInt(text) || 0);
    s.step = 'task_confirm';
    const preview =
      `📋 <b>Task Preview</b>\n\n` +
      `Title: <b>${escH(s.title)}</b>\n` +
      `Category: <b>${CAT_LABEL[s.category]}</b>\n` +
      `Verify: <b>${s.verifyType === 'api' ? '📢 Channel/Group join (API) ' + escH(s.channelId) : '🔗 Link'}</b>\n` +
      `Link: ${escH(s.link)}\n` +
      `Logo: <b>${s.logoFileId || s.logoUrl ? 'yes' : 'none'}</b>\n` +
      `Reward: <b>${s.reward} MM$</b>\n` +
      `Max: <b>${s.maxCompletions || 'Unlimited'}</b>`;
    await send(chatId, preview, { reply_markup: { inline_keyboard: [[{ text: '✅ Confirm & publish', callback_data: 'tconfirm_yes' }], [{ text: '◀️ Cancel', callback_data: 'a_menu' }]] } });
    return res.status(200).json({ ok: true });
  }

  // Default — show menu
  await send(chatId, '👑 <b>Gram Edge Farm Admin Panel</b>', { reply_markup: adminKb });
  res.status(200).json({ ok: true });
}
