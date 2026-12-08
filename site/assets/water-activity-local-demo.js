/* Localhost-only synthetic fixture & adapter for the Water Data Activity tab (mock preview only). */
(function (global) {
  'use strict';

  const BKK_OFFSET_MS = 7 * 3600 * 1000;
  const DAY_MS = 24 * 3600 * 1000;
  const PAGE_SIZE = 20;

  const FIELD_LABELS_TH = Object.freeze({
    type: 'ประเภทแหล่งน้ำ',
    tambon: 'ตำบล',
    moo: 'หมู่ที่',
    village: 'หมู่บ้าน',
    name: 'ชื่อแหล่งน้ำ',
    problem: 'สภาพปัญหา',
    structureStatus: 'สถานะโครงสร้าง',
    localAuthority: 'อปท. รับผิดชอบ',
    status: 'สถานะตรวจรับ',
    width: 'ความกว้าง (ม.)',
    length: 'ความยาว (ม.)',
    depth: 'ความลึก (ม.)',
    depthnet: 'ความลึกน้ำคงเหลือ (ม.)',
    volume: 'ปริมาตร (ลบ.ม.)',
  });

  function isLocalDemoHost(loc) {
    if (!loc || loc.protocol === 'file:') return false;
    const host = String(loc.hostname || '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1';
  }

  function resolveRouteScope(loc) {
    if (!loc || loc.protocol === 'file:') return null;
    const pathname = String(loc.pathname || '/');
    const protocol = String(loc.protocol || 'http:');

    if (/^\/district(?:\/|$)/.test(pathname)) {
      const dr = global.DistrictRoutes;
      const res = dr && typeof dr.resolve === 'function' ? dr.resolve(pathname, protocol) : null;
      if (!res || res.kind !== 'district') return null;
      return {
        type: 'district',
        slug: res.slug,
        name: 'อำเภอ' + res.district,
        district: res.district,
        authority: null,
      };
    }

    if (/^\/authority(?:\/|$)/.test(pathname)) {
      const ar = global.AuthorityRoutes;
      const res = ar && typeof ar.resolve === 'function' ? ar.resolve(pathname, protocol) : null;
      if (!res || res.kind !== 'authority') return null;
      return {
        type: 'authority',
        slug: res.slug,
        name: res.authority,
        district: null,
        authority: res.authority,
      };
    }

    if (pathname === '/' || pathname === '/index.html') {
      return {
        type: 'province',
        slug: 'phayao',
        name: 'ภาพรวมจังหวัดพะเยา',
        district: null,
        authority: null,
      };
    }

    return null;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function bkkPartsFromUtcMs(utcMs) {
    const d = new Date(utcMs + BKK_OFFSET_MS);
    return {
      y: d.getUTCFullYear(),
      m: d.getUTCMonth() + 1,
      d: d.getUTCDate(),
      hh: d.getUTCHours(),
      mm: d.getUTCMinutes(),
      ss: d.getUTCSeconds(),
      dow: d.getUTCDay(),
    };
  }

  function bkkMidnightUtcMs(y, m, d) {
    return Date.UTC(y, m - 1, d, 0, 0, 0) - BKK_OFFSET_MS;
  }

  function formatBkkIso(utcMs) {
    const p = bkkPartsFromUtcMs(utcMs);
    return `${p.y}-${pad2(p.m)}-${pad2(p.d)}T${pad2(p.hh)}:${pad2(p.mm)}:${pad2(p.ss)}+07:00`;
  }

  function formatBkkDate(y, m, d) {
    return `${y}-${pad2(m)}-${pad2(d)}`;
  }

  function addMonths(y, m, delta) {
    const total = (y * 12 + (m - 1)) + delta;
    const ny = Math.floor(total / 12);
    const nm = ((total % 12) + 12) % 12 + 1;
    return { y: ny, m: nm };
  }

  function parseAnchorDate(anchorStr, nowUtcMs) {
    if (!anchorStr) {
      const p = bkkPartsFromUtcMs(nowUtcMs);
      return { y: p.y, m: p.m, d: p.d, date: formatBkkDate(p.y, p.m, p.d) };
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(anchorStr).trim());
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const probe = new Date(Date.UTC(y, mo - 1, d));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() + 1 !== mo || probe.getUTCDate() !== d) {
      return null;
    }
    return { y, m: mo, d, date: `${m[1]}-${m[2]}-${m[3]}` };
  }

  function computePeriodRanges(period, anchorDate, nowUtcMs) {
    let startMs;
    let endMs;
    let prevStartMs;
    let prevFullEndMs;
    let buckets;

    if (period === 'day') {
      startMs = bkkMidnightUtcMs(anchorDate.y, anchorDate.m, anchorDate.d);
      endMs = startMs + DAY_MS;
      prevStartMs = startMs - DAY_MS;
      prevFullEndMs = startMs;
      buckets = Array.from({ length: 24 }, (_, h) => pad2(h));
    } else if (period === 'week') {
      const anchorMid = bkkMidnightUtcMs(anchorDate.y, anchorDate.m, anchorDate.d);
      const dow = bkkPartsFromUtcMs(anchorMid).dow;
      const daysFromMon = (dow + 6) % 7;
      startMs = anchorMid - daysFromMon * DAY_MS;
      endMs = startMs + 7 * DAY_MS;
      prevStartMs = startMs - 7 * DAY_MS;
      prevFullEndMs = startMs;
      buckets = Array.from({ length: 7 }, (_, i) => {
        const p = bkkPartsFromUtcMs(startMs + i * DAY_MS);
        return formatBkkDate(p.y, p.m, p.d);
      });
    } else if (period === 'year') {
      startMs = bkkMidnightUtcMs(anchorDate.y, 1, 1);
      endMs = bkkMidnightUtcMs(anchorDate.y + 1, 1, 1);
      prevStartMs = bkkMidnightUtcMs(anchorDate.y - 1, 1, 1);
      prevFullEndMs = startMs;
      buckets = Array.from({ length: 12 }, (_, i) => `${anchorDate.y}-${pad2(i + 1)}`);
    } else {
      startMs = bkkMidnightUtcMs(anchorDate.y, anchorDate.m, 1);
      const next = addMonths(anchorDate.y, anchorDate.m, 1);
      endMs = bkkMidnightUtcMs(next.y, next.m, 1);
      const prev = addMonths(anchorDate.y, anchorDate.m, -1);
      prevStartMs = bkkMidnightUtcMs(prev.y, prev.m, 1);
      prevFullEndMs = startMs;
      const daysInMonth = Math.round((endMs - startMs) / DAY_MS);
      buckets = Array.from({ length: daysInMonth }, (_, i) => formatBkkDate(anchorDate.y, anchorDate.m, i + 1));
    }

    const isOngoing = nowUtcMs >= startMs && nowUtcMs < endMs;
    const prevCompareEndMs = isOngoing
      ? Math.min(prevStartMs + (nowUtcMs - startMs), prevFullEndMs)
      : prevFullEndMs;

    return {
      period,
      anchor: anchorDate.date,
      buckets,
      range: { start: formatBkkIso(startMs), end: formatBkkIso(endMs), startMs, endMs },
      previousRange: { start: formatBkkIso(prevStartMs), end: formatBkkIso(prevCompareEndMs), startMs: prevStartMs, endMs: prevCompareEndMs },
    };
  }

  function bucketForOccurredAt(iso, period) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return null;
    const p = bkkPartsFromUtcMs(ms);
    if (period === 'day') return pad2(p.hh);
    if (period === 'year') return `${p.y}-${pad2(p.m)}`;
    return formatBkkDate(p.y, p.m, p.d);
  }

  function buildDemoDataset(nowDate) {
    const nowMs = nowDate.getTime();
    const pNow = bkkPartsFromUtcMs(nowMs);
    const curMonthStart = bkkMidnightUtcMs(pNow.y, pNow.m, 1);
    const prevYm = addMonths(pNow.y, pNow.m, -1);
    const prevMonthStart = bkkMidnightUtcMs(prevYm.y, prevYm.m, 1);
    const curElapsed = Math.max(nowMs - curMonthStart, 6 * 60 * 1000);

    // Place events deterministically inside current month (<= nowMs) and early previous month
    const curAt = (frac) => formatBkkIso(curMonthStart + Math.floor(curElapsed * frac));
    const recentAt = (minsAgo) => formatBkkIso(Math.max(curMonthStart + 60000, nowMs - minsAgo * 60000));
    const prevAt = (hoursAfterStart) => formatBkkIso(prevMonthStart + hoursAfterStart * 3600 * 1000);

    const events = [
      // อ.เมืองพะเยา / ทต.แม่กา (เดือนนี้ + เดือนก่อน)
      {
        eventId: 'demo-create-1001',
        kind: 'create',
        occurredAt: recentAt(90),
        sourceId: '1001',
        sourceInstanceKey: '1001@' + recentAt(90),
        name: 'ฝายจำลองแม่กาเหนือ',
        area: { tambon: 'แม่กา', moo: 1, localAuthority: 'ทต.แม่กา' },
        waterType: 'ฝาย',
        changes: [],
        countable: true,
        deleteReason: null,
      },
      {
        eventId: 'demo-update-1001',
        kind: 'update',
        occurredAt: recentAt(35),
        sourceId: '1001',
        sourceInstanceKey: '1001@' + recentAt(90),
        name: 'ฝายจำลองแม่กาเหนือ',
        area: { tambon: 'แม่กา', moo: 1, localAuthority: 'ทต.แม่กา' },
        waterType: 'ฝาย',
        changes: [
          { field: 'status', label: 'สถานะตรวจรับ', oldValue: 'รอตรวจ', newValue: 'ใช้งานได้', redacted: false },
          { field: 'depth', label: 'ความลึก (ม.)', oldValue: 2.5, newValue: 3.2, redacted: false },
        ],
        countable: true,
        deleteReason: null,
      },
      {
        eventId: 'demo-update-1001-b',
        kind: 'update',
        occurredAt: recentAt(20),
        sourceId: '1001',
        sourceInstanceKey: '1001@' + recentAt(90),
        name: 'ฝายจำลองแม่กาเหนือ',
        area: { tambon: 'แม่กา', moo: 1, localAuthority: 'ทต.แม่กา' },
        waterType: 'ฝาย',
        changes: [
          { field: 'problem', label: 'สภาพปัญหา', oldValue: 'ตื้นเขิน', newValue: 'ปกติ', redacted: false },
        ],
        countable: true,
        deleteReason: null,
      },
      {
        eventId: 'demo-delete-1002',
        kind: 'delete',
        occurredAt: curAt(0.45),
        sourceId: '1002',
        sourceInstanceKey: '1002@' + prevAt(2),
        name: 'สระจำลองห้วยเคียน',
        area: { tambon: 'แม่กา', moo: 3, localAuthority: 'ทต.แม่กา' },
        waterType: 'สระน้ำ/บ่อน้ำ(มนุษย์สร้าง)',
        changes: [],
        countable: true,
        deleteReason: { kind: 'reason', label: 'ข้อมูลซ้ำซ้อน' },
      },
      {
        eventId: 'demo-create-1003-prev',
        kind: 'create',
        occurredAt: prevAt(1),
        sourceId: '1003',
        sourceInstanceKey: '1003@' + prevAt(1),
        name: 'บ่อน้ำตื้นจำลองแม่กา (เดือนก่อน)',
        area: { tambon: 'แม่กา', moo: 2, localAuthority: 'ทต.แม่กา' },
        waterType: 'บ่อน้ำตื้น/บ่อตอก/บ่อวง',
        changes: [],
        countable: true,
        deleteReason: null,
      },
      {
        eventId: 'demo-delete-1004-prev',
        kind: 'delete',
        occurredAt: prevAt(3),
        sourceId: '1004',
        sourceInstanceKey: '1004@' + prevAt(1),
        name: 'คลองส่งน้ำจำลอง (เดือนก่อน)',
        area: { tambon: 'แม่กา', moo: 1, localAuthority: 'ทต.แม่กา' },
        waterType: 'ห้วย/คลอง',
        changes: [],
        countable: true,
        deleteReason: { kind: 'reason', label: 'รื้อถอน/ไม่มีอยู่จริง' },
      },

      // อ.เมืองพะเยา / อบต.แม่นาเรือ
      {
        eventId: 'demo-create-1005',
        kind: 'create',
        occurredAt: curAt(0.3),
        sourceId: '1005',
        sourceInstanceKey: '1005@' + curAt(0.3),
        name: 'ฝายจำลองแม่นาเรือ',
        area: { tambon: 'แม่นาเรือ', moo: 2, localAuthority: 'อบต.แม่นาเรือ' },
        waterType: 'ฝาย',
        changes: [],
        countable: true,
        deleteReason: null,
      },
      {
        eventId: 'demo-delete-1006',
        kind: 'delete',
        occurredAt: recentAt(20),
        sourceId: '1006',
        sourceInstanceKey: '1006@' + prevAt(4),
        name: 'บ่อบาดาลจำลองแม่นาเรือ',
        area: { tambon: 'แม่นาเรือ', moo: 2, localAuthority: 'อบต.แม่นาเรือ' },
        waterType: 'บ่อบาดาล',
        changes: [],
        countable: true,
        deleteReason: { kind: 'source', label: 'ลบโดยเจ้าหน้าที่' },
      },

      // อ.แม่ใจ — ตำบลเดียวกัน ('แม่ใจ') แต่แยก อปท. ตามหมู่ที่ (ม.2 = ทต.แม่ใจ, ม.6 = ทต.รวมใจพัฒนา)
      {
        eventId: 'demo-create-1010',
        kind: 'create',
        occurredAt: recentAt(75),
        sourceId: '1010',
        sourceInstanceKey: '1010@' + recentAt(75),
        name: 'สระจำลองแม่ใจ ม.2',
        area: { tambon: 'แม่ใจ', moo: 2, localAuthority: null },
        waterType: 'สระน้ำ/บ่อน้ำ(มนุษย์สร้าง)',
        changes: [],
        countable: true,
        deleteReason: null,
      },
      {
        eventId: 'demo-update-1010',
        kind: 'update',
        occurredAt: recentAt(25),
        sourceId: '1010',
        sourceInstanceKey: '1010@' + recentAt(75),
        name: 'สระจำลองแม่ใจ ม.2',
        area: { tambon: 'แม่ใจ', moo: 2, localAuthority: null },
        waterType: 'สระน้ำ/บ่อน้ำ(มนุษย์สร้าง)',
        changes: [
          { field: 'structureStatus', label: 'สถานะโครงสร้าง', oldValue: 'โครงสร้างเดิม', newValue: 'โครงสร้างชำรุด/ซ่อมแซม', redacted: false },
        ],
        countable: true,
        deleteReason: null,
      },
      {
        eventId: 'demo-create-1011',
        kind: 'create',
        occurredAt: curAt(0.55),
        sourceId: '1011',
        sourceInstanceKey: '1011@' + curAt(0.55),
        name: 'ฝายจำลองแม่ใจ ม.6',
        area: { tambon: 'แม่ใจ', moo: 6, localAuthority: null },
        waterType: 'ฝาย',
        changes: [],
        countable: true,
        deleteReason: null,
      },
      {
        eventId: 'demo-delete-1011-prev',
        kind: 'delete',
        occurredAt: prevAt(2),
        sourceId: '1012',
        sourceInstanceKey: '1012@' + prevAt(1),
        name: 'บ่อจำลองแม่ใจ ม.6 (เดือนก่อน)',
        area: { tambon: 'แม่ใจ', moo: 6, localAuthority: null },
        waterType: 'บ่อน้ำตื้น/บ่อตอก/บ่อวง',
        changes: [],
        countable: true,
        deleteReason: { kind: 'reason', label: 'แหล่งน้ำถูกยุบ/ถมพื้นที่' },
      },

      // อ.ดอกคำใต้ / ทม.ดอกคำใต้
      {
        eventId: 'demo-create-1013',
        kind: 'create',
        occurredAt: curAt(0.25),
        sourceId: '1013',
        sourceInstanceKey: '1013@' + curAt(0.25),
        name: 'อ่างจำลองดอนศรีชุม ม.5',
        area: { tambon: 'ดอนศรีชุม', moo: 5, localAuthority: null },
        waterType: 'อ่างเก็บน้ำ',
        changes: [],
        countable: true,
        deleteReason: null,
      },
    ];

    events.sort((a, b) => (a.occurredAt !== b.occurredAt ? (a.occurredAt > b.occurredAt ? -1 : 1) : a.eventId.localeCompare(b.eventId)));

    const pending = [
      {
        requestId: 'DEMO-PR-MK-1',
        sourceId: '1001',
        sourceInstanceKey: '1001@' + recentAt(90),
        requestedAt: recentAt(15),
        name: 'ฝายจำลองแม่กาเหนือ',
        area: { tambon: 'แม่กา', moo: 1, localAuthority: 'ทต.แม่กา' },
        waterType: 'ฝาย',
        deleteReason: { kind: 'unspecified', label: 'ไม่ระบุเหตุผล' },
        status: 'pending',
      },
      {
        requestId: 'DEMO-PR-MNR-1',
        sourceId: '1005',
        sourceInstanceKey: '1005@' + curAt(0.3),
        requestedAt: curAt(0.6),
        name: 'ฝายจำลองแม่นาเรือ',
        area: { tambon: 'แม่นาเรือ', moo: 2, localAuthority: 'อบต.แม่นาเรือ' },
        waterType: 'ฝาย',
        deleteReason: { kind: 'reason', label: 'บันทึกผิดพื้นที่/ผิดประเภท' },
        status: 'pending',
      },
      {
        requestId: 'DEMO-PR-MC-1',
        sourceId: '1010',
        sourceInstanceKey: '1010@' + recentAt(75),
        requestedAt: recentAt(10),
        name: 'สระจำลองแม่ใจ ม.2',
        area: { tambon: 'แม่ใจ', moo: 2, localAuthority: null },
        waterType: 'สระน้ำ/บ่อน้ำ(มนุษย์สร้าง)',
        deleteReason: { kind: 'reason', label: 'ข้อมูลซ้ำซ้อน' },
        status: 'pending',
      },
      {
        requestId: 'DEMO-PR-RC-1',
        sourceId: '1011',
        sourceInstanceKey: '1011@' + curAt(0.55),
        requestedAt: curAt(0.7),
        name: 'ฝายจำลองแม่ใจ ม.6',
        area: { tambon: 'แม่ใจ', moo: 6, localAuthority: null },
        waterType: 'ฝาย',
        deleteReason: { kind: 'reason', label: 'ทดสอบระบบ' },
        status: 'pending',
      },
    ];

    return {
      generatedAt: formatBkkIso(nowMs),
      coverage: {
        create: { complete: true, from: prevAt(0) },
        update: { complete: true, from: prevAt(0), hasLegacyUngrouped: false },
        delete: { complete: true, from: prevAt(0) },
        updatedSources: { complete: true, unresolvedCount: 0 },
        missingSheets: [],
      },
      events,
      pending,
    };
  }

  function recordInRouteScope(area, routeScope, areaRules) {
    if (!areaRules || !routeScope) return false;
    if (routeScope.type === 'province') return true;
    const rec = { tambon: area?.tambon || null, moo: area?.moo ?? null, localAuthority: area?.localAuthority || null };
    if (routeScope.type === 'district') {
      return areaRules.recordMatchesDistrict(rec, routeScope.district);
    }
    return areaRules.recordMatchesAuthority(rec, routeScope.authority);
  }

  function parseMooFilter(raw) {
    const text = raw === null || raw === undefined ? '' : String(raw).trim();
    if (!text) return { ok: true, value: null };
    if (!/^\d+$/.test(text)) return { ok: false, value: null };
    const n = Number(text);
    if (!Number.isSafeInteger(n) || n <= 0) return { ok: false, value: null };
    return { ok: true, value: n };
  }

  function recordMatchesFilters(item, filters, areaRules) {
    const a = item.area || {};
    const rec = { tambon: a.tambon || null, moo: a.moo ?? null, localAuthority: a.localAuthority || null };
    if (filters.district && !areaRules.recordMatchesDistrict(rec, filters.district)) return false;
    if (filters.authority && !areaRules.recordMatchesAuthority(rec, filters.authority)) return false;
    if (filters.tambon) {
      const recTambon = areaRules.canonicalTambon(a.tambon || '');
      const wantTambon = areaRules.canonicalTambon(filters.tambon);
      if (!recTambon || recTambon !== wantTambon) return false;
    }
    if (filters.moo !== null && filters.moo !== undefined) {
      const recTambon = areaRules.canonicalTambon(a.tambon || '');
      const wantTambon = areaRules.canonicalTambon(filters.mooTambon || '');
      const recMoo = areaRules.normalizeMoo(a.moo);
      if (!recTambon || !wantTambon || recTambon !== wantTambon) return false;
      if (recMoo === null || recMoo !== filters.moo) return false;
    }
    if (filters.waterType && (item.waterType || 'ไม่ระบุ') !== filters.waterType) return false;
    return true;
  }

  function areaDisplayLabel(area, routeScope, areaRules) {
    const a = area || {};
    const rec = { tambon: a.tambon || null, moo: a.moo ?? null, localAuthority: a.localAuthority || null };
    if (routeScope.type === 'authority') {
      return a.tambon ? `ต.${a.tambon}` : 'ไม่ระบุพื้นที่';
    }
    if (routeScope.type === 'district') {
      const resolved = areaRules.resolveAuthority(rec);
      if (resolved && resolved.authority) return resolved.authority;
      return a.tambon ? `ต.${a.tambon}` : 'ไม่ระบุพื้นที่';
    }
    const dist = a.tambon ? areaRules.districtForTambon(a.tambon) : null;
    if (dist) return `อำเภอ${dist}`;
    const resolved = areaRules.resolveAuthority(rec);
    return resolved && resolved.authority ? resolved.authority : 'ไม่ระบุพื้นที่';
  }

  function queryDemoActivity(routeScope, params = {}, nowDate = new Date()) {
    const areaRules = global.AreaResponsibility;
    if (!areaRules || !routeScope) {
      return { error: true, status: 400, message: 'ไม่พบขอบเขตพื้นที่ของหน้านี้' };
    }

    const period = ['day', 'week', 'month', 'year'].includes(params.period) ? params.period : 'month';
    const nowUtcMs = nowDate.getTime();
    const anchorDate = parseAnchorDate(params.anchor, nowUtcMs);
    if (!anchorDate) {
      return { error: true, status: 400, message: 'รูปแบบวันที่ไม่ถูกต้อง' };
    }

    const parsedMoo = parseMooFilter(params.moo);
    if (!parsedMoo.ok) {
      return { error: true, status: 400, code: 'invalid_moo', message: 'หมายเลขหมู่ที่ต้องเป็นจำนวนเต็มบวก' };
    }
    const authTambons = routeScope.type === 'authority' ? (areaRules.tambonsForAuthority(routeScope.authority) || []) : null;
    const isSingleTambonAuth = Boolean(authTambons && authTambons.length === 1);
    const rawTambon = params.tambon != null ? String(params.tambon).trim() : '';
    const normTambon = rawTambon ? areaRules.canonicalTambon(rawTambon) : '';
    if (routeScope.type === 'authority' && normTambon && !authTambons.includes(normTambon)) {
      return { error: true, status: 400, code: 'invalid_filter', message: 'ตำบลที่เลือกไม่อยู่ในขอบเขต อปท. นี้' };
    }
    let mooTambon = '';
    if (parsedMoo.value !== null) {
      if (isSingleTambonAuth) {
        mooTambon = authTambons[0];
      } else {
        if (!normTambon || !areaRules.districtForTambon(normTambon)) {
          return { error: true, status: 400, code: 'invalid_filter', message: 'กรุณาเลือกตำบลก่อนกรองหมู่ที่' };
        }
        if (routeScope.type === 'district' && areaRules.districtForTambon(normTambon) !== routeScope.district) {
          return { error: true, status: 400, code: 'invalid_filter', message: 'ตำบลที่เลือกไม่อยู่ในอำเภอนี้' };
        }
        mooTambon = normTambon;
      }
    }

    const filters = {
      district: params.district || '',
      authority: params.authority || '',
      tambon: normTambon,
      moo: parsedMoo.value,
      mooTambon,
      waterType: params.waterType || '',
    };
    const kindFilter = ['create', 'update', 'delete'].includes(params.kind) ? params.kind : '';
    const bucketFilter = params.bucket || '';
    const fieldFilter = params.field || '';
    const eventView = String(params.eventView || '').trim() || 'flat';
    if (eventView !== 'flat' && eventView !== 'grouped') {
      return { error: true, status: 400, code: 'invalid_event_view', message: 'รูปแบบการแสดงรายการไม่ถูกต้อง' };
    }
    const offset = /^\d+$/.test(String(params.cursor || '0')) ? Number(params.cursor || 0) : 0;

    const snapshot = buildDemoDataset(nowDate);
    const periods = computePeriodRanges(period, anchorDate, nowUtcMs);
    const curStartMs = periods.range.startMs;
    const curEndMs = periods.range.endMs;
    const prevStartMs = periods.previousRange.startMs;
    const prevEndMs = periods.previousRange.endMs;

    // Enforce routeScope unconditionally regardless of query params
    const scopedEvents = snapshot.events.filter((ev) => recordInRouteScope(ev.area, routeScope, areaRules));
    const scopedPendingInScope = snapshot.pending.filter((p) => recordInRouteScope(p.area, routeScope, areaRules));
    const scopedPending = scopedPendingInScope.filter((p) => recordMatchesFilters(p, filters, areaRules));

    const distOpts = new Set();
    const authOpts = new Set();
    const tambonOpts = new Set();
    const mooOpts = new Set();
    const typeOpts = new Set();
    const mooOptionTambon = isSingleTambonAuth ? authTambons[0] : (normTambon || '');
    const collectDemoOpts = (item, eventsOnly) => {
      const a = item.area || {};
      const itemTambon = a.tambon ? areaRules.canonicalTambon(a.tambon) : '';
      const rec = { tambon: a.tambon || null, moo: a.moo ?? null, localAuthority: a.localAuthority || null };
      if (eventsOnly) {
        if (a.tambon) {
          tambonOpts.add(itemTambon);
          const d = areaRules.districtForTambon(a.tambon);
          if (d) distOpts.add(d);
        }
        const resAuth = areaRules.resolveAuthority(rec);
        if (resAuth && resAuth.authority) authOpts.add(resAuth.authority);
        if (item.waterType) typeOpts.add(item.waterType);
      }
      if (mooOptionTambon && itemTambon === mooOptionTambon) {
        const matchesParentArea =
          (!filters.district || areaRules.recordMatchesDistrict(rec, filters.district)) &&
          (!filters.authority || areaRules.recordMatchesAuthority(rec, filters.authority));
        if (matchesParentArea) {
          const m = areaRules.normalizeMoo(a.moo);
          if (m !== null) mooOpts.add(m);
        }
      }
    };
    scopedEvents.forEach((ev) => collectDemoOpts(ev, true));
    scopedPendingInScope.forEach((p) => collectDemoOpts(p, false));
    if (routeScope.type === 'authority') {
      tambonOpts.clear();
      authTambons.forEach((t) => tambonOpts.add(t));
    }

    const filteredEvents = scopedEvents.filter((ev) => recordMatchesFilters(ev, filters, areaRules));
    const curEvents = [];
    const prevEvents = [];
    filteredEvents.forEach((ev) => {
      const ms = Date.parse(ev.occurredAt);
      if (ms >= curStartMs && ms < curEndMs) curEvents.push(ev);
      else if (ms >= prevStartMs && ms < prevEndMs) prevEvents.push(ev);
    });

    const curCreate = curEvents.filter((e) => e.kind === 'create');
    const prevCreate = prevEvents.filter((e) => e.kind === 'create');
    const curDelete = curEvents.filter((e) => e.kind === 'delete');
    const prevDelete = prevEvents.filter((e) => e.kind === 'delete');
    const curUpdate = curEvents.filter((e) => e.kind === 'update' && e.countable);
    const prevUpdate = prevEvents.filter((e) => e.kind === 'update' && e.countable);

    const distinctSources = new Set(
      curEvents.filter((e) => e.kind === 'update').map((e) => e.sourceInstanceKey || e.sourceId),
    );

    const trendMap = new Map(periods.buckets.map((b) => [b, { bucket: b, created: 0, updated: 0, deleted: 0 }]));
    curEvents.forEach((ev) => {
      const b = bucketForOccurredAt(ev.occurredAt, period);
      const slot = b && trendMap.get(b);
      if (!slot) return;
      if (ev.kind === 'create') slot.created += 1;
      else if (ev.kind === 'update') slot.updated += 1;
      else if (ev.kind === 'delete') slot.deleted += 1;
    });

    const areaMap = new Map();
    const typeMap = new Map();
    const fieldMap = new Map();
    function bump(map, key) {
      if (!map.has(key)) map.set(key, { label: key, created: 0, updated: 0, deleted: 0, total: 0 });
      return map.get(key);
    }
    curEvents.forEach((ev) => {
      if (ev.kind === 'update') {
        (ev.changes || []).forEach((c) => {
          const fk = c.field || 'unknown';
          if (!fieldMap.has(fk)) fieldMap.set(fk, { field: fk, label: c.label || FIELD_LABELS_TH[fk] || fk, count: 0 });
          fieldMap.get(fk).count += 1;
        });
      }
      const ag = bump(areaMap, areaDisplayLabel(ev.area, routeScope, areaRules));
      const tg = bump(typeMap, ev.waterType || 'ไม่ระบุ');
      const prop = ev.kind === 'create' ? 'created' : ev.kind === 'update' ? 'updated' : 'deleted';
      ag[prop] += 1;
      ag.total += 1;
      tg[prop] += 1;
      tg.total += 1;
    });

    const drillEvents = curEvents.filter((ev) => {
      if (kindFilter && ev.kind !== kindFilter) return false;
      if (bucketFilter && bucketForOccurredAt(ev.occurredAt, period) !== bucketFilter) return false;
      if (fieldFilter && !(ev.changes || []).some((c) => c.field === fieldFilter)) return false;
      return true;
    });
    let eventsObj;
    if (eventView === 'grouped') {
      const ltByKey = new Map();
      const ltById = new Map();
      snapshot.events.forEach((ev) => {
        if (!ev || ev.kind !== 'create') return;
        const sid = ev.sourceId != null ? String(ev.sourceId).trim() : '';
        const key = typeof ev.sourceInstanceKey === 'string' ? ev.sourceInstanceKey.trim() : '';
        const cMs = Date.parse(ev.occurredAt);
        if (!sid || !key || !Number.isFinite(cMs) || key !== `${sid}@${ev.occurredAt}` || ltByKey.has(key)) return;
        const lt = { key, sourceId: sid, createdMs: cMs, deletedMs: null };
        ltByKey.set(key, lt);
        if (!ltById.has(sid)) ltById.set(sid, []);
        ltById.get(sid).push(lt);
      });
      snapshot.events.forEach((ev) => {
        if (!ev || ev.kind !== 'delete') return;
        const key = typeof ev.sourceInstanceKey === 'string' ? ev.sourceInstanceKey.trim() : '';
        const dMs = Date.parse(ev.occurredAt);
        const lt = key && Number.isFinite(dMs) ? ltByKey.get(key) : null;
        if (lt && (lt.deletedMs === null || dMs > lt.deletedMs)) lt.deletedMs = dMs;
      });
      const verifiedKey = (ev) => {
        if (!ev || ev.kind !== 'update' || typeof ev.sourceInstanceKey !== 'string') return null;
        const key = ev.sourceInstanceKey.trim();
        const sid = ev.sourceId != null ? String(ev.sourceId).trim() : '';
        const occMs = Date.parse(ev.occurredAt);
        if (!key || !sid || !Number.isFinite(occMs)) return null;
        const lt = ltByKey.get(key);
        if (!lt || lt.sourceId !== sid || occMs < lt.createdMs || (lt.deletedMs !== null && occMs > lt.deletedMs)) return null;
        const list = ltById.get(sid) || [];
        let matches = 0;
        for (let i = 0; i < list.length; i += 1) {
          if (occMs >= list[i].createdMs && (list[i].deletedMs === null || occMs <= list[i].deletedMs)) {
            matches += 1;
            if (matches > 1) return null;
          }
        }
        return matches === 1 ? key : null;
      };
      const sorted = drillEvents.slice().sort((a, b) => (a.occurredAt !== b.occurredAt ? (a.occurredAt > b.occurredAt ? -1 : 1) : String(a.eventId || '').localeCompare(String(b.eventId || ''))));
      const updatesByKey = new Map();
      sorted.forEach((ev) => {
        const key = verifiedKey(ev);
        if (!key) return;
        if (!updatesByKey.has(key)) updatesByKey.set(key, []);
        updatesByKey.get(key).push(ev);
      });
      const emitted = new Set();
      const groupedRows = [];
      sorted.forEach((ev) => {
        const key = verifiedKey(ev);
        if (!key) {
          groupedRows.push(ev);
          return;
        }
        if (emitted.has(key)) return;
        emitted.add(key);
        const members = updatesByKey.get(key);
        groupedRows.push(members.length > 1 ? { ...members[0], updates: members.slice() } : members[0]);
      });
      const pageItems = groupedRows.slice(offset, offset + PAGE_SIZE);
      const nextCursor = offset + pageItems.length < groupedRows.length ? String(offset + pageItems.length) : null;
      eventsObj = { total: groupedRows.length, eventTotal: drillEvents.length, pageSize: PAGE_SIZE, cursor: String(offset), nextCursor, items: pageItems };
    } else {
      const pageItems = drillEvents.slice(offset, offset + PAGE_SIZE);
      const nextCursor = offset + pageItems.length < drillEvents.length ? String(offset + pageItems.length) : null;
      eventsObj = { total: drillEvents.length, pageSize: PAGE_SIZE, cursor: String(offset), nextCursor, items: pageItems };
    }

    return {
      scope: { type: routeScope.type, slug: routeScope.slug, name: routeScope.name },
      range: { start: periods.range.start, end: periods.range.end, period: periods.period, anchor: periods.anchor },
      previousRange: { start: periods.previousRange.start, end: periods.previousRange.end },
      updatedAt: snapshot.generatedAt,
      coverage: snapshot.coverage,
      totals: {
        created: { count: curCreate.length, delta: curCreate.length - prevCreate.length, complete: true },
        updated: { count: curUpdate.length, delta: curUpdate.length - prevUpdate.length, complete: true, uncountedFieldChanges: 0 },
        updatedSources: { count: distinctSources.size, complete: true },
        deleted: { count: curDelete.length, delta: curDelete.length - prevDelete.length, complete: true },
      },
      trend: Array.from(trendMap.values()),
      byArea: Array.from(areaMap.values()).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'th')),
      byType: Array.from(typeMap.values()).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'th')),
      byField: Array.from(fieldMap.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th')),
      events: eventsObj,
      pending: { total: scopedPending.length, items: scopedPending },
      filters: {
        districts: Array.from(distOpts).sort((a, b) => a.localeCompare(b, 'th')),
        authorities: Array.from(authOpts).sort((a, b) => a.localeCompare(b, 'th')),
        tambons: Array.from(tambonOpts).sort((a, b) => a.localeCompare(b, 'th')),
        moos: Array.from(mooOpts).sort((a, b) => a - b),
        waterTypes: Array.from(typeOpts).sort((a, b) => a.localeCompare(b, 'th')),
      },
    };
  }

  function isValidIsoDateStr(value) {
    if (typeof value !== 'string') return false;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (!m) return false;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const probe = new Date(Date.UTC(y, mo - 1, d));
    return probe.getUTCFullYear() === y && (probe.getUTCMonth() + 1) === mo && probe.getUTCDate() === d;
  }

  function isNonNegativeInt(value) {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0;
  }

  function getRegisteredDistrictSet() {
    const out = new Set();
    const dr = global.DistrictRoutes;
    if (dr && Array.isArray(dr.entries) && dr.entries.length) {
      dr.entries.forEach((e) => {
        if (e && typeof e.district === 'string' && e.district.trim()) out.add(e.district.trim());
      });
    }
    const ar = global.AreaResponsibility;
    if (!out.size && ar && Array.isArray(ar.DISTRICT_ORDER)) {
      ar.DISTRICT_ORDER.forEach((d) => {
        if (typeof d === 'string' && d.trim()) out.add(d.trim());
      });
    }
    return out;
  }

  function validateOfflineSummary(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'ไฟล์ JSON ต้องเป็น object' };
    }
    if (raw.schemaVersion !== 1 || raw.kind !== 'water-activity-local-summary') {
      return { ok: false, error: 'รูปแบบหรือเวอร์ชันไฟล์สรุปไม่ตรงสัญญา (schemaVersion/kind)' };
    }
    if (raw.timezone !== 'Asia/Bangkok') {
      return { ok: false, error: 'timezone ต้องเป็น Asia/Bangkok' };
    }
    if (raw.dataCompleteness !== 'observed-only' || raw.detailsIncluded !== false ||
        raw.editOperationIdAvailable !== false || raw.granularity !== 'day-district') {
      return { ok: false, error: 'metadata ความครบถ้วนหรือระดับรายละเอียดของไฟล์ไม่ตรงสัญญา' };
    }
    if (!isValidIsoDateStr(raw.checkedOn) || !isValidIsoDateStr(raw.fromDate) || !isValidIsoDateStr(raw.toDateExclusive)) {
      return { ok: false, error: 'วันที่ checkedOn, fromDate หรือ toDateExclusive ไม่ถูกต้อง' };
    }
    if (raw.fromDate >= raw.toDateExclusive) {
      return { ok: false, error: 'ช่วงวันที่ในไฟล์ไม่ถูกต้อง (fromDate ต้องน้อยกว่า toDateExclusive)' };
    }

    const registeredDistricts = getRegisteredDistrictSet();
    if (!registeredDistricts.size) {
      return { ok: false, error: 'ไม่พบทะเบียนอำเภอของระบบ' };
    }
    if (!Array.isArray(raw.districts) || !raw.districts.length) {
      return { ok: false, error: 'districts ต้องเป็นรายการอำเภอที่ไม่ว่าง' };
    }
    const declaredDistricts = new Set();
    for (let i = 0; i < raw.districts.length; i += 1) {
      const d = raw.districts[i];
      if (typeof d !== 'string' || !registeredDistricts.has(d)) {
        return { ok: false, error: `พบชื่ออำเภอที่ไม่ตรงทะเบียนใน districts: ${String(d)}` };
      }
      if (declaredDistricts.has(d)) {
        return { ok: false, error: `พบชื่ออำเภอซ้ำใน districts: ${d}` };
      }
      declaredDistricts.add(d);
    }

    if (!Array.isArray(raw.buckets)) {
      return { ok: false, error: 'buckets ต้องเป็น array' };
    }
    const seenBucketKeys = new Set();
    const cleanBuckets = [];
    for (let i = 0; i < raw.buckets.length; i += 1) {
      const b = raw.buckets[i];
      if (!b || typeof b !== 'object' || Array.isArray(b)) {
        return { ok: false, error: `buckets[${i}] ต้องเป็น object` };
      }
      if (!isValidIsoDateStr(b.date) || b.date < raw.fromDate || b.date >= raw.toDateExclusive) {
        return { ok: false, error: `buckets[${i}].date อยู่นอกช่วงวันที่ของไฟล์หรือไม่ถูกต้อง` };
      }
      if (typeof b.district !== 'string' || !declaredDistricts.has(b.district)) {
        return { ok: false, error: `buckets[${i}].district ไม่ตรงรายการ districts ของไฟล์` };
      }
      const key = `${b.date}::${b.district}`;
      if (seenBucketKeys.has(key)) {
        return { ok: false, error: `พบ bucket ซ้ำ (${b.date} / ${b.district})` };
      }
      seenBucketKeys.add(key);
      if (!isNonNegativeInt(b.created) || !isNonNegativeInt(b.recordedDeleted) || !isNonNegativeInt(b.legacyEditFieldChanges)) {
        return { ok: false, error: `buckets[${i}] ต้องมียอดจำนวนเต็มไม่ติดลบเท่านั้น` };
      }
      cleanBuckets.push({
        date: b.date,
        district: b.district,
        created: b.created,
        recordedDeleted: b.recordedDeleted,
        legacyEditFieldChanges: b.legacyEditFieldChanges,
      });
    }

    const pao = raw.pendingAsOf;
    if (!pao || typeof pao !== 'object' || Array.isArray(pao) || !isValidIsoDateStr(pao.date) || !Array.isArray(pao.districtCounts)) {
      return { ok: false, error: 'pendingAsOf ไม่ถูกต้องตามสัญญา' };
    }
    const seenPendingDistricts = new Set();
    const cleanPendingCounts = [];
    for (let i = 0; i < pao.districtCounts.length; i += 1) {
      const entry = pao.districtCounts[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return { ok: false, error: `pendingAsOf.districtCounts[${i}] ต้องเป็น object` };
      }
      if (typeof entry.district !== 'string' || !registeredDistricts.has(entry.district)) {
        return { ok: false, error: `pendingAsOf.districtCounts[${i}].district ไม่ตรงทะเบียนอำเภอ` };
      }
      if (seenPendingDistricts.has(entry.district)) {
        return { ok: false, error: `พบอำเภอซ้ำใน pendingAsOf.districtCounts: ${entry.district}` };
      }
      seenPendingDistricts.add(entry.district);
      if (!isNonNegativeInt(entry.count)) {
        return { ok: false, error: `pendingAsOf.districtCounts[${i}].count ต้องเป็นจำนวนเต็มไม่ติดลบ` };
      }
      cleanPendingCounts.push({ district: entry.district, count: entry.count });
    }

    return {
      ok: true,
      summary: {
        schemaVersion: 1,
        kind: 'water-activity-local-summary',
        timezone: 'Asia/Bangkok',
        checkedOn: raw.checkedOn,
        fromDate: raw.fromDate,
        toDateExclusive: raw.toDateExclusive,
        districts: raw.districts.slice(),
        dataCompleteness: 'observed-only',
        detailsIncluded: false,
        editOperationIdAvailable: false,
        granularity: 'day-district',
        buckets: cleanBuckets,
        pendingAsOf: { date: pao.date, districtCounts: cleanPendingCounts },
      },
    };
  }

  function bkkDateStartMs(dateStr) {
    const parts = dateStr.split('-').map(Number);
    return bkkMidnightUtcMs(parts[0], parts[1], parts[2]);
  }

  function queryOfflineSummary(summary, routeScope, params = {}, nowDate = new Date()) {
    if (!summary || !routeScope) {
      return { error: true, status: 400, message: 'ไม่พบข้อมูลสรุปหรือขอบเขตพื้นที่' };
    }

    const baseSummaryMeta = {
      offlineSummary: true,
      dataCompleteness: summary.dataCompleteness,
      detailsIncluded: false,
      editOperationIdAvailable: false,
      granularity: summary.granularity,
      coveredFromDate: summary.fromDate,
      coveredToDateExclusive: summary.toDateExclusive,
      checkedOn: summary.checkedOn,
      hourlyFallbackToDaily: false,
    };

    // Route-level authority scope is unsupported at day-district summary granularity.
    if (routeScope.type === 'authority') {
      return {
        scope: { type: routeScope.type, slug: routeScope.slug, name: routeScope.name },
        range: null,
        previousRange: null,
        updatedAt: `${summary.checkedOn}T00:00:00+07:00`,
        coverage: {
          create: { complete: false },
          update: { complete: false, hasLegacyUngrouped: true },
          delete: { complete: false },
          updatedSources: { complete: false },
        },
        summaryMode: {
          ...baseSummaryMeta,
          coverageStatus: 'unsupported-scope',
          message: 'ชุดข้อมูลสรุปนี้แยกถึงระดับอำเภอเท่านั้น ยังไม่มีผลระดับ อปท. (ไม่นำยอดอำเภอมาแสดงแทน)',
        },
        totals: {
          created: { count: null, delta: null, complete: false },
          updated: { count: null, delta: null, complete: false, uncountedFieldChanges: null },
          updatedSources: { count: null, complete: false },
          deleted: { count: null, delta: null, complete: false },
        },
        trend: [],
        byArea: [],
        byType: [],
        byField: [],
        events: { total: 0, pageSize: PAGE_SIZE, cursor: '0', nextCursor: null, items: [] },
        pending: { total: null, asOfDate: summary.pendingAsOf.date, districtCounts: [], items: [] },
        filters: { districts: [], authorities: [], tambons: [], waterTypes: [] },
      };
    }

    const period = ['day', 'week', 'month', 'year'].includes(params.period) ? params.period : 'month';
    const anchorInput = params.anchor || summary.fromDate;
    const anchorDate = parseAnchorDate(anchorInput, nowDate.getTime());
    if (!anchorDate) {
      return { error: true, status: 400, message: 'รูปแบบวันที่ไม่ถูกต้อง' };
    }

    const periods = computePeriodRanges(period, anchorDate, nowDate.getTime());
    const fileFromMs = bkkDateStartMs(summary.fromDate);
    const fileToExclMs = bkkDateStartMs(summary.toDateExclusive);
    const overlapStartMs = Math.max(periods.range.startMs, fileFromMs);
    const overlapEndMs = Math.min(periods.range.endMs, fileToExclMs);

    // Strictly enforce URL routeScope: district page locks to routeScope.district regardless of query.
    let activeDistricts;
    if (routeScope.type === 'district') {
      activeDistricts = new Set([routeScope.district]);
    } else if (params.district) {
      activeDistricts = summary.districts.includes(params.district)
        ? new Set([params.district])
        : new Set();
    } else {
      activeDistricts = new Set(summary.districts);
    }

    const scopedPendingCounts = summary.pendingAsOf.districtCounts
      .filter((dc) => activeDistricts.has(dc.district))
      .map((dc) => ({ district: dc.district, count: dc.count }));
    const pendingTotal = scopedPendingCounts.reduce((acc, dc) => acc + dc.count, 0);

    const distOpts = routeScope.type === 'province' ? summary.districts.slice() : [];

    if (overlapStartMs >= overlapEndMs) {
      return {
        scope: { type: routeScope.type, slug: routeScope.slug, name: routeScope.name },
        range: { start: periods.range.start, end: periods.range.end, period: periods.period, anchor: periods.anchor },
        previousRange: { start: periods.previousRange.start, end: periods.previousRange.end },
        updatedAt: `${summary.checkedOn}T00:00:00+07:00`,
        coverage: {
          create: { complete: false },
          update: { complete: false, hasLegacyUngrouped: true },
          delete: { complete: false },
          updatedSources: { complete: false },
        },
        summaryMode: {
          ...baseSummaryMeta,
          coverageStatus: 'out-of-range',
          message: `ไม่มีข้อมูลในไฟล์สำหรับช่วงเวลานี้ (ไฟล์ครอบคลุม ${summary.fromDate} ถึงก่อน ${summary.toDateExclusive})`,
        },
        totals: {
          created: { count: null, delta: null, complete: false },
          updated: { count: null, delta: null, complete: false, uncountedFieldChanges: null },
          updatedSources: { count: null, complete: false },
          deleted: { count: null, delta: null, complete: false },
        },
        trend: [],
        byArea: [],
        byType: [],
        byField: [],
        events: { total: 0, pageSize: PAGE_SIZE, cursor: '0', nextCursor: null, items: [] },
        pending: {
          total: pendingTotal,
          asOfDate: summary.pendingAsOf.date,
          districtCounts: scopedPendingCounts,
          items: [],
        },
        filters: { districts: distOpts, authorities: [], tambons: [], waterTypes: [] },
      };
    }

    const isFullCoverage = periods.range.startMs >= fileFromMs && periods.range.endMs <= fileToExclMs;
    const hourlyFallbackToDaily = period === 'day';

    // Initialize covered trend buckets within [overlapStartMs, overlapEndMs) only.
    const trendMap = new Map();
    if (hourlyFallbackToDaily) {
      trendMap.set(anchorDate.date, { bucket: anchorDate.date, created: 0, updated: 0, deleted: 0, editFieldChanges: 0 });
    } else if (period === 'year') {
      for (let t = overlapStartMs; t < overlapEndMs; t += DAY_MS) {
        const p = bkkPartsFromUtcMs(t);
        const key = `${p.y}-${pad2(p.m)}`;
        if (!trendMap.has(key)) trendMap.set(key, { bucket: key, created: 0, updated: 0, deleted: 0, editFieldChanges: 0 });
      }
    } else {
      for (let t = overlapStartMs; t < overlapEndMs; t += DAY_MS) {
        const p = bkkPartsFromUtcMs(t);
        const key = formatBkkDate(p.y, p.m, p.d);
        trendMap.set(key, { bucket: key, created: 0, updated: 0, deleted: 0, editFieldChanges: 0 });
      }
    }

    let createdSum = 0;
    let deletedSum = 0;
    let editFieldSum = 0;
    const areaMap = new Map();
    activeDistricts.forEach((dist) => {
      areaMap.set(`อำเภอ${dist}`, { label: `อำเภอ${dist}`, created: 0, updated: 0, deleted: 0, total: 0, editFieldChanges: 0 });
    });

    summary.buckets.forEach((b) => {
      if (!activeDistricts.has(b.district)) return;
      const bMs = bkkDateStartMs(b.date);
      if (bMs < overlapStartMs || bMs >= overlapEndMs) return;

      createdSum += b.created;
      deletedSum += b.recordedDeleted;
      editFieldSum += b.legacyEditFieldChanges;

      const tKey = (period === 'year' && !hourlyFallbackToDaily) ? b.date.slice(0, 7) : b.date;
      const tSlot = trendMap.get(tKey);
      if (tSlot) {
        tSlot.created += b.created;
        tSlot.deleted += b.recordedDeleted;
        tSlot.editFieldChanges += b.legacyEditFieldChanges;
      }

      const aKey = `อำเภอ${b.district}`;
      const aSlot = areaMap.get(aKey);
      if (aSlot) {
        aSlot.created += b.created;
        aSlot.deleted += b.recordedDeleted;
        aSlot.total += b.created + b.recordedDeleted;
        aSlot.editFieldChanges += b.legacyEditFieldChanges;
      }
    });

    return {
      scope: { type: routeScope.type, slug: routeScope.slug, name: routeScope.name },
      range: { start: periods.range.start, end: periods.range.end, period: periods.period, anchor: periods.anchor },
      previousRange: { start: periods.previousRange.start, end: periods.previousRange.end },
      updatedAt: `${summary.checkedOn}T00:00:00+07:00`,
      coverage: {
        create: { complete: false },
        update: { complete: false, hasLegacyUngrouped: true },
        delete: { complete: false },
        updatedSources: { complete: false },
      },
      summaryMode: {
        ...baseSummaryMeta,
        coverageStatus: isFullCoverage ? 'covered' : 'partial',
        hourlyFallbackToDaily,
      },
      totals: {
        created: { count: createdSum, delta: null, complete: false },
        updated: { count: null, delta: null, complete: false, uncountedFieldChanges: editFieldSum },
        updatedSources: { count: null, complete: false },
        deleted: { count: deletedSum, delta: null, complete: false },
      },
      trend: Array.from(trendMap.values()),
      byArea: Array.from(areaMap.values()).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'th')),
      byType: [],
      byField: [],
      events: { total: 0, pageSize: PAGE_SIZE, cursor: '0', nextCursor: null, items: [] },
      pending: {
        total: pendingTotal,
        asOfDate: summary.pendingAsOf.date,
        districtCounts: scopedPendingCounts,
        items: [],
      },
      filters: { districts: distOpts, authorities: [], tambons: [], waterTypes: [] },
    };
  }

  const LOCAL_SERVER_BASE = 'http://127.0.0.1:8889';
  const MODE_STORAGE_KEY = 'waLocalActivityMode';

  let mountedInstance = null;
  let activeRouteScope = null;
  let activeOfflineSummary = null;
  let activeMode = 'public-api';
  let liveSnapshot = null;
  let liveStaleNotice = '';
  let liveError = null;
  let openSeq = 0;
  let bannerRefs = null;

  function hasNativeModeStorage() {
    try {
      const ls = global.localStorage;
      return Boolean(ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function' && typeof ls.removeItem === 'function');
    } catch (_) {
      return false;
    }
  }

  function readModePreference() {
    if (!isLocalDemoHost(global.location)) return 'public-api';
    if (!hasNativeModeStorage()) return 'public-api';
    try {
      const val = global.localStorage.getItem(MODE_STORAGE_KEY);
      if (val === 'live-sheets') return 'live-sheets';
      if (val === 'mock') return 'mock';
      return 'public-api';
    } catch (_) {
      return 'public-api';
    }
  }

  function writeModePreference(mode) {
    if (!hasNativeModeStorage()) return;
    try {
      const normalized = mode === 'live-sheets' ? 'live-sheets' : (mode === 'mock' ? 'mock' : 'public-api');
      global.localStorage.setItem(MODE_STORAGE_KEY, normalized);
    } catch (_) {}
  }

  async function queryPublicActivity(routeScope, params = {}) {
    if (!routeScope || !routeScope.type) {
      return { error: true, code: 'invalid_scope', status: 400, message: 'ไม่พบขอบเขตพื้นที่ที่ระบุ' };
    }
    const sp = new URLSearchParams();
    sp.set('scope', routeScope.type);
    if (routeScope.slug) sp.set('slug', routeScope.slug);
    if (params.period) sp.set('period', params.period);
    if (params.anchor) sp.set('anchor', params.anchor);
    if (params.cursor) sp.set('cursor', params.cursor);
    if (params.district) sp.set('district', params.district);
    if (params.authority) sp.set('authority', params.authority);
    if (params.tambon) sp.set('tambon', params.tambon);
    if (params.moo) sp.set('moo', params.moo);
    if (params.waterType) sp.set('waterType', params.waterType);
    if (params.kind) sp.set('kind', params.kind);
    if (params.bucket) sp.set('bucket', params.bucket);
    if (params.field) sp.set('field', params.field);
    if (params.eventView) sp.set('eventView', params.eventView);

    let res;
    try {
      res = await global.fetch(`/api/waterresources/activity?${sp.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
    } catch (_) {
      return {
        error: true,
        code: 'fetch_failed',
        status: 503,
        message: 'ไม่สามารถเชื่อมต่อเพื่อโหลดข้อมูลความเคลื่อนไหวได้ กรุณาลองใหม่อีกครั้ง',
      };
    }

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 503 && body && body.error === 'snapshot_unavailable') {
        return {
          error: true,
          code: 'snapshot_unavailable',
          status: 503,
          message: 'ยังไม่มีข้อมูลความเคลื่อนไหวในระบบ (รอการซิงก์ชุดข้อมูลล่าสุด)',
        };
      }
      if (res.status === 400 && body && body.error === 'invalid_scope') {
        return {
          error: true,
          code: 'invalid_scope',
          status: 400,
          message: 'ไม่พบขอบเขตพื้นที่ที่ระบุ',
        };
      }
      return {
        error: true,
        code: (body && body.error) || 'request_failed',
        status: res.status || 503,
        message: 'ไม่สามารถโหลดข้อมูลความเคลื่อนไหวได้ในขณะนี้',
      };
    }

    return body;
  }

  function formatLocalTime(iso) {
    if (!iso) return '-';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return String(iso);
    const p = bkkPartsFromUtcMs(ms);
    return `${pad2(p.d)}/${pad2(p.m)}/${p.y + 543} ${pad2(p.hh)}:${pad2(p.mm)}:${pad2(p.ss)}`;
  }

  function updateBannerUi(errorMessage) {
    if (!bannerRefs || !activeRouteScope || !bannerRefs.banner) return;
    const { banner, badge, note, errorBox, resetBtn, modePublicBtn, modeMockBtn, modeLiveBtn } = bannerRefs;
    banner.setAttribute('data-mode', activeMode);
    badge.setAttribute('data-mode', activeMode);
    if (errorBox) {
      errorBox.textContent = errorMessage || '';
      errorBox.hidden = !errorMessage;
    }
    if (modePublicBtn) {
      modePublicBtn.setAttribute('aria-pressed', activeMode === 'public-api' ? 'true' : 'false');
    }
    if (modeMockBtn) {
      const isMock = activeMode === 'mock';
      modeMockBtn.setAttribute('aria-pressed', isMock ? 'true' : 'false');
    }
    if (modeLiveBtn) {
      const isLive = activeMode === 'live-sheets';
      modeLiveBtn.setAttribute('aria-pressed', isLive ? 'true' : 'false');
    }

    if (activeMode === 'offline-file' && activeOfflineSummary) {
      badge.textContent = 'ยอดสรุปจากชีตจริง · เปิดจากไฟล์ในเครื่อง';
      note.replaceChildren(
        'ช่วงข้อมูล ',
        (() => { const b = global.document.createElement('strong'); b.textContent = `${activeOfflineSummary.fromDate} ถึงก่อน ${activeOfflineSummary.toDateExclusive}`; return b; })(),
        ` · ตรวจเมื่อ ${activeOfflineSummary.checkedOn} · พื้นที่ `,
        (() => { const s = global.document.createElement('strong'); s.textContent = activeRouteScope.name; return s; })(),
      );
      if (resetBtn) resetBtn.hidden = false;
    } else if (activeMode === 'live-sheets') {
      badge.textContent = 'ข้อมูลล่าสุดจากชีต · localhost';
      if (liveSnapshot) {
        note.replaceChildren(
          'อ่านชีตล่าสุดเมื่อ ',
          (() => { const b = global.document.createElement('strong'); b.textContent = formatLocalTime(liveSnapshot.fetchedAt); return b; })(),
          ' · พื้นที่ ',
          (() => { const s = global.document.createElement('strong'); s.textContent = activeRouteScope.name; return s; })(),
          liveStaleNotice ? ' (กำลังแสดงชุดเดิม)' : '',
        );
      } else if (liveError) {
        note.replaceChildren(
          'ยังเชื่อมต่อโปรแกรมอ่านชีตในเครื่องไม่ได้ · พื้นที่ ',
          (() => { const s = global.document.createElement('strong'); s.textContent = activeRouteScope.name; return s; })(),
        );
      } else {
        note.replaceChildren(
          'กำลังอ่านข้อมูลล่าสุดจากชีตในเครื่อง (127.0.0.1:8889) · พื้นที่ ',
          (() => { const s = global.document.createElement('strong'); s.textContent = activeRouteScope.name; return s; })(),
        );
      }
      if (resetBtn) resetBtn.hidden = true;
    } else if (activeMode === 'public-api') {
      badge.textContent = 'ข้อมูลจากระบบ (API)';
      note.replaceChildren(
        'กำลังแสดงข้อมูลความเคลื่อนไหวสำหรับพื้นที่ ',
        (() => { const s = global.document.createElement('strong'); s.textContent = activeRouteScope.name; return s; })(),
      );
      if (resetBtn) resetBtn.hidden = true;
    } else {
      badge.textContent = 'ข้อมูลจำลอง';
      note.replaceChildren(
        'ตัวอย่างการแสดงผลเฉพาะ localhost/127.0.0.1 สำหรับพื้นที่ ',
        (() => { const b = global.document.createElement('strong'); b.textContent = activeRouteScope.name; return b; })(),
        ' (ยังไม่เชื่อมต่อข้อมูลจริง)',
      );
      if (resetBtn) resetBtn.hidden = true;
    }
  }

  async function queryLiveSnapshotView(routeScope, params) {
    if (liveError && !liveSnapshot) {
      return { error: true, status: liveError.status || 503, message: liveError.message };
    }
    if (!liveSnapshot || !liveSnapshot.snapshotId) {
      return { error: true, status: 503, message: 'ยังไม่มีข้อมูลจากชีต กรุณาเปิดแท็บใหม่หรือเริ่มโปรแกรมอ่านชีตในเครื่อง (node scripts/water-activity-local-server.mjs)' };
    }
    const sp = new URLSearchParams();
    sp.set('snapshotId', liveSnapshot.snapshotId);
    sp.set('scope', routeScope.type);
    if (routeScope.slug) sp.set('slug', routeScope.slug);
    if (params.period) sp.set('period', params.period);
    if (params.anchor) sp.set('anchor', params.anchor);
    if (params.cursor) sp.set('cursor', params.cursor);
    if (params.district) sp.set('district', params.district);
    if (params.authority) sp.set('authority', params.authority);
    if (params.tambon) sp.set('tambon', params.tambon);
    if (params.moo) sp.set('moo', params.moo);
    if (params.waterType) sp.set('waterType', params.waterType);
    if (params.kind) sp.set('kind', params.kind);
    if (params.bucket) sp.set('bucket', params.bucket);
    if (params.field) sp.set('field', params.field);
    if (params.eventView) sp.set('eventView', params.eventView);

    let res;
    try {
      res = await global.fetch(`${LOCAL_SERVER_BASE}/activity/view?${sp.toString()}`, {
        method: 'GET',
        headers: { 'X-Water-Activity-Local': '1' },
      });
    } catch (_) {
      return {
        error: true,
        status: 503,
        message: 'เชื่อมต่อโปรแกรมอ่านชีตในเครื่อง (127.0.0.1:8889) ไม่ได้ กรุณาเปิดด้วย node scripts/water-activity-local-server.mjs',
      };
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        error: true,
        status: res.status,
        message: body.message || (res.status === 410 ? 'ชุดข้อมูลหมดอายุแล้ว กรุณากดเปิดแท็บใหม่อีกครั้ง' : 'โหลดข้อมูลจากชีตในเครื่องไม่สำเร็จ'),
      };
    }
    if (liveStaleNotice) {
      body.staleNotice = liveStaleNotice;
    }
    return body;
  }

  async function openLiveSnapshot() {
    const mySeq = ++openSeq;
    liveError = null;
    updateBannerUi('');

    let res;
    let body = {};
    try {
      res = await global.fetch(`${LOCAL_SERVER_BASE}/activity/open`, {
        method: 'POST',
        headers: { 'X-Water-Activity-Local': '1' },
      });
      body = await res.json().catch(() => ({}));
    } catch (_) {
      if (mySeq !== openSeq || activeMode !== 'live-sheets') return;
      if (liveSnapshot) {
        liveStaleNotice = `ไม่สามารถอ่านชีตครั้งล่าสุดได้ กำลังแสดงข้อมูลเดิมที่อ่านเมื่อ ${formatLocalTime(liveSnapshot.fetchedAt)}`;
        updateBannerUi(`ไม่สามารถเชื่อมต่อโปรแกรมอ่านชีตในเครื่อง (127.0.0.1:8889) ได้ กำลังแสดงข้อมูลเดิมเมื่อ ${formatLocalTime(liveSnapshot.fetchedAt)}`);
        remountActiveWidget();
      } else {
        liveError = {
          status: 503,
          message: 'ยังไม่พบโปรแกรมอ่านชีตในเครื่อง (127.0.0.1:8889) — กรุณาเปิดโปรแกรมด้วยคำสั่ง node scripts/water-activity-local-server.mjs พร้อมตั้งค่า WATER_ACTIVITY_SHEET_ID และ WATER_ACTIVITY_GOOGLE_ACCESS_TOKEN',
        };
        updateBannerUi(liveError.message);
        remountActiveWidget();
      }
      return;
    }

    if (mySeq !== openSeq || activeMode !== 'live-sheets') return;

    if (!res.ok || !body || body.ok !== true || !body.snapshotId) {
      const reasonMsg = body.message || 'ไม่สามารถอ่านข้อมูลล่าสุดจาก Google Sheets ได้';
      if (liveSnapshot) {
        liveStaleNotice = `ไม่สามารถอ่านชีตครั้งล่าสุดได้ กำลังแสดงข้อมูลเดิมที่อ่านเมื่อ ${formatLocalTime(liveSnapshot.fetchedAt)}`;
        updateBannerUi(`${reasonMsg} (กำลังแสดงข้อมูลเดิมเมื่อ ${formatLocalTime(liveSnapshot.fetchedAt)})`);
        remountActiveWidget();
      } else {
        liveError = {
          status: res.status || 503,
          message: `${reasonMsg} — ตรวจสอบว่าโปรแกรมอ่านชีตในเครื่องเปิดด้วย WATER_ACTIVITY_SHEET_ID และ WATER_ACTIVITY_GOOGLE_ACCESS_TOKEN แล้ว`,
        };
        updateBannerUi(liveError.message);
        remountActiveWidget();
      }
      return;
    }

    liveSnapshot = { snapshotId: body.snapshotId, fetchedAt: body.fetchedAt };
    liveStaleNotice = '';
    liveError = null;
    updateBannerUi('');
    remountActiveWidget();
  }

  function remountActiveWidget() {
    if (!bannerRefs || !activeRouteScope) return null;
    const widgetApi = global.WaterActivity;
    if (!widgetApi || typeof widgetApi.mountWaterActivity !== 'function') return null;
    if (mountedInstance && typeof mountedInstance.destroy === 'function') {
      mountedInstance.destroy();
      mountedInstance = null;
    }
    const fixedScope = activeRouteScope;
    const effectiveMode = isLocalDemoHost(global.location) ? activeMode : 'public-api';
    const areaRules = global.AreaResponsibility;
    const authorityTambons = (fixedScope.type === 'authority' && areaRules && typeof areaRules.tambonsForAuthority === 'function')
      ? areaRules.tambonsForAuthority(fixedScope.authority)
      : [];
    const opts = {
      scope: fixedScope.type,
      slug: fixedScope.slug,
      scopeName: fixedScope.name,
      authorityTambons,
      loadActivity: async (params) => {
        if (effectiveMode === 'offline-file' && activeOfflineSummary) {
          return queryOfflineSummary(activeOfflineSummary, fixedScope, params, new Date());
        }
        if (effectiveMode === 'live-sheets') {
          return queryLiveSnapshotView(fixedScope, params);
        }
        if (effectiveMode === 'mock') {
          return queryDemoActivity(fixedScope, params, new Date());
        }
        return queryPublicActivity(fixedScope, params);
      },
    };
    if (effectiveMode === 'offline-file' && activeOfflineSummary && activeOfflineSummary.fromDate) {
      opts.initialAnchor = activeOfflineSummary.fromDate;
    }
    mountedInstance = widgetApi.mountWaterActivity(bannerRefs.widgetHost, opts);
    return mountedInstance;
  }

  function loadOfflineSummaryObject(rawObj) {
    const validated = validateOfflineSummary(rawObj);
    if (!validated.ok) {
      updateBannerUi(validated.error);
      return validated;
    }
    activeOfflineSummary = validated.summary;
    activeMode = 'offline-file';
    updateBannerUi('');
    remountActiveWidget();
    return { ok: true, summary: activeOfflineSummary };
  }

  function init() {
    const navBtn = global.document && global.document.getElementById('navActivityBtn');
    const scope = resolveRouteScope(global.location);
    if (!scope) {
      if (navBtn) {
        navBtn.hidden = true;
        navBtn.style.display = 'none';
      }
      return false;
    }

    activeRouteScope = scope;
    activeMode = isLocalDemoHost(global.location) ? readModePreference() : 'public-api';
    if (navBtn) {
      navBtn.hidden = false;
      navBtn.style.display = '';
    }
    return true;
  }

  function ensureBannerMounted() {
    if (bannerRefs) return bannerRefs;
    if (!activeRouteScope) activeRouteScope = resolveRouteScope(global.location);
    if (!activeRouteScope) return null;

    const mountRoot = global.document && global.document.getElementById('waterActivityMount');
    const widgetApi = global.WaterActivity;
    if (!mountRoot || !widgetApi || typeof widgetApi.mountWaterActivity !== 'function') return null;

    const doc = global.document;
    if (!isLocalDemoHost(global.location)) {
      const widgetHost = doc.createElement('div');
      widgetHost.id = 'waPublicWidgetHost';
      mountRoot.replaceChildren(widgetHost);
      bannerRefs = { banner: null, badge: null, note: null, errorBox: null, resetBtn: null, fileInput: null, modePublicBtn: null, modeMockBtn: null, modeLiveBtn: null, toolsPanel: null, widgetHost };
      return bannerRefs;
    }

    const banner = doc.createElement('div');
    banner.id = 'waDemoBanner';
    banner.className = 'wa-local-bar';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'สถานะแหล่งข้อมูลและเครื่องมือทดสอบในเครื่อง');

    const topRow = doc.createElement('div');
    topRow.className = 'wa-local-bar-top';

    const leftGroup = doc.createElement('div');
    leftGroup.className = 'wa-local-summary';

    const badge = doc.createElement('span');
    badge.className = 'wa-demo-badge';

    const note = doc.createElement('span');
    note.id = 'waDemoModeNote';
    note.className = 'wa-local-note';
    leftGroup.append(badge, note);
    topRow.append(leftGroup);

    const toolsPanel = doc.createElement('details');
    toolsPanel.id = 'waLocalToolsPanel';
    toolsPanel.className = 'wa-local-tools';

    const toolsSummary = doc.createElement('summary');
    toolsSummary.id = 'waLocalToolsToggle';
    toolsSummary.className = 'wa-local-tools-toggle';
    toolsSummary.textContent = '⚙️ เครื่องมือทดสอบในเครื่อง';

    const toolsBody = doc.createElement('div');
    toolsBody.className = 'wa-local-tools-body';

    const controls = doc.createElement('div');
    controls.className = 'wa-local-tools-group';
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'เลือกแหล่งข้อมูลทดสอบ');

    const modePublicBtn = doc.createElement('button');
    modePublicBtn.type = 'button';
    modePublicBtn.id = 'waModePublicBtn';
    modePublicBtn.className = 'wa-local-btn';
    modePublicBtn.textContent = 'ข้อมูลจากระบบ (API)';

    const modeLiveBtn = doc.createElement('button');
    modeLiveBtn.type = 'button';
    modeLiveBtn.id = 'waModeLiveBtn';
    modeLiveBtn.className = 'wa-local-btn';
    modeLiveBtn.textContent = 'ข้อมูลล่าสุดจากชีต';

    const modeMockBtn = doc.createElement('button');
    modeMockBtn.type = 'button';
    modeMockBtn.id = 'waModeMockBtn';
    modeMockBtn.className = 'wa-local-btn';
    modeMockBtn.textContent = 'ข้อมูลจำลอง';

    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.id = 'waOfflineResetBtn';
    resetBtn.className = 'wa-local-btn';
    resetBtn.textContent = 'กลับไปใช้ข้อมูลจำลอง';
    resetBtn.hidden = true;

    controls.append(modePublicBtn, modeLiveBtn, modeMockBtn, resetBtn);

    const fileRow = doc.createElement('div');
    fileRow.className = 'wa-local-file-row';

    const fileLabel = doc.createElement('label');
    fileLabel.htmlFor = 'waOfflineFileInput';
    fileLabel.className = 'wa-local-file-label';
    fileLabel.textContent = 'เลือกไฟล์ (.json):';

    const fileInput = doc.createElement('input');
    fileInput.type = 'file';
    fileInput.id = 'waOfflineFileInput';
    fileInput.className = 'wa-local-file-input';
    fileInput.accept = '.json,application/json';

    fileRow.append(fileLabel, fileInput);
    toolsBody.append(controls, fileRow);
    toolsPanel.append(toolsSummary, toolsBody);

    const errorBox = doc.createElement('div');
    errorBox.id = 'waDemoFileError';
    errorBox.className = 'wa-local-error';
    errorBox.setAttribute('role', 'alert');
    errorBox.hidden = true;

    banner.append(topRow, toolsPanel, errorBox);

    const widgetHost = doc.createElement('div');
    widgetHost.id = 'waDemoWidgetHost';
    mountRoot.replaceChildren(banner, widgetHost);

    bannerRefs = { banner, badge, note, errorBox, resetBtn, fileInput, modePublicBtn, modeMockBtn, modeLiveBtn, toolsPanel, widgetHost };
    updateBannerUi('');

    modePublicBtn.addEventListener('click', () => {
      activeOfflineSummary = null;
      activeMode = 'public-api';
      liveStaleNotice = '';
      liveError = null;
      writeModePreference('public-api');
      updateBannerUi('');
      remountActiveWidget();
    });

    modeMockBtn.addEventListener('click', () => {
      activeOfflineSummary = null;
      activeMode = 'mock';
      liveStaleNotice = '';
      liveError = null;
      writeModePreference('mock');
      updateBannerUi('');
      remountActiveWidget();
    });

    modeLiveBtn.addEventListener('click', () => {
      activeOfflineSummary = null;
      activeMode = 'live-sheets';
      writeModePreference('live-sheets');
      openLiveSnapshot();
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      try {
        const text = typeof file.text === 'function'
          ? await file.text()
          : await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
              reader.readAsText(file);
            });
        const parsed = JSON.parse(text);
        loadOfflineSummaryObject(parsed);
      } catch (err) {
        updateBannerUi(err instanceof SyntaxError ? 'ไฟล์ที่เลือกไม่ใช่ JSON ที่ถูกต้อง' : 'ไม่สามารถอ่านไฟล์ JSON ที่เลือกได้');
      }
    });

    resetBtn.addEventListener('click', () => {
      activeOfflineSummary = null;
      activeMode = 'mock';
      fileInput.value = '';
      updateBannerUi('');
      remountActiveWidget();
    });

    return bannerRefs;
  }

  function mountIfNeeded() {
    if (mountedInstance) return mountedInstance;
    if (!ensureBannerMounted()) return null;
    if (activeMode === 'live-sheets') {
      openLiveSnapshot();
      return mountedInstance;
    }
    return remountActiveWidget();
  }

  function onTabOpen(opts = {}) {
    if (opts && opts.alreadyOpen) {
      return mountedInstance || mountIfNeeded();
    }
    if (!ensureBannerMounted()) return null;
    if (activeMode === 'live-sheets') {
      openLiveSnapshot();
      return mountedInstance;
    }
    if (!mountedInstance) return remountActiveWidget();
    return mountedInstance;
  }

  global.WaterActivityLocalDemo = Object.freeze({
    isLocalDemoHost,
    resolveRouteScope,
    queryDemoActivity,
    validateOfflineSummary,
    queryOfflineSummary,
    loadOfflineSummaryObject,
    init,
    mountIfNeeded,
    onTabOpen,
  });
})(window);
