/**
 * Data normalization, ID-lifetime resolution, privacy filtering, and snapshot builder
 * for the staff-only Water Data Activity dashboard tab.
 */

export const SCHEMA_VERSION = 1;

export const SAFE_CHANGE_FIELDS = new Set([
  'type',
  'tambon',
  'moo',
  'village',
  'name',
  'problem',
  'structureStatus',
  'localAuthority',
  'status',
  'width',
  'length',
  'depth',
  'depthnet',
  'volume',
  'lat',
  'lng',
  'owner',
]);

export const FIELD_LABELS_TH = Object.freeze({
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
  lat: 'ละติจูด',
  lng: 'ลองจิจูด',
  owner: 'หน่วยงาน/ผู้ดูแล',
  phone: 'ข้อมูลติดต่อ',
  imglink: 'ลิงก์ภาพถ่าย',
  note: 'หมายเหตุ',
});

const FIELD_ALIASES = new Map([
  ['WaterType', 'type'], ['Type', 'type'], ['ประเภท', 'type'],
  ['Tambon', 'tambon'], ['ตำบล', 'tambon'],
  ['Moo', 'moo'], ['หมู่', 'moo'], ['หมู่ที่', 'moo'],
  ['Village', 'village'], ['หมู่บ้าน', 'village'],
  ['WaterName', 'name'], ['Name', 'name'], ['ชื่อ', 'name'], ['ชื่อแหล่งน้ำ', 'name'],
  ['Problem', 'problem'], ['ปัญหา', 'problem'], ['สภาพปัญหา', 'problem'],
  ['StructureStatus', 'structureStatus'], ['สถานะโครงสร้าง', 'structureStatus'],
  ['LocalAuthority', 'localAuthority'], ['อปท', 'localAuthority'], ['หน่วยงานรับผิดชอบ', 'localAuthority'],
  ['Status', 'status'], ['สถานะ', 'status'],
  ['Width', 'width'], ['Length', 'length'], ['Depth', 'depth'], ['DepthNet', 'depthnet'],
  ['Volume', 'volume'], ['Lat', 'lat'], ['Lng', 'lng'], ['LatLng', 'lat'],
  ['WaterOwner', 'owner'], ['Owner', 'owner'],
  ['Phone', 'phone'], ['Tel', 'phone'], ['เบอร์โทร', 'phone'],
  ['ImgLink', 'imglink'], ['Note', 'note'],
]);

const CURATED_DELETE_REASONS = [
  'ข้อมูลซ้ำซ้อน',
  'บันทึกผิดพื้นที่/ผิดประเภท',
  'รื้อถอน/ไม่มีอยู่จริง',
  'แหล่งน้ำถูกยุบ/ถมพื้นที่',
  'ทดสอบระบบ',
];

const SOURCE_REASON_RE = /^(?:ลบโดย|อนุมัติ(?:คำขอลบ)?โดย|deleted\s+by\b)/i;
const PHONE_RE = /(?:\+66|0)[689]\d{1}[-\s]?\d{3}[-\s]?\d{4}|\b\d{9,10}\b/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const LINE_ID_RE = /(?:^|[^A-Za-z0-9_])U[0-9a-f]{32,}\b/i;

const BKK_OFFSET_MS = 7 * 3600 * 1000;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatUtcMsAsBangkokIso(utcMs) {
  const bkk = new Date(utcMs + BKK_OFFSET_MS);
  const y = bkk.getUTCFullYear();
  const m = pad2(bkk.getUTCMonth() + 1);
  const d = pad2(bkk.getUTCDate());
  const hh = pad2(bkk.getUTCHours());
  const mm = pad2(bkk.getUTCMinutes());
  const ss = pad2(bkk.getUTCSeconds());
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}+07:00`;
}

function makeValidatedBkkIso(y, m, d, hh = 0, mm = 0, ss = 0) {
  if (y >= 2400) y -= 543;
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) {
    return null;
  }
  const utcMs = Date.UTC(y, m - 1, d, hh, mm, ss) - BKK_OFFSET_MS;
  const check = new Date(utcMs + BKK_OFFSET_MS);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() + 1 !== m ||
    check.getUTCDate() !== d ||
    check.getUTCHours() !== hh ||
    check.getUTCMinutes() !== mm ||
    check.getUTCSeconds() !== ss
  ) {
    return null;
  }
  return formatUtcMsAsBangkokIso(utcMs);
}

/**
 * Parse ISO or Thai sheet timestamps (YYYY-MM-DD HH:mm[:ss] or DD/MM/YYYY HH:mm[:ss], BE supported)
 * and normalize to +07:00 ISO string.
 */
export function parseThailandTimestamp(input) {
  if (input === null || input === undefined || input === '') return null;
  if (input instanceof Date) {
    return Number.isFinite(input.getTime()) ? formatUtcMsAsBangkokIso(input.getTime()) : null;
  }
  const text = String(input).trim();
  if (!text) return null;

  // Explicit timezone offset or Z -> parse exact instant and format in Asia/Bangkok
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const ms = Date.parse(text);
    if (!Number.isFinite(ms)) return null;
    // Also reject impossible dates silently rolled over by V8 Date.parse if YYYY-MM-DD was invalid
    const isoHead = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    if (isoHead) {
      const y = Number(isoHead[1]);
      const m = Number(isoHead[2]);
      const d = Number(isoHead[3]);
      if (!makeValidatedBkkIso(y, m, d)) return null;
    }
    return formatUtcMsAsBangkokIso(ms);
  }

  // ISO-like without timezone: YYYY-MM-DD[T ]HH:mm[:ss]
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/.exec(text);
  if (ymd) {
    return makeValidatedBkkIso(
      Number(ymd[1]),
      Number(ymd[2]),
      Number(ymd[3]),
      ymd[4] ? Number(ymd[4]) : 0,
      ymd[5] ? Number(ymd[5]) : 0,
      ymd[6] ? Number(ymd[6]) : 0,
    );
  }

  // Thai/local slash date: DD/MM/YYYY [HH:mm[:ss]]
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if (dmy) {
    return makeValidatedBkkIso(
      Number(dmy[3]),
      Number(dmy[2]),
      Number(dmy[1]),
      dmy[4] ? Number(dmy[4]) : 0,
      dmy[5] ? Number(dmy[5]) : 0,
      dmy[6] ? Number(dmy[6]) : 0,
    );
  }

  return null;
}

function cleanText(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).replace(/\s+/g, ' ').trim();
  return s || null;
}

function containsPii(text) {
  return PHONE_RE.test(text) || EMAIL_RE.test(text) || LINE_ID_RE.test(text);
}

function redactFreeText(value) {
  const s = cleanText(value);
  if (!s) return null;
  return containsPii(s) ? '[ข้อมูลส่วนบุคคลถูกคัดกรอง]' : s;
}

/**
 * Normalize DeleteReason into `{ kind: 'reason'|'source'|'unspecified', label }`.
 * Strict allowlist: never echoes trailing suffixes or arbitrary sheet free text.
 */
export function sanitizeDeleteReason(raw) {
  const text = cleanText(raw);
  if (!text || text === '-' || text === 'ไม่มีเหตุผล') {
    return { kind: 'unspecified', label: 'ไม่ระบุเหตุผล' };
  }
  if (/^(?:อนุมัติ(?:คำขอลบ)?โดย|approved\s+by\b)/i.test(text)) {
    return { kind: 'source', label: 'อนุมัติคำขอลบโดยผู้ดูแลระบบ' };
  }
  if (/^(?:ลบโดยเจ้าหน้าที่|deleted\s+by\s+staff\b)/i.test(text)) {
    return { kind: 'source', label: 'ลบโดยเจ้าหน้าที่' };
  }
  if (/^(?:ลบโดยผู้ดูแลระบบ|ลบโดยแอดมิน|deleted\s+by\s+admin\b)/i.test(text)) {
    return { kind: 'source', label: 'ลบโดยผู้ดูแลระบบ' };
  }
  if (SOURCE_REASON_RE.test(text)) {
    return { kind: 'source', label: 'ลบโดยระบบ' };
  }
  if (containsPii(text)) {
    return { kind: 'reason', label: 'ระบุเหตุผลอื่น (คัดกรองแล้ว)' };
  }
  const curated = CURATED_DELETE_REASONS.find((item) => text.includes(item));
  return { kind: 'reason', label: curated || 'ระบุเหตุผลอื่น (คัดกรองแล้ว)' };
}

function pick(row, keys) {
  if (!row || typeof row !== 'object') return undefined;
  for (let i = 0; i < keys.length; i += 1) {
    const v = row[keys[i]];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

function normalizeId(row) {
  const raw = pick(row, ['sourceId', 'WaterSourceId', 'waterSourceId', 'RowId', 'rowId', 'id', 'ID', 'waterId', 'recordId', 'targetId']);
  if (raw === undefined) return null;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? String(Math.trunc(num)) : cleanText(raw);
}

function normalizeMoo(value) {
  const text = cleanText(value);
  if (!text) return null;
  const m = /\d+/.exec(text);
  return m ? Number(m[0]) : null;
}

function normalizeArea(row) {
  if (!row || typeof row !== 'object') return { tambon: null, moo: null, localAuthority: null };
  const areaObj = row.area && typeof row.area === 'object' ? row.area : row;
  const tambon = redactFreeText(pick(areaObj, ['tambon', 'Tambon', 'ตำบล']));
  const moo = normalizeMoo(pick(areaObj, ['moo', 'Moo', 'หมู่', 'หมู่ที่']));
  const localAuthority = redactFreeText(pick(areaObj, ['localAuthority', 'LocalAuthority', 'authority', 'อปท']));
  return {
    tambon: tambon === '[ข้อมูลส่วนบุคคลถูกคัดกรอง]' ? null : tambon,
    moo,
    localAuthority: localAuthority === '[ข้อมูลส่วนบุคคลถูกคัดกรอง]' ? null : localAuthority,
  };
}

function mergeArea(primary, fallback) {
  const a = primary || {};
  const b = fallback || {};
  return {
    tambon: a.tambon || b.tambon || null,
    moo: a.moo ?? b.moo ?? null,
    localAuthority: a.localAuthority || b.localAuthority || null,
  };
}

function normalizeFieldName(raw) {
  const text = cleanText(raw);
  if (!text) return 'unknown';
  return FIELD_ALIASES.get(text) || text;
}

function sanitizeChangeValue(field, val) {
  if (val === undefined || val === null || val === '') return null;
  if (!SAFE_CHANGE_FIELDS.has(field)) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'boolean') return val;
  return redactFreeText(val);
}

function extractChangesFromAuditRow(row) {
  if (Array.isArray(row.changes) && row.changes.length) {
    return row.changes.map((c) => {
      const field = normalizeFieldName(c.field || c.FieldChanged || c.fieldChanged || c.Field || c.column);
      const allowed = SAFE_CHANGE_FIELDS.has(field);
      return {
        field,
        label: FIELD_LABELS_TH[field] || field,
        oldValue: allowed ? sanitizeChangeValue(field, c.oldValue ?? c.old ?? c.OldValue) : null,
        newValue: allowed ? sanitizeChangeValue(field, c.newValue ?? c.new ?? c.NewValue) : null,
        redacted: !allowed,
      };
    });
  }
  const rawField = pick(row, ['field', 'FieldChanged', 'fieldChanged', 'Field', 'column', 'Column', 'changedField']);
  if (!rawField) return [];
  const field = normalizeFieldName(rawField);
  const allowed = SAFE_CHANGE_FIELDS.has(field);
  return [{
    field,
    label: FIELD_LABELS_TH[field] || field,
    oldValue: allowed ? sanitizeChangeValue(field, pick(row, ['oldValue', 'OldValue', 'old', 'before'])) : null,
    newValue: allowed ? sanitizeChangeValue(field, pick(row, ['newValue', 'NewValue', 'new', 'after'])) : null,
    redacted: !allowed,
  }];
}

function isSucceededArchive(row) {
  const status = cleanText(pick(row, ['DeleteStatus', 'deleteStatus', 'status', 'Status']));
  if (!status) return true;
  const low = status.toLowerCase();
  return !(
    low.includes('pending') ||
    low.includes('reject') ||
    low.includes('cancel') ||
    low.includes('fail') ||
    low.includes('รออนุมัติ') ||
    low.includes('รอพิจารณา') ||
    low.includes('ไม่อนุมัติ') ||
    low.includes('ปฏิเสธ') ||
    low.includes('ยกเลิก') ||
    low.includes('ล้มเหลว')
  );
}

function isPendingDeleteRequest(row) {
  const status = cleanText(pick(row, ['status', 'Status', 'requestStatus']));
  if (!status) return true;
  const low = status.toLowerCase();
  return low === 'pending' || low.includes('รอ');
}

function makeInstanceKey(sourceId, createdAt) {
  if (!sourceId || !createdAt) return null;
  return `${sourceId}@${createdAt}`;
}

/**
 * Transform normalized source arrays into an authorization-neutral activity snapshot.
 */
export function buildActivitySnapshot(sources = {}, coverage = {}, generatedAt = new Date().toISOString()) {
  const current = Array.isArray(sources.current) ? sources.current : [];
  const archived = Array.isArray(sources.archived) ? sources.archived : [];
  const audit = Array.isArray(sources.audit) ? sources.audit : [];
  const pendingRows = Array.isArray(sources.pending) ? sources.pending : [];

  const genIso = parseThailandTimestamp(generatedAt) || formatUtcMsAsBangkokIso(Date.now());
  const lifetimesByKey = new Map();
  const lifetimesById = new Map();
  let missingCreatedCount = 0;

  function registerLifetime(rec) {
    const sourceId = normalizeId(rec);
    const createdAt = parseThailandTimestamp(pick(rec, ['createdAt', 'DateTime', 'dateTime', 'dt']));
    const name = redactFreeText(pick(rec, ['name', 'WaterName', 'Name', 'ชื่อแหล่งน้ำ']));
    const waterType = redactFreeText(pick(rec, ['waterType', 'type', 'WaterType', 'Type', 'ประเภท']));
    const area = normalizeArea(rec);
    if (!sourceId || !createdAt) {
      missingCreatedCount += 1;
      return null;
    }
    const key = makeInstanceKey(sourceId, createdAt);
    const existing = lifetimesByKey.get(key);
    if (existing) {
      existing.name = existing.name || name;
      existing.waterType = existing.waterType || waterType;
      existing.area = mergeArea(existing.area, area);
      return existing;
    }
    const lt = {
      sourceId,
      createdAt,
      deletedAt: null,
      sourceInstanceKey: key,
      name,
      waterType,
      area,
    };
    lifetimesByKey.set(key, lt);
    if (!lifetimesById.has(sourceId)) lifetimesById.set(sourceId, []);
    lifetimesById.get(sourceId).push(lt);
    return lt;
  }

  // Register active rows first so canonical current metadata takes priority on shared (id, DateTime).
  for (let i = 0; i < current.length; i += 1) {
    registerLifetime(current[i]);
  }

  const archivedDeletes = [];
  for (let i = 0; i < archived.length; i += 1) {
    const row = archived[i];
    if (!isSucceededArchive(row)) continue;
    const deletedAt = parseThailandTimestamp(pick(row, ['deletedAt', 'DeletedAt', 'Timestamp', 'timestamp']));
    if (!deletedAt) continue;
    const lt = registerLifetime(row);
    if (lt && (!lt.deletedAt || deletedAt > lt.deletedAt)) {
      lt.deletedAt = deletedAt;
    }
    archivedDeletes.push({
      row,
      sourceId: normalizeId(row),
      sourceInstanceKey: lt ? lt.sourceInstanceKey : null,
      deletedAt,
      name: (lt && lt.name) || redactFreeText(pick(row, ['name', 'WaterName', 'Name', 'ชื่อแหล่งน้ำ'])),
      waterType: (lt && lt.waterType) || redactFreeText(pick(row, ['waterType', 'type', 'WaterType', 'Type', 'ประเภท'])),
      area: mergeArea(normalizeArea(row), lt && lt.area),
      deleteReason: sanitizeDeleteReason(pick(row, ['deleteReason', 'DeleteReason', 'reason', 'Reason'])),
    });
  }

  // Sort lifetimes per ID chronologically for audit-time interval lookup.
  lifetimesById.forEach((list) => {
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  });

  function resolveLifetimeForAudit(sourceId, occurredAt) {
    if (!sourceId || !occurredAt) return null;
    const list = lifetimesById.get(sourceId);
    if (!list || !list.length) return null;
    const occMs = Date.parse(occurredAt);
    const matches = list.filter((lt) => {
      const cMs = Date.parse(lt.createdAt);
      if (occMs < cMs) return false;
      if (lt.deletedAt) {
        const dMs = Date.parse(lt.deletedAt);
        if (occMs > dMs) return false;
      }
      return true;
    });
    return matches.length === 1 ? matches[0] : null;
  }

  const events = [];

  // 1. Create events (one per distinct (id, DateTime) lifetime).
  lifetimesByKey.forEach((lt) => {
    events.push({
      eventId: `create:${lt.sourceInstanceKey}`,
      kind: 'create',
      occurredAt: lt.createdAt,
      sourceId: lt.sourceId,
      sourceInstanceKey: lt.sourceInstanceKey,
      name: lt.name,
      area: lt.area,
      waterType: lt.waterType,
      changes: [],
      countable: true,
      deleteReason: null,
    });
  });

  // 2. Delete events (succeeded archive rows).
  archivedDeletes.forEach((del, idx) => {
    const idPart = del.sourceInstanceKey || `${del.sourceId || 'unknown'}@${del.deletedAt}#${idx}`;
    events.push({
      eventId: `delete:${idPart}`,
      kind: 'delete',
      occurredAt: del.deletedAt,
      sourceId: del.sourceId,
      sourceInstanceKey: del.sourceInstanceKey,
      name: del.name,
      area: del.area,
      waterType: del.waterType,
      changes: [],
      countable: true,
      deleteReason: del.deleteReason,
    });
  });

  // 3. Update events from AuditLog (group by OperationId; legacy rows without OperationId stay uncountable).
  const groupedUpdates = new Map();
  let ungroupedUpdateCount = 0;
  let unresolvedAuditSourceCount = 0;

  audit.forEach((row, idx) => {
    const action = cleanText(pick(row, ['action', 'Action', 'eventType', 'EventType']));
    if (action && action !== 'UPDATE_WATER_RESOURCE') return;
    const occurredAt = parseThailandTimestamp(pick(row, ['occurredAt', 'Timestamp', 'timestamp', 'DateTime']));
    if (!occurredAt) return;
    const sourceId = normalizeId(row);
    const opId = cleanText(pick(row, ['operationId', 'OperationId', 'opId']));
    const lt = resolveLifetimeForAudit(sourceId, occurredAt);
    const explicitKey = cleanText(row.sourceInstanceKey);
    const sourceInstanceKey = (lt && lt.sourceInstanceKey) || explicitKey || null;
    if (!sourceInstanceKey) unresolvedAuditSourceCount += 1;

    const area = mergeArea(normalizeArea(row), lt && lt.area);
    const name = redactFreeText(pick(row, ['name', 'WaterName', 'Name'])) || (lt && lt.name) || null;
    const waterType = redactFreeText(pick(row, ['waterType', 'type', 'WaterType', 'Type'])) || (lt && lt.waterType) || null;
    const rowChanges = extractChangesFromAuditRow(row);

    if (opId) {
      const groupKey = `${opId}::${sourceId || 'none'}`;
      let grp = groupedUpdates.get(groupKey);
      if (!grp) {
        grp = {
          eventId: `update:op:${groupKey}`,
          kind: 'update',
          occurredAt,
          sourceId,
          sourceInstanceKey,
          name,
          area,
          waterType,
          changes: [],
          countable: true,
          deleteReason: null,
        };
        groupedUpdates.set(groupKey, grp);
      } else if (occurredAt < grp.occurredAt) {
        grp.occurredAt = occurredAt;
      }
      grp.area = mergeArea(grp.area, area);
      grp.name = grp.name || name;
      grp.waterType = grp.waterType || waterType;
      for (let i = 0; i < rowChanges.length; i += 1) grp.changes.push(rowChanges[i]);
    } else {
      ungroupedUpdateCount += 1;
      events.push({
        eventId: `update:legacy:${idx}:${sourceId || 'unknown'}:${occurredAt}`,
        kind: 'update',
        occurredAt,
        sourceId,
        sourceInstanceKey,
        name,
        area,
        waterType,
        changes: rowChanges,
        countable: false,
        deleteReason: null,
      });
    }
  });

  groupedUpdates.forEach((grp) => {
    events.push(grp);
  });

  // Sort newest-first, deterministic tie-break by eventId.
  events.sort((a, b) => {
    if (a.occurredAt !== b.occurredAt) return a.occurredAt > b.occurredAt ? -1 : 1;
    return a.eventId.localeCompare(b.eventId);
  });

  // 4. Pending delete requests (kept separate from historical events).
  const pending = [];
  pendingRows.forEach((row, idx) => {
    if (!isPendingDeleteRequest(row)) return;
    const sourceId = normalizeId(row);
    const requestedAt = parseThailandTimestamp(pick(row, ['requestedAt', 'RequestedAt', 'Timestamp', 'timestamp', 'DateTime'])) || genIso;
    const lt = resolveLifetimeForAudit(sourceId, requestedAt);
    pending.push({
      requestId: cleanText(pick(row, ['requestId', 'RequestId', 'id', 'ID'])) || `pending:${idx}`,
      sourceId,
      sourceInstanceKey: (lt && lt.sourceInstanceKey) || null,
      requestedAt,
      name: redactFreeText(pick(row, ['name', 'WaterName', 'Name'])) || (lt && lt.name) || null,
      area: mergeArea(normalizeArea(row), lt && lt.area),
      waterType: redactFreeText(pick(row, ['waterType', 'type', 'WaterType', 'Type'])) || (lt && lt.waterType) || null,
      deleteReason: sanitizeDeleteReason(pick(row, ['deleteReason', 'DeleteReason', 'reason', 'Reason'])),
      status: 'pending',
    });
  });

  pending.sort((a, b) => (a.requestedAt !== b.requestedAt ? (a.requestedAt > b.requestedAt ? -1 : 1) : a.requestId.localeCompare(b.requestId)));

  const cov = coverage && typeof coverage === 'object' ? coverage : {};
  const sheetsCov = cov.sheets && typeof cov.sheets === 'object' ? cov.sheets : {};
  const missingAnySheet = ['current', 'archived', 'audit', 'pending'].some((k) => sheetsCov[k] === false);

  const normalizedCoverage = {
    create: {
      complete: cov.create?.complete ?? (sheetsCov.current !== false && sheetsCov.archived !== false && missingCreatedCount === 0),
      from: parseThailandTimestamp(cov.create?.from) || null,
    },
    update: {
      complete: cov.update?.complete ?? (sheetsCov.audit !== false && ungroupedUpdateCount === 0),
      from: parseThailandTimestamp(cov.update?.from) || null,
      hasLegacyUngrouped: ungroupedUpdateCount > 0,
    },
    delete: {
      complete: cov.delete?.complete ?? (sheetsCov.archived !== false),
      from: parseThailandTimestamp(cov.delete?.from) || null,
    },
    updatedSources: {
      complete: cov.updatedSources?.complete ?? (sheetsCov.audit !== false && unresolvedAuditSourceCount === 0),
      unresolvedCount: unresolvedAuditSourceCount,
    },
    missingSheets: ['current', 'archived', 'audit', 'pending'].filter((k) => sheetsCov[k] === false || missingAnySheet && sheetsCov[k] === false),
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: genIso,
    coverage: normalizedCoverage,
    events,
    pending,
  };
}
