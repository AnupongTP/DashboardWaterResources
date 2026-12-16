import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  datasetVersion,
  getDatasetMetadata,
  getDatasetWithMetadata,
  jsonResponse
} from './water-store.mjs';
import {
  agencyPointsVersion,
  getAgencyPointsMetadata,
  getAgencyPointsWithMetadata
} from './agency-store.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BKK_OFFSET_MS = 7 * 3600 * 1000;

const READ_CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Accept, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag, X-Water-Report-Version',
  'Access-Control-Max-Age': '86400'
});

// การ์ด "หมู่บ้านที่มีข้อมูล" ของรายงาน PDF (คำนวณเฉพาะฝั่ง API รายงาน — ไม่แตะไฟล์ของแดชบอร์ด)
// นิยามเดียวกับ site/index.html scopedVillageKey + countScopedKnownVillages: (ตำบล, หมู่ที่, ชื่อหมู่บ้านเมื่อไม่มีหมู่ที่)
export const REPORT_KPI_VERSION = 'villages-2026-12-16b';

export function countKnownVillages(records, tambonOf, normalizeMoo) {
  const keys = new Set();
  for (const record of records || []) {
    const moo = normalizeMoo(record && record.moo);
    const name = String((record && record.village) ?? '').trim().replace(/\s+/g, ' ');
    if (moo === null && !name) continue;
    keys.add(JSON.stringify([tambonOf(record) || '', moo, moo === null ? name : '']));
  }
  return keys.size;
}

// ตาราง "รายละเอียดรายหมู่บ้าน" ของรายงาน อปท. — สูตรเดียวกับ tambonDetails ของ water-report-summary.js
// กลุ่มตามหมู่บ้าน (ตำบล, หมู่ที่, ชื่อเมื่อไม่มีหมู่ที่); แถว "ไม่ระบุหมู่บ้าน" ท้ายสุด
export function buildVillageDetails({ survey, agency, tambonOf, normalizeMoo, villageNameFor, isUsable, isInspectedAgency, effectiveVolume }) {
  const groups = new Map();
  const unknown = { tambon: '', moo: null, name: '', all: [], survey: 0, stat: [] };
  const add = (record, isSurvey) => {
    const moo = normalizeMoo(record && record.moo);
    const name = String((record && record.village) ?? '').trim().replace(/\s+/g, ' ');
    let group = unknown;
    if (moo !== null || name) {
      const tambon = tambonOf(record) || '';
      const key = JSON.stringify([tambon, moo, moo === null ? name : '']);
      group = groups.get(key);
      if (!group) {
        group = { tambon, moo, name: '', all: [], survey: 0, stat: [] };
        groups.set(key, group);
      }
      if (!group.name && name) group.name = name;
    }
    group.all.push(record);
    if (isSurvey) group.survey += 1;
    if (isSurvey || isInspectedAgency(record)) group.stat.push(record);
  };
  (survey || []).forEach((r) => add(r, true));
  (agency || []).forEach((r) => add(r, false));

  const known = Array.from(groups.values());
  const multiTambon = new Set(known.map((g) => g.tambon)).size > 1;
  known.sort((a, b) => a.tambon.localeCompare(b.tambon, 'th')
    || (a.moo === null) - (b.moo === null)
    || (a.moo || 0) - (b.moo || 0)
    || a.name.localeCompare(b.name, 'th'));
  const row = (g, label) => {
    const usable = g.stat.filter(isUsable).length;
    return {
      village: label,
      tambon: g.tambon,
      moo: g.moo,
      totalCount: g.all.length,
      surveyCount: g.survey,
      agencyCount: g.all.length - g.survey,
      volume: Math.round(g.all.reduce((sum, r) => sum + effectiveVolume(r), 0)),
      usablePct: g.stat.length ? +(usable / g.stat.length * 100).toFixed(1) : 0,
      statDenominator: g.stat.length
    };
  };
  const rows = known.map((g) => {
    const name = (g.moo !== null && villageNameFor(g.tambon, g.moo)) || g.name;
    const label = [g.moo === null ? '' : 'ม.' + g.moo, name].filter(Boolean).join(' ');
    return row(g, multiTambon && g.tambon ? label + ' (ต.' + g.tambon + ')' : label);
  });
  if (unknown.all.length) rows.push(row(unknown, 'ไม่ระบุหมู่บ้าน'));
  return rows;
}

function withCors(headers = {}) {
  return { ...READ_CORS_HEADERS, ...headers };
}

function stripQuotes(val) {
  return String(val || '').replace(/^"|"$/g, '').trim();
}

function loadDefaultModules() {
  const sandbox = {
    window: null,
    globalThis: null,
    console,
    Set, Map, Array, Object, String, Number, Boolean, Math
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const relPath of [
    'site/assets/area-responsibility.js',
    'site/assets/authority-routes.js',
    'site/assets/district-routes.js',
    'site/assets/agency-points.js',
    'site/assets/water-report-summary.js'
  ]) {
    const code = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
    vm.runInContext(code, sandbox, { filename: relPath });
  }
  return {
    area: sandbox.AreaResponsibility,
    authorityRoutes: sandbox.AuthorityRoutes,
    districtRoutes: sandbox.DistrictRoutes,
    agencyPoints: sandbox.AgencyPoints,
    summary: sandbox.WaterReportSummary
  };
}

let cachedDefaultModules = null;
function getDefaultModules() {
  if (!cachedDefaultModules) cachedDefaultModules = loadDefaultModules();
  return cachedDefaultModules;
}

let cachedDefaultBoundaries = null;
function loadDefaultBoundaries() {
  if (cachedDefaultBoundaries) return cachedDefaultBoundaries;
  const fullPath = path.join(ROOT_DIR, 'site/data/groundwater/boundaries.geojson');
  const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  cachedDefaultBoundaries = parsed;
  return parsed;
}

function formatBangkokTimestamp(isoValues) {
  const msList = (Array.isArray(isoValues) ? isoValues : [])
    .map((v) => (v ? Date.parse(String(v)) : NaN))
    .filter((ms) => Number.isFinite(ms));
  if (!msList.length) return { updatedAt: null, dataAsOf: '-' };
  const latestMs = Math.max(...msList);
  const d = new Date(latestMs + BKK_OFFSET_MS);
  const pad2 = (n) => String(n).padStart(2, '0');
  const dataAsOf = `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} เวลา ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} น.`;
  return {
    updatedAt: new Date(latestMs).toISOString(),
    dataAsOf
  };
}

export function createWaterReportHandler(deps = {}) {
  return async (request) => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: withCors() });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: withCors({ Allow: 'GET, HEAD, OPTIONS' })
      });
    }

    const modules = deps.modules || getDefaultModules();
    const summaryMod = modules.summary;
    const agencyMod = modules.agencyPoints;
    const areaMod = modules.area;

    const url = new URL(request.url, 'https://example.net');
    const typeParam = url.searchParams.get('type');
    const slugParam = url.searchParams.get('slug');
    const canonical = summaryMod.resolveCanonicalScope(typeParam, slugParam, modules);
    if (!canonical) {
      return jsonResponse(
        { success: false, error: 'invalid_scope' },
        400,
        withCors({ 'Cache-Control': 'no-store' })
      );
    }

    try {
      const getSurveyMeta = deps.getDatasetMetadata || getDatasetMetadata;
      const getSurveyEntry = deps.getDatasetWithMetadata || getDatasetWithMetadata;
      const getAgencyMeta = deps.getAgencyPointsMetadata || getAgencyPointsMetadata;
      const getAgencyEntry = deps.getAgencyPointsWithMetadata || getAgencyPointsWithMetadata;
      const getBoundaries = deps.getBoundariesGeoJson || loadDefaultBoundaries;

      const [surveyMeta, surveyEntry, agencyMeta, agencyEntry, boundaries] = await Promise.all([
        getSurveyMeta(),
        getSurveyEntry(),
        getAgencyMeta(),
        getAgencyEntry(),
        Promise.resolve().then(() => getBoundaries())
      ]);

      const surveyVer = datasetVersion(surveyMeta);
      const agencyVer = agencyPointsVersion(agencyMeta);
      const surveyData = surveyEntry && Array.isArray(surveyEntry.data) ? surveyEntry.data : null;
      const agencyPayload = agencyEntry && agencyEntry.data ? agencyEntry.data : null;
      const agencyRecords = agencyPayload ? agencyMod.fromApiPayload(agencyPayload) : [];
      const hasBoundaries = Boolean(boundaries && Array.isArray(boundaries.features) && boundaries.features.length > 0);

      if (!surveyMeta || !surveyVer || !surveyData || !agencyMeta || !agencyVer || !agencyPayload || !agencyRecords.length || !hasBoundaries) {
        return jsonResponse(
          { success: false, error: 'incomplete_sources' },
          503,
          withCors({ 'Cache-Control': 'no-store' })
        );
      }

      const versionInput = [
        surveyVer,
        agencyVer,
        areaMod.RULESET_VERSION || '',
        summaryMod.SUMMARY_FORMULA_VERSION || '',
        REPORT_KPI_VERSION,
        `${canonical.type}:${canonical.slug}`
      ].join('|');
      const version = 'sha256-' + crypto.createHash('sha256').update(versionInput).digest('hex');

      const commonHeaders = withCors({
        ETag: version,
        'Cache-Control': 'private, no-cache, must-revalidate',
        'X-Water-Report-Version': version
      });

      const ifNoneMatch = stripQuotes(request.headers.get('if-none-match'));
      if (ifNoneMatch && ifNoneMatch === version) {
        return new Response(null, { status: 304, headers: commonHeaders });
      }

      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: commonHeaders });
      }

      agencyMod.assignByLocation(agencyRecords, boundaries);
      const provGeo = typeof agencyMod.provinceGeography === 'function'
        ? agencyMod.provinceGeography(boundaries)
        : { tambons: [] };

      const prepared = summaryMod.prepareAreaData(surveyData, agencyRecords, canonical, {
        ...modules,
        provGeoTambons: provGeo.tambons || []
      });
      const summary = summaryMod.summarizeWaterArea(prepared.survey, prepared.agency, {
        tambonLabels: prepared.tambonLabels,
        masterTambonSet: prepared.masterTambonSet
      });

      const villageCount = countKnownVillages(
        prepared.survey.concat(prepared.agency),
        (r) => (r && r.source
          ? summaryMod.agencyTambonKey(r, prepared.masterTambonSet)
          : String((r && r.tambon) ?? '').trim()),
        areaMod.normalizeMoo
      );
      const kpis = {
        ...summary.kpis,
        villages: {
          key: 'villages',
          count: villageCount,
          value: villageCount.toLocaleString('th-TH'),
          label: 'หมู่บ้านที่มีข้อมูล',
          subline: 'พบแหล่งน้ำ ' + summary.kpis.total.value + ' แห่ง'
        }
      };

      const { updatedAt, dataAsOf } = formatBangkokTimestamp([
        surveyMeta && surveyMeta.metadata && surveyMeta.metadata.updatedAt,
        surveyMeta && surveyMeta.metadata && surveyMeta.metadata.sourceUpdatedAt,
        agencyMeta && agencyMeta.metadata && agencyMeta.metadata.updatedAt,
        agencyPayload && agencyPayload.generated
      ]);

      const villageDetails = canonical.type === 'authority'
        ? buildVillageDetails({
          survey: prepared.survey,
          agency: prepared.agency,
          tambonOf: (r) => (r && r.source
            ? summaryMod.agencyTambonKey(r, prepared.masterTambonSet)
            : String((r && r.tambon) ?? '').trim()),
          normalizeMoo: areaMod.normalizeMoo,
          villageNameFor: (tambon, moo) => areaMod.configuredVillageForMoo(canonical.authority, tambon, moo),
          isUsable: summaryMod.isUsable,
          isInspectedAgency: summaryMod.isInspectedAgency,
          effectiveVolume: summaryMod.effectiveVolume
        })
        : null;

      return jsonResponse({
        success: true,
        scope: {
          type: canonical.type,
          slug: canonical.slug,
          name: canonical.name
        },
        version,
        formulaVersion: summary.formulaVersion,
        updatedAt,
        dataAsOf,
        kpis,
        charts: summary.charts,
        verification: summary.verification,
        tambonDetails: summary.tambonDetails,
        ...(villageDetails ? { villageDetails } : {})
      }, 200, commonHeaders);
    } catch (error) {
      console.error('water-report-summary GET failed', error && error.message ? error.message : error);
      return jsonResponse(
        { success: false, error: 'incomplete_sources' },
        503,
        withCors({ 'Cache-Control': 'no-store' })
      );
    }
  };
}
