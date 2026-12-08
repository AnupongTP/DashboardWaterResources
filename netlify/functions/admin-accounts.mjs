import { createAdminAccountsHandler } from '../lib/superadmin-handlers.mjs';
import { runtimeAdminDeps } from '../lib/superadmin-runtime.mjs';

export default async (request) => createAdminAccountsHandler(runtimeAdminDeps())(request);
