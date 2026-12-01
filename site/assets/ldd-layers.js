/* Land Development Department (LDD) optional map layers: lazy-loaded on first checkbox toggle. */
(function (global) {
  'use strict';
  const BOUNDS_URL = '/data/groundwater/boundaries.geojson';
  const ERR_TEXT = 'โหลดข้อมูลกรมพัฒนาที่ดินไม่สำเร็จ';
  const PARTIAL_TEXT = 'ขอบเขตแสดงระดับตำบล (อปท. นี้ดูแลบางหมู่)';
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

  function init(map, options) {
    const opts = options || {};
    const cbD = $('lddLayerDams'), cbP = $('lddLayerPonds');
    const note = $('lddLayerNote');
    const NL = global.NearLogic;
    if (!map || !cbD || !cbP || typeof L === 'undefined' || !NL) return;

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

    const cache = { dams: null, ponds: null, bounds: null };
    const layers = { dams: null, ponds: null };
    const counts = { dams: 0, ponds: 0 };
    let scopeFc = null;
    let tbFilter = null;
    let tbFc = null;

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

    global.addEventListener('map-tambons-change', (e) => {
      const next = e && e.detail && Array.isArray(e.detail.tambons) ? e.detail.tambons.slice() : null;
      tbFilter = next;
      tbFc = null;
      Object.keys(CFG).forEach((key) => {
        if (layers[key]) {
          if (map.hasLayer(layers[key])) map.removeLayer(layers[key]);
          layers[key] = null;
        }
        if (CFG[key].cb.checked) toggle(key);
      });
    });

    Object.keys(CFG).forEach((key) => CFG[key].cb.addEventListener('change', () => { toggle(key); }));
    refreshNote();
  }

  global.LddLayers = { init };
})(window);
