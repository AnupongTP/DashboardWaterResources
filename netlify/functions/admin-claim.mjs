import { createAdminClaimHandler } from '../lib/superadmin-handlers.mjs';
import { runtimeAdminDeps } from '../lib/superadmin-runtime.mjs';

export default async (request) => createAdminClaimHandler(runtimeAdminDeps())(request);
