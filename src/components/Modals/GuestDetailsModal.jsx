import React, { useState, useRef, useMemo, useEffect } from 'react';
import KadastrCardPicker, { emptyKadastrCard, kadastrCardArg, kadastrCardOk } from '../UI/KadastrCardPicker';
import { kadastrPortalAvailable, portalPayOpen, portalUnpaid, cadastreLimitFor, portalPayLeftMs, fmtPayLeft } from '../../utils/kadastrPortal';
import {
    ChevronLeft, X, DollarSign, CreditCard, QrCode, Magnet, User, Wallet, Clock, Split,
    LogOut, Minus, Plus, Calendar, CalendarDays, ArrowLeftRight, Edit, Trash2, FileText,
    Printer, Lock, ShieldCheck, RotateCcw, UserX, Search, ChevronDown, Camera, Scissors, History, Copy, ArrowRightLeft, AlertTriangle, Settings, MoreHorizontal, Home
} from 'lucide-react';
import QRCode from 'qrcode';
import EmehmonAccountsModal from './EmehmonAccountsModal';
import { openEmehmonArrival, openEmehmonDeparture } from '../../utils/emehmon';
import { minNightPrice, packageMinDays, hasPlans, foreignRule, foreignNightFloor } from '../../utils/pricing';
import { planOf, planPrice, planConfig, PLAN_FULL, PLAN_ROOM, extendsToNewTariff, extensionRate } from '../../utils/stayPlans';
import { cadastreRegFor, cadastreValid, cadastreEndFor, cadastreDaysFor, cadastreMatches, localYmd } from '../../utils/registrationStatus';
import TRANSLATIONS from '../../constants/translations';
import { COUNTRY_FLAGS } from '../../constants/countries';
import { sourceOptions, sourceOf, sourceLabel } from '../../utils/guestSource';
import { getConfig } from '../../utils/appConfig';
import { Flag, getTotalPaid, fmtSum, parseSum, getKppDayNumber, getKppDeadline, getRegistrationWindow } from '../../utils/helpers';
import ConfirmDialog from '../UI/ConfirmDialog';
import { chargeOf, guestSales, canCancelSale } from '../../utils/shop';
import { stableView } from '../UI/stableView';
import { isContractWorker, workerDays } from '../../utils/contractWorkers';

const getStayDetails = (checkInDateTime, days) => {
    const start = new Date(checkInDateTime);
    const checkInHour = start.getHours();
    if (checkInHour === 0) {
        const end = new Date(start);
        end.setDate(end.getDate() + parseInt(days));
        end.setHours(12, 0, 0, 0);
        return { start, end };
    }
    start.setHours(12, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + parseInt(days));
    return { start, end };
};

const printDocument = (type, guest, hostel, lang = 'ru') => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const w = window.open('', '', 'width=800,height=600');
    const date = new Date().toLocaleDateString('ru-RU');
    const time = new Date().toLocaleTimeString('ru-RU');
    const totalPaid = getTotalPaid(guest);
    const esc = (v) => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
    let html = `<html><head><meta charset="UTF-8">
    <title>${type === 'check' ? t('rcptCheckTitle') : type === 'regcard' ? t('rcptRegcardTitle') : t('rcptRefTitle')}</title>
    <style>
        body { font-family: 'Courier New', monospace; padding: 20px; max-width: 600px; margin: 0 auto; }
        .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 15px; }
        .header h2 { margin: 5px 0; font-size: 18px; }
        .info-row { display: flex; justify-content: space-between; margin: 5px 0; font-size: 14px; }
        .info-row .label { font-weight: bold; }
        .total { border-top: 2px dashed #000; margin-top: 15px; padding-top: 10px; font-size: 16px; font-weight: bold; }
        .footer { text-align: center; margin-top: 30px; font-size: 12px; color: #666; }
        .signature { margin-top: 40px; border-top: 1px solid #000; width: 200px; display: inline-block; }
        @media print { body { padding: 10px; } }
    </style></head><body>`;
    if (type === 'check') {
        const total = chargeOf(guest);
        const paid = totalPaid;
        html += `<div class="header"><h2>${hostel.name}</h2>
            <p style="margin: 2px 0; font-size: 12px;">${hostel.address}</p>
            <p style="margin: 2px 0; font-size: 12px;">${t('rcptDate')}: ${date} ${time}</p></div>
            <div style="text-align: center; font-size: 16px; font-weight: bold; margin: 15px 0;">${t('rcptCashReceipt')}</div>
            <div class="info-row"><span class="label">${t('guest')}:</span><span>${esc(guest.fullName)}</span></div>
            <div class="info-row"><span class="label">${t('passport')}:</span><span>${esc(guest.passport || '-')}</span></div>
            <div class="info-row"><span class="label">${t('room')}:</span><span>№${esc(guest.roomNumber)}, ${t('bed2')} ${esc(guest.bedId)}</span></div>
            <div class="info-row"><span class="label">${t('checkIn')}:</span><span>${new Date(guest.checkInDate).toLocaleDateString('ru-RU')}</span></div>
            <div class="info-row"><span class="label">${t('days')}:</span><span>${guest.days}</span></div>
            <div class="info-row"><span class="label">${t('price')}:</span><span>${guest.pricePerNight.toLocaleString()} ${t('sum')}</span></div>
            <div class="total">
                ${Number(guest.servicesTotal) > 0 ? `<div class="info-row"><span>${t('shServicesOnAccount')}:</span><span>${Number(guest.servicesTotal).toLocaleString()} ${t('sum')}</span></div>` : ''}
                <div class="info-row"><span>${t('total')}:</span><span>${total.toLocaleString()} ${t('sum')}</span></div>
                <div class="info-row"><span>${t('paid')}:</span><span>${paid.toLocaleString()} ${t('sum')}</span></div>
                <div class="info-row"><span>${t('debt')}:</span><span style="color: ${(total - paid) > 0 ? '#d63031' : '#00b894'};">${Math.max(0, total - paid).toLocaleString()} ${t('sum')}</span></div>
            </div>
            <div class="footer">${t('rcptThanks').replace('{name}', hostel.name)}<br/>${t('rcptComeAgain')}</div>`;
    } else if (type === 'regcard') {
        html += `<div class="header"><h2>${t('rcptRegcardHeading')}</h2><p style="margin: 2px 0;">${esc(hostel.name)}</p></div>
            <div class="info-row"><span class="label">${t('rcptFio')}:</span><span>${esc(guest.fullName)}</span></div>
            <div class="info-row"><span class="label">${t('birthDate')}:</span><span>${esc(guest.birthDate || '-')}</span></div>
            <div class="info-row"><span class="label">${t('passport')}:</span><span>${esc(guest.passport || '-')}</span></div>
            <div class="info-row"><span class="label">${t('rcptCitizenship')}:</span><span>${esc(guest.country || '-')}</span></div>
            <div class="info-row"><span class="label">${t('checkIn')}:</span><span>${new Date(guest.checkInDate).toLocaleDateString('ru-RU')}</span></div>
            <div class="info-row"><span class="label">${t('checkOut')}:</span><span>${guest.checkOutDate ? new Date(guest.checkOutDate).toLocaleDateString('ru-RU') : '-'}</span></div>
            <div class="info-row"><span class="label">${t('room')}:</span><span>№${esc(guest.roomNumber)}</span></div>
            <div class="info-row"><span class="label">${t('bed2')}:</span><span>№${esc(guest.bedId)}</span></div>
            <div style="margin-top: 40px;"><p>${t('rcptGuestSignature')}: <span class="signature"></span></p><p>${t('rcptDate')}: ${date}</p></div>
            <div class="footer">${t('rcptAutoGenerated')}</div>`;
    } else if (type === 'ref') {
        html += `<div class="header"><h2>${t('rcptRefHeading')}</h2><p style="margin: 2px 0;">${hostel.name}</p>
            <p style="margin: 2px 0; font-size: 11px;">${hostel.address}</p></div>
            <p style="text-align: justify; line-height: 1.6; margin: 20px 0;">
                ${t('rcptRefBody')
                    .replace('{name}', `<strong>${esc(guest.fullName)}</strong>`)
                    .replace('{passport}', esc(guest.passport || '-'))
                    .replace('{hostel}', esc(hostel.name))
                    .replace('{from}', `<strong>${new Date(guest.checkInDate).toLocaleDateString('ru-RU')}</strong>`)
                    .replace('{to}', `<strong>${guest.checkOutDate ? new Date(guest.checkOutDate).toLocaleDateString('ru-RU') : t('rcptPresentTime')}</strong>`)}
            </p>
            <p style="margin: 20px 0;">${t('room')}: №${esc(guest.roomNumber)}, ${t('bed2')}: №${esc(guest.bedId)}</p>
            <p style="margin: 20px 0;">${t('rcptRefPurpose')}</p>
            <div style="margin-top: 60px;"><p>${t('rcptIssueDate')}: ${date}</p>
            <p>${t('rcptAdminSignature')}: _________________</p>
            <p style="text-align: center; margin-top: 20px;">${t('rcptStamp')}</p></div>`;
    }
    html += `</body></html>`;
    w.document.write(html);
    w.document.close();
    w.print();
};

// ─── Договор клиента (3 языка) ───────────────────────────────────────────────
const CONTRACT_I18N = {
    ru: {
        title: 'ДОГОВОР-СОГЛАСОВАНИЕ', sub: 'с ЯТТ Сабирова Ш. Б.', no: '№', addr: 'г. Ташкент, ул. Ниёзбек Йули, дом 43',
        s1h: '1. Предмет договора',
        s1: 'Исполнитель обязуется предоставить услуги по длительному или краткосрочному пребыванию (проживанию) в помещении, расположенном по адресу: {ADDR} (Хостел) (далее — «Услуги»), а Клиент обязуется соблюдать условия настоящего договора и оплатить стоимость проживания.',
        s2h: '2. Предоставление места проживания',
        s2: 'Исполнитель предоставляет Клиенту комнату или койко-место (далее — «место проживания») на условиях, указанных в прайс-листе Исполнителя.',
        s3h: '3. Обязанности клиента',
        s3lead: 'Клиент не приобретает прав на самостоятельное использование помещения и обязуется:',
        obl: ['соблюдать Правила проживания, установленные Исполнителем;', 'не курить в жилых помещениях;', 'не употреблять наркотические вещества;', 'не употреблять алкогольные напитки;', 'не шуметь, не нарушать покой других жильцов;', 'не совершать кражу и не присваивать чужие вещи.'],
        s4h: '4. Подписание договора',
        s4: 'Заполнение и подписание настоящего договора означает полное согласие Клиента с условиями договора и внутренними правилами проживания (пребывания) в жилом помещении Исполнителя.',
        s5h: '5. Информация о клиенте',
        f: { cit: 'Гражданство', name: 'Ф.И.О.', pass: 'Паспортные данные', birth: 'Год рождения', phone: 'Контактный номер', cin: 'Дата приёма и регистрации', cout: 'Дата выбытия', days: 'дн.', room: 'Комната №', bed: 'Койка №' },
        warn: 'Внимание: Администрация Хостела не несёт ответственности за утерянные вещи, денежные средства и драгоценности.',
        s6h: '6. Согласование клиента', sigN: 'Ф.И.О.', sigS: 'Подпись', sigD: 'Дата',
    },
    uz: {
        title: 'KELISHUV-SHARTNOMA', sub: 'YaTT Sabirova Sh. B. bilan', no: '№', addr: 'Toshkent shahri, Niyozbek Yo‘li ko‘chasi, 43-uy',
        s1h: '1. Shartnoma predmeti',
        s1: 'Ijrochi mijozga quyidagi xizmatlarni taqdim etadi: {ADDR} (Xostel) manzilida joylashgan xonalarda qisqa muddatli yoki uzoq muddatli yashash (turar joy) xizmatlari (keyingi o‘rinlarda — «Xizmatlar»).',
        s2h: '2. Turar joy taqdim etish',
        s2: 'Ijrochi mijozga xonani yoki yotoq-o‘rinni (keyingi o‘rinlarda — «turar joy») o‘zining prays-listiga muvofiq to‘lov evaziga taqdim etadi.',
        s3h: '3. Mijozning majburiyatlari',
        s3lead: 'Mijoz turar joydan mustaqil foydalanish huquqiga ega emas va quyidagilarga rioya etishni o‘z zimmasiga oladi:',
        obl: ['Ijrochi belgilagan Turar joy qoidalariga rioya qilish;', 'xonalarda tamaki chekmaslik;', 'narkotik moddalarni iste’mol qilmaslik;', 'spirtli ichimliklarni iste’mol qilmaslik;', 'shovqin qilmaslik, boshqa mijozlarning tinchligini buzmaslik;', 'boshqalarning buyumlariga tajovuz qilmaslik.'],
        s4h: '4. Shartnomani imzolash',
        s4: 'Mazkur shartnomani to‘ldirish va imzolash mijozning shartnoma shartlariga hamda Ijrochi ichki qoidalariga to‘liq roziligini anglatadi.',
        s5h: '5. Mijoz haqida ma’lumotlar',
        f: { cit: 'Fuqaroligi', name: 'F.I.O.', pass: 'Pasport ma’lumotlari', birth: 'Tug‘ilgan sanasi', phone: 'Telefon raqami', cin: 'Qabul qilingan sana', cout: 'Chiqish sanasi', days: 'kun', room: 'Xona №', bed: 'Yotoq-o‘rin №' },
        warn: 'Diqqat: Xostel ma’muriyati yo‘qolgan buyumlar, pul mablag‘lari va qimmatbaho ashyolar uchun javobgar emas.',
        s6h: '6. Mijozning kelishuvi', sigN: 'F.I.O.', sigS: 'Imzo', sigD: 'Sana',
    },
    en: {
        title: 'AGREEMENT-CONTRACT', sub: 'with Sole Proprietor Sabirova Sh. B.', no: 'No.', addr: 'Tashkent, Niyozbek Yuli Street, House 43',
        s1h: '1. Subject of the Agreement',
        s1: 'The Executor undertakes to provide services for short-term or long-term accommodation at the premises located at: {ADDR} (Hostel) (hereinafter — “Services”), and the Client undertakes to comply with the terms of this Agreement and pay for the accommodation.',
        s2h: '2. Provision of Accommodation',
        s2: 'The Executor provides the Client with a room or a bed (hereinafter — “accommodation”) subject to payment in accordance with the Executor’s price list.',
        s3h: '3. Obligations of the Client',
        s3lead: 'The Client does not acquire the right to independent use of the premises and undertakes to:',
        obl: ['comply with the Rules of Residence established by the Executor;', 'not smoke in the rooms;', 'not use narcotic substances;', 'not consume alcoholic beverages;', 'not make noise or disturb other residents;', 'not steal or appropriate other people’s belongings.'],
        s4h: '4. Signing of the Agreement',
        s4: 'Completion and signing of this Agreement shall constitute the Client’s full consent with the terms and conditions of the Agreement as well as with the internal rules governing residence in the Executor’s premises.',
        s5h: '5. Client Information',
        f: { cit: 'Citizenship', name: 'Full Name', pass: 'Passport Details', birth: 'Date of Birth', phone: 'Contact Number', cin: 'Check-in Date', cout: 'Check-out Date', days: 'days', room: 'Room No.', bed: 'Bed No.' },
        warn: 'Attention: The Hostel Administration shall not be held liable for lost items, money, or valuables.',
        s6h: '6. Client’s Consent', sigN: 'Full Name', sigS: 'Signature', sigD: 'Date',
    },
};

// Реквизиты по хостелам (ИП + адрес на 3 языках)
const HOSTEL_LEGAL = {
    hostel1: {
        entity: 'YTT «SABIROVA SHOIRA BAXTIYOROVNA»',
        person: { ru: 'Сабирова Ш. Б.', uz: 'Sabirova Sh. B.', en: 'Sabirova Sh. B.' },
        addr: { ru: 'г. Ташкент, ул. Ниёзбек Йули, дом 43', uz: 'Toshkent shahri, Niyozbek Yo‘li ko‘chasi, 43-uy', en: 'Tashkent, Niyozbek Yuli Street, House 43' },
    },
    hostel2: {
        entity: 'YATT «YULDASHEV AZIZ IRGASHEVICH»',
        person: { ru: 'Юлдашев А. И.', uz: 'Yuldashev A. I.', en: 'Yuldashev A. I.' },
        addr: { ru: 'г. Ташкент, 6-проезд Ниёзбек Йули, дом 41', uz: 'Toshkent shahri, Niyozbek Yo‘li 6-tor ko‘chasi, 41-uy', en: 'Tashkent, Niyozbek Yuli 6th drive, House 41' },
    },
    // Шале: реквизиты ИП и адрес владелец ещё не дал — только название
    hostel3: {
        entity: 'Шале',
        person: { ru: '', uz: '', en: '' },
        addr: { ru: '', uz: '', en: '' },
    },
};
const CONTRACT_SUB = {
    ru: (p) => `с ЯТТ ${p}`,
    uz: (p) => `YaTT ${p} bilan`,
    en: (p) => `with Sole Proprietor ${p}`,
};

const printContract = (guest, hostel, lang = 'ru') => {
    const t = CONTRACT_I18N[lang] || CONTRACT_I18N.ru;
    const legal = HOSTEL_LEGAL[guest.hostelId] || HOSTEL_LEGAL.hostel1;
    const addr = legal.addr[lang] || legal.addr.ru;
    const person = legal.person[lang] || legal.person.ru;
    const sub = person ? (CONTRACT_SUB[lang] || CONTRACT_SUB.ru)(person) : '';
    const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const fd = (d) => d ? new Date(d).toLocaleDateString('ru-RU') : '';
    const logo1 = `${import.meta.env.BASE_URL}Logo.png`;
    const logo2 = `${import.meta.env.BASE_URL}uzbek-tourism.svg`;
    const days = guest.days ? `(${guest.days} ${t.f.days})` : '';
    const w = window.open('', '', 'width=900,height=1200');
    const html = `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><title>${t.title}</title>
    <style>
      *{box-sizing:border-box;margin:0;padding:0;}
      html,body{background:#e7ecf1;font-family:'PT Sans','Segoe UI',Arial,sans-serif;color:#1b2733;font-size:11.5px;line-height:1.45;-webkit-font-smoothing:antialiased;}
      .page{width:210mm;min-height:297mm;margin:20px auto;background:#fff;padding:16mm 17mm 14mm;box-shadow:0 10px 40px rgba(18,62,116,.16);}
      .head{display:flex;align-items:center;justify-content:space-between;gap:20px;}
      .head img{object-fit:contain;display:block;}
      .head .logoA{height:64px;}
      .head .logoB{height:50px;}
      .ent{text-align:center;font-weight:700;font-size:12px;letter-spacing:.4px;color:#2a3a49;margin-top:8px;}
      .rule{border-top:2.5px solid #123e74;margin:8px 0 0;}
      .rule i{display:block;border-top:1px solid #cdd8e6;margin-top:2.5px;}
      .docno{text-align:right;font-size:11px;color:#46566a;margin-top:6px;}
      .title{text-align:center;font-size:19px;font-weight:800;letter-spacing:.6px;color:#123e74;margin-top:2px;}
      .sub{text-align:center;font-size:11.5px;color:#5e7186;margin-bottom:6px;}
      h3{font-size:12.5px;color:#123e74;margin:11px 0 4px;padding-left:9px;border-left:3px solid #ef8a1c;line-height:1.2;}
      p{margin:3px 0;text-align:justify;}
      ul{margin:3px 0 4px;padding-left:22px;}
      li{margin:2px 0;}
      .info{margin-top:6px;border:1px solid #d8e0ea;border-radius:9px;overflow:hidden;}
      table.f{width:100%;border-collapse:collapse;table-layout:fixed;}
      table.f td{padding:7px 13px;font-size:12px;border-bottom:1px solid #edf1f6;vertical-align:middle;}
      table.f tr:last-child td{border-bottom:none;}
      table.f tr:nth-child(odd){background:#fafbfd;}
      .lbl{color:#62748a;font-size:10.5px;font-weight:600;width:23%;white-space:nowrap;}
      .val{font-weight:700;font-size:13px;color:#0d1b2a;border-bottom:1px solid #c2ccd8;min-height:18px;display:block;padding:0 2px 2px;}
      .warn{margin:11px 0;padding:9px 13px;border:1px solid #f0cf86;background:#fff8e7;font-size:10.5px;border-radius:7px;color:#7a5a06;}
      .sign{display:flex;justify-content:space-between;gap:18px;margin-top:22px;font-size:12px;}
      .sign .ln{border-bottom:1px solid #2a3a49;display:inline-block;min-width:150px;}
      .foot{margin-top:16px;padding-top:8px;border-top:1px solid #e7ecf1;text-align:center;font-size:9px;color:#9aa7b6;}
      @media print{
        html,body{background:#fff;}
        .page{width:auto;min-height:auto;margin:0;padding:0;box-shadow:none;}
        .warn,table.f tr:nth-child(odd){-webkit-print-color-adjust:exact;print-color-adjust:exact;}
      }
      @page{size:A4;margin:13mm 15mm;}
    </style></head><body>
      <div class="page">
        <div class="head"><img class="logoA" src="${logo1}" alt=""/><img class="logoB" src="${logo2}" alt=""/></div>
        <div class="ent">${legal.entity}</div>
        <div class="rule"><i></i></div>
        <div class="docno">${t.no} ____________</div>
        <div class="title">${t.title}</div>
        <div class="sub">${sub}</div>
        <h3>${t.s1h}</h3><p>${t.s1.replace('{ADDR}', addr)}</p>
        <h3>${t.s2h}</h3><p>${t.s2}</p>
        <h3>${t.s3h}</h3><p>${t.s3lead}</p><ul>${t.obl.map(o => `<li>${o}</li>`).join('')}</ul>
        <h3>${t.s4h}</h3><p>${t.s4}</p>
        <h3>${t.s5h}</h3>
        <div class="info"><table class="f">
          <tr><td class="lbl">${t.f.cit}</td><td><span class="val">${esc(guest.country || '')}</span></td>
              <td class="lbl">${t.f.phone}</td><td><span class="val">${esc(guest.phone || '')}</span></td></tr>
          <tr><td class="lbl">${t.f.name}</td><td colspan="3"><span class="val">${esc(guest.fullName || '')}</span></td></tr>
          <tr><td class="lbl">${t.f.pass}</td><td><span class="val">${esc(guest.passport || '')}</span></td>
              <td class="lbl">${t.f.birth}</td><td><span class="val">${esc(guest.birthDate ? fd(guest.birthDate) : '')}</span></td></tr>
          <tr><td class="lbl">${t.f.cin}</td><td><span class="val">${esc(fd(guest.checkInDate))}</span></td>
              <td class="lbl">${t.f.cout}</td><td><span class="val">${esc(fd(guest.checkOutDate))} ${days}</span></td></tr>
          <tr><td class="lbl">${t.f.room}</td><td><span class="val">${esc(guest.roomNumber || '')}</span></td>
              <td class="lbl">${t.f.bed}</td><td><span class="val">${esc(guest.bedId || '')}</span></td></tr>
        </table></div>
        <div class="warn">⚠️ ${t.warn}</div>
        <h3>${t.s6h}</h3>
        <div class="sign"><span>${t.sigN}: <span class="ln"></span></span><span>${t.sigS}: <span class="ln"></span></span><span>${t.sigD}: <span class="ln" style="min-width:90px"></span></span></div>
        <div class="foot">${legal.entity}${addr ? ` · ${addr}` : ''}</div>
      </div>
    </body></html>`;
    w.document.write(html);
    w.document.close();
    setTimeout(() => w.print(), 350);
};

// ─── Country list for replace form ─────────────────────────────────────────
const COUNTRIES_LIST = [
    'Узбекистан','Россия','Казахстан','Таджикистан','Кыргызстан',
    'Украина','Беларусь','Азербайджан','Грузия','Армения',
    'Германия','США','Великобритания','Франция','Италия','Испания',
    'Китай','Индия','Турция','ОАЭ','Саудовская Аравия','Иран',
    'Пакистан','Бангладеш','Афганистан','Монголия',
];

// --- GuestDetailsModal ---
const compressPhotoGDM = (file) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
            const MAX = 640;
            const scale = Math.min(1, MAX / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width  = Math.round(img.width  * scale);
            canvas.height = Math.round(img.height * scale);
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.6));
        };
        img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
});

// Лист убытия e-mehmon: автомат снял его в PDF после «Check-Out» (electron/
// emehmonSheet.js) — файл на этом компьютере и копия в облаке. Кассиру нужны
// три вещи: открыть и распечатать; отдать гостю ссылкой — QR на экране, гость
// сканирует и получает PDF в телефон; увидеть, если лист не снят.
const EmehmonSheetRow = ({ guest, notify, t, onFetch }) => {
    const [qr, setQr] = useState(null);
    const [busy, setBusy] = useState(false);
    // Лист заново — со страницы выехавших портала (main-процесс, emehmon-sheet-fetch).
    const refetch = async () => { setBusy(true); try { await onFetch(guest); } finally { setBusy(false); } };
    const sheet = guest.emehmonSheet;
    const err = guest.emehmonSheetError;
    const open = async () => {
        setBusy(true);
        try {
            if (sheet.file && window.electronAPI?.emehmonSheetOpen) {
                const r = await window.electronAPI.emehmonSheetOpen(sheet.file);
                if (r && r.ok) return;
            }
            if (sheet.url) { window.open(sheet.url, '_blank', 'noopener'); return; }
            notify?.(t('emsNoLink'), 'warning');
        } catch (e) { notify?.(`${t('emsOpenFail')}: ${e?.message || ''}`, 'error'); }
        finally { setBusy(false); }
    };
    const share = async () => {
        if (!sheet.url) { notify?.(t('emsNoLink'), 'warning'); return; }
        setBusy(true);
        try { setQr({ url: sheet.url, img: await QRCode.toDataURL(sheet.url, { width: 220, margin: 1 }) }); }
        catch (e) { notify?.(`${t('emsOpenFail')}: ${e?.message || ''}`, 'error'); }
        finally { setBusy(false); }
    };
    const copy = async () => {
        try { await navigator.clipboard.writeText(qr.url); notify?.(t('emsCopied'), 'success'); }
        catch { notify?.(t('emsCopyManual'), 'info'); }
    };
    const when = (iso) => { try { return new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
    if (!sheet || !(sheet.file || sheet.url)) {
        return (
            <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-sm">
                <AlertTriangle size={16} className="shrink-0" />
                <div className="flex-1 min-w-[160px]"><b>{err ? t('emsNotCaptured') : t('emsNoSheetYet')}</b> {err?.message || err?.code || ''} {onFetch ? t('emsFetchHint') : t('emsNotCapturedHint')}</div>
                {onFetch && (
                    <button disabled={busy} onClick={refetch} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 bg-white text-amber-800 text-xs font-bold hover:bg-amber-100 disabled:opacity-50">
                        <RotateCcw size={14} /> {busy ? t('emsFetching') : t('emsFetch')}
                    </button>
                )}
            </div>
        );
    }
    const btn = 'flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 disabled:opacity-50';
    return (
        <div className="px-3 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50">
            <div className="flex flex-wrap items-center gap-2">
                <FileText size={16} className="text-emerald-700 shrink-0" />
                <div className="text-sm flex-1 min-w-[160px]">
                    <b className="text-slate-800">{t('emsSheetTitle')}</b>
                    <div className="text-xs text-slate-500">{when(sheet.at)}{sheet.bytes ? ` · ${Math.max(1, Math.round(sheet.bytes / 1024))} КБ` : ''}</div>
                </div>
                <button disabled={busy} onClick={open} className={btn}><Printer size={14} /> {t('emsOpen')}</button>
                {sheet.url && <button disabled={busy} onClick={share} className={btn}><QrCode size={14} /> {t('emsShare')}</button>}
            </div>
            {qr && (
                <div className="flex flex-wrap items-center gap-3 mt-3">
                    <img src={qr.img} alt="QR" width={140} height={140} className="rounded-lg bg-white" />
                    <div className="text-xs text-slate-600 flex-1 min-w-[160px]">
                        {t('emsShareHint')}
                        <div className="flex gap-2 mt-2">
                            <button onClick={copy} className={btn}><Copy size={13} /> {t('emsCopy')}</button>
                            <button onClick={() => setQr(null)} className={btn}><X size={13} /> {t('emsHide')}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

const GuestDetailsModalInner = ({ guest, room, currentUser, clients = [], guests = [], cadastreRegs = [], onOpenContract, onClose, onUpdate, onPayment, onSuperPayment, onCheckOut, onEmehmonDepart, onFetchSheet, emehmonDepartingIds, onSplit, onOpenMove, onDelete, notify, onReduceDays, onActivateBooking, onReduceDaysNoRefund, hostelInfo, lang, initialView = 'dashboard', onExtend, onTrimDays, isOnline = true, onOpenHistory, onTopUpBalance, onKppConfirm, onKppReset, onKppRecheck, onRegisterAuto, onMoveToCadastre, onKadastrPay, onPriceRequest, onUpgradeTariff, onSwitchPlan, priceWhitelist = [], sales = [], onOpenSale, onCancelSale }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] ?? k;

    const totalPaid = getTotalPaid(guest);
    // Долг = проживание + услуги «в счёт» (utils/shop.js) − оплачено
    const servicesOnAccount = Number(guest.servicesTotal) || 0;
    const debt = chargeOf(guest) - totalPaid;
    // Поиски по большим спискам — только при их смене, а не на каждое нажатие
    // клавиши в поле суммы (карточка перерисовывается при каждом вводе).
    const mySales = useMemo(() => guestSales(sales, guest.id), [sales, guest.id]);
    
    const [currentView, setCurrentView] = useState(initialView); 
    const [payCash, setPayCash] = useState('');
    const [payCard, setPayCard] = useState('');
    const [payQR, setPayQR] = useState('');
    const [payTransfer, setPayTransfer] = useState('');
    const [payBalance, setPayBalance] = useState(0);
    const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
    const [extendDays, setExtendDays] = useState(1);
    const [showPriceReq, setShowPriceReq] = useState(false);
    const [reqPrice, setReqPrice] = useState('');
    const [checkoutManualRefund, setCheckoutManualRefund] = useState('');
    const [checkoutBalanceChoice, setCheckoutBalanceChoice] = useState('balance'); // 'refund' | 'balance' | 'mix'
    const [checkoutMixBalance, setCheckoutMixBalance] = useState('');
    const [checkoutMixRefund,  setCheckoutMixRefund]  = useState('');
    const photoInputRef = useRef(null);
    const handlePhotoUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const b64 = await compressPhotoGDM(file);
        onUpdate(guest.id, { passportPhoto: b64 });
        notify(t('photoSaved'), 'success');
    };

    const toDateInput = (val) => {
        if (!val) return '';
        if (typeof val === 'string' && val.length >= 10) return val.slice(0, 10);
        return '';
    };
    const [editForm, setEditForm] = useState({ 
        fullName: guest.fullName || '', 
        birthDate: toDateInput(guest.birthDate), 
        passport: guest.passport || '', 
        passportIssueDate: toDateInput(guest.passportIssueDate),
        phone: guest.phone || '',
        country: guest.country || 'Узбекистан',
        kppDate: toDateInput(guest.kppDate),
        source: sourceOf(guest, getConfig().guestSources),
        pricePerNight: guest.pricePerNight || 0
    });
    const [splitStartDate, setSplitStartDate] = useState(() => {
        const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().split('T')[0];
    });
    const [kppResetModal, setKppResetModal] = useState(false);
    const [kppResetDate, setKppResetDate] = useState('');
    const [emehmonCfgOpen, setEmehmonCfgOpen] = useState(false);
    const [splitReturnDate, setSplitReturnDate] = useState(() => {
        const d = new Date(); d.setDate(d.getDate() + 2); return d.toISOString().split('T')[0];
    });
    const [reduceDaysNoRefund, setReduceDaysNoRefund] = useState(1);
    const [trimDays, setTrimDays] = useState(1);
    const [superPayAmount, setSuperPayAmount] = useState('');
    // Правка фактической оплаты гостя (админ) — чинит перекос, если оплата
    // откатилась лишний раз (например, по нескольким кликам «удалить платёж»).
    const [fixCash, setFixCash] = useState(String(parseInt(guest.paidCash) || 0));
    const [fixCard, setFixCard] = useState(String(parseInt(guest.paidCard) || 0));
    const [fixQR,   setFixQR]   = useState(String(parseInt(guest.paidQR)   || 0));
    const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
    const [newStartDate, setNewStartDate] = useState(() => {
        try { return guest.checkInDate ? new Date(guest.checkInDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]; }
        catch(e) { return new Date().toISOString().split('T')[0]; }
    });

    // --- Replace guest state ---
    const [replaceTab,     setReplaceTab]     = useState('db');
    const [replaceSearch,  setReplaceSearch]  = useState('');
    const [selectedClient, setSelectedClient] = useState(null);
    const [replaceNew,     setReplaceNew]     = useState({
        fullName: '', passport: '', birthDate: '', country: 'Узбекистан', phone: '', passportIssueDate: ''
    });

    const isBooking    = guest.status === 'booking';
    const isCheckedOut = guest.status === 'checked_out';
    // Рабочий по договору: оплата, продление и выселение — только в договоре
    const isWorker     = isContractWorker(guest);
    const isAdmin      = currentUser.role === 'admin' || currentUser.role === 'super';
    const canMoveDate  = isAdmin || currentUser.login === 'fazliddin';
    const canEditPrice = isAdmin || currentUser.login === 'fazliddin'; // редактировать цену в карточке — только Fazliddin/админ
    const canPay = !isAdmin
        && !(guest.hostelId === 'hostel1' && currentUser.permissions?.canPayInHostel1 === false)
        && !(guest.hostelId === 'hostel2' && currentUser.permissions?.canPayInHostel2 === false);

    const today    = new Date();
    const checkIn  = new Date(guest.checkInDate);
    const daysStayed = Math.min(Math.max(1, Math.ceil((today - checkIn)/(1000*60*60*24))), parseInt(guest.days));
    const actualCost = daysStayed * parseInt(guest.pricePerNight);
    // Услуги «в счёт» гасятся из оплаченного так же, как проживание —
    // иначе при выселении их вернули бы гостю как переплату.
    const balance    = totalPaid - actualCost - servicesOnAccount;
    // Тарифные правила: цена ниже минимума комнаты = пакет/скидка → продление
    // только пакетом. Минимум и мин.дни — по комнате/филиалу/дате заезда (utils/pricing).
    const _priceDate = guest.checkInDate ? new Date(guest.checkInDate) : new Date();
    // Тарифы с завтраком (второй хостел с 01.10): минимум — цена тарифа гостя
    // по его стране; пакета и «продления только пакетом» там нет.
    const guestPlan = planOf(guest);
    const plansAtStay = hasPlans(guest.hostelId, _priceDate);
    const plansNow = !!planConfig(guest.hostelId, new Date(), getConfig());
    const MIN_NIGHT_PRICE = minNightPrice(guest.hostelId, guest.roomNumber, _priceDate, undefined, { plan: guestPlan, country: guest.country, days: guest.days });
    const PACKAGE_MIN_DAYS = packageMinDays(_priceDate, undefined, { hostelId: guest.hostelId, country: guest.country });
    const guestRate = parseInt(guest.pricePerNight) || 0;
    const isBelowMinRate = guestRate > 0 && guestRate < MIN_NIGHT_PRICE;
    // Понижение цены одобрено: флаг на госте ИЛИ паспорт в списке разрешённых
    const normPass = (p) => (p || '').replace(/\s/g, '').toUpperCase();
    const wlEntry = useMemo(() => priceWhitelist.find(w => normPass(w.passport || w.id) === normPass(guest.passport)),
        [priceWhitelist, guest.passport]); // eslint-disable-line react-hooks/exhaustive-deps
    const isPriceApproved = !!guest.priceReductionAllowed || !!wlEntry;
    const approvedPrice = parseInt(guest.approvedPrice) || parseInt(wlEntry?.price) || 0;
    // Продление по новому тарифу (владелец 2026-10-01): гость по старой цене
    // (оплаченные дни не трогаем) или ночной заезд — продлённые сутки идут
    // новым проживанием с конца оплаченных дней по цене тарифа. Есть уже
    // продолжение — продлевается оно, по своей цене.
    const contTarget = guest.continuedBy ? guests.find(x => x.id === guest.continuedBy) : null;
    const newTariffExt = !contTarget && guest.status === 'active' && extendsToNewTariff(guest, new Date(), getConfig());
    const promoNextRate = contTarget
        ? (parseInt(contTarget.pricePerNight) || 0)
        : newTariffExt
            ? (planPrice(guest.hostelId, PLAN_ROOM, guest.country, new Date(), getConfig()) || minNightPrice(guest.hostelId, guest.roomNumber, new Date()))
            : 0;
    // Иностранец в первом филиале (15.11.2026): продлённые сутки — по правилу,
    // а не по прежней цене: меньше 5 суток — 100 000, от 5 — 90 000. Если цена
    // другая, продление идёт новым проживанием с конца оплаченных дней.
    const foreignExt = !isPriceApproved && !plansNow && guest.status === 'active' ? foreignRule(guest.hostelId, guest.country, new Date()) : null;
    const foreignExtRate = foreignExt ? foreignNightFloor(foreignExt, parseInt(extendDays) || 0) : 0;
    const extRate = foreignExtRate || extensionRate({ approvedPrice: isPriceApproved ? approvedPrice : 0, tariffRate: promoNextRate, guestRate });
    // Пакет-онли действует, только если понижение НЕ одобрено
    const packageOnly = isBelowMinRate && !isPriceApproved && !plansAtStay && !foreignExt;
    // Невозвратный пакетный тариф: при выселении переплата не возвращается (пакет сгорает)
    const isNonRefundable = !!guest.nonRefundable || guest.tariff === 'package';
    // Учитываем и переплату, уже ушедшую на баланс во время проживания
    // (balanceCredited) — иначе при выселении её предложат вернуть повторно.
    const alreadySettledRefund = Math.max(0, Number(guest.refundSettledAmount || 0))
        + Math.max(0, Number(guest.balanceCredited || 0));
    const refundableNow = isNonRefundable ? 0 : (balance > 0 ? Math.max(0, balance - alreadySettledRefund) : 0);

    // Для тарифа ниже 70 000 (без одобрения) продление только пакетом — минимум 10 дней
    useEffect(() => {
        if (currentView === 'extend' && packageOnly) {
            setExtendDays(d => Math.max(parseInt(d) || 1, PACKAGE_MIN_DAYS));
        }
    }, [currentView, packageOnly]);

    // Bonus days: first check guest.bonusDaysAdded (already applied), then client remaining balance
    const clientRecord = useMemo(() => {
        const normStr = s => (s || '').replace(/\s/g, '').toUpperCase();
        const gp = normStr(guest.passport), gn = normStr(guest.fullName);
        return clients.find(c =>
            (c.passport && gp && normStr(c.passport) === gp) ||
            (gn && normStr(c.fullName) === gn));
    }, [clients, guest.passport, guest.fullName]);
    const clientBalance = clientRecord?.balance || 0;
    const bonusDays = (guest.bonusDaysAdded || 0) > 0
        ? (guest.bonusDaysAdded || 0)
        : (clientRecord?.bonusDays || 0);

    // For trimDays view — effective end date includes bonus
    const bonusDaysAvailForTrim = guest.bonusCheckOutDate
        ? Math.max(0, Math.round((new Date(guest.bonusCheckOutDate).getTime() - new Date(guest.checkOutDate).getTime()) / 86400000))
        : 0;
    const effectiveEndDateForTrim = guest.bonusCheckOutDate ? new Date(guest.bonusCheckOutDate) : new Date(guest.checkOutDate);
    const maxTrimDays = Math.max(1, parseInt(guest.days||1) - 1 + bonusDaysAvailForTrim);
    const regularDaysToTrimPreview = Math.max(0, trimDays - bonusDaysAvailForTrim);

    const disableWheel = e => e.target.blur();
    const goBack = () => { setCurrentView('dashboard'); setPayCash(''); setPayCard(''); setPayQR(''); setPayBalance(0); };

    // Вычисляем конфликт: следующий гость на том же месте после окончания текущей брони
    const extendConflict = useMemo(() => {
        if (!guests?.length) return null;
        const baseCo = (guest.bonusCheckOutDate && new Date(guest.bonusCheckOutDate) > new Date(guest.checkOutDate))
            ? guest.bonusCheckOutDate : guest.checkOutDate;
        const baseDate = new Date(baseCo);
        baseDate.setHours(12, 0, 0, 0);
        const nextConflict = guests
            .filter(g =>
                g.id !== guest.id &&
                g.roomId === guest.roomId &&
                String(g.bedId) === String(guest.bedId) &&
                (g.status === 'booking' || g.status === 'active') &&
                new Date(g.checkInDate) >= baseDate
            )
            .sort((a, b) => new Date(a.checkInDate) - new Date(b.checkInDate))[0];
        if (!nextConflict) return null;
        const maxDays = Math.max(0, Math.floor((new Date(nextConflict.checkInDate) - baseDate) / (1000 * 60 * 60 * 24)));
        return { maxDays, nextGuest: nextConflict, isOver: (parseInt(extendDays) || 1) > maxDays };
    }, [guests, guest, extendDays]);

    const applyMagnet = field => {
        const extCost = currentView === 'extend' ? extendDays * extRate : 0;
        const total  = debt + extCost;
        const others = (field !== 'payCash'     ? (parseInt(payCash)||0)     : 0)
                     + (field !== 'payCard'     ? (parseInt(payCard)||0)     : 0)
                     + (field !== 'payQR'       ? (parseInt(payQR)||0)       : 0)
                     + (field !== 'payTransfer' ? (parseInt(payTransfer)||0) : 0)
                     + payBalance;
        const rem = Math.max(0, total - others);
        if (field === 'payCash')     setPayCash(String(rem));
        if (field === 'payCard')     setPayCard(String(rem));
        if (field === 'payQR')       setPayQR(String(rem));
        if (field === 'payTransfer') setPayTransfer(String(rem));
    };

    const handlePayDebt = async () => {
        if (isPaymentSubmitting) return;
        const c=parseInt(payCash)||0, cd=parseInt(payCard)||0, q=parseInt(payQR)||0, tr=parseInt(payTransfer)||0, b=payBalance||0;
        if (c+cd+q+tr+b<=0) return notify(t('enterAmount'),'error');
        setIsPaymentSubmitting(true);
        try {
            await onPayment(guest.id, {cash:c, card:cd, qr:q, transfer:tr, balance:b});
        } catch(e) {
            notify(e.message || t('paymentError'), 'error');
        } finally {
            setIsPaymentSubmitting(false);
        }
    };

    // Скрытый вызов «Зачёт суммы»: долгое нажатие (1.5с) на иконку «Чек».
    // Пункта в меню для fazliddin нет — чтобы подменный кассир на общем логине не видел соблазна.
    // Операция всё равно пишется в аудит-лог (см. handleSuperPayment).
    const canSuperPay = currentUser.role === 'super' || currentUser.login === 'fazliddin';

    // Перевод и баланс не редактируем — они переносятся в новую сумму как есть
    const fixedOther = (parseInt(guest.paidTransfer) || 0) + (parseInt(guest.paidBalance) || 0);
    const fixedTotal = (parseInt(fixCash) || 0) + (parseInt(fixCard) || 0) + (parseInt(fixQR) || 0) + fixedOther;
    const handleFixPaid = () => {
        const c = parseInt(fixCash) || 0, k = parseInt(fixCard) || 0, q = parseInt(fixQR) || 0;
        if (c < 0 || k < 0 || q < 0) { notify(t('amountsCannotBeNegative'), 'error'); return; }
        if (!window.confirm(t('fixPaidConfirm').replace('{new}', fixedTotal.toLocaleString()).replace('{old}', totalPaid.toLocaleString()))) return;
        onUpdate(guest.id, { paidCash: c, paidCard: k, paidQR: q, amountPaid: fixedTotal });
        notify(t('paidFixed'), 'success');
    };
    const superPayHoldRef = useRef(null);
    const superPayTriggeredRef = useRef(false);
    const startSuperPayHold = () => {
        if (!canSuperPay || isCheckedOut) return;
        superPayHoldRef.current = setTimeout(() => {
            superPayTriggeredRef.current = true;
            setCurrentView('superPay');
        }, 1500);
    };
    const cancelSuperPayHold = () => {
        if (superPayHoldRef.current) { clearTimeout(superPayHoldRef.current); superPayHoldRef.current = null; }
    };

    const handleSuperPaymentLocal = async () => {
        const amount = parseInt(superPayAmount) || 0;
        if (amount <= 0) return notify(t('enterAmount'), 'error');
        if (isPaymentSubmitting) return;
        setIsPaymentSubmitting(true);
        try {
            if (onSuperPayment) await onSuperPayment(guest.id, amount);
            setSuperPayAmount('');
        } catch(e) {
            notify(e.message || t('error'), 'error');
        } finally {
            setIsPaymentSubmitting(false);
        }
    };

    /**
     * Перевод «без завтрака ↔ с завтраком». С сегодняшнего дня: прожитые сутки
     * по прежней цене, оставшиеся — по новой. Гостю, заселённому по старым
     * ценам, — с даты начала тарифов (новая цена с 1-го для всех).
     */
    const planTarget = guestPlan === PLAN_FULL ? PLAN_ROOM : PLAN_FULL;
    const planTargetPrice = plansNow ? planPrice(guest.hostelId, planTarget, guest.country, new Date(), getConfig()) : null;
    const handleSwitchPlanClick = () => {
        if (!onSwitchPlan || !planTargetPrice) return;
        const msg = t('planSwitchConfirm')
            .replace('{plan}', t(planTarget === PLAN_FULL ? 'planFull' : 'planRoom'))
            .replace('{price}', planTargetPrice.toLocaleString())
            + t('planSwitchFromToday');
        if (window.confirm(msg)) onSwitchPlan(guest, planTarget);
    };

    const handleUpgrade = () => {
        if (!onUpgradeTariff) return;
        const days = parseInt(guest.days) || 0;
        const newTotal = MIN_NIGHT_PRICE * days;
        const extra = Math.max(0, newTotal - totalPaid);
        const msg = t('upgradeConfirm').replace('{price}', MIN_NIGHT_PRICE.toLocaleString()).replace('{days}', days).replace('{total}', newTotal.toLocaleString())
            + (extra > 0 ? t('upgradeConfirmExtra').replace('{extra}', extra.toLocaleString()) : '');
        if (window.confirm(msg)) {
            onUpgradeTariff(guest, MIN_NIGHT_PRICE);
            onClose();
        }
    };

    const handleExtend = async () => {
        const days = parseInt(extendDays); if (!days) return;
        // Тариф ниже 70 000 без одобрения — продлевать можно только пакетом (минимум 10 дней)
        if (packageOnly && days < PACKAGE_MIN_DAYS) {
            return notify(t('extendPackageOnlyError').replace('{min}', MIN_NIGHT_PRICE.toLocaleString()).replace('{days}', PACKAGE_MIN_DAYS), 'error');
        }
        // Блокируем продление, если конфликт с другим заселением
        if (extendConflict?.isOver) {
            const d = new Date(extendConflict.nextGuest.checkInDate).toLocaleDateString('ru-RU');
            return notify(t('extendConflictError').replace('{name}', extendConflict.nextGuest.fullName).replace('{date}', d).replace('{max}', extendConflict.maxDays), 'error');
        }
        setIsPaymentSubmitting(true);
        // Прибавляем к существующим значениям — не пересчитываем из временных меток,
        // чтобы избежать ошибок округления при смеси date-only и ISO-строк
        const existingDays = parseInt(guest.days) || 0;
        const newDays  = existingDays + days;
        // По одобренному понижению — считаем доплату по одобренной цене
        const newTotal = (guest.totalPrice || 0) + extRate * days;

        // Если есть активный бонусный период — продлеваем ОТ конца бонуса, чтобы
        // бонус остался на своих ячейках (посередине бара), а не сдвигался в конец
        const baseCo = (guest.bonusCheckOutDate && new Date(guest.bonusCheckOutDate) > new Date(guest.checkOutDate))
            ? guest.bonusCheckOutDate
            : guest.checkOutDate;
        const coMs    = new Date(baseCo).getTime();
        const baseDate = new Date(coMs);
        baseDate.setHours(12, 0, 0, 0);
        const newCoDate = new Date(baseDate);
        newCoDate.setDate(newCoDate.getDate() + days);
        const newCheckOut = newCoDate.toISOString();

        // Если нет интернета — игнорируем оплату, иначе данные не сохранятся
        const c=isOnline?(parseInt(payCash)||0):0, cd=isOnline?(parseInt(payCard)||0):0, q=isOnline?(parseInt(payQR)||0):0;

        if (onExtend) {
            // Апп-уровень: с поддержкой undo
            await onExtend(guest.id, {
                extendDays: days,
                payCash: c, payCard: cd, payQR: q,
                prevDays:          parseInt(guest.days),
                prevTotalPrice:    guest.totalPrice || 0,
                prevCheckOut:      guest.checkOutDate,
                prevBonusCheckOut: guest.bonusCheckOutDate || null,
                prevStatus:        guest.status,
                newDays, newTotalPrice: newTotal, newCheckOut,
                // Цена суток, которую видел кассир (с учётом одобренного понижения):
                // продление по тарифу и по продолжению берут её, а не цену тарифа
                rate: extRate,
                // Иностранец: цена продления по правилу; если она другая —
                // продление новым проживанием по этой цене (useGuestActions)
                foreign: !!foreignExt,
            });
            setIsPaymentSubmitting(false);
        } else {
            // fallback: прямой вызов
            onUpdate(guest.id, { days: newDays, totalPrice: newTotal, status:'active', checkOutDate: newCheckOut });
            if (c+cd+q>0) {
                setTimeout(()=>{ onPayment(guest.id,{cash:c,card:cd,qr:q}); notify(t('extendedByDays').replace('{days}', days),'success'); setIsPaymentSubmitting(false); goBack(); },300);
            } else { notify(t('extendedByDaysDebt').replace('{days}', days),'success'); setIsPaymentSubmitting(false); goBack(); }
        }
    };

    const handleDoCheckout = () => {
        if (checkoutBalanceChoice === 'balance') {
            onCheckOut(guest, { totalPrice: actualCost, refundAmount: refundableNow, leaveOnBalance: true });
        } else if (checkoutBalanceChoice === 'mix') {
            const mbRaw = parseInt(checkoutMixBalance) || 0;
            const mrRaw = parseInt(checkoutMixRefund)  || 0;
            const mb = Math.max(0, Math.min(mbRaw, refundableNow));
            const mr = Math.max(0, Math.min(mrRaw, Math.max(0, refundableNow - mb)));
            onCheckOut(guest, { totalPrice: actualCost, refundAmount: mr, mixBalanceAmount: mb, leaveOnBalance: false });
        } else {
            const refundRaw = checkoutManualRefund ? parseInt(checkoutManualRefund) : refundableNow;
            const refund = Math.max(0, Math.min(refundRaw || 0, refundableNow));
            onCheckOut(guest, { totalPrice: actualCost, refundAmount: refund, leaveOnBalance: false });
        }
    };

    const handleDoSplit = () => {
        const s0 = new Date(guest.checkInDate); s0.setHours(0,0,0,0);
        const ss = new Date(splitStartDate);    ss.setHours(0,0,0,0);
        const se = new Date(splitReturnDate);   se.setHours(0,0,0,0);
        if (ss <= s0) return notify(t('pauseAfterCheckin'),'error');
        if (se <= ss) return notify(t('returnAfterLeave'),'error');
        const ms = 1000*60*60*24;
        const before = Math.floor((ss-s0)/ms), gap = Math.floor((se-ss)/ms);
        if (before >= parseInt(guest.days)) return notify(t('pauseExceedsTerm'),'error');
        onSplit(guest, before, gap); onClose();
    };

    const handleReplaceFromDB = () => {
        if (!selectedClient) return notify(t('selectGuestFromList'), 'error');
        const { fullName, passport, birthDate, country, phone, passportIssueDate } = selectedClient;
        onUpdate(guest.id, { fullName, passport, birthDate: birthDate||'', country: country||'Узбекистан', phone: phone||'', passportIssueDate: passportIssueDate||'' });
        notify(t('guestReplaced'), 'success');
        goBack();
    };
    const handleReplaceNew = () => {
        if (!replaceNew.fullName.trim()) return notify(t('enterName'), 'error');
        onUpdate(guest.id, { ...replaceNew });
        notify(t('guestReplaced'), 'success');
        goBack();
    };

    const handleSaveInfo    = () => {
        // Иностранец без даты выдачи паспорта — e-mehmon его не примет: не даём
        // ни сохранить анкету иностранца, ни сменить страну с Узбекистана.
        if (editForm.country && editForm.country !== 'Узбекистан' && !editForm.passportIssueDate) {
            notify(t('foreignNeedIssueDate'), 'error');
            return;
        }
        const updates = {
            ...editForm, 
            fullName: (editForm.fullName || '').toUpperCase(),
            passport: (editForm.passport || '').toUpperCase(),
            totalPrice: parseInt(editForm.pricePerNight) * parseInt(guest.days) 
        };
        // Если kppDate не заполнен — не затирать существующее значение
        if (!updates.kppDate && guest.kppDate) updates.kppDate = guest.kppDate;
        // kppRegistered не трогаем, если дата не изменилась
        if (updates.kppDate === toDateInput(guest.kppDate)) updates.kppRegistered = guest.kppRegistered;
        // Дату КПП не меняли — не переписывать её (иначе портальная стала бы «ручной»)
        if (toDateInput(updates.kppDate) === toDateInput(guest.kppDate)) delete updates.kppDate;
        onUpdate(guest.id, updates);
        goBack();
    };

    const copyRegistrationData = () => {
        const birthDateFormatted = guest.birthDate ? new Date(guest.birthDate).toLocaleDateString('ru-RU') : '—';
        const issueDateFormatted = guest.passportIssueDate ? new Date(guest.passportIssueDate).toLocaleDateString('ru-RU') : '—';
        const text = `${guest.fullName || '—'}\n${t('birthDateShort')}: ${birthDateFormatted}\n${t('passport')}: ${guest.passport || '—'}\n${t('issuedLabel')}: ${issueDateFormatted}\n${t('country')}: ${guest.country || '—'}`;
        navigator.clipboard.writeText(text).then(() => {
            notify(t('dataCopied'), 'success');
        }).catch(() => {
            notify(t('copyError'), 'error');
        });
    };
    const handleDelete      = () => { setConfirmDeleteOpen(true); };
    const handleReduceNR    = () => { onReduceDaysNoRefund(guest, parseInt(reduceDaysNoRefund)); onClose(); };
    const handleMoveBooking = () => {
        const s = new Date(newStartDate); s.setHours(12,0,0,0);
        // Вычисляем фактическую продолжительность из хранимых дат (не из guest.days,
        // который мог устареть после drag/resize в календаре)
        const ciMs  = guest.checkInDate ? new Date(guest.checkInDate).getTime() : 0;
        const coFld = guest.checkOutDate ? new Date(guest.checkOutDate).getTime() : 0;
        const actualDays = (ciMs && coFld > ciMs)
            ? Math.max(parseInt(guest.days) || 1, Math.round((coFld - ciMs) / 86400000))
            : parseInt(guest.days) || 1;
        const stay = getStayDetails(s.toISOString(), actualDays);
        const moveData = { checkInDate: s.toISOString(), checkOutDate: stay.end.toISOString() };
        // Shift bonusCheckOutDate by the same delta if it exists
        if (guest.bonusCheckOutDate) {
            const oldIn = new Date(guest.checkInDate); oldIn.setHours(12,0,0,0);
            const deltaMs = s.getTime() - oldIn.getTime();
            moveData.bonusCheckOutDate = new Date(new Date(guest.bonusCheckOutDate).getTime() + deltaMs).toISOString();
        }
        onUpdate(guest.id, moveData);
        notify(t('dateChanged')); goBack();
    };
    const handlePrint = type => printDocument(type, guest, hostelInfo, lang);

    // ── Карточка гостя, первый экран (владелец 2026-10-01: «слишком много
    //    информации, приходится прокручивать»): деньги+проживание и главные
    //    кнопки сверху; предупреждения — только когда нужно действие; данные
    //    гостя свёрнуты; редкие действия — в меню «Ещё».
    const [infoOpen, setInfoOpen] = useState(false);
    const [moreOpen, setMoreOpen] = useState(false);
    // «В кадастр»: { from, days, until, busy } или null
    const [cadMove, setCadMove] = useState(null);
    const openCadMove = () => {
        const from = localYmd();
        // По умолчанию — до конца проживания (день выезда не считаем)
        const co = guest.checkOutDate ? localYmd(new Date(guest.checkOutDate)) : '';
        const left = co ? cadastreDaysFor(from, co) - 1 : 0;
        const days = Math.max(1, left || 30);
        setCadMove({ from, days: String(days), until: cadastreEndFor(from, days), busy: false, card: emptyKadastrCard() });
    };
    // Листок на сайте кадастра оформляется сразу, если кадастр начинается сегодня
    const cadPortalNow = !!cadMove && kadastrPortalAvailable() && cadMove.from <= localYmd();
    const canKadSetup = currentUser?.role === 'admin' || currentUser?.role === 'super';
    // «Оплатить» / «Оформить на сайте» из карточки кадастра: { kind, card, busy }
    const [kadAct, setKadAct] = useState(null);
    const runKadAct = async () => {
        if (!kadAct || kadAct.busy || !cadReg) return;
        setKadAct(a => ({ ...a, busy: true }));
        try {
            await onKadastrPay?.(cadReg, kadastrCardArg(kadAct.card));
        } finally { setKadAct(null); }
    };
    const cadMoveDays = cadMove ? (parseInt(cadMove.days, 10) || 0) : 0;
    // Предел кадастра (30 дней от въезда) — если сайт его уже сообщал
    const cadLimit = cadastreLimitFor(guest, (cadastreRegs || []).filter(r => cadastreMatches(r, guest)));
    const cadOverLimit = !!cadMove && !!cadLimit && !!cadMove.until && cadMove.until > cadLimit;
    const cadMoveOk = !!cadMove && !!cadMove.from && cadMoveDays > 0 && !!cadMove.until && cadMove.until >= cadMove.from && kadastrCardOk(cadMove.card) && !cadOverLimit;
    const submitCadMove = async () => {
        if (!cadMoveOk || cadMove.busy || !onMoveToCadastre) return;
        setCadMove(m => ({ ...m, busy: true }));
        const ok = await onMoveToCadastre(guest, { startDate: cadMove.from, endDate: cadMove.until, days: cadMoveDays, card: kadastrCardArg(cadMove.card) });
        if (ok) setCadMove(null); else setCadMove(m => (m ? { ...m, busy: false } : m));
    };
    const [printOpen, setPrintOpen] = useState(false);
    const isForeign = !!guest.country && guest.country !== 'Узбекистан';
    const kppUrgent = (() => {
        if (!guest.kppDate || !isForeign) return false;
        if (guest.kppSituation && !guest.kppSituationDecision) return true;
        const w = getRegistrationWindow(guest.country);
        return !guest.kppRegistered && getKppDayNumber(guest.kppDate) >= w - 1;
    })();
    // Регистрация по кадастру — та же, что считают «Оформить» и автоматика
    const cadReg = cadastreRegFor(guest, cadastreRegs);
    const cadOk = cadastreValid(cadReg);          // истёкший кадастр — не регистрация
    // Перевод живущего гостя в кадастр: только дни; дом, вывод из e-mehmon и
    // возврат после конца — программа сама
    const canCadMove = !!onMoveToCadastre && guest.status === 'active' && guest.roomId !== 'DEBT_ONLY' && !cadOk;
    const cadUrgent = (() => {
        const r = cadReg;
        if (!r) return false;
        return Math.ceil((new Date(r.endDate + 'T23:59:59') - Date.now()) / 86400000) <= 3;
    })();
    const renderKppCard = () => {
        if (!(guest.kppDate && guest.country && guest.country !== 'Узбекистан')) return null;
        // День прибытия = 1. Срок без регистрации зависит от гражданства.
        const regWindow = getRegistrationWindow(guest.country);
        const days = getKppDayNumber(guest.kppDate);
        const deadline = getKppDeadline(guest.kppDate, regWindow);
        const needsReg = days >= regWindow - 1 && !guest.kppRegistered;
        const overdue = days > regWindow && !guest.kppRegistered;
        const isSuper = currentUser?.role === 'super' || currentUser?.role === 'admin' || currentUser?.login === 'fazliddin';
        const lastStay = Array.isArray(guest.emehmonStays) && guest.emehmonStays.length ? guest.emehmonStays[guest.emehmonStays.length - 1] : null;
        const situation = guest.kppSituation && !guest.kppSituationDecision ? guest.kppSituation : null;
        return (
            <div className={`rounded-xl p-3 border ${situation ? 'bg-rose-50 border-rose-300' : needsReg ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'}`}>
                <div className="text-[10px] font-bold text-slate-400 uppercase mb-2 flex items-center gap-2">
                    {t('kppRegistration')}
                    <span className={`normal-case tracking-normal px-1.5 py-0.5 rounded-full text-[10px] font-bold ${guest.kppSource === 'emehmon' ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>
                        {guest.kppSource === 'emehmon' ? t('kppSourcePortal') : t('kppSourceManual')}
                    </span>
                </div>
                {situation && (
                    <div className="mb-2 text-xs font-bold text-rose-700">⚠️ {t('kppSituationShort')}: {t(situation.reason === 'gap_after_hotel' ? 'kppReasonGapAfterHotel' : 'kppReasonGapAfterKpp')}</div>
                )}
                <div className="flex items-center justify-between gap-2">
                    <div>
                        <div className="text-xs font-semibold text-slate-700">{t('kppDateLabel')}: {new Date(guest.kppDate).toLocaleDateString('ru-RU')}{guest.kppNumber ? <span className="text-slate-400"> · №{guest.kppNumber}</span> : null}</div>
                        {lastStay && (
                            <div className="text-[11px] font-semibold text-slate-500 mt-0.5">{t('kppLastHotel')}: <b className="text-slate-700">{lastStay.hotel || '—'}</b> · {lastStay.to ? new Date(lastStay.to).toLocaleDateString('ru-RU') : '—'}</div>
                        )}
                        {deadline && (
                            <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
                                {t('registrationUntil')}: <span className={overdue ? 'text-rose-600 font-bold' : 'text-slate-700 font-bold'}>{deadline.toLocaleDateString('ru-RU')}</span> <span className="text-slate-400">({regWindow} {t('daysShort')})</span>
                            </div>
                        )}
                        <div className={`text-xs font-bold mt-0.5 ${needsReg ? 'text-amber-700' : 'text-slate-500'}`}>
                            {guest.kppRegistered
                                ? `✅ ${t('kppConfirmed')}`
                                : overdue
                                    ? `⚠️ ${t('kppOverdue').replace('{n}', days)}`
                                    : needsReg
                                    ? `⚠️ ${t('kppNeedReg').replace('{n}', days)}`
                                    : t('kppDayOf').replace('{n}', days).replace('{total}', regWindow)}
                        </div>
                    </div>
                    <div className="flex flex-col gap-1.5 shrink-0">
                        {needsReg && onKppConfirm && (
                            <button
                                onClick={() => { onKppConfirm(guest.id); notify(t('kppConfirmed'), 'success'); }}
                                className="px-4 py-2 bg-amber-500 text-white rounded-xl text-xs font-bold hover:bg-amber-600 transition-colors"
                            >{t('confirm')}</button>
                        )}
                        {isSuper && onKppReset && (
                            <button
                                onClick={() => { setKppResetDate(new Date().toISOString().slice(0,10)); setKppResetModal(true); }}
                                className="px-3 py-1.5 bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-600 rounded-xl text-[10px] font-bold transition-colors border border-slate-200"
                            >↺ {t('resetBtn')}</button>
                        )}
                        {onKppRecheck && !!window.electronAPI?.emehmonPassportCheck && (
                            <button
                                onClick={() => onKppRecheck(guest)}
                                className="px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-xl text-[10px] font-bold transition-colors border border-indigo-200"
                            >🔍 {t('kppRecheck')}</button>
                        )}
                    </div>
                </div>
            </div>
        );
    };
    const renderCadastre = () => {
        if (!cadReg) return null;
        const daysLeft = Math.ceil((new Date(cadReg.endDate + 'T23:59:59') - Date.now()) / 86400000);
        const isExpired = daysLeft < 0;
        const isExpiring = !isExpired && daysLeft <= 3;
        // Листок на сайте не оплачен — красный, а не «всё хорошо» (13.11.2026)
        const unpaid = portalUnpaid(cadReg.portal);
        return (
            <div className={`rounded-xl p-3 border ${
                isExpired || unpaid ? 'bg-rose-50 border-rose-300' :
                isExpiring ? 'bg-amber-50 border-amber-300' :
                             'bg-emerald-50 border-emerald-200'
            }`}>
                <div className="text-[10px] font-bold text-slate-400 uppercase mb-2">🏠 {t('cadastreRegistration')}</div>
                <div className="flex items-center justify-between gap-2">
                    <div className="space-y-0.5">
                        {cadReg.cadastreAddress && <div className="text-xs text-slate-500">📍 {cadReg.cadastreAddress}</div>}
                        <div className="text-xs font-semibold text-slate-700">
                            {cadReg.startDate} → {cadReg.endDate} ({cadReg.days || '?'} {t('daysShort')})
                        </div>
                        {cadReg.backToEmehmon && (
                            <div className="text-[11px] font-semibold text-indigo-600">↩ {t('cadMoveBackOn').replace('{date}', new Date(cadReg.endDate + 'T12:00:00').toLocaleDateString('ru-RU'))}</div>
                        )}
                        {cadReg.portal?.status === 'saved' && (
                            <div className="text-[11px] font-semibold text-slate-600">
                                🧾 {t('cadPortalSavedShort').replace('{sum}', Number(cadReg.portal.amount || 0).toLocaleString('ru-RU'))}
                                {cadReg.portal.paidAt ? <span className="ml-1 text-emerald-700">· {t('cadPortalPaidShort')}</span> : <span className="ml-1 text-rose-600">· {t('cadPortalUnpaid')}</span>}
                            </div>
                        )}
                        {cadReg.portal?.status === 'error' && (
                            <div className="text-[11px] font-semibold text-rose-600">⚠ {t('cadPortalErrShort')}: {t('cadPortal_' + (cadReg.portal.error || 'error'))}</div>
                        )}
                        <div className="flex flex-wrap gap-1.5 pt-1">
                            {onKadastrPay && portalPayOpen(cadReg.portal) && (
                                <button type="button" onClick={() => setKadAct({ kind: 'pay', card: emptyKadastrCard(), busy: false })}
                                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">💳 {t('cadPortalPayBtn')} <span className="font-semibold opacity-80 tabular-nums">· {t('cadPayLeft').replace('{t}', fmtPayLeft(portalPayLeftMs(cadReg.portal), t))}</span></button>
                            )}
                        </div>
                        <div className={`text-xs font-bold mt-0.5 ${
                            isExpired || unpaid ? 'text-rose-600' :
                            isExpiring ? 'text-amber-700' :
                                         'text-emerald-700'
                        }`}>
                            {unpaid && !isExpired
                                ? `💳 ${t('cadPortalUnpaidBadge')}${portalPayLeftMs(cadReg.portal) > 0 ? ' · ' + t('cadPayLeft').replace('{t}', fmtPayLeft(portalPayLeftMs(cadReg.portal), t)) : ''}`
                                : isExpired
                                ? `❌ ${t('cadastreExpired').replace('{n}', Math.abs(daysLeft))}`
                                : isExpiring
                                    ? `⚠️ ${t('cadastreExpiring').replace('{n}', daysLeft)}`
                                    : `✅ ${t('cadastreActive').replace('{n}', daysLeft)}`}
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    const openEdit = () => {
        setEditForm({
            fullName: guest.fullName || '',
            birthDate: toDateInput(guest.birthDate),
            passport: guest.passport || '',
            passportIssueDate: toDateInput(guest.passportIssueDate),
            phone: guest.phone || '',
            country: guest.country || 'Узбекистан',
            kppDate: toDateInput(guest.kppDate),
            source: sourceOf(guest, getConfig().guestSources),
            pricePerNight: guest.pricePerNight || 0,
        });
        setCurrentView('edit');
    };

    const hdr = (title, back) => (
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2 bg-white shrink-0">
            {back && <button onClick={goBack} className="p-1.5 hover:bg-slate-100 rounded-full text-slate-400"><ChevronLeft size={20}/></button>}
            <span className="font-black text-slate-800 text-lg">{title}</span>
            <button onClick={onClose} className="ml-auto p-1.5 hover:bg-slate-100 rounded-full text-slate-400"><X size={20}/></button>
        </div>
    );

    const payFields = (
        <div className="space-y-3">
            {[
                ['payCash',t('cash'),<DollarSign size={16}/>, payCash, setPayCash],
                ['payCard',t('cardShort'),<CreditCard size={16}/>, payCard, setPayCard],
                ['payQR','QR',<QrCode size={16}/>, payQR, setPayQR],
                ['payTransfer',t('transfer'),<ArrowRightLeft size={16}/>, payTransfer, setPayTransfer],
            ].map(([f,pl,ic,val,setter])=>(
                <div key={f} className="relative">
                    <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none text-slate-400">{ic}</div>
                    <input type="text" inputMode="numeric" className="w-full pl-9 pr-9 py-3 border-2 border-slate-200 rounded-xl font-bold text-slate-800 focus:border-emerald-500 outline-none"
                        placeholder={pl}
                        value={fmtSum(val)}
                        onChange={e=>setter(parseSum(e.target.value))}
                        onWheel={disableWheel}/>
                    <button onClick={()=>applyMagnet(f)} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-emerald-500 hover:bg-emerald-50 rounded-lg"><Magnet size={15}/></button>
                </div>
            ))}
            {clientBalance > 0 && (
                <div className="flex items-center justify-between px-3 py-2.5 border-2 rounded-xl border-blue-200 bg-blue-50">
                    <div className="flex items-center gap-2 text-blue-700 font-bold text-sm">
                        <span>💳</span> {t('accountBalance')}: <span className="text-blue-900">{clientBalance.toLocaleString()} {t('sum')}</span>
                    </div>
                    {payBalance > 0
                        ? <button onClick={()=>setPayBalance(0)} className="px-3 py-1 text-xs font-bold bg-blue-600 text-white rounded-lg hover:bg-blue-700">✕ {t('removeBtn')}</button>
                        : <button onClick={()=>setPayBalance(Math.min(clientBalance, Math.max(0, debt - (parseInt(payCash)||0) - (parseInt(payCard)||0) - (parseInt(payQR)||0))))} className="px-3 py-1 text-xs font-bold bg-blue-600 text-white rounded-lg hover:bg-blue-700">{t('writeOff')}</button>
                    }
                </div>
            )}
            {payBalance > 0 && (
                <div className="text-xs text-blue-700 font-semibold text-center">
                    💳 {t('debitedFromAccount')}: <b>{payBalance.toLocaleString()} {t('sum')}</b>
                </div>
            )}
        </div>
    );

    const MenuButton = ({ icon: Icon, label, color, onClick, subLabel }) => {
        const themes = {
            emerald: 'bg-emerald-50 text-emerald-700 border-emerald-100 hover:bg-emerald-100',
            blue:    'bg-blue-50 text-blue-700 border-blue-100 hover:bg-blue-100',
            rose:    'bg-rose-50 text-rose-700 border-rose-100 hover:bg-rose-100',
            amber:   'bg-amber-50 text-amber-700 border-amber-100 hover:bg-amber-100',
            slate:   'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
        };
        return (
            <button onClick={onClick} className={`w-full p-4 rounded-2xl border transition-colors flex flex-col items-center justify-center gap-1 ${themes[color]}`}>
                <Icon size={28} className="mb-1 opacity-90"/>
                <span className="font-bold text-sm leading-tight">{label}</span>
                {subLabel && <span className="text-[10px] opacity-70 font-medium leading-none">{subLabel}</span>}
            </button>
        );
    };

    return (
        <>
        <div className="modal-centered fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 p-3 animate-in fade-in duration-150">
            <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">

                {currentView === 'dashboard' && (
                    <div className="flex flex-col overflow-hidden bg-slate-50 h-full">
                        <div className="px-5 pt-4 pb-3 border-b border-slate-100 bg-white shrink-0 flex items-start justify-between">
                            <div className="flex items-center gap-3">
                                {guest.country && COUNTRY_FLAGS[guest.country]
                                    ? <Flag code={COUNTRY_FLAGS[guest.country]} size={36} className="rounded-md shrink-0"/>
                                    : <div className="w-9 h-9 bg-slate-100 rounded-md flex items-center justify-center shrink-0"><User size={20} className="text-slate-400"/></div>}
                                <div>
                                    <h2 className="font-black text-slate-800 text-lg leading-tight">{guest.fullName}</h2>
                                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                        <span className="text-xs text-slate-400">{t('roomShort')}{guest.roomNumber} · {t('bed2')} {guest.bedId}</span>
                                        {isBooking    && <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full">{t('bookingBadge')}</span>}
                                        {isCheckedOut && <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded-full">{t('checkedOutBadge')}</span>}
                                        {isNonRefundable && <span className="text-[10px] font-bold bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full">{t('packageNonRefundBadge')}</span>}
                                        {guest.oldPriceKept && <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">{t('oldPriceBadge')}</span>}
                                        {guest.continuedBy && <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full">→ {t('continuedBadge')}</span>}
                                        {guest.nightPromo && <span className="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded-full">🌙 {t('nightPromoBadge')}</span>}
                                        {(guest.plan || plansAtStay) && (
                                            guestPlan === PLAN_FULL
                                                ? <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full">☕ {t('planFull')}</span>
                                                : <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">{t('planRoom')}</span>
                                        )}
                                        {!isNonRefundable && isBelowMinRate && (
                                            isPriceApproved
                                                ? <span className="text-[10px] font-bold bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full">✓ {t('priceApprovedBadge')}</span>
                                                : <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full">{t('tariffBelow70Badge')}</span>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <button onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-full text-slate-400 shrink-0"><X size={20}/></button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 pb-6 space-y-3">
                            {/* ── Деньги и проживание — одна карточка ── */}
                            <div className={`rounded-xl border bg-white ${isBooking ? 'border-slate-200' : debt > 0 ? 'border-rose-200' : 'border-emerald-200'}`}>
                                {!isBooking && (
                                    <div className="px-3 pt-3 pb-2 flex items-center justify-between gap-3">
                                        <div>
                                            <div className="text-[10px] font-bold text-slate-400 uppercase mb-0.5">{t('debtBalance')}</div>
                                            {debt > 0
                                                ? <div className="text-xl font-black text-rose-600 tabular-nums">⚠{debt.toLocaleString()}</div>
                                                : <div className="text-xl font-black text-emerald-600">{t('paidFull')}</div>}
                                        </div>
                                        <div className="text-right text-xs text-slate-400 space-y-0.5 tabular-nums">
                                            <div>{t('total')}: <span className="font-bold text-slate-600">{chargeOf(guest).toLocaleString()}</span></div>
                                            {servicesOnAccount > 0 && <div>{t('shServicesShort')}: <span className="font-bold text-indigo-600">{servicesOnAccount.toLocaleString()}</span></div>}
                                            <div>{t('paid')}: <span className="font-bold text-emerald-600">{totalPaid.toLocaleString()}</span></div>
                                        </div>
                                    </div>
                                )}
                                <div className={`grid grid-cols-4 gap-1 text-center px-2 pb-2.5 ${isBooking ? 'pt-2.5' : 'pt-2 border-t border-slate-100'}`}>
                                    {[
                                        [t('arrivalLabel'),  new Date(guest.checkInDate).toLocaleDateString(lang === 'uz' ? 'uz-UZ' : 'ru',{day:'2-digit',month:'2-digit'})],
                                        [t('checkoutDate'),  new Date(guest.checkOutDate).toLocaleDateString(lang === 'uz' ? 'uz-UZ' : 'ru',{day:'2-digit',month:'2-digit'})],
                                        [t('days'),   guest.days],
                                        [t('tariff'),  parseInt(guest.pricePerNight).toLocaleString()],
                                    ].map(([l,v])=>(
                                        <div key={l}>
                                            <div className="text-[10px] text-slate-400">{l}</div>
                                            <div className="font-black text-slate-700 text-sm tabular-nums">{v}</div>
                                        </div>
                                    ))}
                                </div>
                                {(clientBalance > 0 || bonusDays > 0) && (
                                    <div className="flex flex-wrap gap-1.5 px-3 pb-2.5">
                                        {clientBalance > 0 && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 tabular-nums">💳 {t('accountBalance')}: {clientBalance.toLocaleString()} {t('sum')}</span>}
                                        {bonusDays > 0 && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700">🎁 {(guest.bonusDaysAdded || 0) > 0 ? t('bonusAccruedReferral') : t('bonusAvailableToUse')}: {bonusDays}</span>}
                                    </div>
                                )}
                            </div>

                            {/* ── Главные действия — в первом экране ── */}
                            {isBooking ? (
                                <div className="space-y-2">
                                    <div className="bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl text-amber-800 text-sm font-bold flex items-center gap-2"><Clock size={15}/> {t('bookingPending')}</div>
                                    <button onClick={() => {
                                        // Бронь без паспорта/даты рождения: сначала дополнить данные
                                        const passOk = (guest.passport || '').replace(/\s/g, '').length >= 5;
                                        if (!passOk || !guest.birthDate) {
                                            notify(t('bookingNeedData'), 'error');
                                            openEdit();
                                            return;
                                        }
                                        if (guest.country && guest.country !== 'Узбекистан' && !guest.passportIssueDate) {
                                            notify(t('foreignNeedIssueDate'), 'error');
                                            openEdit();
                                            return;
                                        }
                                        onActivateBooking(guest);
                                    }} className="w-full py-3 bg-slate-800 text-white rounded-xl font-bold">{t('checkin')}</button>
                                    {/* Залог: гость может внести предоплату по брони ДО заселения (без паспорта).
                                        При заселении залог автоматически перенесётся в запись гостя. */}
                                    <button onClick={()=>setCurrentView('pay')}
                                        className="w-full py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-sm hover:bg-emerald-100 flex items-center justify-center gap-1.5">
                                        💳 {t('acceptDeposit')}{(guest.amountPaid || 0) > 0 ? ` (${t('depositMade').replace('{n}', Number(guest.amountPaid).toLocaleString())})` : ''}
                                    </button>
                                    <div className="grid grid-cols-2 gap-2">
                                        <button onClick={()=>setCurrentView('moveDate')} className="py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-50 flex items-center justify-center gap-1"><Calendar size={14}/> {t('postpone')}</button>
                                        <button onClick={handleDelete} className="btn-cancel py-2.5 rounded-xl border border-rose-200 text-rose-600 font-bold text-sm hover:bg-rose-50 flex items-center justify-center gap-1"><Trash2 size={14}/> {t('cancel')}</button>
                                    </div>
                                </div>
                            ) : (!isCheckedOut && isWorker) ? (
                                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-[10.5px] font-black px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">👷 {t('cwWorker')}</span>
                                        {guest.specialty && <span className="text-[12px] font-bold text-slate-700">{guest.specialty}</span>}
                                        <span className="ml-auto text-[12px] font-black text-slate-700 tabular-nums">{(t('cwDays') || '').replace('{n}', workerDays(guest))}</span>
                                    </div>
                                    <div className="text-[12px] text-slate-500">{(t('cwGuestNote') || '').replace('{name}', guest.contractGroupName || '')}</div>
                                    {onOpenContract && (
                                        <button onClick={() => onOpenContract(guest)} className="w-full mt-1 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 font-bold text-sm hover:bg-slate-100">{t('cwOpenContract')}</button>
                                    )}
                                </div>
                            ) : !isCheckedOut ? (
                                <div className="space-y-2">
                                    <div className={`grid gap-2 ${canPay ? 'grid-cols-3' : 'grid-cols-2'}`}>
                                        {canPay && (
                                            <button onClick={()=>setCurrentView('pay')} className="py-3 rounded-xl bg-emerald-500 text-white font-bold text-sm hover:bg-emerald-600 flex items-center justify-center gap-1.5"><Wallet size={15}/> {t('payment')}</button>
                                        )}
                                        <button onClick={()=>setCurrentView('extend')}   className="py-3 rounded-xl bg-sky-500  text-white font-bold text-sm hover:bg-sky-600  flex items-center justify-center gap-1.5"><Clock size={15}/> {t('extend')}</button>
                                        <button onClick={()=>setCurrentView('checkout')} className="py-3 rounded-xl bg-rose-500 text-white font-bold text-sm hover:bg-rose-600 flex items-center justify-center gap-1.5"><LogOut size={15}/> {t('evict')}</button>
                                    </div>
                                    {(onOpenSale || canCadMove || (plansNow && onSwitchPlan && planTargetPrice)) && (
                                        <div className="flex flex-wrap gap-2">
                                            {/* «В кадастр» — на виду, рядом с главными действиями (просьба владельца 13.11.2026) */}
                                            {canCadMove && (
                                                <button onClick={openCadMove} className="flex-1 min-w-[9rem] py-2.5 rounded-xl bg-teal-600 text-white font-bold text-sm hover:bg-teal-700 flex items-center justify-center gap-1.5">
                                                    <Home size={15} /> {t('cadMoveBtn')}
                                                </button>
                                            )}
                                            {onOpenSale && (
                                                <button onClick={() => onOpenSale(guest)} className="flex-1 min-w-[9rem] py-2.5 rounded-xl border border-teal-200 bg-teal-50 text-teal-700 font-bold text-sm hover:bg-teal-100 flex items-center justify-center gap-1.5">
                                                    🛍️ {t('shAddToGuest')}
                                                </button>
                                            )}
                                            {plansNow && onSwitchPlan && planTargetPrice && (
                                                <button onClick={handleSwitchPlanClick} className={`flex-1 py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 ${planTarget === PLAN_FULL ? 'bg-amber-500 text-white hover:bg-amber-600' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
                                                    {planTarget === PLAN_FULL ? '☕' : '🛏️'} {t(planTarget === PLAN_FULL ? 'planFull' : 'planRoom')} · {planTargetPrice.toLocaleString()}
                                                </button>
                                            )}
                                        </div>
                                    )}
                                    {isBelowMinRate && onUpgradeTariff && !plansAtStay && !plansNow && (
                                        <button onClick={handleUpgrade} className="w-full py-2.5 rounded-xl bg-teal-600 text-white font-bold text-sm hover:bg-teal-700 flex items-center justify-center gap-1.5">
                                            ⬆️ {t('switchToTariff')} {MIN_NIGHT_PRICE.toLocaleString()}
                                        </button>
                                    )}
                                </div>
                            ) : null}

                            {/* ── Требует действия: только когда есть что делать ── */}
                            {clientRecord && debt < 0 && !isCheckedOut && !isBooking && onTopUpBalance && !guest.overpayTransferred && (
                                <div className="rounded-xl p-3 border border-violet-200 bg-violet-50 flex items-center justify-between">
                                    <div>
                                        <div className="text-[10px] font-bold text-violet-500 uppercase mb-0.5">{t('overpayment')}</div>
                                        <div className="text-lg font-black text-violet-700">{Math.abs(debt).toLocaleString()} {t('sum')}</div>
                                    </div>
                                    <button
                                        onClick={() => { onUpdate(guest.id, { overpayTransferred: true }); onTopUpBalance(clientRecord.id, Math.abs(debt), 'balance', true); notify(t('overpayMovedToBalance'), 'success'); }}
                                        className="px-3 py-2 bg-violet-600 text-white rounded-xl text-xs font-bold hover:bg-violet-700 transition-colors"
                                    >💳 {t('toBalance')}</button>
                                </div>
                            )}

                            {kppUrgent && renderKppCard()}
                            {cadUrgent && renderCadastre()}
                            {!guest.kppDate && guest.country && guest.country !== 'Узбекистан' && !!window.electronAPI?.emehmonPassportCheck && (
                                <div className="rounded-xl p-3 border bg-white border-slate-200 flex items-center justify-between gap-2">
                                    <div>
                                        <div className="text-[10px] font-bold text-slate-400 uppercase mb-1">{t('kppRegistration')}</div>
                                        <div className="text-xs font-semibold text-slate-500">⏳ {t('kppPendingPortal')}</div>
                                    </div>
                                    {onKppRecheck && (
                                        <button onClick={() => onKppRecheck(guest)}
                                            className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100 transition-colors shrink-0">
                                            🔍 {t('kppRecheck')}
                                        </button>
                                    )}
                                </div>
                            )}

                            {guest.country && window.electronAPI?.openEmehmon && (
                                <div className="space-y-2">
                                    <div className="flex items-center gap-2">
                                        {(() => {
                                            // «Оформить (прибытие)» прячем, если уже зарегистрирован в e-mehmon
                                            // или есть активная регистрация по кадастру.
                                            if (guest.emehmonReg || cadOk) return null;
                                            // Две кнопки: вручную (окно портала) и авто (скрытый мастер).
                                            // Иностранцу авто по правилу регистрируется на предпоследний
                                            // день окна — подпись напоминает, что ждать не обязательно.
                                            const canAuto = !!window.electronAPI?.emehmonArrivalAuto && onRegisterAuto;
                                            return (
                                                <>
                                                    <button
                                                        onClick={() => { openEmehmonArrival(guest); notify(t('emehmonOpenArrival'), 'info'); }}
                                                        className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 text-sm font-bold hover:bg-indigo-100 transition-colors"
                                                    >
                                                        🌐 {t('registerManualBtn')}
                                                    </button>
                                                    {canAuto && (
                                                        <button
                                                            onClick={() => onRegisterAuto(guest)}
                                                            className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl border border-teal-200 bg-teal-50 text-teal-700 text-sm font-bold hover:bg-teal-100 transition-colors"
                                                        >
                                                            ⚡ {t('registerAutoBtn')}
                                                        </button>
                                                    )}
                                                </>
                                            );
                                        })()}
                                        {(isAdmin || currentUser.login === 'fazliddin') && (
                                            <button onClick={() => setEmehmonCfgOpen(true)} title={t('emehmonAccess')}
                                                className="p-2.5 rounded-xl border border-slate-200 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors">
                                                <Settings size={16} />
                                            </button>
                                        )}
                                    </div>
                                    {/* У выехавшего кнопки «Вывести из e-mehmon» нет: вывод делает
                                        выселение само, отставших доберёт сверка со списком портала
                                        (решение владельца 2026-09-14). Ниже — только отметки и лист. */}
                                </div>
                            )}

                            {!isBooking && (guest.emehmonSheet || guest.emehmonSheetError || (isCheckedOut && guest.emehmonOut && onFetchSheet && window.electronAPI?.emehmonSheetFetch)) && (
                                <EmehmonSheetRow guest={guest} notify={notify} t={t} onFetch={window.electronAPI?.emehmonSheetFetch ? onFetchSheet : null} />
                            )}


                            {/* ── Данные гостя: свёрнуты в одну строку ── */}
                            <div className="bg-white rounded-xl border border-slate-200">
                                <button onClick={() => setInfoOpen(v => !v)} className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-slate-50 rounded-xl">
                                    <User size={15} className="text-slate-400 shrink-0"/>
                                    <span className="flex-1 min-w-0 truncate text-xs font-semibold text-slate-600">
                                        {[guest.passport, guest.country, guest.phone].filter(Boolean).join(' · ') || t('personalData')}
                                        {mySales.length > 0 && <span className="text-indigo-600"> · {t('shGuestServices')}: {mySales.length}</span>}
                                    </span>
                                    <span className="text-[11px] font-bold text-slate-400 shrink-0">{infoOpen ? t('gdHide') : t('gdMore')}</span>
                                    <ChevronDown size={16} className={`text-slate-400 shrink-0 transition-transform ${infoOpen ? 'rotate-180' : ''}`}/>
                                </button>
                                {infoOpen && (
                                    <div className="px-3 pb-3 pt-3 space-y-3 border-t border-slate-100">
                                    <div>
                                        <div className="text-[10px] font-bold text-slate-400 uppercase mb-2 flex items-center justify-between">
                                            <span>{t('personalData')}</span>
                                            <div className="flex items-center gap-2">
                                                <button onClick={copyRegistrationData} className="flex items-center gap-1 text-emerald-500 hover:text-emerald-700 text-[10px] font-bold" title={t('copyRegData')}><Copy size={12}/> {t('copy')}</button>
                                                <button onClick={()=>photoInputRef.current?.click()} className="flex items-center gap-1 text-indigo-500 hover:text-indigo-700 text-[10px] font-bold"><Camera size={12}/> {t('photo')}</button>
                                                <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload}/>
                                            </div>
                                        </div>
                                        {guest.passportPhoto && (
                                            <div className="mb-2 relative inline-block">
                                                <img src={guest.passportPhoto} alt={t('passport')} className="h-20 rounded-xl border border-slate-200 object-cover shadow-sm"/>
                                                <button onClick={()=>onUpdate(guest.id,{passportPhoto:''})} className="absolute -top-1 -right-1 w-5 h-5 bg-rose-500 text-white rounded-full flex items-center justify-center text-xs font-bold">×</button>
                                            </div>
                                        )}
                                        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                                            {[
                                                [t('passport'),    guest.passport || '—'],
                                                [t('birthDateShort'), guest.birthDate ? new Date(guest.birthDate).toLocaleDateString(lang === 'uz' ? 'uz-UZ' : 'ru') : '—'],
                                                [t('issuedLabel'),      guest.passportIssueDate ? new Date(guest.passportIssueDate).toLocaleDateString(lang === 'uz' ? 'uz-UZ' : 'ru') : '—'],
                                                [t('phone'),    guest.phone || '—'],
                                                [t('country'),     guest.country || '—'],
                                                [t('guestSource'), sourceLabel(sourceOf(guest, getConfig().guestSources), getConfig().guestSources, lang)],
                                                [t('payment'),     [guest.paidCash>0&&`${t('cashShort')}:${(+guest.paidCash).toLocaleString()}`, guest.paidCard>0&&`${t('cardShort')}:${(+guest.paidCard).toLocaleString()}`, guest.paidQR>0&&`QR:${(+guest.paidQR).toLocaleString()}`].filter(Boolean).join(' · ')||'—'],
                                            ].map(([l,v])=>(
                                                <div key={l}>
                                                    <span className="text-[10px] text-slate-400">{l}: </span>
                                                    <span className="text-xs font-semibold text-slate-700">{v}</span>
                                                </div>
                                            ))}
                                        </div>
                                        {(() => {
                                            const digits = (guest.phone || '').replace(/\D/g, '');
                                            if (digits.length < 7) return null;
                                            return (
                                                <div className="flex gap-2 mt-2">
                                                    <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer"
                                                       className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold hover:bg-emerald-100 transition-colors">
                                                        <span>💬</span> WhatsApp
                                                    </a>
                                                    <a href={`https://t.me/+${digits}`} target="_blank" rel="noopener noreferrer"
                                                       className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold hover:bg-indigo-100 transition-colors">
                                                        <span>✈️</span> Telegram
                                                    </a>
                                                </div>
                                            );
                                        })()}
                                    </div>

                                    {mySales.length > 0 && (
                                        <div>
                                            <div className="text-[10px] font-bold text-slate-400 uppercase mb-2">{t('shGuestServices')}</div>
                                            <div className="space-y-1.5">
                                                {mySales.map(sl => (
                                                    <div key={sl.id} className="flex items-center gap-2 text-xs">
                                                        <span className="flex-1 min-w-0 truncate text-slate-700">{(sl.items || []).map(l => `${l.name}${l.qty > 1 ? ` ×${l.qty}` : ''}`).join(', ')}</span>
                                                        <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${sl.mode === 'account' ? 'bg-indigo-50 text-indigo-600' : 'bg-emerald-50 text-emerald-600'}`}>{sl.mode === 'account' ? t('shMode_account') : t('shPaidPill')}</span>
                                                        <span className="font-black tabular-nums text-slate-800">{Number(sl.total || 0).toLocaleString()}</span>
                                                        {onCancelSale && canCancelSale(sl, currentUser) && (
                                                            <button onClick={() => { if (window.confirm(t('shCancelConfirm'))) onCancelSale(sl); }} title={t('shCancel')} className="p-0.5 text-rose-400 hover:bg-rose-50 rounded"><X size={12}/></button>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                        {!kppUrgent && renderKppCard()}
                                        {!cadUrgent && renderCadastre()}
                                    {guest.country && !isBooking && (
                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1">
                                            {/* Есть регистрация по кадастру — галочка стоит сама. Отметку
                                                e-mehmon ей не пишем: её сверка с порталом сняла бы галочку,
                                                а выселение пыталось бы вывести гостя из портала. */}
                                            {cadOk && !guest.emehmonReg ? (
                                                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 select-none" title={cadReg.cadastreAddress || ''}>
                                                    <input type="checkbox" className="w-4 h-4 rounded accent-indigo-600" checked readOnly disabled />
                                                    {t('registeredByCadastre')}
                                                </label>
                                            ) : (
                                                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer select-none">
                                                    <input type="checkbox" className="w-4 h-4 rounded accent-indigo-600"
                                                        checked={!!guest.emehmonReg}
                                                        onChange={e => onUpdate(guest.id, { emehmonReg: e.target.checked, emehmonRegAt: e.target.checked ? new Date().toISOString() : '' })} />
                                                    {t('registeredInEmehmon')}
                                                </label>
                                            )}
                                            {isCheckedOut && (
                                                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer select-none">
                                                    <input type="checkbox" className="w-4 h-4 rounded accent-emerald-600"
                                                        checked={!!guest.emehmonOut}
                                                        onChange={e => onUpdate(guest.id, { emehmonOut: e.target.checked, emehmonOutAt: e.target.checked ? new Date().toISOString() : '' })} />
                                                    {t('removedFromEmehmon')}
                                                </label>
                                            )}
                                        </div>
                                    )}

                                    </div>
                                )}
                            </div>
                        </div>

                        {kadAct && (
                            <div className="fixed inset-0 z-[175] flex items-center justify-center p-4"
                                style={{ background: 'rgba(8,18,20,0.55)' }}
                                onClick={(e) => { if (e.target === e.currentTarget && !kadAct.busy) setKadAct(null); }}>
                                <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-5 space-y-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="font-black text-base text-slate-800">{t('cadPortalPayBtn')}</h3>
                                        <button type="button" onClick={() => !kadAct.busy && setKadAct(null)} className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center"><X size={16} /></button>
                                    </div>
                                    <div className="text-sm font-bold text-slate-700">{guest.fullName}</div>
                                    <KadastrCardPicker t={t} canSetup={canKadSetup} hostelId={guest.hostelId || 'hostel1'} value={kadAct.card} onChange={(card) => setKadAct(a => ({ ...a, card }))} />
                                    <button type="button" onClick={runKadAct} disabled={kadAct.busy || !kadastrCardOk(kadAct.card)}
                                        className="w-full py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-black disabled:opacity-50">
                                        {kadAct.busy ? '…' : t('cadPortalPayBtn')}
                                    </button>
                                </div>
                            </div>
                        )}
                        {cadMove && (
                            <div className="fixed inset-0 z-[175] flex items-center justify-center p-4"
                                style={{ background: 'rgba(8,18,20,0.55)' }}
                                onClick={(e) => { if (e.target === e.currentTarget && !cadMove.busy) setCadMove(null); }}
                                onKeyDown={(e) => { if (e.key === 'Escape' && !cadMove.busy) { e.stopPropagation(); setCadMove(null); } }}>
                                <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-5 space-y-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="font-black text-lg text-slate-800 flex items-center gap-2"><Home size={18} className="text-teal-600" /> {t('cadMoveTitle')}</h3>
                                        <button type="button" onClick={() => !cadMove.busy && setCadMove(null)} className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center"><X size={16} /></button>
                                    </div>
                                    <div className="text-sm font-bold text-slate-700">{guest.fullName}</div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 mb-1">{t('cadMoveFrom')}</label>
                                        <input type="date" value={cadMove.from}
                                            onChange={e => { const from = e.target.value; setCadMove(m => ({ ...m, from, until: cadastreEndFor(from, m.days) })); }}
                                            className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base font-semibold" />
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-xs font-bold text-slate-500 mb-1">{t('cadMoveDays')}</label>
                                            <input type="number" min="1" value={cadMove.days}
                                                onChange={e => { const days = e.target.value; setCadMove(m => ({ ...m, days, until: cadastreEndFor(m.from, days) || m.until })); }}
                                                className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base font-semibold tabular-nums" />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-slate-500 mb-1">{t('cadMoveUntil')}</label>
                                            <input type="date" value={cadMove.until} min={cadMove.from}
                                                onChange={e => { const until = e.target.value; setCadMove(m => ({ ...m, until, days: String(cadastreDaysFor(m.from, until) || '') })); }}
                                                className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base font-semibold" />
                                        </div>
                                    </div>
                                    {cadLimit && (
                                        <p className={`text-xs font-semibold leading-snug ${cadOverLimit ? 'text-rose-600' : 'text-slate-600'}`}>{t('cadLimitHint').replace('{date}', cadLimit)}</p>
                                    )}
                                    <p className="text-xs text-slate-500 leading-snug">{t('cadMoveHint')}</p>
                                    {cadPortalNow && (
                                        <KadastrCardPicker t={t} canSetup={canKadSetup} hostelId={guest.hostelId || 'hostel1'} value={cadMove.card}
                                            onChange={(card) => setCadMove(m => ({ ...m, card }))} />
                                    )}
                                    <div className="flex gap-2">
                                        <button type="button" onClick={() => setCadMove(null)} disabled={cadMove.busy}
                                            className="btn-cancel flex-1 py-3 rounded-xl border border-slate-200 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">{t('cancel')}</button>
                                        <button type="button" onClick={submitCadMove} disabled={!cadMoveOk || cadMove.busy}
                                            className="flex-1 py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-black disabled:opacity-50 flex items-center justify-center gap-1.5">
                                            <Home size={15} /> {cadMove.busy ? '…' : t('cadMoveSubmit')}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ── Нижняя строка: частые значки + «Ещё» с редкими действиями ── */}
                        <div className="relative px-4 py-3 border-t border-slate-100 bg-white shrink-0 flex items-center gap-1 flex-wrap">
                            {!isBooking && (
                                <>
                                    <button
                                        onClick={()=>{ if (superPayTriggeredRef.current) { superPayTriggeredRef.current = false; return; } setPrintOpen(v => !v); setMoreOpen(false); }}
                                        onPointerDown={startSuperPayHold}
                                        onPointerUp={cancelSuperPayHold}
                                        onPointerLeave={cancelSuperPayHold}
                                        className={`p-2 rounded-lg ${printOpen ? 'text-slate-800 bg-slate-100' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'}`} title={t('printCheck')}><Printer size={17}/></button>
                                    <button onClick={openEdit} className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg" title={t('edit')}><Edit size={17}/></button>
                                </>
                            )}
                            {onOpenHistory && (
                                <button onClick={onOpenHistory} className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg" title={t('clientCheckinHistory')}><History size={17}/></button>
                            )}
                            {!isCheckedOut && <button onClick={onOpenMove} className="ml-auto text-slate-500 hover:text-slate-800 font-bold text-xs flex items-center gap-1 bg-slate-100 hover:bg-slate-200 px-3 py-2 rounded-lg"><ArrowLeftRight size={13}/> {t('move')}</button>}
                            {!isCheckedOut && (
                                <button onClick={() => { setMoreOpen(v => !v); setPrintOpen(false); }}
                                    className={`font-bold text-xs flex items-center gap-1 px-3 py-2 rounded-lg ${moreOpen ? 'bg-slate-800 text-white' : 'text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200'}`}>
                                    <MoreHorizontal size={14}/> {t('gdMoreActions')}
                                </button>
                            )}
                            {isCheckedOut && isAdmin && <button onClick={handleDelete} className="p-2 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg" title={t('delete')}><Trash2 size={17}/></button>}
                            {isCheckedOut && <button onClick={()=>{ if(confirm(t('restoreGuestConfirm'))) { const restoredCo = (() => { try { const ci = new Date(guest.checkInDate); const d = new Date(ci); d.setDate(d.getDate() + parseInt(guest.days || 0)); d.setHours(12, 0, 0, 0); return d.toISOString(); } catch { return guest.checkOutDate; } })(); onUpdate(guest.id, { status: 'active', autoCheckedOut: false, systemComment: '', checkOutDate: restoredCo }); notify(t('guestRestored'), 'success'); onClose(); }}} className="ml-auto flex items-center gap-1.5 px-3 py-2 bg-violet-100 text-violet-700 hover:bg-violet-200 rounded-lg text-xs font-bold" title={t('restoreGuest')}><RotateCcw size={14}/> {t('restoreGuest')}</button>}

                            {/* Печать: чек и договор (UZ / RU / EN) */}
                            {printOpen && (
                                <div className="absolute bottom-full left-3 mb-2 w-64 bg-white rounded-xl border border-slate-200 shadow-xl p-2 space-y-1 z-10">
                                    <button onClick={() => { setPrintOpen(false); handlePrint('check'); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-bold text-slate-700 hover:bg-slate-50"><Printer size={15} className="text-slate-400"/> {t('printCheck')}</button>
                                    <div className="px-3 pt-1 text-[10px] font-bold text-slate-400 uppercase">{t('printContractBtn')}</div>
                                    <div className="flex gap-1.5 px-2 pb-1">
                                        {[['uz','UZ','uz'],['ru','RU','ru'],['en','EN','gb']].map(([lc,lbl,flag])=>(
                                            <button key={lc} onClick={()=>{ setPrintOpen(false); printContract(guest, hostelInfo, lc); }}
                                                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-black border border-slate-200 text-slate-600 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300">
                                                <span className={`fi fi-${flag} rounded-sm`} style={{ width: 18, height: 13, backgroundSize: 'cover' }}/>{lbl}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {/* Ещё: действия, которые нужны раз в месяц */}
                            {moreOpen && !isCheckedOut && (
                                <div className="absolute bottom-full right-3 mb-2 w-60 bg-white rounded-xl border border-slate-200 shadow-xl p-1.5 z-10">
                                    {[
                                        !isBooking && !isWorker && { icon: Split, label: t('pauseBtn'), onClick: () => setCurrentView('split') },
                                        canMoveDate && !isWorker && { icon: CalendarDays, label: t('moveDatesTitle'), onClick: () => setCurrentView('moveDate') },
                                        canMoveDate && !isWorker && { icon: Scissors, label: t('trimDaysTitle'), onClick: () => setCurrentView('trimDays') },
                                        { icon: UserX, label: t('replaceGuestTitle'), onClick: () => { setReplaceTab('db'); setReplaceSearch(''); setSelectedClient(null); setCurrentView('replaceGuest'); } },
                                        isAdmin && { icon: Lock, label: t('adminTitle'), onClick: () => setCurrentView('admin') },
                                        isAdmin && { icon: Trash2, label: t('delete'), onClick: handleDelete, danger: true },
                                    ].filter(Boolean).map(it => (
                                        <button key={it.label} onClick={() => { setMoreOpen(false); it.onClick(); }}
                                            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-bold text-left ${it.danger ? 'text-rose-600 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-50'}`}>
                                            <it.icon size={15} className={it.danger ? 'text-rose-400' : 'text-slate-400'}/> {it.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {currentView === 'pay' && (
                    <div className="flex flex-col overflow-hidden">
                        {hdr(t('payment'), true)}
                        <div className="flex-1 p-5 overflow-y-auto space-y-4">
                            <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2">
                                <div className="flex justify-between"><span className="text-xs text-slate-400 uppercase font-bold">{t('debt')}</span><span className="font-black text-rose-600 text-xl">{debt.toLocaleString()}</span></div>
                                <div className="flex justify-between"><span className="text-xs text-slate-400 uppercase font-bold">{t('paying')}</span><span className="font-black text-emerald-600 text-xl">+{((parseInt(payCash)||0)+(parseInt(payCard)||0)+(parseInt(payQR)||0)+(parseInt(payTransfer)||0)+payBalance).toLocaleString()}</span></div>
                                <div className="flex justify-between pt-2 border-t border-dashed border-slate-200"><span className="text-xs text-slate-400 uppercase font-bold">{t('willRemain')}</span><span className="font-bold text-slate-500">{Math.max(0,debt-((parseInt(payCash)||0)+(parseInt(payCard)||0)+(parseInt(payQR)||0)+(parseInt(payTransfer)||0)+payBalance)).toLocaleString()}</span></div>
                            </div>
                            {payFields}
                            {!isOnline && (
                                <div className="flex items-center gap-2 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-700 text-xs font-semibold">
                                    📶 {t('offlinePaymentNote')}
                                </div>
                            )}
                            <button onClick={handlePayDebt} disabled={isPaymentSubmitting} className="w-full py-3.5 text-white rounded-xl font-bold shadow-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-2">
                                {isPaymentSubmitting && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"/>}
                                {t('confirmPaymentUpper')}
                            </button>
                        </div>
                    </div>
                )}

                {currentView === 'extend' && (
                    <div className="flex flex-col overflow-hidden h-full">
                        {hdr(t('extendTitle'), true)}
                        <div className="flex-1 p-5 overflow-y-auto space-y-4">
                            {foreignExt && (
                                <div className="flex items-start gap-2 px-3 py-2.5 bg-indigo-50 border border-indigo-200 rounded-xl">
                                    <span className="shrink-0">🌍</span>
                                    <p className="text-xs text-indigo-800 font-semibold leading-snug">
                                        {t('foreignRateNote')
                                            .replace('{daily}', foreignExt.daily.toLocaleString())
                                            .replace('{pkg}', foreignExt.package.toLocaleString())
                                            .replace('{days}', foreignExt.packageMinDays)}
                                        {foreignExtRate !== guestRate && <> {t('foreignExtNewStay').replace('{price}', foreignExtRate.toLocaleString())}</>}
                                    </p>
                                </div>
                            )}
                            {!foreignExt && (newTariffExt || contTarget) && (
                                <div className="flex items-start gap-2 px-3 py-2.5 bg-amber-50 border border-amber-300 rounded-xl">
                                    <span className="shrink-0">☕</span>
                                    <p className="text-xs text-amber-800 font-semibold leading-snug">
                                        {(contTarget ? t('extendContinuationNote') : t('extendNewTariffNote'))
                                            .replace('{price}', (extRate || 0).toLocaleString())
                                            .replace('{date}', new Date(contTarget ? contTarget.checkOutDate : guest.checkOutDate).toLocaleDateString('ru-RU'))}
                                    </p>
                                </div>
                            )}
                            {isPriceApproved && (
                                <div className="flex items-start gap-2 px-3 py-2.5 bg-emerald-50 border border-emerald-300 rounded-xl">
                                    <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5"/>
                                    <p className="text-xs text-emerald-700 font-semibold leading-snug">
                                        {t('priceReductionPre')}<b>{t('priceReductionBold')}</b>{t('priceReductionPost').replace('{price}', approvedPrice.toLocaleString())}
                                    </p>
                                </div>
                            )}
                            {packageOnly && (
                                <div className="px-3 py-2.5 bg-orange-50 border border-orange-300 rounded-xl space-y-2">
                                    <div className="flex items-start gap-2">
                                        <AlertTriangle size={16} className="text-orange-500 shrink-0 mt-0.5"/>
                                        <p className="text-xs text-orange-700 font-semibold leading-snug">
                                            {t('tariffBelowPre').replace('{min}', MIN_NIGHT_PRICE.toLocaleString())}<b>{t('tariffBelowBold')}</b>{t('tariffBelowPost').replace('{days}', PACKAGE_MIN_DAYS)}
                                        </p>
                                    </div>
                                    {onPriceRequest && (
                                        !showPriceReq ? (
                                            <button onClick={() => { setShowPriceReq(true); setReqPrice(String(guestRate)); }}
                                                className="w-full py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold flex items-center justify-center gap-1.5">
                                                🔻 {t('priceReductionRequest')}
                                            </button>
                                        ) : (
                                            <div className="space-y-2 bg-white rounded-xl p-2.5 border border-orange-200">
                                                <label className="text-[11px] font-bold text-slate-500 uppercase">{t('desiredPrice')}</label>
                                                <input type="number" className="w-full p-2.5 text-center border border-slate-200 rounded-xl outline-none font-bold focus:border-orange-400" placeholder={t('priceShort')} value={reqPrice} onChange={e=>setReqPrice(e.target.value)} onWheel={disableWheel}/>
                                                <div className="flex gap-2">
                                                    <button onClick={() => setShowPriceReq(false)} className="btn-cancel flex-1 py-2 rounded-xl border border-slate-200 text-slate-500 text-xs font-bold hover:bg-slate-50">{t('cancel')}</button>
                                                    <button onClick={() => { onPriceRequest(guest, parseInt(reqPrice)||0); setShowPriceReq(false); }}
                                                        disabled={!((parseInt(reqPrice)||0) > 0)}
                                                        className="flex-1 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-white text-xs font-bold">{t('sendToAdmin')}</button>
                                                </div>
                                            </div>
                                        )
                                    )}
                                </div>
                            )}
                            <div className="flex items-center justify-center gap-5">
                                <button onClick={()=>setExtendDays(Math.max(packageOnly ? PACKAGE_MIN_DAYS : 1, extendDays-1))} className="w-14 h-14 rounded-2xl bg-slate-100 border-2 border-slate-200 flex items-center justify-center hover:bg-slate-200"><Minus size={28}/></button>
                                <div className="text-center">
                                    <input type="number" className="w-20 text-center text-5xl font-black text-slate-800 bg-transparent outline-none" value={extendDays} onChange={e=>setExtendDays(Math.max(packageOnly ? PACKAGE_MIN_DAYS : 1,parseInt(e.target.value)||1))} onWheel={disableWheel}/>
                                    <div className="text-slate-400 font-bold text-xs uppercase">{t('days')}</div>
                                </div>
                                <button onClick={()=>setExtendDays(d=>d+1)} className="w-14 h-14 rounded-2xl bg-slate-100 border-2 border-slate-200 flex items-center justify-center hover:bg-slate-200"><Plus size={28}/></button>
                            </div>
                            <div className="flex gap-2 justify-center">{(packageOnly ? [10,20,30] : [1,3,7,30]).map(d=><button key={d} onClick={()=>setExtendDays(d)} className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-500 text-sm font-bold hover:bg-slate-50 hover:border-indigo-300 hover:text-indigo-600">+{d}</button>)}</div>
                            {extendConflict && (
                                <div className="flex items-start gap-2 p-3 rounded-xl border bg-amber-50 border-amber-300">
                                    <span className="text-amber-500 text-base shrink-0">⚠️</span>
                                    <div>
                                        <div className="font-black text-amber-700 text-sm">{t('bedBusyInDays').replace('{n}', extendConflict.maxDays)}</div>
                                        <div className="text-xs text-amber-600 mt-0.5">
                                            <b>{extendConflict.nextGuest.fullName}</b> {t('conflictArrives')} {new Date(extendConflict.nextGuest.checkInDate).toLocaleDateString('ru-RU')}.
                                            {t('maximum')}: <b>{extendConflict.maxDays} {t('daysShort')}</b>
                                            {extendConflict.isOver && <span className="ml-1 text-rose-600 font-black"> ❌ {t('impossible')}</span>}
                                        </div>
                                    </div>
                                </div>
                            )}
                            {!isAdmin && (
                            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                                <div className="text-xs font-bold text-slate-400 uppercase mb-3">{t('payNowOptional')}</div>
                                {payFields}
                            </div>
                            )}
                            <div className="flex justify-between items-center px-1">
                                <span className="text-slate-500 font-bold">{t('cost')}:</span>
                                <span className="text-2xl font-black text-indigo-600">+{(extendDays*extRate).toLocaleString()}</span>
                            </div>
                            {!isOnline && ((parseInt(payCash)||0)+(parseInt(payCard)||0)+(parseInt(payQR)||0)) > 0 && (
                                <div className="flex items-center gap-2 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-700 text-xs font-semibold">
                                    📶 {t('offlinePaymentNote')}
                                </div>
                            )}
                            <button onClick={handleExtend} disabled={isPaymentSubmitting} className={`w-full py-3.5 text-white rounded-xl font-black shadow-lg disabled:opacity-60 flex items-center justify-center gap-2 ${(!isAdmin && (parseInt(payCash)||0)+(parseInt(payCard)||0)+(parseInt(payQR)||0))>0?'bg-emerald-600 hover:bg-emerald-700':'bg-indigo-600 hover:bg-indigo-700'}`}>
                                {isPaymentSubmitting && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"/>}
                                {(!isAdmin && ((parseInt(payCash)||0)+(parseInt(payCard)||0)+(parseInt(payQR)||0))>0)?t('payAndExtend'):t('extendInDebt')}
                            </button>
                        </div>
                    </div>
                )}

                {currentView === 'checkout' && (
                    <div className="flex flex-col overflow-hidden h-full">
                        {hdr(t('evict'), true)}
                        <div className="p-5 flex-1 overflow-y-auto space-y-4">
                            {isNonRefundable && (
                                <div className="flex items-start gap-2 px-3 py-3 bg-rose-50 border-2 border-rose-300 rounded-xl">
                                    <AlertTriangle size={18} className="text-rose-500 shrink-0 mt-0.5"/>
                                    <div>
                                        <p className="text-sm text-rose-700 font-bold">{t('nonRefundablePackage')}</p>
                                        <p className="text-xs text-rose-600 font-semibold mt-0.5">{t('nonRefundableDesc')}</p>
                                    </div>
                                </div>
                            )}
                            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
                                <div className="flex justify-between"><span className="text-slate-500">{t('stayed')}</span><span className="font-bold">{daysStayed} {t('daysShort')}</span></div>
                                <div className="flex justify-between"><span className="text-slate-500">{t('cost')}</span><span className="font-bold">{actualCost.toLocaleString()}</span></div>
                                {servicesOnAccount > 0 && <div className="flex justify-between"><span className="text-slate-500">{t('shServicesOnAccount')}</span><span className="font-bold">{servicesOnAccount.toLocaleString()}</span></div>}
                                <div className="h-px bg-slate-200"/>
                                <div className="flex justify-between"><span className="text-slate-500">{t('paid')}</span><span className="font-bold text-emerald-600">{totalPaid.toLocaleString()}</span></div>
                            </div>
                            {balance < 0 ? (
                                <div className="p-4 bg-rose-50 border-2 border-rose-100 rounded-xl text-center">
                                    <div className="text-rose-400 font-bold text-xs uppercase mb-1">{t('debt')}</div>
                                    <div className="text-3xl font-black text-rose-600">{Math.abs(balance).toLocaleString()}</div>
                                </div>
                            ) : (
                                <div className="p-4 bg-emerald-50 border-2 border-emerald-100 rounded-xl">
                                    <div className="text-emerald-500 font-bold text-xs uppercase mb-1 text-center">{t('toRefund')}</div>
                                    <div className="text-3xl font-black text-emerald-600 text-center mb-3">{refundableNow.toLocaleString()} {t('sum')}</div>
                                    {refundableNow <= 0 && alreadySettledRefund > 0 && (
                                        <p className="text-xs text-slate-500 font-semibold text-center mb-2">
                                            {t('overpayProcessedEarlier').replace('{n}', alreadySettledRefund.toLocaleString())}
                                        </p>
                                    )}
                                    {refundableNow > 0 && (
                                        <>
                                            <div className="grid grid-cols-3 gap-1.5 mb-3">
                                                <button
                                                    onClick={() => { setCheckoutBalanceChoice('balance'); setCheckoutManualRefund(''); setCheckoutMixBalance(''); setCheckoutMixRefund(''); }}
                                                    className={`py-2 rounded-xl text-xs font-bold border-2 transition-all ${checkoutBalanceChoice === 'balance' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-blue-300'}`}
                                                >
                                                    💳 {t('toBalance')}
                                                </button>
                                                <button
                                                    onClick={() => { setCheckoutBalanceChoice('refund'); setCheckoutManualRefund(''); setCheckoutMixBalance(''); setCheckoutMixRefund(''); }}
                                                    className={`py-2 rounded-xl text-xs font-bold border-2 transition-all ${checkoutBalanceChoice === 'refund' ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-emerald-300'}`}
                                                >
                                                    💸 {t('returnBtn')}
                                                </button>
                                                <button
                                                    onClick={() => {
                                                        setCheckoutBalanceChoice('mix');
                                                        setCheckoutManualRefund('');
                                                        const half = Math.floor(refundableNow / 2);
                                                        setCheckoutMixBalance(String(half));
                                                        setCheckoutMixRefund(String(refundableNow - half));
                                                    }}
                                                    className={`py-2 rounded-xl text-xs font-bold border-2 transition-all ${checkoutBalanceChoice === 'mix' ? 'bg-violet-600 border-violet-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-violet-300'}`}
                                                >
                                                    🔀 {t('mix')}
                                                </button>
                                            </div>

                                            {checkoutBalanceChoice === 'refund' && (
                                                <input type="number" className="w-full p-2.5 text-center border border-emerald-200 rounded-xl outline-none font-bold" placeholder={t('refundAmountOptional')} value={checkoutManualRefund} onChange={e=>setCheckoutManualRefund(e.target.value)}/>
                                            )}
                                            {checkoutBalanceChoice === 'balance' && (
                                                <p className="text-xs text-blue-600 font-semibold text-center">{t('refundToBalanceNote')}</p>
                                            )}
                                            {checkoutBalanceChoice === 'mix' && (
                                                <div className="space-y-2">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-bold text-blue-600 w-20 shrink-0">💳 {t('balance')}</span>
                                                        <input
                                                            type="number"
                                                            className="flex-1 p-2 text-center border border-blue-200 rounded-xl outline-none font-bold text-sm"
                                                            placeholder="0"
                                                            value={checkoutMixBalance}
                                                            onChange={e => {
                                                                const v = e.target.value;
                                                                setCheckoutMixBalance(v);
                                                                setCheckoutMixRefund(String(Math.max(0, refundableNow - (parseInt(v) || 0))));
                                                            }}
                                                        />
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-bold text-emerald-600 w-20 shrink-0">💸 {t('cash')}</span>
                                                        <input
                                                            type="number"
                                                            className="flex-1 p-2 text-center border border-emerald-200 rounded-xl outline-none font-bold text-sm"
                                                            placeholder="0"
                                                            value={checkoutMixRefund}
                                                            onChange={e => {
                                                                const v = e.target.value;
                                                                setCheckoutMixRefund(v);
                                                                setCheckoutMixBalance(String(Math.max(0, refundableNow - (parseInt(v) || 0))));
                                                            }}
                                                        />
                                                    </div>
                                                    <div className="flex items-center justify-between px-1">
                                                        <span className="text-xs text-slate-400">{t('total')}: {((parseInt(checkoutMixBalance)||0) + (parseInt(checkoutMixRefund)||0)).toLocaleString()} / {refundableNow.toLocaleString()}</span>
                                                        <button
                                                            onClick={() => { const h = Math.floor(refundableNow/2); setCheckoutMixBalance(String(h)); setCheckoutMixRefund(String(refundableNow-h)); }}
                                                            className="text-xs font-bold text-violet-600 hover:text-violet-800"
                                                        >50/50</button>
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            )}
                            <button onClick={handleDoCheckout} disabled={isPaymentSubmitting} className="w-full py-3.5 bg-rose-600 text-white rounded-xl font-black shadow-xl shadow-rose-200 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed">{t('confirmEviction')}</button>
                        </div>
                    </div>
                )}

                {currentView === 'edit' && (
                    <div className="flex flex-col overflow-hidden h-full">
                        {hdr(t('editingTitle'), true)}
                        <div className="p-5 flex-1 space-y-3 overflow-y-auto">
                            <div><label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('fullNameLabel')}</label><input className="w-full p-3 border-2 border-slate-200 rounded-xl font-bold" value={editForm.fullName} onChange={e=>setEditForm({...editForm,fullName:e.target.value})} onBlur={e=>setEditForm({...editForm,fullName:e.target.value.toUpperCase()})}/></div>
                            <div className="grid grid-cols-2 gap-3">
                                <div><label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('passport')}</label><input className="w-full p-3 border-2 border-slate-200 rounded-xl font-bold" value={editForm.passport} onChange={e=>setEditForm({...editForm,passport:e.target.value})} onBlur={e=>setEditForm({...editForm,passport:e.target.value.toUpperCase()})}/></div>
                                <div><label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('birthDateShort')}</label><input type="date" className="w-full p-3 border-2 border-slate-200 rounded-xl font-bold" value={editForm.birthDate} onChange={e=>setEditForm({...editForm,birthDate:e.target.value})}/></div>
                                <div><label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('issuedLabel')}</label><input type="date" className="w-full p-3 border-2 border-slate-200 rounded-xl font-bold" value={editForm.passportIssueDate} onChange={e=>setEditForm({...editForm,passportIssueDate:e.target.value})}/></div>
                                <div><label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('phone')}</label><input className="w-full p-3 border-2 border-slate-200 rounded-xl font-bold" value={editForm.phone} onChange={e=>setEditForm({...editForm,phone:e.target.value})}/></div>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('country')}</label>
                                <select className="w-full p-3 border-2 border-slate-200 rounded-xl font-bold bg-white" value={editForm.country||'Узбекистан'} onChange={e=>setEditForm({...editForm,country:e.target.value})}>
                                    {COUNTRIES_LIST.map(c=><option key={c} value={c}>{c}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('guestSource')}</label>
                                <select className="w-full p-3 border-2 border-slate-200 rounded-xl font-bold bg-white" value={editForm.source || ''} onChange={e=>setEditForm({...editForm,source:e.target.value})}>
                                    {sourceOptions(getConfig().guestSources, lang, editForm.source).map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
                                </select>
                            </div>
                            {editForm.country && editForm.country !== 'Узбекистан' && (
                                <div><label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('kppDateCorrection')}</label><input type="date" className="w-full p-3 border-2 border-slate-200 rounded-xl font-bold" value={editForm.kppDate} onChange={e=>setEditForm({...editForm,kppDate:e.target.value})}/></div>
                            )}
                            <div><label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('tariffPerNight')}</label>
                                {canEditPrice ? (
                                    <input type="number" className="w-full p-3 border-2 border-slate-200 rounded-xl font-bold" value={editForm.pricePerNight} onChange={e=>setEditForm({...editForm,pricePerNight:e.target.value})}/>
                                ) : (
                                    <div className="w-full p-3 border-2 border-slate-100 rounded-xl font-bold bg-slate-50 text-slate-500 flex items-center justify-between">
                                        <span>{(parseInt(editForm.pricePerNight)||0).toLocaleString()} {t('sum')}</span>
                                        <span className="text-[10px] text-slate-400 flex items-center gap-1"><Lock size={11}/> {t('onlyFazliddin')}</span>
                                    </div>
                                )}
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t('passportPhoto')}</label>
                                <button type="button" onClick={()=>photoInputRef.current?.click()} className="w-full py-2.5 border-2 border-dashed border-slate-200 rounded-xl text-slate-500 font-bold text-sm flex items-center justify-center gap-2 hover:border-indigo-300 hover:text-indigo-600">
                                    <Camera size={16}/> {guest.passportPhoto ? t('changePhoto') : t('uploadPhoto')}
                                </button>
                                {guest.passportPhoto && <img src={guest.passportPhoto} alt={t('passport')} className="mt-2 h-24 rounded-xl border border-slate-200 object-cover"/>}
                            </div>
                            <button onClick={handleSaveInfo} className="w-full py-3.5 bg-slate-900 text-white rounded-xl font-bold mt-2">{t('saveUpper')}</button>
                        </div>
                    </div>
                )}

                {currentView === 'split' && (
                    <div className="flex flex-col overflow-hidden h-full">
                        {hdr(t('pauseBtn'), true)}
                        <div className="p-5 flex-1 flex flex-col space-y-4 overflow-y-auto">
                            <div className="p-3 bg-amber-50 border border-amber-100 rounded-xl text-sm text-amber-900 font-medium">{t('selectAbsenceDates')}</div>
                            <div><label className="font-bold block mb-1.5 text-sm text-slate-500">{t('departureDate')}</label><input type="date" className="w-full p-3.5 border-2 border-slate-200 rounded-xl text-base font-bold" value={splitStartDate} onChange={e=>setSplitStartDate(e.target.value)}/></div>
                            <div><label className="font-bold block mb-1.5 text-sm text-slate-500">{t('returnDate')}</label><input type="date" className="w-full p-3.5 border-2 border-slate-200 rounded-xl text-base font-bold" value={splitReturnDate} onChange={e=>setSplitReturnDate(e.target.value)}/></div>
                            <div className="mt-auto text-center text-sm font-bold text-slate-500">{t('pauseBtn')}: <span className="text-amber-600 text-lg">{Math.max(0,Math.ceil((new Date(splitReturnDate)-new Date(splitStartDate))/(1000*60*60*24)))} {t('daysShort')}</span></div>
                            <button onClick={handleDoSplit} className="w-full py-3.5 bg-amber-500 text-white rounded-xl font-bold">{t('confirmPauseUpper')}</button>
                        </div>
                    </div>
                )}

                {currentView === 'admin' && (
                    <div className="flex flex-col overflow-hidden h-full">
                        {hdr(t('adminTitle'), true)}
                        <div className="p-5 space-y-4 overflow-y-auto">
                            <div className="p-4 border-2 border-amber-200 bg-amber-50 rounded-xl space-y-3">
                                <div className="text-xs font-bold text-amber-700 uppercase">{t('reduceDaysNoRefundTitle')}</div>
                                <div className="flex gap-2">
                                    <input type="number" className="w-20 p-2.5 border rounded-xl font-bold text-center" value={reduceDaysNoRefund} onChange={e=>setReduceDaysNoRefund(e.target.value)}/>
                                    <button onClick={handleReduceNR} className="flex-1 px-3 py-2.5 bg-amber-500 text-white rounded-xl font-bold text-sm">{t('reduce')}</button>
                                </div>
                            </div>
                            <div className="p-4 border-2 border-indigo-200 bg-indigo-50 rounded-xl space-y-3">
                                <div className="text-xs font-bold text-indigo-700 uppercase">{t('fixPayment')}</div>
                                <p className="text-[11px] font-semibold text-indigo-500 leading-snug">
                                    {t('fixPaymentDesc')}
                                </p>
                                <div className="grid grid-cols-3 gap-2">
                                    {[[t('cash'), fixCash, setFixCash], [t('cardShort'), fixCard, setFixCard], ['QR', fixQR, setFixQR]].map(([label, val, set]) => (
                                        <div key={label}>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">{label}</label>
                                            <input type="number" min="0" className="w-full p-2 border-2 border-indigo-200 rounded-xl font-bold text-center focus:border-indigo-400 outline-none"
                                                value={val} onChange={e=>set(e.target.value)} onWheel={disableWheel}/>
                                        </div>
                                    ))}
                                </div>
                                {fixedOther > 0 && (
                                    <div className="text-[11px] font-semibold text-slate-500">{t('transferAndBalanceKept').replace('{n}', fixedOther.toLocaleString())}</div>
                                )}
                                <div className="flex items-center justify-between text-xs font-bold">
                                    <span className="text-slate-500">{t('nowLabel')}: {totalPaid.toLocaleString()} {t('sum')}</span>
                                    <span className="text-indigo-700">{t('willBecome')}: {fixedTotal.toLocaleString()} {t('sum')}</span>
                                </div>
                                <button onClick={handleFixPaid} className="w-full py-2.5 bg-indigo-600 text-white rounded-xl font-bold text-sm hover:bg-indigo-700 transition-colors">
                                    {t('savePayment')}
                                </button>
                            </div>
                            <div className="p-4 border-2 border-rose-200 bg-rose-50 rounded-xl space-y-3">
                                <div className="text-xs font-bold text-rose-700 uppercase">{t('dangerZone')}</div>
                                {!isCheckedOut && !isWorker && <button onClick={()=>setCurrentView('checkout')} className="w-full py-3 bg-slate-700 text-white rounded-xl font-bold flex items-center justify-center gap-2"><LogOut size={15}/> {t('forceEvictUpper')}</button>}
                                <button onClick={handleDelete} className="w-full py-3 bg-rose-600 text-white rounded-xl font-bold flex items-center justify-center gap-2"><Trash2 size={15}/> {t('deleteGuestUpper')}</button>
                            </div>
                            {currentUser.role === 'super' && !isCheckedOut && !isWorker && (
                                <button onClick={()=>setCurrentView('superPay')} className="w-full py-3 bg-violet-600 text-white rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-violet-700 transition-colors">
                                    <ShieldCheck size={15}/> {t('sumOffset')}
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {currentView === 'superPay' && (
                    <div className="flex flex-col overflow-hidden h-full">
                        {hdr(t('sumOffset'), true)}
                        <div className="p-5 space-y-4">
                            <div className="p-4 border-2 border-violet-200 bg-violet-50 rounded-xl space-y-1">
                                <div className="text-xs font-bold text-violet-700 uppercase">{t('currentDebt')}</div>
                                <div className="text-2xl font-black text-violet-800">{debt.toLocaleString()} {t('sum')}</div>
                            </div>
                            {guest.superAdjusted ? (
                                <div className="text-xs text-violet-500 font-semibold">{t('previouslyCredited')}: {(guest.superAdjusted).toLocaleString()} {t('sum')}</div>
                            ) : null}
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">{t('amountToOffset')}</label>
                                <input type="number" className="w-full p-4 border-2 border-violet-200 rounded-xl font-bold text-xl text-center focus:border-violet-400 outline-none"
                                    placeholder="0" value={superPayAmount} onChange={e => setSuperPayAmount(e.target.value)} onWheel={disableWheel}/>
                            </div>
                            <button onClick={handleSuperPaymentLocal} className="w-full py-3.5 text-white rounded-xl font-bold flex items-center justify-center gap-2" style={{background:'#7c3aed'}}>
                                <ShieldCheck size={16}/> {t('offsetSumUpper')}
                            </button>
                            <p className="text-xs text-slate-400 text-center">{t('offsetNote')}</p>
                        </div>
                    </div>
                )}

                {currentView === 'trimDays' && (
                    <div className="flex flex-col overflow-hidden h-full">
                        {hdr(`✂️ ${t('trimDaysTitle')}`, true)}
                        <div className="p-5 flex-1 overflow-y-auto space-y-4">
                            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl">
                                <div className="text-xs font-bold text-amber-700 uppercase mb-1">{t('currentTerm')}</div>
                                <div className="text-2xl font-black text-amber-800">
                                    {guest.bonusCheckOutDate
                                        ? `${guest.days} ${t('daysShort')} + ${bonusDaysAvailForTrim}${t('bonusShort')} → ${effectiveEndDateForTrim.toLocaleDateString(lang === 'uz' ? 'uz-UZ' : 'ru')}`
                                        : `${guest.days} ${t('daysShort')} → ${new Date(guest.checkOutDate).toLocaleDateString(lang === 'uz' ? 'uz-UZ' : 'ru')}`
                                    }
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">{t('trimDaysLabel')}</label>
                                <div className="flex items-center gap-3">
                                    <button onClick={()=>setTrimDays(d=>Math.max(1,d-1))} className="w-12 h-12 rounded-xl bg-slate-100 border-2 border-slate-200 flex items-center justify-center hover:bg-slate-200 text-2xl font-bold">−</button>
                                    <input type="number" min="1" max={maxTrimDays}
                                        className="flex-1 p-3 border-2 border-slate-200 rounded-xl font-black text-3xl text-center focus:border-amber-400 outline-none"
                                        value={trimDays}
                                        onChange={e=>setTrimDays(Math.max(1, Math.min(maxTrimDays, parseInt(e.target.value)||1)))}
                                        onWheel={disableWheel}/>
                                    <button onClick={()=>setTrimDays(d=>Math.min(maxTrimDays,d+1))} className="w-12 h-12 rounded-xl bg-slate-100 border-2 border-slate-200 flex items-center justify-center hover:bg-slate-200 text-2xl font-bold">+</button>
                                </div>
                            </div>
                            {trimDays >= 1 && (
                                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-600 flex justify-between">
                                    <span>{t('newCheckout')}:</span>
                                    <span className="font-black text-amber-700">
                                        {(()=>{
                                            const loc = lang === 'uz' ? 'uz-UZ' : 'ru';
                                            if (trimDays <= bonusDaysAvailForTrim) {
                                                const d = new Date(guest.bonusCheckOutDate);
                                                d.setDate(d.getDate() - trimDays);
                                                return `${d.toLocaleDateString(loc)} · ${guest.days} ${t('daysShort')} (${t('trimBonusSuffix').replace('{n}', trimDays)})`;
                                            }
                                            const d = new Date(guest.checkOutDate);
                                            d.setDate(d.getDate() - regularDaysToTrimPreview);
                                            return `${d.toLocaleDateString(loc)} · ${Math.max(1, parseInt(guest.days||1) - regularDaysToTrimPreview)} ${t('daysShort')}`;
                                        })()}
                                    </span>
                                </div>
                            )}
                            {trimDays > 0 && regularDaysToTrimPreview > 0 && parseInt(guest.pricePerNight) > 0 && (
                                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm font-semibold text-emerald-700 flex justify-between">
                                    <span>{t('priceChange')}:</span>
                                    <span className="font-black">−{(regularDaysToTrimPreview*parseInt(guest.pricePerNight)).toLocaleString()} {t('sum')}</span>
                                </div>
                            )}
                            {trimDays > 0 && trimDays <= bonusDaysAvailForTrim && (
                                <div className="p-3 bg-orange-50 border border-orange-200 rounded-xl text-sm font-semibold text-orange-700">
                                    {t('onlyBonusTrimmed')}
                                </div>
                            )}
                            <button
                                onClick={()=>{ if(onTrimDays) onTrimDays(guest.id, trimDays); }}
                                className="w-full py-3.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-black shadow-lg"
                            >
                                {t('trimUpper')} {trimDays} {trimDays===1?t('dayU1'):trimDays<5?t('dayU2'):t('dayUMany')}
                            </button>
                            <p className="text-xs text-slate-400 text-center">{t('undoHint30')}</p>
                        </div>
                    </div>
                )}

                {currentView === 'moveDate' && (
                    <div className="flex flex-col overflow-hidden">
                        {hdr(t('moveDate'), true)}
                        <div className="p-5">
                            <label className="font-bold block mb-2 text-sm text-slate-500">{t('newCheckinDate')}</label>
                            <input type="date" className="w-full p-4 border-2 border-slate-200 rounded-xl font-bold text-lg mb-5" value={newStartDate} onChange={e=>setNewStartDate(e.target.value)}/>
                            <button onClick={handleMoveBooking} className="w-full py-3.5 bg-slate-900 text-white rounded-xl font-bold">{t('saveUpper')}</button>
                        </div>
                    </div>
                )}

                {/* ───────────────── ЗАМЕНИТЬ ГОСТЯ ───────────────── */}
                {currentView === 'replaceGuest' && (() => {
                    const INP2 = "w-full px-3 py-2.5 border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:border-amber-400 outline-none";
                    const q = replaceSearch.toLowerCase();
                    const filteredClients = clients.filter(c =>
                        (c.fullName || '').toLowerCase().includes(q) ||
                        (c.passport || '').toLowerCase().includes(q)
                    ).slice(0, 40);

                    return (
                        <div className="flex flex-col overflow-hidden h-full">
                            {hdr(t('replaceGuestTitle'), true)}

                            {/* Tabs */}
                            <div className="flex border-b border-slate-100 bg-white shrink-0">
                                {[['db',t('fromClientBase')],['new',t('enterManually')]].map(([tab, label]) => (
                                    <button key={tab} onClick={() => setReplaceTab(tab)}
                                        className={`flex-1 py-3 text-sm font-bold transition-colors border-b-2 ${
                                            replaceTab === tab
                                                ? 'border-amber-500 text-amber-700'
                                                : 'border-transparent text-slate-400 hover:text-slate-600'
                                        }`}>
                                        {label}
                                    </button>
                                ))}
                            </div>

                            {/* Tab: from DB */}
                            {replaceTab === 'db' && (
                                <div className="flex flex-col flex-1 overflow-hidden">
                                    {/* Search */}
                                    <div className="px-4 pt-3 pb-2 bg-slate-50 border-b border-slate-100 shrink-0">
                                        <div className="relative">
                                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                            <input
                                                autoFocus
                                                className="w-full pl-9 pr-3 py-2.5 border-2 border-slate-200 rounded-xl text-sm font-medium text-slate-800 focus:border-amber-400 outline-none"
                                                placeholder={t('fullNameOrPassport')}
                                                value={replaceSearch}
                                                onChange={e => { setReplaceSearch(e.target.value); setSelectedClient(null); }}
                                            />
                                        </div>
                                    </div>

                                    {/* Client list */}
                                    <div className="flex-1 overflow-y-auto">
                                        {filteredClients.length === 0 ? (
                                            <div className="py-10 text-center text-slate-400 text-sm">
                                                {replaceSearch ? t('nothingFound') : t('startTypingFullName')}
                                            </div>
                                        ) : (
                                            <div className="divide-y divide-slate-50">
                                                {filteredClients.map(c => {
                                                    const isSel = selectedClient?.id === c.id || selectedClient?.passport === c.passport;
                                                    const flagCode = COUNTRY_FLAGS[c.country];
                                                    return (
                                                        <button key={c.id || c.passport}
                                                            onClick={() => setSelectedClient(c)}
                                                            className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${
                                                                isSel
                                                                    ? 'bg-amber-50 border-l-4 border-amber-400'
                                                                    : 'hover:bg-slate-50 border-l-4 border-transparent'
                                                            }`}>
                                                            {flagCode
                                                                ? <span className={`fi fi-${flagCode.toLowerCase()}`} style={{ width: 24, height: 16, display: 'inline-block', objectFit: 'cover', borderRadius: 2, verticalAlign: 'middle', flexShrink: 0, backgroundSize: 'cover' }} />
                                                                : <div className="w-6 h-6 bg-slate-100 rounded-full flex items-center justify-center shrink-0"><User size={12} className="text-slate-400" /></div>
                                                            }
                                                            <div className="flex-1 min-w-0">
                                                                <div className="font-bold text-sm text-slate-800 truncate">{c.fullName}</div>
                                                                <div className="text-[11px] text-slate-400 font-mono">{c.passport || '—'} {c.country ? `· ${c.country}` : ''}</div>
                                                            </div>
                                                            {isSel && <div className="w-5 h-5 bg-amber-400 rounded-full flex items-center justify-center shrink-0"><span className="text-white text-[10px] font-black">✓</span></div>}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    {/* Confirm */}
                                    {selectedClient && (
                                        <div className="p-4 border-t border-slate-100 bg-white shrink-0">
                                            <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-xl text-sm">
                                                <div className="font-black text-slate-800 truncate">{selectedClient.fullName}</div>
                                                <div className="text-[11px] text-slate-500 font-mono mt-0.5">{selectedClient.passport} · {selectedClient.country}</div>
                                            </div>
                                            <button onClick={handleReplaceFromDB}
                                                className="w-full py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold shadow-sm shadow-amber-100 transition-colors">
                                                {t('confirmReplaceUpper')}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Tab: manual */}
                            {replaceTab === 'new' && (
                                <div className="flex-1 overflow-y-auto p-4 pb-8 space-y-3">
                                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 font-medium">
                                        {t('replaceGuestDesc')}
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-bold text-slate-400 uppercase mb-1 block">{t('fullNameRequired')}</label>
                                        <input className={INP2} placeholder={t('placeholderFullName')}
                                            value={replaceNew.fullName}
                                            onChange={e => setReplaceNew({...replaceNew, fullName: e.target.value.toUpperCase()})} />
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-[10px] font-bold text-slate-400 uppercase mb-1 block">{t('passport')}</label>
                                            <input className={INP2} placeholder="AA1234567"
                                                value={replaceNew.passport}
                                                onChange={e => setReplaceNew({...replaceNew, passport: e.target.value.toUpperCase()})} />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-slate-400 uppercase mb-1 block">{t('birthDateShort')}</label>
                                            <input type="date" className={INP2}
                                                value={replaceNew.birthDate}
                                                onChange={e => setReplaceNew({...replaceNew, birthDate: e.target.value})} />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-slate-400 uppercase mb-1 block">{t('issuedLabel')}</label>
                                            <input type="date" className={INP2}
                                                value={replaceNew.passportIssueDate}
                                                onChange={e => setReplaceNew({...replaceNew, passportIssueDate: e.target.value})} />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-slate-400 uppercase mb-1 block">{t('phone')}</label>
                                            <input className={INP2} placeholder="+998..."
                                                value={replaceNew.phone}
                                                onChange={e => setReplaceNew({...replaceNew, phone: e.target.value})} />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-bold text-slate-400 uppercase mb-1 block">{t('country')}</label>
                                        <div className="relative">
                                            <select className={INP2 + ' pr-8 appearance-none'}
                                                value={replaceNew.country}
                                                onChange={e => setReplaceNew({...replaceNew, country: e.target.value})}>
                                                {COUNTRIES_LIST.map(c => <option key={c} value={c}>{c}</option>)}
                                            </select>
                                            <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400" />
                                        </div>
                                    </div>
                                    <button onClick={handleReplaceNew}
                                        className="w-full py-3.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black shadow-sm shadow-amber-100 transition-colors mt-2">
                                        {t('saveAndReplaceUpper')}
                                    </button>
                                </div>
                            )}
                        </div>
                    );
                })()}

            </div>
        </div>

        <ConfirmDialog
            open={confirmDeleteOpen}
            title={t('deleteGuest')}
            message={`${guest.fullName || ''}${guest.roomNumber ? ` — ${t('roomShort')}${guest.roomNumber}` : ''}`}
            confirmText={t('delete')}
            onConfirm={() => { setConfirmDeleteOpen(false); onDelete(guest); }}
            onCancel={() => setConfirmDeleteOpen(false)}
            lang={lang}
        />

        {emehmonCfgOpen && (
            <EmehmonAccountsModal onClose={() => setEmehmonCfgOpen(false)} notify={notify} lang={lang} />
        )}

        {kppResetModal && (
            <div className="fixed inset-0 z-[500] flex items-center justify-center bg-slate-900/70 p-4">
                <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
                    <div className="h-1 bg-rose-500 w-full"/>
                    <div className="p-5 space-y-4">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
                                <span className="text-lg">↺</span>
                            </div>
                            <div>
                                <div className="font-black text-slate-800 text-sm">{t('resetKppTitle')}</div>
                                <div className="text-xs text-slate-500 mt-0.5">{t('regConfirmWillBeRemoved')}</div>
                            </div>
                        </div>
                        <div>
                            <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">{t('newKppCrossDate')}</label>
                            <input
                                type="date"
                                value={kppResetDate}
                                onChange={e => setKppResetDate(e.target.value)}
                                className="w-full px-4 py-2.5 border-2 border-slate-200 rounded-xl text-sm font-bold focus:border-rose-400 outline-none"
                            />
                            <p className="text-[10px] text-slate-400 mt-1">{t('leaveEmptyKeepKpp')}</p>
                        </div>
                        <div className="flex gap-2">
                            <button
                                onClick={() => setKppResetModal(false)}
                                className="btn-cancel flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-50"
                            >{t('cancel')}</button>
                            <button
                                onClick={() => {
                                    onKppReset(guest.id, kppResetDate || null);
                                    setKppResetModal(false);
                                    notify(t('kppReset'), 'success');
                                }}
                                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm"
                            >{t('resetBtn')}</button>
                        </div>
                    </div>
                </div>
            </div>
        )}

        </>
    );
};

// Карточка гостя без самого гостя не имеет смысла. Проверка стояла ВНУТРИ
// компонента до трёх десятков хуков — это нарушение правил хуков: при смене
// guest на null React увидел бы другое число хуков и уронил бы дерево.
// Плюс оттуда же вызывался onClose() прямо во время отрисовки — побочный эффект
// в рендере. Окно и так открывается только при открытом guestDetailsModal,
// поэтому здесь достаточно не отрисовывать ничего.
const GuestDetailsModal = (props) => (props.guest ? <GuestDetailsModalInner {...props} /> : null);

// Окно не пересчитывается от чужих перерисовок App (уведомления, снимки базы),
// пока кассир вводит данные — только когда поменялись его данные (UI/stableView).
export default stableView(GuestDetailsModal);
