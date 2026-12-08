import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { maskUserId } from './superadmin-store.mjs';

export const PAGE_SIZE = 50;

export const ACTION_LABELS_TH = Object.freeze({
  CREATE: 'เพิ่ม',
  UPDATE: 'แก้ไข',
  DELETE_REQUEST: 'ขอลบ',
  DELETE_CANCEL: 'ยกเลิกคำขอลบ',
  DELETE_APPROVE: 'อนุมัติลบ',
  DELETE_REJECT: 'ไม่อนุมัติ',
  DELETED: 'ลบ',
  LOGIN: 'เข้าระบบ admin',
  BIND: 'ผูก SA',
  ADMIN_REMOVE: 'ถอด SA',
  INVITE_CREATE: 'ออกรหัสเชิญ',
  INVITE_REVOKE: 'ยกเลิกรหัสเชิญ',
  ACCOUNT_CREATE: 'สร้างบัญชี',
  ACCOUNT_RESET: 'รีเซ็ตรหัส',
  ACCOUNT_DISABLE: 'ปิดใช้งาน',
  ACCOUNT_ENABLE: 'เปิดใช้งาน',
});

const LABEL_TO_CODE = Object.freeze(
  Object.fromEntries(Object.entries(ACTION_LABELS_TH).map(([code, label]) => [label, code])),
);

const FALLBACK_DISTRICT_TAMBONS = Object.freeze({
  'เมืองพะเยา': Object.freeze([
    'แม่กา', 'แม่นาเรือ', 'แม่ใส', 'บ้านตุ่น', 'บ้านสาง', 'สันป่าม่วง',
    'บ้านต๋อม', 'บ้านต๊ำ', 'ท่าจำปี', 'เทศบาลเมือง', 'แม่ปืม', 'บ้านใหม่', 'จำป่าหวาย',
  ]),
  'แม่ใจ': Object.freeze(['เจริญราษฎร์', 'แม่สุก', 'ป่าแฝก', 'บ้านเหล่า', 'แม่ใจ', 'ศรีถ้อย']),
  'ดอกคำใต้': Object.freeze([
    'สว่างอารมณ์', 'บุญเกิด', 'ดอกคำใต้', 'ดอนศรีชุม', 'คือเวียง',
    'บ้านปิน', 'บ้านถ้ำ', 'สันโค้ง',
  ]),
  'ภูกามยาว': Object.freeze(['แม่อิง', 'ดงเจน']),
});

function loadAreaHelper() {
  try {
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const code = fs.readFileSync(path.join(rootDir, 'site/assets/area-responsibility.js'), 'utf8');
    const ctx = { window: {} };
    vm.runInNewContext(code, ctx, { filename: 'area-responsibility.js' });
    if (ctx.window && ctx.window.AreaResponsibility) {
      return ctx.window.AreaResponsibility;
    }
  } catch {
    // Fallback below when running inside a bundled function without asset files
  }
  return null;
}

const AREA_HELPER = loadAreaHelper();

export const DISTRICT_TAMBONS = AREA_HELPER && AREA_HELPER.DISTRICT_TAMBONS
  ? AREA_HELPER.DISTRICT_TAMBONS
  : FALLBACK_DISTRICT_TAMBONS;

const TAMBON_TO_DISTRICT = new Map();
for (const [district, tambons] of Object.entries(DISTRICT_TAMBONS)) {
  for (const t of tambons) {
    TAMBON_TO_DISTRICT.set(t, district);
  }
}

export function canonicalTambon(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if (AREA_HELPER && typeof AREA_HELPER.canonicalTambon === 'function') {
    return AREA_HELPER.canonicalTambon(s) || s;
  }
  if (s === 'บ้านปิ่น') return 'บ้านปิน';
  if (s === 'เทศบาลเมืองพะเยา') return 'เทศบาลเมือง';
  return s;
}

export function districtForTambon(tambon) {
  const canon = canonicalTambon(tambon);
  if (!canon) return '';
  if (AREA_HELPER && typeof AREA_HELPER.districtForTambon === 'function') {
    return AREA_HELPER.districtForTambon(canon) || '';
  }
  return TAMBON_TO_DISTRICT.get(canon) || '';
}

const FIELD_LABELS = Object.freeze({
  WaterType: 'ประเภทแหล่งน้ำ',
  Tambon: 'ตำบล',
  Moo: 'หมู่ที่',
  VillageName: 'หมู่บ้าน',
  WaterName: 'ชื่อแหล่งน้ำ',
  Problem: 'สภาพปัญหา',
  StructureStatus: 'สถานะโครงสร้าง',
  LocalAuthority: 'อปท. รับผิดชอบ',
  Status: 'สถานะตรวจรับ',
  Width: 'ความกว้าง (ม.)',
  Length: 'ความยาว (ม.)',
  Depth: 'ความลึก (ม.)',
  DepthNet: 'ความลึกน้ำคงเหลือ (ม.)',
  Volumn: 'ปริมาตร (ลบ.ม.)',
  Volume: 'ปริมาตร (ลบ.ม.)',
  XY: 'พิกัด',
  EndXY: 'พิกัดปลายทาง',
  Distance: 'ระยะทาง (ม.)',
  WaterOwner: 'หน่วยงาน/ผู้ดูแล',
  MobilePhone: 'เบอร์โทร',
  Image: 'รูปภาพ',
  LinkImage: 'ลิงก์ภาพถ่าย',
  Note: 'หมายเหตุ',
});

const META = Symbol('logMeta');

function safeMaskedActor(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if (s.includes('…')) return s;
  return maskUserId(s);
}

function makeTarget(id, name, tambon) {
  const cleanTambon = canonicalTambon(tambon);
  return {
    id: String(id || ''),
    name: String(name || ''),
    tambon: cleanTambon,
    district: cleanTambon ? districtForTambon(cleanTambon) : '',
  };
}

function attachMeta(row, meta) {
  Object.defineProperty(row, META, {
    value: meta,
    enumerable: false,
    configurable: true,
  });
  return row;
}

function readMeta(row) {
  if (row && row[META]) return row[META];
  const code = LABEL_TO_CODE[row && row.action] || String((row && row.action) || '');
  const ms = Date.parse((row && row.at) || '');
  return {
    code,
    source: row && row.system === 'admin' ? 'blob' : 'audit',
    requestId: '',
    waterId: (row && row.target && row.target.id) || '',
    ms: Number.isFinite(ms) ? ms : 0,
    actorKey: `${(row && row.actorMasked) || ''}|${(row && row.actorAccount) || ''}|${(row && row.actorName) || ''}`,
  };
}

function stripLogRow(row) {
  return {
    at: row.at,
    system: row.system,
    action: row.action,
    actorName: row.actorName,
    actorMasked: row.actorMasked,
    actorAccount: row.actorAccount,
    target: {
      id: row.target.id,
      name: row.target.name,
      tambon: row.target.tambon,
      district: row.target.district,
    },
    changes: Array.isArray(row.changes) ? row.changes.map((c) => ({ ...c })) : [],
    note: row.note,
  };
}

export function normalizeSheetRow(raw = {}) {
  const code = String(raw.action || '').trim().toUpperCase();
  const action = ACTION_LABELS_TH[code] || code;
  const account = String(raw.actorAccount || '').trim();
  const actorName = String(raw.actorName || '').trim()
    || (account.startsWith('superadmin:') ? account.slice('superadmin:'.length) : '');
  const actorMasked = safeMaskedActor(raw.actorLineUserId || '');
  const field = String(raw.field || '').trim();

  let changes = [];
  if (code === 'UPDATE' && field) {
    if (field === 'MobilePhone') {
      changes = [{ field: 'เบอร์โทร', from: null, to: null }];
    } else {
      changes = [{
        field: FIELD_LABELS[field] || field,
        from: raw.oldValue !== undefined ? raw.oldValue : null,
        to: raw.newValue !== undefined ? raw.newValue : null,
      }];
    }
  }

  const ms = Date.parse(raw.at || '');
  const row = {
    at: String(raw.at || ''),
    system: 'water',
    action,
    actorName,
    actorMasked,
    actorAccount: account,
    target: makeTarget(raw.waterSourceId, raw.waterName, raw.tambon),
    changes,
    note: String(raw.reason || ''),
  };

  return attachMeta(row, {
    code,
    source: String(raw.source || 'audit'),
    requestId: String(raw.requestId || ''),
    waterId: String(raw.waterSourceId || ''),
    ms: Number.isFinite(ms) ? ms : 0,
    actorKey: `${actorMasked}|${account}|${actorName}`,
  });
}

export function normalizeAdminAudit(event = {}) {
  const code = String(event.action || '').trim().toUpperCase();
  const action = ACTION_LABELS_TH[code] || code;
  const detail = event.detail && typeof event.detail === 'object' ? event.detail : {};
  const actorMasked = safeMaskedActor(event.actor || '');
  const actorName = String(event.actorName || '').trim();

  let target = makeTarget('', '', '');
  let note = '';
  const requestId = typeof detail.requestId === 'string' ? detail.requestId : '';

  if (code === 'DELETE_APPROVE' || code === 'DELETE_REJECT') {
    target = makeTarget(detail.waterSourceId || '', detail.waterName || '', detail.tambon || '');
    note = requestId || '';
  } else if (code === 'BIND' && detail.addedBy) {
    note = `เพิ่มโดย: ${detail.addedBy}`;
  } else if (code === 'ADMIN_REMOVE' && detail.target) {
    note = `เป้าหมาย: ${safeMaskedActor(detail.target)}`;
  } else if ((code === 'INVITE_CREATE' || code === 'INVITE_REVOKE') && detail.id) {
    note = `รหัสอ้างอิง #${detail.id}`;
  } else if (code === 'ACCOUNT_CREATE' || code === 'ACCOUNT_RESET' || code === 'ACCOUNT_DISABLE' || code === 'ACCOUNT_ENABLE') {
    if (detail.username) target = makeTarget('', detail.username, '');
    note = [detail.areaCode ? `พื้นที่: ${detail.areaCode}` : '', detail.sheet ? `ชีต: ${detail.sheet}` : ''].filter(Boolean).join(' · ');
  }

  const ms = Date.parse(event.at || '');
  const row = {
    at: String(event.at || ''),
    system: 'admin',
    action,
    actorName,
    actorMasked,
    actorAccount: 'superadmin',
    target,
    changes: [],
    note,
  };

  return attachMeta(row, {
    code,
    source: 'blob',
    requestId,
    waterId: target.id,
    ms: Number.isFinite(ms) ? ms : 0,
    actorKey: `${actorMasked}|superadmin|${actorName}`,
  });
}

const FOLD_WINDOW_MS = 120 * 1000;

export function foldDuplicates(rows = []) {
  const list = Array.isArray(rows) ? rows : [];

  // Identify sheet DELETE_APPROVE / DELETE_REJECT rows by source priority
  const sheetDecisionReqIds = new Set();
  const sheetRequestApprovals = [];
  const auditApprovals = [];

  for (const r of list) {
    const m = readMeta(r);
    if (m.source !== 'blob' && (m.code === 'DELETE_APPROVE' || m.code === 'DELETE_REJECT') && m.requestId) {
      sheetDecisionReqIds.add(m.requestId);
    }
    if (m.source === 'request' && m.code === 'DELETE_APPROVE') {
      sheetRequestApprovals.push({ row: r, meta: m });
    } else if (m.source === 'audit' && m.code === 'DELETE_APPROVE') {
      auditApprovals.push({ row: r, meta: m });
    }
  }

  const primaryApprovals = sheetRequestApprovals.length > 0 ? sheetRequestApprovals : auditApprovals;

  function matchesPrimaryApproval(m) {
    for (const p of primaryApprovals) {
      if (m.requestId && p.meta.requestId && m.requestId === p.meta.requestId) return true;
      if (m.waterId && p.meta.waterId && m.waterId === p.meta.waterId && Math.abs(m.ms - p.meta.ms) <= FOLD_WINDOW_MS) {
        return true;
      }
    }
    return false;
  }

  const filtered = [];
  const seenAuditApprovals = new Set();
  for (const r of list) {
    const m = readMeta(r);
    if (m.source === 'blob' && (m.code === 'DELETE_APPROVE' || m.code === 'DELETE_REJECT')) {
      if (m.requestId && sheetDecisionReqIds.has(m.requestId)) continue;
      if (m.code === 'DELETE_APPROVE' && matchesPrimaryApproval(m)) continue;
    }
    if (m.code === 'DELETED' && matchesPrimaryApproval(m)) {
      continue;
    }
    if (m.source === 'audit' && m.code === 'DELETE_APPROVE') {
      if (sheetRequestApprovals.length > 0 && matchesPrimaryApproval(m)) {
        continue;
      }
      const sig = `${m.waterId}|${Math.floor(m.ms / FOLD_WINDOW_MS)}`;
      if (seenAuditApprovals.has(sig)) continue;
      seenAuditApprovals.add(sig);
    }
    filtered.push({ row: r, meta: m });
  }

  // Sort newest first before merging consecutive UPDATEs
  filtered.sort((a, b) => b.meta.ms - a.meta.ms);

  const out = [];
  for (const entry of filtered) {
    const { row, meta } = entry;
    const prev = out[out.length - 1];
    if (
      prev
      && meta.code === 'UPDATE'
      && prev.meta.code === 'UPDATE'
      && meta.waterId
      && meta.waterId === prev.meta.waterId
      && meta.actorKey
      && meta.actorKey === prev.meta.actorKey
      && Math.abs(prev.meta.ms - meta.ms) <= FOLD_WINDOW_MS
    ) {
      const mergedChanges = [...prev.clean.changes, ...(Array.isArray(row.changes) ? row.changes : [])];
      prev.clean.changes = mergedChanges;
      if (!prev.clean.note && row.note) prev.clean.note = row.note;
      continue;
    }
    out.push({ clean: stripLogRow(row), meta });
  }

  return out.map((e) => e.clean);
}

export function filterRows(rows = [], filters = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const system = String(filters.system || '').trim();
  const rawAction = String(filters.action || '').trim();
  const actionLabel = ACTION_LABELS_TH[rawAction.toUpperCase()] || rawAction;
  const district = String(filters.district || '').trim();
  const tambon = canonicalTambon(filters.tambon || '');
  const q = String(filters.q || '').trim().toLowerCase();

  return list.filter((r) => {
    if (system && system !== 'all' && r.system !== system) return false;
    if (actionLabel && actionLabel !== 'all' && r.action !== actionLabel) return false;
    if (district && district !== 'all' && (!r.target || r.target.district !== district)) return false;
    if (tambon && tambon !== 'all' && (!r.target || r.target.tambon !== tambon)) return false;
    if (q) {
      const haystack = [
        r.action,
        r.actorName,
        r.actorMasked,
        r.actorAccount,
        r.note,
        r.target && r.target.id,
        r.target && r.target.name,
        r.target && r.target.tambon,
        r.target && r.target.district,
        ...(Array.isArray(r.changes) ? r.changes.map((c) => `${c.field} ${c.from ?? ''} ${c.to ?? ''}`) : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function pageRows(rows = [], cursor = null, limit = PAGE_SIZE) {
  const list = Array.isArray(rows) ? rows : [];
  const parsed = Number.parseInt(String(cursor || '0'), 10);
  const offset = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  const pageSize = Math.max(1, Number(limit) || PAGE_SIZE);
  const items = list.slice(offset, offset + pageSize);
  const nextCursor = offset + pageSize < list.length ? String(offset + pageSize) : null;
  return { items, nextCursor };
}
