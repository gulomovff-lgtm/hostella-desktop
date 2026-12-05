/**
 * categoryIcon — SVG-иконки (Lucide) для встроенных категорий расходов.
 *
 * Эмодзи пользовательских категорий хранятся в localStorage/центральном конфиге
 * (данные, совместимые со старыми клиентами) — их не трогаем, но в интерфейсе
 * вместо них рисуем значок lucide, подобранный по названию. В <option>
 * (нативные дропдауны) SVG невозможен — там эмодзи остаются намеренно.
 */
import React from 'react';
import {
    Home, Lightbulb, Briefcase, Coins, ShoppingCart, Landmark, ClipboardList,
    Globe, Megaphone, Flame, Zap, Droplet, Wrench, Package, RotateCcw,
    Coffee, CarTaxiFront, SprayCan, GlassWater, Luggage, Shield, MonitorSmartphone,
    Building2, Wifi, Smartphone, AlertTriangle, Utensils, ShoppingBag, BarChart3, Hammer,
    BrickWall, Brush, Pill, Car, Fuel, FileText, Shirt, Bed, Printer, Gift, Tag,
} from 'lucide-react';

const norm = (s) => (s || '').toLowerCase().replace(/ё/g, 'е').trim();

export const CATEGORY_ICONS = {
    'аренда':              Home,
    'коммунальные услуги': Lightbulb,
    'зарплата':            Briefcase,
    'аванс':               Coins,
    'продукты':            ShoppingCart,
    'налоги':              Landmark,
    'регистрация':         ClipboardList,
    'интернет':            Globe,
    'реклама':             Megaphone,
    'газ':                 Flame,
    'электричество':       Zap,
    'вода':                Droplet,
    'ремонт':              Wrench,
    'завтрак':             Coffee,
    'яндекс (рабочие)':    CarTaxiFront,
    'хозтовары':           SprayCan,
    'вода для кулера':     GlassWater,
    'турсбор':             Luggage,
    'охрана':              Shield,
    'сервисы':             MonitorSmartphone,
    'другое':              Package,
    'возврат':             RotateCcw,
};

// Свои категории: значок по словам в названии (та же эвристика, что подбирала эмодзи)
const GUESS = [
    [['газ', 'плит'], Flame], [['свет', 'электр'], Zap], [['кулер'], GlassWater], [['вода', 'водопровод'], Droplet],
    [['аренд', 'квартир'], Home], [['помещен', 'офис'], Building2], [['интернет'], Globe], [['связ', 'wifi'], Wifi],
    [['телефон'], Smartphone], [['зарплат'], Briefcase], [['аванс'], Coins], [['налог'], Landmark],
    [['штраф', 'пеня'], AlertTriangle], [['завтрак', 'кофе', 'чай'], Coffee], [['еда', 'обед', 'ужин'], Utensils],
    [['продукт'], ShoppingCart], [['магазин', 'покупк'], ShoppingBag], [['реклам'], Megaphone], [['маркетинг'], BarChart3],
    [['ремонт'], Wrench], [['строит'], Hammer], [['матери'], BrickWall], [['уборк', 'чистк', 'хоз'], SprayCan],
    [['стирк', 'бель', 'полотен'], Shirt], [['постел', 'матрас'], Bed], [['регистрац'], ClipboardList],
    [['докумен', 'печат'], FileText], [['принтер'], Printer], [['медиц', 'врач', 'здоров', 'аптек'], Pill],
    [['такси', 'яндекс'], CarTaxiFront], [['транспорт'], Car], [['бензин', 'топлив'], Fuel],
    [['охран'], Shield], [['сервис', 'подписк'], MonitorSmartphone], [['подар'], Gift], [['тур'], Luggage],
];
export const guessCategoryIcon = (cat) => {
    const n = norm(cat);
    if (CATEGORY_ICONS[n]) return CATEGORY_ICONS[n];
    const hit = GUESS.find(([words]) => words.some((w) => n.includes(w)));
    return hit ? hit[1] : Tag;
};

/**
 * Иконка категории — всегда линейный значок lucide (владелец 05.12.2026: «все иконки в едином стиле»).
 * Эмодзи остаются только в нативных <option>, где SVG невозможен.
 * @param {string} cat    — название категории
 * @param {string} emoji  — эмодзи-фолбэк (для кастомных категорий)
 * @param {number} size   — размер в px
 * @param {string} color  — цвет SVG (наследует, если не задан)
 */
// eslint-disable-next-line no-unused-vars -- emoji оставлен в подписи ради совместимости вызовов
export const CategoryIcon = ({ cat, emoji, size = 18, color, style }) => {
    const Icon = guessCategoryIcon(cat);
    return <Icon size={size} color={color} strokeWidth={2} style={style} aria-hidden="true" />;
};

export default CategoryIcon;
