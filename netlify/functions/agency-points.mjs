import { jsonResponse } from '../lib/water-store.mjs';
import {
  agencyPointsVersion,
  getAgencyPointsMetadata,
  getAgencyPointsWithMetadata
} from '../lib/agency-store.mjs';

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

function stripQuotes(val) {
  return String(val || '').replace(/^"|"$/g, '').trim();
}

export default async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: withReadCors() });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: withReadCors({ Allow: 'GET, HEAD, OPTIONS' }) });
  }

  try {
    const metaEntry = await getAgencyPointsMetadata();
    const version = agencyPointsVersion(metaEntry);
    if (!metaEntry || !version) {
      return jsonResponse({ error: 'not_found' }, 404, withReadCors({ 'Cache-Control': 'no-store' }));
    }

    const commonHeaders = withReadCors({
      ETag: version,
      'Cache-Control': 'private, no-cache, must-revalidate',
      'X-Agency-Data-Version': version
    });

    const ifNoneMatch = stripQuotes(request.headers.get('if-none-match'));
    if (ifNoneMatch && ifNoneMatch === version) {
      return new Response(null, { status: 304, headers: commonHeaders });
    }

    const entry = await getAgencyPointsWithMetadata();
    if (!entry || !entry.data || !Array.isArray(entry.data.rows)) {
      return jsonResponse({ error: 'not_found' }, 404, withReadCors({ 'Cache-Control': 'no-store' }));
    }

    if (request.method === 'HEAD') {
      return new Response(null, { status: 200, headers: commonHeaders });
    }

    return jsonResponse({
      version,
      generated: entry.data.generated || null,
      fields: entry.data.fields || [],
      rows: entry.data.rows
    }, 200, commonHeaders);
  } catch (error) {
    console.error('agency-points GET failed', error);
    return jsonResponse({ error: 'Agency points API unavailable' }, 503, withReadCors({ 'Cache-Control': 'no-store' }));
  }
};
