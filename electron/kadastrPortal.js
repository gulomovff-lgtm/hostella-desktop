// Сайт кадастра (reg.emehmon.uz, «Listovka») — регистрация иностранца по дому-
// кадастру без рук (решение владельца 13.11.2026).
//
//  • Вход: reg.emehmon.uz/auth/oneid → OneID (id.egov.uz) → вкладка «ERI» →
//    ключ ЭЦП по номеру сертификата → «Kirish». Пароль ключа E-IMZO спрашивает
//    СВОИМ окном (не страница) — его печатает помощник startEimzoHelper, и только если
//    впереди окно процесса E-IMZO.
//  • Листок: 5 шагов формы /listovka (гость → данные + кадастр + дни →
//    цель/тип «Other» → дети пусто → «Saqlash»). Сумма — из итога 5-го шага.
//  • Оплата: окно оплаты (действует 24 часа) — карта, срок, телефон заполняем,
//    «Оплатить» жмём; код из SMS вводит кассир сам.
//
// Скрипты страницы — строки для executeJavaScript; данные гостя внутрь
// попадают только через JSON.stringify.

const KADASTR_ORIGIN = 'https://reg.emehmon.uz';

// Хосты окна кадастра: сам сайт и вход OneID. Остальное окно не открывает.
// Цепочка входа (проверено 13.11.2026): reg.emehmon.uz/auth/oneid →
// sso.egov.uz/sso/oauth/Authorization.do → id.egov.uz → обратно на
// http://reg.emehmon.uz/user/autosocialize/egov (сайт сам переводит на https).
// Без sso.egov.uz и http-возврата окно оставалось на /login («не удалось
// войти ключом ЭЦП»).
const isKadastrUrl = (url) => {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    if (u.protocol === 'http:') return h === 'reg.emehmon.uz' && u.pathname.indexOf('/user/autosocialize/') === 0;
    if (u.protocol !== 'https:') return false;
    return h === 'reg.emehmon.uz' || h === 'id.egov.uz' || h === 'sso.egov.uz';
  } catch { return false; }
};

// Ссылка оплаты из ответа сайта — только /listovka/payTS/<id> на своём сайте.
const safePayUrl = (url) => {
  try {
    const u = new URL(String(url || ''), KADASTR_ORIGIN);
    if (u.origin !== KADASTR_ORIGIN) return '';
    return /^\/listovka\/payTS\/[A-Za-z0-9_-]+$/.test(u.pathname) ? u.toString() : '';
  } catch { return ''; }
};

const COMMON = `
  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  async function waitFor(fn, tries, gap){ for (var i=0;i<tries;i++){ var v=null; try { v=fn(); } catch(e){} if (v) return v; await sleep(gap); } return null; }
  function vis(el){ if (!el) return false; var r=el.getBoundingClientRect(); var s=getComputedStyle(el); return r.width>0 && r.height>0 && s.visibility!=='hidden' && s.display!=='none'; }
  function txt(el){ return String((el && (el.innerText||el.textContent))||'').replace(/\\s+/g,' ').trim(); }
`;

// ─── Вход через OneID ────────────────────────────────────────────────────────
// Работает на id.egov.uz. Возвращает:
//   clicked — ключ выбран, «Kirish» нажат (дальше окно пароля E-IMZO);
//   no_eimzo — страница не видит E-IMZO; no_key — нужного ключа нет в списке.
function buildOneIdLoginScript(opts) {
  const O = JSON.stringify({ cert: String((opts && opts.cert) || '').trim() });
  return `(async function(){
  ${COMMON}
  var O = ${O};
  // На странице два списка: язык (в шапке, «Tilni tanlash») и ключ ЭЦП в форме
  // входа. Раньше брали первый — раскрывался список языков (журнал 13.11.2026).
  function keySelect(){
    var all = Array.prototype.slice.call(document.querySelectorAll('main [role=combobox], main .MuiSelect-select, [role=combobox]')).filter(vis);
    return all.filter(function(el){ return !el.closest('nav,header') && !/til|язык|lang/i.test(el.getAttribute('aria-label') || ''); })[0] || null;
  }
  function options(){ return Array.prototype.slice.call(document.querySelectorAll('[role=listbox] [role=option], .MuiMenu-list li, [role=option]')).filter(vis); }
  if (location.hostname.indexOf('id.egov.uz') === -1) return { status:'not_oneid', url: location.href };
  function buttons(){ return Array.prototype.slice.call(document.querySelectorAll('button,[role=tab],a')).filter(vis); }
  var tab = await waitFor(function(){ return buttons().filter(function(b){ return /^(ERI|ЭЦП|EDS|E-IMZO)$/i.test(txt(b)); })[0]; }, 40, 250);
  if (!tab) return { status:'no_tab' };
  tab.click();
  await sleep(1200);
  // E-IMZO не запущен — страница пишет об этом вместо списка ключей
  var bodyTxt = function(){ return txt(document.body); };
  var hasKey = function(){ return O.cert && bodyTxt().indexOf(O.cert) !== -1; };
  var ok = await waitFor(function(){ return hasKey() || /E-IMZO modul|E-IMZO модул|E-IMZO module/i.test(bodyTxt()); }, 40, 250);
  var picked = false;
  if (!hasKey()) {
    // Ключ не первый — раскрываем список и выбираем по номеру сертификата
    var opener = keySelect();
    if (opener) {
      opener.dispatchEvent(new MouseEvent('mousedown', { bubbles:true, button:0 }));
      // Ключи E-IMZO подгружаются не сразу — ждём свой до 10 с
      var opt = await waitFor(function(){
        return options().filter(function(li){ return txt(li).indexOf(O.cert) !== -1; })[0];
      }, 40, 250);
      if (opt) { opt.click(); picked = true; await sleep(800); }
      else {
        var seen = options().map(txt).join(' ; ');
        document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true }));
        return { status:'no_key', page: 'ключи: ' + (seen || 'нет') };
      }
    }
  }
  if (!hasKey() && !picked) {
    if (/E-IMZO modul|E-IMZO модул|E-IMZO module/i.test(bodyTxt())) return { status:'no_eimzo' };
    return { status:'no_key', page: bodyTxt().slice(0, 300) };
  }
  // Выбран ли нужный ключ, а не просто упомянут в раскрытом списке
  var shown = keySelect() ? txt(keySelect()) : '';
  // В поле может стоять имя владельца без номера — проверяем, что это не заглушка
  if (!shown || /tanlang|выберите|select/i.test(shown)) return { status:'no_key', page: 'не выбран: ' + shown.slice(0, 120) };
  var go = buttons().filter(function(b){ return /^(Kirish|Войти|Кириш)$/i.test(txt(b)) && !b.disabled; }).pop();
  if (!go) return { status:'no_button' };
  // Жмём после ответа: если «Kirish» сразу уведёт страницу, ответ «clicked» уже ушёл
  setTimeout(function(){ go.click(); }, 80);
  return { status:'clicked' };
})()`;
}

// ─── Листок прибытия ─────────────────────────────────────────────────────────
// data: { iso3, birth (dd/mm/yyyy), passport, pspDate (dd/mm/yyyy), issuedBy,
//         days, cadMatch, dryRun }
// Ответ: saved {amount, payUrl, message} | ready {amount} (dryRun) |
//   need_login | not_found | no_citizen | no_cadastre | no_psp_date |
//   days_limit {max} | housing_blocked | compliance_danger | portal_error | error
function buildListovkaScript(data) {
  const D = JSON.stringify(data || {});
  return `(async function(){
  ${COMMON}
  var D = ${D};
  var $ = window.jQuery;
  if (location.hostname !== 'reg.emehmon.uz' || (location.pathname||'').indexOf('/listovka') !== 0 || !$) return { status:'need_login', url: location.href };
  function alertText(){
    var a = Array.prototype.slice.call(document.querySelectorAll('.jconfirm-box,.swal2-popup,.iziToast,.toast')).filter(vis).map(txt).join(' | ');
    return a.slice(0, 300);
  }
  function closeAlerts(){ Array.prototype.slice.call(document.querySelectorAll('.jconfirm-closeIcon,.swal2-confirm')).filter(vis).forEach(function(b){ try { b.click(); } catch(e){} }); }
  function setSel(id, pick){
    var el = document.getElementById(id); if (!el) return false;
    var o = Array.prototype.slice.call(el.options).filter(pick)[0];
    if (!o) return false;
    $(el).val(o.value).trigger('change');
    return o;
  }
  function setVal(id, v){ var el = document.getElementById(id); if (!el) return false; $(el).val(v).trigger('input').trigger('change'); el.dispatchEvent(new Event('blur')); return true; }
  function active(tab){ var p = document.getElementById(tab); return p && p.classList.contains('active'); }

  // Форма нового листка (тот же путь, что кнопка «+»)
  if (!document.getElementById('listovkaFormAjax')) {
    if (typeof window.openNewListokForm === 'function') window.openNewListokForm();
    else if (typeof window.NewRecord === 'function') window.NewRecord();
  }
  var form = await waitFor(function(){ return document.getElementById('listovkaFormAjax'); }, 60, 250);
  if (!form) return { status:'no_form', message: alertText() };

  // Шаг 1: гражданство, дата рождения, паспорт → поиск в погранбазе
  var ctzReady = await waitFor(function(){ var s=document.getElementById('id_citizen'); return s && s.options.length > 10; }, 60, 250);
  if (!ctzReady) return { status:'no_form', message:'citizens' };
  var ctz = setSel('id_citizen', function(o){ return o.value && o.text.trim().toUpperCase().indexOf(String(D.iso3||'').toUpperCase() + ' -') === 0; });
  if (!ctz) return { status:'no_citizen' };
  setVal('dtBirth', D.birth);
  setVal('pspNumb', D.passport);
  await sleep(200);
  var b1 = document.getElementById('gotab1'); if (b1) b1.click();
  var r1 = await waitFor(function(){
    if (document.getElementById('hash') && document.getElementById('hash').value) return 'ok';
    var a = alertText(); if (/topilmadi|rad etildi|not found|не найден/i.test(a)) return 'nf';
    return null;
  }, 160, 250);
  if (r1 !== 'ok') { var m1 = alertText(); closeAlerts(); return { status: r1 === 'nf' ? 'not_found' : 'portal_error', message: m1 }; }
  await waitFor(function(){ return active('tab01'); }, 20, 250);

  // Шаг 2: кадастр (нужный — по площади), документ, дни
  var cadReady = await waitFor(function(){ var s=document.getElementById('id_cad'); return s && s.options.length > 1; }, 40, 250);
  if (!cadReady) return { status:'no_cadastre' };
  var cad = setSel('id_cad', function(o){ return o.value && D.cadMatch && o.text.indexOf(D.cadMatch) !== -1; });
  if (!cad) return { status:'no_cadastre', options: Array.prototype.slice.call(document.getElementById('id_cad').options).map(function(o){ return o.text.trim(); }).filter(Boolean).slice(0,5) };
  if (!D.pspDate) return { status:'no_psp_date' };
  setVal('pspDate', D.pspDate);
  setVal('pspIssuedBy', String(D.issuedBy || ctz.text.split(' - ').slice(1).join(' - ') || '').toUpperCase().replace(/[^A-Z0-9 -]/g,' ').replace(/\\s+/g,' ').trim());
  var wd = document.getElementById('wdays');
  var maxDays = wd ? parseInt(wd.getAttribute('max') || '0', 10) : 0;
  // Дата въезда (погранбаза) — по ней сайт считает 30 дней кадастра
  var border = String((document.getElementById('kppDate') || {}).value || '').trim();
  var days = D.days;
  if (wd && wd.hasAttribute('max') && maxDays < 1) return { status:'days_limit', max: 0, border: border };
  // Сайт разрешает меньше — оформляем сколько можно (fitMax), конец в Hostella поправит программа
  if (maxDays && days > maxDays) {
    if (!D.fitMax) return { status:'days_limit', max: maxDays, border: border };
    days = maxDays;
  }
  setVal('wdays', String(days));
  // Норма площади: ответ сайта приходит отдельным запросом
  await waitFor(function(){ var b=document.getElementById('housingNormBox'); return b && !/tekshirilmoqda|Kadastrni tanlang/i.test(txt(b)); }, 40, 250);
  if (window.HN_STATE && window.HN_STATE.blocking) return { status:'housing_blocked', message: String(window.HN_STATE.message||'').slice(0,300) };
  var b2 = document.getElementById('gotab2'); if (b2) b2.click();
  if (!(await waitFor(function(){ return active('tab02'); }, 20, 250))) {
    var bad = Array.prototype.slice.call(document.querySelectorAll('#tab01 .is-invalid')).map(function(e){ return e.id || e.name; }).join(',');
    return { status:'portal_error', step:2, message: (alertText() + ' ' + bad).trim() };
  }

  // Шаг 3: цель приезда и тип гостя — «Other»
  await waitFor(function(){ var a=document.getElementById('id_visittype'), b=document.getElementById('id_guest'); return a && b && a.options.length > 2 && b.options.length > 2; }, 40, 250);
  var other = function(o){ return /^other$/i.test(o.text.trim()) || /boshqa|другое/i.test(o.text); };
  if (!setSel('id_visittype', other) || !setSel('id_guest', other)) return { status:'portal_error', step:3, message:'other' };
  var b3 = document.getElementById('gotab3'); if (b3) b3.click();
  if (!(await waitFor(function(){ return active('tab03'); }, 20, 250))) return { status:'portal_error', step:3, message: alertText() };

  // Шаг 4: дети — пусто. Шаг 5: итог с суммой
  if (typeof window.goToGuestInfoTab === 'function') window.goToGuestInfoTab({ preventDefault: function(){} });
  else { var b4 = document.querySelector('#tab03 .btn-next'); if (b4) b4.click(); }
  var totalEl = await waitFor(function(){ var e=document.querySelector('#guestInfoSummary .gi-summary-cell-value-total'); return e && !e.classList.contains('is-pending') ? e : null; }, 80, 250);
  var amount = totalEl ? parseInt(txt(totalEl).replace(/[^0-9]/g,''), 10) || 0 : 0;
  await waitFor(function(){ return document.querySelector('#guestInfoCompliance .gi-compliance') || null; }, 40, 250);
  var danger = document.querySelector('#guestInfoCompliance .gi-compliance.level-danger');
  if (danger) return { status:'compliance_danger', amount: amount, message: txt(danger).slice(0, 300) };
  if (window.HN_STATE && window.HN_STATE.blocking) return { status:'housing_blocked', message: String(window.HN_STATE.message||'').slice(0,300) };
  if (D.dryRun) return { status:'ready', amount: amount, wdays: days, max: maxDays, border: border };

  // Сохранить. Ответ сайта ловим, подменив его обработчик (вызывается по имени)
  window.__hostellaKad = null;
  var origResp = window.showResponse, origErr = window.showError;
  window.showResponse = function(d){ window.__hostellaKad = { ok:true, d:d }; return origResp && origResp.apply(this, arguments); };
  window.showError = function(d){ window.__hostellaKad = { ok:false, d:d }; return origErr && origErr.apply(this, arguments); };
  $('#listovkaFormAjax').submit();
  var res = await waitFor(function(){ return window.__hostellaKad; }, 160, 250);
  if (!res) return { status:'submit_unconfirmed', amount: amount, message: alertText() };
  var d = res.d || {};
  var plain = function(h){ var div=document.createElement('div'); div.innerHTML=String(h||''); return txt(div).slice(0,300); };
  if (res.ok && d.status === 'success') return { status:'saved', amount: amount, wdays: days, max: maxDays, border: border, payUrl: String(d.link||''), message: plain(d.message) };
  return { status:'portal_error', amount: amount, message: plain((d.message||'') + ' ' + (d.errors||'')) };
})()`;
}

// ─── Оплата турсбора ─────────────────────────────────────────────────────────
// Ждём окно оплаты, вписываем карту и жмём «Оплатить». Ответ:
//   otp {phoneMask} — сайт прислал SMS, код вводит кассир;
//   card_error {message} | no_pay_form
function buildPayFillScript(card) {
  const C = JSON.stringify(card || {});
  return `(async function(){
  ${COMMON}
  var C = ${C};
  var $ = window.jQuery;
  var num = await waitFor(function(){ var e=document.getElementById('cardNumber'); return vis(e) ? e : null; }, 80, 250);
  if (!num || !$) return { status:'no_pay_form' };
  var amountEl = document.querySelector('.pm-amount-value');
  var amount = amountEl ? parseInt(txt(amountEl).replace(/[^0-9]/g,''), 10) || 0 : 0;
  // Сообщение о сохранении листка («Saqlandi!») ещё на экране — закрываем:
  // раньше его принимали за ответ на карту и до SMS дело не доходило (14.11.2026)
  function okText(t){ return /saqlandi|сохранен|muvaffaqiyatli|успешно|success/i.test(t); }
  function popups(){ return Array.prototype.slice.call(document.querySelectorAll('.swal2-popup,.iziToast')).filter(vis); }
  try { if (window.Swal && Swal.isVisible && Swal.isVisible()) Swal.close(); } catch(e){}
  popups().forEach(function(p){ if (p.classList.contains('iziToast')) { try { p.remove(); } catch(_){} } });
  await sleep(250);
  $('#cardNumber').val(String(C.number||'')).trigger('input');
  $('#card_mm').val(String(C.mm||'')).trigger('input');
  $('#card_yy').val(String(C.yy||'')).trigger('input');
  $('#phoneNumber').val(String(C.phone||'')).trigger('input');
  await sleep(300);
  var btn = document.getElementById('add_card'); if (!btn) return { status:'no_pay_form' };
  btn.click();
  var r = await waitFor(function(){
    var cd = document.getElementById('confirmData'); if (vis(cd)) return 'otp';
    // Ошибка — только настоящая: значок ошибки или красный тост, не «Сохранено»
    var e = popups().filter(function(p){
      var t = txt(p);
      if (okText(t) && !p.querySelector('.swal2-icon-error, .swal2-error')) return false;
      return p.querySelector('.swal2-icon-error, .swal2-error, .swal2-icon-warning') || p.classList.contains('iziToast');
    }).map(txt).join(' ');
    return e ? 'err:' + e : null;
  }, 120, 250);
  if (r === 'otp') {
    var f = document.querySelector('#otpInputs input'); if (f) f.focus();
    return { status:'otp', amount: amount, phoneMask: txt(document.getElementById('confirmPhone')) };
  }
  return { status:'card_error', amount: amount, message: String(r||'').replace(/^err:/,'').slice(0,300) };
})()`;
}

// ─── SMS-код оплаты (кассир вводит в программе, 13.11.2026) ─────────────────
// Окно сайта скрыто: код вписываем в 6 полей #otpInputs и в #confirmNumber
// (его читает confirmPayment() сайта), жмём «To`lash» и ждём ответ сайта —
// Swal «muvaffaqiyatli» (оплачено) или ошибку. Неверный код — можно ещё раз.
function buildOtpSubmitScript(code) {
  const C = JSON.stringify(String(code || '').replace(/\D/g, '').slice(0, 6));
  return `(async function(){
  ${COMMON}
  var code = ${C};
  if (code.length !== 6) return { status:'bad_code' };
  var box = document.getElementById('confirmData');
  if (!vis(box)) return { status:'no_otp_form' };
  try { if (window.Swal && Swal.isVisible && Swal.isVisible()) Swal.close(); } catch(e){}
  Array.prototype.slice.call(document.querySelectorAll('.iziToast')).forEach(function(e){ try { e.remove(); } catch(_){} });
  await sleep(200);
  var ins = Array.prototype.slice.call(document.querySelectorAll('#otpInputs input'));
  ins.forEach(function(el, i){ el.value = code[i] || ''; });
  ins.forEach(function(el){ el.dispatchEvent(new Event('input', { bubbles:true })); });
  var cn = document.getElementById('confirmNumber'); if (cn) cn.value = code;
  if (typeof window.confirmPayment === 'function') window.confirmPayment();
  else { var b = document.getElementById('confirm_card'); if (!b) return { status:'no_otp_form' }; b.click(); }
  var r = await waitFor(function(){
    var p = document.querySelector('.swal2-popup');
    if (vis(p)) {
      if (p.querySelector('.swal2-icon-success, .swal2-success') && /muvaffaqiyatli|успешно|success/i.test(txt(p))) return 'paid';
      if (p.querySelector('.swal2-icon-error, .swal2-error')) return 'err:' + txt(p);
    }
    var z = Array.prototype.slice.call(document.querySelectorAll('.iziToast')).filter(vis).map(txt).join(' ');
    return z ? 'err:' + z : null;
  }, 160, 250);
  if (r === 'paid') return { status:'paid' };
  if (!r) return { status:'timeout' };
  return { status:'otp_error', message: String(r).slice(4, 300) };
})()`;
}

// ─── Список листков (сверка с Hostella) ──────────────────────────────────────
// Тот же запрос, что таблица /listovka (DataTables, по дате регистрации,
// новые сверху). Строка: { id, encId, name, passport, dt 'dd.mm.yyyy HH:MM',
// wdays, paid, payUrl }.
function buildListFetchScript(opts) {
  const O = JSON.stringify({ length: Math.min(500, Math.max(25, Number(opts && opts.length) || 250)) });
  return `(async function(){
  var O = ${O};
  if (location.hostname !== 'reg.emehmon.uz' || (location.pathname||'').indexOf('/listovka') !== 0) return { status:'need_login' };
  var cols = ['', 'tb_listok.id', 'guest', 'tb_listok.dtbirth', 'tb_listok.id_citizen', 'psp', 'tb_listok.created_at', 'tb_listok.wdays', 'tb_listok.isMobile', 'adm', 'tb_listok.paystatus'];
  var data = ['', 'id', 'guest', 'datebirth', 'ctz', 'psp', 'dt', 'wdays', 'isMobile', 'adm', 'paystatus'];
  var q = new URLSearchParams();
  q.set('draw', '1'); q.set('start', '0'); q.set('length', String(O.length));
  q.set('order[0][column]', '6'); q.set('order[0][dir]', 'desc');
  q.set('search[value]', ''); q.set('search[regex]', 'false');
  for (var i = 0; i < cols.length; i++) {
    q.set('columns['+i+'][data]', data[i]); q.set('columns['+i+'][name]', cols[i]);
    q.set('columns['+i+'][searchable]', i === 0 ? 'false' : 'true'); q.set('columns['+i+'][orderable]', i === 0 ? 'false' : 'true');
    q.set('columns['+i+'][search][value]', ''); q.set('columns['+i+'][search][regex]', 'false');
  }
  var r;
  try {
    r = await fetch('/listovka/jsdatalive?' + q.toString(), { credentials:'same-origin', headers: { 'X-Requested-With':'XMLHttpRequest', 'Accept':'application/json' } });
  } catch (e) { return { status:'error', message: String(e && e.message || e) }; }
  if (!r.ok) return { status: r.status === 401 || r.status === 419 ? 'need_login' : 'error', message: 'HTTP ' + r.status };
  var j; try { j = await r.json(); } catch (e) { return { status:'need_login', message:'not_json' }; }
  function plain(h){ var d = document.createElement('div'); d.innerHTML = String(h == null ? '' : h); return (d.textContent || '').replace(/\\s+/g,' ').trim(); }
  function attr(h, re){ var m = String(h||'').match(re); return m ? m[1] : ''; }
  var rows = (j.data || []).map(function(x){
    var payHtml = String(x.paystatus || '');
    return {
      id: plain(x.id),
      encId: attr(x.id, /data-id="([^"]+)"/),
      name: plain(x.guest),
      passport: plain(x.psp).replace(/\\s/g,'').toUpperCase(),
      dt: plain(x.dt),
      wdays: parseInt(plain(x.wdays), 10) || 0,
      paid: !/payTS/.test(payHtml) && /langan|paid|оплач/i.test(plain(payHtml)),
      payUrl: (attr(payHtml, /href="([^"]*payTS[^"]*)"/) || ''),
    };
  });
  return { status:'ok', total: j.recordsTotal || rows.length, rows: rows };
})()`;
}

// Успех оплаты: окно сайта «Tranzaksiya muvaffaqiyatli yakunlandi!»
const PAY_DONE_CHECK = "(function(){try{var t=document.querySelector('.swal2-popup .swal2-title');return !!(t&&/muvaffaqiyatli|успешно|success/i.test(t.textContent||'')&&document.querySelector('.swal2-icon-success, .swal2-success'));}catch(e){return false;}})()";

// ─── Пароль ключа в окно E-IMZO ──────────────────────────────────────────────
// E-IMZO (Java) открывает своё окно «введите пароль». Ищем видимое окно
// процесса из папки E-IMZO, выводим вперёд и печатаем пароль — только если
// впереди именно оно (проверяем перед вводом). Пароль идёт в PowerShell через
// stdin: в командной строке процесса его не видно.
// 20.11.2026 (просьба владельца: «скрыть окно пароля, на одном компьютере очень
// долго вводит»):
//  • помощник запускается заранее, пока выбирается ключ, и ждёт команды «go»
//    (строка в stdin после нажатия «Kirish») — запуск PowerShell и загрузка
//    помощника больше не съедают время после появления окна;
//  • окна ищутся одним проходом внутри помощника (C#), а не перебором всех
//    процессов с их путями раз в 0,7 с — на слабой кассе это были секунды;
//  • окно пароля на время ввода прозрачное (WS_EX_LAYERED, альфа 0): кассир
//    его не видит. Не получилось — окно снова видно, и пароль можно ввести руками;
//  • с 11.12.2026 пароль уходит сообщениями ПРЯМО в окно (Direct), а не
//    нажатиями клавиш: кассир печатал или водил мышью — фокус уходил, и пароль
//    не вставлялся. Теперь фокус не нужен: он сразу возвращается программе, где
//    человек работал, и его клавиши с паролем не смешиваются. Проверено на
//    настоящем окне E-IMZO 6.4 (Java 8). Нажатия клавиш — запасной путь, и
//    только когда за компьютером никто не работает.
const EIMZO_PS = `
$ErrorActionPreference = 'Stop'
$pw = [Console]::In.ReadLine()
$src = @'
using System; using System.Runtime.InteropServices; using System.Text;
using System.Collections.Generic; using System.Text.RegularExpressions;
public class HWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int i, int v);
  [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte a, uint f);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint acc, bool inh, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int f, StringBuilder s, ref int n);
  [StructLayout(LayoutKind.Sequential)] public struct KI { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct UN { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UN u; }
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint n, INPUT[] i, int cb);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr LoadKeyboardLayout(string id, uint flags);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern short VkKeyScanEx(char c, IntPtr hkl);
  static void Key(ushort vk, ushort scan, uint flags) {
    INPUT x = new INPUT(); x.type = 1; x.u.ki.vk = vk; x.u.ki.scan = scan; x.u.ki.flags = flags;
    SendInput(1, new INPUT[] { x }, Marshal.SizeOf(typeof(INPUT)));
  }
  // Окно E-IMZO: процесс из папки E-IMZO (E-IMZO.exe и его javaw) или Java,
  // чьё окно названо E-IMZO / пароль / kalit (14.11.2026: на кассе хостела №1
  // E-IMZO работал через установленную Java). Путь процесса — один раз на pid.
  // Заголовок окна пароля — обратный отсчёт: «Отмена через 59 секунд» (11.12.2026)
  static readonly Regex PwTitle = new Regex("(?i)e-?imzo|parol|\\u043f\\u0430\\u0440\\u043e\\u043b\\u044c|password|kalit|\\u043a\\u043b\\u044e\\u0447|(\\u043e\\u0442\\u043c\\u0435\\u043d|bekor|\\u0431\\u0435\\u043a\\u043e\\u0440|cancel|close).*[0-9]+|^[^0-9]*[0-9]{1,2} ?(s|\\u0441)");
  static readonly Dictionary<uint, string> paths = new Dictionary<uint, string>();
  static string ExePath(uint pid) {
    string v; if (paths.TryGetValue(pid, out v)) return v;
    v = "";
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p != IntPtr.Zero) {
      try { StringBuilder sb = new StringBuilder(1024); int n = 1024; if (QueryFullProcessImageName(p, 0, sb, ref n)) v = sb.ToString(); }
      finally { CloseHandle(p); }
    }
    paths[pid] = v; return v;
  }
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  // Окна Java (AWT) — класс SunAwtDialog / SunAwtFrame; прочие окна не трогаем
  static bool IsAwt(IntPtr h) { StringBuilder sb = new StringBuilder(64); GetClassName(h, sb, 64); return sb.ToString().StartsWith("SunAwt"); }
  static string Title(IntPtr h) { StringBuilder sb = new StringBuilder(256); GetWindowText(h, sb, 256); return sb.ToString(); }
  public static bool IsEimzo(IntPtr h) {
    if (h == IntPtr.Zero) return false;
    uint pid; GetWindowThreadProcessId(h, out pid);
    string exe = ExePath(pid).ToLowerInvariant();
    if (exe.Contains("e-imzo") || exe.Contains("eimzo")) return true;
    string name = System.IO.Path.GetFileNameWithoutExtension(exe);
    return (name == "java" || name == "javaw") && PwTitle.IsMatch(Title(h));
  }
  public static string Diag = "";
  // Видимое окно E-IMZO с заголовком; окно пароля — в первую очередь
  public static IntPtr Find() {
    List<IntPtr> found = new List<IntPtr>(); List<string> titles = new List<string>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      string t = Title(h); if (t.Length == 0) return true;
      if (IsAwt(h) && IsEimzo(h)) { found.Add(h); titles.Add(t); }
      return true;
    }, IntPtr.Zero);
    Diag = "wins:" + string.Join("|", titles.ToArray());
    for (int i = 0; i < found.Count; i++) if (PwTitle.IsMatch(titles[i]) && !Regex.IsMatch(titles[i], "^(?i)e-?imzo$")) return found[i];
    return found.Count > 0 ? found[0] : IntPtr.Zero;
  }
  public static bool Mine() { return IsEimzo(GetForegroundWindow()); }
  public static string FgTitle() { return Title(GetForegroundWindow()); }
  // Прозрачное окно по-прежнему получает клавиши, но на экране его нет
  public static void Hide(IntPtr h) {
    // 0x20 — мышь проходит сквозь невидимое окно, а не упирается в него
    try { SetWindowLong(h, -20, GetWindowLong(h, -20) | 0x80000 | 0x20); SetLayeredWindowAttributes(h, 0, 0, 2); } catch { }
  }
  public static void Reveal(IntPtr h) {
    try { if (IsWindow(h)) { SetWindowLong(h, -20, GetWindowLong(h, -20) & ~0x20); SetLayeredWindowAttributes(h, 0, 255, 2); } } catch { }
  }
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [StructLayout(LayoutKind.Sequential)] struct LII { public uint cb; public uint time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LII i);
  // Сколько мс никто не трогал клавиатуру и мышь
  public static int IdleMs() {
    LII i = new LII(); i.cb = 8; if (!GetLastInputInfo(ref i)) return 0;
    return unchecked((int)((uint)Environment.TickCount - i.time));
  }
  // Окно, где человек работал до появления E-IMZO, — чтобы вернуть ему фокус
  static IntPtr prev = IntPtr.Zero;
  public static void Remember() { IntPtr f = GetForegroundWindow(); if (f != IntPtr.Zero && !IsEimzo(f)) prev = f; }
  static void Front(IntPtr h) {
    uint pid; uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out pid), me = GetCurrentThreadId();
    bool on = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
    try { SetForegroundWindow(h); } finally { if (on) AttachThreadInput(me, fg, false); }
  }
  public static void GiveBack() { if (prev != IntPtr.Zero && IsWindow(prev) && Mine()) Front(prev); }
  public static void Take(IntPtr h) { if (!Mine()) Front(h); }
  public static bool Gone(IntPtr h) { return !IsWindow(h) || !IsWindowVisible(h); }
  // Пароль — сообщениями в само окно. WM_IME_CHAR Java принимает как готовый
  // символ: раскладка, Shift и Caps Lock не влияют. WM_ACTIVATE — чтобы Java
  // считала окно рабочим, хотя впереди другая программа. Enter — «ОК».
  public static bool Direct(string s, IntPtr h) {
    PostMessage(h, 0x0006, (IntPtr)1, IntPtr.Zero);
    System.Threading.Thread.Sleep(250);
    for (int i = 0; i < 40; i++) PostMessage(h, 0x0286, (IntPtr)8, IntPtr.Zero);
    foreach (char c in s) PostMessage(h, 0x0286, (IntPtr)c, IntPtr.Zero);
    System.Threading.Thread.Sleep(200);
    PostMessage(h, 0x0100, (IntPtr)13, (IntPtr)0x001C0001);
    PostMessage(h, 0x0101, (IntPtr)13, (IntPtr)unchecked((int)0xC01C0001));
    for (int i = 0; i < 30; i++) { System.Threading.Thread.Sleep(100); if (Gone(h)) return true; }
    return false;
  }
  // Ввод пароля в окно E-IMZO (Java). История (13.11.2026):
  //  • SendKeys — клавиши в текущей раскладке: при русской получалась кириллица;
  //  • Unicode-символы (KEYEVENTF_UNICODE) — Java принимает их через раз,
  //    пароль то верный, то нет.
  // Теперь: окну E-IMZO включаем английскую раскладку (WM_INPUTLANGCHANGEREQUEST)
  // и печатаем обычными клавишами по английской раскладке (VkKeyScanEx), с Shift
  // где нужно, без спешки. Символ, которого на английской клавиатуре нет, —
  // Unicode. Перед каждой клавишей — проверка, что впереди окно E-IMZO.
  public static string TypeInto(string s, IntPtr h) {
    if (!Mine()) return "focus_lost";
    IntPtr us = LoadKeyboardLayout("00000409", 1);
    if (us != IntPtr.Zero && h != IntPtr.Zero) { PostMessage(h, 0x0050, IntPtr.Zero, us); System.Threading.Thread.Sleep(350); }
    Key(0x11, 0, 0); Key(0x41, 0, 0); Key(0x41, 0, 2); Key(0x11, 0, 2);
    System.Threading.Thread.Sleep(80);
    Key(0x08, 0, 0); Key(0x08, 0, 2);
    System.Threading.Thread.Sleep(80);
    foreach (char c in s) {
      if (!Mine()) return "focus_lost";
      short vs = us != IntPtr.Zero ? VkKeyScanEx(c, us) : (short)-1;
      if (vs == -1 || ((vs >> 8) & 6) != 0) {
        Key(0, c, 4); Key(0, c, 4 | 2);
      } else {
        ushort vk = (ushort)(vs & 0xFF);
        bool shift = ((vs >> 8) & 1) != 0;
        if (shift) { Key(0x10, 0, 0); System.Threading.Thread.Sleep(15); }
        Key(vk, 0, 0); System.Threading.Thread.Sleep(15); Key(vk, 0, 2);
        if (shift) { System.Threading.Thread.Sleep(15); Key(0x10, 0, 2); }
      }
      System.Threading.Thread.Sleep(60);
    }
    System.Threading.Thread.Sleep(250);
    if (!Mine()) return "focus_lost";
    Key(0x0D, 0, 0); Key(0x0D, 0, 2);
    return "typed";
  }
}
'@
# Собранное один раз — в DLL рядом с настройками: на слабом компьютере сборка
# при каждом входе съедала отведённое время (eimzo_timeout, 14.11.2026)
$dll = Join-Path $env:HOSTELLA_EIMZO_DIR ('hostella-eimzo-' + $env:HOSTELLA_EIMZO_HASH + '.dll')
if (-not (Test-Path $dll)) { try { Add-Type -TypeDefinition $src -OutputAssembly $dll -OutputType Library } catch { } }
if (Test-Path $dll) { Add-Type -Path $dll } else { Add-Type -TypeDefinition $src }
# Готов; ждём, пока программа нажмёт «Kirish» (строка «go»). Иное — отбой.
Write-Output 'ready'
$go = [Console]::In.ReadLine()
if ($go -ne 'go') { Write-Output 'cancelled'; exit 0 }
$hide = $env:HOSTELLA_EIMZO_HIDE -eq '1'
# Процессы E-IMZO для подробностей — только когда окно так и не нашлось
function ProcDiag {
  $all = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '(?i)e-?imzo|^javaw?$' })
  'procs:' + (($all | Select-Object -First 4 | ForEach-Object { try { $_.ProcessName + '=' + $_.Path } catch { $_.ProcessName } }) -join ';')
}
$deadline = (Get-Date).AddSeconds([int]$env:HOSTELLA_EIMZO_WAIT)
$h = [IntPtr]::Zero
while ((Get-Date) -lt $deadline) {
  [HWin]::Remember()
  $h = [HWin]::Find()
  if ($h -ne [IntPtr]::Zero) {
    if ($hide) { [HWin]::Hide($h) }
    $how = ''
    for ($try = 1; $try -le 2 -and -not $how; $try++) {
      # Окно Java успевает поставить курсор в поле; фокус человеку — сразу же
      for ($i = 0; $i -lt 15; $i++) { [HWin]::GiveBack(); Start-Sleep -Milliseconds 20 }
      if ([HWin]::Gone($h)) { Write-Output ('diag: ' + [HWin]::Diag); Write-Output 'closed'; exit 0 }
      if ([HWin]::Direct($pw, $h)) { $how = 'direct' + $try }
    }
    # Запасной путь — клавишами, только если человек сейчас не печатает и не водит мышью
    if (-not $how -and [HWin]::IdleMs() -gt 2000) {
      [void][HWin]::ShowWindow($h, 9)
      [HWin]::Take($h)
      Start-Sleep -Milliseconds 400
      if ([HWin]::Mine() -and [HWin]::TypeInto($pw, $h) -eq 'typed') {
        for ($i = 0; $i -lt 10 -and -not $how; $i++) { Start-Sleep -Milliseconds 400; if ([HWin]::Gone($h)) { $how = 'keys' } }
      }
      [HWin]::GiveBack()
    }
    if ($how) {
      Write-Output ('diag: ' + [HWin]::Diag + ' ' + $how + $(if ($hide) { ' hidden' } else { '' }))
      Write-Output 'typed'; exit 0
    }
    # Программа не смогла — показываем окно, пароль вводит человек. Приняло ли
    # его E-IMZO или нажали «Отмена», решит страница OneID
    [HWin]::Reveal($h)
    while ((Get-Date) -lt $deadline -and -not [HWin]::Gone($h)) { Start-Sleep -Milliseconds 200 }
    Write-Output ('diag: ' + [HWin]::Diag + ' by-hand fg:' + [HWin]::FgTitle())
    Write-Output $(if ([HWin]::Gone($h)) { 'typed' } else { 'no_input' }); exit 0
  }
  Start-Sleep -Milliseconds 15
}
Write-Output ('diag: ' + [HWin]::Diag + ' ' + (ProcDiag))
Write-Output 'no_window'
`;

// scriptDir — папка, куда положить сам скрипт (в нём нет секретов); пароль
// уходит одной строкой в stdin и читается [Console]::In.ReadLine().
// Подробности последнего ввода пароля (какие процессы и окна E-IMZO нашлись,
// что было впереди) — в журнал и в причину неудачного входа
let lastEimzoDiag = '';
const eimzoDiag = () => lastEimzoDiag;
// Помощник запускается заранее: go() — «Kirish» нажат, искать окно и печатать;
// cancel() — входа не будет. result — итог: typed / closed / no_window / ...
function startEimzoHelper(password, { waitSec = 60, log, scriptDir, hide = true } = {}) {
  const { spawn } = require('child_process');
  const fs = require('fs');
  const path = require('path');
  let ps = null;
  let sent = false;
  let rearm = null;
  const result = new Promise((resolve) => {
    if (!password) { resolve('no_password'); return; }
    let file;
    try {
      file = path.join(scriptDir || require('os').tmpdir(), 'hostella-eimzo.ps1');
      fs.writeFileSync(file, '﻿' + EIMZO_PS, 'utf8');
    } catch (e) { resolve('script_failed'); return; }
    let out = '';
    try {
      ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], {
        windowsHide: true,
        env: { ...process.env, HOSTELLA_EIMZO_WAIT: String(waitSec), HOSTELLA_EIMZO_HIDE: hide ? '1' : '0',
          HOSTELLA_EIMZO_DIR: scriptDir || require('os').tmpdir(),
          HOSTELLA_EIMZO_HASH: require('crypto').createHash('sha1').update(EIMZO_PS).digest('hex').slice(0, 10) },
      });
    } catch (e) { resolve('spawn_failed'); return; }
    lastEimzoDiag = '';
    // Запас на запуск PowerShell и первую сборку помощника на слабом компьютере;
    // после go отсчёт начинается заново
    const kill = () => { try { ps.kill(); } catch (_) {} lastEimzoDiag = 'killed'; resolve('timeout'); };
    let timer = setTimeout(kill, (waitSec + 180) * 1000);
    rearm = () => { clearTimeout(timer); timer = setTimeout(kill, (waitSec + 60) * 1000); };
    ps.on('error', () => { clearTimeout(timer); resolve('spawn_failed'); });
    ps.stdout.on('data', (d) => { out += String(d); });
    ps.stderr.on('data', (d) => { if (log) log.warn('[kadastr] eimzo ps:', String(d).slice(0, 200)); });
    ps.on('close', () => {
      clearTimeout(timer);
      const lines = out.trim().split(/\r?\n/).map(x => x.trim()).filter(Boolean).filter(x => x !== 'ready');
      const d = lines.filter(x => x.startsWith('diag:')).pop();
      if (d) lastEimzoDiag = d.slice(5).trim().slice(0, 400);
      if (log && lastEimzoDiag) log.info('[kadastr] eimzo:', lastEimzoDiag);
      resolve((lines.filter(x => !x.startsWith('diag:')).pop() || 'no_output').trim());
    });
    ps.stdin.on('error', () => {});
    ps.stdin.write(String(password) + '\n');
  });
  const go = () => {
    if (!ps || sent) return result;
    sent = true;
    try { if (rearm) rearm(); ps.stdin.write('go\n'); ps.stdin.end(); } catch (_) {}
    return result;
  };
  const cancel = () => {
    if (!ps || sent) return;
    sent = true;
    try { ps.stdin.write('stop\n'); ps.stdin.end(); } catch (_) {}
  };
  return { go, cancel, result };
}

module.exports = {
  KADASTR_ORIGIN, isKadastrUrl, safePayUrl,
  buildOneIdLoginScript, buildListovkaScript, buildPayFillScript, buildOtpSubmitScript, buildListFetchScript, PAY_DONE_CHECK,
  startEimzoHelper, eimzoDiag, EIMZO_PS,
};
