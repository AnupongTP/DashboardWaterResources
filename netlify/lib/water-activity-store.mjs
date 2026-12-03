/**
 * Isolated Netlify Blob store helpers for Water Data Activity snapshots.
 * Uses store "water-activity-cache" / key "snapshot" separately from "water-resources-cache".
 */

import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { MAX_BLOB_BYTES } from './water-store.mjs';

export const ACTIVITY_STORE_NAME = 'water-activity-cache';
export const ACTIVITY_SNAPSHOT_KEY = 'snapshot';

export function snapshotHash(snapshot) {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

export function snapshotByteLength(snapshot) {
  return Buffer.byteLength(JSON.stringify(snapshot), 'utf8');
}

function defaultGetStore(name) {
  return getStore(name);
}

/**
 * Create an isolated reader/writer bound to `water-activity-cache`.
 */
export function createActivityStore(deps = {}) {
  const getStoreFn = typeof deps.getStoreFn === 'function' ? deps.getStoreFn : defaultGetStore;
  const maxBytes = Number.isFinite(deps.maxBytes) ? deps.maxBytes : MAX_BLOB_BYTES;

  function store() {
    return getStoreFn(ACTIVITY_STORE_NAME);
  }

  async function readActivitySnapshot() {
    const entry = await store().getWithMetadata(ACTIVITY_SNAPSHOT_KEY, {
      consistency: 'strong',
      type: 'json',
    });
    return entry && entry.data ? entry.data : null;
  }

  async function writeActivitySnapshot(snapshot) {
    const bytes = snapshotByteLength(snapshot);
    if (bytes > maxBytes) {
      const err = new Error(`Activity snapshot exceeds MAX_BLOB_BYTES (${bytes} > ${maxBytes})`);
      err.status = 413;
      throw err;
    }

    const genAt = snapshot && snapshot.generatedAt ? String(snapshot.generatedAt) : null;
    const genMs = genAt ? Date.parse(genAt) : NaN;
    if (!Number.isFinite(genMs)) {
      const err = new Error('Snapshot must have a valid generatedAt timestamp');
      err.status = 400;
      throw err;
    }

    const hash = snapshotHash(snapshot);
    const eventCount = Array.isArray(snapshot.events) ? snapshot.events.length : 0;
    const pendingCount = Array.isArray(snapshot.pending) ? snapshot.pending.length : 0;
    const metadata = {
      generatedAt: genAt,
      snapshotHash: hash,
      bytes,
      eventCount,
      pendingCount,
      updatedAt: new Date().toISOString(),
    };

    const MAX_ATTEMPTS = 3;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const existing = await store().getMetadata(ACTIVITY_SNAPSHOT_KEY, { consistency: 'strong' });
      const curMeta = existing && existing.metadata ? existing.metadata : null;
      const curGenAt = curMeta && curMeta.generatedAt ? String(curMeta.generatedAt) : null;
      const curHash = curMeta && curMeta.snapshotHash ? String(curMeta.snapshotHash) : null;
      const curMs = curGenAt ? Date.parse(curGenAt) : NaN;

      if (curMeta && Number.isFinite(curMs)) {
        if (genMs < curMs) {
          return {
            status: 409,
            conflict: 'stale_snapshot',
            changed: false,
            version: existing.etag || null,
            generatedAt: genAt,
            currentGeneratedAt: curGenAt,
            bytes,
            eventCount,
            pendingCount,
          };
        }
        if (genMs === curMs) {
          if (hash === curHash) {
            return {
              status: 200,
              changed: false,
              version: existing.etag || null,
              generatedAt: curGenAt,
              bytes: curMeta.bytes ?? bytes,
              eventCount: curMeta.eventCount ?? eventCount,
              pendingCount: curMeta.pendingCount ?? pendingCount,
            };
          }
          return {
            status: 409,
            conflict: 'conflicting_snapshot',
            changed: false,
            version: existing.etag || null,
            generatedAt: genAt,
            currentGeneratedAt: curGenAt,
            bytes,
            eventCount,
            pendingCount,
          };
        }
      }

      const condOpts = existing && existing.etag
        ? { metadata, onlyIfMatch: existing.etag }
        : { metadata, onlyIfNew: true };

      const writeRes = await store().setJSON(ACTIVITY_SNAPSHOT_KEY, snapshot, condOpts);
      if (writeRes && writeRes.modified === true) {
        return {
          status: 200,
          changed: true,
          version: writeRes.etag || null,
          generatedAt: genAt,
          bytes,
          eventCount,
          pendingCount,
        };
      }
      // Concurrent modification occurred (modified === false): re-read and decide on next loop.
    }

    return {
      status: 409,
      conflict: 'concurrent_write_conflict',
      changed: false,
      generatedAt: genAt,
      bytes,
      eventCount,
      pendingCount,
    };
  }

  return {
    readActivitySnapshot,
    writeActivitySnapshot,
  };
}

let defaultStoreInstance = null;
function getDefaultStoreInstance() {
  if (!defaultStoreInstance) defaultStoreInstance = createActivityStore();
  return defaultStoreInstance;
}

export async function readActivitySnapshot() {
  return getDefaultStoreInstance().readActivitySnapshot();
}

export async function writeActivitySnapshot(snapshot) {
  return getDefaultStoreInstance().writeActivitySnapshot(snapshot);
}
