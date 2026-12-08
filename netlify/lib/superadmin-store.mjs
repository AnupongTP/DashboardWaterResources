import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

export const SUPERADMIN_STORE = 'superadmin';
export const INVITE_TTL_MS = 86_400_000;
export const MAX_PENDING_INVITES = 5;

const BINDING_KEY = 'binding';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOUCH_AUDIT_INTERVAL_MS = 30 * 60 * 1000;
const DEFAULT_RATE_WINDOW_MS = 15 * 60 * 1000;

export function generateCode(randomBytes = crypto.randomBytes) {
  const bytes = randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i += 1) {
    raw += CODE_ALPHABET[bytes[i] & 31];
  }
  return `SA-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function adminKey(userId) {
  const uid = String(userId == null ? '' : userId);
  const hex = crypto.createHash('sha256').update(uid).digest('hex');
  return `admins/${hex}`;
}

export function publicId(hex) {
  return String(hex == null ? '' : hex).slice(0, 16);
}

function adminId(userId) {
  return publicId(crypto.createHash('sha256').update(String(userId == null ? '' : userId)).digest('hex'));
}

export function hashCode(code) {
  const norm = String(code == null ? '' : code)
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
  if (!norm) return '';
  return crypto.createHash('sha256').update(norm).digest('hex');
}

export function maskUserId(id) {
  const s = String(id == null ? '' : id).trim();
  if (!s) return '';
  if (s.length <= 8) return `${s.slice(0, 2)}…${s.slice(-2)}`;
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

// SA ที่ผูกด้วยรหัสจากสคริปต์ (หรือย้ายมาจากการผูกเดิม) = ผู้ดูแลหลัก ถอดได้ด้วยสคริปต์ --unbind เท่านั้น
export function isProtectedAdmin(admin) {
  const by = admin && admin.addedBy ? String(admin.addedBy) : 'script';
  return by === 'script' || by === 'legacy';
}

export function defaultSuperadminStore() {
  return getStore({ name: SUPERADMIN_STORE, consistency: 'strong' });
}

export function createSuperadminStore(store, { now = () => new Date() } = {}) {
  if (!store) throw new Error('superadmin store instance required');

  const nowDate = () => {
    const d = now();
    return d instanceof Date ? d : new Date(d);
  };

  async function migrateLegacyBinding() {
    const legacy = await store.get(BINDING_KEY, { type: 'json' });
    if (!legacy || typeof legacy !== 'object' || !legacy.userId) return false;
    const uid = String(legacy.userId).trim();
    if (!uid) return false;
    await store.setJSON(
      adminKey(uid),
      {
        userId: uid,
        name: typeof legacy.name === 'string' ? legacy.name : '',
        picture: typeof legacy.picture === 'string' ? legacy.picture : '',
        boundAt: legacy.boundAt || nowDate().toISOString(),
        lastLoginAt: legacy.lastLoginAt ?? null,
        addedBy: 'legacy',
        codeHash: typeof legacy.codeHash === 'string' ? legacy.codeHash : '',
      },
      { onlyIfNew: true },
    );
    await store.delete(BINDING_KEY);
    return true;
  }

  async function isAdmin(userId) {
    const uid = String(userId == null ? '' : userId).trim();
    if (!uid) return null;
    await migrateLegacyBinding();
    const val = await store.get(adminKey(uid), { type: 'json' });
    return val && typeof val === 'object' ? val : null;
  }

  async function listAdmins() {
    await migrateLegacyBinding();
    const res = await store.list({ prefix: 'admins/' });
    const keys = (res && Array.isArray(res.blobs) ? res.blobs : []).map((b) => b.key);
    const entries = await Promise.all(keys.map((k) => store.get(k, { type: 'json' })));
    return entries
      .filter((a) => a && typeof a === 'object' && a.userId)
      .sort((a, b) => (a.boundAt || '').localeCompare(b.boundAt || '') || String(a.userId).localeCompare(String(b.userId)));
  }

  function isCodePending(data, curMs) {
    if (!data || typeof data !== 'object') return false;
    if (data.usedAt || data.revokedAt) return false;
    if (data.expiresAt != null) {
      const expMs = Date.parse(data.expiresAt);
      if (!Number.isFinite(expMs) || expMs <= curMs) return false;
    }
    return true;
  }

  async function listPendingCodes() {
    const curMs = nowDate().getTime();
    const res = await store.list({ prefix: 'codes/' });
    const keys = (res && Array.isArray(res.blobs) ? res.blobs : []).map((b) => b.key);
    const items = await Promise.all(
      keys.map(async (key) => ({ key, data: await store.get(key, { type: 'json' }) })),
    );
    return items
      .filter(({ data }) => isCodePending(data, curMs))
      .map(({ key, data }) => ({
        id: publicId(key.slice('codes/'.length)),
        createdAt: data.createdAt || null,
        expiresAt: data.expiresAt ?? null,
        createdBy: data.createdBy || 'script',
      }))
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '') || a.id.localeCompare(b.id));
  }

  async function hasValidCode() {
    return (await listPendingCodes()).length > 0;
  }

  async function claimCode(code, profile = {}) {
    const hash = hashCode(code);
    const userId = String(profile.userId || '').trim();
    if (!hash || !userId) return { ok: false, error: 'code_invalid' };

    if (await isAdmin(userId)) {
      return { ok: false, error: 'already_superadmin' };
    }

    const codeKey = `codes/${hash}`;
    const entry = await store.getWithMetadata(codeKey, { type: 'json' });
    if (!entry || !entry.data) {
      return { ok: false, error: 'code_invalid' };
    }
    if (entry.data.usedAt) {
      return { ok: false, error: 'code_used' };
    }
    const curMs = nowDate().getTime();
    if (entry.data.revokedAt || !isCodePending(entry.data, curMs)) {
      return { ok: false, error: 'code_invalid' };
    }

    const nowIso = new Date(curMs).toISOString();
    const res = await store.setJSON(
      codeKey,
      { ...entry.data, usedAt: nowIso, usedBy: maskUserId(userId) },
      { onlyIfMatch: entry.etag },
    );
    if (!res || res.modified === false) {
      return { ok: false, error: 'code_used' };
    }

    const admin = {
      userId,
      name: typeof profile.name === 'string' ? profile.name : '',
      picture: typeof profile.picture === 'string' ? profile.picture : '',
      boundAt: nowIso,
      lastLoginAt: null,
      addedBy: entry.data.createdBy || 'script',
      codeHash: hash,
    };
    await store.setJSON(adminKey(userId), admin);
    return { ok: true, admin };
  }

  async function createInvite(createdByUserId, { randomBytes = crypto.randomBytes } = {}) {
    const pending = await listPendingCodes();
    if (pending.length >= MAX_PENDING_INVITES) {
      return { ok: false, error: 'too_many_invites' };
    }
    const curMs = nowDate().getTime();
    const createdAt = new Date(curMs).toISOString();
    const expiresAt = new Date(curMs + INVITE_TTL_MS).toISOString();
    const createdBy = maskUserId(createdByUserId) || 'script';

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const code = generateCode(randomBytes);
      const hash = hashCode(code);
      const res = await store.setJSON(
        `codes/${hash}`,
        { createdAt, expiresAt, createdBy, usedAt: null, usedBy: null, revokedAt: null },
        { onlyIfNew: true },
      );
      if (!res || res.modified !== false) {
        return { ok: true, code, expiresAt, id: publicId(hash) };
      }
    }
    throw new Error('failed to allocate unique invite code');
  }

  async function revokeInvite(id) {
    const targetId = String(id == null ? '' : id).trim();
    if (!targetId) return { ok: false, error: 'not_found' };
    const res = await store.list({ prefix: 'codes/' });
    const keys = (res && Array.isArray(res.blobs) ? res.blobs : []).map((b) => b.key);
    const matchKey = keys.find((k) => publicId(k.slice('codes/'.length)) === targetId);
    if (!matchKey) return { ok: false, error: 'not_found' };

    const entry = await store.getWithMetadata(matchKey, { type: 'json' });
    const curMs = nowDate().getTime();
    if (!entry || !isCodePending(entry.data, curMs)) {
      return { ok: false, error: 'not_found' };
    }
    const save = await store.setJSON(
      matchKey,
      { ...entry.data, revokedAt: new Date(curMs).toISOString() },
      { onlyIfMatch: entry.etag },
    );
    if (!save || save.modified === false) {
      return { ok: false, error: 'not_found' };
    }
    return { ok: true };
  }

  // actorUserId = SA ที่กดถอด; ถอดตัวเองไม่ได้ และ SA ที่ผูกด้วยสคริปต์ (script/legacy) ถอดจากหน้าเว็บไม่ได้
  async function removeAdmin(id, { actorUserId } = {}) {
    const targetId = String(id == null ? '' : id).trim();
    if (!targetId) return { ok: false, error: 'not_found' };
    const admins = await listAdmins();
    const target = admins.find((a) => adminId(a.userId) === targetId);
    if (!target) return { ok: false, error: 'not_found' };
    if (actorUserId && target.userId === String(actorUserId).trim()) return { ok: false, error: 'cannot_remove_self' };
    if (isProtectedAdmin(target)) return { ok: false, error: 'protected_admin' };
    if (admins.length <= 1) return { ok: false, error: 'last_admin' };

    const key = adminKey(target.userId);
    await store.delete(key);

    // ถอดพร้อมกันจนเหลือ 0 คน: คืนสิทธิ์เสมอ (ทุกฝั่งได้ last_admin) ไม่มีทางเหลือ 0
    const after = await listAdmins();
    if (after.length === 0) {
      await store.setJSON(key, target);
      return { ok: false, error: 'last_admin' };
    }
    return { ok: true, removed: target };
  }

  async function touchLogin(userId) {
    const admin = await isAdmin(userId);
    if (!admin) return false;
    const curMs = nowDate().getTime();
    const prevMs = admin.lastLoginAt ? Date.parse(admin.lastLoginAt) : NaN;
    const shouldAudit = !Number.isFinite(prevMs) || (curMs - prevMs) > TOUCH_AUDIT_INTERVAL_MS;
    await store.setJSON(adminKey(admin.userId), {
      ...admin,
      lastLoginAt: new Date(curMs).toISOString(),
    });
    return shouldAudit;
  }

  async function addAudit({ action, actor, actorName, detail } = {}) {
    const nowIso = nowDate().toISOString();
    const payload = {
      at: nowIso,
      action: String(action || ''),
      actor: maskUserId(actor),
      ...(actorName ? { actorName: String(actorName) } : {}),
      ...(detail !== undefined ? { detail } : {}),
    };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const key = `audit/${nowIso}-${crypto.randomBytes(3).toString('hex')}`;
      const res = await store.setJSON(key, payload, { onlyIfNew: true });
      if (!res || res.modified !== false) return key;
    }
    const fallbackKey = `audit/${nowIso}-${crypto.randomBytes(4).toString('hex')}`;
    await store.setJSON(fallbackKey, payload);
    return fallbackKey;
  }

  async function listAudit({ limit = 50 } = {}) {
    const res = await store.list({ prefix: 'audit/' });
    const keys = (res && Array.isArray(res.blobs) ? res.blobs : [])
      .map((b) => b.key)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, Math.max(0, Number(limit) || 50));
    const items = await Promise.all(keys.map((k) => store.get(k, { type: 'json' })));
    return items.filter(Boolean);
  }

  async function hitRateLimit(key, { max = 5, windowMs = DEFAULT_RATE_WINDOW_MS } = {}) {
    const curMs = nowDate().getTime();
    const bucket = Math.floor(curMs / windowMs);
    const rKey = `rate/${String(key || '')}/${bucket}`;
    const prev = await store.get(rKey, { type: 'json' });
    const count = (prev && Number.isFinite(prev.count) ? prev.count : 0) + 1;
    await store.setJSON(rKey, { count, updatedAt: new Date(curMs).toISOString() });
    return { limited: count > max, count };
  }

  async function resetRateLimit(key, { windowMs = DEFAULT_RATE_WINDOW_MS } = {}) {
    const curMs = nowDate().getTime();
    const bucket = Math.floor(curMs / windowMs);
    const rKey = `rate/${String(key || '')}/${bucket}`;
    await store.delete(rKey);
  }

  return {
    migrateLegacyBinding,
    isAdmin,
    listAdmins,
    claimCode,
    createInvite,
    listPendingCodes,
    hasValidCode,
    revokeInvite,
    removeAdmin,
    touchLogin,
    addAudit,
    listAudit,
    hitRateLimit,
    resetRateLimit,
  };
}
