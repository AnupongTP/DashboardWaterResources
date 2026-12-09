/* Shared Leaflet "my location" control (◎) — stacked directly below fullscreen (⛶). */
(function (global) {
  'use strict';

  const ERROR_TEXT = 'ไม่สามารถระบุตำแหน่งได้ กรุณาอนุญาตการเข้าถึงตำแหน่ง';
  const STYLE_ID = 'map-locate-styles';

  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.map-locate-ctrl a{font-size:16px;font-weight:700;color:#5b3fd6;display:flex;align-items:center;justify-content:center;text-decoration:none;}',
      '.map-locate-ctrl a:hover{color:#fff;background:#5b3fd6;}',
      '.map-locate-ctrl a:focus-visible{outline:3px solid #7c5cf0;outline-offset:2px;}',
      '@keyframes mapLocatePulse{0%,100%{transform:scale(1);opacity:1;}50%{transform:scale(1.18);opacity:.6;}}',
      '.map-locate-ctrl a.is-loading{color:#5b3fd6;background:#f5f3ff;pointer-events:none;}',
      '.map-locate-ctrl a.is-loading .map-locate-glyph{display:inline-block;animation:mapLocatePulse .9s ease-in-out infinite;}',
      '.map-locate-marker{background:transparent;border:none;}',
      '.map-locate-dot{width:16px;height:16px;border-radius:50%;background:#5b3fd6;border:3px solid #fff;box-shadow:0 2px 8px rgba(91,63,214,.45);box-sizing:border-box;}',
      '.map-locate-toast{position:absolute;bottom:16px;left:50%;transform:translateX(-50%);z-index:1000;background:#1c1b4b;color:#fff;font-family:\'Sarabun\',sans-serif;font-size:12.5px;font-weight:600;padding:8px 14px;border-radius:10px;box-shadow:0 6px 20px rgba(28,27,75,.28);max-width:calc(100% - 24px);text-align:center;pointer-events:none;}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function add(map) {
    if (!map || typeof L === 'undefined') return null;
    injectStyles();

    let loading = false;
    let marker = null;
    let circle = null;
    let toastEl = null;
    let toastTimer = null;

    function showToast(msg) {
      const container = map.getContainer();
      if (!container) return;
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      if (!toastEl || toastEl.parentNode !== container) {
        toastEl = document.createElement('div');
        toastEl.className = 'map-locate-toast';
        toastEl.setAttribute('role', 'status');
        toastEl.setAttribute('aria-live', 'polite');
        container.appendChild(toastEl);
      }
      toastEl.textContent = msg;
      toastTimer = setTimeout(() => {
        if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
        toastEl = null;
        toastTimer = null;
      }, 4000);
    }

    const ctrl = L.control({ position: 'topleft' });
    ctrl.onAdd = function () {
      const div = L.DomUtil.create('div', 'leaflet-bar leaflet-control map-locate-ctrl');
      const link = L.DomUtil.create('a', '', div);
      link.href = '#';
      link.title = 'ตำแหน่งของฉัน';
      link.setAttribute('role', 'button');
      link.setAttribute('aria-label', 'ตำแหน่งของฉัน');

      const glyph = document.createElement('span');
      glyph.className = 'map-locate-glyph';
      glyph.setAttribute('aria-hidden', 'true');
      glyph.textContent = '◎';
      link.appendChild(glyph);

      L.DomEvent.disableClickPropagation(div);
      L.DomEvent.disableScrollPropagation(div);

      function setLoading(on) {
        loading = !!on;
        link.classList.toggle('is-loading', loading);
        link.setAttribute('aria-busy', loading ? 'true' : 'false');
        link.setAttribute('aria-disabled', loading ? 'true' : 'false');
      }

      L.DomEvent.on(link, 'click', function (e) {
        L.DomEvent.preventDefault(e);
        if (loading) return;
        const geo = typeof navigator !== 'undefined' && navigator.geolocation;
        if (!geo || typeof geo.getCurrentPosition !== 'function') {
          showToast(ERROR_TEXT);
          return;
        }
        setLoading(true);
        geo.getCurrentPosition(
          function (pos) {
            setLoading(false);
            const coords = pos && pos.coords;
            const lat = Number(coords && coords.latitude);
            const lng = Number(coords && coords.longitude);
            const acc = Number(coords && coords.accuracy);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
              showToast(ERROR_TEXT);
              return;
            }
            if (circle && map.hasLayer(circle)) map.removeLayer(circle);
            if (marker && map.hasLayer(marker)) map.removeLayer(marker);
            if (Number.isFinite(acc) && acc > 0) {
              circle = L.circle([lat, lng], {
                radius: acc,
                color: '#7c5cf0',
                weight: 1.5,
                fillColor: '#7c5cf0',
                fillOpacity: 0.15,
                interactive: false
              }).addTo(map);
            } else {
              circle = null;
            }
            marker = L.marker([lat, lng], {
              icon: L.divIcon({
                className: 'map-locate-marker',
                html: '<div class="map-locate-dot"></div>',
                iconSize: [16, 16],
                iconAnchor: [8, 8]
              }),
              interactive: false,
              keyboard: false,
              zIndexOffset: 900
            }).addTo(map);
            const targetZoom = Math.max(typeof map.getZoom === 'function' ? (map.getZoom() || 0) : 0, 15);
            map.flyTo([lat, lng], targetZoom, { duration: 0.8 });
          },
          function () {
            setLoading(false);
            showToast(ERROR_TEXT);
          },
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
        );
      });

      return div;
    };

    ctrl.addTo(map);
    return ctrl;
  }

  global.MapLocate = Object.freeze({ add });
})(window);
