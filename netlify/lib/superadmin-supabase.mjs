import { signGasRequest } from './superadmin-gas.mjs';

export const DEFAULT_SUPABASE_TIMEOUT_MS = 9000;

export function createSupabaseAdminClient({ url = '', secret = '', fetchImpl = fetch, timeoutMs = DEFAULT_SUPABASE_TIMEOUT_MS } = {}) {
  const endpoint = String(url || '').trim();
  const key = String(secret || '').trim();

  return {
    async call(action, body = {}) {
      if (!endpoint || !key) {
        return { ok: false, error: 'not_configured' };
      }

      const payload = signGasRequest(key, action, body);
      const envelope = { version: 2, action: 'superadmin', payload };
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);

      try {
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(envelope),
          signal: ac.signal,
        });
        if (!res || !res.ok) {
          return { ok: false, error: 'supabase_error' };
        }
        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        if (!data || typeof data !== 'object') {
          return { ok: false, error: 'supabase_error' };
        }
        if (data.success === true) {
          return { ok: true, data: data.data || {} };
        }
        const errCode = data.error && typeof data.error.code === 'string' && data.error.code
          ? data.error.code
          : 'supabase_error';
        const errMsg = data.error && typeof data.error.message === 'string' ? data.error.message : '';
        return {
          ok: false,
          error: errCode,
          ...(errMsg ? { message: errMsg } : {}),
        };
      } catch (err) {
        if (ac.signal.aborted || (err && err.name === 'AbortError')) {
          return { ok: false, error: 'timeout' };
        }
        return { ok: false, error: 'supabase_error' };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
