import crypto from 'node:crypto';

export const DEFAULT_GAS_TIMEOUT_MS = 9000;

export function signGasRequest(
  secret,
  action,
  body = {},
  { now = () => Date.now(), randomBytes = crypto.randomBytes } = {},
) {
  const n = now();
  const ts = n instanceof Date ? n.getTime() : Number(n);
  const nonce = randomBytes(16).toString('hex');
  const bodyJson = JSON.stringify(body == null ? {} : body);
  const canonical = `${action}\n${ts}\n${nonce}\n${bodyJson}`;
  const sig = crypto.createHmac('sha256', String(secret)).update(canonical, 'utf8').digest('hex');
  return {
    action: String(action),
    ts,
    nonce,
    bodyJson,
    sig,
  };
}

export function createGasClient({ url = '', secret = '', fetchImpl = fetch, timeoutMs = DEFAULT_GAS_TIMEOUT_MS } = {}) {
  const endpoint = String(url || '').trim();
  const key = String(secret || '').trim();

  return {
    async call(action, body = {}, { timeoutMs: callTimeoutMs } = {}) {
      if (!endpoint || !key) {
        return { ok: false, error: 'not_configured' };
      }

      const payload = signGasRequest(key, action, body);
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), callTimeoutMs > 0 ? callTimeoutMs : timeoutMs);

      try {
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: ac.signal,
        });
        if (!res || !res.ok) {
          return { ok: false, error: 'gas_error' };
        }
        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        if (!data || typeof data !== 'object') {
          return { ok: false, error: 'gas_error' };
        }
        if (data.ok === true) {
          return { ok: true, data };
        }
        return {
          ok: false,
          error: typeof data.error === 'string' && data.error ? data.error : 'gas_error',
          ...(typeof data.message === 'string' && data.message ? { message: data.message } : {}),
        };
      } catch (err) {
        if (ac.signal.aborted || (err && err.name === 'AbortError')) {
          return { ok: false, error: 'timeout' };
        }
        return { ok: false, error: 'gas_error' };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
