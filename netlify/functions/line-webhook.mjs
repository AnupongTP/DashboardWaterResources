import { createWebhookHandler } from '../lib/line-webhook.mjs';
import { defaultRegistrations } from '../lib/line-registrations.mjs';
import { createMenuLinker } from '../lib/line-richmenu.mjs';

// สร้าง linker ครั้งเดียวต่อ instance เพื่อ cache richMenuId จาก alias
let linker = { token: null, value: null };
function menuLinker(token) {
  if (linker.token !== token) linker = { token, value: createMenuLinker({ accessToken: token }) };
  return linker.value;
}

export default async (request) => {
  const env = process.env || {};
  const deps = {
    secret: env.LINE_CHANNEL_SECRET,
    accessToken: env.LINE_CHANNEL_ACCESS_TOKEN,
    perArea: env.LINE_WATERSUPPLY_PER_AREA === '1',
    registrations: {
      get: (userId) => defaultRegistrations().get(userId),
      set: (userId, entry) => defaultRegistrations().set(userId, entry)
    },
    menuLinker: menuLinker(env.LINE_CHANNEL_ACCESS_TOKEN),
    fetchImpl: fetch
  };
  return createWebhookHandler(deps)(request);
};
