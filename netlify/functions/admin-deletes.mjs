import { createAdminDeletesHandler } from '../lib/superadmin-handlers.mjs';
import { runtimeAdminDeps } from '../lib/superadmin-runtime.mjs';

export default async (request) => createAdminDeletesHandler(runtimeAdminDeps())(request);
