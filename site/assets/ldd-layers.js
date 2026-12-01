/* Land Development Department (LDD) optional map layers: lazy-loaded on first checkbox toggle. */
(function (global) {
  'use strict';
  const BOUNDS_URL = '/data/groundwater/boundaries.geojson';
  const WB_URL = '/data/ldd/water-bodies.geojson';
  const CA_URL = '/data/ldd/conservation-areas.geojson';
  const ERR_TEXT = 'โหลดข้อมูลกรมพัฒนาที่ดินไม่สำเร็จ';
  const PARTIAL_TEXT = 'ขอบเขตแสดงระดับตำบล (อปท. นี้ดูแลบางหมู่)';
  const WB_TYPES = [
    { code: 'RS', label: 'อ่างเก็บน้ำ', color: '#1e3a8a' },
    { code: 'PL', label: 'แหล่งน้ำมีน้ำตลอดปี', color: '#0369a1' },
    { code: 'IL', label: 'แหล่งน้ำมีน้ำไม่ตลอดปี', color: '#7dd3fc' },
    { code: '5', label: 'คลอง / หนอง / บึง', color: '#0d9488' },
    { code: 'FP', label: 'บ่อน้ำในไร่นา', color: '#a5f3fc' },
    { code: '1', label: 'ทางน้ำสายหลัก', color: '#1e40af' },
    { code: '2', label: 'ทางน้ำมีน้ำไหลตลอดปี', color: '#2563eb' },
    { code: '3', label: 'ทางน้ำมีน้ำไหลไม่ตลอดปี', color: '#60a5fa' },
    { code: '4', label: 'คลองชลประทาน', color: '#0891b2' }
  ];
  const WB_MAP = Object.create(null);
  WB_TYPES.forEach((it) => { WB_MAP[it.code] = it; });
  const WB_DEFAULT = { label: 'พื้นที่แหล่งน้ำ', color: '#0369a1' };
  const CA_GROUPS = [
    { code: 'flood', label: 'ฟื้นฟูพื้นที่หลังน้ำท่วม', color: '#a3e635' },
    { code: 'agrimap', label: 'Agri-Map (แผนที่เกษตร)', color: '#eab308' },
    { code: 'royal', label: 'โครงการพระราชดำริ', color: '#9333ea' },
    { code: 'conserve', label: 'จัดระบบอนุรักษ์ดินและน้ำ', color: '#16a34a' },
    { code: 'highland', label: 'พัฒนาที่ดินชุมชนบนพื้นที่สูง', color: '#92400e' },
    { code: 'other', label: 'โครงการอื่น ๆ', color: '#64748b' }
  ];
  const CA_MAP = Object.create(null);
  CA_GROUPS.forEach((it) => { CA_MAP[it.code] = it; });
  const CA_DEFAULT = { label: 'โครงการอื่น ๆ', color: '#64748b' };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);

  function getJson(url) {
    return fetch(url, { cache: 'force-cache' }).then((r) => {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  function expandRows(payload) {
    const fields = Array.isArray(payload && payload.fields) ? payload.fields : [];
    const rows = Array.isArray(payload && payload.rows) ? payload.rows : [];
    return rows.map((row) => {
      const obj = {};
      for (let i = 0; i < fields.length; i += 1) obj[fields[i]] = row[i];
      return obj;
    });
  }

  function buildLegend(el, titleText, items, activeSet) {
    while (el.firstChild) el.removeChild(el.firstChild);
    const title = document.createElement('div');
    title.className = 'ldd-wbl-title';
    title.textContent = titleText;
    el.appendChild(title);
    items.forEach((it) => {
      if (activeSet && !activeSet.has(it.code)) return;
      const row = document.createElement('div');
      row.className = 'ldd-wbl-row';
      const sw = document.createElement('span');
      sw.className = 'ldd-wbl-sw';
      sw.style.background = it.color;
      row.appendChild(sw);
      row.appendChild(document.createTextNode(it.label));
      el.appendChild(row);
    });
    const noteEl = document.createElement('div');
    noteEl.className = 'ldd-wbl-note';
    noteEl.textContent = 'ที่มา: กรมพัฒนาที่ดิน';
    el.appendChild(noteEl);
  }

  function init(map, options) {
    const opts = options || {};
    const cbD = $('lddLayerDams'), cbP = $('lddLayerPonds'), cbW = $('lddLayerWaterBodies'), cbC = $('lddLayerConservation');
    const note = $('lddLayerNote'), wbLegend = $('lddWbLegend'), caLegend = $('lddCaLegend');
    const wbSub = $('lddWbSub'), wbTypeList = $('lddWbTypeList'), wbAllBtn = $('lddWbAll'), wbNoneBtn = $('lddWbNone');
    const caSub = $('lddCaSub'), caGroupList = $('lddCaGroupList'), caAllBtn = $('lddCaAll'), caNoneBtn = $('lddCaNone');
    const NL = global.NearLogic;
    if (!map || !cbD || !cbP || typeof L === 'undefined' || !NL) return;

    function attachLegend(el, titleText, items) {
      if (!el) return;
      buildLegend(el, titleText, items);
      const legendCtl = L.control({ position: 'bottomleft' });
      legendCtl.onAdd = () => {
        el.classList.add('ldd-wb-legend--map');
        L.DomEvent.disableClickPropagation(el);
        L.DomEvent.disableScrollPropagation(el);
        return el;
      };
      legendCtl.addTo(map);
    }
    attachLegend(wbLegend, 'พื้นที่แหล่งน้ำ', WB_TYPES);
    attachLegend(caLegend, 'พื้นที่โครงการ ปี 50–69', CA_GROUPS);

    const AR = global.AreaResponsibility;
    let route = opts.route;
    if (!route && global.DistrictRoutes) route = global.DistrictRoutes.resolve(location.pathname, location.protocol);
    if ((!route || route.kind === 'root') && global.AuthorityRoutes) route = global.AuthorityRoutes.resolve(location.pathname, location.protocol);
    route = route || { kind: 'root' };
    let tambons = null;
    let partial = false;
    if (AR && route.kind === 'district' && route.district) {
      tambons = AR.tambonsForDistrict(route.district) || [];
    } else if (AR && route.kind === 'authority' && route.authority) {
      tambons = AR.tambonsForAuthority(route.authority) || [];
      const rules = AR.AUTHORITY_RULES && AR.AUTHORITY_RULES[route.authority];
      if (rules && rules.tambons) partial = Object.keys(rules.tambons).some((t) => !(rules.tambons[t] && rules.tambons[t].full));
    }
    const scoped = Array.isArray(tambons);
    let clipRenderer = null, clipSrc = null, outline = null;
    if (scoped) {
      const pane = map.getPane('lddClipPane') || map.createPane('lddClipPane');
      pane.style.zIndex = 395; // ใต้ overlayPane(400) และเหนือชั้นน้ำบาดาล(390)
      clipRenderer = L.svg({ pane: 'lddClipPane' });
    }

    const cache = { dams: null, ponds: null, waterBodies: null, conservation: null, bounds: null };
    const layers = { dams: null, ponds: null, waterBodies: null, conservation: null };
    const counts = { dams: 0, ponds: 0 };
    const wbSelected = new Set(WB_TYPES.map((it) => it.code));
    const caSelected = new Set(CA_GROUPS.map((it) => it.code));
    let wbData = null;
    let caData = null;
    let scopeFc = null;
    let tbFilter = null;
    let tbFc = null;

    function populateSubList(listEl, items, cbClass, selectedSet, onChange) {
      if (!listEl) return [];
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
      const cbs = [];
      items.forEach((it) => {
        const lbl = document.createElement('label');
        lbl.className = 'mlc-opt';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = cbClass;
        cb.value = it.code;
        cb.checked = selectedSet.has(it.code);
        cb.addEventListener('change', () => {
          if (cb.checked) selectedSet.add(it.code);
          else selectedSet.delete(it.code);
          onChange();
        });
        const dot = document.createElement('span');
        dot.className = 'mlc-dot';
        dot.style.background = it.color;
        dot.style.borderRadius = '2px';
        lbl.appendChild(cb);
        lbl.appendChild(dot);
        lbl.appendChild(document.createTextNode(it.label));
        listEl.appendChild(lbl);
        cbs.push(cb);
      });
      return cbs;
    }

    function emitCount(key, count) {
      global.dispatchEvent(new CustomEvent('map-extra-count', { detail: { key, label: CFG[key].label, count } }));
    }

    function setNote(text, isError) {
      if (!note) return;
      note.textContent = text || '';
      note.classList.toggle('is-error', !!isError);
    }
    function refreshNote() {
      if (scoped && partial) setNote(PARTIAL_TEXT, false);
      else setNote('', false);
    }
    function load(key, url) {
      if (!cache[key]) cache[key] = getJson(url).catch((e) => { cache[key] = null; throw e; });
      return cache[key];
    }

    function tambonFeaturesFor(names, bounds) {
      const feats = (bounds && bounds.features) || [];
      const out = [];
      (names || []).forEach((t) => {
        const name = String(t).trim();
        let hit;
        if (name === 'เทศบาลเมือง') {
          hit = feats.filter((f) => f.properties && f.properties.level === 'tambon' && f.properties.name_th === 'ต.เวียง' && f.properties.amphoe_th === 'อ.เมืองพะเยา');
        } else {
          const want = name.replace(/^ต\./, '');
          hit = feats.filter((f) => f.properties && f.properties.level === 'tambon' && String(f.properties.name_th || '').replace(/^ต\./, '') === want);
        }
        if (!hit.length) console.warn('ldd: tambon boundary not found', name);
        hit.forEach((f) => out.push(f));
      });
      return out;
    }
    function tambonFeatures(bounds) {
      return tambonFeaturesFor(tambons, bounds);
    }
    function buildScope(bounds) {
      if (!scoped || scopeFc) return;
      scopeFc = { type: 'FeatureCollection', features: tambonFeatures(bounds) };
    }
    function updateOutline() {
      const show = scoped && ((cbW && cbW.checked) || (cbC && cbC.checked)) && scopeFc && scopeFc.features.length;
      if (!show) {
        if (outline) { map.removeLayer(outline); outline = null; }
        return;
      }
      if (!outline) {
        outline = L.geoJSON(scopeFc, {
          style: () => ({ color: '#fde047', weight: 2.5, fill: false, interactive: false, className: 'ldd-scope-outline' }),
          interactive: false
        }).addTo(map);
      }
    }
    function ensureClip() {
      if (!scoped || !scopeFc || !scopeFc.features.length) return;
      if (clipSrc && document.getElementById('ldd-scope-clip')) return;
      if (!clipSrc) {
        clipSrc = L.geoJSON(scopeFc, {
          pane: 'lddClipPane',
          renderer: clipRenderer,
          interactive: false,
          style: () => ({ stroke: false, fill: false })
        }).addTo(map);
      }
      const paneEl = map.getPane('lddClipPane');
      const svg = paneEl && paneEl.querySelector('svg');
      const g = svg && svg.querySelector(':scope > g');
      if (!svg || !g) return;
      const NS = 'http://www.w3.org/2000/svg';
      const XLINK = 'http://www.w3.org/1999/xlink';
      const defs = document.createElementNS(NS, 'defs');
      const clipPath = document.createElementNS(NS, 'clipPath');
      clipPath.setAttribute('id', 'ldd-scope-clip');
      clipPath.setAttribute('clipPathUnits', 'userSpaceOnUse');
      let i = 0;
      clipSrc.eachLayer((lyr) => {
        const el = lyr.getElement && lyr.getElement();
        if (!el) return;
        const id = 'ldd-clip-src-' + (i++);
        el.setAttribute('id', id);
        const use = document.createElementNS(NS, 'use');
        use.setAttribute('href', '#' + id);
        use.setAttributeNS(XLINK, 'xlink:href', '#' + id);
        use.setAttribute('clip-rule', 'evenodd');
        clipPath.appendChild(use);
      });
      defs.appendChild(clipPath);
      svg.insertBefore(defs, svg.firstChild);
      g.setAttribute('clip-path', 'url(#ldd-scope-clip)');
    }

    function popupHtml(key, r) {
      const dest = encodeURIComponent(r.lat + ',' + r.lng);
      const val = (v) => (v == null || v === '' ? '-' : esc(v));
      const latTxt = Number.isFinite(r.lat) ? r.lat.toFixed(5) : r.lat;
      const lngTxt = Number.isFinite(r.lng) ? r.lng.toFixed(5) : r.lng;
      const nav = '<a class="popup-nav-btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + dest + '">นำทางด้วย Google Maps</a>';
      if (key === 'dams') {
        return '<div class="ldd-popup"><b>ฝายชะลอน้ำ</b><br>'
          + '<b>ปี พ.ศ.:</b> ' + val(r.year) + '<br>'
          + '<b>โครงการ:</b> ' + val(r.project) + '<br>'
          + '<b>บ้าน:</b> ' + val(r.village) + ' ม.' + val(r.moo) + '<br>'
          + '<b>ที่ตั้ง:</b> ต.' + val(r.tambon) + ' อ.' + val(r.amphoe) + '<br>'
          + '<b>พิกัด:</b> ' + val(latTxt) + ', ' + val(lngTxt) + '<br>'
          + nav + '</div>';
      }
      return '<div class="ldd-popup"><b>บ่อจิ๋ว (สระน้ำในไร่นา)</b><br>'
        + '<b>ปี พ.ศ.:</b> ' + val(r.year) + '<br>'
        + '<b>ที่ตั้ง:</b> ม.' + val(r.moo) + ' ต.' + val(r.tambon) + ' อ.' + val(r.amphoe) + '<br>'
        + '<b>พิกัด:</b> ' + val(latTxt) + ', ' + val(lngTxt) + '<br>'
        + nav
        + '<div class="ldd-popup-src">ที่มา: กรมพัฒนาที่ดิน</div></div>';
    }

    const CFG = {
      dams: { cb: cbD, url: '/data/ldd/check-dams.json', pin: 'ldd-pin-dam', c1: '#65a30d', c2: '#3f6212', label: 'ฝายชะลอน้ำ' },
      ponds: { cb: cbP, url: '/data/ldd/farm-ponds.json', pin: 'ldd-pin-pond', c1: '#db2777', c2: '#9d174d', label: 'บ่อจิ๋ว' }
    };
    const POINT_KEYS = Object.keys(CFG);

    function wbStyle(f) {
      const code = f && f.properties && f.properties.t;
      const info = (code && WB_MAP[code]) || WB_DEFAULT;
      return { color: info.color, weight: 1, opacity: 0.9, fillColor: info.color, fillOpacity: 0.48 };
    }

    function wbTooltipHtml(f) {
      const p = (f && f.properties) || {};
      const info = (p.t && WB_MAP[p.t]) || WB_DEFAULT;
      if (p.n) return '<b>' + esc(p.n) + '</b><br>' + esc(info.label);
      return '<b>' + esc(info.label) + '</b>';
    }

    function makeWaterBodiesLayer(data) {
      const clipOpts = scoped && clipRenderer && scopeFc && scopeFc.features.length
        ? { pane: 'lddClipPane', renderer: clipRenderer }
        : null;
      return L.geoJSON(data, Object.assign({
        filter: (f) => wbSelected.has(f && f.properties && f.properties.t),
        style: wbStyle,
        onEachFeature: (f, lyr) => {
          lyr.bindTooltip(wbTooltipHtml(f), { className: 'ldd-wb-tip', sticky: true });
        }
      }, clipOpts));
    }

    function caStyle(f) {
      const g = f && f.properties && f.properties.g;
      const info = (g && CA_MAP[g]) || CA_DEFAULT;
      const gtype = f && f.geometry && f.geometry.type;
      if (gtype === 'LineString' || gtype === 'MultiLineString') {
        return { color: info.color, weight: 3, opacity: 0.95 };
      }
      return { color: info.color, weight: 1.5, opacity: 0.95, fillColor: info.color, fillOpacity: 0.35 };
    }

    function caPopupHtml(f) {
      const pr = (f && f.properties) || {};
      const info = (pr.g && CA_MAP[pr.g]) || CA_DEFAULT;
      const parts = ['<b>' + esc(info.label) + '</b>'];
      if (pr.p) parts.push('<b>โครงการ:</b> ' + esc(pr.p));
      if (pr.s) parts.push('<b>พื้นที่:</b> ' + esc(pr.s));
      if (pr.w) parts.push('<b>ลักษณะงาน:</b> ' + esc(pr.w));
      if (pr.y != null && pr.y !== '') parts.push('<b>ปี พ.ศ.:</b> ' + esc(pr.y));
      const loc = [];
      if (pr.v) loc.push('บ้าน' + esc(pr.v));
      if (pr.tb) loc.push('ต.' + esc(pr.tb));
      if (pr.a) loc.push('อ.' + esc(pr.a));
      if (loc.length) parts.push('<b>ที่ตั้ง:</b> ' + loc.join(' '));
      if (pr.r != null && pr.r !== '') parts.push('<b>ขนาด:</b> ' + esc(pr.r) + ' ไร่');
      return '<div class="ldd-popup">' + parts.join('<br>') + '<div class="ldd-popup-src">ที่มา: กรมพัฒนาที่ดิน</div></div>';
    }

    function makeConservationLayer(data) {
      const clipOpts = scoped && clipRenderer && scopeFc && scopeFc.features.length
        ? { pane: 'lddClipPane', renderer: clipRenderer }
        : null;
      return L.geoJSON(data, Object.assign({
        filter: (f) => caSelected.has(f && f.properties && f.properties.g),
        style: caStyle,
        onEachFeature: (f, lyr) => {
          lyr.bindPopup(caPopupHtml(f), { className: 'ldd-ca-popup-wrap', maxWidth: 280 });
        }
      }, clipOpts));
    }

    function makeLayer(key, data) {
      const cfg = CFG[key];
      let rows = expandRows(data).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
      if (scoped && scopeFc && scopeFc.features.length) {
        rows = rows.filter((r) => NL.featureAt({ lat: r.lat, lng: r.lng }, scopeFc));
      }
      if (tbFilter !== null) {
        rows = (!tbFilter.length || !tbFc || !tbFc.features.length)
          ? []
          : rows.filter((r) => NL.featureAt({ lat: r.lat, lng: r.lng }, tbFc));
      }
      const group = L.markerClusterGroup({
        iconCreateFunction: global.WaterClusterIcon(cfg.c1, cfg.c2),
        showCoverageOnHover: false,
        chunkedLoading: true
      });
      const pinHtml = '<div class="' + cfg.pin + '"></div>';
      const markers = rows.map((r) => {
        const m = L.marker([r.lat, r.lng], {
          icon: L.divIcon({ className: '', html: pinHtml, iconSize: [12, 12], iconAnchor: [6, 6] })
        });
        global.WaterMapPopup.bind(m, map, () => popupHtml(key, r), { maxWidth: 280 });
        return m;
      });
      counts[key] = markers.length;
      if (typeof group.addLayers === 'function') group.addLayers(markers);
      else markers.forEach((m) => group.addLayer(m));
      return group;
    }

    async function toggle(key) {
      const cfg = CFG[key], cb = cfg.cb;
      if (!cb.checked) {
        if (layers[key]) map.removeLayer(layers[key]);
        emitCount(key, null);
        refreshNote();
        return;
      }
      try {
        const needBounds = scoped || tbFilter !== null;
        const jobs = [load(key, cfg.url)];
        if (needBounds) jobs.push(load('bounds', BOUNDS_URL));
        const res = await Promise.all(jobs);
        if (!cb.checked) return;
        if (scoped && res[1]) buildScope(res[1]);
        if (tbFilter !== null && res[1]) {
          tbFc = { type: 'FeatureCollection', features: tambonFeaturesFor(tbFilter, res[1]) };
        }
        if (!layers[key]) layers[key] = makeLayer(key, res[0]);
        if (!map.hasLayer(layers[key])) layers[key].addTo(map);
        emitCount(key, counts[key]);
        refreshNote();
      } catch (e) {
        console.warn('ldd layer load failed', e);
        cb.checked = false;
        emitCount(key, null);
        setNote(ERR_TEXT, true);
      }
    }

    function syncWbLegend() {
      if (!wbLegend) return;
      if (!cbW || !cbW.checked || wbSelected.size === 0) {
        wbLegend.hidden = true;
        return;
      }
      buildLegend(wbLegend, 'พื้นที่แหล่งน้ำ', WB_TYPES, wbSelected);
      wbLegend.hidden = false;
    }

    function syncCaLegend() {
      if (!caLegend) return;
      if (!cbC || !cbC.checked || caSelected.size === 0) {
        caLegend.hidden = true;
        return;
      }
      buildLegend(caLegend, 'พื้นที่โครงการ ปี 50–69', CA_GROUPS, caSelected);
      caLegend.hidden = false;
    }

    function rebuildWaterBodies() {
      syncWbLegend();
      if (!cbW || !cbW.checked || !wbData) return;
      if (layers.waterBodies && map.hasLayer(layers.waterBodies)) map.removeLayer(layers.waterBodies);
      layers.waterBodies = makeWaterBodiesLayer(wbData);
      layers.waterBodies.addTo(map);
      if (scoped) ensureClip();
      updateOutline();
    }

    function rebuildConservation() {
      syncCaLegend();
      if (!cbC || !cbC.checked || !caData) return;
      if (layers.conservation && map.hasLayer(layers.conservation)) map.removeLayer(layers.conservation);
      layers.conservation = makeConservationLayer(caData);
      layers.conservation.addTo(map);
      if (scoped) ensureClip();
      updateOutline();
    }

    async function toggleWaterBodies() {
      if (!cbW) return;
      if (!cbW.checked) {
        if (layers.waterBodies) map.removeLayer(layers.waterBodies);
        if (wbSub) wbSub.hidden = true;
        syncWbLegend();
        updateOutline();
        refreshNote();
        return;
      }
      try {
        const jobs = [load('waterBodies', WB_URL)];
        if (scoped) jobs.push(load('bounds', BOUNDS_URL));
        const res = await Promise.all(jobs);
        if (!cbW.checked) return;
        wbData = res[0];
        if (scoped && res[1]) buildScope(res[1]);
        if (wbSub) wbSub.hidden = false;
        rebuildWaterBodies();
        refreshNote();
      } catch (e) {
        console.warn('ldd water-bodies load failed', e);
        cbW.checked = false;
        if (wbSub) wbSub.hidden = true;
        syncWbLegend();
        updateOutline();
        setNote(ERR_TEXT, true);
      }
    }

    async function toggleConservation() {
      if (!cbC) return;
      if (!cbC.checked) {
        if (layers.conservation) map.removeLayer(layers.conservation);
        if (caSub) caSub.hidden = true;
        syncCaLegend();
        updateOutline();
        refreshNote();
        return;
      }
      try {
        const jobs = [load('conservation', CA_URL)];
        if (scoped) jobs.push(load('bounds', BOUNDS_URL));
        const res = await Promise.all(jobs);
        if (!cbC.checked) return;
        caData = res[0];
        if (scoped && res[1]) buildScope(res[1]);
        if (caSub) caSub.hidden = false;
        rebuildConservation();
        refreshNote();
      } catch (e) {
        console.warn('ldd conservation load failed', e);
        cbC.checked = false;
        if (caSub) caSub.hidden = true;
        syncCaLegend();
        updateOutline();
        setNote(ERR_TEXT, true);
      }
    }

    const wbCbs = populateSubList(wbTypeList, WB_TYPES, 'ldd-wb-type-cb', wbSelected, rebuildWaterBodies);
    const caCbs = populateSubList(caGroupList, CA_GROUPS, 'ldd-ca-group-cb', caSelected, rebuildConservation);
    if (wbAllBtn) wbAllBtn.addEventListener('click', () => {
      wbCbs.forEach((cb) => { cb.checked = true; wbSelected.add(cb.value); });
      rebuildWaterBodies();
    });
    if (wbNoneBtn) wbNoneBtn.addEventListener('click', () => {
      wbCbs.forEach((cb) => { cb.checked = false; });
      wbSelected.clear();
      rebuildWaterBodies();
    });
    if (caAllBtn) caAllBtn.addEventListener('click', () => {
      caCbs.forEach((cb) => { cb.checked = true; caSelected.add(cb.value); });
      rebuildConservation();
    });
    if (caNoneBtn) caNoneBtn.addEventListener('click', () => {
      caCbs.forEach((cb) => { cb.checked = false; });
      caSelected.clear();
      rebuildConservation();
    });

    global.addEventListener('map-tambons-change', (e) => {
      const next = e && e.detail && Array.isArray(e.detail.tambons) ? e.detail.tambons.slice() : null;
      tbFilter = next;
      tbFc = null;
      POINT_KEYS.forEach((key) => {
        if (layers[key]) {
          if (map.hasLayer(layers[key])) map.removeLayer(layers[key]);
          layers[key] = null;
        }
        if (CFG[key].cb.checked) toggle(key);
      });
    });

    POINT_KEYS.forEach((key) => CFG[key].cb.addEventListener('change', () => { toggle(key); }));
    if (cbW) cbW.addEventListener('change', () => { toggleWaterBodies(); });
    if (cbC) cbC.addEventListener('change', () => { toggleConservation(); });
    refreshNote();
  }

  global.LddLayers = { init };
})(window);
