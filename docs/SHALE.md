# Шале — третий филиал `hostel3`

Решение владельца 05.12.2026. Учёт общий с хостелами: оплаты, расходы, отчёты, долги, Excel, «Все филиалы».
Отдельно: брони с сайта шале, бот, менеджер, смена и касса.

## Модель

- Филиал — в реестре `src/constants/hostels.js` (`HOSTEL_INFO.hostel3`, `registration: false`, `kind: 'chalet'`).
  Новые списки филиалов брать оттуда, а не писать `['hostel1','hostel2']`.
- Дом = документ `rooms/chaletN` (`hostelId: 'hostel3'`, `kind: 'chalet'`, `capacity`/`maxGuests` 6).
  Бронь и заселение занимают дом целиком (проверка `houseConflict`, src/utils/chalet.js).
- Заселение (владелец 05.12.2026): выбирают, сколько человек (до 6), и заполняют паспорт КАЖДОГО
  (ФИО, паспорт, дата рождения, страна; телефон — у главного). Счёт один на дом и на людей не делится:
  главный — место 1, цена и оплата у него; остальные — спутники (`chaletCompanion`, `chaletMainId`,
  цена 0) на местах 2..N; у всех общий `chaletGroupId`, `guestsCount`. Окно — ChaletCheckInModal,
  запись — `handleChaletCheckIn` (useGuestActions). Выселение и продление главного действуют на весь дом.
- В «Номерах» дом — карточка ChaletRow (свободен / занят: кто, до какого числа, долг; ближайшие брони).
- Меню шале: без e-mehmon и «Понижения цены»; кадастр остаётся (регистрация шале — через кадастр, укажет владелец).
- Настройки шале — свои: в режиме шале «Настройки» показывают только блок шале и ChaletSettingsPanel
  (цены домов, выходные, вместимость, залог, предоплата, мин./макс. ночей, приём броней, допуслуги).
- Дома: `chalet1` 01 Хвоя, `chalet2` 02 Кедр, `chalet3` 03 Арча, `chalet4` 04 Пик.
- Настройки — `settings/hostelConfig.hostel3`: `checkInHour` 15, `checkOutHour` 12, `autoCheckoutEnabled: false`,
  `minNightsWeekend`, `maxNights` 21, `depositAmount` 1 000 000, `prepayShare` 0.3,
  `chalets.{id}.{name, price, weekendPrice, capacity}`, `extras.{bf,tub,tr,late}`.
  Пока записи нет — сервер берёт заглушки из `functions/chalet.js` (`DEFAULTS`).
- Завести дома и настройки: `node scripts/seed-shale.mjs` (просмотр), `--apply` — запись. Только по решению владельца.

## Уборка, завтраки, допуслуги (05.12.2026)

- Уборка: выезд главного гостя ставит дому `rooms/chaletN.cleanStatus: 'dirty'` (+ `dirtyAt`, `dirtyBy`).
  В «Номерах» у дома «🧹 Нужна уборка» и кнопка «Убрано» (`cleanStatus: 'clean'`, `cleanedAt`, `cleanedBy`).
  Окно заселения на сегодня предупреждает, если дом не убран (не запрещает).
- Допуслуги в окне заселения — из `hostelConfig.hostel3.extras` (завтрак за гостя за ночь, купель, трансфер,
  поздний выезд). Сумма = дом + допуслуги, расчёт `extrasQuote` = как `quoteChalet` сайта (тест).
  У главного: `extras`, `priceLines`, `chaletBreakfast` (сколько человек на завтрак), `guestsCount`.
- Завтраки: утро после каждой ночи (день заезда — нет, день выезда — да), `breakfastsOn`.
  Над домами — «☕ Завтраки сегодня: N чел.» по домам; на карточке дома — значки допуслуг.

## Распознавание паспорта (API ChatGPT)

- Функция `recognizePassport` (functions/passportOcr.js): только персонал, 60 фото / 10 мин на человека,
  фото не сохраняется. Ответ модели проверяется; если прочитана MRZ и сошлись контрольные цифры —
  номер, дата рождения, гражданство, срок берутся из MRZ.
- Ключ — секрет `OPENAI_API_KEY`, ставит владелец: `firebase functions:secrets:set OPENAI_API_KEY`,
  потом выкладка `recognizePassport`. Модель — `settings/ocr.model` (по умолчанию gpt-4.1-mini).
- Кнопка «Фото паспорта» у каждого гостя в окне шале (камера / файл со сканера / Ctrl+V картинки);
  в обычном заселении «фото» сначала идёт в ChatGPT, без ключа или при сбое — прежний Tesseract по MRZ.

## Без регистрации

`noRegistration('hostel3')` отключает: e-mehmon (заселение, оплата, сверка, добор, пересчёт, иностранцы),
напоминания и «ситуации» КПП. Кадастра у шале нет. Паспорт каждого заполняют для учёта (кто жил).

## Бронь держится 5 часов, двойная бронь, бот (05.12.2026)

- Бронь с сайта получает `holdUntil` = создание + `holdHours` (настройка «Держать бронь, ч», по умолчанию 5).
  Пока срок не вышел — даты заняты на сайте и в кассе. Подтверждение — оплатой в программе: окно брони
  → «Подтвердить оплатой» (нужна предоплата > 0) → `confirmedAt`, `holdUntil` убирается, платёж `purpose:'booking'`.
  Можно поправить дом, даты, сумму, допуслуги. Снятую за неуплату можно вернуть, если даты ещё свободны.
- Не подтвердили — сайт сразу (по времени) показывает даты свободными; `chaletHoldSweep` (каждые 10 мин)
  ставит `status:'cancelled', cancelReason:'unpaid'` (запись не удаляется) и пишет в бот персоналу и гостю.
- «Отменить бронь» у шале не удаляет запись: `status:'cancelled', cancelReason:'rejected'`; при предоплате
  кнопка напоминает, что возврат — отдельно. Брони персонала подтверждены сразу (`confirmedAt`, без срока).
- Занятость — одно правило на сервере и в кассе (`occupies`/`stayNights`, сторож tests/chalet-hold.test.mjs):
  живущий, не выехавший в срок, держит и сегодняшнюю ночь.
- Двойная бронь: замок дома `chaletLocks/{дом}` (`stays: {id: {in, out}}`) читается и пишется в каждой
  транзакции — сайт (createChaletBooking), касса (заселение, бронь, подтверждение, продление). Записи
  замка проверяются по самой записи гостя (выехал/отменён — выкидывается). Продление шале на ночь чужой
  брони — отказ. Проверено на эмуляторах: 10 одновременных броней одного дома — проходит одна; гонка
  касса ↔ сайт — всегда один победитель. Правило `chaletLocks` в firestore.rules — выкладывать вместе.
- Бот: уведомление о брони с кнопкой «🔄 Проверить актуальность» (обновляет статус в сообщении).
  Гость: ссылка `https://t.me/<бот>?start=SH-XXXXXX` (сайт получает `checkUrl`) или код в чат — бот
  показывает статус (без телефона), запоминает чат (`guestChatId`) и пишет гостю о подтверждении,
  отмене и снятии. Функции: `shaleBotWebhook` (секретный заголовок из ключа бота), `chaletBookingWatch`.
  Вебхук @Shaleuzbot ведёт PHP-бот сайта (hostella.uz/myshale.uz/bot/shale-bot.php); функции его НЕ ставят
  (`shaleBotSetup` удалена 07.12.2026). Имя бота `settings/telegram.shale.botUsername` запоминает chaletHoldSweep (getMe).
- Когда владелец создаст бота: `firebase functions:secrets:set SHALE_BOT_TOKEN`, вписать имя в
  `SHALE_SECRETS` (functions/chaletFunctions.js) и в `sendTelegramMessage` (index.js), выложить функции
  шале.

## Сайт шале (контракт с сессией сайта, `C:/Users/user/Shale/site`)

Проект `hostella-app-a1e07`, регион `us-central1`. CORS: hostella.uz, myshale.uz, www.myshale.uz, localhost/127.0.0.1:8765.

- `GET getChaletAvailability?from&to` → `{ ok, active, chalets:[{id,name,capacity,price,weekendPrice,minNightsWeekend}],
  busy:{chaletN:['YYYY-MM-DD',…]}, checkInHour, checkOutHour, holdHours, depositAmount, maxNights, currency, bot }`.
  Ночь занята: живущий, подтверждённая бронь, бронь с сайта до `holdUntil`. Без ПД, кэш 10 с.
- `POST createChaletBooking { chaletId, checkIn, checkOut, guests, fullName, phone, comment?, extras?, promo?:'offer', lang? }`
  → `{ ok, code:'SH-XXXXXX', total, nights, deposit, prepay, holdUntil, checkUrl|null }` или `{ ok:false, error }`
  (`busy | min_nights | bad_dates | too_many_guests | bad_request | rate_limited | closed`).
  Сумма — только на сервере (`quoteChalet`, совпадает с `quote()` сайта; тесты `tests/chalet.test.mjs`).
  Пересечение — в транзакции. Бронь: `guests` со `status:'booking'`, `source:'shaleuz'`, `bedId:'1'`, `guestsCount`,
  `priceLines`, `extras`, `depositPlanned`, `prepayPlanned`, `bookingCode`.
- Брони `source:'shaleuz'` попадают в окно «необработанные брони с сайта» у менеджера шале.

## Бот шале

- Бота владелец настроит позже. Тогда: секрет `SHALE_BOT_TOKEN` (ставит владелец:
  `firebase functions:secrets:set SHALE_BOT_TOKEN`), добавить его в `runWith({ secrets })` у
  `sendTelegramMessage` (index.js) и `createChaletBooking`, выложить обе. До этого сообщения шале
  никуда не уходят (в бот хостелов тоже).
- Получатели — `settings/telegram.shale.chatIds`; `shale.active: false` — выключить; `shale.disabledTypes` — типы, которые не слать.
- Клиент передаёт филиал уведомления (`sendTelegramMessage(..., hostelId)`; по умолчанию — выбранный филиал
  или свой у кассира, `setTelegramHostel`). Сервер отправляет `hostel3` только в бот шале.
- Бот прихода (`incomeBot*`) шале не шлёт — у него фильтр `incomeBotHostels` (сейчас только hostel2).

## Что не сделано (следующие шаги)

- Залог при выезде (возврат / на баланс / удержание).
- Сообщение гостю ботом шале (адрес, код двери, Wi-Fi).
- Payme/Click для предоплаты.

## Бот шале: разговор — на стороне сайта шале, брони и персонал — Hostella (05.12.2026)

Владелец: «мозг» бота (ответы гостям, ожидание нескольких сообщений подряд, бронь, отмена, чеки) делает
агент сайта шале на своём хостинге; Hostella даёт API и шлёт уведомления персоналу.

**Раздельность систем.** Бот и сайт хостелов шале не видят: `getFreeBeds` и `getPublicAvailability` дома
шале не отдают никогда, `getAvailability` принимает только hostel1/hostel2, `createWebBooking` пишет только
hostel1/hostel2. Бот шале видит только hostel3 (`findByCode`, `myBookings`, брони — только шале).

**Получатели** — `settings/telegram.shale.recipients = [{ chatId, name, active, off:[типы] }]`, экран
«Настройки → Бот шале» (только в режиме шале). Старый `chatIds` тоже считается получателями.
`seenChats` — кто писал боту / куда добавили (кнопка «В получатели»).

**Вебхук** ставится сам (chaletHoldSweep раз в 10 мин, `shale.hookKey` — отпечаток ключа). Когда бот сайта
шале будет готов, он ставит setWebhook на свой адрес; Hostella обратно не перебивает (пока ключ бота тот же).

**API** `POST /shaleBotApi`, заголовок `X-Shale-Key` = первые 48 hex sha256("shale-api:" + токен бота).
`{action}`: whoami {chatId} · availability {from?,to?} · quote {chaletId,checkIn,checkOut,guests,extras?} ·
book {…, fullName, phone, chatId} (source 'shalebot') · myBookings {chatId} · status {code} · link {code, chatId} ·
cancel {code, chatId} — только своя бронь, до заезда и БЕЗ предоплаты (с предоплатой → {ok:false, error:"needs_admin", paid}: бронь остаётся, cancelRequestedAt, персоналу просьба, отменяет администратор в программе): status 'cancelled', cancelReason 'guest', замок
освобождается, в программе бронь пропадает · notifyStaff {text, type?, photoFileId?, guestChatId?}.

**Предоплата.** Окно заселения показывает: внесена / частично / не внесена. Подтверждение оплаты — кассир
в программе («Подтвердить оплатой»), бот только пересылает чек персоналу.

**Перенос брони** (владелец 05.12.2026). Гость сам (`reschedule {code, chatId, checkIn, checkOut, chaletId?}`) —
только если до заезда ≥ 7 дней: новые даты/дом свободны → бронь переносится, цена пересчитывается (без скидки
сайта), внесённое сохраняется, ответ `{ok, booking, oldTotal, total, diff}`. Ближе 7 дней →
`{ok:false, error:'needs_admin', minDays:7, daysBefore}`: бронь не меняется, `rescheduleRequest {checkIn, checkOut,
chaletId}`, персоналу просьба (тип reschedule). Администратор в окне брони: плашка «Гость просит перенос» →
«Подставить» → «Перенести» (handleChaletMoveBooking, без оплаты, замок старого и нового дома в одной транзакции);
гостю бот пишет «Бронь перенесена» (chaletBookingWatch, movedAt).

**Кнопки под чеком и оплата переводом** (0.15.84, владелец 05.12.2026). notifyStaff.buttons — ряды inline_keyboard
(callback_data ≤ 64 байт или https-ссылка). Действия персонала из бота (staffChatId — из получателей шале, иначе forbidden):
`confirmPayment {code, staffChatId, staffName, amount?}` — «пусть записывает на открытую смену»: оплата ПЕРЕВОДОМ
(method 'transfer', paidTransfer) на кассира открытой смены шале (settings/shiftLocks.hostel3 → shifts без endTime),
бронь confirmedAt; нет смены — no_open_shift. `staffCancel {code, staffChatId, staffName, reason?}` → {ok, paid} — как
«Отменить бронь» в программе. `bookingLink` — ссылка на программу (прямой ссылки на бронь нет).
В окне заселения/брони шале способ «На карту» (transfer); предоплата переводом засчитывается при заселении.

## Онлайн-оплата предоплаты через Click (07.12.2026, не выложено)

Протокол — Click SHOP API; код — `functions/click.js` (подпись, ссылка, коды) и `clickPrepare` / `clickComplete` /
`payStatusOf` в `functions/chaletFunctions.js`; тесты — `tests/click.test.mjs`.

- **Секреты** (значения вводит только владелец): `CLICK_SERVICE_ID`, `CLICK_MERCHANT_ID`, `CLICK_MERCHANT_USER_ID`,
  `CLICK_SECRET_KEY`. Значение «-» = Click выключен: ссылки нет, запросы Click получают -8. Они объявлены у
  `createChaletBooking`, `shaleBotApi` и `chaletClick` — **без созданных секретов выкладка этих функций не пройдёт**:
  до первой выкладки задать все четыре (можно «-»).
- **payUrl** в ответе `createChaletBooking`, `shaleBotApi book` и у броней в hold без оплаты в `myBookings`:
  `https://my.click.uz/services/pay/?service_id=…&merchant_id=…&amount=<prepay>.00&transaction_param=SH-XXXXXX&return_url=…`.
  return_url — `returnUrl` из тела, если начинается с `https://myshale.uz/`, иначе `https://myshale.uz/booking?paid=SH-XXXXXX`.
  Click не подключён — `payUrl: null`.
- **chaletClick** (POST x-www-form-urlencoded, Prepare и Complete на одном адресе) — в кабинете Click указать
  `https://us-central1-hostella-app-a1e07.cloudfunctions.net/chaletClick` в обоих полях.
  - Prepare: бронь есть, `booking`, не подтверждена, срок не прошёл, сумма = `prepayPlanned` → `merchant_prepare_id`
    (счётчик `settings/clickSeq.n`); срок брони продлевается до «сейчас + 30 мин», если короче. Транзакция —
    `clickTransactions/{click_trans_id}` (только сервер). Повтор — тот же ответ.
  - Complete: оплата пишется как «Подтвердить оплатой», но `method:'click'`, сумма в **transfer** (в программе видна как
    перевод, комментарий «предоплата онлайн Click»), на кассира открытой смены шале, без смены — `staffId:'click'`.
    Бронь `confirmedAt`, `holdUntil` снят; гостю пишет `chaletBookingWatch`, персоналу — «💳 Предоплата онлайн через Click».
    Повтор — тот же `merchant_confirm_id`. Click прислал error<0 — -9. Бронь уже подтверждена — -4, отменена / даты заняты —
    -9 (Click возвращает деньги сам), персоналу тревога. Снятая за неуплату бронь оживает, если даты свободны.
- **chaletPayStatus** — GET `?code=SH-XXXXXX` (CORS сайта шале, 60 запросов / 10 мин с IP) → `{ ok:true, paid, confirmed }`
  или `{ ok:false }`.
- Не сделано: фискализация (ИКПУ, ИНН, НДС — после данных от бухгалтера), возврат через Merchant API.
