/**
 * Authenticated POST /api/waterresources/activity/sync endpoint.
 * Validates source payload & coverage, transforms via buildActivitySnapshot,
 * and atomically writes into isolated Blob store `water-activity-cache`.
 */

import {
  isAuthorizedSyncRequest,
  jsonResponse,
  MAX_BLOB_BYTES,
} from '../lib/water-store.mjs';
import {
  buildActivitySnapshot,
  parseThailandTimestamp,
} from '../lib/water-activity-data.mjs';
import { createActivityStore } from '../lib/water-activity-store.mjs';

const REQUIRED_SHEETS = ['current', 'archived', 'audit', 'pending'];
const COVERAGE_KEYS = ['create', 'update', 'delete', 'updatedSources'];
const EXPLICIT_TZ_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const BKK_OFFSET_MS = 7 * 3600 * 1000;

const ID_KEYS = [
  'sourceId',
  'WaterSourceId',
  'waterSourceId',
  'RowId',
  'rowId',
  'id',
  'ID',
  'waterId',
  'recordId',
  'targetId',
];
const AREA_KEYS = [
  'tambon',
  'Tambon',
  'ตำบล',
  'moo',
  'Moo',
  'หมู่',
  'หมู่ที่',
  'localAuthority',
  'LocalAuthority',
  'authority',
  'อปท',
];
const NAME_KEYS = ['name', 'WaterName', 'Name', 'ชื่อแหล่งน้ำ'];
const WATER_TYPE_KEYS = ['waterType', 'type', 'WaterType', 'Type', 'ประเภท'];
const CREATED_AT_KEYS = ['createdAt', 'DateTime', 'dateTime', 'dt'];
const DELETED_AT_KEYS = ['deletedAt', 'DeletedAt', 'Timestamp', 'timestamp'];
const DELETE_REASON_KEYS = ['deleteReason', 'DeleteReason', 'reason', 'Reason'];
const DELETE_STATUS_KEYS = ['DeleteStatus', 'deleteStatus', 'status', 'Status'];
const AUDIT_ACTION_KEYS = ['action', 'Action', 'eventType', 'EventType'];
const AUDIT_TIME_KEYS = ['occurredAt', 'Timestamp', 'timestamp', 'DateTime'];
const AUDIT_OP_KEYS = ['operationId', 'OperationId', 'opId'];
const AUDIT_FIELD_KEYS = ['field', 'FieldChanged', 'fieldChanged', 'Field', 'column', 'Column', 'changedField'];
const AUDIT_VALUE_KEYS = ['oldValue', 'OldValue', 'old', 'before', 'newValue', 'NewValue', 'new', 'after'];
const CHANGE_ITEM_FIELD_KEYS = ['field', 'FieldChanged', 'fieldChanged', 'Field', 'column'];
const CHANGE_ITEM_KEYS = [...CHANGE_ITEM_FIELD_KEYS, 'oldValue', 'OldValue', 'old', 'newValue', 'NewValue', 'new'];
const PENDING_REQ_ID_KEYS = ['requestId', 'RequestId', 'id', 'ID'];
const PENDING_TIME_KEYS = ['requestedAt', 'RequestedAt', 'Timestamp', 'timestamp', 'DateTime'];
const PENDING_STATUS_KEYS = ['status', 'Status', 'requestStatus'];

const CURRENT_ALLOWED_KEYS = [...ID_KEYS, ...CREATED_AT_KEYS, ...NAME_KEYS, ...WATER_TYPE_KEYS, ...AREA_KEYS, 'area'];
const ARCHIVED_ALLOWED_KEYS = [
  ...ID_KEYS,
  ...CREATED_AT_KEYS,
  ...DELETED_AT_KEYS,
  ...NAME_KEYS,
  ...WATER_TYPE_KEYS,
  ...AREA_KEYS,
  'area',
  ...DELETE_REASON_KEYS,
  ...DELETE_STATUS_KEYS,
];
const AUDIT_ALLOWED_KEYS = [
  ...ID_KEYS,
  ...AUDIT_ACTION_KEYS,
  ...AUDIT_TIME_KEYS,
  ...AUDIT_OP_KEYS,
  'sourceInstanceKey',
  ...NAME_KEYS,
  ...WATER_TYPE_KEYS,
  ...AREA_KEYS,
  'area',
  ...AUDIT_FIELD_KEYS,
  ...AUDIT_VALUE_KEYS,
];
const PENDING_ALLOWED_KEYS = [
  ...PENDING_REQ_ID_KEYS,
  ...ID_KEYS,
  ...PENDING_TIME_KEYS,
  ...NAME_KEYS,
  ...WATER_TYPE_KEYS,
  ...AREA_KEYS,
  'area',
  ...DELETE_REASON_KEYS,
  ...PENDING_STATUS_KEYS,
];

function noStoreJson(payload, status, extraHeaders = {}) {
  return jsonResponse(payload, status, {
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function normalizeGeneratedAtPreserveMs(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !EXPLICIT_TZ_RE.test(trimmed)) return null;
  if (!parseThailandTimestamp(trimmed)) return null;
  const utcMs = Date.parse(trimmed);
  if (!Number.isFinite(utcMs)) return null;
  const bkk = new Date(utcMs + BKK_OFFSET_MS);
  const y = bkk.getUTCFullYear();
  const m = pad2(bkk.getUTCMonth() + 1);
  const d = pad2(bkk.getUTCDate());
  const hh = pad2(bkk.getUTCHours());
  const mm = pad2(bkk.getUTCMinutes());
  const ss = pad2(bkk.getUTCSeconds());
  const ms = bkk.getUTCMilliseconds();
  const frac = ms !== 0 ? `.${String(ms).padStart(3, '0')}` : '';
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}${frac}+07:00`;
}

function pickNonEmpty(row, keys) {
  if (!isPlainObject(row)) return undefined;
  for (let i = 0; i < keys.length; i += 1) {
    const v = row[keys[i]];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'string' && !v.trim()) continue;
    return v;
  }
  return undefined;
}

function hasValidId(row) {
  const raw = pickNonEmpty(row, ID_KEYS);
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0;
  }
  if (typeof raw === 'string') {
    return raw.trim().length > 0;
  }
  return false;
}

function hasValidTimestamp(row, keys) {
  const raw = pickNonEmpty(row, keys);
  if (raw === undefined) return false;
  if (typeof raw !== 'string' && !(raw instanceof Date)) return false;
  return parseThailandTimestamp(raw) !== null;
}

function pickAllowed(row, allowedKeys) {
  const out = {};
  for (let i = 0; i < allowedKeys.length; i += 1) {
    const key = allowedKeys[i];
    if (!Object.prototype.hasOwnProperty.call(row, key)) continue;
    const val = row[key];
    if (val === undefined) continue;
    if (key === 'area') {
      if (isPlainObject(val)) {
        out.area = pickAllowed(val, AREA_KEYS);
      }
      continue;
    }
    out[key] = val;
  }
  return out;
}

function validateCurrentRows(rows) {
  const sanitized = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!isPlainObject(row)) {
      return { error: `sources.current[${i}] must be an object` };
    }
    if (!hasValidId(row)) {
      return { error: `sources.current[${i}] is missing a valid sourceId` };
    }
    if (!hasValidTimestamp(row, CREATED_AT_KEYS)) {
      return { error: `sources.current[${i}] is missing a valid createdAt timestamp` };
    }
    sanitized.push(pickAllowed(row, CURRENT_ALLOWED_KEYS));
  }
  return { rows: sanitized };
}

function validateArchivedRows(rows) {
  const sanitized = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!isPlainObject(row)) {
      return { error: `sources.archived[${i}] must be an object` };
    }
    if (!hasValidId(row)) {
      return { error: `sources.archived[${i}] is missing a valid sourceId` };
    }
    if (!hasValidTimestamp(row, DELETED_AT_KEYS)) {
      return { error: `sources.archived[${i}] is missing a valid deletedAt timestamp` };
    }
    const rawCreated = pickNonEmpty(row, CREATED_AT_KEYS);
    if (rawCreated !== undefined && (typeof rawCreated !== 'string' || !parseThailandTimestamp(rawCreated))) {
      return { error: `sources.archived[${i}] has an invalid createdAt timestamp` };
    }
    sanitized.push(pickAllowed(row, ARCHIVED_ALLOWED_KEYS));
  }
  return { rows: sanitized };
}

function validateAuditRows(rows) {
  const sanitized = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!isPlainObject(row)) {
      return { error: `sources.audit[${i}] must be an object` };
    }

    const rawAction = pickNonEmpty(row, AUDIT_ACTION_KEYS);
    if (rawAction !== undefined) {
      if (typeof rawAction !== 'string') {
        return { error: `sources.audit[${i}] has an invalid action` };
      }
      if (rawAction.trim() !== 'UPDATE_WATER_RESOURCE') {
        // Non-update audit events (e.g., create/delete/system logs) do not require update schema.
        continue;
      }
    }

    if (!hasValidId(row)) {
      return { error: `sources.audit[${i}] is missing a valid sourceId` };
    }
    if (!hasValidTimestamp(row, AUDIT_TIME_KEYS)) {
      return { error: `sources.audit[${i}] is missing a valid timestamp` };
    }

    let sanitizedChanges;
    if (row.changes !== undefined) {
      if (!Array.isArray(row.changes) || row.changes.length === 0) {
        return { error: `sources.audit[${i}].changes must be a non-empty array` };
      }
      sanitizedChanges = [];
      for (let j = 0; j < row.changes.length; j += 1) {
        const item = row.changes[j];
        if (!isPlainObject(item)) {
          return { error: `sources.audit[${i}].changes[${j}] must be an object` };
        }
        const itemField = pickNonEmpty(item, CHANGE_ITEM_FIELD_KEYS);
        if (typeof itemField !== 'string') {
          return { error: `sources.audit[${i}].changes[${j}] is missing a valid field` };
        }
        sanitizedChanges.push(pickAllowed(item, CHANGE_ITEM_KEYS));
      }
    } else {
      const rawField = pickNonEmpty(row, AUDIT_FIELD_KEYS);
      if (typeof rawField !== 'string') {
        return { error: `sources.audit[${i}] is missing a valid field change` };
      }
    }

    const cleanRow = pickAllowed(row, AUDIT_ALLOWED_KEYS);
    if (sanitizedChanges) {
      cleanRow.changes = sanitizedChanges;
    }
    sanitized.push(cleanRow);
  }
  return { rows: sanitized };
}

function validatePendingRows(rows) {
  const sanitized = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!isPlainObject(row)) {
      return { error: `sources.pending[${i}] must be an object` };
    }
    if (!hasValidId(row)) {
      return { error: `sources.pending[${i}] is missing a valid sourceId` };
    }
    if (!hasValidTimestamp(row, PENDING_TIME_KEYS)) {
      return { error: `sources.pending[${i}] is missing a valid requestedAt timestamp` };
    }
    sanitized.push(pickAllowed(row, PENDING_ALLOWED_KEYS));
  }
  return { rows: sanitized };
}

function validateAndNormalizePayload(body) {
  if (!isPlainObject(body)) {
    return { error: 'Request body must be a JSON object' };
  }

  if (typeof body.generatedAt !== 'string' || !EXPLICIT_TZ_RE.test(body.generatedAt.trim())) {
    return { error: 'generatedAt must include an explicit timezone offset' };
  }
  const normalizedGenAt = normalizeGeneratedAtPreserveMs(body.generatedAt);
  if (!normalizedGenAt) {
    return { error: 'generatedAt must be a valid timestamp' };
  }

  const sources = body.sources;
  if (!isPlainObject(sources)) {
    return { error: 'sources must be an object containing current, archived, audit, pending arrays' };
  }
  for (let i = 0; i < REQUIRED_SHEETS.length; i += 1) {
    const key = REQUIRED_SHEETS[i];
    if (!Array.isArray(sources[key])) {
      return { error: `sources.${key} must be an array` };
    }
  }

  const cov = body.coverage;
  if (!isPlainObject(cov)) {
    return { error: 'coverage object is required' };
  }
  const sheets = cov.sheets;
  if (!isPlainObject(sheets)) {
    return { error: 'coverage.sheets object is required' };
  }
  const normalizedSheets = {};
  const missingSheets = [];
  for (let i = 0; i < REQUIRED_SHEETS.length; i += 1) {
    const key = REQUIRED_SHEETS[i];
    if (typeof sheets[key] !== 'boolean') {
      return { error: `coverage.sheets.${key} must be a boolean` };
    }
    normalizedSheets[key] = sheets[key];
    if (!sheets[key]) missingSheets.push(key);
  }

  const normalizedCoverage = { sheets: normalizedSheets };
  for (let i = 0; i < COVERAGE_KEYS.length; i += 1) {
    const k = COVERAGE_KEYS[i];
    const section = cov[k];
    if (section === undefined || section === null) {
      normalizedCoverage[k] = { complete: false };
      continue;
    }
    if (!isPlainObject(section)) {
      return { error: `coverage.${k} must be an object` };
    }
    if (section.complete !== undefined && typeof section.complete !== 'boolean') {
      return { error: `coverage.${k}.complete must be a boolean` };
    }
    let fromIso = null;
    if (section.from !== undefined && section.from !== null && section.from !== '') {
      if (typeof section.from !== 'string' || !EXPLICIT_TZ_RE.test(section.from.trim())) {
        return { error: `coverage.${k}.from must include explicit timezone` };
      }
      fromIso = parseThailandTimestamp(section.from);
      if (!fromIso) return { error: `coverage.${k}.from must be a valid timestamp` };
    }
    normalizedCoverage[k] = {
      complete: typeof section.complete === 'boolean' ? section.complete : false,
      ...(fromIso ? { from: fromIso } : {}),
    };
  }

  const currentRes = validateCurrentRows(sources.current);
  if (currentRes.error) return { error: currentRes.error };
  const archivedRes = validateArchivedRows(sources.archived);
  if (archivedRes.error) return { error: archivedRes.error };
  const auditRes = validateAuditRows(sources.audit);
  if (auditRes.error) return { error: auditRes.error };
  const pendingRes = validatePendingRows(sources.pending);
  if (pendingRes.error) return { error: pendingRes.error };

  return {
    generatedAt: normalizedGenAt,
    sources: {
      current: currentRes.rows,
      archived: archivedRes.rows,
      audit: auditRes.rows,
      pending: pendingRes.rows,
    },
    coverage: normalizedCoverage,
    missingSheets,
  };
}

function buildSnapshotWithCombinedEvidence(sources, senderCov, generatedAt) {
  // Strip `.complete` claims before buildActivitySnapshot so it computes pure transform evidence.
  const coverageForBuild = {
    sheets: senderCov.sheets,
    create: { from: senderCov.create.from },
    update: { from: senderCov.update.from },
    delete: { from: senderCov.delete.from },
    updatedSources: {},
  };

  const snapshot = buildActivitySnapshot(sources, coverageForBuild, generatedAt);
  const builtCov = snapshot.coverage;

  // Preserve millisecond precision while keeping whole-second timestamps without `.000`.
  snapshot.generatedAt = generatedAt;
  snapshot.coverage = {
    create: {
      complete: Boolean(senderCov.create.complete) && Boolean(builtCov.create.complete),
      from: builtCov.create.from,
    },
    update: {
      complete: Boolean(senderCov.update.complete)
        && Boolean(builtCov.update.complete)
        && !builtCov.update.hasLegacyUngrouped,
      from: builtCov.update.from,
      hasLegacyUngrouped: Boolean(builtCov.update.hasLegacyUngrouped),
    },
    delete: {
      complete: Boolean(senderCov.delete.complete) && Boolean(builtCov.delete.complete),
      from: builtCov.delete.from,
    },
    updatedSources: {
      complete: Boolean(senderCov.updatedSources.complete)
        && Boolean(builtCov.updatedSources.complete)
        && builtCov.updatedSources.unresolvedCount === 0,
      unresolvedCount: Number(builtCov.updatedSources.unresolvedCount) || 0,
    },
    missingSheets: Array.isArray(builtCov.missingSheets) ? builtCov.missingSheets : [],
  };

  return snapshot;
}

/**
 * Dependency-injectable sync handler factory for isolated unit tests and Netlify runtime.
 */
export function createActivitySyncHandler(deps = {}) {
  const getSecret = typeof deps.getSecret === 'function'
    ? deps.getSecret
    : () => process.env.WATER_SYNC_SECRET;
  const isAuthorized = typeof deps.isAuthorized === 'function'
    ? deps.isAuthorized
    : isAuthorizedSyncRequest;
  const maxBytes = Number.isFinite(deps.maxBytes) ? deps.maxBytes : MAX_BLOB_BYTES;

  let storeWriter = typeof deps.writeActivitySnapshot === 'function' ? deps.writeActivitySnapshot : null;
  function getWriter() {
    if (!storeWriter) {
      storeWriter = createActivityStore({ maxBytes }).writeActivitySnapshot;
    }
    return storeWriter;
  }

  return async function handleActivitySync(request) {
    if (String((request && request.method) || '').toUpperCase() !== 'POST') {
      return noStoreJson(
        { success: false, error: 'Method Not Allowed' },
        405,
        { Allow: 'POST' },
      );
    }

    const secret = getSecret();
    if (!secret || String(secret).length < 24) {
      return noStoreJson({ success: false, error: 'WATER_SYNC_SECRET is not configured' }, 503);
    }

    if (!isAuthorized(request)) {
      return noStoreJson({ success: false, error: 'Unauthorized' }, 401);
    }

    const contentType = (request.headers && request.headers.get('content-type')) || '';
    const mediaType = contentType.split(';')[0].trim().toLowerCase();
    if (mediaType !== 'application/json') {
      return noStoreJson({ success: false, error: 'Content-Type must be application/json' }, 415);
    }

    const contentLengthRaw = request.headers && request.headers.get('content-length');
    if (contentLengthRaw !== null && contentLengthRaw !== '') {
      const contentLength = Number(contentLengthRaw);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        return noStoreJson({ success: false, error: 'Payload Too Large' }, 413);
      }
    }

    let rawText;
    try {
      rawText = await request.text();
    } catch (_) {
      return noStoreJson({ success: false, error: 'Invalid request body' }, 400);
    }

    const rawBytes = Buffer.byteLength(rawText || '', 'utf8');
    if (rawBytes > maxBytes) {
      return noStoreJson({ success: false, error: 'Payload Too Large' }, 413);
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_) {
      return noStoreJson({ success: false, error: 'Invalid JSON body' }, 400);
    }

    const validated = validateAndNormalizePayload(parsed);
    if (validated.error) {
      return noStoreJson({ success: false, error: validated.error }, 400);
    }

    if (validated.missingSheets.length > 0) {
      return noStoreJson({
        success: false,
        error: 'Incomplete sheet read; existing snapshot preserved',
        retryable: true,
        missingSheets: validated.missingSheets,
      }, 503);
    }

    try {
      const snapshot = buildSnapshotWithCombinedEvidence(
        validated.sources,
        validated.coverage,
        validated.generatedAt,
      );
      const result = await getWriter()(snapshot);
      if (result.status === 409) {
        return noStoreJson({
          success: false,
          error: result.conflict || 'snapshot_conflict',
          changed: false,
          generatedAt: result.generatedAt,
          currentGeneratedAt: result.currentGeneratedAt || null,
        }, 409);
      }

      return noStoreJson(
        {
          success: true,
          changed: Boolean(result.changed),
          version: result.version || null,
          generatedAt: result.generatedAt,
          eventCount: result.eventCount,
          pendingCount: result.pendingCount,
          bytes: result.bytes,
        },
        200,
        result.version ? { ETag: result.version } : {},
      );
    } catch (error) {
      const status = error && Number.isInteger(error.status) ? error.status : 500;
      const errCode = status === 413 ? 'Payload Too Large' : status === 400 ? 'Invalid snapshot' : 'Activity sync failed';
      return noStoreJson({ success: false, error: errCode }, status);
    }
  };
}

let defaultHandler = null;
export default async (request) => {
  if (!defaultHandler) {
    defaultHandler = createActivitySyncHandler();
  }
  return defaultHandler(request);
};
