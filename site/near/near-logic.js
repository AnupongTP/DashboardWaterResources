// ลอจิกบริสุทธิ์ของหน้า "แหล่งน้ำใกล้ฉัน" (ไม่แตะ DOM — เทสต์ด้วย tests/near_logic_test.mjs)
(function (global) {
  'use strict';

  const RADIUS_STEPS = Object.freeze([500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000]);
  const DEFAULT_RADIUS = 500;
  const NEARBY_WELL_RADIUS = 5000;
  const MIN_NEARBY_WELLS = 3;
  const OK_TAG = 'ใช้งานได้';

  function haversineMeters(a, b) {
    const R = 6371008.8;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // กฎเดียวกับ isUsable ในแดชบอร์ดหลัก: problem มีคำว่า "ใช้งานได้"
  function usability(problem) {
    const text = String(problem || '').trim();
    if (!text) return 'unknown';
    return text.includes(OK_TAG) ? 'ok' : 'problem';
  }

  const hasCoords = (o) => o && Number.isFinite(o.lat) && Number.isFinite(o.lng);

  function agencySurfaceName(record) {
    const name = String(record.name ?? '').trim();
    if (name || record.layer !== 'ponds') return name || record.type;
    const moo = String(record.moo ?? '').trim();
    const tambon = String(record.tambon ?? '').trim();
    const year = String(record.extra?.year ?? '').trim();
    return [record.type, moo && `ม.${moo}`, tambon && `ต.${tambon}`, year && `(ปี ${year})`]
      .filter(Boolean).join(' ');
  }

  async function loadSurfaceRecords(loadSurvey, loadAgency) {
    const [survey, agency] = await Promise.allSettled([
      Promise.resolve().then(loadSurvey),
      Promise.resolve().then(loadAgency)
    ]);
    const surveyFailed = survey.status === 'rejected';
    const agencyResult = agency.status === 'fulfilled' ? agency.value : null;
    const agencyFailed = !agencyResult || agencyResult.failed.some((layer) => layer === 'dams' || layer === 'ponds');
    const agencySurface = (agencyResult?.records || [])
      .filter((r) => r.layer === 'dams' || r.layer === 'ponds')
      .map((r) => ({ ...r, name: agencySurfaceName(r) }));
    return { records: (surveyFailed ? [] : survey.value).concat(agencySurface), surveyFailed, agencyFailed };
  }

  // รูปจาก Google Drive → ลิงก์ thumbnail (แบบเดียวกับแดชบอร์ดหลัก ใช้ได้ใน LINE webview)
  function firstImage(imglink) {
    const links = String(imglink || '').match(/https?:\/\/[^\s,]+/gi) || [];
    for (const link of links) {
      const m = /[?&]id=([a-zA-Z0-9_-]+)/.exec(link);
      if (m) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w400`;
    }
    return null;
  }

  // whitelist ฟิลด์ — ห้ามมี phone
  function buildSurfaceItem(r, origin) {
    const status = usability(r.problem);
    return {
      kind: 'surface', id: r.id, name: r.name || null, type: r.type || null,
      tambon: r.tambon || null, village: r.village || null, moo: r.moo ?? null,
      owner: r.owner || null, problem: r.problem || null, status,
      showStatus: r.layer !== 'ponds' || status !== 'unknown',
      volume: r.volume ?? null, depth: r.depth ?? null, image: firstImage(r.imglink),
      agencySurface: r.layer === 'dams' || r.layer === 'ponds',
      lat: r.lat, lng: r.lng, distance: haversineMeters(origin, r)
    };
  }

  function buildWellItem(w, origin) {
    return {
      kind: 'well', code: w.code, type: w.type || null, tambon: w.tambon || null,
      village: w.village || null, moo: w.moo ?? null, depthDrill: num(w.depth_drill),
      yield: num(w.yield), staticLevel: num(w.static), lat: w.lat, lng: w.lng,
      distance: haversineMeters(origin, w)
    };
  }

  // แปลง wells.json แบบย่อ {fields, dicts, rows} กลับเป็น object
  function expandWells(payload) {
    if (!payload || !Array.isArray(payload.rows) || !Array.isArray(payload.fields)) return [];
    const dicts = payload.dicts || {};
    return payload.rows.map((row) => {
      const w = {};
      payload.fields.forEach((f, i) => {
        const v = row[i];
        w[f] = dicts[f] && Number.isInteger(v) ? (dicts[f][v] ?? null) : (v === undefined ? null : v);
      });
      return w;
    });
  }

  function itemsWithin(origin, records, wells, radius, opts) {
    const o = opts || {};
    const out = [];
    if (o.surface) {
      (records || []).forEach((r) => {
        if (!hasCoords(r)) return;
        const item = buildSurfaceItem(r, origin);
        if (item.distance > radius) return;
        if (o.usableOnly && item.status !== 'ok') return;
        out.push(item);
      });
    }
    if (o.wells) {
      (wells || []).forEach((w) => {
        if (!w.coord_ok || !hasCoords(w)) return;
        const item = buildWellItem(w, origin);
        if (item.distance <= radius) out.push(item);
      });
    }
    return out.sort((a, b) => a.distance - b.distance);
  }

  function ringContains(ring, x, y) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function polygonContains(rings, x, y) {
    if (!rings.length || !ringContains(rings[0], x, y)) return false;
    return !rings.slice(1).some((hole) => ringContains(hole, x, y));
  }

  function pointInPolygon(pt, geometry) {
    if (!geometry) return false;
    const [x, y] = pt;
    if (geometry.type === 'Polygon') return polygonContains(geometry.coordinates, x, y);
    if (geometry.type === 'MultiPolygon') return geometry.coordinates.some((p) => polygonContains(p, x, y));
    return false;
  }

  function featureAt(point, fc) {
    if (!fc || !Array.isArray(fc.features) || !hasCoords(point)) return null;
    return fc.features.find((f) => pointInPolygon([point.lng, point.lat], f.geometry)) || null;
  }

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function median(values) {
    const nums = (values || []).map(num).filter((v) => v !== null).sort((a, b) => a - b);
    if (!nums.length) return null;
    const mid = Math.floor(nums.length / 2);
    return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
  }

  function stats(list, source) {
    return {
      source, count: list.length,
      depthMedian: median(list.map((w) => w.depth_drill)),
      yieldMedian: median(list.map((w) => w.yield))
    };
  }

  const stripPrefix = (s) => String(s || '').replace(/^(ต\.|อ\.)/, '').trim();

  // amphoe (ถ้ามี) ใช้แยกตำบลชื่อซ้ำ เช่น ต.เวียง คนละอำเภอ
  function nearbyWellStats(origin, wells, tambon, amphoe) {
    const all = wells || [];
    const nearby = all.filter((w) => w.coord_ok && hasCoords(w) && haversineMeters(origin, w) <= NEARBY_WELL_RADIUS);
    if (nearby.length >= MIN_NEARBY_WELLS) return stats(nearby, 'nearby');
    const t = stripPrefix(tambon);
    const a = stripPrefix(amphoe);
    const inTambon = t ? all.filter((w) => stripPrefix(w.tambon) === t && (!a || stripPrefix(w.amphoe) === a)) : [];
    if (inTambon.length) return stats(inTambon, 'tambon');
    return { source: null, count: 0, depthMedian: null, yieldMedian: null };
  }

  // มีแหล่งน้ำผิวดิน (ที่มีพิกัด) ในระยะนี้หรือไม่ — ใช้ตัดสินข้อความ "พื้นที่นี้ยังไม่มีข้อมูล…"
  function hasSurfaceWithin(origin, records, radius) {
    return (records || []).some((r) => hasCoords(r) && haversineMeters(origin, r) <= radius);
  }

  function tdsLabel(tds) {
    const t = String(tds || '').replace(/\s/g, '');
    if (t === '<500') return 'น้ำจืด';
    if (t === '500-1,500') return 'น้ำกร่อย';
    if (t === '>1,500') return 'น้ำเค็ม';
    return 'ไม่ทราบ';
  }

  // ตัวอักษร = ความเค็ม (B จืด, G กร่อย, R เค็ม), ตัวเลข = ปริมาณน้ำ 1–4
  const GWAV_COLORS = {
    B: ['#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'],
    G: ['#bbf7d0', '#4ade80', '#16a34a', '#14532d'],
    R: ['#fecaca', '#f87171', '#dc2626', '#7f1d1d']
  };
  function gwavStyle(code) {
    const m = /^([BGR])([1-4])$/.exec(String(code || ''));
    if (!m) return { fillColor: '#9ca3af', fillOpacity: 0.25 };
    const level = Number(m[2]);
    return { fillColor: GWAV_COLORS[m[1]][level - 1], fillOpacity: 0.3 + level * 0.08 };
  }

  global.NearLogic = Object.freeze({
    RADIUS_STEPS, DEFAULT_RADIUS, NEARBY_WELL_RADIUS,
    haversineMeters, usability, buildSurfaceItem, buildWellItem, expandWells, itemsWithin, loadSurfaceRecords,
    pointInPolygon, featureAt, median, nearbyWellStats, hasSurfaceWithin, tdsLabel, gwavStyle
  });
})(window);
