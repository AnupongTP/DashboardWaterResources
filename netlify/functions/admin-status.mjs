import { createAdminStatusHandler } from '../lib/superadmin-handlers.mjs';
import { runtimeAdminDeps } from '../lib/superadmin-runtime.mjs';

export default async (request) => createAdminStatusHandler(runtimeAdminDeps())(request);
