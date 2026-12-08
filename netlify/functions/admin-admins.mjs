import { createAdminAdminsHandler } from '../lib/superadmin-handlers.mjs';
import { runtimeAdminDeps } from '../lib/superadmin-runtime.mjs';

export default async (request) => createAdminAdminsHandler(runtimeAdminDeps())(request);
