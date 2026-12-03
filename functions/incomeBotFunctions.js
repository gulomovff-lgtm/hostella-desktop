/**
 * incomeBotNotify — каждая новая оплата (payments) уходит отдельным ботом
 * одному человеку (владелец 03.12.2026). Текст — ./incomeReport.js.
 *
 *  • токен бота — секрет INCOME_BOT_TOKEN (Secret Manager), в базе его нет;
 *  • кому — settings/telegram.incomeBotChatIds (список Telegram id);
 *    settings/telegram.incomeBotActive === false — выключить, не трогая список;
 *  • какие филиалы — settings/telegram.incomeBotHostels (владелец 03.12.2026:
 *    только hostel2, Ниёзбек йули 39); пусто — все. Оплата без филиала не идёт.
 *  • человек должен один раз нажать «Start» у бота, иначе Telegram не даст писать.
 */
const functions = require('firebase-functions/v1');
const { incomeMessage, hostelAllowed } = require('./incomeReport');

const BASE = 'artifacts/hostella-multi-v4/public/data';
const fdb = () => require('firebase-admin/firestore').getFirestore('hostella');

const staffNameOf = async (db, p) => {
  try {
    if (p.staffId) {
      const u = await db.doc(`${BASE}/users/${p.staffId}`).get();
      if (u.exists && u.data()?.name) return u.data().name;
    }
    const login = p.admin || p.staffId;
    if (login) {
      const q = await db.collection(`${BASE}/users`).where('login', '==', String(login)).limit(1).get();
      if (!q.empty && q.docs[0].data()?.name) return q.docs[0].data().name;
    }
  } catch (e) { /* имя не критично */ }
  return '';
};

exports.incomeBotNotify = functions
  .runWith({ secrets: ['INCOME_BOT_TOKEN'] })
  .firestore.database('hostella')
  .document(`${BASE}/payments/{paymentId}`)
  .onCreate(async (snap) => {
    const p = snap.data() || {};
    const token = String(process.env.INCOME_BOT_TOKEN || '').trim();
    if (!token) return null;
    const db = fdb();
    const s = await db.doc(`${BASE}/settings/telegram`).get();
    const settings = s.exists ? s.data() : {};
    if (settings.incomeBotActive === false) return null;
    const chatIds = (Array.isArray(settings.incomeBotChatIds) ? settings.incomeBotChatIds : [])
      .map(x => String(x || '').trim()).filter(Boolean);
    if (!chatIds.length) return null;
    if (!hostelAllowed(p, settings.incomeBotHostels)) return null;
    const text = incomeMessage(p, await staffNameOf(db, p));
    if (!text) return null;
    for (const chatId of chatIds) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
        });
        const j = await res.json();
        if (!j.ok) console.error(`[incomeBot] chatId=${chatId}: ${j.error_code} — ${j.description}`);
      } catch (e) { console.error('[incomeBot]', e.message); }
    }
    return null;
  });
