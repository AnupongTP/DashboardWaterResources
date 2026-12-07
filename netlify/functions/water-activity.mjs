/**
 * Public read-only GET /api/waterresources/activity endpoint for the Water Data Activity tab.
 * Resolves the requested canonical scope directly without LINE login or registration lookup.
 */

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
  const readActivitySnapshot = typeof deps.readActivitySnapshot === 'function'
    ? deps.readActivitySnapshot
    : defaultReadActivitySnapshot;

  const coreDeps = {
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

    try {
      return await coreHandler(request);
    } catch (_) {
      return noStoreJson(503, { error: 'service_unavailable' });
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
