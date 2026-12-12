import { LINE_AREAS, PROVINCE_AREA, findArea } from './line-areas.mjs';
import { parseAreaCodes } from './line-codes.mjs';

const keyOf = (type, slug) => `${type}:${slug}`;

function groupCodes(areaCodesJson) {
  const grouped = new Map();
  let parsed;
  try {
    parsed = parseAreaCodes(areaCodesJson);
  } catch {
    return grouped;
  }
  for (const { code, area } of parsed.values()) {
    const k = keyOf(area.type, area.slug);
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(code);
  }
  return grouped;
}

// Counts LINE registrations per area. Returns counts only (no userIds, names, typed codes or timestamps).
export async function countLineAreaUsers({ store, areaCodesJson, concurrency = 20 }) {
  const codesByKey = groupCodes(areaCodesJson);
  const counts = new Map();
  let general = 0;
  let skipped = 0;

  const listed = await store.list();
  const keys = (listed && Array.isArray(listed.blobs) ? listed.blobs : [])
    .map((b) => b && b.key)
    .filter(Boolean);

  let next = 0;
  async function worker() {
    while (next < keys.length) {
      const key = keys[next++];
      let value;
      try {
        value = await store.get(key, { type: 'json' });
      } catch {
        skipped += 1;
        continue;
      }
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        skipped += 1;
      } else if (value.mode === 'general') {
        general += 1;
      } else if (value.mode === 'staff') {
        const area = findArea(value.type, value.slug);
        if (area) {
          const k = keyOf(area.type, area.slug);
          counts.set(k, (counts.get(k) || 0) + 1);
        } else {
          skipped += 1;
        }
      } else {
        skipped += 1;
      }
    }
  }
  const workers = Math.max(1, Math.min(Number(concurrency) || 20, keys.length || 1));
  await Promise.all(Array.from({ length: workers }, worker));

  const areas = [PROVINCE_AREA, ...LINE_AREAS].map((a) => {
    const k = keyOf(a.type, a.slug);
    return { type: a.type, slug: a.slug, name: a.name, codes: codesByKey.get(k) || [], count: counts.get(k) || 0 };
  });
  const staff = areas.reduce((sum, a) => sum + a.count, 0);
  return { total: staff + general, general, skipped, areas };
}
