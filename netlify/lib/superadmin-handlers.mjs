import { adminKey, isProtectedAdmin, maskUserId, publicId } from './superadmin-store.mjs';
import { countLineAreaUsers } from './line-area-users.mjs';
import { generateAccountPassword, validateCustomPassword } from './superadmin-password.mjs';
import {
  PAGE_SIZE,
  filterRows,
  foldDuplicates,
  normalizeAdminAudit,
  normalizeSheetRow,
  pageRows,
} from './superadmin-log.mjs';

const LINE_QUOTA_URL = 'https://api.line.me/v2/bot/message/quota';
const LINE_CONSUMPTION_URL = 'https://api.line.me/v2/bot/message/quota/consumption';

function adminPublicId(userId) {
  return publicId(adminKey(userId).slice('admins/'.length));
}

function jsonRes(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function bearerToken(request) {
  const hdr = request && request.headers ? request.headers.get('authorization') : null;
  if (!hdr) return '';
  const m = /^Bearer\s+(\S+)$/i.exec(hdr.trim());
  return m ? m[1] : '';
}

async function parseJsonObject(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

async function authenticateAdminRequest(request, allowedMethods, deps) {
  if (!deps || deps.enabled !== true) {
    return { error: jsonRes(404, { ok: false, error: 'disabled' }) };
  }
  const methods = Array.isArray(allowedMethods) ? allowedMethods : [allowedMethods];
  const method = String((request && request.method) || 'GET').toUpperCase();
  if (!methods.includes(method)) {
    return { error: jsonRes(405, { ok: false, error: 'method_not_allowed' }, { Allow: methods.join(', ') }) };
  }
  const token = bearerToken(request);
  if (!token || typeof deps.verify !== 'function') {
    return { error: jsonRes(401, { ok: false, error: 'unauthorized' }) };
  }
  let claims = null;
  try {
    claims = await deps.verify(token);
  } catch {
    claims = null;
  }
  if (!claims || typeof claims.userId !== 'string' || !claims.userId) {
    return { error: jsonRes(401, { ok: false, error: 'unauthorized' }) };
  }
  return { claims, method };
}

async function requireSuperadmin(request, allowedMethods, deps) {
  const auth = await authenticateAdminRequest(request, allowedMethods, deps);
  if (auth.error) return auth;
  try {
    const store = typeof deps.store === 'function' ? deps.store() : deps.store;
    const self = await store.isAdmin(auth.claims.userId);
    if (!self) {
      return { error: jsonRes(403, { ok: false, error: 'not_superadmin' }) };
    }
    return { claims: auth.claims, method: auth.method, store, self };
  } catch {
    return { error: jsonRes(503, { ok: false, error: 'storage' }) };
  }
}

export function createAdminMeHandler(deps) {
  return async function handleAdminMe(request) {
    const auth = await authenticateAdminRequest(request, 'GET', deps);
    if (auth.error) return auth.error;
    const { claims } = auth;
    try {
      const store = typeof deps.store === 'function' ? deps.store() : deps.store;
      const admins = await store.listAdmins();
      if (admins.length === 0) {
        return jsonRes(200, { ok: true, state: 'unbound' });
      }
      const self = admins.find((a) => a.userId === claims.userId) || null;
      if (!self) {
        if (await store.hasValidCode()) {
          return jsonRes(200, { ok: true, state: 'invite' });
        }
        return jsonRes(403, { ok: false, error: 'not_superadmin' });
      }
      const audited = await store.touchLogin(claims.userId);
      if (audited) {
        await store.addAudit({ action: 'LOGIN', actor: claims.userId, actorName: claims.name });
      }
      return jsonRes(200, {
        ok: true,
        state: 'superadmin',
        adminId: adminPublicId(self.userId),
        profile: {
          name: claims.name || self.name || '',
          picture: claims.picture || self.picture || '',
        },
        boundAt: self.boundAt,
      });
    } catch {
      return jsonRes(503, { ok: false, error: 'storage' });
    }
  };
}

export function createAdminClaimHandler(deps) {
  return async function handleAdminClaim(request) {
    const auth = await authenticateAdminRequest(request, 'POST', deps);
    if (auth.error) return auth.error;
    const { claims } = auth;

    const body = await parseJsonObject(request);
    const rawCode = body ? body.code : null;
    const code = typeof rawCode === 'string' ? rawCode.trim() : '';
    if (!code || code.length < 4 || code.length > 64) {
      return jsonRes(400, { ok: false, error: 'invalid_request' });
    }

    try {
      const store = typeof deps.store === 'function' ? deps.store() : deps.store;
      const rlKey = `claim:${claims.userId}`;
      const rl = await store.hitRateLimit(rlKey);
      if (rl && rl.limited) {
        return jsonRes(429, { ok: false, error: 'rate_limited' });
      }
      const res = await store.claimCode(code, claims);
      if (!res || !res.ok) {
        const err = res && res.error;
        if (err === 'already_superadmin') {
          return jsonRes(400, { ok: false, error: 'already_superadmin' });
        }
        if (err === 'code_used') {
          return jsonRes(409, { ok: false, error: 'code_used' });
        }
        return jsonRes(400, { ok: false, error: 'code_invalid' });
      }
      await store.resetRateLimit(rlKey);
      await store.addAudit({
        action: 'BIND',
        actor: claims.userId,
        actorName: claims.name,
        detail: { addedBy: res.admin.addedBy },
      });
      return jsonRes(200, {
        ok: true,
        state: 'superadmin',
        adminId: adminPublicId(res.admin.userId),
        profile: {
          name: claims.name || '',
          picture: claims.picture || '',
        },
        boundAt: res.admin.boundAt,
      });
    } catch {
      return jsonRes(503, { ok: false, error: 'storage' });
    }
  };
}

async function fetchLineQuota(lineToken, fetchImpl) {
  if (!lineToken) return { configured: false };
  const headers = { Authorization: `Bearer ${lineToken}` };
  try {
    const [qRes, cRes] = await Promise.all([
      fetchImpl(LINE_QUOTA_URL, { method: 'GET', headers }),
      fetchImpl(LINE_CONSUMPTION_URL, { method: 'GET', headers }),
    ]);
    if (!qRes.ok || !cRes.ok) {
      return { configured: true, error: 'line_unavailable' };
    }
    const [qData, cData] = await Promise.all([qRes.json(), cRes.json()]);
    return {
      configured: true,
      type: typeof (qData && qData.type) === 'string' ? qData.type : 'none',
      limit: typeof (qData && qData.value) === 'number' ? qData.value : null,
      used: typeof (cData && cData.totalUsage) === 'number' ? cData.totalUsage : 0,
    };
  } catch {
    return { configured: true, error: 'line_unavailable' };
  }
}

export function createAdminStatusHandler(deps) {
  return async function handleAdminStatus(request) {
    const auth = await requireSuperadmin(request, 'GET', deps);
    if (auth.error) return auth.error;

    const areaUsersPromise = (async () => {
      try {
        const regStore = typeof deps.lineRegistrationsStore === 'function'
          ? deps.lineRegistrationsStore()
          : deps.lineRegistrationsStore;
        if (!regStore) return { error: 'registrations_unavailable' };
        return await countLineAreaUsers({ store: regStore, areaCodesJson: deps.lineAreaCodes });
      } catch {
        return { error: 'registrations_unavailable' };
      }
    })();
    const [lineQuota, lineAreaUsers] = await Promise.all([
      fetchLineQuota(deps.lineToken, deps.fetchImpl || fetch),
      areaUsersPromise,
    ]);
    return jsonRes(200, { ok: true, lineQuota, lineAreaUsers });
  };
}

export function createAdminAdminsHandler(deps) {
  return async function handleAdminAdmins(request) {
    const auth = await requireSuperadmin(request, ['GET', 'POST'], deps);
    if (auth.error) return auth.error;
    const { claims, method, store } = auth;

    try {
      if (method === 'GET') {
        const [admins, invites] = await Promise.all([store.listAdmins(), store.listPendingCodes()]);
        const safeAdmins = admins.map((a) => ({
          id: adminPublicId(a.userId),
          name: a.name || '',
          picture: a.picture || '',
          maskedUserId: maskUserId(a.userId),
          boundAt: a.boundAt || null,
          lastLoginAt: a.lastLoginAt || null,
          addedBy: a.addedBy || 'script',
          self: a.userId === claims.userId,
          protected: isProtectedAdmin(a),
          removable: a.userId !== claims.userId && !isProtectedAdmin(a) && admins.length > 1,
        }));
        return jsonRes(200, { ok: true, admins: safeAdmins, invites });
      }

      const body = await parseJsonObject(request);
      const id = body && typeof body.id === 'string' ? body.id.trim() : '';
      if (!body || body.action !== 'remove' || !id) {
        return jsonRes(400, { ok: false, error: 'invalid_request' });
      }

      const res = await store.removeAdmin(id, { actorUserId: claims.userId });
      if (!res || !res.ok) {
        if (res && ['last_admin', 'cannot_remove_self', 'protected_admin'].includes(res.error)) {
          return jsonRes(409, { ok: false, error: res.error });
        }
        return jsonRes(404, { ok: false, error: 'not_found' });
      }
      await store.addAudit({
        action: 'ADMIN_REMOVE',
        actor: claims.userId,
        actorName: claims.name,
        detail: { target: maskUserId(res.removed.userId) },
      });
      return jsonRes(200, { ok: true });
    } catch {
      return jsonRes(503, { ok: false, error: 'storage' });
    }
  };
}

export function createAdminInvitesHandler(deps) {
  return async function handleAdminInvites(request) {
    const auth = await requireSuperadmin(request, 'POST', deps);
    if (auth.error) return auth.error;
    const { claims, store } = auth;

    const body = await parseJsonObject(request);
    if (!body || typeof body.action !== 'string') {
      return jsonRes(400, { ok: false, error: 'invalid_request' });
    }

    try {
      if (body.action === 'create') {
        const res = await store.createInvite(claims.userId);
        if (!res || !res.ok) {
          if (res && res.error === 'too_many_invites') {
            return jsonRes(409, { ok: false, error: 'too_many_invites' });
          }
          return jsonRes(503, { ok: false, error: 'storage' });
        }
        await store.addAudit({
          action: 'INVITE_CREATE',
          actor: claims.userId,
          actorName: claims.name,
          detail: { id: res.id },
        });
        return jsonRes(200, { ok: true, code: res.code, expiresAt: res.expiresAt, id: res.id });
      }

      if (body.action === 'revoke') {
        const id = typeof body.id === 'string' ? body.id.trim() : '';
        if (!id) {
          return jsonRes(400, { ok: false, error: 'invalid_request' });
        }
        const res = await store.revokeInvite(id);
        if (!res || !res.ok) {
          return jsonRes(404, { ok: false, error: 'not_found' });
        }
        await store.addAudit({
          action: 'INVITE_REVOKE',
          actor: claims.userId,
          actorName: claims.name,
          detail: { id },
        });
        return jsonRes(200, { ok: true });
      }

      return jsonRes(400, { ok: false, error: 'invalid_request' });
    } catch {
      return jsonRes(503, { ok: false, error: 'storage' });
    }
  };
}

const LOG_MAX_WINDOW_MS = 90 * 24 * 3600 * 1000;

function parseBoundaryDate(raw, endOfDay = false) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return Date.parse(`${s}T${endOfDay ? '23:59:59' : '00:00:00'}+07:00`);
  }
  return Date.parse(s);
}

export function createAdminLogHandler(deps) {
  return async function handleAdminLog(request) {
    const auth = await requireSuperadmin(request, 'GET', deps);
    if (auth.error) return auth.error;
    const { store } = auth;

    const url = new URL(request.url, 'https://example.test');
    const qParams = url.searchParams;
    const nowMs = Date.now();

    const untilParam = qParams.get('until');
    const sinceParam = qParams.get('since');
    const untilMs = untilParam ? parseBoundaryDate(untilParam, true) : nowMs;
    const sinceMs = sinceParam ? parseBoundaryDate(sinceParam, false) : (untilMs - 30 * 24 * 3600 * 1000);

    if (!Number.isFinite(sinceMs) || !Number.isFinite(untilMs) || untilMs < sinceMs || (untilMs - sinceMs) > LOG_MAX_WINDOW_MS) {
      return jsonRes(400, { ok: false, error: 'invalid_window' });
    }

    const sinceIso = new Date(sinceMs).toISOString();
    const untilIso = new Date(untilMs).toISOString();

    const gas = deps.gas;
    const gasRes = gas
      ? await gas.call('log.list', { since: sinceIso, until: untilIso })
      : { ok: false, error: 'not_configured' };

    let sheetSource = 'error';
    if (gasRes && gasRes.ok) sheetSource = 'ok';
    else if (gasRes && gasRes.error === 'not_configured') sheetSource = 'not_configured';
    else if (gasRes && gasRes.error === 'timeout') sheetSource = 'timeout';

    let audits = [];
    try {
      audits = await store.listAudit({ limit: 500 });
    } catch {
      return jsonRes(503, { ok: false, error: 'storage' });
    }

    const filteredAudits = audits.filter((ev) => {
      const ms = Date.parse(ev && ev.at);
      return Number.isFinite(ms) && ms >= sinceMs && ms <= untilMs;
    });

    const sheetRows = gasRes && gasRes.ok && gasRes.data && Array.isArray(gasRes.data.items)
      ? gasRes.data.items.map(normalizeSheetRow)
      : [];
    const adminRows = filteredAudits.map(normalizeAdminAudit);

    const folded = foldDuplicates([...sheetRows, ...adminRows]);
    const filtered = filterRows(folded, {
      system: qParams.get('system') || '',
      action: qParams.get('action') || '',
      district: qParams.get('district') || '',
      tambon: qParams.get('tambon') || '',
      q: qParams.get('q') || '',
    });
    const paged = pageRows(filtered, qParams.get('cursor'), PAGE_SIZE);

    return jsonRes(200, {
      ok: true,
      items: paged.items,
      nextCursor: paged.nextCursor,
      capped: Boolean(gasRes && gasRes.ok && gasRes.data && gasRes.data.capped),
      sources: {
        sheet: sheetSource,
        admin: 'ok',
      },
    });
  };
}

export function createAdminDeletesHandler(deps) {
  return async function handleAdminDeletes(request) {
    const auth = await requireSuperadmin(request, ['GET', 'POST'], deps);
    if (auth.error) return auth.error;
    const { claims, method, store } = auth;
    const gas = deps.gas;

    if (method === 'GET') {
      const res = gas ? await gas.call('deletes.list', {}) : { ok: false, error: 'not_configured' };
      if (!res || !res.ok) {
        if (res && res.error === 'not_configured') {
          return jsonRes(503, { ok: false, error: 'gas_not_configured' });
        }
        return jsonRes(502, { ok: false, error: res && res.error === 'timeout' ? 'timeout' : 'gas_error' });
      }
      return jsonRes(200, { ok: true, items: Array.isArray(res.data && res.data.items) ? res.data.items : [] });
    }

    const body = await parseJsonObject(request);
    const action = body && typeof body.action === 'string' ? body.action.trim() : '';
    const requestId = body && typeof body.requestId === 'string' ? body.requestId.trim() : '';
    const reason = body && typeof body.reason === 'string' ? body.reason.trim() : '';

    if ((action !== 'approve' && action !== 'reject') || !requestId || requestId.length > 128) {
      return jsonRes(400, { ok: false, error: 'invalid_request' });
    }
    if (action === 'reject' && (reason.length < 1 || reason.length > 300)) {
      return jsonRes(400, { ok: false, error: 'invalid_request' });
    }

    const gasAction = action === 'approve' ? 'deletes.approve' : 'deletes.reject';
    const gasBody = action === 'approve'
      ? { requestId, actor: { userId: claims.userId, name: claims.name || '' } }
      : { requestId, reason, actor: { userId: claims.userId, name: claims.name || '' } };

    const res = gas ? await gas.call(gasAction, gasBody) : { ok: false, error: 'not_configured' };
    if (!res || !res.ok) {
      const err = res && res.error;
      if (err === 'not_configured') return jsonRes(503, { ok: false, error: 'gas_not_configured' });
      if (err === 'already_processed') return jsonRes(409, { ok: false, error: 'already_processed' });
      if (err === 'not_found') return jsonRes(404, { ok: false, error: 'not_found' });
      if (err === 'timeout') return jsonRes(502, { ok: false, error: 'timeout' });
      return jsonRes(502, { ok: false, error: err || 'gas_error' });
    }

    try {
      await store.addAudit({
        action: action === 'approve' ? 'DELETE_APPROVE' : 'DELETE_REJECT',
        actor: claims.userId,
        actorName: claims.name,
        detail: {
          requestId: (res.data && res.data.requestId) || requestId,
          waterSourceId: (res.data && res.data.waterSourceId) || '',
          waterName: (res.data && res.data.waterName) || '',
        },
      });
    } catch (err) {
      console.error('superadmin audit write failed:', err && err.message ? err.message : err);
    }

    return jsonRes(200, { ok: true });
  };
}

function mapGasSheetResult(gasRes) {
  if (gasRes && gasRes.ok) return 'ok';
  const err = gasRes && gasRes.error;
  if (err === 'no_row') return 'no_row';
  if (err === 'exists') return 'exists';
  return 'error';
}

// Netlify sync functions stop at 10 s. Supabase + GAS run back to back, so GAS only gets what is
// left of an 8.5 s budget (min 1.5 s): a slow Sheet must never kill the function after Supabase
// already changed the password (the response carrying it would be lost).
const ACCOUNTS_BUDGET_MS = 8500;
function gasTimeoutLeft(startedAt, now = Date.now()) {
  return Math.max(1500, ACCOUNTS_BUDGET_MS - (now - startedAt));
}

function pickPassword(body, generatePassword) {
  const raw = body && Object.prototype.hasOwnProperty.call(body, 'password') ? body.password : undefined;
  if (raw === undefined || raw === null || raw === '') return { password: generatePassword(), custom: false };
  const err = validateCustomPassword(raw);
  if (err) return { error: err };
  return { password: raw, custom: true };
}

export function createAdminAccountsHandler(deps) {
  return async function handleAdminAccounts(request) {
    const startedAt = Date.now();
    const auth = await requireSuperadmin(request, ['GET', 'POST'], deps);
    if (auth.error) return auth.error;
    const { claims, method, store } = auth;
    const supabase = deps.supabase;
    const gas = deps.gas;
    const generatePassword = deps.generatePassword || generateAccountPassword;

    if (method === 'GET') {
      const res = supabase ? await supabase.call('superadmin.accounts.list', {}) : { ok: false, error: 'not_configured' };
      if (!res || !res.ok) {
        if (res && res.error === 'not_configured') {
          return jsonRes(503, { ok: false, error: 'supabase_not_configured' });
        }
        return jsonRes(502, { ok: false, error: res && res.error === 'timeout' ? 'timeout' : 'supabase_error' });
      }
      return jsonRes(200, {
        ok: true,
        accounts: Array.isArray(res.data && res.data.accounts) ? res.data.accounts : [],
        areas: Array.isArray(res.data && res.data.areas) ? res.data.areas : [],
      });
    }

    const body = await parseJsonObject(request);
    const action = body && typeof body.action === 'string' ? body.action.trim() : '';
    const sbActor = { name: claims.name || '', maskedLineId: maskUserId(claims.userId) };
    const gasActorName = claims.name || maskUserId(claims.userId) || 'ผู้ดูแลระบบ';

    if (action === 'create') {
      const username = body && typeof body.username === 'string' ? body.username.trim() : '';
      const displayName = body && typeof body.displayName === 'string' ? body.displayName.trim() : '';
      if (body && body.role !== undefined && body.role !== null && typeof body.role !== 'string') {
        return jsonRes(400, { ok: false, error: 'invalid_request' });
      }
      const rawRole = body && typeof body.role === 'string' ? body.role.trim().toUpperCase() : '';
      const role = rawRole || 'TECHNICIAN';
      if (role !== 'TECHNICIAN' && role !== 'ADMIN') {
        return jsonRes(400, { ok: false, error: 'invalid_request' });
      }
      const isAdmin = role === 'ADMIN';
      const areaCode = isAdmin ? '' : (body && typeof body.areaCode === 'string' ? body.areaCode.trim() : '');
      if (!username || username.length > 64 || !displayName || displayName.length > 100 || (!isAdmin && (!areaCode || areaCode.length > 32))) {
        return jsonRes(400, { ok: false, error: 'invalid_request' });
      }
      const picked = pickPassword(body, generatePassword);
      if (picked.error) return jsonRes(400, { ok: false, error: picked.error });
      const { password } = picked;
      const sbPayload = isAdmin
        ? { username, displayName, role: 'ADMIN', password, actor: sbActor }
        : { username, displayName, role: 'TECHNICIAN', areaCode, password, actor: sbActor };
      const sbRes = supabase
        ? await supabase.call('superadmin.accounts.create', sbPayload)
        : { ok: false, error: 'not_configured' };
      if (!sbRes || !sbRes.ok) {
        const err = sbRes && sbRes.error;
        if (err === 'not_configured') return jsonRes(503, { ok: false, error: 'supabase_not_configured' });
        if (err === 'USERNAME_IN_USE') return jsonRes(409, { ok: false, error: 'USERNAME_IN_USE' });
        if (err === 'FORBIDDEN') return jsonRes(403, { ok: false, error: 'forbidden_target' });
        if (err === 'VALIDATION_FAILED' || err === 'ACCOUNT_AREA_REQUIRED') return jsonRes(400, { ok: false, error: err });
        return jsonRes(502, { ok: false, error: 'outcome_unknown' });
      }

      const createdUser = (sbRes.data && sbRes.data.user) || { username, displayName, role, areaCode: isAdmin ? null : areaCode };
      const resolvedAreaCode = isAdmin ? null : (createdUser.areaCode || areaCode);
      const gasPayload = isAdmin
        ? {
            username: createdUser.username || username,
            displayName: createdUser.displayName || displayName,
            role: 'ADMIN',
            password,
            createdBy: gasActorName,
          }
        : {
            username: createdUser.username || username,
            displayName: createdUser.displayName || displayName,
            role: 'TECHNICIAN',
            password,
            areaCode: resolvedAreaCode,
            createdBy: gasActorName,
          };
      const gasRes = gas
        ? await gas.call('users.create', gasPayload, { timeoutMs: gasTimeoutLeft(startedAt) })
        : { ok: false, error: 'not_configured' };
      const sheet = mapGasSheetResult(gasRes);

      try {
        await store.addAudit({
          action: 'ACCOUNT_CREATE',
          actor: claims.userId,
          actorName: claims.name,
          detail: { username: createdUser.username || username, areaCode: resolvedAreaCode, sheet, customPassword: picked.custom },
        });
      } catch (err) {
        console.error('superadmin audit write failed:', err && err.message ? err.message : err);
      }

      return jsonRes(200, { ok: true, password, user: createdUser, sheet });
    }

    if (action === 'reset') {
      const userId = body && typeof body.userId === 'string' ? body.userId.trim() : '';
      const expectedVersion = body && typeof body.expectedVersion === 'string' ? body.expectedVersion.trim() : '';
      if (!userId || !expectedVersion) {
        return jsonRes(400, { ok: false, error: 'invalid_request' });
      }
      const picked = pickPassword(body, generatePassword);
      if (picked.error) return jsonRes(400, { ok: false, error: picked.error });
      const { password } = picked;
      const sbRes = supabase
        ? await supabase.call('superadmin.accounts.resetPassword', {
            userId,
            approvedVersion: expectedVersion,
            expectedVersion,
            password,
            actor: sbActor,
          })
        : { ok: false, error: 'not_configured' };
      if (!sbRes || !sbRes.ok) {
        const err = sbRes && sbRes.error;
        if (err === 'not_configured') return jsonRes(503, { ok: false, error: 'supabase_not_configured' });
        if (err === 'CONFLICT') return jsonRes(409, { ok: false, error: 'CONFLICT' });
        if (err === 'FORBIDDEN') return jsonRes(403, { ok: false, error: 'forbidden_target' });
        if (err === 'NOT_FOUND') return jsonRes(404, { ok: false, error: 'NOT_FOUND' });
        return jsonRes(502, { ok: false, error: 'outcome_unknown' });
      }

      const updatedUser = (sbRes.data && sbRes.data.user) || { userId };
      const gasRes = gas && updatedUser.username
        ? await gas.call('users.setPassword', { username: updatedUser.username, password }, { timeoutMs: gasTimeoutLeft(startedAt) })
        : { ok: false, error: 'not_configured' };
      const sheet = mapGasSheetResult(gasRes);

      try {
        await store.addAudit({
          action: 'ACCOUNT_RESET',
          actor: claims.userId,
          actorName: claims.name,
          detail: { username: updatedUser.username || userId, areaCode: updatedUser.areaCode || null, sheet, customPassword: picked.custom },
        });
      } catch (err) {
        console.error('superadmin audit write failed:', err && err.message ? err.message : err);
      }

      return jsonRes(200, { ok: true, password, user: updatedUser, sheet });
    }

    if (action === 'disable' || action === 'enable') {
      const userId = body && typeof body.userId === 'string' ? body.userId.trim() : '';
      const expectedVersion = body && typeof body.expectedVersion === 'string' ? body.expectedVersion.trim() : '';
      if (!userId || !expectedVersion) {
        return jsonRes(400, { ok: false, error: 'invalid_request' });
      }
      const statusVal = action === 'disable' ? 'DISABLED' : 'ACTIVE';
      const sbRes = supabase
        ? await supabase.call('superadmin.accounts.setStatus', {
            userId,
            expectedVersion,
            status: statusVal,
            actor: sbActor,
          })
        : { ok: false, error: 'not_configured' };
      if (!sbRes || !sbRes.ok) {
        const err = sbRes && sbRes.error;
        if (err === 'not_configured') return jsonRes(503, { ok: false, error: 'supabase_not_configured' });
        if (err === 'CONFLICT') return jsonRes(409, { ok: false, error: 'CONFLICT' });
        if (err === 'FORBIDDEN') return jsonRes(403, { ok: false, error: 'forbidden_target' });
        if (err === 'NOT_FOUND') return jsonRes(404, { ok: false, error: 'NOT_FOUND' });
        if (err === 'ACCOUNT_AREA_REQUIRED' || err === 'VALIDATION_FAILED') return jsonRes(400, { ok: false, error: err });
        return jsonRes(502, { ok: false, error: err || 'supabase_error' });
      }

      const updatedUser = (sbRes.data && sbRes.data.user) || { userId, status: statusVal };
      const gasRes = gas && updatedUser.username
        ? await gas.call('users.setActive', { username: updatedUser.username, active: action === 'enable' }, { timeoutMs: gasTimeoutLeft(startedAt) })
        : { ok: false, error: 'not_configured' };
      const sheet = mapGasSheetResult(gasRes);

      try {
        await store.addAudit({
          action: action === 'disable' ? 'ACCOUNT_DISABLE' : 'ACCOUNT_ENABLE',
          actor: claims.userId,
          actorName: claims.name,
          detail: { username: updatedUser.username || userId, areaCode: updatedUser.areaCode || null, sheet },
        });
      } catch (err) {
        console.error('superadmin audit write failed:', err && err.message ? err.message : err);
      }

      return jsonRes(200, { ok: true, user: updatedUser, sheet });
    }

    return jsonRes(400, { ok: false, error: 'invalid_request' });
  };
}
