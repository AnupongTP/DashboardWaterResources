import { createWebhookHandler } from '../lib/line-webhook.mjs';
import { defaultRegistrations } from '../lib/line-registrations.mjs';

export default async (request) => {
  const env = process.env || {};
  const deps = {
    secret: env.LINE_CHANNEL_SECRET,
    accessToken: env.LINE_CHANNEL_ACCESS_TOKEN,
    perArea: env.LINE_WATERSUPPLY_PER_AREA === '1',
    registrations: { get: (userId) => defaultRegistrations().get(userId) },
    fetchImpl: fetch
  };
  return createWebhookHandler(deps)(request);
};
