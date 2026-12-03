/**
 * Dependency-injected staff activity query handler and Thailand-timezone aggregation.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { findArea, LINE_AREAS, PROVINCE_AREA } from './line-areas.mjs';
import { FIELD_LABELS_TH } from './water-activity-data.mjs';

export const PAGE_SIZE = 20;

const BKK_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const VALID_SCOPES = new Set(['province', 'district', 'authority']);
const VALID_PERIODS = new Set(['day', 'week', 'month', 'year']);
const VALID_KINDS = new Set(['create', 'update', 'delete']);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function loadDefaultAreaRules() {
  const code = fs.readFileSync(path.join(ROOT_DIR, 'site/assets/area-responsibility.js'), 'utf8');
  const ctx = { window: {} };
  vm.runInNewContext(code, ctx, { filename: 'area-responsibility.js' });
  return ctx.window.AreaResponsibility;
}

const DEFAULT_AREA_RULES = loadDefaultAreaRules();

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
    dow: d.getUTCDay(), // 0=Sun..6=Sat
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

function addMonthsClamp(y, m, deltaMonths) {
  const total = (y * 12 + (m - 1)) + deltaMonths;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  return { y: ny, m: nm };
}

/**
 * Compute current period `[startMs, endMs)`, previous comparable period `[startMs, endMs)`,
 * and chart bucket keys using Asia/Bangkok (+07:00) calendar rules with Monday-first weeks.
 */
export function computePeriodRanges(period, anchorDate, nowUtcMs) {
  let startMs, endMs, prevStartMs, prevFullEndMs, buckets;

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
  } else if (period === 'month') {
    const daysInMonth = new Date(Date.UTC(anchorDate.y, anchorDate.m, 0)).getUTCDate();
    startMs = bkkMidnightUtcMs(anchorDate.y, anchorDate.m, 1);
    const nextM = addMonthsClamp(anchorDate.y, anchorDate.m, 1);
    endMs = bkkMidnightUtcMs(nextM.y, nextM.m, 1);
    const prevM = addMonthsClamp(anchorDate.y, anchorDate.m, -1);
    prevStartMs = bkkMidnightUtcMs(prevM.y, prevM.m, 1);
    prevFullEndMs = startMs;
    buckets = Array.from({ length: daysInMonth }, (_, i) => formatBkkDate(anchorDate.y, anchorDate.m, i + 1));
  } else {
    startMs = bkkMidnightUtcMs(anchorDate.y, 1, 1);
    endMs = bkkMidnightUtcMs(anchorDate.y + 1, 1, 1);
    prevStartMs = bkkMidnightUtcMs(anchorDate.y - 1, 1, 1);
    prevFullEndMs = startMs;
    buckets = Array.from({ length: 12 }, (_, i) => `${anchorDate.y}-${pad2(i + 1)}`);
  }

  // Cap previous comparison to same elapsed duration when inspecting the ongoing period.
  let prevEndMs;
  if (nowUtcMs <= startMs) {
    prevEndMs = prevStartMs;
  } else if (nowUtcMs < endMs) {
    const elapsed = nowUtcMs - startMs;
    prevEndMs = Math.min(prevFullEndMs, prevStartMs + elapsed);
  } else {
    prevEndMs = prevFullEndMs;
  }

  return {
    period,
    anchor: anchorDate.date,
    range: { start: formatBkkIso(startMs), end: formatBkkIso(endMs), startMs, endMs },
    previousRange: { start: formatBkkIso(prevStartMs), end: formatBkkIso(prevEndMs), startMs: prevStartMs, endMs: prevEndMs },
    buckets,
  };
}

function bucketForOccurredAt(occurredAt, period) {
  const ms = Date.parse(occurredAt);
  if (!Number.isFinite(ms)) return null;
  const p = bkkPartsFromUtcMs(ms);
  if (period === 'day') return pad2(p.hh);
  if (period === 'week' || period === 'month') return formatBkkDate(p.y, p.m, p.d);
  return `${p.y}-${pad2(p.m)}`;
}

function normalizeStaffIdentity(auth) {
  if (!auth || typeof auth !== 'object') return { status: 401 };
  const role = String(auth.role || auth.mode || '').trim().toLowerCase();
  if (role !== 'staff') return { status: 403 };
  const src = auth.staffScope || auth.scope || auth.area || null;
  if (!src || typeof src !== 'object') return { status: 403 };
  const type = String(src.type || src.scope || '').trim();
  const slug = String(src.slug || '').trim();
  if (type === 'province') {
    if (slug && slug !== PROVINCE_AREA.slug) return { status: 403 };
    return { status: 200, scope: { type: 'province', slug: PROVINCE_AREA.slug, name: PROVINCE_AREA.name } };
  }
  const found = findArea(type, slug);
  if (!found) return { status: 403 };
  return { status: 200, scope: found };
}

function resolvePageScope(scopeParam, slugParam) {
  const scope = scopeParam || 'province';
  if (!VALID_SCOPES.has(scope)) return null;
  if (scope === 'province') {
    if (slugParam && slugParam !== PROVINCE_AREA.slug) return null;
    return PROVINCE_AREA;
  }
  if (!slugParam) return null;
  return findArea(scope, slugParam);
}

/**
 * Intersect authenticated staff scope with requested page scope.
 * Never trusts URL alone; district/authority staff opening province `/` only receive their own area.
 */
export function intersectScope(staffScope, pageScope, areaRules = DEFAULT_AREA_RULES) {
  if (!staffScope || !pageScope) return null;
  const districtName = (area) => String(area.name || '').replace(/^อำเภอ/, '');

  if (staffScope.type === 'province') {
    if (pageScope.type === 'province') return { type: 'province', slug: PROVINCE_AREA.slug, name: PROVINCE_AREA.name, district: null, authority: null };
    if (pageScope.type === 'district') return { type: 'district', slug: pageScope.slug, name: pageScope.name, district: districtName(pageScope), authority: null };
    return { type: 'authority', slug: pageScope.slug, name: pageScope.name, district: null, authority: pageScope.name };
  }

  if (staffScope.type === 'district') {
    const sDist = districtName(staffScope);
    if (pageScope.type === 'province') {
      return { type: 'district', slug: staffScope.slug, name: staffScope.name, district: sDist, authority: null };
    }
    if (pageScope.type === 'district') {
      if (pageScope.slug !== staffScope.slug) return null;
      return { type: 'district', slug: staffScope.slug, name: staffScope.name, district: sDist, authority: null };
    }
    const allowedAuths = areaRules.authoritiesForDistrict(sDist) || [];
    if (!allowedAuths.includes(pageScope.name)) return null;
    return { type: 'authority', slug: pageScope.slug, name: pageScope.name, district: sDist, authority: pageScope.name };
  }

  // staffScope.type === 'authority'
  const sAuth = staffScope.name;
  if (pageScope.type === 'province') {
    return { type: 'authority', slug: staffScope.slug, name: sAuth, district: null, authority: sAuth };
  }
  if (pageScope.type === 'district') {
    const pDist = districtName(pageScope);
    const allowedAuths = areaRules.authoritiesForDistrict(pDist) || [];
    if (!allowedAuths.includes(sAuth)) return null;
    return { type: 'authority', slug: staffScope.slug, name: sAuth, district: pDist, authority: sAuth };
  }
  if (pageScope.slug !== staffScope.slug) return null;
  return { type: 'authority', slug: staffScope.slug, name: sAuth, district: null, authority: sAuth };
}

function recordInEffectiveScope(area, eff, areaRules) {
  const rec = area ? { tambon: area.tambon || null, moo: area.moo ?? null, localAuthority: area.localAuthority || null } : {};
  if (eff.authority && !areaRules.recordMatchesAuthority(rec, eff.authority)) return false;
  if (eff.district && !areaRules.recordMatchesDistrict(rec, eff.district)) return false;
  return true;
}

function recordMatchesQueryFilters(rec, qFilters, areaRules) {
  const area = rec.area || {};
  const proxy = { tambon: area.tambon || null, moo: area.moo ?? null, localAuthority: area.localAuthority || null };
  if (qFilters.district && !areaRules.recordMatchesDistrict(proxy, qFilters.district)) return false;
  if (qFilters.authority && !areaRules.recordMatchesAuthority(proxy, qFilters.authority)) return false;
  if (qFilters.tambon) {
    const canonical = areaRules.canonicalTambon(area.tambon || '');
    const want = areaRules.canonicalTambon(qFilters.tambon);
    if (!canonical || canonical !== want) return false;
  }
  if (qFilters.waterType && (rec.waterType || 'ไม่ระบุ') !== qFilters.waterType) return false;
  return true;
}

function areaDisplayLabel(area, eff, areaRules) {
  const a = area || {};
  const rec = { tambon: a.tambon || null, moo: a.moo ?? null, localAuthority: a.localAuthority || null };
  if (eff.authority) {
    const t = a.tambon ? areaRules.canonicalTambon(a.tambon) : '';
    return t ? `ต.${t}` : 'ไม่ระบุตำบล';
  }
  if (eff.district) {
    const resolved = areaRules.resolveAuthority(rec);
    if (resolved && resolved.authority) return resolved.authority;
    const t = a.tambon ? areaRules.canonicalTambon(a.tambon) : '';
    return t ? `ต.${t}` : 'ไม่ระบุพื้นที่';
  }
  const dist = a.tambon ? areaRules.districtForTambon(a.tambon) : null;
  if (dist) return `อำเภอ${dist}`;
  const resolved = areaRules.resolveAuthority(rec);
  if (resolved && resolved.authority) return resolved.authority;
  return 'ไม่ระบุพื้นที่';
}

function isRangeCompleteForKind(coverage, kind, rangeStartMs, rangeEndMs, eventsInRange) {
  if (!coverage || typeof coverage !== 'object') return false;
  const kc = coverage[kind];
  if (!kc) return false;
  if (kind === 'update' && eventsInRange.some((e) => e.kind === 'update' && !e.countable)) return false;
  if (kc.from) {
    const fromMs = Date.parse(kc.from);
    if (Number.isFinite(fromMs) && rangeStartMs < fromMs) return false;
  } else if (kc.complete === false) {
    return false;
  }
  if (kc.complete === false && !kc.from) return false;
  // Wait: if range ends before now and complete is explicitly false for ungrouped reasons without ungrouped items in another range?
  // Already handled above when !kc.from; when kc.from is set and rangeStartMs >= fromMs, ensure sheet itself wasn't missing.
  if (kind === 'create' && Array.isArray(coverage.missingSheets) && (coverage.missingSheets.includes('current') || coverage.missingSheets.includes('archived'))) return false;
  if (kind === 'update' && Array.isArray(coverage.missingSheets) && coverage.missingSheets.includes('audit')) return false;
  if (kind === 'delete' && Array.isArray(coverage.missingSheets) && coverage.missingSheets.includes('archived')) return false;
  return rangeEndMs >= rangeStartMs;
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function sanitizeEventForResponse(ev) {
  return {
    eventId: ev.eventId,
    kind: ev.kind,
    occurredAt: ev.occurredAt,
    sourceId: ev.sourceId,
    sourceInstanceKey: ev.sourceInstanceKey,
    name: ev.name || null,
    area: {
      tambon: ev.area?.tambon || null,
      moo: ev.area?.moo ?? null,
      localAuthority: ev.area?.localAuthority || null,
    },
    waterType: ev.waterType || null,
    changes: Array.isArray(ev.changes) ? ev.changes.map((c) => ({
      field: c.field,
      label: c.label || FIELD_LABELS_TH[c.field] || c.field,
      oldValue: c.redacted ? null : c.oldValue ?? null,
      newValue: c.redacted ? null : c.newValue ?? null,
      redacted: Boolean(c.redacted),
    })) : [],
    countable: Boolean(ev.countable),
    deleteReason: ev.deleteReason ? { kind: ev.deleteReason.kind, label: ev.deleteReason.label } : null,
  };
}

function sanitizePendingForResponse(p) {
  return {
    requestId: p.requestId,
    sourceId: p.sourceId,
    sourceInstanceKey: p.sourceInstanceKey || null,
    requestedAt: p.requestedAt,
    name: p.name || null,
    area: {
      tambon: p.area?.tambon || null,
      moo: p.area?.moo ?? null,
      localAuthority: p.area?.localAuthority || null,
    },
    waterType: p.waterType || null,
    deleteReason: p.deleteReason ? { kind: p.deleteReason.kind, label: p.deleteReason.label } : null,
    status: 'pending',
  };
}

/**
 * Create a dependency-injected HTTP handler for staff activity queries.
 */
export function createActivityHandler(deps = {}) {
  const {
    authenticateStaff,
    readActivitySnapshot,
    now = () => new Date(),
    areaRules = DEFAULT_AREA_RULES,
  } = deps;

  if (typeof authenticateStaff !== 'function') {
    throw new Error('createActivityHandler requires authenticateStaff dependency');
  }
  if (typeof readActivitySnapshot !== 'function') {
    throw new Error('createActivityHandler requires readActivitySnapshot dependency');
  }

  return async function handleActivityRequest(request) {
    const method = String((request && request.method) || 'GET').toUpperCase();
    if (method !== 'GET') {
      return jsonResponse(405, { error: 'method_not_allowed' });
    }

    let authResult;
    try {
      authResult = await authenticateStaff(request);
    } catch (_) {
      return jsonResponse(401, { error: 'unauthorized' });
    }
    const staffCheck = normalizeStaffIdentity(authResult);
    if (staffCheck.status !== 200) {
      return jsonResponse(staffCheck.status, { error: staffCheck.status === 401 ? 'unauthorized' : 'forbidden' });
    }

    const reqUrl = new URL((request && request.url) || 'http://localhost/api/waterresources/activity', 'http://localhost');
    const sp = reqUrl.searchParams;

    const scopeParam = sp.get('scope') || 'province';
    const slugParam = sp.get('slug') || '';
    const pageScope = resolvePageScope(scopeParam, slugParam);
    if (!pageScope) {
      return jsonResponse(400, { error: 'invalid_scope' });
    }

    const effectiveScope = intersectScope(staffCheck.scope, pageScope, areaRules);
    if (!effectiveScope) {
      return jsonResponse(403, { error: 'forbidden' });
    }

    const period = sp.get('period') || 'month';
    if (!VALID_PERIODS.has(period)) {
      return jsonResponse(400, { error: 'invalid_period' });
    }

    const nowDate = await now();
    const nowUtcMs = nowDate instanceof Date ? nowDate.getTime() : Number(nowDate);
    const anchorDate = parseAnchorDate(sp.get('anchor'), nowUtcMs);
    if (!anchorDate) {
      return jsonResponse(400, { error: 'invalid_anchor' });
    }

    const cursorRaw = sp.get('cursor');
    let offset = 0;
    if (cursorRaw !== null && cursorRaw !== '') {
      if (!/^\d+$/.test(cursorRaw)) return jsonResponse(400, { error: 'invalid_cursor' });
      offset = Number(cursorRaw);
    }

    const kindFilter = sp.get('kind') || '';
    if (kindFilter && !VALID_KINDS.has(kindFilter)) {
      return jsonResponse(400, { error: 'invalid_kind' });
    }

    const bucketFilter = sp.get('bucket') || '';
    const fieldFilter = sp.get('field') || '';
    const qFilters = {
      district: sp.get('district') || '',
      authority: sp.get('authority') || '',
      tambon: sp.get('tambon') || '',
      waterType: sp.get('waterType') || '',
    };

    const snapshot = await readActivitySnapshot();
    if (!snapshot || !Array.isArray(snapshot.events)) {
      return jsonResponse(503, { error: 'snapshot_unavailable' });
    }

    const periods = computePeriodRanges(period, anchorDate, nowUtcMs);
    const curStartMs = periods.range.startMs;
    const curEndMs = periods.range.endMs;
    const prevStartMs = periods.previousRange.startMs;
    const prevEndMs = periods.previousRange.endMs;

    // Step 1: enforce staff + page effective scope across all events and pending requests.
    const scopedEvents = snapshot.events.filter((ev) => recordInEffectiveScope(ev.area, effectiveScope, areaRules));
    const scopedPending = (Array.isArray(snapshot.pending) ? snapshot.pending : []).filter(
      (p) => recordInEffectiveScope(p.area, effectiveScope, areaRules) && recordMatchesQueryFilters(p, qFilters, areaRules),
    );

    // Collect available filter options inside effectiveScope before narrowing by query filters.
    const filterSetDistricts = new Set();
    const filterSetAuthorities = new Set();
    const filterSetTambons = new Set();
    const filterSetTypes = new Set();
    scopedEvents.forEach((ev) => {
      const a = ev.area || {};
      if (a.tambon) {
        const d = areaRules.districtForTambon(a.tambon);
        if (d) filterSetDistricts.add(d);
        filterSetTambons.add(areaRules.canonicalTambon(a.tambon));
      }
      const res = areaRules.resolveAuthority({ tambon: a.tambon || null, moo: a.moo ?? null, localAuthority: a.localAuthority || null });
      if (res && res.authority) filterSetAuthorities.add(res.authority);
      if (ev.waterType) filterSetTypes.add(ev.waterType);
    });

    if (effectiveScope.district) {
      filterSetDistricts.clear();
      filterSetDistricts.add(effectiveScope.district);
    }
    if (effectiveScope.authority) {
      filterSetAuthorities.clear();
      filterSetAuthorities.add(effectiveScope.authority);
    }

    const matchedEvents = scopedEvents.filter((ev) => recordMatchesQueryFilters(ev, qFilters, areaRules));

    const curEvents = [];
    const prevEvents = [];
    for (let i = 0; i < matchedEvents.length; i += 1) {
      const ev = matchedEvents[i];
      const ms = Date.parse(ev.occurredAt);
      if (!Number.isFinite(ms)) continue;
      if (ms >= curStartMs && ms < curEndMs) curEvents.push(ev);
      else if (ms >= prevStartMs && ms < prevEndMs) prevEvents.push(ev);
    }

    const curCreate = curEvents.filter((e) => e.kind === 'create' && e.countable);
    const prevCreate = prevEvents.filter((e) => e.kind === 'create' && e.countable);
    const curDelete = curEvents.filter((e) => e.kind === 'delete' && e.countable);
    const prevDelete = prevEvents.filter((e) => e.kind === 'delete' && e.countable);
    const curUpdateAll = curEvents.filter((e) => e.kind === 'update');
    const prevUpdateAll = prevEvents.filter((e) => e.kind === 'update');
    const curUpdateCounted = curUpdateAll.filter((e) => e.countable);
    const prevUpdateCounted = prevUpdateAll.filter((e) => e.countable);
    const curUncountedUpdates = curUpdateAll.filter((e) => !e.countable);

    const cov = snapshot.coverage || {};
    const curCreateComplete = isRangeCompleteForKind(cov, 'create', curStartMs, curEndMs, curEvents);
    const prevCreateComplete = isRangeCompleteForKind(cov, 'create', prevStartMs, prevEndMs, prevEvents);
    const curUpdateComplete = isRangeCompleteForKind(cov, 'update', curStartMs, curEndMs, curEvents);
    const prevUpdateComplete = isRangeCompleteForKind(cov, 'update', prevStartMs, prevEndMs, prevEvents);
    const curDeleteComplete = isRangeCompleteForKind(cov, 'delete', curStartMs, curEndMs, curEvents);
    const prevDeleteComplete = isRangeCompleteForKind(cov, 'delete', prevStartMs, prevEndMs, prevEvents);

    // Distinct edited water sources across ALL update rows in current period (counted + legacy).
    const distinctCurSources = new Set();
    let hasMissingInstanceKey = false;
    curUpdateAll.forEach((ev) => {
      if (ev.sourceInstanceKey) distinctCurSources.add(ev.sourceInstanceKey);
      else hasMissingInstanceKey = true;
    });
    const updatedSourcesFrom = cov.updatedSources?.from || cov.update?.from || null;
    const updatedSourcesComplete =
      (cov.updatedSources?.complete !== false) &&
      (!updatedSourcesFrom || curStartMs >= Date.parse(updatedSourcesFrom)) &&
      !(Array.isArray(cov.missingSheets) && cov.missingSheets.includes('audit')) &&
      !hasMissingInstanceKey;

    const totals = {
      created: {
        count: curCreate.length,
        delta: curCreateComplete && prevCreateComplete ? curCreate.length - prevCreate.length : null,
        complete: curCreateComplete,
      },
      updated: {
        count: curUpdateCounted.length,
        delta: curUpdateComplete && prevUpdateComplete ? curUpdateCounted.length - prevUpdateCounted.length : null,
        complete: curUpdateComplete,
        uncountedFieldChanges: curUncountedUpdates.reduce((s, e) => s + Math.max(1, (e.changes || []).length), 0),
      },
      updatedSources: {
        count: distinctCurSources.size,
        complete: updatedSourcesComplete,
      },
      deleted: {
        count: curDelete.length,
        delta: curDeleteComplete && prevDeleteComplete ? curDelete.length - prevDelete.length : null,
        complete: curDeleteComplete,
      },
    };

    // Trend buckets
    const trendMap = new Map(
      periods.buckets.map((b) => [b, { bucket: b, created: 0, updated: 0, deleted: 0 }]),
    );
    curEvents.forEach((ev) => {
      if (!ev.countable) return;
      const b = bucketForOccurredAt(ev.occurredAt, period);
      const slot = b && trendMap.get(b);
      if (!slot) return;
      if (ev.kind === 'create') slot.created += 1;
      else if (ev.kind === 'update') slot.updated += 1;
      else if (ev.kind === 'delete') slot.deleted += 1;
    });
    const trend = Array.from(trendMap.values());

    // Breakdown byArea & byType & byField (over countable events for counts; byField over all update changes)
    const areaMap = new Map();
    const typeMap = new Map();
    const fieldMap = new Map();

    function bumpGroup(map, key) {
      if (!map.has(key)) map.set(key, { label: key, created: 0, updated: 0, deleted: 0, total: 0 });
      return map.get(key);
    }

    curEvents.forEach((ev) => {
      if (ev.kind === 'update') {
        (ev.changes || []).forEach((ch) => {
          const fk = ch.field || 'unknown';
          if (!fieldMap.has(fk)) fieldMap.set(fk, { field: fk, label: ch.label || FIELD_LABELS_TH[fk] || fk, count: 0 });
          fieldMap.get(fk).count += 1;
        });
      }
      if (!ev.countable) return;
      const aLbl = areaDisplayLabel(ev.area, effectiveScope, areaRules);
      const tLbl = ev.waterType || 'ไม่ระบุ';
      const ag = bumpGroup(areaMap, aLbl);
      const tg = bumpGroup(typeMap, tLbl);
      const prop = ev.kind === 'create' ? 'created' : ev.kind === 'update' ? 'updated' : 'deleted';
      ag[prop] += 1;
      ag.total += 1;
      tg[prop] += 1;
      tg.total += 1;
    });

    const byArea = Array.from(areaMap.values()).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'th'));
    const byType = Array.from(typeMap.values()).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'th'));
    const byField = Array.from(fieldMap.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

    // Event detail table filtering & pagination
    const drillEvents = curEvents.filter((ev) => {
      if (kindFilter && ev.kind !== kindFilter) return false;
      if (bucketFilter && bucketForOccurredAt(ev.occurredAt, period) !== bucketFilter) return false;
      if (fieldFilter && !(ev.changes || []).some((c) => c.field === fieldFilter)) return false;
      return true;
    });

    const pageItems = drillEvents.slice(offset, offset + PAGE_SIZE).map(sanitizeEventForResponse);
    const nextCursor = offset + pageItems.length < drillEvents.length ? String(offset + pageItems.length) : null;

    return jsonResponse(200, {
      scope: {
        type: effectiveScope.type,
        slug: effectiveScope.slug,
        name: effectiveScope.name,
      },
      range: { start: periods.range.start, end: periods.range.end, period: periods.period, anchor: periods.anchor },
      previousRange: { start: periods.previousRange.start, end: periods.previousRange.end },
      updatedAt: snapshot.generatedAt || null,
      coverage: snapshot.coverage || {},
      totals,
      trend,
      byArea,
      byType,
      byField,
      events: {
        total: drillEvents.length,
        pageSize: PAGE_SIZE,
        cursor: String(offset),
        nextCursor,
        items: pageItems,
      },
      pending: {
        total: scopedPending.length,
        items: scopedPending.map(sanitizePendingForResponse),
      },
      filters: {
        districts: Array.from(filterSetDistricts).sort((a, b) => a.localeCompare(b, 'th')),
        authorities: Array.from(filterSetAuthorities).sort((a, b) => a.localeCompare(b, 'th')),
        tambons: Array.from(filterSetTambons).sort((a, b) => a.localeCompare(b, 'th')),
        waterTypes: Array.from(filterSetTypes).sort((a, b) => a.localeCompare(b, 'th')),
      },
    });
  };
}
