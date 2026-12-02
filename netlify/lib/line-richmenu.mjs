// ผูกริชเมนูให้ผู้ใช้รายคน (LINE Messaging API) โดยหา richMenuId จาก alias ที่สคริปต์ scripts/line/create-rich-menu.mjs สร้างไว้
// link() คืน true = ผูกสำเร็จ, false = ผูกไม่สำเร็จ, null = ยังไม่มี alias (ยังไม่ได้รันสคริปต์สร้างเมนู) — ไม่ throw

export const RICHMENU_ALIASES = Object.freeze({ general: 'kwankukkeb-general', staff: 'kwankukkeb-staff', exec: 'kwankukkeb-exec' });

// เจ้าหน้าที่ อปท. → เมนูเจ้าหน้าที่ 5 ช่อง (มีผู้ดูแลระบบ); อำเภอ/จังหวัด (ADMN, LD-ADMN) → เมนูบริหาร 4 ช่อง
export function staffMenuKind(areaType) {
  return areaType === 'authority' ? 'staff' : 'exec';
}

const API = 'https://api.line.me/v2/bot';

function shortId(userId) {
  const s = String(userId || '');
  return s.length > 8 ? s.slice(0, 4) + '…' + s.slice(-2) : '…';
}

export function createMenuLinker({ accessToken, fetchImpl = fetch, timeoutMs = 4000 } = {}) {
  const token = typeof accessToken === 'string' ? accessToken.trim() : '';
  const cache = new Map();
  let warnedNoToken = false;

  const request = (url, method) => fetchImpl(url, {
    method,
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(timeoutMs)
  });

  // คืน richMenuId | null (alias ไม่มี) ; throw เมื่อ error อื่น
  async function resolve(kind) {
    const res = await request(`${API}/richmenu/alias/${encodeURIComponent(RICHMENU_ALIASES[kind])}`, 'GET');
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('alias status ' + res.status);
    const body = await res.json();
    if (!body || typeof body.richMenuId !== 'string' || !body.richMenuId) throw new Error('alias without richMenuId');
    cache.set(kind, body.richMenuId);
    return body.richMenuId;
  }

  const post = (userId, richMenuId) =>
    request(`${API}/user/${encodeURIComponent(userId)}/richmenu/${encodeURIComponent(richMenuId)}`, 'POST');

  return {
    // ถอดเมนูรายคน → ผู้ใช้เห็นเมนู default (เมนูแรก); true = LINE ตอบ 2xx
    async unlink(userId) {
      if (typeof userId !== 'string' || !userId) return false;
      if (!token) {
        if (!warnedNoToken) {
          console.error('line-richmenu missing env: LINE_CHANNEL_ACCESS_TOKEN');
          warnedNoToken = true;
        }
        return false;
      }
      try {
        const res = await request(`${API}/user/${encodeURIComponent(userId)}/richmenu`, 'DELETE');
        if (res.ok) return true;
        console.error('line-richmenu unlink failed:', shortId(userId), 'status', res.status);
        return false;
      } catch (error) {
        console.error('line-richmenu unlink error:', shortId(userId), error && error.name ? error.name : 'error');
        return false;
      }
    },

    async link(userId, kind) {
      if (!Object.prototype.hasOwnProperty.call(RICHMENU_ALIASES, kind) || typeof userId !== 'string' || !userId) return false;
      if (!token) {
        if (!warnedNoToken) {
          console.error('line-richmenu missing env: LINE_CHANNEL_ACCESS_TOKEN');
          warnedNoToken = true;
        }
        return false;
      }
      try {
        const fromCache = cache.has(kind);
        let id = fromCache ? cache.get(kind) : await resolve(kind);
        if (id === null) return null;
        let res = await post(userId, id);
        if (!res.ok && fromCache && (res.status === 400 || res.status === 404)) {
          cache.delete(kind);
          id = await resolve(kind);
          if (id === null) return null;
          res = await post(userId, id);
        }
        if (!res.ok) {
          console.error('line-richmenu link failed:', kind, shortId(userId), 'status', res.status);
          return false;
        }
        return true;
      } catch (error) {
        console.error('line-richmenu link error:', kind, shortId(userId), error && error.name ? error.name : 'error');
        return false;
      }
    }
  };
}
