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

  function recordMatchesFilters(item, filters, areaRules) {
    const a = item.area || {};
    const rec = { tambon: a.tambon || null, moo: a.moo ?? null, localAuthority: a.localAuthority || null };
    if (filters.district && !areaRules.recordMatchesDistrict(rec, filters.district)) return false;
    if (filters.authority && !areaRules.recordMatchesAuthority(rec, filters.authority)) return false;
    if (filters.tambon && a.tambon !== filters.tambon) return false;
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

    const filters = {
      district: params.district || '',
      authority: params.authority || '',
      tambon: params.tambon || '',
      waterType: params.waterType || '',
    };
    const kindFilter = ['create', 'update', 'delete'].includes(params.kind) ? params.kind : '';
    const bucketFilter = params.bucket || '';
    const fieldFilter = params.field || '';
    const offset = /^\d+$/.test(String(params.cursor || '0')) ? Number(params.cursor || 0) : 0;

    const snapshot = buildDemoDataset(nowDate);
    const periods = computePeriodRanges(period, anchorDate, nowUtcMs);
    const curStartMs = periods.range.startMs;
    const curEndMs = periods.range.endMs;
    const prevStartMs = periods.previousRange.startMs;
    const prevEndMs = periods.previousRange.endMs;

    // Enforce routeScope unconditionally regardless of query params
    const scopedEvents = snapshot.events.filter((ev) => recordInRouteScope(ev.area, routeScope, areaRules));
    const scopedPending = snapshot.pending.filter(
      (p) => recordInRouteScope(p.area, routeScope, areaRules) && recordMatchesFilters(p, filters, areaRules),
    );

    const distOpts = new Set();
    const authOpts = new Set();
    const tambonOpts = new Set();
    const typeOpts = new Set();
    scopedEvents.forEach((ev) => {
      const a = ev.area || {};
      if (a.tambon) {
        tambonOpts.add(a.tambon);
        const d = areaRules.districtForTambon(a.tambon);
        if (d) distOpts.add(d);
      }
      const resAuth = areaRules.resolveAuthority({ tambon: a.tambon, moo: a.moo, localAuthority: a.localAuthority });
      if (resAuth && resAuth.authority) authOpts.add(resAuth.authority);
      if (ev.waterType) typeOpts.add(ev.waterType);
    });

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
    const pageItems = drillEvents.slice(offset, offset + PAGE_SIZE);
    const nextCursor = offset + pageItems.length < drillEvents.length ? String(offset + pageItems.length) : null;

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
      events: { total: drillEvents.length, pageSize: PAGE_SIZE, cursor: String(offset), nextCursor, items: pageItems },
      pending: { total: scopedPending.length, items: scopedPending },
      filters: {
        districts: Array.from(distOpts).sort((a, b) => a.localeCompare(b, 'th')),
        authorities: Array.from(authOpts).sort((a, b) => a.localeCompare(b, 'th')),
        tambons: Array.from(tambonOpts).sort((a, b) => a.localeCompare(b, 'th')),
        waterTypes: Array.from(typeOpts).sort((a, b) => a.localeCompare(b, 'th')),
      },
    };
  }

  let mountedInstance = null;
  let activeRouteScope = null;

  function init() {
    const navBtn = global.document && global.document.getElementById('navActivityBtn');
    if (!isLocalDemoHost(global.location)) {
      if (navBtn) {
        navBtn.hidden = true;
        navBtn.style.display = 'none';
      }
      return false;
    }

    const scope = resolveRouteScope(global.location);
    if (!scope) {
      if (navBtn) {
        navBtn.hidden = true;
        navBtn.style.display = 'none';
      }
      return false;
    }

    activeRouteScope = scope;
    if (navBtn) {
      navBtn.hidden = false;
      navBtn.style.display = '';
    }
    return true;
  }

  function mountIfNeeded() {
    if (mountedInstance) return mountedInstance;
    if (!isLocalDemoHost(global.location)) return null;
    if (!activeRouteScope) activeRouteScope = resolveRouteScope(global.location);
    if (!activeRouteScope) return null;

    const mountRoot = global.document && global.document.getElementById('waterActivityMount');
    const widgetApi = global.WaterActivity;
    if (!mountRoot || !widgetApi || typeof widgetApi.mountWaterActivity !== 'function') return null;

    const banner = global.document.createElement('div');
    banner.id = 'waDemoBanner';
    banner.setAttribute('role', 'note');
    banner.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;padding:10px 14px;border-radius:14px;background:#fff;border:1.5px solid #d6cdff;box-shadow:0 6px 18px rgba(61,42,170,.08);color:#1c1b4b;font-size:13px;';

    const badge = global.document.createElement('span');
    badge.className = 'wa-demo-badge';
    badge.textContent = 'ข้อมูลจำลอง';
    badge.style.cssText = 'display:inline-flex;align-items:center;padding:3px 10px;border-radius:999px;background:linear-gradient(135deg,#5b3fd6,#7c5cf0);color:#fff;font-weight:700;font-size:12px;';

    const note = global.document.createElement('span');
    note.append(
      'ตัวอย่างการแสดงผลเฉพาะ localhost/127.0.0.1 สำหรับพื้นที่ ',
      (() => { const b = global.document.createElement('strong'); b.textContent = activeRouteScope.name; return b; })(),
      ' (ยังไม่เชื่อมต่อข้อมูลจริง)',
    );
    banner.append(badge, note);

    const widgetHost = global.document.createElement('div');
    widgetHost.id = 'waDemoWidgetHost';
    mountRoot.replaceChildren(banner, widgetHost);

    const fixedScope = activeRouteScope;
    mountedInstance = widgetApi.mountWaterActivity(widgetHost, {
      scope: fixedScope.type,
      slug: fixedScope.slug,
      loadActivity: async (params) => queryDemoActivity(fixedScope, params, new Date()),
    });
    return mountedInstance;
  }

  global.WaterActivityLocalDemo = Object.freeze({
    isLocalDemoHost,
    resolveRouteScope,
    queryDemoActivity,
    init,
    mountIfNeeded,
  });
})(window);
