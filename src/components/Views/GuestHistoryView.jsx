import React, { useState, useMemo } from 'react';
import {
    History, Search, Download, ChevronDown, ChevronRight,
    X, Filter, TrendingUp, TrendingDown, Minus, Users,
    Banknote, CreditCard, QrCode, Building2, ArrowRight, RefreshCw,
    Eye, EyeOff, Plus,
} from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';
import { HOSTEL_IDS, hostelName } from '../../constants/hostels';
import { chargeOf } from '../../utils/shop';
import { stableView } from '../UI/stableView';

// ── Helpers ─────────────────────────────────────────────────────────────────

const METHOD_COLOR = {
    cash: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    card: 'bg-blue-50 text-blue-700 border-blue-200',
    qr:   'bg-purple-50 text-purple-700 border-purple-200',
};
const METHOD_ICON = { cash: Banknote, card: CreditCard, qr: QrCode };

const fmt     = n => (parseInt(n) || 0).toLocaleString('ru');
const fmtDate = iso => iso ? new Date(iso).toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const ymd     = iso => iso ? new Date(iso).toISOString().slice(0, 10) : '';

const getStayNights = (stay) => {
    const directDays = parseInt(stay?.days, 10);
    if (directDays > 0) return directDays;
    if (!stay?.checkInDate || !stay?.checkOutDate) return 0;
    const diffMs = new Date(stay.checkOutDate) - new Date(stay.checkInDate);
    return diffMs > 0 ? Math.round(diffMs / 86400000) : 0;
};

const getTotalPaid = g =>
    typeof g.amountPaid === 'number'
        ? g.amountPaid
        : (g.paidCash || 0) + (g.paidCard || 0) + (g.paidQR || 0);

// Найти смену кассира, активную в момент платежа
// shiftsByStaff — см. indexShifts: перебор всех смен на каждую оплату занимал секунды
const findShift = (shiftsByStaff, staffId, payDate) => {
    const pt = new Date(payDate).getTime();
    const list = shiftsByStaff.get(staffId);
    if (!list) return null;
    const hit = list.find(x => x.start <= pt && (!x.end || x.end >= pt));
    return hit ? hit.shift : null;
};
const indexShifts = (shifts) => {
    const map = new Map();
    for (const s of shifts) {
        if (!map.has(s.staffId)) map.set(s.staffId, []);
        map.get(s.staffId).push({ shift: s, start: new Date(s.startTime).getTime(), end: s.endTime ? new Date(s.endTime).getTime() : 0 });
    }
    return map;
};

// ── Sub-components ───────────────────────────────────────────────────────────

const StatCard = ({ icon: Icon, label, value, sub, highlight }) => (
    <div className={`flex flex-col gap-1 bg-white border rounded-2xl px-4 py-3 shadow-sm ${highlight ? 'border-indigo-200' : 'border-slate-200'}`}>
        <div className="flex items-center gap-2 text-xs text-slate-400 font-semibold uppercase">
            <Icon size={13} className={highlight ? 'text-indigo-500' : 'text-slate-400'}/> {label}
        </div>
        <div className={`text-xl font-black ${highlight ? 'text-indigo-700' : 'text-slate-800'}`}>{value}</div>
        {sub && <div className="text-[11px] text-slate-400 truncate">{sub}</div>}
    </div>
);

const MethodChip = ({ method, amount, t }) => {
    const Icon = METHOD_ICON[method] || Banknote;
    const METHOD_LABEL = { cash: t('cashShort'), card: t('cardShort'), qr: t('qr') };
    return (
        <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${METHOD_COLOR[method] || 'bg-slate-100 text-slate-600 border-slate-200'}`}>
            <Icon size={10}/> {METHOD_LABEL[method] || method} {fmt(amount)}
        </span>
    );
};

// ── Main Component ────────────────────────────────────────────────────────────

const GuestHistoryView = ({ guests = [], payments = [], shifts = [], users = [], currentUser, auditLog = [], lang = 'ru' }) => {
    const t = k => TRANSLATIONS[lang]?.[k] || k;
    const HOSTELS = Object.fromEntries(HOSTEL_IDS.map(id => [id, hostelName(id, lang)]));
    const [search,             setSearch            ] = useState('');
    const [filterHostel,       setFilterHostel      ] = useState('');
    const [filterDateFrom,     setFilterDateFrom    ] = useState('');
    const [filterDateTo,       setFilterDateTo      ] = useState('');
    const [filterCashier,      setFilterCashier     ] = useState('');
    const [filterStatus,       setFilterStatus      ] = useState('all');
    const [filterPriceChanged, setFilterPriceChanged] = useState('all');
    const [expandedKeys,       setExpandedKeys      ] = useState(new Set());
    const [expandedStays,      setExpandedStays     ] = useState(new Set());
    const [pageSize,           setPageSize          ] = useState(50);
    const [sortKey,            setSortKey           ] = useState('lastDate');
    const [sortAsc,            setSortAsc           ] = useState(false);
    const HIDDEN_KEY = 'hostella_hidden_guest_groups';
    const CONTRACT_GROUPS_KEY = 'hostella_contract_groups';
    const [hiddenKeys,  setHiddenKeys ] = useState(() => {
        try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]')); }
        catch { return new Set(); }
    });
    const [showHidden,  setShowHidden ] = useState(false);
    const [contractGroups, setContractGroups] = useState(() => {
        try {
            const parsed = JSON.parse(localStorage.getItem(CONTRACT_GROUPS_KEY) || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    });
    const [contractGroupName, setContractGroupName] = useState('');
    const [selectedContractGroupId, setSelectedContractGroupId] = useState('');

    // Resolve staffId → user name
    const resolveUser = (staffId) => {
        if (!staffId) return '—';
        const u = users.find(u => u.id === staffId || u.uid === staffId || u.login === staffId);
        return u?.name || u?.login || t('deletedCashier');
    };

    // Unique cashiers from payments (for filter dropdown)
    const cashierOptions = useMemo(() => {
        const seen = new Map();
        payments.forEach(p => {
            if (p.staffId && !seen.has(p.staffId)) {
                seen.set(p.staffId, resolveUser(p.staffId));
            }
        });
        return Array.from(seen, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    }, [payments, users]);

    // Обогащаем каждое заселение
    const enriched = useMemo(() => {
        const shiftsByStaff = indexShifts(shifts);
        const paysByGuest = new Map();
        for (const p of payments) {
            if (!paysByGuest.has(p.guestId)) paysByGuest.set(p.guestId, []);
            paysByGuest.get(p.guestId).push(p);
        }
        return guests
            .filter(g => g.status !== 'booking')
            .map(g => {
                const gPays = paysByGuest.get(g.id) || [];
                const enrichedPays = gPays.map(p => {
                    const shift = findShift(shiftsByStaff, p.staffId, p.date);
                    return {
                        ...p,
                        cashierName: resolveUser(p.staffId),
                        shiftStart: shift?.startTime || null,
                        shiftEnd:   shift?.endTime   || null,
                    };
                }).sort((a, b) => new Date(a.date) - new Date(b.date));
                return {
                    ...g,
                    guestPayments: enrichedPays,
                    totalPaid:     getTotalPaid(g),
                    checkInCashier: resolveUser(g.staffId || g.createdBy),
                };
            });
    }, [guests, payments, shifts, users]);

    // Группируем заселения по имени гостя
    const grouped = useMemo(() => {
        const map = new Map();
        enriched.forEach(g => {
            const key = (g.fullName || '—').trim();
            if (!map.has(key)) map.set(key, { key, name: key, stays: [] });
            map.get(key).stays.push(g);
        });
        return Array.from(map.values()).map(grp => {
            grp.stays.sort((a, b) => new Date(b.checkInDate) - new Date(a.checkInDate));
            // Уникальные ненулевые цены — именно это определяет «разные цены»
            const validPrices = [...new Set(
                grp.stays.map(s => parseInt(s.pricePerNight) || 0).filter(p => p > 0)
            )].sort((a, b) => a - b);
            const hasPriceVariation = validPrices.length > 1;
            const totalPaid    = grp.stays.reduce((s, g) => s + g.totalPaid, 0);
            const totalAmount  = grp.stays.reduce((s, g) => s + chargeOf(g), 0);
            const isActive     = grp.stays.some(s => s.status === 'active');
            const hostels      = [...new Set(grp.stays.map(s => s.hostelId).filter(Boolean))];
            const lastDate     = grp.stays[0]?.checkInDate || '';
            return { ...grp, validPrices, hasPriceVariation, totalPaid, totalAmount,
                totalDebt: totalAmount - totalPaid, isActive, hostels, lastDate,
                stayCount: grp.stays.length };
        });
    }, [enriched]);

    const groupedMap = useMemo(() => new Map(grouped.map(grp => [grp.key, grp])), [grouped]);

    const contractGroupMembership = useMemo(() => {
        const map = new Map();
        contractGroups.forEach(group => {
            (group.memberKeys || []).forEach(memberKey => {
                if (!map.has(memberKey)) map.set(memberKey, []);
                map.get(memberKey).push(group.id);
            });
        });
        return map;
    }, [contractGroups]);

    const detailedContractGroups = useMemo(() => {
        return contractGroups.map(group => {
            const members = (group.memberKeys || [])
                .map(memberKey => groupedMap.get(memberKey))
                .filter(Boolean);
            const manualEntries = Array.isArray(group.manualEntries) ? group.manualEntries : [];
            const totalNights = members.reduce((sum, member) => (
                sum + member.stays.reduce((staySum, stay) => staySum + getStayNights(stay), 0)
            ), 0);
            const manualPersonNights = manualEntries.reduce((sum, entry) => {
                const people = parseInt(entry?.people, 10) || 0;
                const nights = Math.max(1, parseInt(entry?.nights, 10) || 1);
                return sum + (people * nights);
            }, 0);
            const manualRoomNights = manualEntries.reduce((sum, entry) => {
                const rooms = parseInt(entry?.rooms, 10) || 0;
                const nights = Math.max(1, parseInt(entry?.nights, 10) || 1);
                return sum + (rooms * nights);
            }, 0);
            const effectiveTotalNights = totalNights + manualPersonNights;
            const totalAmount = members.reduce((sum, member) => sum + member.totalAmount, 0);
            const totalPaid = members.reduce((sum, member) => sum + member.totalPaid, 0);
            const totalDebt = totalAmount - totalPaid;
            const contractRate = parseInt(group.contractRate, 10) || 0;
            return {
                ...group,
                members,
                memberCount: members.length,
                totalNights,
                manualEntries,
                manualPersonNights,
                manualRoomNights,
                effectiveTotalNights,
                totalAmount,
                totalPaid,
                totalDebt,
                contractRate,
                contractTotal: contractRate > 0 ? contractRate * effectiveTotalNights : 0,
            };
        });
    }, [contractGroups, groupedMap]);

    const selectedContractGroup = useMemo(
        () => detailedContractGroups.find(group => group.id === selectedContractGroupId) || null,
        [detailedContractGroups, selectedContractGroupId]
    );

    // Статистика по сгруппированным данным
    const stats = useMemo(() => {
        const allPrices = enriched.map(g => parseInt(g.pricePerNight) || 0).filter(p => p > 0);
        const avg = allPrices.length ? Math.round(allPrices.reduce((s, p) => s + p, 0) / allPrices.length) : 0;
        const min = allPrices.length ? Math.min(...allPrices) : null;
        const max = allPrices.length ? Math.max(...allPrices) : null;
        const minGuest = min !== null ? enriched.find(g => parseInt(g.pricePerNight) === min) : null;
        const maxGuest = max !== null ? enriched.find(g => parseInt(g.pricePerNight) === max) : null;
        return { count: grouped.length, withVariation: grouped.filter(g => g.hasPriceVariation).length,
            avg, min, max, minGuest, maxGuest };
    }, [grouped, enriched]);

    // Фильтр + сортировка по сгруппированным гостям
    const filtered = useMemo(() => {
        const s = search.toLowerCase();
        let list = grouped.filter(grp => {
            if (s && !grp.name.toLowerCase().includes(s) &&
                !grp.stays.some(g =>
                    (g.roomNumber || '').toString().includes(s) ||
                    (g.bedId || '').toString().includes(s) ||
                    g.guestPayments.some(p => p.cashierName.toLowerCase().includes(s))
                )) return false;
            if (filterHostel && !grp.stays.some(g => g.hostelId === filterHostel)) return false;
            if (filterStatus === 'active'      && !grp.stays.some(g => g.status === 'active'))      return false;
            if (filterStatus === 'checked_out' && !grp.stays.some(g => g.status === 'checked_out')) return false;
            if (filterDateFrom && !grp.stays.some(g => ymd(g.checkInDate) >= filterDateFrom)) return false;
            if (filterDateTo   && !grp.stays.some(g => ymd(g.checkInDate) <= filterDateTo))   return false;
            if (filterCashier) {
                const ok = grp.stays.some(g =>
                    g.guestPayments.some(p => p.staffId === filterCashier) ||
                    g.staffId === filterCashier || g.createdBy === filterCashier);
                if (!ok) return false;
            }
            // Фильтр разных цен — только из данных заселений, без auditLog
            if (filterPriceChanged === 'changed'   && !grp.hasPriceVariation) return false;
            if (filterPriceChanged === 'unchanged' &&  grp.hasPriceVariation) return false;
            if (!showHidden && hiddenKeys.has(grp.key)) return false;
            return true;
        });
        list.sort((a, b) => {
            if (sortKey === 'lastDate')    return sortAsc ? new Date(a.lastDate) - new Date(b.lastDate) : new Date(b.lastDate) - new Date(a.lastDate);
            if (sortKey === 'totalAmount') return sortAsc ? a.totalAmount - b.totalAmount : b.totalAmount - a.totalAmount;
            if (sortKey === 'stayCount')   return sortAsc ? a.stayCount - b.stayCount : b.stayCount - a.stayCount;
            return 0;
        });
        return list;
    }, [grouped, search, filterHostel, filterStatus, filterDateFrom, filterDateTo,
        filterCashier, filterPriceChanged, showHidden, hiddenKeys, sortKey, sortAsc]);

    const hasFilter = search || filterHostel || filterDateFrom || filterDateTo || filterCashier ||
        filterStatus !== 'all' || filterPriceChanged !== 'all';

    const resetFilters = () => {
        setSearch(''); setFilterHostel(''); setFilterDateFrom('');
        setFilterDateTo(''); setFilterCashier(''); setFilterStatus('all');
        setFilterPriceChanged('all');
    };

    const persistContractGroups = (nextGroups) => {
        setContractGroups(nextGroups);
        try {
            localStorage.setItem(CONTRACT_GROUPS_KEY, JSON.stringify(nextGroups));
        } catch {}
    };

    const createContractGroup = () => {
        const name = contractGroupName.trim();
        if (!name) return;
        const newGroup = {
            id: `contract-${Date.now()}`,
            name,
            memberKeys: [],
            contractRate: '',
            manualEntries: [],
        };
        const nextGroups = [newGroup, ...contractGroups];
        persistContractGroups(nextGroups);
        setSelectedContractGroupId(newGroup.id);
        setContractGroupName('');
    };

    const updateContractGroup = (groupId, patch) => {
        persistContractGroups(contractGroups.map(group => (
            group.id === groupId ? { ...group, ...patch } : group
        )));
    };

    const deleteContractGroup = (groupId) => {
        const nextGroups = contractGroups.filter(group => group.id !== groupId);
        persistContractGroups(nextGroups);
        if (selectedContractGroupId === groupId) {
            setSelectedContractGroupId(nextGroups[0]?.id || '');
        }
    };

    const toggleMemberInContractGroup = (groupId, memberKey) => {
        persistContractGroups(contractGroups.map(group => {
            if (group.id !== groupId) return group;
            const memberKeys = new Set(group.memberKeys || []);
            if (memberKeys.has(memberKey)) memberKeys.delete(memberKey);
            else memberKeys.add(memberKey);
            return { ...group, memberKeys: [...memberKeys] };
        }));
    };

    const addManualEntryToGroup = (groupId) => {
        const newEntry = {
            id: `manual-${Date.now()}`,
            date: new Date().toISOString().slice(0, 10),
            rooms: '',
            people: '',
            nights: '1',
        };
        persistContractGroups(contractGroups.map(group => (
            group.id === groupId
                ? { ...group, manualEntries: [...(group.manualEntries || []), newEntry] }
                : group
        )));
    };

    const updateManualEntryInGroup = (groupId, entryId, patch) => {
        persistContractGroups(contractGroups.map(group => {
            if (group.id !== groupId) return group;
            const manualEntries = (group.manualEntries || []).map(entry => (
                entry.id === entryId ? { ...entry, ...patch } : entry
            ));
            return { ...group, manualEntries };
        }));
    };

    const removeManualEntryFromGroup = (groupId, entryId) => {
        persistContractGroups(contractGroups.map(group => {
            if (group.id !== groupId) return group;
            const manualEntries = (group.manualEntries || []).filter(entry => entry.id !== entryId);
            return { ...group, manualEntries };
        }));
    };

    const hideGroup = (key) => {
        const next = new Set(hiddenKeys); next.add(key); setHiddenKeys(next);
        try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])); } catch {}
    };
    const unhideGroup = (key) => {
        const next = new Set(hiddenKeys); next.delete(key); setHiddenKeys(next);
        try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])); } catch {}
    };
    const unhideAll = () => { setHiddenKeys(new Set()); try { localStorage.removeItem(HIDDEN_KEY); } catch {}; };

    const toggleExpand = (key) => {
        setExpandedKeys(prev => { const next = new Set(prev); next.has(key) ? next.delete(key) : next.add(key); return next; });
    };
    const toggleStay = (id) => {
        setExpandedStays(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
    };
    const toggleSort = (key) => {
        if (sortKey === key) setSortAsc(a => !a);
        else { setSortKey(key); setSortAsc(false); }
    };

    const handleExportExcel = () => {
        const today = new Date().toLocaleString('ru');
        const dl  = iso => iso ? new Date(iso).toLocaleDateString('ru') : '';
        const dt  = iso => iso ? new Date(iso).toLocaleString('ru')     : '';
        const esc = s  => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

        const sc  = (v, id='')  => `<Cell${id?` ss:StyleID="${id}"`:''} ><Data ss:Type="String">${esc(v)}</Data></Cell>`;
        const nc  = (v, id='')  => `<Cell${id?` ss:StyleID="${id}"`:''} ><Data ss:Type="Number">${isNaN(+v)?0:+v}</Data></Cell>`;
        const eR  = ()          => '<Row ss:Height="5"/>';
        const row = (...cs)     => `<Row>${cs.join('')}</Row>`;
        const hR  = (...cs)     => `<Row ss:Height="22">${cs.join('')}</Row>`;

        const styles = `<Styles>
          <Style ss:ID="title"><Font ss:Bold="1" ss:Size="12" ss:Color="#1a3c40"/><Alignment ss:Vertical="Center"/></Style>
          <Style ss:ID="hdr"><Font ss:Bold="1" ss:Color="#FFFFFF" ss:Size="10"/>
            <Interior ss:Color="#1a3c40" ss:Pattern="Solid"/>
            <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
            <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#e88c40"/></Borders></Style>
          <Style ss:ID="e"><Interior ss:Color="#f0f7f8" ss:Pattern="Solid"/><Font ss:Size="10"/><Alignment ss:Vertical="Center"/></Style>
          <Style ss:ID="o"><Interior ss:Color="#FFFFFF" ss:Pattern="Solid"/><Font ss:Size="10"/><Alignment ss:Vertical="Center"/></Style>
          <Style ss:ID="ne"><Interior ss:Color="#f0f7f8" ss:Pattern="Solid"/><Font ss:Size="10"/><NumberFormat ss:Format="#,##0"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
          <Style ss:ID="no"><Interior ss:Color="#FFFFFF" ss:Pattern="Solid"/><Font ss:Size="10"/><NumberFormat ss:Format="#,##0"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
          <Style ss:ID="warn"><Interior ss:Color="#fff3cd" ss:Pattern="Solid"/><Font ss:Color="#856404" ss:Bold="1" ss:Size="10"/><Alignment ss:Horizontal="Center" ss:Vertical="Center"/></Style>
          <Style ss:ID="ok"><Interior ss:Color="#d1fae5" ss:Pattern="Solid"/><Font ss:Color="#065f46" ss:Bold="1" ss:Size="10"/><Alignment ss:Horizontal="Center" ss:Vertical="Center"/></Style>
          <Style ss:ID="ge"><Interior ss:Color="#f0f7f8" ss:Pattern="Solid"/><Font ss:Color="#16a34a" ss:Bold="1" ss:Size="10"/><NumberFormat ss:Format="#,##0"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
          <Style ss:ID="go"><Interior ss:Color="#FFFFFF" ss:Pattern="Solid"/><Font ss:Color="#16a34a" ss:Bold="1" ss:Size="10"/><NumberFormat ss:Format="#,##0"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
          <Style ss:ID="de"><Interior ss:Color="#f0f7f8" ss:Pattern="Solid"/><Font ss:Color="#dc2626" ss:Bold="1" ss:Size="10"/><NumberFormat ss:Format="#,##0"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
          <Style ss:ID="do"><Interior ss:Color="#FFFFFF" ss:Pattern="Solid"/><Font ss:Color="#dc2626" ss:Bold="1" ss:Size="10"/><NumberFormat ss:Format="#,##0"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
          <Style ss:ID="tot"><Interior ss:Color="#1a3c40" ss:Pattern="Solid"/><Font ss:Bold="1" ss:Color="#FFFFFF" ss:Size="10"/><NumberFormat ss:Format="#,##0"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
          <Style ss:ID="totl"><Interior ss:Color="#1a3c40" ss:Pattern="Solid"/><Font ss:Bold="1" ss:Color="#e88c40" ss:Size="10"/><Alignment ss:Vertical="Center"/></Style>
        </Styles>`;

        // ═══ ЛИСТ 1 — Сводка (то что на экране) ════════════════════════
        const s1cols = `<Column ss:Width="30"/><Column ss:Width="200"/><Column ss:Width="130"/>
          <Column ss:Width="70"/><Column ss:Width="180"/><Column ss:Width="85"/>
          <Column ss:Width="115"/><Column ss:Width="105"/><Column ss:Width="90"/><Column ss:Width="80"/>`;

        const s1rows = filtered.map((grp, i) => {
            const s = i%2===0, ns = s?'ne':'no', es = s?'e':'o';
            const varied = grp.hasPriceVariation;
            return row(
                nc(i+1, es),
                sc(grp.name, es),
                sc(grp.hostels.map(h=>HOSTELS[h]||h).join(', '), es),
                nc(grp.stayCount, ns),
                sc(grp.validPrices.map(p=>p.toLocaleString('ru')).join(' / '), es),
                sc(varied ? t('yes') : t('no'), varied ? 'warn' : 'ok'),
                nc(grp.totalAmount, ns),
                nc(grp.totalPaid,   s?'ge':'go'),
                nc(grp.totalDebt,   grp.totalDebt>0 ? (s?'de':'do') : (s?'ge':'go')),
                sc(grp.isActive ? t('living') : t('checkedOutWord'), es),
            );
        }).join('');

        const tA = filtered.reduce((s,g)=>s+g.totalAmount,0);
        const tP = filtered.reduce((s,g)=>s+g.totalPaid,0);
        const tD = filtered.reduce((s,g)=>s+g.totalDebt,0);
        const tS = filtered.reduce((s,g)=>s+g.stayCount,0);

        const sheet1 = `<Worksheet ss:Name="${t('xlsSheetGuestsScreen')}"><Table>${s1cols}
          ${hR(sc(t('xlsScreenTitle').replace('{date}', today).replace('{count}', filtered.length),'title'))}
          ${eR()}
          ${hR(sc('N','hdr'),sc(t('guestName'),'hdr'),sc(t('xlsHostels'),'hdr'),sc(t('staysColumn'),'hdr'),
               sc(t('pricesPerNightCol'),'hdr'),sc(t('differentPrices'),'hdr'),sc(t('accrued'),'hdr'),
               sc(t('paid'),'hdr'),sc(t('debt'),'hdr'),sc(t('status'),'hdr'))}
          ${s1rows}
          ${eR()}
          ${row(sc('','totl'),sc(t('totalUpper'),'totl'),sc('','totl'),nc(tS,'tot'),sc('','totl'),sc('','totl'),
               nc(tA,'tot'),nc(tP,'tot'),nc(tD,'tot'),sc('','totl'))}
        </Table></Worksheet>`;

        // ═══ ЛИСТ 2 — Детальные платежи ════════════════════════════════
        const s2cols = `<Column ss:Width="30"/><Column ss:Width="190"/><Column ss:Width="115"/>
          <Column ss:Width="70"/><Column ss:Width="60"/><Column ss:Width="90"/><Column ss:Width="90"/>
          <Column ss:Width="55"/><Column ss:Width="90"/><Column ss:Width="75"/>
          <Column ss:Width="135"/><Column ss:Width="95"/><Column ss:Width="85"/><Column ss:Width="75"/><Column ss:Width="60"/>
          <Column ss:Width="155"/><Column ss:Width="115"/>`;

        let rowN = 1;
        const s2rows = filtered.map(grp =>
            grp.stays.map(stay => {
                const nights = (() => {
                    try { const ms = new Date(stay.checkOutDate)-new Date(stay.checkInDate);
                          return ms>0 ? Math.round(ms/86400000) : ''; } catch { return ''; }
                })();
                const base = [stay.fullName||'', HOSTELS[stay.hostelId]||stay.hostelId||'',
                    stay.roomNumber||'', stay.bedId||'',
                    dl(stay.checkInDate), dl(stay.checkOutDate),
                    nights, parseInt(stay.pricePerNight)||0,
                    stay.status==='active'?t('living'):t('checkedOutWord')];

                if (stay.guestPayments.length === 0) {
                    const i = rowN++; const s=i%2===0, es=s?'e':'o', ns=s?'ne':'no';
                    return row(nc(i,es), sc(base[0],es), sc(base[1],es), sc(base[2],es), sc(base[3],es),
                        sc(base[4],es), sc(base[5],es), nc(base[6],ns), nc(base[7],ns), sc(base[8],es),
                        sc('',es), nc(0,ns), nc(0,ns), nc(0,ns), nc(0,ns), sc('',es), sc('',es));
                }
                return stay.guestPayments.map((p, pi) => {
                    const i = pi===0 ? rowN++ : rowN-1;
                    const s = i%2===0, es=s?'e':'o', ns=s?'ne':'no', gs=s?'ge':'go';
                    return row(
                        pi===0 ? nc(i,es) : sc('',es),
                        sc(pi===0?base[0]:'', es), sc(pi===0?base[1]:'',es),
                        sc(pi===0?base[2]:'',es), sc(pi===0?base[3]:'',es),
                        sc(pi===0?base[4]:'',es), sc(pi===0?base[5]:'',es),
                        pi===0?nc(base[6],ns):sc('',es), pi===0?nc(base[7],ns):sc('',es),
                        sc(pi===0?base[8]:'',es),
                        sc(dt(p.date),es),
                        nc(parseInt(p.amount)||0, gs),
                        nc(parseInt(p.cash)||0,   ns),
                        nc(parseInt(p.card)||0,   ns),
                        nc(parseInt(p.qr)||0,     ns),
                        sc(p.cashierName||'', es),
                        sc(HOSTELS[p.hostelId]||p.hostelId||'', es),
                    );
                }).join('');
            }).join('')
        ).join('');

        const sheet2 = `<Worksheet ss:Name="${t('xlsSheetPaymentsDetail')}"><Table>${s2cols}
          ${hR(sc(t('xlsDetailTitle').replace('{date}', today),'title'))}
          ${eR()}
          ${hR(sc('N','hdr'),sc(t('guestName'),'hdr'),sc(t('expHostel'),'hdr'),sc(t('room'),'hdr'),sc(t('bed2'),'hdr'),
               sc(t('checkInDateCol'),'hdr'),sc(t('checkOutDateCol'),'hdr'),sc(t('nights2'),'hdr'),sc(t('pricePerNightCol'),'hdr'),sc(t('status'),'hdr'),
               sc(t('paymentDateCol'),'hdr'),sc(t('amount'),'hdr'),sc(t('cash'),'hdr'),sc(t('cardShort'),'hdr'),sc(t('qr'),'hdr'),
               sc(t('cashier'),'hdr'),sc(t('cashierHostelCol'),'hdr'))}
          ${s2rows}
        </Table></Worksheet>`;

        const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${styles}${sheet1}${sheet2}
</Workbook>`;

        const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href = url; a.download = `Hostella_Гости_${new Date().toISOString().slice(0,10)}.xls`;
        document.body.appendChild(a); a.click();
        document.body.removeChild(a); URL.revokeObjectURL(url);
    };

    const handleExport = () => {
        const rows = [[
            t('guestName'), t('hostelCheckinCol'), t('room'), t('bed2'),
            t('checkInDateCol'), t('checkOutDateCol'), t('pricePerNightCol'), t('status'),
            t('paymentDateCol'), t('paymentAmountCol'), t('cash'), t('cardShort'), t('qr'),
            t('cashier'), t('hostelCashierCol'),
        ]];
        filtered.forEach(grp => {
            grp.stays.forEach(stay => {
                if (stay.guestPayments.length === 0) {
                    // Нет платежей — одна строка с прочерками
                    rows.push([
                        stay.fullName || '—',
                        HOSTELS[stay.hostelId] || stay.hostelId || '—',
                        stay.roomNumber || '—', stay.bedId || '—',
                        fmtDate(stay.checkInDate), fmtDate(stay.checkOutDate),
                        parseInt(stay.pricePerNight) || 0,
                        stay.status === 'active' ? t('living') : t('checkedOutWord'),
                        '—', 0, 0, 0, 0, '—', '—',
                    ]);
                } else {
                    stay.guestPayments.forEach(p => {
                        rows.push([
                            stay.fullName || '—',
                            HOSTELS[stay.hostelId] || stay.hostelId || '—',
                            stay.roomNumber || '—', stay.bedId || '—',
                            fmtDate(stay.checkInDate), fmtDate(stay.checkOutDate),
                            parseInt(stay.pricePerNight) || 0,
                            stay.status === 'active' ? t('living') : t('checkedOutWord'),
                            p.date ? new Date(p.date).toLocaleString('ru') : '—',
                            parseInt(p.amount) || 0,
                            parseInt(p.cash)   || 0,
                            parseInt(p.card)   || 0,
                            parseInt(p.qr)     || 0,
                            p.cashierName || '—',
                            HOSTELS[p.hostelId] || p.hostelId || '—',
                        ]);
                    });
                }
            });
        });
        const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `guest_payments_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
    };

    const INP = "px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-white text-slate-700 transition-all";
    const SortBtn = ({ k, label }) => (
        <button onClick={() => toggleSort(k)} className="flex items-center gap-1 hover:text-indigo-600 transition-colors">
            {label}
            {sortKey === k ? (sortAsc ? <TrendingUp size={11}/> : <TrendingDown size={11}/>) : <Minus size={11} className="opacity-30"/>}
        </button>
    );

    return (
        <div className="space-y-4 animate-in fade-in">
            {/* Header */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                    <h1 className="text-xl font-black text-slate-800 flex items-center gap-2">
                        <History size={20} className="text-indigo-500"/> {t('stayHistoryTitle')}
                    </h1>
                    <p className="text-sm text-slate-500 mt-0.5">
                        {filtered.length.toLocaleString()} {t('guestsCount')} · {enriched.length.toLocaleString()} {t('staysLower')}
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {currentUser.role === 'super' && hiddenKeys.size > 0 && (
                        <div className="flex items-center gap-1">
                            <button onClick={() => setShowHidden(h => !h)}
                                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-xs border transition-colors ${
                                    showHidden
                                        ? 'bg-amber-100 text-amber-700 border-amber-300'
                                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                                }`}>
                                {showHidden ? <EyeOff size={13}/> : <Eye size={13}/>}
                                {showHidden ? t('hideHidden') : t('hiddenCount').replace('{n}', hiddenKeys.size)}
                            </button>
                            {showHidden && (
                                <button onClick={unhideAll}
                                    className="text-xs font-bold text-rose-500 hover:text-rose-700 px-2 py-2">
                                    {t('restoreAll')}
                                </button>
                            )}
                        </div>
                    )}
                    <button onClick={handleExportExcel}
                        className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-xl font-bold text-sm hover:bg-emerald-700 transition-colors shadow-sm">
                        <Download size={14}/> Excel
                    </button>
                    <button onClick={handleExport}
                        className="flex items-center gap-2 px-4 py-2 bg-slate-800 text-white rounded-xl font-bold text-sm hover:bg-slate-700 transition-colors shadow-sm">
                        <Download size={14}/> CSV
                    </button>
                </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <StatCard icon={Users}       label={t('uniqueGuests')}  value={stats.count.toLocaleString()} />
                <StatCard icon={Minus}       label={t('avgPricePerNight')}  value={`${fmt(stats.avg)} ${t('sum')}`} highlight />
                <StatCard icon={TrendingDown} label={t('minPrice')}         value={stats.min !== null ? `${fmt(stats.min)} ${t('sum')}` : '—'} sub={stats.minGuest?.fullName} />
                <StatCard icon={TrendingUp}   label={t('maxPrice')}        value={stats.max !== null ? `${fmt(stats.max)} ${t('sum')}` : '—'} sub={stats.maxGuest?.fullName} />
                <StatCard
                    icon={RefreshCw}
                    label={t('withDifferentPrices')}
                    value={stats.withVariation ? `${stats.withVariation} ${t('guestsAbbr')}` : '—'}
                    sub={stats.withVariation ? `${t('ofLabel')} ${stats.count} ${t('guestsCount')}` : t('allSamePrice')}
                />
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                        <h2 className="text-base font-black text-slate-800">{t('contractGroups')}</h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                            {t('contractGroupsDesc')}
                        </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <input
                            value={contractGroupName}
                            onChange={e => setContractGroupName(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') createContractGroup(); }}
                            placeholder={t('contractGroupNamePlaceholder')}
                            className={INP + ' min-w-[220px]'}
                        />
                        <button
                            onClick={createContractGroup}
                            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 transition-colors"
                        >
                            {t('createGroup')}
                        </button>
                    </div>
                </div>

                {detailedContractGroups.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-400">
                        {t('noGroupsYet')}
                    </div>
                ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                        {detailedContractGroups.map(group => {
                            const isSelected = group.id === selectedContractGroupId;
                            return (
                                <div
                                    key={group.id}
                                    className={`rounded-2xl border p-4 transition-colors ${isSelected ? 'border-indigo-300 bg-indigo-50/40' : 'border-slate-200 bg-white'}`}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <h3 className="font-black text-slate-800">{group.name}</h3>
                                                {isSelected && (
                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">{t('activeFemLower')}</span>
                                                )}
                                            </div>
                                            <p className="text-xs text-slate-500 mt-1">
                                                {group.memberCount} {t('peopleShort')} · {group.effectiveTotalNights.toLocaleString()} {t('sutkiLower')} · {group.members.reduce((sum, member) => sum + member.stayCount, 0)} {t('staysLower')}
                                                {group.manualPersonNights > 0 ? ` · +${group.manualPersonNights.toLocaleString()} ${t('manualCountLower')}` : ''}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <button
                                                onClick={() => setSelectedContractGroupId(isSelected ? '' : group.id)}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${isSelected ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                                            >
                                                {isSelected ? t('selectedFem') : t('select')}
                                            </button>
                                            <button
                                                onClick={() => deleteContractGroup(group.id)}
                                                className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-rose-600 border border-rose-200 hover:bg-rose-50 transition-colors"
                                            >
                                                {t('delete')}
                                            </button>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
                                        <div className="rounded-xl bg-slate-50 px-3 py-2">
                                            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{t('totalSutki')}</div>
                                            <div className="text-lg font-black text-slate-800">{group.effectiveTotalNights.toLocaleString()}</div>
                                            {group.manualPersonNights > 0 && (
                                                <div className="text-[10px] text-slate-500">{t('autoLower')} {group.totalNights.toLocaleString()} + {t('manualPluralLower')} {group.manualPersonNights.toLocaleString()}</div>
                                            )}
                                        </div>
                                        <div className="rounded-xl bg-slate-50 px-3 py-2">
                                            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{t('accrued')}</div>
                                            <div className="text-lg font-black text-slate-800">{fmt(group.totalAmount)}</div>
                                        </div>
                                        <div className="rounded-xl bg-slate-50 px-3 py-2">
                                            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{t('paid')}</div>
                                            <div className="text-lg font-black text-emerald-600">{fmt(group.totalPaid)}</div>
                                        </div>
                                        <div className="rounded-xl bg-slate-50 px-3 py-2">
                                            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{t('byContract')}</div>
                                            <div className="text-lg font-black text-indigo-700">{group.contractRate > 0 ? fmt(group.contractTotal) : '—'}</div>
                                        </div>
                                    </div>

                                    <div className="mt-3 flex items-center gap-2 flex-wrap">
                                        <span className="text-xs font-bold text-slate-500">{t('contractRatePerDay')}</span>
                                        <input
                                            value={group.contractRate || ''}
                                            onChange={e => updateContractGroup(group.id, { contractRate: e.target.value.replace(/[^0-9]/g, '') })}
                                            placeholder="0"
                                            className={INP + ' w-[140px]'}
                                        />
                                        <span className="text-xs text-slate-400">{t('sumPerSutki')}</span>
                                        {group.contractRate > 0 && (
                                            <span className="text-xs font-bold text-indigo-600">
                                                {group.effectiveTotalNights.toLocaleString()} × {fmt(group.contractRate)} = {fmt(group.contractTotal)}
                                            </span>
                                        )}
                                    </div>

                                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                                        <div className="flex items-center justify-between gap-2 mb-2">
                                            <div>
                                                <div className="text-xs font-black text-slate-700">{t('manualStayAccounting')}</div>
                                                <div className="text-[11px] text-slate-500">{t('manualStayHint')}</div>
                                            </div>
                                            <button
                                                onClick={() => addManualEntryToGroup(group.id)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-xs font-bold hover:bg-indigo-50 transition-colors"
                                            >
                                                <Plus size={12} />
                                                {t('add')}
                                            </button>
                                        </div>

                                        {group.manualEntries.length === 0 ? (
                                            <div className="text-[11px] text-slate-400">{t('noManualEntries')}</div>
                                        ) : (
                                            <div className="space-y-2">
                                                {group.manualEntries.map((entry) => {
                                                    const people = parseInt(entry.people, 10) || 0;
                                                    const nights = Math.max(1, parseInt(entry.nights, 10) || 1);
                                                    const rooms = parseInt(entry.rooms, 10) || 0;
                                                    const personNights = people * nights;
                                                    const roomNights = rooms * nights;
                                                    return (
                                                        <div key={entry.id} className="grid grid-cols-12 gap-2 items-center">
                                                            <input
                                                                type="date"
                                                                value={entry.date || ''}
                                                                onChange={e => updateManualEntryInGroup(group.id, entry.id, { date: e.target.value })}
                                                                className={INP + ' col-span-12 md:col-span-3'}
                                                            />
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                placeholder={t('roomsPlaceholder')}
                                                                value={entry.rooms || ''}
                                                                onChange={e => updateManualEntryInGroup(group.id, entry.id, { rooms: e.target.value.replace(/[^0-9]/g, '') })}
                                                                className={INP + ' col-span-4 md:col-span-2'}
                                                            />
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                placeholder={t('peoplePlaceholder')}
                                                                value={entry.people || ''}
                                                                onChange={e => updateManualEntryInGroup(group.id, entry.id, { people: e.target.value.replace(/[^0-9]/g, '') })}
                                                                className={INP + ' col-span-4 md:col-span-2'}
                                                            />
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                placeholder={t('days')}
                                                                value={entry.nights || '1'}
                                                                onChange={e => updateManualEntryInGroup(group.id, entry.id, { nights: e.target.value.replace(/[^0-9]/g, '') || '1' })}
                                                                className={INP + ' col-span-4 md:col-span-2'}
                                                            />
                                                            <div className="col-span-10 md:col-span-2 text-[11px] text-slate-600 font-semibold">
                                                                {roomNights.toLocaleString()} {t('roomNightsShort')} / {personNights.toLocaleString()} {t('personNightsShort')}
                                                            </div>
                                                            <button
                                                                onClick={() => removeManualEntryFromGroup(group.id, entry.id)}
                                                                className="col-span-2 md:col-span-1 w-8 h-8 rounded-lg border border-rose-200 text-rose-500 hover:bg-rose-50 inline-flex items-center justify-center"
                                                                title={t('deleteRecord')}
                                                            >
                                                                <X size={12} />
                                                            </button>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    <div className="mt-3 flex flex-wrap gap-2">
                                        {group.members.length === 0 ? (
                                            <span className="text-xs text-slate-400">{t('noMembersYet')}</span>
                                        ) : group.members.map(member => (
                                            <span
                                                key={member.key}
                                                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                                            >
                                                {member.name}
                                                <span className="text-slate-400">· {member.stays.reduce((sum, stay) => sum + getStayNights(stay), 0)} {t('sutShort')}</span>
                                                <button
                                                    onClick={() => toggleMemberInContractGroup(group.id, member.key)}
                                                    className="text-rose-500 hover:text-rose-700"
                                                >
                                                    <X size={12} />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Filters */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-400 uppercase">
                    <Filter size={12}/> {t('filtersLabel')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="relative">
                        <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"/>
                        <input value={search} onChange={e => setSearch(e.target.value)}
                            placeholder={t('searchByNameRoomCashier')}
                            className={INP + ' w-full pl-8'}/>
                    </div>
                    <select value={filterHostel} onChange={e => setFilterHostel(e.target.value)} className={INP + ' w-full'}>
                        <option value="">{t('expAllHostels')}</option>
                        {HOSTEL_IDS.map(id => <option key={id} value={id}>{hostelName(id, lang)}</option>)}
                    </select>
                    <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} className={INP + ' w-full'}>
                        <option value="all">{t('allStatuses')}</option>
                        <option value="active">{t('currentlyLiving')}</option>
                        <option value="checked_out">{t('checkedOutPlural')}</option>
                    </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <select value={filterCashier} onChange={e => setFilterCashier(e.target.value)} className={INP + ' w-full'}>
                        <option value="">{t('allCashiers')}</option>
                        {cashierOptions.map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                    </select>
                    <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                            <label className="absolute -top-2 left-2 text-[10px] font-bold text-slate-400 bg-white px-1">{t('checkInFrom')}</label>
                            <input type="date" value={filterDateFrom} onChange={e => setFilterDateFrom(e.target.value)} className={INP + ' w-full'}/>
                        </div>
                        <span className="text-slate-300 font-bold shrink-0">—</span>
                        <div className="relative flex-1">
                            <label className="absolute -top-2 left-2 text-[10px] font-bold text-slate-400 bg-white px-1">{t('to')}</label>
                            <input type="date" value={filterDateTo} onChange={e => setFilterDateTo(e.target.value)} className={INP + ' w-full'}/>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <button
                            onClick={() => setFilterPriceChanged(v => v === 'changed' ? 'all' : 'changed')}
                            className={`flex items-center gap-2 px-3 py-2 rounded-xl font-bold text-sm border transition-colors ${
                                filterPriceChanged === 'changed'
                                    ? 'bg-amber-100 text-amber-700 border-amber-300'
                                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                            }`}>
                            <RefreshCw size={14}/> {t('withDifferentPrices')}
                        </button>
                        {hasFilter && (
                            <button onClick={resetFilters}
                                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-xl border border-rose-200 transition-colors">
                                <X size={12}/> {t('resetBtn')}
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Table */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                {/* Table header */}
                <div className="hidden md:grid grid-cols-[2.5fr_1fr_1fr_1fr_1fr_1fr] px-4 py-2.5 bg-slate-50 border-b border-slate-100 text-[11px] font-bold text-slate-400 uppercase gap-2">
                    <span>{t('guest')}</span>
                    <span><SortBtn k="stayCount"   label={t('staysColumn')}/></span>
                    <span>{t('pricesPerNightCol')}</span>
                    <span><SortBtn k="totalAmount" label={t('total')}/></span>
                    <span>{t('paid')}</span>
                    <span>{t('debt')}</span>
                </div>

                {filtered.length === 0 ? (
                    <div className="py-16 text-center">
                        <div className="text-4xl mb-3">🏨</div>
                        <div className="text-slate-500 font-bold">{t('expNoRecords')}</div>
                        {hasFilter && (
                            <button onClick={resetFilters} className="mt-2 text-xs font-bold text-indigo-600">
                                {t('resetFilters')}
                            </button>
                        )}
                    </div>
                ) : (
                    <>
                        <div className="divide-y divide-slate-100">
                            {filtered.slice(0, pageSize).map(grp => {
                                const isExpanded = expandedKeys.has(grp.key);
                                const isHidden   = hiddenKeys.has(grp.key);
                                const hasDebt    = grp.totalDebt > 0;
                                const memberGroupIds = contractGroupMembership.get(grp.key) || [];
                                const isInSelectedContractGroup = selectedContractGroup ? memberGroupIds.includes(selectedContractGroup.id) : false;
                                return (
                                    <div key={grp.key} className={`group/g ${isHidden ? 'opacity-40' : ''}`}>
                                        {/* Group header row */}
                                        <div
                                            className={`relative md:grid md:grid-cols-[2.5fr_1fr_1fr_1fr_1fr_1fr] flex flex-col px-4 py-3.5 gap-2 cursor-pointer hover:bg-slate-50/70 transition-colors ${isExpanded ? 'bg-indigo-50/30' : ''}`}
                                            onClick={() => toggleExpand(grp.key)}
                                        >
                                            {/* Name */}
                                            <div className="flex items-start gap-2 min-w-0">
                                                <div className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${grp.isActive ? 'bg-emerald-400' : 'bg-slate-300'}`}/>
                                                <div className="min-w-0 flex-1">
                                                    <div className="font-black text-slate-800 flex items-center gap-1.5 flex-wrap">
                                                        {grp.name}
                                                        {isHidden && <span className="text-[9px] font-normal text-slate-400 italic">{t('hiddenMark')}</span>}
                                                        {grp.hasPriceVariation && (
                                                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-200">{t('differentPricesLower')}</span>
                                                        )}
                                                        {grp.isActive && (
                                                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700">{t('livingLower')}</span>
                                                        )}
                                                        {memberGroupIds.map(groupId => {
                                                            const group = detailedContractGroups.find(item => item.id === groupId);
                                                            if (!group) return null;
                                                            return (
                                                                <span key={groupId} className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 border border-indigo-200">
                                                                    {group.name}
                                                                </span>
                                                            );
                                                        })}
                                                    </div>
                                                    <div className="text-xs text-slate-400 flex items-center gap-2 mt-0.5 flex-wrap">
                                                        {grp.hostels.map(h => (
                                                            <span key={h} className="flex items-center gap-0.5"><Building2 size={9}/>{HOSTELS[h] || h}</span>
                                                        ))}
                                                        {isExpanded
                                                            ? <ChevronDown size={11} className="text-indigo-500"/>
                                                            : <ChevronRight size={11} className="opacity-40"/>
                                                        }
                                                    </div>
                                                </div>
                                                {selectedContractGroup && (
                                                    <button
                                                        onClick={e => {
                                                            e.stopPropagation();
                                                            toggleMemberInContractGroup(selectedContractGroup.id, grp.key);
                                                        }}
                                                        className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${isInSelectedContractGroup ? 'bg-emerald-100 text-emerald-700 border-emerald-300' : 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'}`}
                                                        title={isInSelectedContractGroup ? t('removeFromGroup').replace('{name}', selectedContractGroup.name) : t('addToGroup').replace('{name}', selectedContractGroup.name)}
                                                    >
                                                        {isInSelectedContractGroup ? t('inGroup') : t('toGroup')}
                                                    </button>
                                                )}
                                                {currentUser.role === 'super' && (
                                                    <button
                                                        onClick={e => { e.stopPropagation(); isHidden ? unhideGroup(grp.key) : hideGroup(grp.key); }}
                                                        className="opacity-0 group-hover/g:opacity-100 transition-opacity shrink-0 p-1.5 rounded-lg hover:bg-rose-50 text-slate-300 hover:text-rose-500"
                                                        title={isHidden ? t('showGuest') : t('hideFromAnalytics')}
                                                    >
                                                        {isHidden ? <Eye size={14}/> : <EyeOff size={14}/>}
                                                    </button>
                                                )}
                                            </div>
                                            {/* Stay count */}
                                            <div>
                                                <div className="font-bold text-slate-700">{grp.stayCount}</div>
                                                <div className="text-[10px] text-slate-400">{t('staysLower')}</div>
                                            </div>
                                            {/* Prices */}
                                            <div>
                                                {grp.hasPriceVariation ? (
                                                    <div className="flex flex-wrap gap-1">
                                                        {grp.validPrices.map((p, i) => (
                                                            <span key={i} className="text-xs font-bold bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded-lg border border-amber-200">{fmt(p)}</span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div>
                                                        <div className="font-bold text-slate-700">{fmt(grp.validPrices[0] || 0)}</div>
                                                        <div className="text-[10px] text-slate-400">{t('sumPerNight')}</div>
                                                    </div>
                                                )}
                                            </div>
                                            {/* Total */}
                                            <div>
                                                <div className="font-black text-slate-700">{fmt(grp.totalAmount)}</div>
                                                <div className="text-[10px] text-slate-400">{t('totalLower')}</div>
                                            </div>
                                            {/* Paid */}
                                            <div>
                                                <div className="font-bold text-emerald-600">{fmt(grp.totalPaid)}</div>
                                                <div className="text-[10px] text-slate-400">{t('paidLower')}</div>
                                            </div>
                                            {/* Debt */}
                                            <div>
                                                <div className={`font-bold ${hasDebt ? 'text-rose-600' : 'text-slate-400'}`}>
                                                    {hasDebt ? fmt(grp.totalDebt) : '—'}
                                                </div>
                                                {hasDebt && <div className="text-[10px] text-rose-400">{t('debtLower')}</div>}
                                            </div>
                                        </div>

                                        {/* Expanded: individual stays */}
                                        {isExpanded && (
                                            <div className="bg-indigo-50/20 border-t border-indigo-100/60 divide-y divide-slate-100/80">
                                                {grp.stays.map((stay) => {
                                                    const stayExpanded = expandedStays.has(stay.id);
                                                    const stayActive   = stay.status === 'active';
                                                    const stayDebt     = chargeOf(stay) - stay.totalPaid;
                                                    return (
                                                        <div key={stay.id}>
                                                            {/* Stay row */}
                                                            <div
                                                                className={`flex flex-wrap items-center gap-3 px-8 py-2.5 cursor-pointer hover:bg-indigo-50/40 transition-colors ${stayExpanded ? 'bg-indigo-100/20' : ''}`}
                                                                onClick={() => toggleStay(stay.id)}
                                                            >
                                                                <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${stayActive ? 'bg-emerald-400' : 'bg-slate-300'}`}/>
                                                                {/* Dates */}
                                                                <div className="text-xs text-slate-600 min-w-[180px]">
                                                                    🟢 {fmtDate(stay.checkInDate)}
                                                                    <span className="mx-1.5 text-slate-300">→</span>
                                                                    {stay.checkOutDate ? `🔴 ${fmtDate(stay.checkOutDate)}` : <span className="text-emerald-500">{t('livingLower')}</span>}
                                                                    {stay.days && <span className="text-slate-400 ml-1.5">· {stay.days} {t('nightAbbr')}</span>}
                                                                </div>
                                                                {/* Room */}
                                                                <div className="text-xs font-bold text-slate-600">
                                                                    {t('roomShortLabel')}{stay.roomNumber || '—'} · {stay.bedId || '—'}
                                                                    <span className="text-[10px] font-normal text-slate-400 ml-1">({HOSTELS[stay.hostelId] || stay.hostelId})</span>
                                                                </div>
                                                                {/* Price highlight */}
                                                                <div className={`text-xs font-black px-2 py-1 rounded-lg ${
                                                                    grp.hasPriceVariation ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'
                                                                }`}>
                                                                    {fmt(stay.pricePerNight)} {t('sumPerNightShort')}
                                                                </div>
                                                                {/* Totals */}
                                                                <div className="text-xs text-slate-600 ml-auto">
                                                                    <span className="font-bold">{fmt(stay.totalPrice)}</span>
                                                                    <span className="text-slate-400 mx-1">·</span>
                                                                    <span className="text-emerald-600 font-bold">{fmt(stay.totalPaid)}</span>
                                                                    {stayDebt > 0 && <span className="text-rose-500 ml-1">-{fmt(stayDebt)}</span>}
                                                                </div>
                                                                {/* Cashier */}
                                                                <div className="text-xs text-indigo-600 font-bold">{stay.checkInCashier}</div>
                                                                {stay.guestPayments.length > 0 && (
                                                                    stayExpanded
                                                                        ? <ChevronDown size={12} className="text-indigo-500 shrink-0"/>
                                                                        : <ChevronRight size={12} className="text-slate-300 shrink-0"/>
                                                                )}
                                                            </div>
                                                            {/* Payments */}
                                                            {stayExpanded && stay.guestPayments.length > 0 && (
                                                                <div className="px-16 py-2 space-y-1 bg-white/50">
                                                                    {stay.guestPayments.map((p, idx) => {
                                                                        const shiftLabel = p.shiftStart
                                                                            ? `${new Date(p.shiftStart).toLocaleTimeString('ru', { hour:'2-digit', minute:'2-digit' })}–${p.shiftEnd ? new Date(p.shiftEnd).toLocaleTimeString('ru', { hour:'2-digit', minute:'2-digit' }) : '...'}`
                                                                            : null;
                                                                        return (
                                                                            <div key={p.id || idx}
                                                                                className="flex flex-wrap items-center gap-2 bg-white border border-slate-100 rounded-xl px-3 py-1.5 text-xs">
                                                                                <MethodChip method={p.method} amount={p.amount} t={t}/>
                                                                                <span className="font-bold text-slate-700">{p.cashierName}</span>
                                                                                {shiftLabel && <span className="text-slate-400">{t('shiftLower')} {shiftLabel}</span>}
                                                                                <span className="text-slate-400 ml-auto">
                                                                                    {new Date(p.date).toLocaleDateString('ru', { day:'numeric', month:'short' })}
                                                                                    {' '}{new Date(p.date).toLocaleTimeString('ru', { hour:'2-digit', minute:'2-digit' })}
                                                                                </span>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        {filtered.length > pageSize && (
                            <div className="py-4 text-center border-t border-slate-100">
                                <button onClick={() => setPageSize(p => p + 50)}
                                    className="flex items-center gap-2 mx-auto px-5 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors">
                                    <ChevronDown size={15}/> {t('showMore')} ({(filtered.length - pageSize).toLocaleString()} {t('guestsCount')})
                                </button>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

// Перерисовка — только когда поменялись данные экрана (см. UI/stableView.jsx)
export default stableView(GuestHistoryView);
