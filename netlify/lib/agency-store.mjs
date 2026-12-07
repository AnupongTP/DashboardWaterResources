import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { STORE_NAME } from './water-store.mjs';

export const AGENCY_KEY = 'agency-points';
export const MAX_AGENCY_BYTES = 4_000_000;
export const AGENCY_FIELDS_V1 = Object.freeze([
  'id', 'source', 'type', 'lat', 'lng', 'amphoe', 'tambon',
  'moo', 'village', 'code', 'year', 'project', 'detail'
]);
export const AGENCY_FIELDS = Object.freeze([
  ...AGENCY_FIELDS_V1,
  'name', 'owner', 'problem', 'imglink', 'volume', 'structureStatus', 'note'
]);
const AGENCY_V2_TEXT_FIELDS = ['name', 'owner', 'problem', 'imglink', 'structureStatus', 'note'];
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

function matchesFieldContract(fields, contract) {
  return Array.isArray(fields) && fields.length === contract.length && contract.every((f, i) => f === fields[i]);
}

/**
 * Validate incoming columnar agency-points payload (v1 or v2 contract) and normalize to v2.
 */
export function validateAgencyPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Body must be a JSON object');
  }
  const isV2 = matchesFieldContract(body.fields, AGENCY_FIELDS);
  const isV1 = !isV2 && matchesFieldContract(body.fields, AGENCY_FIELDS_V1);
  if (!isV1 && !isV2) {
    throw badRequest('fields do not match agency-points contract');
  }
  if (!Array.isArray(body.rows)) {
    throw badRequest('rows must be an array');
  }

  const expectedRowLen = isV2 ? AGENCY_FIELDS.length : AGENCY_FIELDS_V1.length;
  const seenIds = new Set();
  const cleanRows = [];

  for (let i = 0; i < body.rows.length; i += 1) {
    const row = body.rows[i];
    if (!Array.isArray(row) || row.length !== expectedRowLen) {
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

    let name = null;
    let owner = null;
    let problem = null;
    let imglink = null;
    let volume = null;
    let structureStatus = null;
    let note = null;

    if (isV2) {
      [name, owner, problem, imglink, volume, structureStatus, note] = row.slice(13);
      const textVals = [name, owner, problem, imglink, structureStatus, note];
      for (let tIdx = 0; tIdx < AGENCY_V2_TEXT_FIELDS.length; tIdx += 1) {
        const val = textVals[tIdx];
        if (val !== null && typeof val !== 'string') {
          throw badRequest(`Invalid ${AGENCY_V2_TEXT_FIELDS[tIdx]} at row ${i}`);
        }
      }
      if (volume !== null && (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0)) {
        throw badRequest(`Invalid volume at row ${i}`);
      }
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
      detail,
      name,
      owner,
      problem,
      imglink,
      volume,
      structureStatus,
      note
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
