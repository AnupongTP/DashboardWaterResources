import { jsonResponse } from '../lib/water-store.mjs';
import { agencyPointsVersion, getAgencyPointsMetadata } from '../lib/agency-store.mjs';

const READ_CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Accept, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag, X-Agency-Data-Version',
  'Access-Control-Max-Age': '86400'
});

function withReadCors(headers = {}) {
  return { ...READ_CORS_HEADERS, ...headers };
}

export default async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: withReadCors() });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: withReadCors({ Allow: 'GET, HEAD, OPTIONS' }) });
  }

  try {
    const entry = await getAgencyPointsMetadata();
    const version = agencyPointsVersion(entry);
    if (!entry || !version) {
      return jsonResponse({ error: 'not_found' }, 404, withReadCors({ 'Cache-Control': 'no-store' }));
    }

    const headers = withReadCors({
      ETag: version,
      'Cache-Control': 'no-store',
      'X-Agency-Data-Version': version
    });

    if (request.method === 'HEAD') {
      return new Response(null, { status: 200, headers });
    }

    const metadata = entry.metadata || {};
    return jsonResponse({
      version,
      count: metadata.count || 0,
      generated: metadata.generated || null,
      updatedAt: metadata.updatedAt || null
    }, 200, headers);
  } catch (error) {
    console.error('agency-points version failed', error);
    return jsonResponse({ error: 'Agency version API unavailable' }, 503, withReadCors({ 'Cache-Control': 'no-store' }));
  }
};
