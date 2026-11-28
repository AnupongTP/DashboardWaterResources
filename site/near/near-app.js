// หน้า "แหล่งน้ำใกล้ฉัน" — ประกอบ UI/แผนที่ ลอจิกอยู่ใน near-logic.js
(function () {
  'use strict';
  const NL = window.NearLogic;
  const $ = (id) => document.getElementById(id);
  const PHAYAO = [19.166, 99.902];
  // คัดลอกจาก site/index.html ~2084–2092 ถ้าแก้ที่หน้าหลักต้องตามแก้ที่นี่
  const TYPE_COLORS = { 'ฝาย': '#0e7490', 'อ่างเก็บน้ำ': '#1d4ed8', 'อ่างเก็บน้ำ/ ถังเก็บน้ำ': '#1d4ed8', 'ห้วย/คลอง': '#0d9488', 'ลำน้ำ/แม่น้ำ': '#1e40af', 'สระน้ำ/บ่อน้ำ(มนุษย์สร้าง)': '#7c3aed', 'บ่อน้ำตื้น/บ่อตอก/บ่อวง': '#c2410c', 'ประตูน้ำ': '#be185d', 'สถานีสูบน้ำไฟฟ้า': '#15803d', 'บ่อบาดาล': '#b45309', 'รางส่งน้ำ/ท่อส่งน้ำ': '#0369a1', 'บ่อน้ำ (ตามธรรมชาติ)': '#a21caf' };
  const TYPE_ICONS = {
    'ฝาย': '🚧', 'บ่อบาดาล': '🕳️', 'สระน้ำ/บ่อน้ำ(มนุษย์สร้าง)': '⛲', 'อ่างเก็บน้ำ': '🏞️', 'ประตูน้ำ': '🚪', 'สถานีสูบน้ำไฟฟ้า': '⚡',
    'อ่างเก็บน้ำ/ ถังเก็บน้ำ': '🛢️', 'ห้วย/คลอง': '🌊', 'ลำน้ำ/แม่น้ำ': '🛶', 'บ่อน้ำตื้น/บ่อตอก/บ่อวง': '🪣', 'รางส่งน้ำ/ท่อส่งน้ำ': '🚰', 'บ่อน้ำ (ตามธรรมชาติ)': '🐟'
  };
  const typeIcon = (t) => TYPE_ICONS[t] || '💧';
  const typeColor = (t) => TYPE_COLORS[t] || '#0a5fb4';
  const MSG = {
    denied: 'ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง — แตะบนแผนที่เพื่อเลือกตำแหน่งแทน',
    outside: 'ตำแหน่งอยู่นอกจังหวัดพะเยา — ลองแตะบนแผนที่ในจังหวัด',
    empty: 'ไม่พบแหล่งน้ำในรัศมีนี้ — ลองขยายรัศมี',
    noSurface: 'พื้นที่นี้ยังไม่มีข้อมูลแหล่งน้ำผิวดิน',
    noGround: 'ไม่มีข้อมูลน้ำบาดาลตรงนี้',
    loadFail: 'โหลดข้อมูลแหล่งน้ำไม่สำเร็จ',
    wellsFail: 'โหลดข้อมูลบ่อบาดาลไม่สำเร็จ',
    groundFail: 'โหลดข้อมูลชั้นน้ำบาดาลไม่สำเร็จ',
    boundsFail: 'โหลดข้อมูลขอบเขตพื้นที่ไม่สำเร็จ',
    note: 'ข้อมูลประมาณการจากกรมทรัพยากรน้ำบาดาล ใช้ประกอบการตัดสินใจเบื้องต้น',
    hint: 'หรือแตะบนแผนที่เพื่อเลือกตำแหน่ง'
  };

  const state = {
    surface: [], wells: [], province: null, amphoe: null, tambon: null,
    gwav: null, hydro: null, gwavPromise: null, hydroPromise: null,
    origin: null, tambonName: '', amphoeName: '', surfaceFailed: false, wellsFailed: false, boundsFailed: false, groundTried: false,
    items: [], markers: []
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const setStatus = (t, warn) => { const el = $('nearStatus'); el.textContent = t || ''; el.classList.toggle('warn', !!warn); };
  // ข้อความเตือนข้อมูลที่โหลดไม่สำเร็จ
  const loadWarnings = () => [state.surfaceFailed && MSG.loadFail, state.wellsFailed && MSG.wellsFail, state.boundsFailed && MSG.boundsFail].filter(Boolean);
  const showLoadWarnings = () => { const w = loadWarnings(); setStatus(w.join(' · '), w.length > 0); };
  const fmtDist = (m) => (m < 1000 ? Math.round(m) + ' ม.' : (m / 1000).toFixed(1) + ' กม.');
  const fmtRadius = (m) => (m < 1000 ? m + ' ม.' : (m / 1000) + ' กม.');
  const fmtNum = (v, unit) => (v == null ? '-' : v + (unit ? ' ' + unit : ''));
  const STATUS_LABEL = { ok: 'ใช้งานได้', problem: 'มีปัญหา', unknown: 'ไม่ทราบ' };
  const badge = (s) => `<span class="badge badge-${s}">${STATUS_LABEL[s] || 'ไม่ทราบ'}</span>`;
  const stripTambon = (n) => String(n || '').replace(/^ต\./, '').trim();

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

  function renderGround() {
    const card = $('nearGroundCard');
    if (!state.origin) { card.innerHTML = ''; return; }
    const o = state.origin;
    const gf = state.gwav && NL.featureAt(o, state.gwav);
    const hf = state.hydro && NL.featureAt(o, state.hydro);
    const st = NL.nearbyWellStats(o, state.wells, state.tambonName, state.amphoeName);
    let body = '';
    const groundLoadFailed = !state.gwav && !state.hydro && state.groundTried;
    if (!gf && !hf) body += `<p>${groundLoadFailed ? MSG.groundFail : MSG.noGround}</p>`;
    else {
      body += '<dl>';
      if (gf) {
        body += `<dt>สูบน้ำได้ (คาด)</dt><dd>${esc(gf.properties.yield ? gf.properties.yield + ' ลบ.ม./ชม.' : '-')}</dd>`;
        body += `<dt>ความเค็ม</dt><dd>${esc(NL.tdsLabel(gf.properties.tds))}</dd>`;
      }
      if (hf) body += `<dt>ชั้นหินอุ้มน้ำ</dt><dd>${esc(hf.properties.name_th || '-')}</dd>`;
      body += '</dl>';
    }
    if (st.count > 0) {
      const src = st.source === 'nearby' ? 'บ่อใกล้เคียง' : 'ในตำบล';
      body += `<dl><dt>บ่อใกล้เคียงลึกประมาณ</dt><dd>${esc(fmtNum(st.depthMedian, 'ม.'))}</dd>
        <dt>สูบน้ำได้ประมาณ</dt><dd>${esc(fmtNum(st.yieldMedian, 'ลบ.ม./ชม.'))}</dd>
        <dt>อ้างอิงจาก</dt><dd>${src} ${st.count} บ่อ</dd></dl>`;
    }
    card.innerHTML = `<h2>ใต้พื้นที่นี้</h2>${body}<p class="near-note">${MSG.note}</p>`;
  }

  function renderList() {
    const ul = $('nearList');
    ul.innerHTML = '';
    if (!state.origin) return;
    // ตัดสินจากระยะ (ไม่มีแหล่งผิวดินในรัศมีสูงสุด) ไม่ใช่จากชื่อตำบล
    const maxRadius = NL.RADIUS_STEPS[NL.RADIUS_STEPS.length - 1];
    const missingSurface = !state.surfaceFailed && $('nearToggleSurface').checked && state.surface.length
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
      li.innerHTML = `<div class="meta"><div class="nm"><span class="kind-tag kind-${it.kind}">${it.kind === 'surface' ? 'ผิวดิน' : 'บาดาล'}</span> ${esc(title)}${it.kind === 'surface' ? badge(it.status) : ''}</div>
        <div class="sub">ต.${esc(it.tambon || '-')}${it.type ? ' · ' + esc(it.type) : ''}</div></div><div class="dist">${fmtDist(it.distance)}</div>`;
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
    const nsOk = state.items.filter((i) => i.kind === 'surface' && i.status === 'ok').length;
    $('nearSummary').textContent = `ในรัศมี ${fmtRadius(radius)} แหล่งน้ำผิวดิน ${ns} แห่ง (ใช้งานได้ ${nsOk}) · บ่อบาดาล ${nw} บ่อ`;
    renderList();
    renderGround();
    renderTypeLegend();
  }

  // ---------- lazy layers ----------
  function loadGwav() {
    if (!state.gwavPromise) state.gwavPromise = fetchJson('/data/groundwater/gwav.geojson').then((d) => { state.gwav = d; return d; }).catch(() => { state.gwavPromise = null; return null; }).finally(() => { state.groundTried = true; });
    return state.gwavPromise;
  }
  function loadHydro() {
    if (!state.hydroPromise) state.hydroPromise = fetchJson('/data/groundwater/hydrounit.geojson').then((d) => { state.hydro = d; return d; }).catch(() => { state.hydroPromise = null; return null; }).finally(() => { state.groundTried = true; });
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
    onEachFeature: (f, l) => l.bindTooltip(esc((f.properties && f.properties.name_th) || ''))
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
    const tf = state.tambon && NL.featureAt(origin, state.tambon);
    state.tambonName = tf ? stripTambon(tf.properties && tf.properties.name_th) : '';
    state.amphoeName = tf ? String((tf.properties && tf.properties.amphoe_th) || '') : '';
    if (originMarker) map.removeLayer(originMarker);
    originMarker = L.marker([lat, lng], { icon: L.divIcon({ className: '', html: '<div class="near-origin"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), keyboard: false }).addTo(map);
    render(true);
    if (!state.gwav || !state.hydro) {
      await Promise.all([loadGwav(), loadHydro()]);
      if (state.origin === origin) renderGround();
    }
  }

  // เลขคำขอ GPS: ผล GPS ที่มาช้าหลังผู้ใช้แตะแผนที่จะถูกทิ้ง
  let geoRequest = 0;
  function locate() {
    if (!navigator.geolocation) { setStatus(MSG.denied, true); return; }
    const id = ++geoRequest;
    setStatus('กำลังค้นหาตำแหน่ง…');
    navigator.geolocation.getCurrentPosition(
      (pos) => { if (id === geoRequest) setOrigin(pos.coords.latitude, pos.coords.longitude, true); },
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
    asControl($('nearGwavLegend'), 'bottomleft');
  })();

  $('nearLayerGwav').addEventListener('change', syncGwav);
  $('nearLayerHydro').addEventListener('change', syncHydro);
  $('nearLayerBounds').addEventListener('change', syncBounds);
  $('nearRadiusLabel').textContent = fmtRadius(currentRadius());
  setStatus(MSG.hint);

  // ---------- initial load ----------
  async function loadSurface() {
    try {
      const rows = await window.WaterData.load();
      const diag = window.__WATER_DATA_DIAGNOSTICS__;
      if (!Array.isArray(rows) || !rows.length || (diag && diag.source === 'empty-failsafe')) throw new Error('empty');
      state.surface = rows;
    } catch (e) {
      state.surface = []; state.surfaceFailed = true;
      showLoadWarnings();
    }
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
  Promise.all([loadSurface(), loadGround()]).then(() => {
    if (state.origin) {
      const tf = state.tambon && NL.featureAt(state.origin, state.tambon);
      state.tambonName = tf ? stripTambon(tf.properties && tf.properties.name_th) : state.tambonName;
      state.amphoeName = tf ? String((tf.properties && tf.properties.amphoe_th) || '') : state.amphoeName;
      render();
    }
  });
})();
