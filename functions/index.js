const functions = require("firebase-functions/v1");
// Регион функций — рядом с базой hostella (eur3); переезд из us-central1 07.12.2026
const FN_REGION = 'europe-west1';
const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue } = require('firebase-admin/firestore');
const crypto = require("crypto");

// Экранирование пользовательских значений для Telegram HTML parse_mode.
const escTgHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

// Санитизация целого HTML-сообщения для Telegram: экранируем ВСЁ, затем возвращаем
// только безопасные теги форматирования. Инъектированный <a href> и любые чужие
// теги остаются экранированными — не станут кликабельной ссылкой и не вызовут 400.
// Клиентское экранирование не граница безопасности: text присылает клиент (в т.ч.
// аноним), поэтому чистим на сервере, где сообщение реально уходит боту.
const TG_ALLOWED_TAGS = ['b', 'strong', 'i', 'em', 'u', 's', 'code', 'pre'];
const sanitizeTgHtml = (text) => {
  let s = escTgHtml(text);
  for (const tag of TG_ALLOWED_TAGS) {
    s = s.split(`&lt;${tag}&gt;`).join(`<${tag}>`).split(`&lt;/${tag}&gt;`).join(`</${tag}>`);
  }
  return s;
};

// Сравнение строк за константное время (защита от timing-атак).
const safeEqual = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

// Load environment variables from .env.local (for local development)
if (process.env.NODE_ENV !== 'production') {
  require('dotenv').config();
}

// firebase-admin 14: старое пространство имён (admin.auth() и admin.firestore) убрано — только модули.
if (!getApps().length) {
  initializeApp();
}

// Клиенты Vision и FirestoreAdmin создаются при первом вызове, а не при загрузке модуля:
// их gRPC-библиотеки тяжёлые и раньше удлиняли холодный старт КАЖДОЙ функции (shaleBotApi — 3–7 с, 05.12.2026).
let visionClient = null;
const getVisionClient = () => (visionClient ||= new (require("@google-cloud/vision").ImageAnnotatorClient)());

exports.scanPassport = functions
  .runWith({ 
    memory: "256MB", 
    timeoutSeconds: 60 
  })
  .https.onCall(async (data, context) => {

  if (!context.auth) {
    throw new functions.https.HttpsError("unauthenticated", "Authentication required.");
  }

  if (!data || !data.image) {
    throw new functions.https.HttpsError("invalid-argument", "Image data missing.");
  }
  // Ограничение размера base64: без него можно нагружать Vision API большими
  // изображениями (стоимость/таймаут). ~10 МБ base64 ≈ 7.5 МБ исходника.
  if (typeof data.image !== 'string' || data.image.length > 10 * 1024 * 1024) {
    throw new functions.https.HttpsError("invalid-argument", "Image too large.");
  }

  try {
    const request = {
      image: { content: data.image },
      features: [{ type: "TEXT_DETECTION" }],
    };

    const [result] = await getVisionClient().annotateImage(request);
    const fullText = result.fullTextAnnotation ? result.fullTextAnnotation.text : "";
    
    console.log("OCR Result Text:", fullText); // Debug log in Cloud Console

    // 1. Попытка найти MRZ (самый точный метод)
    let parsedData = parseMRZ(fullText);

    // 2. Если MRZ не дал результатов (или это ID-карта спереди), читаем визуальный текст
    if (!parsedData.passport || !parsedData.fullName) {
        console.log("MRZ failed, switching to Visual Parsing...");
        const visualData = parseVisualText(fullText);
        
        // Объединяем результаты (приоритет у непустых полей)
        parsedData = {
            fullName: parsedData.fullName || visualData.fullName,
            passport: parsedData.passport || visualData.passport,
            birthDate: parsedData.birthDate || visualData.birthDate,
            country: parsedData.country || visualData.country
        };
    }

    return { success: true, data: parsedData };

  } catch (error) {
    // Внутренние детали — только в лог; клиенту общий текст (не раскрываем стек/инфру).
    console.error("Vision API Error:", error);
    throw new functions.https.HttpsError("internal", "OCR failed.");
  }
});

// --- Парсер MRZ (Паспорта и ID-карты сзади) ---
function parseMRZ(text) {
  const lines = text.split('\n').map(l => l.trim().replace(/\s/g, ''));
  // Ищем строки с '<<'
  const mrzLines = lines.filter(l => l.includes('<<') && l.length > 25);
  
  let data = { fullName: "", passport: "", birthDate: "", country: "Узбекистан" };

  if (mrzLines.length === 0) return data;

  // Тип 1: Паспорт (2 строки ~44 символа)
  // Тип 2: ID-карта (3 строки ~30 символов)
  
  const lastLine = mrzLines[mrzLines.length - 1];
  const firstLine = mrzLines[0];

  // Извлечение Номера Документа (Обычно во второй строке для паспортов, в первой/третьей для ID)
  // Для паспортов (TD3): Строка 2, символы 1-9
  // Для ID (TD1): Строка 1, символы 6-14
  
  // Пробуем универсальный поиск номера (Буква + 7 цифр для паспорта, или 9 цифр для ID)
  const passportMatch = text.match(/([A-Z]{2}[0-9]{7})|([0-9]{9})/);
  if (passportMatch) data.passport = passportMatch[0];

  // Дата рождения (YYMMDD) - обычно в последней строке MRZ
  // Ищем 6 цифр подряд, за которыми следует контрольная цифра и пол (M/F)
  const dobMatch = lastLine.match(/([0-9]{6})[0-9][MF]/);
  if (dobMatch) {
      data.birthDate = parseDateYYMMDD(dobMatch[1]);
  }

  // Имя (обычно в первой строке после кода страны)
  // P<UZBSURNAME<<NAME
  // I<UZB...
  if (firstLine.includes('<<')) {
      const parts = firstLine.split('<<');
      // Часто в начале остается часть фамилии, если она не отделена.
      // Попробуем просто взять то, что разделено <<
      if (parts.length > 1) {
          let surname = parts[0].substring(5).replace(/</g, ''); // Грубая очистка
          let name = parts[1].replace(/</g, '');
          data.fullName = `${surname} ${name}`.trim();
      }
  }

  return data;
}

// --- Парсер Визуального Текста (ID-карты спереди) ---
function parseVisualText(text) {
    const lines = text.split('\n').map(l => l.trim());
    let data = { fullName: "", passport: "", birthDate: "", country: "Узбекистан" };

    // 1. Поиск Номера ID карты / Паспорта
    // Форматы: AA1234567 (Паспорт) или 001234567 (ID)
    // Ищем строку, похожую на номер, но игнорируем даты
    const passportRegex = /\b([A-Z]{2}[0-9]{7})\b|\b([0-9]{9})\b/; 
    const passportMatch = text.match(passportRegex);
    if (passportMatch) {
        data.passport = passportMatch[0];
    }

    // 2. Поиск Даты Рождения
    // Ключевые слова: "Date of birth", "Tug'ilgan sanasi", "Дата рождения"
    // Или просто формат DD.MM.YYYY
    const dateRegex = /\b(\d{2})[./-](\d{2})[./-](\d{4})\b/;
    const dateMatch = text.match(dateRegex);
    if (dateMatch) {
        // Проверяем, что это не дата выдачи (обычно дата рождения идет раньше или имеет подпись)
        // Для простоты берем первую найденную дату, которая похожа на ДР (год < 2020)
        if (parseInt(dateMatch[3]) < 2025 && parseInt(dateMatch[3]) > 1900) {
             data.birthDate = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
        }
    }

    // 3. Поиск Имени и Фамилии
    // Обычно идут ПОСЛЕ слов "Surname/Familiyasi" и "Given Names/Ismi"
    // Или просто БОЛЬШИМИ БУКВАМИ
    
    let surname = "";
    let givenName = "";

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].toLowerCase();
        
        // Фамилия
        if (line.includes("surname") || line.includes("familiya")) {
            // Если фамилия на той же строке
            let temp = lines[i].replace(/Surname|Familiyasi|Familiya/gi, '').replace(/[:.]/g, '').trim();
            if (temp.length > 2) surname = temp;
            // Если на следующей строке (чаще всего)
            else if (lines[i+1] && isUpperCase(lines[i+1])) surname = lines[i+1];
        }

        // Имя
        if (line.includes("given name") || line.includes("ismi")) {
            let temp = lines[i].replace(/Given Names|Given Name|Ismi/gi, '').replace(/[:.]/g, '').trim();
            if (temp.length > 2) givenName = temp;
            else if (lines[i+1] && isUpperCase(lines[i+1])) givenName = lines[i+1];
        }
    }

    if (surname || givenName) {
        data.fullName = `${surname} ${givenName}`.trim().toUpperCase();
    } else {
        // Fallback: Ищем две строки подряд, написанные CAPS LOCK, которые не являются служебными
        // Это грубый метод, но работает для ID карт, где имя написано крупно
        const capsLines = lines.filter(l => isUpperCase(l) && l.length > 3 && !l.includes('REPUBLIC') && !l.includes('ID CARD'));
        if (capsLines.length >= 2) {
            // Обычно Фамилия выше Имени
            // data.fullName = `${capsLines[0]} ${capsLines[1]}`; 
        }
    }

    return data;
}

function parseDateYYMMDD(yymmdd) {
    let yy = parseInt(yymmdd.substring(0, 2));
    let mm = yymmdd.substring(2, 4);
    let dd = yymmdd.substring(4, 6);
    // 50 - пороговый год. Если 95 -> 1995, если 15 -> 2015
    let year = yy > 30 ? 1900 + yy : 2000 + yy;
    return `${year}-${mm}-${dd}`;
}

function isUpperCase(str) {
    return str === str.toUpperCase() && /[A-Z]/.test(str);
}

// --- TELEGRAM MESSAGE FUNCTION ---
// Reads recipients from Firestore settings/telegram, filters by notificationType
exports.sendTelegramMessage = functions.runWith({ secrets: ['TELEGRAM_BOT_TOKEN', 'KPP_BOT_TOKEN', 'SHALE_BOT_TOKEN'] }).https.onCall(async (data, context) => {
    if (!context.auth) {
        throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated to send messages');
    }
    if (!data || !data.text) {
        throw new functions.https.HttpsError('invalid-argument', 'Message text is required');
    }

    // Звать может любой клиент с анонимной сессией — ограничиваем частоту,
    // чтобы через приложение нельзя было устроить рассылку владельцу.
    const tgKey = 'tg_' + (context.auth?.uid || callerIp(context));
    const tgLimit = await rateLimit(tgKey, 120, 10 * 60 * 1000);
    if (!tgLimit.allowed) {
        throw new functions.https.HttpsError('resource-exhausted', 'Слишком много уведомлений подряд');
    }

    // Шале (hostel3) — все его события только в бот шале (владелец 05.12.2026),
    // боты хостелов их не получают. Получатели — settings/telegram.shale.chatIds.
    if (data.hostelId === 'hostel3' && !(Array.isArray(data.chatIds) && data.chatIds.length)) {
        const { getFirestore } = require('firebase-admin/firestore');
        const shDb = getFirestore('hostella');
        const s = await shDb.doc('artifacts/hostella-multi-v4/public/data/settings/telegram').get();
        const off = new Set((s.exists && s.data().shale?.disabledTypes) || []);
        if (data.notificationType && off.has(data.notificationType)) return { success: true, sent: 0, total: 0, skipped: 'type_disabled' };
        await require('./chaletFunctions').sendShale(shDb, sanitizeTgHtml(data.text), null, String(data.notificationType || 'other'));
        return { success: true, routed: 'shale' };
    }

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
        throw new functions.https.HttpsError('internal', 'Telegram bot not configured');
    }

    // Санитизируем на сервере: клиент (в т.ч. аноним) мог прислать произвольный
    // HTML (фишинг-ссылка <a href>). Разрешаем только теги форматирования.
    const safeText = sanitizeTgHtml(data.text);

    // If explicit chatIds override is provided (e.g. test sends), use main bot directly
    if (Array.isArray(data.chatIds) && data.chatIds.length > 0) {
        const results = await Promise.allSettled(data.chatIds.map(target => {
            const chatId = typeof target === 'string' ? target : target.chatId;
            const rawThreadId = typeof target === 'object' ? (target.threadId || '').toString().trim() : '';
            const tid = rawThreadId ? parseInt(rawThreadId, 10) : null;
            const payload = { chat_id: chatId, text: safeText, parse_mode: 'HTML' };
            if (tid && !isNaN(tid)) payload.message_thread_id = tid;
            return fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }).then(res => res.json()).then(json => ({ ok: json.ok, chatId }));
        }));
        const successful = results.filter(r => r.status === 'fulfilled' && r.value?.ok).length;
        return { success: successful > 0, sent: successful, total: data.chatIds.length };
    }

    // Read recipients from Firestore
    let settings = null;
    try {
        const APP_ID = 'hostella-multi-v4';
        const { getFirestore } = require('firebase-admin/firestore');
        const hostellaDb = getFirestore('hostella');
        const settingsSnap = await hostellaDb
            .doc(`artifacts/${APP_ID}/public/data/settings/telegram`)
            .get();
        settings = settingsSnap.exists ? settingsSnap.data() : null;
    } catch (e) {
        console.error('Failed to read Telegram settings:', e.message);
        return { success: false, sent: 0, total: 0, skipped: 'settings_error', error: e.message };
    }

    const notificationType = data.notificationType || null;
    const disabledTypes = new Set(settings?.disabledTypes || []);

    // ── Типы, которые уходят ТОЛЬКО через бот регистраций ────────────────────
    // Привязки типа к боту раньше не было вовсе: оба бота фильтровались одним
    // правилом «получатель подписан на всё, что явно не отключил»
    // (notifications[type] !== false). Отсутствующий ключ считался подпиской,
    // поэтому КАЖДЫЙ новый тип молча включался всем, кто настраивался до его
    // появления. Типы регистрации добавили позже получателей основного бота —
    // и регистрации полетели во все каналы, хотя их никто не включал.
    //
    // Список можно переопределить в настройках (registrationBotTypes),
    // по умолчанию — регистрации, КПП и кадастр.
    const DEFAULT_REGISTRATION_BOT_TYPES = [
        'registration', 'registrationExtend', 'registrationRemove',
        'kppAlert', 'cadastreNew', 'cadastreExpiring',
    ];
    const registrationBotTypes = new Set(
        Array.isArray(settings?.registrationBotTypes) && settings.registrationBotTypes.length
            ? settings.registrationBotTypes
            : DEFAULT_REGISTRATION_BOT_TYPES
    );
    const isRegistrationOnly = !!notificationType && registrationBotTypes.has(notificationType);

    // If this notification type is globally disabled, skip
    if (notificationType && disabledTypes.has(notificationType)) {
        return { success: true, sent: 0, total: 0, skipped: 'type_disabled' };
    }

    // ── Build sends: [ { token, target } ] ───────────────────────────────────
    const sends = [];

    // 1. Main bot recipients — кроме типов, закреплённых за ботом регистраций.
    const mainRecipients = isRegistrationOnly ? [] : (settings?.recipients || []).filter(r => {
        if (!r.active || !r.telegramId) return false;
        if (notificationType) return r.notifications?.[notificationType] !== false;
        return true;
    });
    for (const r of mainRecipients) {
        sends.push({ token: botToken, chatId: r.telegramId, threadId: r.threadId || null });
    }

    // 2. KPP-bot recipients — токен из Secret Manager (KPP_BOT_TOKEN), НЕ из
    // Firestore settings (там его читал любой аноним, C5). Список получателей
    // (kppBotRecipients) остаётся в settings — это не секрет, только chatId.
    const kppToken = String(process.env.KPP_BOT_TOKEN || '').trim();
    if (kppToken) {
        const kppRecipients = (settings?.kppBotRecipients || []).filter(r => {
            if (!r.active || !r.telegramId) return false;
            if (notificationType) return r.notifications?.[notificationType] !== false;
            return true;
        });
        for (const r of kppRecipients) {
            sends.push({ token: kppToken, chatId: r.telegramId, threadId: r.threadId || null });
        }
    }

    if (sends.length === 0) {
        if (isRegistrationOnly) {
            // Специально не откатываемся на основной бот: молчаливый откат вернул бы
            // ровно ту рассылку во все каналы, ради которой правило и вводилось.
            console.warn(`[telegram] ${notificationType}: бот регистраций не настроен — уведомление не отправлено`);
            return { success: true, sent: 0, total: 0, skipped: 'no_registration_bot_recipients' };
        }
        return { success: true, sent: 0, total: 0, skipped: 'no_recipients' };
    }

    const results = await Promise.allSettled(
        sends.map(({ token, chatId, threadId }) => {
            const rawThreadId = (threadId || '').toString().trim();
            const tid = rawThreadId ? parseInt(rawThreadId, 10) : null;
            const payload = { chat_id: chatId, text: safeText, parse_mode: 'HTML' };
            if (tid && !isNaN(tid)) payload.message_thread_id = tid;
            console.log(`Sending to chatId=${chatId} threadId=${tid ?? 'none'}`);
            return fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }).then(res => res.json()).then(json => {
                if (!json.ok) {
                    console.error(`Telegram error chatId=${chatId}: ${json.error_code} — ${json.description}`);
                    return { ok: false, chatId, errorCode: json.error_code, description: json.description };
                }
                return { ok: true, chatId };
            });
        })
    );

    const successful = results.filter(r => r.status === 'fulfilled' && r.value?.ok).length;
    const failed = results
        .filter(r => r.status === 'fulfilled' && !r.value?.ok)
        .map(r => ({ chatId: r.value.chatId, code: r.value.errorCode, msg: r.value.description }));
    const errors = results.filter(r => r.status === 'rejected').map(r => r.reason?.message);

    console.log(`Telegram [${notificationType || 'manual'}]: ${successful}/${sends.length} sent`, failed.length ? { failed } : '');
    // Получатель недоступен (бота удалили из чата, «chat not found»…) — в журнал ошибок
    for (const f of failed) {
        await errorLogLib.logServerError(authDb(), authBase(), {
            kind: 'telegram', context: 'telegram.recipient',
            message: `${f.code || ''} — ${f.msg || ''}`, details: { chatId: String(f.chatId || ''), type: notificationType || 'manual' },
        }, FieldValue);
    }

    return { success: successful > 0, sent: successful, total: sends.length, failed, errors };
});

// ─────────────────────────────────────────────────────────────────────────────
// getAvailability — public HTTP endpoint for the booking widget
// Returns booked date ranges from Firestore for a given hostel + bed type.
// Query params: hostelId, bedType, months (default=3)
// ─────────────────────────────────────────────────────────────────────────────
exports.getAvailability = functions.https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }

    const { hostelId, bedType } = req.query;
    if (!hostelId || !bedType) {
        res.status(400).json({ ok: false, error: 'hostelId and bedType required' });
        return;
    }
    // Только хостелы. Шале (hostel3) — своя система, сайту/боту хостелов не видна (владелец 05.12.2026)
    if (hostelId !== 'hostel1' && hostelId !== 'hostel2') {
        res.status(400).json({ ok: false, error: 'unknown hostelId' });
        return;
    }

    try {
        const { getFirestore } = require('firebase-admin/firestore');
        const hostellaDb = getFirestore('hostella');
        const APP_ID = 'hostella-multi-v4';

        // Fetch rooms to know capacity (needed to classify numeric bedIds as upper/lower)
        const roomsSnap = await hostellaDb
            .collection(`artifacts/${APP_ID}/public/data/rooms`)
            .where('hostelId', '==', hostelId)
            .get();

        const roomCapMap = {}; // roomId -> capacity
        roomsSnap.forEach(docSnap => {
            roomCapMap[docSnap.id] = parseInt(docSnap.data().capacity) || 0;
        });

        const snapshot = await hostellaDb
            .collection(`artifacts/${APP_ID}/public/data/guests`)
            .where('hostelId', '==', hostelId)
            .where('status', 'in', ['active', 'booking'])
            .get();

        const ranges = [];
        snapshot.forEach(docSnap => {
            const g = docSnap.data();
            if (!g.checkInDate || !g.checkOutDate) return;

            // Step 1: explicit bedType field
            let gBedType = g.bedType || null;

            // Step 2: infer from string bedId prefix (e.g. "upper-3")
            if (!gBedType && g.bedId && typeof g.bedId === 'string' && isNaN(g.bedId)) {
                const bl = g.bedId.toLowerCase();
                if (bl.startsWith('upper')) gBedType = 'upper';
                else if (bl.startsWith('lower')) gBedType = 'lower';
            }

            // Step 3: infer from numeric bedId + room capacity
            // App logic: bedNum <= ceil(cap/2) → lower, bedNum > ceil(cap/2) → upper
            if (!gBedType && g.bedId && g.roomId) {
                const cap    = roomCapMap[g.roomId] || 0;
                const bedNum = parseInt(g.bedId);
                if (cap > 0 && bedNum > 0) {
                    const mid = Math.ceil(cap / 2);
                    gBedType  = bedNum > mid ? 'upper' : 'lower';
                }
            }

            if (gBedType !== bedType) return;

            ranges.push({
                checkIn:   g.checkInDate,
                checkOut:  g.checkOutDate,
                bedsCount: g.bedsCount || 1,
            });
        });

        // «Мест нет» от кассира: закрытая ночь — дата заезда, на которую сайт не берёт брони
        const closed = (await noVacancyLib.readNoVacancy(hostellaDb, `artifacts/${APP_ID}/public/data`))[hostelId] || null;
        res.json({ ok: true, hostelId, bedType, count: ranges.length, ranges, noVacancy: closed });
    } catch (e) {
        console.error('getAvailability error:', e);
        res.status(500).json({ ok: false, error: e.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// getPublicAvailability — публичные данные для виджета брони БЕЗ PII.
// Раньше виджет читал всю коллекцию guests напрямую (паспорта, имена, телефоны
// уходили в браузер любого посетителя страницы брони, C6). Теперь отдаём только
// то, что нужно для календаря занятости: вместимость комнат, интервалы
// проживания (roomId + даты, без единого поля PII) и публичные промокоды.
// ─────────────────────────────────────────────────────────────────────────────
exports.getPublicAvailability = functions.https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
    try {
        const { getFirestore } = require('firebase-admin/firestore');
        const hostellaDb = getFirestore('hostella');
        const base = `artifacts/hostella-multi-v4/public/data`;
        const [roomsSnap, guestsSnap, promosSnap, noVacancy] = await Promise.all([
            hostellaDb.collection(`${base}/rooms`).get(),
            // Только незакрытые записи и только нужные поля: чтение всех гостей занимало до 15 с
            // на каждого посетителя сайта и загружало в функцию паспорта и телефоны без нужды.
            hostellaDb.collection(`${base}/guests`).where('status', '!=', 'checked_out')
                .select('status', 'roomId', 'checkInDate', 'checkInDateTime', 'checkOutDate').get(),
            hostellaDb.collection(`${base}/promos`).get(),
            noVacancyLib.readNoVacancy(hostellaDb, base),
        ]);
        // Шале (hostel3) — у него свой сайт и getChaletAvailability; сайту хостелов его дома не отдаём
        const rooms = roomsSnap.docs.filter(d => (d.data() || {}).hostelId !== 'hostel3').map(d => {
            const x = d.data() || {};
            return { id: d.id, hostelId: x.hostelId, capacity: parseInt(x.capacity ?? x.beds ?? x.totalBeds ?? x.numberOfBeds) || 0 };
        });
        const roomIds = new Set(rooms.map(r => r.id));
        // ТОЛЬКО интервалы проживания — без имени/паспорта/телефона.
        const stays = guestsSnap.docs.map(d => d.data() || {})
            .filter(g => g.status !== 'checked_out' && (g.checkInDate || g.checkInDateTime) && g.checkOutDate && roomIds.has(g.roomId))
            .map(g => ({ roomId: g.roomId, checkInDate: g.checkInDate || g.checkInDateTime, checkOutDate: g.checkOutDate }));
        // Только активные промо и только нужные поля — не сливаем публично весь
        // список кодов, счётчики использования и просроченные/выключенные акции.
        const promos = promosSnap.docs
            .map(d => ({ id: d.id, ...(d.data() || {}) }))
            .filter(p => p.active !== false)
            .map(p => ({ id: p.id, code: p.code, discount: p.discount, type: p.type }));
        res.set('Cache-Control', 'public, max-age=60');
        // noVacancy: { hostel1: { until, night } } — кассир отметил «мест нет» до 9:00
        res.json({ ok: true, rooms, stays, promos, noVacancy });
    } catch (e) {
        console.error('getPublicAvailability', e);
        res.status(500).json({ ok: false });
    }
});

// getPublicTariffs — цены и тарифы по времени для сайта hostella.uz и бота.
// Читает один документ настроек; что отдаём наружу — functions/lib/publicTariffs.js.
exports.getPublicTariffs = functions.https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
    try {
        const { getFirestore } = require('firebase-admin/firestore');
        const snap = await getFirestore('hostella').doc('artifacts/hostella-multi-v4/public/data/settings/appConfig').get();
        res.set('Cache-Control', 'public, max-age=30');
        res.json({ ok: true, ...require('./lib/publicTariffs').publicTariffs(snap.exists ? snap.data() : {}) });
    } catch (e) {
        console.error('getPublicTariffs', e);
        res.status(500).json({ ok: false });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// createWebBooking — creates a guest/booking document in Firestore
// from the booking website so it appears instantly in the Hostella app.
// POST body (JSON): { fullName, phone, hostelId, bedType, bedsCount, checkIn,
//                    checkOut, nights, amount, pricePerDay, paymentMethod,
//                    paymentStatus, mysqlBookingId, comment }
// ─────────────────────────────────────────────────────────────────────────────
exports.createWebBooking = functions.runWith({ secrets: ['TELEGRAM_BOT_TOKEN'] }).https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
    if (req.method !== 'POST') { res.status(405).json({ ok: false, error: 'POST only' }); return; }

    // Точка публичная: без лимита с одного адреса можно засыпать бронями и
    // уведомлениями кассиров. 10 заявок за 10 минут — с запасом для живого сайта.
    const bookIp = trustedClientIp(req);
    const bookLimit = await rateLimit('book_' + bookIp, 10, 10 * 60 * 1000);
    if (!bookLimit.allowed) {
        res.set('Retry-After', String(bookLimit.retryAfterSec));
        res.status(429).json({ ok: false, error: 'too many requests' });
        return;
    }

    try {
        const d = req.body || {};

        if (!d.fullName || !d.checkIn || !d.checkOut || !d.hostelId) {
            res.status(400).json({ ok: false, error: 'fullName, checkIn, checkOut, hostelId are required' });
            return;
        }

        // ── Валидация/нормализация входа (эндпоинт публичный, без auth) ──────────
        const str = (v, max) => String(v ?? '').slice(0, max);
        const ci = new Date(d.checkIn);
        const co = new Date(d.checkOut);
        if (isNaN(ci.getTime()) || isNaN(co.getTime())) {
            res.status(400).json({ ok: false, error: 'invalid checkIn/checkOut date' });
            return;
        }
        if (co <= ci) {
            res.status(400).json({ ok: false, error: 'checkOut must be after checkIn' });
            return;
        }
        const hostelId = d.hostelId === 'hostel2' ? 'hostel2' : 'hostel1';
        const bedType  = d.bedType  === 'lower'   ? 'lower'   : 'upper';
        const clampInt = (v, min, max, def) => {
            const n = Math.floor(Number(v));
            if (!Number.isFinite(n)) return def;
            return Math.min(max, Math.max(min, n));
        };

        const { getFirestore } = require('firebase-admin/firestore');
        const hostellaDb = getFirestore('hostella');
        const APP_ID = 'hostella-multi-v4';

        const hostelLabel = hostelId === 'hostel2' ? 'Хостел №2' : 'Хостел №1';
        const bedLabel    = bedType  === 'lower'   ? 'Нижнее место' : 'Верхнее место';

        const guestDoc = {
            fullName:       str(d.fullName, 120),
            phone:          str(d.phone, 32),
            status:         'booking',
            hostelId,
            bedType,
            bedsCount:      clampInt(d.bedsCount, 1, 50, 1),
            checkInDate:    ci.toISOString(),
            checkOutDate:   co.toISOString(),
            days:           clampInt(d.nights, 1, 365, 1),
            totalPrice:     clampInt(d.amount, 0, 1e9, 0),
            pricePerDay:    clampInt(d.pricePerDay, 0, 1e9, 0),
            paidCash:       0,
            paidCard:       0,
            paidQR:         0,
            amountPaid:     0,
            comment:        str(d.comment, 500),
            paymentMethod:  ['cash', 'payme', 'click'].includes(d.paymentMethod) ? d.paymentMethod : 'cash',
            paymentStatus:  ['pending', 'paid'].includes(d.paymentStatus) ? d.paymentStatus : 'pending',
            mysqlBookingId: clampInt(d.mysqlBookingId, 0, 1e12, 0),
            source:         'website',
            createdAt:      new Date().toISOString(),
            createdBy:      'website',
        };

        const ref = await hostellaDb
            .collection(`artifacts/${APP_ID}/public/data/guests`)
            .add(guestDoc);

        // Telegram notification via existing sendTelegram function internals
        try {
            const botToken = process.env.TELEGRAM_BOT_TOKEN;
            if (botToken) {
                const settingsRef = hostellaDb.doc(`artifacts/${APP_ID}/public/data/settings/telegram`);
                const settingsSnap = await settingsRef.get();
                const settings     = settingsSnap.exists ? settingsSnap.data() : null;
                const recipients   = (settings?.recipients || []).filter(r =>
                    r.active && r.telegramId && r.notifications?.checkin !== false
                );

                if (recipients.length > 0) {
                    const ciStr = ci.toLocaleDateString('ru');
                    const coStr = co.toLocaleDateString('ru');
                    const text = `🌐 <b>Онлайн-бронирование</b>\n`
                        + `👤 ${escTgHtml(guestDoc.fullName)}\n`
                        + `📞 ${escTgHtml(guestDoc.phone)}\n`
                        + `🏨 ${hostelLabel} · ${bedLabel} × ${guestDoc.bedsCount}\n`
                        + `📅 ${ciStr} → ${coStr} (${guestDoc.days} дн.)\n`
                        + `💰 ${guestDoc.totalPrice.toLocaleString('ru')} сум · ${guestDoc.paymentMethod === 'cash' ? 'Наличные' : guestDoc.paymentMethod === 'payme' ? 'Payme' : 'Click'}\n`
                        + `💬 ${escTgHtml(guestDoc.comment || '—')}\n`
                        + `🔖 MySQL #${guestDoc.mysqlBookingId || '—'}`;

                    await Promise.allSettled(recipients.map(r => {
                        const payload = { chat_id: r.telegramId, text, parse_mode: 'HTML' };
                        if (r.threadId) payload.message_thread_id = parseInt(r.threadId, 10);
                        return fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(payload),
                        });
                    }));
                }
            }
        } catch (tgErr) {
            console.warn('Telegram notification failed (non-fatal):', tgErr.message);
        }

        res.json({ ok: true, firestoreId: ref.id });
    } catch (e) {
        console.error('createWebBooking error:', e);
        await alertOwnerError('Бронь с сайта (createWebBooking)', e);
        res.status(500).json({ ok: false, error: e.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// Вход в приложение — проверка пароля НА СЕРВЕРЕ.
//
// Зачем: раньше клиент читал users.pass из Firestore и сверял пароль сам. Значит
// любой, у кого есть публичный конфиг Firebase (он в бандле), мог анонимно войти,
// выгрузить все хеши и перебрать их офлайн. Теперь:
//   • секрет лежит в userSecrets/{userId} — коллекция закрыта правилами наглухо;
//   • проверка идёт здесь, с ограничением числа попыток (см. lib/authPolicy);
//   • старый формат (SHA-256 / plaintext в users.pass) принимается один раз и
//     сразу перехешируется в PBKDF2 (upgrade-on-login).
//
// Поле users.pass пока НЕ удаляем: кассы обновляются не мгновенно, старым сборкам
// оно ещё нужно для входа. Удаление — отдельным релизом, см. SECURITY.md.
// ─────────────────────────────────────────────────────────────────────────────
const AUTH_APP_ID = 'hostella-multi-v4';
const authPolicy = require('./lib/authPolicy');
const passwordLib = require('./lib/password');
const errorLogLib = require('./lib/errorLog');
const noVacancyLib = require('./lib/noVacancy');

const authDb = () => {
    const { getFirestore } = require('firebase-admin/firestore');
    return getFirestore('hostella');
};
const authBase = () => `artifacts/${AUTH_APP_ID}/public/data`;
const throttleRef = (db, key) => db.doc(`${authBase()}/authThrottle/${encodeURIComponent(key)}`);

/** Ключ троттлинга по IP вызова (за прокси Firebase — x-forwarded-for). */
const trustedClientIp = (req) => {
    const fwd = req?.headers?.['x-forwarded-for'];
    const chain = (Array.isArray(fwd) ? fwd.join(',') : (fwd || ''))
        .split(',').map((s) => s.trim()).filter(Boolean);
    // Берём ПЕРВЫЙ (клиентский) адрес XFF — документированный клиентский IP на
    // Cloud Functions gen1. Он подделываем (атакующий может обходить СВОЙ лимит),
    // но не сталкивает разных пользователей в один бакет — в отличие от «последнего»
    // хопа, который на gen1 = постоянный фронтенд Google и глобально заблокировал бы
    // всех. Перебор конкретного аккаунта всё равно ограничен ключом login_<login>.
    // Полноценный устойчивый к спуфингу лимит — при переезде на gen2 / captcha.
    return chain.length ? chain[0] : (req?.ip || 'unknown');
};

const callerIp = (context) => `ip_${trustedClientIp(context?.rawRequest)}`;

/** Бросает resource-exhausted, если ключ заблокирован. Возвращает состояния для записи. */
async function assertNotThrottled(db, keys, now) {
    const states = {};
    for (const key of keys) {
        const snap = await throttleRef(db, key).get();
        const res = authPolicy.checkAttempt(snap.exists ? snap.data() : null, now);
        if (!res.allowed) {
            throw new functions.https.HttpsError(
                'resource-exhausted',
                authPolicy.lockMessage(res.retryAfterSec),
                { retryAfterSec: res.retryAfterSec },
            );
        }
        states[key] = res.state;
    }
    return states;
}

async function noteFailure(db, keys, states, now) {
    await Promise.all(keys.map(key => {
        const { state } = authPolicy.registerFailure(states[key], now);
        return throttleRef(db, key).set(state, { merge: false });
    }));
}

async function noteSuccess(db, keys) {
    await Promise.all(keys.map(key => throttleRef(db, key).set(authPolicy.registerSuccess(), { merge: false })));
}

// Служебный супер-аккаунт. Раньше его пароль сверялся на клиенте с хешем из бандла,
// а хеш по умолчанию — sha256('super'), то есть у всех, кто не задал свой, работал
// вход Super/super с полными правами. Теперь проверка только здесь и только против
// заданного секрета; общеизвестный дефолт не принимается никогда.
const SUPER_LOGIN = 'Super';
const KNOWN_DEFAULT_SUPER_HASH = '73d1b1b1bc1dabfb97f216d897b7968e44b06457920f00f2dc6c1ed3be25ad4c';
// Идентификаторы вида __xxx__ Firestore считает служебными и не даёт создавать
const SUPER_SECRET_ID = 'super-account';

// Кастомный токен Firebase Auth с claims (role, hostelId) — фундамент перехода с
// анонимного входа на реальную аутентификацию. НИКОГДА не бросает: при сбое
// (напр. у сервис-аккаунта нет роли Token Creator) возвращает null, и клиент
// остаётся на анонимной сессии — вход не ломается. Правила пока не требуют claims.
async function mintClaimsToken(uid, role, hostelId) {
    try {
        return await getAuth().createCustomToken(String(uid), {
            hostellaRole: String(role || 'cashier'),
            hostellaHostel: String(hostelId || ''),
        });
    } catch (e) {
        console.error('[auth] createCustomToken failed:', e.message);
        return null;
    }
}

async function authenticateSuper(db, password, now, keys, states) {
    const denied = () => new functions.https.HttpsError('permission-denied', 'Неверный логин или пароль');

    const secretRef = db.doc(`${authBase()}/userSecrets/${SUPER_SECRET_ID}`);
    const secretSnap = await secretRef.get();
    const bySecret = secretSnap.exists && passwordLib.verifyAgainstSecret(password, secretSnap.data());

    if (!bySecret) {
        // Ожидаемый хеш — ТОЛЬКО из Secret Manager (SUPER_PASSWORD_HASH). Раньше при
        // пустом env читался superPassHash из settings/appConfig, а он анонимно
        // ЗАПИСЫВАЕМ — атакующий подставлял свой хеш, входил супером и перезаписывал
        // секрет владельца (zero-to-super + лок-аут). Fallback на settings удалён.
        const envHash = String(process.env.SUPER_PASSWORD_HASH || '').trim().toLowerCase();
        if (!envHash || envHash === KNOWN_DEFAULT_SUPER_HASH) {
            if (secretSnap.exists) {
                await noteFailure(db, keys, states, now);
                throw denied();
            }
            throw new functions.https.HttpsError(
                'failed-precondition',
                'Супер-аккаунт не настроен: задайте секрет SUPER_PASSWORD_HASH (firebase functions:secrets:set) и привяжите к функции.',
            );
        }
        if (!passwordLib.verifyLegacy(password, envHash)) {
            await noteFailure(db, keys, states, now);
            throw denied();
        }
        const secret = passwordLib.hashPassword(password);
        await secretRef.set({ ...secret, updatedAt: new Date().toISOString() });
    }

    await noteSuccess(db, keys);
    const customToken = await mintClaimsToken(SUPER_SECRET_ID, 'super', 'all');
    return { user: { id: SUPER_SECRET_ID, name: 'Super Admin', login: SUPER_LOGIN, role: 'super', hostelId: 'all' }, customToken };
}

/**
 * Немедленный алерт владельцу о серверной ошибке.
 * Раньше сбои функций уходили только в логи Cloud Console — владелец о них
 * не узнавал вовсе. Шлём напрямую в Telegram, без очередей и БД-посредников.
 * Дедупликация: одинаковая ошибка не чаще раза в 10 минут (счётчик в authThrottle).
 */
async function alertOwnerError(context, err, extra = {}) {
    // В общий журнал ошибок (экран «Ошибки» у супера, вечерняя сводка)
    await errorLogLib.logServerError(authDb(), authBase(), {
        kind: 'function', context, message: String(err?.message || err || ''), details: extra, severity: 'critical',
    }, FieldValue);
    try {
        const botToken = process.env.TELEGRAM_BOT_TOKEN;
        if (!botToken) return;

        const db = authDb();
        const cfgSnap = await db.doc(`${authBase()}/settings/appConfig`).get();
        const cfg = cfgSnap.exists ? cfgSnap.data() : {};
        if (cfg.errorAlertsEnabled === false) return;
        const chatId = String(cfg.errorAlertChatId || process.env.ERROR_ALERT_CHAT_ID || '').trim();
        if (!chatId) return;

        const message = String(err?.message || err || 'неизвестная ошибка').slice(0, 400);
        const gate = await rateLimit('srverr_' + context + '_' + message.slice(0, 40), 1, 10 * 60 * 1000);
        if (!gate.allowed) return;   // о той же ошибке уже сообщили

        const lines = [
            '🛑 <b>Ошибка на сервере</b>',
            `📍 ${escTgHtml(context)}`,
            `💬 ${escTgHtml(message)}`,
        ];
        Object.entries(extra).forEach(([k, v]) => {
            if (v !== undefined && v !== null && v !== '') lines.push(`${escTgHtml(k)}: ${escTgHtml(String(v).slice(0, 120))}`);
        });
        lines.push(`🕒 ${new Date().toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' })}`);

        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: lines.join(String.fromCharCode(10)), parse_mode: 'HTML' }),
        });
    } catch (e) {
        console.warn('[alertOwnerError] не доставлено:', e.message);
    }
}

/**
 * Лимит частоты для публичных точек входа (без авторизации).
 * Считаем по ключу в той же коллекции authThrottle, что и попытки входа:
 * она закрыта правилами, поэтому счётчик нельзя обнулить с клиента.
 * Возвращает { allowed, retryAfterSec }.
 */
async function rateLimit(key, maxPerWindow, windowMs) {
    try {
        const db = authDb();
        const ref = throttleRef(db, key);
        const now = Date.now();
        return await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const cur = snap.exists ? snap.data() : null;
            const startedAt = Number(cur?.firstFailAt) || 0;
            const hits = Number(cur?.fails) || 0;
            if (!startedAt || now - startedAt > windowMs) {
                tx.set(ref, { fails: 1, firstFailAt: now, lockedUntil: 0 });
                return { allowed: true, retryAfterSec: 0 };
            }
            if (hits >= maxPerWindow) {
                return { allowed: false, retryAfterSec: Math.ceil((startedAt + windowMs - now) / 1000) };
            }
            tx.set(ref, { fails: hits + 1, firstFailAt: startedAt, lockedUntil: 0 });
            return { allowed: true, retryAfterSec: 0 };
        });
    } catch (e) {
        // Сбой счётчика не должен ронять рабочую операцию
        console.warn('[rateLimit] skipped:', e.message);
        return { allowed: true, retryAfterSec: 0 };
    }
}

exports.authenticateUser = functions.https.onCall(async (data, context) => {
    const login = String(data?.login || '').trim();
    const password = String(data?.password || '');
    if (!login || !password) {
        throw new functions.https.HttpsError('invalid-argument', 'Введите логин и пароль');
    }

    const db = authDb();
    const now = Date.now();
    const keys = [`login_${login.toLowerCase()}`, callerIp(context)];
    const states = await assertNotThrottled(db, keys, now);

    // Один и тот же ответ для «нет такого логина» и «неверный пароль» —
    // иначе перебором можно собрать список действующих логинов.
    const denied = () => new functions.https.HttpsError('permission-denied', 'Неверный логин или пароль');

    if (login.toLowerCase() === SUPER_LOGIN.toLowerCase()) {
        return authenticateSuper(db, password, now, keys, states);
    }

    const usersSnap = await db.collection(`${authBase()}/users`).get();
    // Удалённый сотрудник (deleted) остаётся в базе ради имён в отчётах — входа нет
    const userDoc = usersSnap.docs.find(d => !d.data()?.deleted && String(d.data()?.login || '').toLowerCase() === login.toLowerCase());

    if (!userDoc) {
        await noteFailure(db, keys, states, now);
        throw denied();
    }

    const userData = userDoc.data();
    const secretSnap = await db.doc(`${authBase()}/userSecrets/${userDoc.id}`).get();
    const secretData = secretSnap.exists ? secretSnap.data() : null;
    const { match, needsUpgrade } = passwordLib.verifyPassword(password, {
        secret: secretData,
        // Легаси-хеш: сначала из ЗАКРЫТОЙ userSecrets.legacyPass (аноним её не
        // читает), затем — из users.pass (свежесозданные до первого входа).
        legacyPass: (secretData && secretData.legacyPass) || userData.pass,
    });

    if (!match) {
        await noteFailure(db, keys, states, now);
        throw denied();
    }

    if (needsUpgrade) {
        const secret = passwordLib.hashPassword(password);
        await db.doc(`${authBase()}/userSecrets/${userDoc.id}`)
            .set({ ...secret, updatedAt: new Date().toISOString() });
        // Самолечение: убираем читаемый легаси-хеш из users, чтобы аноним не мог
        // его прочитать и перебрать по словарю. Любой pass исчезает при 1-м входе.
        if (userData.pass !== undefined) {
            try { await userDoc.ref.update({ pass: FieldValue.delete() }); } catch (e) { /* ignore */ }
        }
    }

    await noteSuccess(db, keys);

    const { pass: _pass, ...safeUser } = userData;
    const customToken = await mintClaimsToken(userDoc.id, safeUser.role, safeUser.hostelId);
    return { user: { id: userDoc.id, ...safeUser }, customToken };
});

// ── Одноразовая миграция: убрать читаемый users.pass ──────────────────────────
// Легаси-хеш users.pass лежал в анонимно читаемой коллекции users (sha256 слабых
// паролей → вход админом за минуту). Переносим его в ЗАКРЫТУЮ userSecrets.legacyPass
// и удаляем из users. Вход по легаси продолжает работать (authenticateUser читает
// legacyPass из userSecrets). Идемпотентна и самозатухает: когда pass ни у кого не
// осталось — no-op. Gated секретом ADMIN_STATS_PASSWORD в заголовке x-admin-secret.
exports.migrateLegacyPass = functions
    .runWith({ secrets: ['ADMIN_STATS_PASSWORD'] })
    .https.onRequest(async (req, res) => {
        const expected = process.env.ADMIN_STATS_PASSWORD || '';
        const got = req.get('x-admin-secret') || '';
        if (!expected || !safeEqual(got, expected)) { res.status(401).send('unauthorized'); return; }
        const db = authDb();
        const usersSnap = await db.collection(`${authBase()}/users`).get();
        let moved = 0, cleared = 0, skipped = 0;
        for (const d of usersSnap.docs) {
            const data = d.data() || {};
            if (data.pass === undefined || data.pass === null) { skipped++; continue; }
            const secRef = db.doc(`${authBase()}/userSecrets/${d.id}`);
            const secSnap = await secRef.get();
            const sec = secSnap.exists ? secSnap.data() : {};
            // Легаси-хеш кладём только если нет современного секрета и legacyPass ещё нет
            if (!sec.hash && sec.legacyPass === undefined) {
                await secRef.set({ legacyPass: String(data.pass) }, { merge: true });
                moved++;
            }
            await d.ref.update({ pass: FieldValue.delete() });
            cleared++;
        }
        res.json({ ok: true, moved, cleared, skipped, total: usersSnap.size });
    });

/**
 * Установить пароль пользователя. Право: сам пользователь либо admin/super
 * (роль проверяется по базе, а не по тому, что прислал клиент).
 */
exports.setUserPassword = functions.https.onCall(async (data, context) => {
    const targetId = String(data?.userId || '').trim();
    const newPassword = String(data?.newPassword || '');
    const actorLogin = String(data?.actorLogin || '').trim();
    const actorPassword = String(data?.actorPassword || '');

    if (!targetId || newPassword.length < 6) {
        throw new functions.https.HttpsError('invalid-argument', 'Пароль слишком короткий (минимум 6 символов)');
    }

    const db = authDb();
    const now = Date.now();
    const keys = [`login_${actorLogin.toLowerCase()}`, callerIp(context)];
    const states = await assertNotThrottled(db, keys, now);

    // Кто просит — подтверждает себя своим же паролем (сессии на клиенте, доверять им нельзя)
    const usersSnap = await db.collection(`${authBase()}/users`).get();
    const actorDoc = usersSnap.docs.find(d => !d.data()?.deleted && String(d.data()?.login || '').toLowerCase() === actorLogin.toLowerCase());
    if (!actorDoc) {
        await noteFailure(db, keys, states, now);
        throw new functions.https.HttpsError('permission-denied', 'Не удалось подтвердить права');
    }
    const actorSecret = await db.doc(`${authBase()}/userSecrets/${actorDoc.id}`).get();
    const actorOk = passwordLib.verifyPassword(actorPassword, {
        secret: actorSecret.exists ? actorSecret.data() : null,
        legacyPass: actorDoc.data().pass,
    }).match;
    if (!actorOk) {
        await noteFailure(db, keys, states, now);
        throw new functions.https.HttpsError('permission-denied', 'Не удалось подтвердить права');
    }

    const actorRole = actorDoc.data().role;
    const isSelf = actorDoc.id === targetId;
    if (!isSelf && actorRole !== 'admin' && actorRole !== 'super') {
        throw new functions.https.HttpsError('permission-denied', 'Менять чужой пароль может только администратор');
    }

    const secret = passwordLib.hashPassword(newPassword);
    await db.doc(`${authBase()}/userSecrets/${targetId}`)
        .set({ ...secret, updatedAt: new Date().toISOString() });

    await noteSuccess(db, keys);
    return { ok: true };
});

// Admin Stats Password Verification
// Secure password check for admin-stats.html
exports.verifyAdminPassword = functions.runWith({ secrets: ['ADMIN_STATS_PASSWORD'] }).https.onCall(async (data, context) => {
    const submittedPassword = data?.password;
    const adminPassword = process.env.ADMIN_STATS_PASSWORD || 'NOT_SET';

    if (!submittedPassword || !adminPassword || adminPassword === 'NOT_SET') {
        throw new functions.https.HttpsError(
            'unavailable',
            'Password verification not configured'
        );
    }

    // Тот же лимит попыток, что и на входе кассира — пароль статистики тоже подбираем не дадим
    const db = authDb();
    const now = Date.now();
    // Per-IP ловит обычных, ГЛОБАЛЬНЫЙ ключ — тех, кто спуфит X-Forwarded-For
    // (иначе ротацией XFF идёт безлимитный перебор единственного admin-пароля).
    // Пароль один на всех, поэтому глобальный кап уместен; минорный DoS на
    // owner-фичу — меньшее зло, чем открытый брутфорс.
    const keys = ['adminStats_' + callerIp(context), 'adminStats'];
    const states = await assertNotThrottled(db, keys, now);

    // Compare passwords (constant-time)
    if (safeEqual(submittedPassword, adminPassword)) {
        await noteSuccess(db, keys);
        return { success: true, message: 'Password accepted' };
    } else {
        await noteFailure(db, keys, states, now);
        throw new functions.https.HttpsError(
            'permission-denied',
            'Invalid password'
        );
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// getFreeBeds — текущая свободность мест для n8n бота
//
// GET /getFreeBeds?key=YOUR_API_KEY
// GET /getFreeBeds?key=YOUR_API_KEY&hostelId=hostel1   (фильтр по хостелу)
//
// Возвращает:
// {
//   ok: true,
//   updatedAt: "2026-04-21T10:00:00.000Z",
//   total: { capacity: 30, occupied: 12, free: 18 },
//   hostels: {
//     hostel1: { name: "Хостел №1", capacity: 16, occupied: 7, free: 9 },
//     hostel2: { name: "Хостел №2", capacity: 14, occupied: 5, free: 9 }
//   },
//   rooms: [
//     { hostelId: "hostel1", roomNumber: "1", capacity: 8, occupied: 3, free: 5 },
//     ...
//   ]
// }
// ─────────────────────────────────────────────────────────────────────────────
exports.getFreeBeds = functions
    .runWith({ secrets: ['N8N_API_KEY'] })
    .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }

    // --- Проверка API-ключа ---
    // Только из заголовка: ключ в query-строке (?key=…) утекал бы в логи доступа,
    // Referer и прокси. Сравнение — константного времени (safeEqual).
    const apiKey = req.headers['x-api-key'] || '';
    const validKey = process.env.N8N_API_KEY;
    if (!validKey || validKey === 'NOT_SET') {
        res.status(503).json({ ok: false, error: 'API key not configured on server' });
        return;
    }
    if (!apiKey || !safeEqual(apiKey, validKey)) {
        res.status(401).json({ ok: false, error: 'Invalid or missing API key' });
        return;
    }

    try {
        const { getFirestore } = require('firebase-admin/firestore');
        const hostellaDb = getFirestore('hostella');
        const APP_ID = 'hostella-multi-v4';
        const basePath = `artifacts/${APP_ID}/public/data`;

        const hostelFilter = req.query.hostelId || null; // опциональный фильтр

        // 1. Загружаем все комнаты
        let roomsQuery = hostellaDb.collection(`${basePath}/rooms`);
        if (hostelFilter) roomsQuery = roomsQuery.where('hostelId', '==', hostelFilter);
        const roomsSnap = await roomsQuery.get();

        const rooms = {};
        roomsSnap.forEach(doc => {
            const d = doc.data();
            // Шале (hostel3) — отдельная система (свой сайт и бот, getChaletAvailability / shaleBotApi):
            // сайту и боту хостелов не отдаётся никогда, даже по ?hostelId=hostel3 (владелец 05.12.2026)
            if (d.hostelId === 'hostel3') return;
            rooms[doc.id] = {
                id: doc.id,
                hostelId: d.hostelId || 'hostel1',
                roomNumber: d.number || d.roomNumber || '?',
                capacity: parseInt(d.capacity) || 0,
                occupied: 0,
            };
        });

        // 2. Загружаем активных гостей (только status=active, прямо сейчас)
        let guestsQuery = hostellaDb.collection(`${basePath}/guests`)
            .where('status', '==', 'active');
        if (hostelFilter) guestsQuery = guestsQuery.where('hostelId', '==', hostelFilter);
        const guestsSnap = await guestsQuery.get();

        const now = new Date();
        guestsSnap.forEach(doc => {
            const g = doc.data();
            // Считаем занятыми всех активных гостей — в т.ч. просроченных,
            // которые ещё не выселены формально (авто-выселение могло не сработать).
            // Свободным место считается только если статус не 'active'.
            if (!g.roomId || !rooms[g.roomId]) return;
            rooms[g.roomId].occupied += 1;
        });

        // 3. Агрегируем по хостелам
        const HOSTEL_NAMES = { hostel1: 'Хостел №1', hostel2: 'Хостел №2' };
        const hostelStats = {};
        const roomList = [];

        Object.values(rooms).forEach(r => {
            const free = Math.max(0, r.capacity - r.occupied);
            roomList.push({
                hostelId: r.hostelId,
                roomNumber: r.roomNumber,
                capacity: r.capacity,
                occupied: r.occupied,
                free,
            });
            if (!hostelStats[r.hostelId]) {
                hostelStats[r.hostelId] = {
                    name: HOSTEL_NAMES[r.hostelId] || r.hostelId,
                    capacity: 0,
                    occupied: 0,
                    free: 0,
                };
            }
            hostelStats[r.hostelId].capacity += r.capacity;
            hostelStats[r.hostelId].occupied += r.occupied;
            hostelStats[r.hostelId].free     += free;
        });

        // 3б. «Мест нет» от кассира (до 9:00 утра): свободных мест у филиала ноль
        const noVacancy = await noVacancyLib.readNoVacancy(hostellaDb, basePath);
        Object.entries(hostelStats).forEach(([hid, h]) => {
            if (!noVacancy[hid]) return;
            h.free = 0;
            h.noVacancy = true;
            h.noVacancyUntil = noVacancy[hid].until;
        });

        // 4. Итого
        const totalCapacity = roomList.reduce((s, r) => s + r.capacity, 0);
        const totalOccupied = roomList.reduce((s, r) => s + r.occupied, 0);
        const totalFree     = Object.values(hostelStats).reduce((s, h) => s + h.free, 0);

        // Сортируем комнаты по хостелу, потом по номеру
        roomList.sort((a, b) => {
            if (a.hostelId !== b.hostelId) return a.hostelId.localeCompare(b.hostelId);
            return String(a.roomNumber).localeCompare(String(b.roomNumber), undefined, { numeric: true });
        });

        res.json({
            ok: true,
            updatedAt: now.toISOString(),
            total: { capacity: totalCapacity, occupied: totalOccupied, free: totalFree },
            hostels: hostelStats,
            noVacancy,
            rooms: roomList,
        });

    } catch (e) {
        console.error('getFreeBeds error:', e);
        res.status(500).json({ ok: false, error: e.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// Автоматический бэкап Firestore (именованная БД 'hostella')
// Ежедневно в 04:00 по Ташкенту экспортирует ВСЕ коллекции в GCS-бакет проекта
// по умолчанию, в папку firestore-backups/<timestamp>.
// Требует: план Blaze (уже включён, раз функции работают) и право экспорта у
// сервис-аккаунта функций (роль Editor у App Engine SA по умолчанию это покрывает).
// ─────────────────────────────────────────────────────────────────────────────
let firestoreAdminClientInst = null;
const getFirestoreAdminClient = () => (firestoreAdminClientInst ||= new (require("@google-cloud/firestore").v1.FirestoreAdminClient)());

exports.scheduledFirestoreBackup = functions.region(FN_REGION)
  .runWith({ memory: '256MB', timeoutSeconds: 540, secrets: ['TELEGRAM_BOT_TOKEN'] })
  .pubsub.schedule("0 4 * * *")
  .timeZone("Asia/Tashkent")
  .onRun(async () => {
    const projectId  = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
    const databaseId = "hostella";

    // Отдельный бакет в ЕВРОПЕ. База `hostella` живёт в eur3, а бакет Storage
    // по умолчанию — в us-east1: Google не выгружает базу в бакет другого
    // региона, и бэкап падал каждый день минимум с 12.09.2026 (PERMISSION_DENIED /
    // «bucket is in location us-east1»). Бакет создан 26.09.2026: EU, Nearline,
    // копии старше 30 дней удаляются правилом жизненного цикла.
    const bucketName = `${projectId}-backups`;

    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const outputUriPrefix = `gs://${bucketName}/firestore-backups/${ts}`;
    const firestoreAdminClient = getFirestoreAdminClient();
    const name = firestoreAdminClient.databasePath(projectId, databaseId);

    try {
      const [response] = await firestoreAdminClient.exportDocuments({
        name,
        outputUriPrefix,
        collectionIds: [], // [] = все коллекции
      });
      console.log(`✅ Firestore backup started: ${response.name} → ${outputUriPrefix}`);
      return response;
    } catch (err) {
      console.error("❌ Firestore backup failed:", err);
      // Молчаливый сбой бэкапа — самый опасный: о нём узнают, только когда
      // понадобится восстановление. Сообщаем сразу.
      await alertOwnerError('Автобэкап Firestore не выполнен', err);
      throw err;
    }
  });

// ─────────────────────────────────────────────────────────────────────────────
// Рабочие по договору (решение владельца 20.11.2026): не выселили до 00:00 —
// ещё сутки; сумма прибавляется к договору (ставка договора × сутки). Запуск в
// 00:01 и далее каждый час: сутки считаются от заезда (повтор безвреден), цена
// и тариф, записанные кассой, обнуляются — долг рабочего только в договоре.
// ─────────────────────────────────────────────────────────────────────────────
const contractWorkersLib = require('./contractWorkers');
/**
 * Вебхук основного бота — на функцию в регионе FN_REGION (переезд в Европу 07.12.2026).
 * Меняет адрес только если он указывает на нашу старую telegramWebhook в us-central1; пустой или чужой — не трогает.
 * Список типов обновлений сохраняется как был. Ключи бота не покидают сервер.
 */
async function ensureMainWebhook() {
    const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (!token || !secret) return;
    const project = process.env.GCLOUD_PROJECT || 'hostella-app-a1e07';
    const url = `https://${FN_REGION}-${project}.cloudfunctions.net/telegramWebhook`;
    const info = await (await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`)).json();
    const cur = String(info?.result?.url || '');
    if (cur === url || !/^https:\/\/us-central1-[a-z0-9-]+\.cloudfunctions\.net\/telegramWebhook$/.test(cur)) return;
    const body = { url, secret_token: secret };
    if (Array.isArray(info.result.allowed_updates) && info.result.allowed_updates.length) body.allowed_updates = info.result.allowed_updates;
    const r = await (await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })).json();
    console.log(`ensureMainWebhook: ${cur} → ${url}: ${r?.ok ? 'ok' : r?.description}`);
}
exports.contractWorkersMidnight = functions.region(FN_REGION)
  .runWith({ memory: '256MB', timeoutSeconds: 300, secrets: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET'] })
  .pubsub.schedule("1 * * * *")
  .timeZone("Asia/Tashkent")
  .onRun(async () => {
    try {
      const r = await contractWorkersLib.extendActiveWorkers(authDb(), authBase(), new Date());
      console.log(`contractWorkersMidnight: живущих ${r.total}, продлено ${r.changed}`);
      await ensureMainWebhook().catch(e => console.error('ensureMainWebhook:', e.message));
      return null;
    } catch (err) {
      console.error('contractWorkersMidnight failed:', err);
      await alertOwnerError('Продление рабочих по договору не выполнено', err);
      throw err;
    }
  });

// ─────────────────────────────────────────────────────────────────────────────
// Вечерняя сводка ошибок (решение владельца 29.10.2026): сразу в Telegram
// уходят только важные, остальное — одной сводкой за день в 21:00 по
// Ташкенту в канал ошибок из настроек. Нет ошибок — сообщения нет.
// ─────────────────────────────────────────────────────────────────────────────
exports.dailyErrorDigest = functions.region(FN_REGION)
  .runWith({ memory: '256MB', timeoutSeconds: 120, secrets: ['TELEGRAM_BOT_TOKEN'] })
  .pubsub.schedule("0 21 * * *")
  .timeZone("Asia/Tashkent")
  .onRun(async () => {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) return null;
    const db = authDb();
    const cfgSnap = await db.doc(`${authBase()}/settings/appConfig`).get();
    const cfg = cfgSnap.exists ? cfgSnap.data() : {};
    if (cfg.errorAlertsEnabled === false) return null;
    const chatId = String(cfg.errorAlertChatId || process.env.ERROR_ALERT_CHAT_ID || '').trim();
    if (!chatId) return null;

    const day = errorLogLib.dayKeyTashkent(new Date());
    const snap = await db.collection(`${authBase()}/errorLog`).where('day', '==', day).get();
    const text = errorLogLib.digestText(snap.docs.map((d) => d.data()), day, errorLogLib.ERROR_KINDS);
    if (!text) return null;
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000) + '\n\nПодробно — «Ошибки» в программе (супер).', parse_mode: 'HTML' }),
    });
    return null;
  });

// ─────────────────────────────────────────────────────────────────────────────
// Запрос на понижение цены: кассир отправляет запрос → Telegram с кнопками
// «Одобрить / Отклонить» → нажатие обрабатывается вебхуком telegramWebhook.
// ─────────────────────────────────────────────────────────────────────────────
const PRICE_APP_ID = 'hostella-multi-v4';
const PRICE_BASE = `artifacts/${PRICE_APP_ID}/public/data`;
const fmtMoneyRu = (n) => (Number(n) || 0).toLocaleString('ru-RU');

async function tgAnswerCallback(botToken, cbId, text) {
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: cbId, text: text || '', show_alert: false }),
    });
  } catch (e) { console.error('answerCallbackQuery', e.message); }
}

async function getPriceBotToken() {
  // Токен бота одобрения цены — из Secret Manager (PRICE_BOT_TOKEN), fallback на
  // общий TELEGRAM_BOT_TOKEN. Больше НЕ читается из Firestore settings: там его
  // мог прочитать любой аноним (C5). Настраивается через Secret Manager, не в UI.
  const pbt = String(process.env.PRICE_BOT_TOKEN || '').trim();
  return pbt || process.env.TELEGRAM_BOT_TOKEN;
}

exports.sendPriceRequest = functions.runWith({ secrets: ['TELEGRAM_BOT_TOKEN'] }).https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Требуется авторизация');
  }
  const botToken = await getPriceBotToken();
  if (!botToken) throw new functions.https.HttpsError('internal', 'Telegram bot not configured');

  const { requestId, guestName, roomNumber, hostelId, cashierName, currentPrice, requestedPrice, chatIds } = data || {};
  if (!requestId || !Array.isArray(chatIds) || chatIds.length === 0) {
    throw new functions.https.HttpsError('invalid-argument', 'requestId и chatIds обязательны');
  }
  const hostelName = { hostel1: 'Хостел №1', hostel2: 'Хостел №2', hostel3: 'Шале' }[hostelId] || 'Хостел №1';
  const lines = [
    '🔻 <b>Запрос на понижение цены</b>',
    `👤 Гость: <b>${escTgHtml(guestName || '—')}</b>`,
    `🏨 ${hostelName} · комната ${escTgHtml(roomNumber || '—')}`,
  ];
  if (Number(currentPrice) > 0) lines.push(`💵 Текущая цена: ${fmtMoneyRu(currentPrice)} сум/ночь`);
  lines.push(`🔻 Запрошенная: <b>${fmtMoneyRu(requestedPrice)} сум/ночь</b>`);
  lines.push(`👷 Кассир: ${escTgHtml(cashierName || '—')}`);
  lines.push('');
  lines.push('Разрешить эту цену?');
  const text = lines.join('\n');
  const reply_markup = {
    inline_keyboard: [[
      { text: '✅ Одобрить', callback_data: `pricereq:approve:${requestId}` },
      { text: '❌ Отклонить', callback_data: `pricereq:reject:${requestId}` },
    ]],
  };
  const results = await Promise.allSettled((chatIds || []).map(chatId =>
    fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: String(chatId), text, parse_mode: 'HTML', reply_markup }),
    }).then(r => r.json())
  ));
  const sent = results.filter(r => r.status === 'fulfilled' && r.value && r.value.ok).length;
  return { success: sent > 0, sent };
});

exports.telegramWebhook = functions.runWith({ secrets: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET'] }).https.onRequest(async (req, res) => {
  // Вебхук обрабатывает только pricereq-колбэки → используем токен бота цены.
  const botToken = await getPriceBotToken();

  // ── Проверка секретного токена вебхука ────────────────────────────────────
  // Без неё кто угодно, зная URL функции, может слать поддельные callback_query
  // и «одобрять» снижение цен. Токен задаётся при setWebhook (secret_token=…)
  // и приходит в заголовке X-Telegram-Bot-Api-Secret-Token.
  // Настройте env TELEGRAM_WEBHOOK_SECRET и пересоздайте вебхук с тем же secret_token.
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  // Fail-closed: без настроенного секрета вебхук НЕ обрабатывает запросы (иначе
  // любой, зная URL, подделывал бы «одобрение» снижения цен). Сравнение —
  // константного времени (safeEqual), чтобы не утекал секрет по таймингу.
  if (!expectedSecret) {
    console.error('[telegramWebhook] TELEGRAM_WEBHOOK_SECRET not set — refusing request');
    res.status(503).send('webhook not configured');
    return;
  }
  const gotSecret = req.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (!safeEqual(gotSecret, expectedSecret)) {
    console.warn('[telegramWebhook] rejected: bad secret token');
    res.status(401).send('unauthorized');
    return;
  }

  try {
    const update = req.body || {};
    const cb = update.callback_query;
    if (!cb) { res.status(200).send('ok'); return; }

    const m = /^pricereq:(approve|reject):(.+)$/.exec(cb.data || '');
    if (!m) { await tgAnswerCallback(botToken, cb.id, 'Неизвестное действие'); res.status(200).send('ok'); return; }
    const action = m[1];
    const requestId = m[2];

    const { getFirestore } = require('firebase-admin/firestore');
    const hostellaDb = getFirestore('hostella');
    const reqRef = hostellaDb.doc(`${PRICE_BASE}/priceRequests/${requestId}`);
    const snap = await reqRef.get();
    if (!snap.exists) { await tgAnswerCallback(botToken, cb.id, 'Заявка не найдена'); res.status(200).send('ok'); return; }
    const r = snap.data();
    if (r.status && r.status !== 'pending') {
      await tgAnswerCallback(botToken, cb.id, `Уже обработано: ${r.status === 'approved' ? 'одобрено' : 'отклонено'}`);
      res.status(200).send('ok'); return;
    }

    const approver = [cb.from && cb.from.first_name, cb.from && cb.from.last_name].filter(Boolean).join(' ')
      || (cb.from && cb.from.username) || String((cb.from && cb.from.id) || '');
    const nowIso = new Date().toISOString();

    if (action === 'approve') {
      await reqRef.update({ status: 'approved', decidedAt: nowIso, approvedBy: approver });
      if (r.guestId) {
        await hostellaDb.doc(`${PRICE_BASE}/guests/${r.guestId}`).update({
          updatedAt: FieldValue.serverTimestamp(), // кассы следят за правками по этому полю
          priceReductionAllowed: true,
          approvedPrice: Number(r.requestedPrice) || 0,
          priceRequestId: requestId,
        });
      }
      // Добавляем человека в постоянный список разрешённых (по паспорту) —
      // при повторном заселении запрос больше не показывается.
      const pKey = String(r.passport || '').replace(/\s/g, '').toUpperCase();
      if (pKey) {
        try {
          await hostellaDb.doc(`${PRICE_BASE}/priceWhitelist/${pKey}`).set({
            passport: r.passport || '',
            name: r.guestName || '',
            price: Number(r.requestedPrice) || 0,
            addedBy: approver,
            addedAt: nowIso,
            source: 'telegram',
          }, { merge: true });
        } catch (e) { console.error('whitelist write', e.message); }
      }
    } else {
      await reqRef.update({ status: 'rejected', decidedAt: nowIso, approvedBy: approver });
    }

    await tgAnswerCallback(botToken, cb.id, action === 'approve' ? '✅ Одобрено' : '❌ Отклонено');
    if (cb.message) {
      const tail = action === 'approve' ? `\n\n✅ <b>ОДОБРЕНО</b> · ${escTgHtml(approver)}` : `\n\n❌ <b>ОТКЛОНЕНО</b> · ${escTgHtml(approver)}`;
      await fetch(`https://api.telegram.org/bot${botToken}/editMessageText`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cb.message.chat.id, message_id: cb.message.message_id,
          text: (cb.message.text || 'Запрос на понижение цены') + tail, parse_mode: 'HTML',
        }),
      });
    }
    res.status(200).send('ok');
  } catch (e) {
    console.error('[telegramWebhook]', e);
    res.status(200).send('ok'); // всегда 200 — иначе Telegram будет ретраить
  }
});

// Реферальная программа (денежные бонусы за сутки приглашённого) — ./referralFunctions.js
Object.assign(exports, require("./referralFunctions"));

// Отчёт о приходе отдельным ботом одному человеку — ./incomeBotFunctions.js
Object.assign(exports, require("./incomeBotFunctions"));

// Хранилище сайта кадастра по филиалам (пароль ЭЦП, карты) — ./kadastrVault.js
Object.assign(exports, require("./kadastrVault"));

// Шале (hostel3): занятость домов и бронь для сайта шале — ./chaletFunctions.js
Object.assign(exports, require("./chaletFunctions")({ rateLimit, trustedClientIp, alertOwnerError }));
// Распознавание паспорта по фото через API ChatGPT (секрет OPENAI_API_KEY ставит владелец)
Object.assign(exports, require("./passportOcr")({ rateLimit }));

// ── Регион HTTP и callable — Европа, рядом с базой (eur3). В США функций нет с 10.12.2026
// (владелец: «удали американское всё»).
// Ловушка: если СОЗДАНИЕ функции упало на сборке, повторная выкладка не открывает её для вызовов
// (403 всем). Так с 07 по 10.12.2026 молчали уведомления. Лечится удалением и созданием заново.
for (const fn of Object.values(exports)) {
    // У HTTP/callable описание — обычное поле; у расписаний и триггеров — вычисляемое (его не трогаем вовсе)
    const d = fn && Object.getOwnPropertyDescriptor(fn, '__endpoint');
    const ep = d && 'value' in d ? d.value : null;
    if (ep && (ep.httpsTrigger || ep.callableTrigger)) ep.region = [FN_REGION];
}
