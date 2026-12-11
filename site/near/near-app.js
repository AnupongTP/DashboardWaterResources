// หน้า "แหล่งน้ำใกล้ฉัน" — ประกอบ UI/แผนที่ ลอจิกอยู่ใน near-logic.js
(function () {
  'use strict';
  const NL = window.NearLogic;
  const $ = (id) => document.getElementById(id);
  const PHAYAO = [19.166, 99.902];
  // คัดลอกจาก site/index.html ~2084–2092 ถ้าแก้ที่หน้าหลักต้องตามแก้ที่นี่
  const TYPE_COLORS = {
    'ฝาย': '#0e7490', 'อ่างเก็บน้ำ': '#1d4ed8', 'อ่างเก็บน้ำ/ ถังเก็บน้ำ': '#1d4ed8', 'ห้วย/คลอง': '#0d9488',
    'ลำน้ำ/แม่น้ำ': '#1e40af', 'สระน้ำ/บ่อน้ำ(มนุษย์สร้าง)': '#7c3aed', 'บ่อน้ำตื้น/บ่อตอก/บ่อวง': '#c2410c',
    'ประตูน้ำ': '#be185d', 'สถานีสูบน้ำไฟฟ้า': '#15803d', 'บ่อบาดาล': '#b45309', 'รางส่งน้ำ/ท่อส่งน้ำ': '#0369a1',
    'บ่อน้ำ (ตามธรรมชาติ)': '#a21caf', 'ฝายชะลอน้ำ': '#65a30d', 'บ่อจิ๋ว': '#db2777'
  };
  const TYPE_ICONS = {
    'ฝาย': '🚧', 'ฝายชะลอน้ำ': '🚧', 'บ่อจิ๋ว': '⛲', 'บ่อบาดาล': '🕳️', 'สระน้ำ/บ่อน้ำ(มนุษย์สร้าง)': '⛲', 'อ่างเก็บน้ำ': '🏞️', 'ประตูน้ำ': '🚪', 'สถานีสูบน้ำไฟฟ้า': '⚡',
    'อ่างเก็บน้ำ/ ถังเก็บน้ำ': '🛢️', 'ห้วย/คลอง': '🌊', 'ลำน้ำ/แม่น้ำ': '🛶', 'บ่อน้ำตื้น/บ่อตอก/บ่อวง': '🪣', 'รางส่งน้ำ/ท่อส่งน้ำ': '🚰', 'บ่อน้ำ (ตามธรรมชาติ)': '🐟'
  };
  const typeIcon = (t) => TYPE_ICONS[t] || '💧';
  const typeColor = (t) => TYPE_COLORS[t] || '#0a5fb4';
  const MSG = {
    denied: 'ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง — แตะบนแผนที่เพื่อเลือกตำแหน่งแทน',
    outside: 'ตำแหน่งอยู่นอกจังหวัดพะเยา — ลองแตะบนแผนที่ในจังหวัด',
    empty: 'ไม่พบแหล่งน้ำในรัศมีนี้ — ลองขยายรัศมี',
    noSurface: 'พื้นที่นี้ยังไม่มีข้อมูลแหล่งน้ำผิวดิน',
    loadFail: 'โหลดข้อมูลแหล่งน้ำไม่สำเร็จ',
    agencyFail: 'โหลดข้อมูลฝายชะลอน้ำหรือบ่อจิ๋วไม่สำเร็จ',
    wellsFail: 'โหลดข้อมูลบ่อบาดาลไม่สำเร็จ',
    groundFail: 'โหลดข้อมูลชั้นน้ำบาดาลไม่สำเร็จ',
    boundsFail: 'โหลดข้อมูลขอบเขตพื้นที่ไม่สำเร็จ',
    hint: 'หรือแตะบนแผนที่เพื่อเลือกตำแหน่ง'
  };

  const state = {
    surface: [], wells: [], province: null, amphoe: null, tambon: null,
    gwav: null, hydro: null, gwavPromise: null, hydroPromise: null,
    origin: null, surfaceFailed: false, agencySurfaceFailed: false, wellsFailed: false, boundsFailed: false,
    items: [], markers: []
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const setStatus = (t, warn) => { const el = $('nearStatus'); el.textContent = t || ''; el.classList.toggle('warn', !!warn); };
  // ข้อความเตือนข้อมูลที่โหลดไม่สำเร็จ
  const loadWarnings = () => [state.surfaceFailed && MSG.loadFail, state.agencySurfaceFailed && MSG.agencyFail,
    state.wellsFailed && MSG.wellsFail, state.boundsFailed && MSG.boundsFail].filter(Boolean);
  const showLoadWarnings = () => { const w = loadWarnings(); setStatus(w.join(' · '), w.length > 0); };
  const fmtDist = (m) => (m < 1000 ? Math.round(m) + ' ม.' : (m / 1000).toFixed(1) + ' กม.');
  const fmtRadius = (m) => (m < 1000 ? m + ' ม.' : (m / 1000) + ' กม.');
  const fmtNum = (v, unit) => (v == null ? '-' : v + (unit ? ' ' + unit : ''));
  const STATUS_LABEL = { ok: 'ใช้งานได้', problem: 'มีปัญหา', unknown: 'ไม่ทราบ' };
  const badge = (s) => `<span class="badge badge-${s}">${STATUS_LABEL[s] || 'ไม่ทราบ'}</span>`;

  async function fetchJson(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return r.json();
  }

  // ---------- map ----------
  const map = L.map('nearMap', { zoomControl: true }).setView(PHAYAO, 10);
  // basemap เดียวกับแผนที่หลัก (site/index.html)
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 18, maxNativeZoom: 17, attribution: 'Tiles &copy; Esri'
  }).addTo(map);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 18, maxNativeZoom: 17, attribution: ''
  }).addTo(map);
  const surfaceGroup = L.markerClusterGroup({ iconCreateFunction: window.WaterClusterIcon('#2f6fed', '#1e40af'), showCoverageOnHover: false });
  const wellGroup = L.markerClusterGroup({ iconCreateFunction: window.WaterClusterIcon('#f97316', '#9a3412'), showCoverageOnHover: false });
  map.addLayer(surfaceGroup); map.addLayer(wellGroup);
  const overlays = { gwav: null, hydro: null, bounds: null };
  let originMarker = null, radiusCircle = null;

  const pinIcon = (it) => {
    if (it && it.kind === 'surface') {
      const col = typeColor(it.type);
      const glyph = typeIcon(it.type);
      return L.divIcon({
        className: '',
        html: `<div class="near-pin surface" style="background:${esc(col)}"><span class="near-pin-glyph">${esc(glyph)}</span></div>`,
        iconSize: [22, 22],
        iconAnchor: [4, 22],
        popupAnchor: [7, -20]
      });
    }
    return L.divIcon({ className: '', html: '<div class="near-pin well"></div>', iconSize: [22, 22], iconAnchor: [4, 22], popupAnchor: [7, -20] });
  };

  // ---------- popup (โครงและสไตล์เดียวกับ buildExecPopup ใน site/index.html) ----------
  const DAMAGE_KEYWORDS = ['ชำรุด', 'ไม่มีน้ำ/แห้งแล้ง', 'น้ำเน่าเสีย', 'น้ำมีสี', 'น้ำมีกลิ่น', 'น้ำเค็ม'];
  const findRawSurface = (id) => (id == null ? null : state.surface.find((r) => r && r.id === id) || null);
  // เหมือน authorityDisplay ของหน้าหลัก: แสดง อปท. ที่ระบบตัดสินให้ (AreaResponsibility.resolveAuthority) ไม่ใช่ชื่อผู้ดูแล
  const authorityDisplay = (raw) => {
    const AR = window.AreaResponsibility;
    if (!raw || !AR || typeof AR.resolveAuthority !== 'function') return '-';
    try { return AR.resolveAuthority(raw).authority || '-'; } catch (e) { return '-'; }
  };
  const fmtPopupNum = (v) => (v == null || v === '' ? '-' : Number.isFinite(Number(v)) ? Number(v).toLocaleString('th-TH') : String(v));

  function execProblemBadge(problem) {
    const tags = String(problem || '').split(',').map((s) => s.trim()).filter(Boolean);
    const hasDamage = tags.some((t) => DAMAGE_KEYWORDS.some((k) => t.includes(k)));
    if (!hasDamage) return '';
    const matched = tags.filter((t) => DAMAGE_KEYWORDS.some((k) => t.includes(k)));
    return `<div class="popup-damage-badge">⚠️ ${esc(matched.join(', '))}</div>`;
  }

  function agencyPopupHtml(r) {
    const extra = r.extra || {};
    const coords = `${r.lat.toFixed(5)},${r.lng.toFixed(5)}`;
    const subtitle = [`${typeIcon(r.type)} ${r.type}`, r.tambon && `ต.${r.tambon}`, r.amphoe && `อ.${r.amphoe}`];
    const rows = [];
    const add = (label, value, unit = '') => {
      if (value != null && value !== '') rows.push(`<div>${label}${esc(value)}${unit}</div>`);
    };
    add('📅 ปี พ.ศ. ', extra.year);
    if (r.layer === 'dams') add('📋 ', extra.project);
    const locality = [r.village && `บ้าน${r.village}`, r.moo && `หมู่ที่ ${r.moo}`].filter(Boolean).join(' ');
    add('🏠 ', locality);
    if (typeof r.volume === 'number' && r.volume > 0) add('💧 ปริมาตร ', fmtPopupNum(r.volume), ' ลบ.ม.');
    add('🔍 สถานะ: ', r.problem);
    add('👤 ', r.owner);
    add('🏗️ สถานะโครงสร้าง: ', r.structureStatus);
    add('📝 ', r.note);
    const imageUrl = String(r.imglink || '').trim();
    if (/^https?:\/\//i.test(imageUrl)) {
      rows.push(`<div><a class="near-agency-photo" href="${esc(imageUrl)}" target="_blank" rel="noopener noreferrer">🖼️ ดูรูปภาพ</a></div>`);
    }
    return `<div class="near-popup near-agency-popup">
      <b class="near-agency-title">${esc(r.name)}</b>
      <div class="near-agency-subtitle">${esc(subtitle.filter(Boolean).join(' · '))}</div>
      <div class="near-agency-source">🏛️ ที่มา: กรมพัฒนาที่ดิน</div>
      ${execProblemBadge(r.problem)}
      <div class="near-agency-details">${rows.join('')}<div class="near-agency-coords">📍 ${coords.replace(',', ', ')}</div></div>
      <a href="https://www.google.com/maps?q=${coords}&amp;z=17" target="_blank" rel="noopener" class="popup-nav-btn">🗺️ นำทางด้วย Google Maps</a>
      <a href="https://maps.apple.com/?ll=${coords}&amp;q=${encodeURIComponent(r.name)}" target="_blank" rel="noopener" class="popup-apple-link">🍎 Apple Maps</a>
    </div>`;
  }

  function popupHtml(it) {
    const validCoords = Number.isFinite(it.lat) && Number.isFinite(it.lng);
    const latStr = validCoords ? it.lat.toFixed(5) : '-';
    const lngStr = validCoords ? it.lng.toFixed(5) : '-';
    const coordParam = validCoords ? `${it.lat},${it.lng}` : '';
    const gmapLink = validCoords
      ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${coordParam}" target="_blank" rel="noopener" class="nav popup-nav-btn">🗺️ นำทางด้วย Google Maps</a>`
      : '';
    const appleLink = validCoords
      ? `<a href="https://maps.apple.com/?daddr=${coordParam}" target="_blank" rel="noopener" class="popup-apple-link" style="display:block;margin-top:5px;text-align:center;font-size:11px;color:#888;text-decoration:none;">🍎 Apple Maps</a>`
      : '';

    if (it.kind === 'surface') {
      const raw = findRawSurface(it.id);
      if (it.agencySurface && raw) return agencyPopupHtml(raw);
      const w = raw && raw.width != null && raw.width !== '' ? raw.width : '-';
      const l = raw && raw.length != null && raw.length !== '' ? raw.length : '-';
      const d = it.depth != null && it.depth !== '' ? it.depth : (raw && raw.depth != null && raw.depth !== '' ? raw.depth : '-');
      const damageBadge = execProblemBadge(it.problem);
      const photoBox = it.image
        ? `<div class="popup-img-wrap" style="margin:8px 0;border-radius:8px;overflow:hidden;background:#eef;height:130px;display:flex;align-items:center;justify-content:center;position:relative;"><img src="${esc(it.image)}" alt="${esc(it.name || 'แหล่งน้ำ')}" loading="lazy" referrerpolicy="no-referrer" style="width:100%;height:130px;object-fit:cover;display:block;border-radius:8px;" onerror="this.parentElement.style.display='none'"></div>`
        : '';
      return `<div class="near-popup" style="font-family:'Sarabun',sans-serif;width:255px;font-size:13px;"><b style="color:#0d47a1;font-size:14px;">${esc(it.name || 'ไม่ระบุชื่อ')}</b><div style="color:#666;font-size:11.5px;margin-top:2px;">${esc(typeIcon(it.type))} ${esc(it.type || '')} · ${esc(it.tambon || '')}${it.village ? ' · ' + esc(it.village) : ''}</div><div style="color:#546e7a;font-size:11px;margin-top:2px;">🏛️ ${esc(authorityDisplay(raw))}</div>${damageBadge}${photoBox}<div style="font-size:12px;color:#333;line-height:1.8;margin-bottom:6px;"><div>📐 ${esc(w)}×${esc(l)}×${esc(d)} ม.</div><div>💧 ${esc(fmtPopupNum(it.volume))} ลบ.ม.</div><div>👤 ${esc(it.owner || (raw && raw.owner) || '-')}</div><div style="color:#999;font-size:11px;">📍 ${esc(latStr)}, ${esc(lngStr)}</div><div>📏 ห่างจากคุณ ${esc(fmtDist(it.distance))}</div></div>${gmapLink}${appleLink}</div>`;
    }
    return `<div class="near-popup" style="font-family:'Sarabun',sans-serif;width:255px;font-size:13px;"><b style="color:#0d47a1;font-size:14px;">บ่อบาดาล ${esc(it.code || '')}</b><div style="color:#666;font-size:11.5px;margin-top:2px;">🕳️ ${esc(it.type || '-')}${it.tambon ? ' · ' + esc(it.tambon) : ''}${it.village ? ' · ' + esc(it.village) : ''}</div><div style="font-size:12px;color:#333;line-height:1.8;margin:6px 0;"><div>📏 บ่อลึก ${esc(fmtNum(it.depthDrill, 'ม.'))}</div><div>💧 สูบน้ำได้ ${esc(fmtNum(it.yield, 'ลบ.ม./ชม.'))}</div><div>〰️ เจอน้ำที่ความลึก ${esc(fmtNum(it.staticLevel, 'ม.'))} (ตอนยังไม่สูบ)</div><div style="color:#999;font-size:11px;">📍 ${esc(latStr)}, ${esc(lngStr)}</div><div>📏 ห่างจากคุณ ${esc(fmtDist(it.distance))}</div></div>${gmapLink}${appleLink}</div>`;
  }

  // ---------- render ----------
  function currentRadius() { return NL.RADIUS_STEPS[Number($('nearRadius').value)] || NL.DEFAULT_RADIUS; }


  // ---------- อากาศ + ฝน/ระดับน้ำ (พยากรณ์ผ่าน /api/near-weather, น้ำเรียก thaiwater ตรง) ----------
  const THAIWATER_RAIN_URL = 'https://api-v3.thaiwater.net/api/v1/thaiwater30/public/rain_24h?province_code=56';
  const THAIWATER_WL_URL = 'https://api-v3.thaiwater.net/api/v1/thaiwater30/public/waterlevel_load?province_code=56';
  const SITUATION_LABEL = { 1: 'น้ำน้อยวิกฤต', 2: 'น้ำน้อย', 3: 'ปกติ', 4: 'น้ำมาก', 5: 'ล้นตลิ่ง' };
  const WEATHER_COND = {
    1000: '☀️', 1003: '⛅', 1006: '☁️', 1009: '☁️',
    1030: '🌫️', 1135: '🌫️', 1147: '🌫️',
    1150: '🌦️', 1153: '🌦️', 1168: '🌦️', 1171: '🌦️',
    1063: '🌦️', 1180: '🌦️', 1183: '🌧️', 1186: '🌧️', 1189: '🌧️', 1192: '⛈️', 1195: '⛈️', 1198: '🌧️', 1201: '⛈️',
    1240: '🌦️', 1243: '🌧️', 1246: '⛈️',
    1087: '⛈️', 1273: '⛈️', 1276: '⛈️', 1279: '⛈️', 1282: '⛈️'
  };
  const DAY_LABELS = ['วันนี้', 'พรุ่งนี้', 'มะรืน'];
  const THAI_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const weatherCache = new Map();
  let weatherRequest = 0;
  let thaiwaterPromise = null;

  const roundWeatherCoord = (v) => (Math.round(Number(v) / 0.05) * 0.05).toFixed(2);
  const stLabel = (name) => {
    const s = String(name || '').trim();
    if (!s) return 'สถานีวัดใกล้เคียง';
    return s.startsWith('สถานี') ? s : 'สถานี' + s;
  };

  function parseThaiDateTimeMs(s) {
    if (!s) return NaN;
    const str = String(s).trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(str);
    if (m) {
      return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}+07:00`);
    }
    return Date.parse(str);
  }

  function fmtThaiStamp(s) {
    if (!s) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(s).trim());
    if (!m) return String(s).trim();
    const mon = THAI_MONTHS[Number(m[2]) - 1] || m[2];
    return `${Number(m[3])} ${mon} ${m[4]}:${m[5]}`;
  }

  async function fetchThaiwaterJson(url) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetch(url, { signal: ac.signal });
      if (!r.ok) { if (r.body) r.body.cancel().catch(() => {}); return null; } // ทิ้ง body ที่ไม่ได้อ่าน ไม่ให้ request ค้าง
      return await r.json();
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function loadThaiwater() {
    if (!thaiwaterPromise) {
      thaiwaterPromise = Promise.all([
        fetchThaiwaterJson(THAIWATER_RAIN_URL),
        fetchThaiwaterJson(THAIWATER_WL_URL)
      ]).then(([rainRaw, wlRaw]) => {
        const toCoord = (st) => {
          const lat = Number(st && st.tele_station_lat);
          const lng = Number(st && st.tele_station_long);
          return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
        };
        const rainRows = rainRaw && rainRaw.result === 'OK' && Array.isArray(rainRaw.data)
          ? rainRaw.data.map((r) => {
            const st = r && r.station;
            const c = toCoord(st);
            if (!c) return null;
            return {
              name: (st && st.tele_station_name && st.tele_station_name.th) || '',
              amphoe: (r && r.geocode && r.geocode.amphoe_name && r.geocode.amphoe_name.th) || '',
              lat: c.lat,
              lng: c.lng,
              value: r.rain_24h,
              at: r.rainfall_datetime || ''
            };
          }).filter(Boolean)
          : null;
        const wlList = wlRaw && wlRaw.waterlevel_data && wlRaw.waterlevel_data.result === 'OK' && Array.isArray(wlRaw.waterlevel_data.data)
          ? wlRaw.waterlevel_data.data
          : null;
        const wlRows = wlList
          ? wlList.map((r) => {
            const st = r && r.station;
            const c = toCoord(st);
            if (!c) return null;
            return {
              name: (st && st.tele_station_name && st.tele_station_name.th) || '',
              amphoe: (r && r.geocode && r.geocode.amphoe_name && r.geocode.amphoe_name.th) || '',
              lat: c.lat,
              lng: c.lng,
              storage_percent: r.storage_percent,
              situation_level: r.situation_level,
              at: r.waterlevel_datetime || ''
            };
          }).filter(Boolean)
          : null;
        return { rain: rainRows, waterlevel: wlRows };
      });
    }
    return thaiwaterPromise;
  }

  function nearestFreshStation(list, origin) {
    if (!Array.isArray(list) || !list.length || !origin) return null;
    const cutoff = Date.now() - 48 * 3600 * 1000;
    let best = null;
    list.forEach((st) => {
      const ts = parseThaiDateTimeMs(st.at);
      if (!Number.isFinite(ts) || ts < cutoff) return;
      const dist = NL.haversineMeters(origin, { lat: st.lat, lng: st.lng });
      if (!best || dist < best.distance) best = Object.assign({}, st, { distance: dist });
    });
    return best;
  }

  function forecastDayLabel(dateStr, idx) {
    if (idx < 2) return DAY_LABELS[idx];
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
    if (!m) return DAY_LABELS[2];
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return Number.isNaN(d.getTime()) ? DAY_LABELS[2] : THAI_WEEKDAYS[d.getUTCDay()];
  }

  let shownStations = { rain: null, level: null, origin: null };
  let stationMarker = null;

  function stationPopupHtml(st, kind) {
    const isRain = kind === 'rain';
    const titlePrefix = isRain ? '🌧️ สถานีวัดฝน' : '🌊 สถานีวัดระดับน้ำ';
    const amphoeLine = st.amphoe ? `<div style="color:#666;font-size:11.5px;margin-top:2px;">อ.${esc(st.amphoe)}</div>` : '';
    let valHtml = '';
    if (isRain) {
      valHtml = `<div>🌧️ ฝน 24 ชม.: <b>${esc(st.value)} มม.</b></div>`;
    } else {
      const lv = Number(st.situation_level);
      const lvCls = lv >= 1 && lv <= 5 ? `nw-lv-${lv}` : 'nw-lv-0';
      const sit = SITUATION_LABEL[lv] || '-';
      const hasPct = st.storage_percent != null && st.storage_percent !== '' && Number.isFinite(Number(st.storage_percent));
      const pillText = hasPct ? `${sit} ${Math.round(Number(st.storage_percent))}%` : sit;
      valHtml = `<div><span class="nw-pill ${lvCls}">${esc(pillText)}</span> ของความจุลำน้ำ</div>`;
    }
    const stamp = fmtThaiStamp(st.at);
    const stampHtml = stamp ? `<div>🕒 วัดเมื่อ ${esc(stamp)}</div>` : '';
    const coordParam = `${st.lat},${st.lng}`;
    return `<div class="near-popup" style="font-family:'Sarabun',sans-serif;width:255px;font-size:13px;">`
      + `<b style="color:#0d47a1;font-size:14px;">${titlePrefix} ${esc(stLabel(st.name))}</b>`
      + amphoeLine
      + `<div style="font-size:12px;color:#333;line-height:1.8;margin:6px 0;">`
      + valHtml
      + stampHtml
      + `<div>📏 ห่างจากคุณ ${esc(fmtDist(st.distance))}</div>`
      + `<div style="color:#999;font-size:11px;">📍 ${esc(st.lat.toFixed(5))}, ${esc(st.lng.toFixed(5))}</div>`
      + `</div>`
      + `<a href="https://www.google.com/maps/dir/?api=1&destination=${coordParam}" target="_blank" rel="noopener" class="nav popup-nav-btn">🗺️ นำทางด้วย Google Maps</a>`
      + `<div style="margin-top:6px;font-size:11px;color:#8584a8;text-align:center;">ข้อมูล: คลังข้อมูลน้ำแห่งชาติ (thaiwater.net)</div>`
      + `</div>`;
  }

  function showStationOnMap(kind) {
    const st = shownStations[kind];
    const origin = shownStations.origin;
    if (!st || !origin || !Number.isFinite(st.lat) || !Number.isFinite(st.lng)) return;
    if (stationMarker) {
      if (stationMarker.closePopup) stationMarker.closePopup();
      map.removeLayer(stationMarker);
      stationMarker = null;
    }
    const pinKind = kind === 'rain' ? 'rain' : 'level';
    stationMarker = L.marker([st.lat, st.lng], {
      icon: L.divIcon({
        className: '',
        html: `<div class="nw-station-pin nw-station-pin--${pinKind}"></div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      }),
      keyboard: false,
      zIndexOffset: 500
    }).addTo(map);
    WaterMapPopup.bind(stationMarker, map, () => stationPopupHtml(st, pinKind), { maxWidth: 280 });
    stationMarker.openPopup();
    map.fitBounds(L.latLngBounds([[origin.lat, origin.lng], [st.lat, st.lng]]), { padding: [40, 40], maxZoom: 15 });
    if (window.innerWidth <= 820) {
      const stage = $('nearMapStage');
      if (stage && stage.scrollIntoView) stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function renderWeather(data, origin) {
    const card = $('nearWeatherCard');
    if (!card) return;
    if (origin !== shownStations.origin && stationMarker) {
      if (stationMarker.closePopup) stationMarker.closePopup();
      map.removeLayer(stationMarker);
      stationMarker = null;
    }
    if (!origin) {
      shownStations = { rain: null, level: null, origin: null };
      card.innerHTML = '';
      card.hidden = true;
      return;
    }
    card.hidden = false;
    const w = data || {};
    if (w.loading && !w.forecast && !w.thaiwater) {
      shownStations = { rain: null, level: null, origin };
      card.innerHTML = '<h2>🌦️ สภาพอากาศรอบตัวคุณ</h2><p class="near-weather-loading">กำลังโหลดข้อมูลอากาศ…</p>';
      return;
    }

    const fc = w.forecast && w.forecast.ok ? w.forecast : null;
    const days = fc && Array.isArray(fc.days) ? fc.days.slice(0, 3) : [];
    const tw = w.thaiwater || null;
    const rainSt = tw && tw.rain ? nearestFreshStation(tw.rain, origin) : null;
    const wlSt = tw && tw.waterlevel ? nearestFreshStation(tw.waterlevel, origin) : null;
    shownStations = { rain: rainSt, level: wlSt, origin };

    const blocks = [];
    if (days.length) {
      const tiles = days.map((d, idx) => {
        const label = forecastDayLabel(d.date, idx);
        const cond = WEATHER_COND[d.code] || '🌤️';
        let tempTxt = '-';
        if (d.mintemp_c != null && d.maxtemp_c != null) tempTxt = `${Math.round(d.mintemp_c)}–${Math.round(d.maxtemp_c)}°`;
        else if (d.maxtemp_c != null) tempTxt = `${Math.round(d.maxtemp_c)}°`;
        else if (d.mintemp_c != null) tempTxt = `${Math.round(d.mintemp_c)}°`;

        let pctVal = null;
        let tileCls = 'nw-tile';
        let rainCls = '';
        if (d.chance_of_rain != null) {
          pctVal = Math.round(d.chance_of_rain);
          if (pctVal >= 60) { tileCls += ' nw-tile-high'; rainCls = ' nw-rain-high'; }
          else if (pctVal >= 30) { rainCls = ' nw-rain-mid'; }
        }
        const rainTxt = pctVal != null ? `💧${pctVal}%` : '-';

        let mmHtml = '';
        if (d.totalprecip_mm != null && Number(d.totalprecip_mm) > 0) {
          const rawMm = Number(d.totalprecip_mm);
          const mmTxt = Number.isInteger(rawMm) ? String(rawMm) : rawMm.toFixed(1).replace(/\.0$/, '');
          mmHtml = `<div class="nw-tile-mm">${esc(idx > 0 ? `~${mmTxt} มม.` : `${mmTxt} มม.`)}</div>`;
        }

        return `<div class="${tileCls}"><div class="nw-tile-day">${esc(label)}</div><div class="nw-tile-ico">${esc(cond)}</div><div class="nw-tile-temp">${esc(tempTxt)}</div><div class="nw-tile-rain${rainCls}">${esc(rainTxt)}</div>${mmHtml}</div>`;
      }).join('');
      blocks.push(`<div class="nw-strip">${tiles}</div>`);
    }

    if (fc) {
      const d0 = days[0] || {};
      const cur = fc.current || {};
      const wind = cur.wind_kph != null ? cur.wind_kph : d0.maxwind_kph;
      const hum = cur.humidity != null ? cur.humidity : d0.avghumidity;
      const sumParts = [];
      if (wind != null) sumParts.push(`ลม ${Math.round(wind)} กม./ชม.`);
      if (hum != null) sumParts.push(`ชื้น ${Math.round(hum)}%`);
      if (days.length) {
        const nextIdx = days.findIndex((d) => d && d.chance_of_rain != null && Math.round(d.chance_of_rain) >= 50);
        if (nextIdx !== -1) {
          sumParts.push(`ฝนครั้งถัดไป: ${forecastDayLabel(days[nextIdx].date, nextIdx)} ${Math.round(days[nextIdx].chance_of_rain)}%`);
        } else {
          sumParts.push('3 วันนี้ฝนน้อย');
        }
      }
      if (sumParts.length) {
        blocks.push(`<div class="nw-summary">${esc(sumParts.join(' · '))}</div>`);
      }
    }

    if (rainSt && rainSt.value != null && rainSt.value !== '') {
      const stamp = fmtThaiStamp(rainSt.at);
      const subParts = [stLabel(rainSt.name)];
      if (stamp) subParts.push(stamp);
      blocks.push(`<div class="nw-row"><span class="nw-lbl">🌧️ ฝน 24 ชม.</span><span class="nw-val">${esc(rainSt.value)} มม. <small class="nw-dist">(ห่าง ${esc(fmtDist(rainSt.distance))})</small></span></div><button type="button" class="nw-sub nw-station-link" data-station="rain" aria-label="แสดงสถานีบนแผนที่">📍 <span class="nw-station-txt">${esc(subParts.join(' · '))}</span></button>`);
    }

    if (wlSt) {
      const lv = Number(wlSt.situation_level);
      const lvCls = lv >= 1 && lv <= 5 ? `nw-lv-${lv}` : 'nw-lv-0';
      const sit = SITUATION_LABEL[lv] || '-';
      const hasPct = wlSt.storage_percent != null && wlSt.storage_percent !== '' && Number.isFinite(Number(wlSt.storage_percent));
      const pillText = hasPct ? `${sit} ${Math.round(Number(wlSt.storage_percent))}%` : sit;
      blocks.push(`<div class="nw-row"><span class="nw-lbl">🌊 ระดับน้ำ</span><span class="nw-val"><span class="nw-pill ${lvCls}">${esc(pillText)}</span></span></div><button type="button" class="nw-sub nw-station-link" data-station="level" aria-label="แสดงสถานีบนแผนที่">📍 <span class="nw-station-txt">${esc(stLabel(wlSt.name))} · ห่าง ${esc(fmtDist(wlSt.distance))}</span></button>`);
    }

    const alerts = fc && Array.isArray(fc.alerts) ? fc.alerts.filter((a) => a && (a.headline || a.event)) : [];
    if (alerts.length) {
      const msg = alerts.map((a) => a.headline || a.event).filter(Boolean).join(' · ');
      blocks.push(`<div class="nw-alert">⚠️ คำเตือน: ${esc(msg)}</div>`);
    }

    if (!blocks.length) {
      card.innerHTML = '<h2>🌦️ สภาพอากาศรอบตัวคุณ</h2><p class="near-weather-loading">ยังโหลดข้อมูลอากาศไม่ได้ ลองใหม่ภายหลัง</p>';
      return;
    }

    const src = '<p class="near-note">ข้อมูล: พยากรณ์ <a href="https://www.weatherapi.com/" target="_blank" rel="noopener">WeatherAPI.com</a> · ฝน/ระดับน้ำ <a href="https://www.thaiwater.net/" target="_blank" rel="noopener">thaiwater.net</a> · อัปเดตทุก 1 ชม.</p>';
    card.innerHTML = `<h2>🌦️ สภาพอากาศรอบตัวคุณ</h2><div class="nw-list">${blocks.join('')}</div>${src}`;
  }

  function loadWeather(origin) {
    if (!origin) return;
    const reqId = ++weatherRequest;
    const qLat = roundWeatherCoord(origin.lat);
    const qLng = roundWeatherCoord(origin.lng);
    const cacheId = `${qLat},${qLng}`;
    const snap = { loading: true, forecast: weatherCache.has(cacheId) ? weatherCache.get(cacheId) : null, thaiwater: null };
    let forecastDone = weatherCache.has(cacheId);
    let twDone = false;

    const update = () => {
      if (reqId !== weatherRequest) return;
      snap.loading = !(forecastDone && twDone);
      renderWeather(snap, origin);
    };

    if (!forecastDone) {
      fetch(`/api/near-weather?lat=${encodeURIComponent(qLat)}&lng=${encodeURIComponent(qLng)}`)
        .then((r) => { if (r.ok) return r.json(); if (r.body) r.body.cancel().catch(() => {}); return null; })
        .catch(() => null)
        .then((fc) => {
          forecastDone = true;
          const okFc = fc && fc.ok ? fc : null;
          if (okFc) weatherCache.set(cacheId, okFc);
          snap.forecast = okFc;
          update();
        });
    }

    loadThaiwater().then((tw) => {
      twDone = true;
      snap.thaiwater = tw;
      update();
    });

    update();
  }

  function renderList() {
    const ul = $('nearList');
    ul.innerHTML = '';
    if (!state.origin) return;
    // ตัดสินจากระยะ (ไม่มีแหล่งผิวดินในรัศมีสูงสุด) ไม่ใช่จากชื่อตำบล
    const maxRadius = NL.RADIUS_STEPS[NL.RADIUS_STEPS.length - 1];
    const missingSurface = !state.surfaceFailed && !state.agencySurfaceFailed && $('nearToggleSurface').checked && state.surface.length
      && !NL.hasSurfaceWithin(state.origin, state.surface, maxRadius);
    if (missingSurface) {
      const note = document.createElement('li');
      note.className = 'near-empty';
      note.textContent = MSG.noSurface;
      ul.appendChild(note);
    }
    if (!state.items.length) {
      const li = document.createElement('li');
      li.className = 'near-empty';
      li.textContent = MSG.empty;
      ul.appendChild(li);
      return;
    }
    state.items.forEach((it, i) => {
      const li = document.createElement('li');
      const title = it.kind === 'surface' ? (it.name || 'แหล่งน้ำผิวดิน') : 'บ่อบาดาล ' + (it.code || '');
      const showType = it.type && !(it.agencySurface && it.type === title);
      li.innerHTML = `<div class="meta"><div class="nm"><span class="kind-tag kind-${it.kind}">${it.kind === 'surface' ? 'ผิวดิน' : 'บาดาล'}</span> ${esc(title)}${it.kind === 'surface' && it.showStatus ? badge(it.status) : ''}</div>
        <div class="sub">ต.${esc(it.tambon || '-')}${showType ? ' · ' + esc(it.type) : ''}</div></div><div class="dist">${fmtDist(it.distance)}</div>`;
      li.addEventListener('click', () => {
        const m = state.markers[i];
        if (!m) return;
        const group = it.kind === 'surface' ? surfaceGroup : wellGroup;
        group.zoomToShowLayer(m, () => m.openPopup());
      });
      ul.appendChild(li);
    });
  }

  function renderTypeLegend() {
    const box = $('nearTypeLegend');
    if (!box) return;
    if (!state.origin || !state.items.length) {
      box.innerHTML = '';
      box.hidden = true;
      return;
    }
    const total = state.items.length;
    const pct = (c) => (total ? ((c / total) * 100).toFixed(0) : '0');
    const surfaceCounts = new Map();
    let wellCount = 0;
    state.items.forEach((it) => {
      if (it.kind === 'surface') {
        const key = it.type || 'ไม่ระบุ';
        surfaceCounts.set(key, (surfaceCounts.get(key) || 0) + 1);
      } else {
        wellCount += 1;
      }
    });
    const rows = [...surfaceCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([t, c]) => `<span class="legend-item"><span class="legend-dot" style="background:${esc(typeColor(t))};"></span><span>${esc(typeIcon(t) + ' ' + t)} — ${esc(c.toLocaleString('th-TH'))} (${pct(c)}%)</span></span>`);
    if (wellCount > 0) {
      rows.push(`<span class="legend-item"><span class="legend-dot" style="background:#d9480f;"></span><span>บ่อบาดาล (กรมทรัพยากรน้ำบาดาล) — ${esc(wellCount.toLocaleString('th-TH'))} (${pct(wellCount)}%)</span></span>`);
    }
    box.innerHTML = `<div class="legend-head">ประเภทแหล่งน้ำรอบตัวคุณ</div>${rows.join('')}`;
    box.hidden = false;
  }

  function render(fit) {
    surfaceGroup.clearLayers(); wellGroup.clearLayers(); state.markers = [];
    if (radiusCircle) { map.removeLayer(radiusCircle); radiusCircle = null; }
    if (!state.origin) { renderTypeLegend(); return; }
    const radius = currentRadius();
    $('nearRadiusLabel').textContent = fmtRadius(radius);
    state.items = NL.itemsWithin(state.origin, state.surface, state.wells, radius, {
      surface: $('nearToggleSurface').checked, wells: $('nearToggleWells').checked, usableOnly: $('nearToggleUsable').checked
    });
    radiusCircle = L.circle([state.origin.lat, state.origin.lng], { radius, color: '#7c5cf0', weight: 2, fillOpacity: 0.06, interactive: false }).addTo(map);
    if (fit) map.fitBounds(radiusCircle.getBounds(), { padding: [20, 20], maxZoom: 16, animate: false });
    const batch = { surface: [], well: [] };
    state.items.forEach((it) => {
      const m = L.marker([it.lat, it.lng], { icon: pinIcon(it) });
      WaterMapPopup.bind(m, map, () => popupHtml(it), { maxWidth: 280 });
      batch[it.kind === 'surface' ? 'surface' : 'well'].push(m);
      state.markers.push(m);
    });
    surfaceGroup.addLayers(batch.surface);
    wellGroup.addLayers(batch.well);
    const ns = state.items.filter((i) => i.kind === 'surface').length;
    const nw = state.items.length - ns;
    $('nearSummary').textContent = `ในรัศมี ${fmtRadius(radius)} พบแหล่งน้ำผิวดิน ${ns} แห่ง · บ่อบาดาล ${nw} บ่อ`;
    renderList();
    renderTypeLegend();
  }

  // ---------- lazy layers ----------
  function loadGwav() {
    if (!state.gwavPromise) state.gwavPromise = fetchJson('/data/groundwater/gwav.geojson').then((d) => { state.gwav = d; return d; }).catch(() => { state.gwavPromise = null; return null; });
    return state.gwavPromise;
  }
  function loadHydro() {
    if (!state.hydroPromise) state.hydroPromise = fetchJson('/data/groundwater/hydrounit.geojson').then((d) => { state.hydro = d; return d; }).catch(() => { state.hydroPromise = null; return null; });
    return state.hydroPromise;
  }

  async function syncOverlay(key, checked, loader, build) {
    if (!checked) { if (overlays[key]) map.removeLayer(overlays[key]); return; }
    const data = await loader();
    if (!data) { setStatus(MSG.groundFail, true); return; }
    if (!$(key === 'gwav' ? 'nearLayerGwav' : 'nearLayerHydro').checked) return;
    if (!overlays[key]) { overlays[key] = build(data); }
    overlays[key].addTo(map);
    overlays[key].bringToBack && overlays[key].bringToBack();
  }
  const syncGwav = () => {
    $('nearGwavLegend').classList.toggle('show', $('nearLayerGwav').checked);
    return syncOverlay('gwav', $('nearLayerGwav').checked, loadGwav, (d) => L.geoJSON(d, {
      style: (f) => Object.assign({ weight: 0.5, color: '#475569' }, NL.gwavStyle(f.properties && (f.properties.code || f.properties.gwav)))
    }));
  };
  const syncHydro = () => syncOverlay('hydro', $('nearLayerHydro').checked, loadHydro, (d) => L.geoJSON(d, {
    style: { weight: 1, color: '#7c2d12', fillColor: '#fdba74', fillOpacity: 0.25 },
    onEachFeature: (f, l) => l.bindTooltip(esc((f.properties && f.properties.name_th) || ''), { className: 'gw-hydro-tip' })
  }));
  function syncBounds() {
    if (!$('nearLayerBounds').checked) { if (overlays.bounds) map.removeLayer(overlays.bounds); return; }
    if (state.boundsFailed) { setStatus(MSG.boundsFail, true); return; }
    if (!overlays.bounds) {
      const g = L.layerGroup();
      [[state.amphoe, '#fde047', 2], [state.tambon, '#ffffff', 1]].forEach(([fc, color, w]) => {
        if (fc) L.geoJSON(fc, { style: { color, weight: w, fill: false }, interactive: false }).addTo(g);
      });
      overlays.bounds = g;
    }
    overlays.bounds.addTo(map);
  }

  // ---------- origin ----------
  async function setOrigin(lat, lng, fromGps) {
    const origin = { lat, lng };
    if (state.province && !NL.featureAt(origin, state.province)) {
      setStatus(MSG.outside, true);
      return;
    }
    showLoadWarnings();
    state.origin = origin;
    if (originMarker) map.removeLayer(originMarker);
    originMarker = L.marker([lat, lng], { icon: L.divIcon({ className: '', html: '<div class="near-origin"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), keyboard: false }).addTo(map);
    render(true);
    loadWeather(origin);
  }

  // เลขคำขอ GPS: ผล GPS ที่มาช้าหลังผู้ใช้แตะแผนที่จะถูกทิ้ง
  let geoRequest = 0;
  let dataReady = Promise.resolve();
  function locate() {
    if (!navigator.geolocation) { setStatus(MSG.denied, true); return; }
    const id = ++geoRequest;
    setStatus('กำลังค้นหาตำแหน่ง…');
    navigator.geolocation.getCurrentPosition(
      (pos) => { if (id === geoRequest) dataReady.then(() => { if (id === geoRequest) setOrigin(pos.coords.latitude, pos.coords.longitude, true); }); },
      () => { if (id === geoRequest) setStatus(MSG.denied, true); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  // ลากแถบรัศมี: วาดใหม่ไม่เกินเฟรมละครั้ง
  let renderQueued = false;
  function scheduleRender(fit) {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      render(fit);
    });
  }

  // ---------- events ----------
  $('nearLocateBtn').addEventListener('click', (e) => { e.preventDefault(); locate(); });
  if ($('nearWeatherCard')) $('nearWeatherCard').addEventListener('click', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('.nw-station-link') : null;
    if (el) showStationOnMap(el.dataset.station);
  });
  map.on('click', (e) => { geoRequest++; setOrigin(e.latlng.lat, e.latlng.lng, false); });
  ['nearRadius', 'nearToggleSurface', 'nearToggleWells', 'nearToggleUsable'].forEach((id) => $(id).addEventListener('input', () => {
    $('nearRadiusLabel').textContent = fmtRadius(currentRadius());
    scheduleRender(id === 'nearRadius');
  }));
  // ปุ่ม "ชั้นข้อมูล" บนแผนที่ (พฤติกรรมเดียวกับ #mlcToggle ของแผนที่หลัก)
  (function layerPanel() {
    const btn = $('nearLayerToggle'), panel = $('nearLayerPanel'), arrow = $('nearLayerArrow');
    const setOpen = (open) => { panel.classList.toggle('open', open); arrow.textContent = open ? '▴' : '▾'; btn.setAttribute('aria-expanded', String(open)); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); setOpen(!panel.classList.contains('open')); });
    document.addEventListener('click', (e) => { if (!panel.contains(e.target) && e.target !== btn) setOpen(false); });
    L.DomEvent.disableClickPropagation(btn.parentElement);
    L.DomEvent.disableScrollPropagation(btn.parentElement);
  })();

  // ปุ่มขยายเต็มจอ ต่อท้ายปุ่มซูม (แบบ addMapExpandControl ของแผนที่หลัก)
  (function expandControl() {
    const stage = $('nearMapStage');
    const toggle = (link) => {
      const full = stage.classList.toggle('map-fullscreen');
      document.body.classList.toggle('map-fullscreen-lock', full);
      link.innerHTML = full ? '✕' : '⛶';
      link.title = full ? 'ย่อกลับ' : 'ขยายเต็มจอ';
      setTimeout(() => map.invalidateSize({ debounceMoveend: true }), 260);
    };
    const ctrl = L.control({ position: 'topleft' });
    ctrl.onAdd = () => {
      const div = L.DomUtil.create('div', 'leaflet-bar leaflet-control map-expand-ctrl');
      const link = L.DomUtil.create('a', '', div);
      link.href = '#'; link.title = 'ขยายเต็มจอ'; link.innerHTML = '⛶';
      link.setAttribute('role', 'button'); link.setAttribute('aria-label', 'ขยายเต็มจอ');
      L.DomEvent.disableClickPropagation(div);
      L.DomEvent.on(link, 'click', (e) => { L.DomEvent.preventDefault(e); toggle(link); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stage.classList.contains('map-fullscreen')) toggle(link); });
      return div;
    };
    ctrl.addTo(map);
  })();

  // ปุ่ม 📍 ใช้ตำแหน่งของฉัน (ใต้ปุ่มเต็มจอ) และคำอธิบายสี GWAV (มุมซ้ายล่าง) เป็น control ในแผนที่
  (function mapControls() {
    const asControl = (el, position) => {
      if (!el) return;
      const c = L.control({ position });
      c.onAdd = () => { L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); return el; };
      c.addTo(map);
    };
    asControl(document.querySelector('.near-locate-ctrl'), 'topleft');
    asControl(document.querySelector('.near-radius-row'), 'bottomleft');
    asControl($('nearGwavLegend'), 'bottomleft');
  })();

  $('nearLayerGwav').addEventListener('change', syncGwav);
  $('nearLayerHydro').addEventListener('change', syncHydro);
  $('nearLayerBounds').addEventListener('change', syncBounds);
  $('nearRadiusLabel').textContent = fmtRadius(currentRadius());
  setStatus(MSG.hint);

  // ---------- initial load ----------
  async function loadSurface() {
    const result = await NL.loadSurfaceRecords(async () => {
      const rows = await window.WaterData.load();
      const diag = window.__WATER_DATA_DIAGNOSTICS__;
      if (!Array.isArray(rows) || !rows.length || (diag && diag.source === 'empty-failsafe')) throw new Error('empty');
      return rows;
    }, () => window.AgencyPoints.loadAll((url, options) => {
      const endpoint = url === '/api/agency-points' ? window.WaterDashboardRuntime.apiUrl(url) : url;
      return fetch(endpoint, options);
    }));
    state.surface = result.records;
    state.surfaceFailed = result.surveyFailed;
    state.agencySurfaceFailed = result.agencyFailed;
    if (state.surfaceFailed || state.agencySurfaceFailed) showLoadWarnings();
  }
  async function loadGround() {
    try {
      state.wells = NL.expandWells(await fetchJson('/data/groundwater/wells.json'));
    } catch (e) { state.wells = []; state.wellsFailed = true; showLoadWarnings(); }
    try {
      const b = await fetchJson('/data/groundwater/boundaries.geojson');
      const by = (lvl) => ({ type: 'FeatureCollection', features: (b.features || []).filter((f) => f.properties && f.properties.level === lvl) });
      state.province = by('province'); state.amphoe = by('amphoe'); state.tambon = by('tambon');
    } catch (e) { state.boundsFailed = true; showLoadWarnings(); /* ไม่มีขอบเขต: ข้ามการตรวจนอกจังหวัด */ }
  }
  dataReady = Promise.all([loadSurface(), loadGround()]).then(() => {
    if (state.origin) render();
  });
  locate();
})();
