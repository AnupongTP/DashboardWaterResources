/**
 * Authenticated GET /api/waterresources/activity endpoint for staff activity dashboard.
 * Verifies LINE ID token once, looks up read-only LINE area registration + findArea,
 * and delegates period/scope/query handling to createActivityHandler.
 */

import { verifyIdToken } from '../lib/line-client.mjs';
import { defaultRegistrations } from '../lib/line-registrations.mjs';
import { findArea } from '../lib/line-areas.mjs';
import { createActivityHandler } from '../lib/water-activity-query.mjs';
import { readActivitySnapshot as defaultReadActivitySnapshot } from '../lib/water-activity-store.mjs';

function noStoreJson(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

/**
 * Dependency-injectable handler factory for isolated endpoint tests and Netlify runtime.
 */
export function createWaterActivityEndpointHandler(deps = {}) {
  const getChannelId = typeof deps.getChannelId === 'function'
    ? deps.getChannelId
    : () => process.env.LINE_LOGIN_CHANNEL_ID;
  const verify = typeof deps.verify === 'function'
    ? deps.verify
    : (idToken) => verifyIdToken(idToken, { channelId: getChannelId() });

  let defaultRegStore = null;
  function getRegistrations() {
    if (deps.registrations) return deps.registrations;
    if (!defaultRegStore) defaultRegStore = defaultRegistrations();
    return defaultRegStore;
  }

  const readActivitySnapshot = typeof deps.readActivitySnapshot === 'function'
    ? deps.readActivitySnapshot
    : defaultReadActivitySnapshot;

  const identityByRequest = new WeakMap();
  const coreDeps = {
    authenticateStaff: (request) => identityByRequest.get(request) || null,
    readActivitySnapshot,
    ...(typeof deps.now === 'function' ? { now: deps.now } : {}),
    ...(deps.areaRules !== undefined ? { areaRules: deps.areaRules } : {}),
  };
  const coreHandler = createActivityHandler(coreDeps);

  return async function handleWaterActivityEndpoint(request) {
    const method = String((request && request.method) || '').toUpperCase();
    if (method !== 'GET') {
      return noStoreJson(405, { error: 'method_not_allowed' }, { Allow: 'GET' });
    }

    const authHeader = (request && request.headers && typeof request.headers.get === 'function')
      ? (request.headers.get('Authorization') || '')
      : '';
    const bearerMatch = /^Bearer\s+(\S+)$/.exec(authHeader);
    if (!bearerMatch) {
      return noStoreJson(401, { error: 'unauthorized' });
    }

    let userId = null;
    try {
      userId = await verify(bearerMatch[1]);
    } catch (_) {
      userId = null;
    }
    if (typeof userId !== 'string' || !userId.trim()) {
      return noStoreJson(401, { error: 'unauthorized' });
    }

    let regRecord;
    try {
      regRecord = await getRegistrations().get(userId);
    } catch (_) {
      return noStoreJson(503, { error: 'service_unavailable' });
    }

    if (!regRecord || regRecord.mode !== 'staff') {
      return noStoreJson(403, { error: 'forbidden' });
    }

    const area = findArea(regRecord.type, regRecord.slug);
    if (!area) {
      return noStoreJson(403, { error: 'forbidden' });
    }

    identityByRequest.set(request, {
      role: 'staff',
      staffScope: { type: area.type, slug: area.slug },
    });

    try {
      return await coreHandler(request);
    } catch (_) {
      return noStoreJson(503, { error: 'service_unavailable' });
    } finally {
      identityByRequest.delete(request);
    }
  };
}

let defaultHandler = null;
export default async (request) => {
  if (!defaultHandler) {
    defaultHandler = createWaterActivityEndpointHandler();
  }
  return defaultHandler(request);
};
