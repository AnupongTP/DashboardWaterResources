/* Map header point-count aggregator: combines main #n-map count with active extra point layers. */
(function (global) {
  'use strict';
  const ORDER = ['wells', 'dams', 'ponds'];
  const BASE_LABEL = 'แหล่งน้ำ (ข้อมูลสำรวจ)';
  const $ = (id) => document.getElementById(id);

  function parseCount(text) {
    const m = /[\d,]+/.exec(String(text || ''));
    if (!m) return null;
    const n = Number(m[0].replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  function makeRow(label, count) {
    const row = document.createElement('div');
    row.className = 'mcp-row';
    const lbl = document.createElement('span');
    lbl.className = 'mcp-lbl';
    lbl.textContent = label;
    const val = document.createElement('span');
    val.className = 'mcp-val';
    val.textContent = Number(count).toLocaleString('th-TH');
    row.appendChild(lbl);
    row.appendChild(val);
    return row;
  }

  const extras = Object.create(null);
  let base = null;
  let pinned = false;

  const baseEl = $('n-map');
  const totalEl = $('n-map-total');
  const infoBtn = $('nMapInfo');
  const popEl = $('nMapPop');

  function activeKeys() {
    const known = ORDER.filter((k) => extras[k] && typeof extras[k].count === 'number');
    const rest = Object.keys(extras).filter((k) => ORDER.indexOf(k) === -1 && extras[k] && typeof extras[k].count === 'number').sort();
    return known.concat(rest);
  }

  function setOpen(open) {
    if (!popEl || !infoBtn) return;
    popEl.hidden = !open;
    infoBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function readBase() {
    base = baseEl ? parseCount(baseEl.textContent) : null;
  }

  function render() {
    if (!baseEl || !totalEl || !infoBtn || !popEl) return;
    const keys = activeKeys();
    if (!keys.length || base === null) {
      baseEl.classList.remove('is-replaced');
      totalEl.hidden = true;
      infoBtn.hidden = true;
      pinned = false;
      setOpen(false);
      return;
    }
    const extraSum = keys.reduce((acc, k) => acc + extras[k].count, 0);
    const total = base + extraSum;
    baseEl.classList.add('is-replaced');
    totalEl.textContent = '(' + total.toLocaleString('th-TH') + ' จุดที่มีพิกัด)';
    totalEl.hidden = false;
    infoBtn.hidden = false;

    const frag = document.createDocumentFragment();
    frag.appendChild(makeRow(BASE_LABEL, base));
    keys.forEach((k) => { frag.appendChild(makeRow(extras[k].label, extras[k].count)); });
    popEl.replaceChildren(frag);
  }

  if (baseEl) {
    readBase();
    if (typeof MutationObserver === 'function') {
      const obs = new MutationObserver(() => { readBase(); render(); });
      obs.observe(baseEl, { childList: true, characterData: true, subtree: true });
    }
  }

  global.addEventListener('map-extra-count', (e) => {
    const d = e && e.detail;
    if (!d || !d.key) return;
    if (typeof d.count === 'number' && Number.isFinite(d.count)) {
      extras[d.key] = { label: String(d.label || d.key), count: d.count };
    } else {
      delete extras[d.key];
    }
    render();
  });

  if (infoBtn && totalEl && popEl) {
    const showHover = () => { if (!infoBtn.hidden) setOpen(true); };
    const hideHover = () => { if (!pinned) setOpen(false); };
    infoBtn.addEventListener('mouseenter', showHover);
    infoBtn.addEventListener('focus', showHover);
    infoBtn.addEventListener('mouseleave', hideHover);
    infoBtn.addEventListener('blur', hideHover);
    totalEl.addEventListener('mouseenter', showHover);
    totalEl.addEventListener('mouseleave', hideHover);
    infoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (infoBtn.hidden) return;
      pinned = !pinned;
      setOpen(pinned);
    });
    document.addEventListener('click', (e) => {
      if (!popEl.hidden && !popEl.contains(e.target) && e.target !== infoBtn) {
        pinned = false;
        setOpen(false);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !popEl.hidden) {
        pinned = false;
        setOpen(false);
      }
    });
  }

  render();

  global.MapPointCount = {
    snapshot() {
      const keys = activeKeys();
      const copy = {};
      let sum = 0;
      keys.forEach((k) => {
        copy[k] = { label: extras[k].label, count: extras[k].count };
        sum += extras[k].count;
      });
      return { base, extras: copy, total: (base == null ? 0 : base) + sum };
    }
  };
})(window);
