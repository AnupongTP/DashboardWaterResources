import { verifyIdToken } from './line-client.mjs';
import { parseAreaCodes } from './line-codes.mjs';
import { defaultRegistrations } from './line-registrations.mjs';
import { createMenuLinker } from './line-richmenu.mjs';

// ประกอบ deps จริงจาก environment ของ Netlify: LINE_LOGIN_CHANNEL_ID, LINE_AREA_CODES, LINE_CHANNEL_ACCESS_TOKEN (ผูกริชเมนู)
let cachedCodes = { source: null, map: null };
let cachedLinker = { token: null, linker: null };

export function runtimeDeps(env = process.env) {
  if (!env.LINE_LOGIN_CHANNEL_ID) console.error('LINE_LOGIN_CHANNEL_ID is not set; all LINE requests will be rejected');
  return {
    verify: (idToken) => verifyIdToken(idToken, { channelId: env.LINE_LOGIN_CHANNEL_ID }),
    registrations: defaultRegistrations(),
    codes: () => {
      const source = env.LINE_AREA_CODES;
      if (cachedCodes.source !== source) cachedCodes = { source, map: parseAreaCodes(source) };
      return cachedCodes.map;
    },
    menuLinker: (() => {
      const token = env.LINE_CHANNEL_ACCESS_TOKEN;
      if (cachedLinker.token !== token) cachedLinker = { token, linker: createMenuLinker({ accessToken: token }) };
      return cachedLinker.linker;
    })()
  };
}
