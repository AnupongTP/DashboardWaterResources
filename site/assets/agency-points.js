/* Agency water-resource point loaders & Phayao geography helpers for province-wide aggregation. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AgencyPoints = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const EXCLUDE_AMPHOE = 'เทิง';
  const STRIP_AMPHOE = /^อ\./;
  const STRIP_TAMBON = /^ต\./;

  function cleanStr(val) {
    return val == null ? '' : String(val).trim();
  }

  function stripAmphoe(val) {
    return cleanStr(val).replace(STRIP_AMPHOE, '').trim();
  }

  function stripTambon(val) {
    return cleanStr(val).replace(STRIP_TAMBON, '').trim();
  }

  function validCoord(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  }

  function resolveDict(dictArr, val) {
    if (Array.isArray(dictArr) && typeof val === 'number' && Number.isInteger(val) && val >= 0 && val < dictArr.length) {
      return cleanStr(dictArr[val]);
    }
    return cleanStr(val);
  }

  function expandTableRows(payload) {
    const fields = Array.isArray(payload && payload.fields) ? payload.fields : [];
    const rows = Array.isArray(payload && payload.rows) ? payload.rows : [];
    const dicts = (payload && payload.dicts && typeof payload.dicts === 'object') ? payload.dicts : {};
    return rows.map((row) => {
      const obj = {};
      for (let i = 0; i < fields.length; i += 1) {
        const key = fields[i];
        const raw = row[i];
        obj[key] = dicts[key] ? resolveDict(dicts[key], raw) : raw;
      }
      return obj;
    });
  }

  /** Parse DGR groundwater wells JSON into normalized agency records (Phayao only). */
  function parseWells(json) {
    const rows = expandTableRows(json);
    const out = [];
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const lat = Number(r.lat);
      const lng = Number(r.lng);
      const amphoe = stripAmphoe(r.amphoe);
      if (!validCoord(lat, lng) || amphoe === EXCLUDE_AMPHOE) continue;
      out.push({
        id: 'gw:' + i,
        source: 'dgr',
        layer: 'wells',
        type: 'บ่อบาดาล',
        lat,
        lng,
        amphoe,
        tambon: stripTambon(r.tambon),
        moo: cleanStr(r.moo),
        village: cleanStr(r.village) || null,
        extra: {
          code: cleanStr(r.code),
          wellType: cleanStr(r.type),
          depth_drill: r.depth_drill ?? null,
          depth_dev: r.depth_dev ?? null,
          yield: r.yield ?? null,
          static: r.static ?? null,
          drawdown: r.drawdown ?? null
        }
      });
    }
    return out;
  }

  /** Parse LDD check-dams JSON into normalized agency records (Phayao only). */
  function parseDams(json) {
    const rows = expandTableRows(json);
    const out = [];
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const lat = Number(r.lat);
      const lng = Number(r.lng);
      const amphoe = stripAmphoe(r.amphoe);
      if (!validCoord(lat, lng) || amphoe === EXCLUDE_AMPHOE) continue;
      out.push({
        id: 'dam:' + i,
        source: 'ldd',
        layer: 'dams',
        type: 'ฝายชะลอน้ำ',
        lat,
        lng,
        amphoe,
        tambon: stripTambon(r.tambon),
        moo: cleanStr(r.moo),
        village: cleanStr(r.village) || null,
        extra: {
          year: r.year ?? null,
          project: cleanStr(r.project)
        }
      });
    }
    return out;
  }

  /** Parse LDD farm-ponds JSON into normalized agency records (Phayao only). */
  function parsePonds(json) {
    const rows = expandTableRows(json);
    const out = [];
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const lat = Number(r.lat);
      const lng = Number(r.lng);
      const amphoe = stripAmphoe(r.amphoe);
      if (!validCoord(lat, lng) || amphoe === EXCLUDE_AMPHOE) continue;
      out.push({
        id: 'pond:' + i,
        source: 'ldd',
        layer: 'ponds',
        type: 'บ่อจิ๋ว',
        lat,
        lng,
        amphoe,
        tambon: stripTambon(r.tambon),
        moo: cleanStr(r.moo),
        village: null,
        extra: {
          year: r.year ?? null
        }
      });
    }
    return out;
  }

  const SOURCES = [
    { key: 'wells', url: '/data/groundwater/wells.json', parse: parseWells },
    { key: 'dams', url: '/data/ldd/check-dams.json', parse: parseDams },
    { key: 'ponds', url: '/data/ldd/farm-ponds.json', parse: parsePonds }
  ];

  /** Fetch all three agency point datasets with partial-failure resilience. */
  async function loadAll(fetchFn) {
    const doFetch = fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!doFetch) {
      return { records: [], failed: SOURCES.map((s) => s.key) };
    }
    const results = await Promise.allSettled(
      SOURCES.map(async (src) => {
        const res = await doFetch(src.url, { cache: 'force-cache' });
        if (!res || !res.ok) throw new Error(src.url + ' ' + (res ? res.status : 'no response'));
        const data = await res.json();
        return src.parse(data);
      })
    );
    const records = [];
    const failed = [];
    results.forEach((res, idx) => {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        for (let i = 0; i < res.value.length; i += 1) records.push(res.value[i]);
      } else {
        failed.push(SOURCES[idx].key);
      }
    });
    return { records, failed };
  }

  /** Extract Phayao amphoe (9) and tambon (68) lists from boundaries GeoJSON. */
  function provinceGeography(boundariesJson) {
    const feats = Array.isArray(boundariesJson && boundariesJson.features) ? boundariesJson.features : [];
    const amphoeSet = new Set();
    const tambonMap = new Map();
    for (let i = 0; i < feats.length; i += 1) {
      const p = feats[i] && feats[i].properties;
      if (!p) continue;
      if (p.level === 'amphoe') {
        const a = stripAmphoe(p.name_th);
        if (a && a !== EXCLUDE_AMPHOE) amphoeSet.add(a);
      } else if (p.level === 'tambon') {
        const a = stripAmphoe(p.amphoe_th);
        const t = stripTambon(p.name_th);
        if (a && t && a !== EXCLUDE_AMPHOE) {
          const key = a + '::' + t;
          if (!tambonMap.has(key)) tambonMap.set(key, { amphoe: a, tambon: t });
        }
      }
    }
    const amphoes = Array.from(amphoeSet).sort((a, b) => a.localeCompare(b, 'th'));
    const tambons = Array.from(tambonMap.values()).sort(
      (a, b) => a.amphoe.localeCompare(b.amphoe, 'th') || a.tambon.localeCompare(b.tambon, 'th')
    );
    return { amphoes, tambons };
  }

  function ringContains(ring, x, y) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function polygonContains(rings, x, y) {
    if (!rings.length || !ringContains(rings[0], x, y)) return false;
    for (let h = 1; h < rings.length; h += 1) if (ringContains(rings[h], x, y)) return false;
    return true;
  }

  /**
   * Agency files carry blank, misspelled or pre-split (ภูกามยาว) tambon/amphoe names. Only a point whose file
   * (amphoe, tambon) pair is not a real Phayao tambon is re-assigned from the boundaries polygon that contains it:
   * the simplified polygons disagree with ~1,700 valid file names near borders, so valid names are kept.
   * The file values are kept as `tambonRaw`/`amphoeRaw`. Mutates and returns stats.
   */
  function assignByLocation(records, boundariesJson) {
    const feats = Array.isArray(boundariesJson && boundariesJson.features) ? boundariesJson.features : [];
    const areas = [];
    feats.forEach((f) => {
      const p = f && f.properties, g = f && f.geometry;
      if (!p || p.level !== 'tambon' || !g) return;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      polys.forEach((rings) => (rings[0] || []).forEach((pt) => {
        if (pt[0] < minX) minX = pt[0]; if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] < minY) minY = pt[1]; if (pt[1] > maxY) maxY = pt[1];
      }));
      areas.push({ amphoe: stripAmphoe(p.amphoe_th), tambon: stripTambon(p.name_th), polys, minX, minY, maxX, maxY });
    });
    const known = new Set(areas.map((a) => a.amphoe + '::' + a.tambon));
    let matched = 0, changed = 0, unmatched = 0;
    (records || []).forEach((r) => {
      if (known.has(r.amphoe + '::' + r.tambon)) return;
      const x = Number(r.lng), y = Number(r.lat);
      const hit = areas.find((a) => x >= a.minX && x <= a.maxX && y >= a.minY && y <= a.maxY
        && a.polys.some((rings) => polygonContains(rings, x, y)));
      if (!hit) { unmatched += 1; return; }
      matched += 1;
      if (r.tambon !== hit.tambon || r.amphoe !== hit.amphoe) changed += 1;
      r.tambonRaw = r.tambon; r.amphoeRaw = r.amphoe;
      r.tambon = hit.tambon; r.amphoe = hit.amphoe;
    });
    return { matched, changed, unmatched };
  }

  return { parseWells, parseDams, parsePonds, loadAll, provinceGeography, assignByLocation };
});
