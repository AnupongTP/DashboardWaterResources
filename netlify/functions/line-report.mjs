import { createReportHandler } from '../lib/line-handlers.mjs';
import { runtimeDeps } from '../lib/line-runtime.mjs';

export default async (request) => createReportHandler(runtimeDeps())(request);
