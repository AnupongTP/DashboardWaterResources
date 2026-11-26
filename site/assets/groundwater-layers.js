/* Groundwater optional map layers: lazy-loaded on first checkbox toggle. */
(function (global) {
  'use strict';
  const BASE = '/data/groundwater/';
  const OUTER = [[17, 98.5], [17, 101.5], [21, 101.5], [21, 98.5]];
  const ERR_TEXT = 'โหลดข้อมูลชั้นน้ำบาดาลไม่สำเร็จ';
  const PARTIAL_TEXT = 'ขอบเขตแสดงระดับตำบล (อปท. นี้ดูแลบางหมู่)';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);

  function getJson(name) {
    return fetch(BASE + name, { cache: 'force-cache' }).then((r) => {
      if (!r.ok) throw new Error(name + ' ' + r.status);
      return r.json();
    });
  }

  function init(map, options) {
    const opts = options || {};
    const cbG = $('gwLayerGwav'), cbH = $('gwLayerHydro'), cbW = $('gwLayerWells');
    const note = $('gwLayerNote'), legend = $('gwGwavLegend');
    if (!map || !cbG || !cbH || !cbW || typeof L === 'undefined') return;
    // คำอธิบายสี GWAV: ย้ายจากแผงชั้นข้อมูลไปเป็นกล่องเล็กมุมซ้ายล่างของแผนที่ (แสดงเมื่อเปิดชั้น GWAV)
    if (legend) {
      const legendCtl = L.control({ position: 'bottomleft' });
      legendCtl.onAdd = () => {
        legend.classList.add('gw-gwav-legend--map');
        L.DomEvent.disableClickPropagation(legend);
        L.DomEvent.disableScrollPropagation(legend);
        return legend;
      };
      legendCtl.addTo(map);
    }
    const NL = global.NearLogic;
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

    const cache = { gwav: null, hydro: null, bounds: null, wells: null };
    const layers = { gwav: null, hydro: null, wells: null };
    let scopeFc = null, mask = null, outline = null;

    function setNote(text, isError) {
      if (!note) return;
      note.textContent = text || '';
      note.classList.toggle('is-error', !!isError);
    }
    function refreshNote() {
      if (scoped && partial) setNote(PARTIAL_TEXT, false);
      else setNote('', false);
    }
    function load(key, file) {
      if (!cache[key]) cache[key] = getJson(file).catch((e) => { cache[key] = null; throw e; });
      return cache[key];
    }

    function tambonFeatures(bounds) {
      const feats = (bounds && bounds.features) || [];
      const out = [];
      tambons.forEach((t) => {
        const name = String(t).trim();
        let hit;
        if (name === 'เทศบาลเมือง') {
          hit = feats.filter((f) => f.properties && f.properties.level === 'tambon' && f.properties.name_th === 'ต.เวียง' && f.properties.amphoe_th === 'อ.เมืองพะเยา');
        } else {
          const want = name.replace(/^ต\./, '');
          hit = feats.filter((f) => f.properties && f.properties.level === 'tambon' && String(f.properties.name_th || '').replace(/^ต\./, '') === want);
        }
        if (!hit.length) console.warn('groundwater: tambon boundary not found', name);
        hit.forEach((f) => out.push(f));
      });
      return out;
    }
    function outerRings(f) {
      const g = f.geometry || {};
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      return polys.filter((p) => p && p[0]).map((p) => p[0].map((c) => [c[1], c[0]]));
    }
    function buildScope(bounds) {
      if (!scoped || scopeFc) return;
      scopeFc = { type: 'FeatureCollection', features: tambonFeatures(bounds) };
    }
    function updateMask() {
      const any = cbG.checked || cbH.checked || cbW.checked;
      if (!any || !scopeFc || !scopeFc.features.length) {
        if (mask) { map.removeLayer(mask); mask = null; }
        if (outline) { map.removeLayer(outline); outline = null; }
        return;
      }
      if (!mask) {
        const holes = [];
        scopeFc.features.forEach((f) => outerRings(f).forEach((r) => holes.push(r)));
        mask = L.polygon([OUTER].concat(holes), { color: '#1c1b4b', stroke: false, fillColor: '#1c1b4b', fillOpacity: 0.45, interactive: false, className: 'gw-scope-mask' }).addTo(map);
        outline = L.geoJSON(scopeFc, { style: () => ({ color: '#fde047', weight: 2.5, fill: false, interactive: false, className: 'gw-scope-outline' }), interactive: false }).addTo(map);
      }
    }

    function wellHtml(w) {
      const dest = encodeURIComponent(w.lat + ',' + w.lng);
      const val = (v) => (v == null || v === '' ? '-' : esc(v));
      return '<div class="gw-well-popup"><b>รหัสบ่อ:</b> ' + val(w.code) + '<br>'
        + '<b>ประเภท:</b> ' + val(w.type) + '<br>'
        + '<b>ม./ต.:</b> ' + (w.moo != null && w.moo !== '' ? 'ม.' + esc(w.moo) + ' ' : '') + val(w.tambon) + '<br>'
        + '<b>บ่อลึก:</b> ' + val(w.depth_drill) + ' ม.<br>'
        + '<b>สูบน้ำได้:</b> ' + val(w.yield) + ' ลบ.ม./ชม.<br>'
        + '<b>เจอน้ำที่ความลึก:</b> ' + val(w.static) + ' ม. (ตอนยังไม่สูบ)<br>'
        + '<a class="popup-nav-btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + dest + '">นำทางด้วย Google Maps</a></div>';
    }

    function makeLayer(key, data) {
      if (key === 'gwav') {
        return L.geoJSON(data, { style: (f) => NL.gwavStyle(f.properties && (f.properties.code || f.properties.gwav)) });
      }
      if (key === 'hydro') {
        return L.geoJSON(data, {
          style: () => ({ color: '#0d9488', weight: 1, fillOpacity: 0.15 }),
          onEachFeature: (f, lyr) => lyr.bindTooltip(esc((f.properties && f.properties.name_th) || ''))
        });
      }
      let wells = NL.expandWells(data).filter((w) => w.coord_ok === true && Number.isFinite(w.lat) && Number.isFinite(w.lng));
      if (scoped && scopeFc) wells = wells.filter((w) => NL.featureAt({ lat: w.lat, lng: w.lng }, scopeFc));
      const group = L.markerClusterGroup({ iconCreateFunction: global.WaterClusterIcon('#d9480f', '#9a3412'), showCoverageOnHover: false });
      const markers = wells.map((w) => {
        const m = L.marker([w.lat, w.lng], { icon: L.divIcon({ className: '', html: '<div class="gw-well-pin"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }) });
        global.WaterMapPopup.bind(m, map, () => wellHtml(w), { maxWidth: 280 });
        return m;
      });
      if (typeof group.addLayers === 'function') group.addLayers(markers); else markers.forEach((m) => group.addLayer(m));
      return group;
    }

    const CFG = {
      gwav: { cb: cbG, file: 'gwav.geojson' },
      hydro: { cb: cbH, file: 'hydrounit.geojson' },
      wells: { cb: cbW, file: 'wells.json' }
    };

    async function toggle(key) {
      const cfg = CFG[key], cb = cfg.cb;
      if (key === 'gwav' && legend) legend.hidden = !cb.checked;
      if (!cb.checked) {
        if (layers[key]) map.removeLayer(layers[key]);
        updateMask();
        refreshNote();
        return;
      }
      try {
        const jobs = [load(key, cfg.file)];
        if (scoped) jobs.push(load('bounds', 'boundaries.geojson'));
        const res = await Promise.all(jobs);
        if (!cb.checked) return;
        if (scoped) buildScope(res[1]);
        if (!layers[key]) layers[key] = makeLayer(key, res[0]);
        if (!map.hasLayer(layers[key])) layers[key].addTo(map);
        if (key !== 'wells' && layers[key].bringToBack) layers[key].bringToBack();
        updateMask();
        refreshNote();
      } catch (e) {
        console.warn('groundwater layer load failed', e);
        cb.checked = false;
        if (key === 'gwav' && legend) legend.hidden = true;
        updateMask();
        setNote(ERR_TEXT, true);
      }
    }

    Object.keys(CFG).forEach((key) => CFG[key].cb.addEventListener('change', () => { toggle(key); }));
    refreshNote();
  }

  global.GroundwaterLayers = { init };
})(window);