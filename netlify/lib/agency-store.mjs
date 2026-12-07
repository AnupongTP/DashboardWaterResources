import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { STORE_NAME } from './water-store.mjs';

export const AGENCY_KEY = 'agency-points';
export const MAX_AGENCY_BYTES = 4_000_000;
export const AGENCY_FIELDS = Object.freeze([
  'id', 'source', 'type', 'lat', 'lng', 'amphoe', 'tambon',
  'moo', 'village', 'code', 'year', 'project', 'detail'
]);
export const ALLOWED_AGENCY_SOURCES = new Set(['dgr', 'ldd']);
export const ALLOWED_AGENCY_TYPES = new Set(['บ่อบาดาล', 'ฝายชะลอน้ำ', 'บ่อจิ๋ว']);

function store() {
  return getStore(STORE_NAME);
}

function badRequest(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

function payloadTooLarge(message) {
  const err = new Error(message);
  err.statusCode = 413;
  return err;
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

/**
 * Validate incoming columnar agency-points payload against the fixed contract.
 */
export function validateAgencyPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Body must be a JSON object');
  }
  if (!Array.isArray(body.fields) || body.fields.length !== AGENCY_FIELDS.length ||
      body.fields.some((f, i) => f !== AGENCY_FIELDS[i])) {
    throw badRequest('fields do not match agency-points contract');
  }
  if (!Array.isArray(body.rows)) {
    throw badRequest('rows must be an array');
  }

  const seenIds = new Set();
  const cleanRows = [];

  for (let i = 0; i < body.rows.length; i += 1) {
    const row = body.rows[i];
    if (!Array.isArray(row) || row.length !== AGENCY_FIELDS.length) {
      throw badRequest(`Invalid row length at index ${i}`);
    }

    const [id, source, type, lat, lng, amphoe, tambon, moo, village, code, year, project, detail] = row;

    if (!Number.isInteger(id) || id <= 0) {
      throw badRequest(`Invalid id at row ${i}`);
    }
    if (seenIds.has(id)) {
      throw badRequest(`Duplicate id ${id} at row ${i}`);
    }
    seenIds.add(id);

    if (typeof source !== 'string' || !ALLOWED_AGENCY_SOURCES.has(source)) {
      throw badRequest(`Invalid source at row ${i}`);
    }
    if (typeof type !== 'string' || !ALLOWED_AGENCY_TYPES.has(type)) {
      throw badRequest(`Invalid type at row ${i}`);
    }

    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (typeof lat !== 'number' || typeof lng !== 'number' ||
        !Number.isFinite(latNum) || !Number.isFinite(lngNum) ||
        latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180 ||
        (latNum === 0 && lngNum === 0)) {
      throw badRequest(`Invalid coordinates at row ${i}`);
    }

    const amphoeStr = typeof amphoe === 'string' ? amphoe.trim() : '';
    if (!amphoeStr || amphoeStr === 'เทิง') {
      throw badRequest(`Invalid amphoe at row ${i}`);
    }
    if (typeof tambon !== 'string') {
      throw badRequest(`Invalid tambon at row ${i}`);
    }
    if (moo !== null && (typeof moo !== 'number' || !Number.isFinite(moo))) {
      throw badRequest(`Invalid moo at row ${i}`);
    }
    if (village !== null && typeof village !== 'string') {
      throw badRequest(`Invalid village at row ${i}`);
    }
    if (code !== null && typeof code !== 'string') {
      throw badRequest(`Invalid code at row ${i}`);
    }
    if (year !== null && (typeof year !== 'number' || !Number.isFinite(year))) {
      throw badRequest(`Invalid year at row ${i}`);
    }
    if (project !== null && typeof project !== 'string') {
      throw badRequest(`Invalid project at row ${i}`);
    }
    if (detail !== null && !isPlainObject(detail)) {
      throw badRequest(`Invalid detail at row ${i}`);
    }

    cleanRows.push([
      id,
      source,
      type,
      latNum,
      lngNum,
      amphoeStr,
      tambon.trim(),
      moo === null ? null : Math.trunc(moo),
      village,
      code,
      year === null ? null : Math.trunc(year),
      project,
      detail
    ]);
  }

  const generated = typeof body.generated === 'string' && body.generated.trim()
    ? body.generated.trim()
    : new Date().toISOString();

  return {
    generated,
    fields: [...AGENCY_FIELDS],
    rows: cleanRows
  };
}

export function agencyRowsHash(rows) {
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

export function agencyPointsVersion(entry) {
  const sourceHash = entry && entry.metadata && entry.metadata.sourceHash;
  return sourceHash ? `sha256-${sourceHash}` : null;
}

export async function getAgencyPointsMetadata() {
  return store().getMetadata(AGENCY_KEY, { consistency: 'strong' });
}

export async function getAgencyPointsWithMetadata(options = {}) {
  const opts = { consistency: 'strong', type: 'json' };
  if (options.etag) opts.etag = options.etag;
  return store().getWithMetadata(AGENCY_KEY, opts);
}

/**
 * Validate, deduplicate by rows sha256 hash, and persist agency-points Blob.
 */
export async function writeAgencyPoints(body, rawByteLength = null) {
  if (typeof rawByteLength === 'number' && rawByteLength >= MAX_AGENCY_BYTES) {
    throw payloadTooLarge(`Agency payload is too large (${rawByteLength} bytes)`);
  }

  const normalized = validateAgencyPayload(body);
  const storedPayload = {
    generated: normalized.generated,
    fields: normalized.fields,
    rows: normalized.rows
  };
  const payloadBytes = Buffer.byteLength(JSON.stringify(storedPayload), 'utf8');
  if (payloadBytes >= MAX_AGENCY_BYTES) {
    throw payloadTooLarge(`Agency payload is too large (${payloadBytes} bytes)`);
  }

  const sourceHash = agencyRowsHash(normalized.rows);
  const existing = await getAgencyPointsMetadata();
  if (existing && existing.metadata && existing.metadata.sourceHash === sourceHash) {
    return {
      changed: false,
      unchanged: true,
      version: agencyPointsVersion(existing),
      count: normalized.rows.length,
      bytes: payloadBytes,
      generated: existing.metadata.generated || normalized.generated,
      updatedAt: existing.metadata.updatedAt || null
    };
  }

  const updatedAt = new Date().toISOString();
  await store().setJSON(AGENCY_KEY, storedPayload, {
    metadata: {
      sourceHash,
      count: normalized.rows.length,
      generated: normalized.generated,
      updatedAt
    }
  });

  const written = await getAgencyPointsMetadata();
  if (!written) {
    throw new Error('Agency points write completed but metadata could not be read back');
  }

  return {
    changed: true,
    unchanged: false,
    version: agencyPointsVersion(written),
    count: normalized.rows.length,
    bytes: payloadBytes,
    generated: normalized.generated,
    updatedAt
  };
}
