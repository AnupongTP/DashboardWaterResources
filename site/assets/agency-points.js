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
        name: null,
        owner: null,
        problem: null,
        imglink: null,
        volume: null,
        structureStatus: null,
        note: null,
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
        name: null,
        owner: null,
        problem: null,
        imglink: null,
        volume: null,
        structureStatus: null,
        note: null,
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
        village: cleanStr(r.village) || null,
        name: null,
        owner: null,
        problem: null,
        imglink: null,
        volume: null,
        structureStatus: null,
        note: null,
        extra: {
          year: r.year ?? null
        }
      });
    }
    return out;
  }

  const LAYER_BY_TYPE = Object.freeze({
    'บ่อบาดาล': 'wells',
    'ฝายชะลอน้ำ': 'dams',
    'บ่อจิ๋ว': 'ponds'
  });

  /** Convert columnar /api/agency-points payload into normalized agency records. */
  function fromApiPayload(payload) {
    const fields = Array.isArray(payload && payload.fields) ? payload.fields : [];
    const rows = Array.isArray(payload && payload.rows) ? payload.rows : [];
    if (!fields.length || !rows.length) return [];

    const idx = {};
    for (let i = 0; i < fields.length; i += 1) {
      idx[fields[i]] = i;
    }
    const get = (row, name, fallbackIdx) => row[idx[name] !== undefined ? idx[name] : fallbackIdx];

    const out = [];
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      const rawId = get(row, 'id', 0);
      const idNum = Number(rawId);
      const type = cleanStr(get(row, 'type', 2));
      const layer = LAYER_BY_TYPE[type];
      const lat = Number(get(row, 'lat', 3));
      const lng = Number(get(row, 'lng', 4));
      const amphoe = stripAmphoe(get(row, 'amphoe', 5));
      if (!Number.isInteger(idNum) || idNum <= 0 || !layer || !validCoord(lat, lng) || amphoe === EXCLUDE_AMPHOE) {
        continue;
      }

      const sourceRaw = cleanStr(get(row, 'source', 1));
      const source = sourceRaw || (layer === 'wells' ? 'dgr' : 'ldd');
      const tambon = stripTambon(get(row, 'tambon', 6));
      const rawMoo = get(row, 'moo', 7);
      const moo = (rawMoo === null || rawMoo === undefined || rawMoo === '') ? '' : cleanStr(rawMoo);
      const village = cleanStr(get(row, 'village', 8)) || null;
      const code = cleanStr(get(row, 'code', 9));
      const rawYear = get(row, 'year', 10);
      const year = (rawYear === null || rawYear === undefined || rawYear === '') ? null : rawYear;
      const project = cleanStr(get(row, 'project', 11));
      const rawDetail = get(row, 'detail', 12);
      const detail = (rawDetail && typeof rawDetail === 'object' && !Array.isArray(rawDetail)) ? rawDetail : {};

      let extra;
      if (layer === 'wells') {
        extra = {
          code,
          wellType: cleanStr(detail.wellType),
          depth_drill: detail.depth_drill ?? null,
          depth_dev: detail.depth_dev ?? null,
          yield: detail.yield ?? null,
          static: detail.static ?? null,
          drawdown: detail.drawdown ?? null
        };
      } else if (layer === 'dams') {
        extra = { year, project };
      } else {
        extra = { year };
      }

      const optText = (colName) => (idx[colName] !== undefined ? (cleanStr(row[idx[colName]]) || null) : null);
      const rawVol = idx.volume !== undefined ? row[idx.volume] : null;
      const volume = (typeof rawVol === 'number' && Number.isFinite(rawVol) && rawVol >= 0) ? rawVol : null;

      out.push({
        id: 'ag:' + idNum,
        source,
        layer,
        type,
        lat,
        lng,
        amphoe,
        tambon,
        moo,
        village,
        name: optText('name'),
        owner: optText('owner'),
        problem: optText('problem'),
        imglink: optText('imglink'),
        volume,
        structureStatus: optText('structureStatus'),
        note: optText('note'),
        extra
      });
    }
    return out;
  }

  const SOURCES = [
    { key: 'wells', url: '/data/groundwater/wells.json', parse: parseWells },
    { key: 'dams', url: '/data/ldd/check-dams.json', parse: parseDams },
    { key: 'ponds', url: '/data/ldd/farm-ponds.json', parse: parsePonds }
  ];

  /** Fetch agency points from /api/agency-points first, falling back to static JSON files. */
  async function loadAll(fetchFn) {
    const doFetch = fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!doFetch) {
      return { records: [], failed: SOURCES.map((s) => s.key), from: 'files' };
    }

    try {
      const apiRes = await doFetch('/api/agency-points', { cache: 'no-cache' });
      if (apiRes && apiRes.ok) {
        const apiJson = await apiRes.json();
        const apiRecords = fromApiPayload(apiJson);
        if (apiRecords.length >= 1) {
          return { records: apiRecords, failed: [], from: 'api' };
        }
      }
    } catch (_) {
      // Fall back to static JSON files when API is unavailable or invalid.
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
    return { records, failed, from: 'files' };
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

  return { parseWells, parseDams, parsePonds, fromApiPayload, loadAll, provinceGeography, assignByLocation };
});
