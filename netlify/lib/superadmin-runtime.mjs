import { verifyIdTokenClaims } from './line-client.mjs';
import { getStore } from '@netlify/blobs';
import { REGISTRATION_STORE } from './line-registrations.mjs';
import { createGasClient } from './superadmin-gas.mjs';
import { createSuperadminStore, defaultSuperadminStore } from './superadmin-store.mjs';
import { createSupabaseAdminClient } from './superadmin-supabase.mjs';

export function runtimeAdminDeps(env = process.env) {
  const enabled = env.SUPERADMIN_ENABLED === 'true';
  const channelId = env.LINE_LOGIN_CHANNEL_ID || '';
  const lineToken = env.LINE_CHANNEL_ACCESS_TOKEN;
  let cachedStore = null;

  return {
    enabled,
    verify: (idToken) => verifyIdTokenClaims(idToken, { channelId }),
    store: () => {
      if (!cachedStore) {
        cachedStore = createSuperadminStore(defaultSuperadminStore());
      }
      return cachedStore;
    },
    gas: createGasClient({
      url: env.SUPERADMIN_GAS_URL || '',
      secret: env.SUPERADMIN_GAS_SECRET || '',
      fetchImpl: fetch,
    }),
    supabase: createSupabaseAdminClient({
      url: env.SUPERADMIN_SUPABASE_URL || '',
      secret: env.SUPERADMIN_SUPABASE_SECRET || '',
      fetchImpl: fetch,
    }),
    lineToken,
    lineRegistrationsStore: () => getStore({ name: REGISTRATION_STORE, consistency: 'strong' }),
    lineAreaCodes: env.LINE_AREA_CODES,
    fetchImpl: fetch,
  };
}
