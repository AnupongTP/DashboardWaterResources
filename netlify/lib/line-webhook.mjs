import crypto from 'node:crypto';
import { findArea, DASHBOARD_ORIGIN } from './line-areas.mjs';

export const WATER_LIFF  = 'https://liff.line.me/2011020414-b0taNEeB';
export const WATER_ADMIN = 'https://liff.line.me/2011020414-MGeiCo8P';
export const WS_ORIGIN   = 'https://dashboard-village-watersupply.netlify.app';
export const WS_ADMIN    = WS_ORIGIN + '/technician/';
export const REPLY_URL   = 'https://api.line.me/v2/bot/message/reply';
// ไอคอนปุ่ม Quick Reply (site/line/icons/) — แหล่งน้ำ = หยดน้ำ, ประปา = ก๊อกน้ำ
export const ICON_WATER  = DASHBOARD_ORIGIN + '/line/icons/qr-water.png';
export const ICON_SUPPLY = DASHBOARD_ORIGIN + '/line/icons/qr-supply.png';
export const ICON_WATER_ADMIN  = DASHBOARD_ORIGIN + '/line/icons/qr-water-admin.png';
export const ICON_SUPPLY_ADMIN = DASHBOARD_ORIGIN + '/line/icons/qr-supply-admin.png';

function jsonReply(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }
  });
}

function quickReplyItems(pairs) {
  return {
    items: pairs.map(([label, uri, imageUrl]) => ({
      type: 'action',
      imageUrl,
      action: { type: 'uri', label, uri }
    }))
  };
}

export function verifySignature(rawBody, signature, secret) {
  if (typeof rawBody !== 'string' || typeof signature !== 'string' || typeof secret !== 'string') {
    return false;
  }
  if (!signature || !secret) return false;
  try {
    const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64');
    const a = Buffer.from(signature, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function buildDashboardMessage(record, { perArea } = {}) {
  const area = record?.mode === 'staff' ? findArea(record.type, record.slug) : null;
  const areaName = area ? area.name : 'ภาพรวมจังหวัดพะเยา';
  const wsUrl = perArea && area && area.type !== 'province' ? `${WS_ORIGIN}/${area.type}/${area.slug}/` : `${WS_ORIGIN}/`;
  let text = `เลือกแดชบอร์ด (พื้นที่: ${areaName})\nกดเลือกที่ปุ่มด้านล่าง`;
  if (record === null || record === undefined) {
    text += '\nตั้งค่าพื้นที่ได้ที่ปุ่ม "ตั้งค่าพื้นที่" ในเมนู';
  }
  return {
    type: 'text',
    text,
    quickReply: quickReplyItems([
      ['แดชบอร์ดแหล่งน้ำ', WATER_LIFF, ICON_WATER],
      ['แดชบอร์ดประปา', wsUrl, ICON_SUPPLY]
    ])
  };
}

export function buildAdminMessage() {
  return {
    type: 'text',
    text: 'เลือกระบบที่ต้องการดูแล\nกดเลือกที่ปุ่มด้านล่าง',
    quickReply: quickReplyItems([
      ['ดูแลระบบแหล่งน้ำ', WATER_ADMIN, ICON_WATER_ADMIN],
      ['ดูแลระบบประปา', WS_ADMIN, ICON_SUPPLY_ADMIN]
    ])
  };
}

export const CHOOSE_GENERAL = 'action=choose-general';
export const CHOOSE_GENERAL_FAIL_TEXT = 'ตั้งค่าไม่สำเร็จ กรุณากด "ผู้ใช้ทั่วไป" อีกครั้ง';

export const REPORT_ACTION = 'action=report';
export const REPORT_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbzYUmqGc2JfHD4n8f6Y8hf-h5RoXVI9Y1IZkUCJrk7NaJ1DrqGRV5q9Pe_BJz0JRgk8wQ/exec';

export function buildReportMessage(record, { reportBaseUrl, storageError } = {}) {
  if (storageError) {
    return {
      type: 'text',
      text: 'ระบบตรวจสอบข้อมูลพื้นที่ขัดข้องชั่วคราว กรุณาลองกดปุ่ม "รายงาน" ใหม่อีกครั้ง'
    };
  }
  if (!record || record.mode === 'general' || (!record.type && !record.slug)) {
    return {
      type: 'text',
      text: 'ยังไม่ได้ตั้งค่าพื้นที่รับผิดชอบ กรุณาตั้งค่าพื้นที่ก่อนเปิดรายงาน',
      quickReply: quickReplyItems([
        ['ตั้งค่าพื้นที่', WATER_LIFF, ICON_WATER]
      ])
    };
  }
  const area = findArea(record.type, record.slug);
  if (!area) {
    return {
      type: 'text',
      text: 'ไม่พบข้อมูลพื้นที่ที่ลงทะเบียนไว้ในระบบ กรุณาตั้งค่าพื้นที่ใหม่อีกครั้ง',
      quickReply: quickReplyItems([
        ['ตั้งค่าพื้นที่', WATER_LIFF, ICON_WATER]
      ])
    };
  }
  const envBase = typeof process !== 'undefined' && process.env && process.env.LINE_REPORT_WEBAPP_URL
    ? String(process.env.LINE_REPORT_WEBAPP_URL).trim()
    : '';
  const baseUrl = String(reportBaseUrl || envBase || REPORT_WEBAPP_URL).trim();
  const sep = baseUrl.includes('?') ? '&' : '?';
  const reportUrl = `${baseUrl}${sep}type=${encodeURIComponent(area.type)}&slug=${encodeURIComponent(area.slug)}&openExternalBrowser=1`;
  return {
    type: 'text',
    text: `รายงานสรุปข้อมูลแหล่งน้ำ (พื้นที่: ${area.name})\nกดเปิดรายงาน PDF ด้านล่าง`,
    quickReply: quickReplyItems([
      ['เปิดรายงาน PDF', reportUrl, ICON_WATER]
    ])
  };
}

export const BACK_TO_ENTRY = 'action=back-to-entry';
export const BACK_TO_ENTRY_FAIL_TEXT = 'กลับสู่เมนูหลักไม่สำเร็จ กรุณากดอีกครั้ง';

// ปุ่ม "ผู้ใช้ทั่วไป" ในเมนูแรก: บันทึกเป็นผู้ใช้ทั่วไป (รวมเจ้าหน้าที่เดิมที่กดกลับสู่เมนูหลักแล้วเลือกใหม่) — คืน true เมื่อผูกเมนูสำเร็จ
async function chooseGeneral(deps, userId) {
  const linker = deps.menuLinker;
  const link = async (kind) => (linker ? (await linker.link(userId, kind)) === true : false);
  try {
    if (!deps.registrations) throw new Error('registrations unavailable');
    await deps.registrations.set(userId, { mode: 'general' });
  } catch (error) {
    console.error('line-webhook choose-general storage error:', error && error.message ? error.message : 'storage_error');
    return false;
  }
  return link('general');
}

export function createWebhookHandler(deps = {}) {
  return async (request) => {
    if (request.method !== 'POST') {
      return jsonReply({ ok: false, error: 'method_not_allowed' }, 405, { Allow: 'POST' });
    }

    const secret = typeof deps.secret === 'string' ? deps.secret.trim() : '';
    const accessToken = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : '';
    if (!secret || !accessToken) {
      const missing = [
        !secret && 'LINE_CHANNEL_SECRET',
        !accessToken && 'LINE_CHANNEL_ACCESS_TOKEN'
      ].filter(Boolean).join(', ');
      console.error('line-webhook missing env:', missing);
      return jsonReply({ ok: false, error: 'config' }, 500);
    }

    const raw = await request.text();
    const signature = request.headers.get('x-line-signature');
    if (!verifySignature(raw, signature, secret)) {
      return jsonReply({ ok: false, error: 'unauthorized' }, 401);
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return jsonReply({ ok: false, error: 'invalid_json' }, 400);
    }

    const events = body && Array.isArray(body.events) ? body.events : [];
    const fetchFn = deps.fetchImpl || fetch;

    for (const ev of events) {
      if (!ev || ev.type !== 'postback') continue;
      const data = ev.postback && ev.postback.data;
      if (data !== 'action=dashboard' && data !== 'action=admin' && data !== REPORT_ACTION && data !== CHOOSE_GENERAL && data !== BACK_TO_ENTRY) continue;
      const replyToken = ev.replyToken;
      const userId = ev.source && ev.source.userId;
      if (typeof replyToken !== 'string' || !replyToken || typeof userId !== 'string' || !userId) continue;

      let message;
      if (data === BACK_TO_ENTRY) {
        // ถอดเมนูรายคน → LINE แสดงเมนูแรก (ลงทะเบียน); ทะเบียนเดิมคงไว้จนกว่าจะเลือกใหม่
        const unlinked = deps.menuLinker && typeof deps.menuLinker.unlink === 'function'
          ? (await deps.menuLinker.unlink(userId)) === true
          : false;
        if (unlinked) continue;
        message = { type: 'text', text: BACK_TO_ENTRY_FAIL_TEXT };
      } else if (data === CHOOSE_GENERAL) {
        // สำเร็จ = เปลี่ยนเมนูอย่างเดียว ไม่ตอบข้อความ; ไม่สำเร็จ = ตอบให้กดใหม่
        if (await chooseGeneral(deps, userId)) continue;
        message = { type: 'text', text: CHOOSE_GENERAL_FAIL_TEXT };
      } else if (data === 'action=dashboard') {
        let record = null;
        try {
          record = deps.registrations ? await deps.registrations.get(userId) : null;
        } catch (error) {
          console.error('line-webhook registrations.get error:', error && error.message ? error.message : 'storage_error');
          record = null;
        }
        message = buildDashboardMessage(record, { perArea: Boolean(deps.perArea) });
      } else if (data === REPORT_ACTION) {
        let record = null;
        let storageError = false;
        try {
          record = deps.registrations ? await deps.registrations.get(userId) : null;
        } catch (error) {
          console.error('line-webhook registrations.get error:', error && error.message ? error.message : 'storage_error');
          storageError = true;
        }
        message = buildReportMessage(record, {
          reportBaseUrl: deps.reportBaseUrl,
          storageError
        });
      } else {
        message = buildAdminMessage();
      }

      try {
        const res = await fetchFn(REPLY_URL, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + accessToken,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ replyToken, messages: [message] })
        });
        if (!res || !res.ok) {
          console.error('line-webhook reply non-ok status:', res ? res.status : 'no_response');
        }
      } catch (error) {
        console.error('line-webhook reply fetch error:', error && error.name ? error.name : 'network_error');
      }
    }

    return jsonReply({ ok: true }, 200);
  };
}
