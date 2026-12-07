import { isAuthorizedSyncRequest, jsonResponse } from '../lib/water-store.mjs';
import { MAX_AGENCY_BYTES, writeAgencyPoints } from '../lib/agency-store.mjs';

export default async (request) => {
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
  }

  if (!process.env.WATER_SYNC_SECRET || process.env.WATER_SYNC_SECRET.length < 24) {
    return jsonResponse({ success: false, error: 'WATER_SYNC_SECRET is not configured' }, 503, {
      'Cache-Control': 'no-store'
    });
  }

  if (!isAuthorizedSyncRequest(request)) {
    return jsonResponse({ success: false, error: 'Unauthorized' }, 401, {
      'Cache-Control': 'no-store'
    });
  }

  try {
    const contentType = request.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return jsonResponse({ success: false, error: 'Content-Type must be application/json' }, 415);
    }

    const rawText = await request.text();
    const rawBytes = Buffer.byteLength(rawText, 'utf8');
    if (rawBytes >= MAX_AGENCY_BYTES) {
      return jsonResponse({ success: false, error: `Payload too large (${rawBytes} bytes)` }, 413, {
        'Cache-Control': 'no-store'
      });
    }

    let body;
    try {
      body = JSON.parse(rawText);
    } catch {
      return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400, {
        'Cache-Control': 'no-store'
      });
    }

    const result = await writeAgencyPoints(body, rawBytes);
    return jsonResponse({
      success: true,
      changed: result.changed,
      unchanged: result.unchanged,
      version: result.version,
      count: result.count,
      bytes: result.bytes,
      generated: result.generated,
      updatedAt: result.updatedAt
    }, 200, {
      'Cache-Control': 'no-store',
      ETag: result.version
    });
  } catch (error) {
    const status = Number.isInteger(error && error.statusCode) ? error.statusCode : 500;
    const message = error && error.message ? error.message : 'Unknown agency sync error';
    if (status >= 500) console.error('agency-points sync failed', error);
    return jsonResponse({ success: false, error: message }, status, {
      'Cache-Control': 'no-store'
    });
  }
};
