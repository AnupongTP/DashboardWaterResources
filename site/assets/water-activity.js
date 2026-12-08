/* Water Data Activity UI widget — consumes caller-injected loadActivity without direct network fetches. */
(function (global) {
  'use strict';

  const PERIOD_LABELS = { day: 'วัน', week: 'สัปดาห์', month: 'เดือน', year: 'ปี' };
  const KIND_LABELS = { create: 'เก็บใหม่', update: 'แก้ไข', delete: 'ลบ' };
  const FIELD_LABELS_TH = Object.freeze({
    type: 'ประเภทแหล่งน้ำ',
    tambon: 'ตำบล',
    moo: 'หมู่ที่',
    village: 'หมู่บ้าน',
    name: 'ชื่อแหล่งน้ำ',
    problem: 'สภาพปัญหา',
    structureStatus: 'สถานะโครงสร้าง',
    localAuthority: 'อปท. รับผิดชอบ',
    status: 'สถานะตรวจรับ',
    width: 'ความกว้าง (ม.)',
    length: 'ความยาว (ม.)',
    depth: 'ความลึก (ม.)',
    depthnet: 'ความลึกน้ำคงเหลือ (ม.)',
    volume: 'ปริมาตร (ลบ.ม.)',
    lat: 'ละติจูด',
    lng: 'ลองจิจูด',
    owner: 'หน่วยงาน/ผู้ดูแล',
    phone: 'ข้อมูลติดต่อ',
    imglink: 'ลิงก์ภาพถ่าย',
    note: 'หมายเหตุ',
  });

  function resolveFieldLabel(fieldKey, data) {
    if (!fieldKey) return '';
    const byField = data && Array.isArray(data.byField) ? data.byField : [];
    const hit = byField.find((f) => f && f.field === fieldKey && f.label);
    if (hit) return hit.label;
    return FIELD_LABELS_TH[fieldKey] || fieldKey;
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function fmtN(n) {
    return n == null ? '-' : Number(n).toLocaleString('th-TH');
  }

  function bkkTodayStr(nowFn) {
    const raw = typeof nowFn === 'function' ? nowFn() : new Date();
    const ms = (raw instanceof Date ? raw.getTime() : Number(raw)) + 7 * 3600 * 1000;
    const d = new Date(ms);
    const pad = (x) => String(x).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }

  function shiftAnchor(anchorStr, period, dir) {
    const parts = String(anchorStr || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some((x) => !Number.isFinite(x))) return anchorStr;
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    if (period === 'day') d.setUTCDate(d.getUTCDate() + dir);
    else if (period === 'week') d.setUTCDate(d.getUTCDate() + dir * 7);
    else if (period === 'month') {
      const m = parts[1] - 1 + dir;
      const target = new Date(Date.UTC(parts[0], m, 1));
      const maxDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
      return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(parts[2], maxDay)).padStart(2, '0')}`;
    } else {
      const targetY = parts[0] + dir;
      const maxDay = new Date(Date.UTC(targetY, parts[1], 0)).getUTCDate();
      return `${targetY}-${String(parts[1]).padStart(2, '0')}-${String(Math.min(parts[2], maxDay)).padStart(2, '0')}`;
    }
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function formatBkkDateTime(iso) {
    if (!iso) return '-';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return String(iso);
    const d = new Date(ms + 7 * 3600 * 1000);
    const pad = (x) => String(x).padStart(2, '0');
    return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear() + 543} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }

  function formatAreaShort(area) {
    if (!area || (!area.tambon && !area.localAuthority)) return 'ไม่ระบุพื้นที่';
    const parts = [];
    if (area.tambon) parts.push('ต.' + area.tambon);
    if (area.moo != null && area.moo !== '') parts.push('ม.' + area.moo);
    if (area.localAuthority) parts.push(area.localAuthority);
    return parts.join(' ');
  }

  function formatDelta(kpiObj, period) {
    if (!kpiObj || kpiObj.complete === false || kpiObj.delta === null || kpiObj.delta === undefined) {
      return '';
    }
    const pLbl = PERIOD_LABELS[period] || 'ช่วง';
    const d = Number(kpiObj.delta);
    if (d > 0) return `เพิ่มขึ้น +${fmtN(d)} จาก${pLbl}ก่อน`;
    if (d < 0) return `ลดลง ${fmtN(Math.abs(d))} จาก${pLbl}ก่อน`;
    return `เท่ากับ${pLbl}ก่อน`;
  }

  /**
   * Mount interactive Water Data Activity view inside `root`.
   * Calls injected `loadActivity(params)` and renders accessible charts/tables without direct fetches.
   */
  function mountWaterActivity(root, opts = {}) {
    if (!root) throw new Error('mountWaterActivity requires root element');
    const loadActivity = opts.loadActivity;
    if (typeof loadActivity !== 'function') throw new Error('mountWaterActivity requires loadActivity function');

    const nowFn = opts.now || (() => new Date());
    const initAnchor = typeof opts.initialAnchor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(opts.initialAnchor)
      ? opts.initialAnchor
      : bkkTodayStr(nowFn);
    const state = {
      scope: opts.scope || 'province',
      slug: opts.slug || '',
      period: 'month',
      anchor: initAnchor,
      district: '',
      authority: '',
      tambon: '',
      moo: '',
      waterType: '',
      kind: '',
      bucket: '',
      field: '',
      cursor: '0',
      breakdownMode: 'area',
      expandedIds: new Set(),
      loading: true,
      error: null,
      data: null,
    };

    let reqSeq = 0;
    let trendChart = null;
    let destroyed = false;

    const wrap = document.createElement('div');
    wrap.className = 'wa-root';
    root.replaceChildren(wrap);

    function getCanonicalAuthTambons(d) {
      if (state.scope !== 'authority') return [];
      const list = Array.isArray(opts.authorityTambons) && opts.authorityTambons.length
        ? opts.authorityTambons
        : (d && d.filters && Array.isArray(d.filters.tambons) ? d.filters.tambons : []);
      return list.slice().sort((a, b) => String(a).localeCompare(String(b), 'th'));
    }

    function buildQueryParams() {
      const p = {
        scope: state.scope,
        slug: state.slug,
        period: state.period,
        anchor: state.anchor,
        cursor: state.cursor,
        eventView: opts.eventView === 'flat' ? 'flat' : 'grouped',
      };
      if (state.district) p.district = state.district;
      if (state.authority) p.authority = state.authority;
      if (state.tambon) p.tambon = state.tambon;
      if (state.moo) p.moo = state.moo;
      if (state.waterType) p.waterType = state.waterType;
      if (state.kind) p.kind = state.kind;
      if (state.bucket) p.bucket = state.bucket;
      if (state.field) p.field = state.field;
      return p;
    }

    async function fetchAndRender() {
      if (destroyed) return;
      const mySeq = ++reqSeq;
      state.loading = true;
      state.error = null;
      render();
      try {
        const res = await loadActivity(buildQueryParams());
        if (destroyed || mySeq !== reqSeq) return; // Ignore stale out-of-order response
        state.loading = false;
        if (!res || res.error) {
          state.error = {
            status: (res && res.status) || 503,
            code: (res && res.code) || (typeof (res && res.error) === 'string' ? res.error : ''),
            message: (res && res.message) || 'โหลดข้อมูลความเคลื่อนไหวไม่สำเร็จ',
          };
        } else {
          state.data = res;
        }
      } catch (err) {
        if (destroyed || mySeq !== reqSeq) return;
        state.loading = false;
        const st = err && err.status ? err.status : 503;
        const code = err && err.code ? String(err.code) : (st === 400 ? 'invalid_scope' : 'fetch_failed');
        const msg = st === 400
          ? 'ไม่พบขอบเขตพื้นที่ที่ระบุ'
          : 'ไม่สามารถเชื่อมต่อเพื่อโหลดข้อมูลความเคลื่อนไหวได้ กรุณาลองใหม่อีกครั้ง';
        state.error = { status: st, code, message: msg };
      }
      render();
    }

    function destroyChart() {
      if (trendChart && typeof trendChart.destroy === 'function') {
        try { trendChart.destroy(); } catch (_) { /* ignore */ }
      }
      trendChart = null;
    }

    function renderTrendChart() {
      destroyChart();
      const canvas = wrap.querySelector('#waTrendCanvas');
      const d = state.data;
      if (!canvas || !d || !Array.isArray(d.trend) || typeof global.Chart !== 'function') return;
      const labels = d.trend.map((b) => b.bucket);
      const cData = d.trend.map((b) => b.created || 0);
      const uData = d.trend.map((b) => b.updated || 0);
      const dData = d.trend.map((b) => b.deleted || 0);
      trendChart = new global.Chart(canvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'เก็บใหม่', data: cData, backgroundColor: '#166534' },
            { label: 'แก้ไข', data: uData, backgroundColor: '#1d4ed8' },
            { label: 'ลบ', data: dData, backgroundColor: '#be123c' },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
          },
          onClick(_evt, els) {
            if (els && els.length) {
              const bKey = labels[els[0].index];
              if (bKey) {
                state.bucket = state.bucket === bKey ? '' : bKey;
                state.cursor = '0';
                fetchAndRender();
              }
            }
          },
          scales: {
            x: { stacked: true },
            y: { stacked: true, beginAtZero: true },
          },
        },
      });
    }

    function renderFilterSelect(id, label, val, items) {
      const optsHtml = ['<option value="">ทั้งหมด</option>'].concat(
        (items || []).map((v) => `<option value="${esc(v)}"${v === val ? ' selected' : ''}>${esc(v)}</option>`),
      ).join('');
      return `<div class="wa-field"><label for="${id}">${esc(label)}</label><select id="${id}">${optsHtml}</select></div>`;
    }

    function renderMooSelect(val, moos, disabled) {
      const normalized = [];
      const seen = new Set();
      (Array.isArray(moos) ? moos : []).forEach((m) => {
        const str = m == null ? '' : String(m).trim();
        if (!str || seen.has(str)) return;
        seen.add(str);
        normalized.push(str);
      });
      if (val && !seen.has(val) && /^\d+$/.test(val)) {
        seen.add(val);
        normalized.push(val);
        normalized.sort((a, b) => Number(a) - Number(b));
      }
      const curVal = disabled ? '' : val;
      const optsHtml = [`<option value=""${curVal === '' ? ' selected' : ''}>ทุกหมู่</option>`].concat(
        normalized.map((v) => `<option value="${esc(v)}"${v === curVal ? ' selected' : ''}>หมู่ ${esc(v)}</option>`),
      ).join('');
      return `<div class="wa-field"><label for="waMoo">หมู่ที่</label><select id="waMoo"${disabled ? ' disabled' : ''}>${optsHtml}</select></div>`;
    }

    function renderStatusHtml() {
      if (state.loading) {
        return `<div class="wa-status is-loading" role="status" aria-live="polite" data-status="loading"><span>⏳ กำลังโหลดความเคลื่อนไหวข้อมูล…</span></div>`;
      }
      if (state.error) {
        return `<div class="wa-status is-error" role="status" aria-live="polite" data-status="error" data-error-code="${esc(state.error.code || '')}"><span>⚠️ ${esc(state.error.message)}</span>${state.error.status >= 500 ? '<button type="button" class="wa-btn-primary" data-wa-retry>ลองใหม่</button>' : ''}</div>`;
      }
      const d = state.data;
      if (!d) return '';
      const sm = d.summaryMode;
      if (sm && sm.offlineSummary) {
        const rangeLbl = `${esc(sm.coveredFromDate || '-')} ถึงก่อน ${esc(sm.coveredToDateExclusive || '-')}`;
        if (sm.coverageStatus === 'unsupported-scope') {
          return `<div class="wa-status is-warn" role="status" aria-live="polite" data-status="unsupported-scope"><span>⚠️ ${esc(sm.message || 'ยังไม่มีผลระดับ อปท.')}</span></div>`;
        }
        if (sm.coverageStatus === 'out-of-range') {
          return `<div class="wa-status is-warn" role="status" aria-live="polite" data-status="out-of-range"><span>ℹ️ ไม่มีข้อมูลในไฟล์สำหรับช่วงนี้ (${rangeLbl})</span></div>`;
        }
        if (sm.coverageStatus === 'partial') {
          return `<div class="wa-status is-warn" role="status" aria-live="polite" data-status="partial"><span>ℹ️ ข้อมูลในไฟล์ครอบคลุม ${rangeLbl}</span></div>`;
        }
        return `<div class="wa-status" role="status" aria-live="polite" data-status="ready" hidden></div>`;
      }
      const t = d.totals || {};
      const staleHtml = d.staleNotice
        ? `<div class="wa-status is-warn is-stale" role="status" aria-live="polite" data-status="stale"><span>⚠️ ${esc(d.staleNotice)}</span></div>`
        : '';
      const incomplete = t.created?.complete === false || t.updated?.complete === false || t.deleted?.complete === false || t.updatedSources?.complete === false;
      const totalAll = (t.created?.count || 0) + (t.updated?.count || 0) + (t.deleted?.count || 0) + (t.updated?.uncountedFieldChanges || 0);
      if (totalAll === 0 && (d.pending?.total || 0) === 0 && !incomplete) {
        return `${staleHtml}<div class="wa-status is-empty" role="status" aria-live="polite" data-status="empty"><span>✓ ตรวจสอบแล้ว ไม่พบรายการความเคลื่อนไหวและคำขอลบค้างในช่วงนี้</span></div>`;
      }
      return `${staleHtml}<div class="wa-status" role="status" aria-live="polite" data-status="ready" hidden></div>`;
    }

    function renderBreakdownBars(items, mode) {
      if (!items || !items.length) return '<div class="wa-empty">ไม่มีรายการในช่วงนี้</div>';
      const maxTotal = Math.max(...items.map((x) => x.total || 0), 1);
      return `<div class="wa-bar-list">${items.map((it) => {
        const wC = ((it.created || 0) / maxTotal * 100).toFixed(1);
        const wU = ((it.updated || 0) / maxTotal * 100).toFixed(1);
        const wD = ((it.deleted || 0) / maxTotal * 100).toFixed(1);
        const active = mode === 'type'
          ? state.waterType === it.label
          : (state.district === it.label.replace(/^อำเภอ/, '') || state.authority === it.label || state.tambon === it.label.replace(/^ต\./, ''));
        return `<button type="button" class="wa-bar-btn" data-wa-group="${esc(mode)}" data-wa-val="${esc(it.label)}" aria-pressed="${active ? 'true' : 'false'}">
          <span class="wa-bar-lbl" title="${esc(it.label)}">${esc(it.label)}</span>
          <span class="wa-bar-track" aria-hidden="true">
            <span class="wa-bar-seg-c" style="width:${wC}%"></span>
            <span class="wa-bar-seg-u" style="width:${wU}%"></span>
            <span class="wa-bar-seg-d" style="width:${wD}%"></span>
          </span>
          <span class="wa-bar-num">${fmtN(it.total)}</span>
        </button>`;
      }).join('')}</div>`;
    }

    function renderFieldBars(fields) {
      if (!fields || !fields.length) return '<div class="wa-empty">ยังไม่มีข้อมูลช่องที่ถูกแก้ไขในช่วงนี้</div>';
      const maxCount = Math.max(...fields.map((x) => x.count || 0), 1);
      return `<div class="wa-bar-list">${fields.map((f) => {
        const pct = (f.count / maxCount * 100).toFixed(1);
        const active = state.field === f.field;
        return `<button type="button" class="wa-bar-btn" data-wa-field="${esc(f.field)}" aria-pressed="${active ? 'true' : 'false'}">
          <span class="wa-bar-lbl" title="${esc(f.label)}">${esc(f.label)} (จำนวนช่อง)</span>
          <span class="wa-bar-track" aria-hidden="true"><span class="wa-bar-seg-u" style="width:${pct}%"></span></span>
          <span class="wa-bar-num">${fmtN(f.count)}</span>
        </button>`;
      }).join('')}</div>`;
    }

    function renderUpdateChangesList(ev) {
      const hasVal = (v) => v !== null && v !== undefined && (typeof v !== 'string' || v.trim() !== '');
      const fmtVal = (v) => (typeof v === 'string' ? v.trim() : String(v));
      const rows = (ev.changes || []).map((c) => {
        const fieldKey = String((c && c.field) || '').trim();
        const label = (c && c.label) || FIELD_LABELS_TH[fieldKey] || fieldKey || 'ข้อมูล';
        if (fieldKey.toLowerCase() === 'imglink' || label === 'ลิงก์ภาพถ่าย') {
          return '<li>แก้ไขรูปภาพ</li>';
        }
        if (c && c.redacted) {
          return `<li>แก้ไข${esc(label)}</li>`;
        }
        const hasOld = c && hasVal(c.oldValue);
        const hasNew = c && hasVal(c.newValue);
        if (hasOld && hasNew) {
          return `<li><strong>${esc(label)}:</strong> ${esc(fmtVal(c.oldValue))} → ${esc(fmtVal(c.newValue))}</li>`;
        }
        if (hasOld) {
          return `<li><strong>${esc(label)}:</strong> ค่าเดิม ${esc(fmtVal(c.oldValue))}</li>`;
        }
        if (hasNew) {
          return `<li><strong>${esc(label)}:</strong> ค่าใหม่ ${esc(fmtVal(c.newValue))}</li>`;
        }
        return `<li>แก้ไข${esc(label)}</li>`;
      }).join('');
      return rows ? `<ul style="margin:0;padding-left:18px;">${rows}</ul>` : '<span>ไม่มีรายละเอียดช่องที่เปลี่ยน</span>';
    }

    function renderEventDetails(ev) {
      if (ev.kind === 'delete') {
        const dr = ev.deleteReason || { kind: 'unspecified', label: 'ไม่ระบุเหตุผล' };
        const prefix = dr.kind === 'source' ? 'ที่มาการลบ' : 'เหตุผล';
        return `<div class="wa-detail-box"><strong>${prefix}:</strong> ${esc(dr.label)}</div>`;
      }
      if (ev.kind === 'update') {
        if (Array.isArray(ev.updates) && ev.updates.length > 1) {
          const itemsHtml = ev.updates.map((u, idx) => `<li class="wa-grouped-item">
            <div class="wa-grouped-time">${esc(formatBkkDateTime(u.occurredAt))} <span class="wa-grouped-seq">(#${idx + 1})</span></div>
            ${renderUpdateChangesList(u)}
          </li>`).join('');
          return `<div class="wa-detail-box wa-detail-grouped"><div class="wa-grouped-head">รวม ${fmtN(ev.updates.length)} รายการแก้ไข (ล่าสุดก่อน)</div><ol class="wa-grouped-updates">${itemsHtml}</ol></div>`;
        }
        return `<div class="wa-detail-box">${renderUpdateChangesList(ev)}</div>`;
      }
      return `<div class="wa-detail-box">บันทึกแหล่งน้ำใหม่เข้าระบบสำรวจ${ev.sourceInstanceKey ? '' : ' (รหัสอ้างอิงไม่ครบ)'}</div>`;
    }

    function render() {
      const d = state.data;
      const sm = d && d.summaryMode && d.summaryMode.offlineSummary ? d.summaryMode : null;
      if (sm) state.breakdownMode = 'area';
      const scopeName = (d && d.scope && d.scope.name) || opts.scopeName || 'ภาพรวม';
      const rangeText = d && d.range
        ? `${d.range.start.slice(0, 10)} ถึง ${d.range.end.slice(0, 10)}`
        : (sm ? `ไฟล์ครอบคลุม ${sm.coveredFromDate} ถึงก่อน ${sm.coveredToDateExclusive}` : '');
      const updatedText = sm
        ? `อัปเดตล่าสุด · ตรวจชีตวันที่ ${sm.checkedOn || '-'}`
        : (d && d.updatedAt ? `อัปเดตล่าสุด ${formatBkkDateTime(d.updatedAt)}` : '');
      const periodLabel = PERIOD_LABELS[state.period] ? `ช่วง${PERIOD_LABELS[state.period]}: ` : '';

      const fOpts = (d && d.filters) || { districts: [], authorities: [], tambons: [], moos: [], waterTypes: [] };
      const canonicalAuthTambons = getCanonicalAuthTambons(d);
      const isSingleTambonAuthority = state.scope === 'authority' && canonicalAuthTambons.length === 1;
      const isMultiTambonAuthority = state.scope === 'authority' && canonicalAuthTambons.length > 1;
      const showDistrict = state.scope === 'province' && fOpts.districts.length > 0;
      const showAuthority = !sm && state.scope !== 'authority' && fOpts.authorities.length > 0;
      const showTambon = !sm && !isSingleTambonAuthority && (state.scope !== 'authority' || isMultiTambonAuthority);
      const showMoo = !sm && (isSingleTambonAuthority || isMultiTambonAuthority);
      const tambonSelectItems = state.scope === 'authority' ? canonicalAuthTambons : (fOpts.tambons || []);

      const chips = [];
      if (!sm && state.kind) chips.push(`<button type="button" class="wa-chip" data-wa-clear="kind">กิจกรรม: ${esc(KIND_LABELS[state.kind] || state.kind)} ×</button>`);
      if (!sm && state.bucket) chips.push(`<button type="button" class="wa-chip" data-wa-clear="bucket">ช่วงย่อย: ${esc(state.bucket)} ×</button>`);
      if (!sm && state.field) chips.push(`<button type="button" class="wa-chip" data-wa-clear="field">ช่อง: ${esc(resolveFieldLabel(state.field, d))} ×</button>`);

      const totals = (d && d.totals) || {
        created: { count: 0, delta: null, complete: false },
        updated: { count: 0, delta: null, complete: false, uncountedFieldChanges: 0 },
        updatedSources: { count: 0, complete: false },
        deleted: { count: 0, delta: null, complete: false },
      };

      const noDataYet = !d && (state.loading || Boolean(state.error));
      const isNoDataScopeOrRange = Boolean(sm && (sm.coverageStatus === 'out-of-range' || sm.coverageStatus === 'unsupported-scope'));
      const isTextKpi = (v) => typeof v === 'string' && (v.endsWith('ช่อง') || v === '—');

      let createValText;
      let createMetaText;
      if (noDataYet) {
        createValText = state.loading ? '…' : '—';
        createMetaText = state.loading ? 'กำลังโหลดข้อมูล…' : 'โหลดข้อมูลไม่สำเร็จ';
      } else if (sm) {
        createValText = totals.created.count == null ? '—' : fmtN(totals.created.count);
        createMetaText = totals.created.count == null ? 'ไม่มีข้อมูลในไฟล์' : '';
      } else if (totals.created.count == null || (totals.created.complete === false && !totals.created.count)) {
        createValText = '—';
        createMetaText = '';
      } else {
        createValText = fmtN(totals.created.count);
        createMetaText = formatDelta(totals.created, state.period);
      }

      const deleteLabel = 'ลบ';
      let deleteValText;
      let deleteMetaText;
      if (noDataYet) {
        deleteValText = state.loading ? '…' : '—';
        deleteMetaText = state.loading ? 'กำลังโหลดข้อมูล…' : 'โหลดข้อมูลไม่สำเร็จ';
      } else if (sm) {
        deleteValText = totals.deleted.count == null ? '—' : fmtN(totals.deleted.count);
        deleteMetaText = totals.deleted.count == null ? 'ไม่มีข้อมูลในไฟล์' : '';
      } else if (totals.deleted.count == null || (totals.deleted.complete === false && !totals.deleted.count)) {
        deleteValText = '—';
        deleteMetaText = '';
      } else {
        deleteValText = fmtN(totals.deleted.count);
        deleteMetaText = formatDelta(totals.deleted, state.period);
      }

      let updateValText;
      let updateSubline;
      let updateMeta;
      if (noDataYet) {
        updateValText = state.loading ? '…' : '—';
        updateSubline = '';
        updateMeta = state.loading ? 'กำลังโหลดข้อมูล…' : 'โหลดข้อมูลไม่สำเร็จ';
      } else if (sm) {
        const fc = totals.updated.uncountedFieldChanges;
        updateValText = fc == null ? '—' : (Number(fc) > 0 ? `${fmtN(fc)} ช่อง` : '—');
        updateSubline = '';
        updateMeta = fc == null ? 'ไม่มีข้อมูลในไฟล์' : '';
      } else {
        const hasReliableUpdateCount = totals.updated.count != null && (totals.updated.complete !== false || totals.updated.count > 0);
        const fieldChanges = Number(totals.updated.uncountedFieldChanges || 0);
        updateValText = hasReliableUpdateCount
          ? `${fmtN(totals.updated.count)} ครั้ง`
          : (fieldChanges > 0 ? `${fmtN(fieldChanges)} ช่อง` : '—');
        updateSubline = (totals.updatedSources && totals.updatedSources.complete !== false && totals.updatedSources.count != null)
          ? `${fmtN(totals.updatedSources.count)} แหล่งน้ำ`
          : '';
        updateMeta = formatDelta(totals.updated, state.period);
      }

      const eventsInfo = (d && d.events) || { total: 0, pageSize: 20, cursor: '0', nextCursor: null, items: [] };
      const curOffset = Number(eventsInfo.cursor || 0);
      const hasCollapsedGroups = !sm && eventsInfo.eventTotal != null && Number(eventsInfo.eventTotal) !== Number(eventsInfo.total);
      const eventsHeadingSuffix = sm
        ? 'ยอดสรุป'
        : (hasCollapsedGroups
          ? `${fmtN(eventsInfo.total)} แถว จาก ${fmtN(eventsInfo.eventTotal)} รายการ`
          : `${fmtN(eventsInfo.total)} รายการ`);
      const eventsPagerText = hasCollapsedGroups
        ? `แสดงแถวที่ ${eventsInfo.items.length ? `${fmtN(curOffset + 1)}–${fmtN(curOffset + eventsInfo.items.length)}` : '0'} จาก ${fmtN(eventsInfo.total)} แถว (${fmtN(eventsInfo.eventTotal)} รายการ)`
        : `แสดง ${eventsInfo.items.length ? `${fmtN(curOffset + 1)}–${fmtN(curOffset + eventsInfo.items.length)}` : '0'} จาก ${fmtN(eventsInfo.total)}`;
      const pendingInfo = (d && d.pending) || { total: 0, items: [] };

      const bucketButtons = !sm && d && Array.isArray(d.trend)
        ? d.trend.map((b) => {
            const sum = (b.created || 0) + (b.updated || 0) + (b.deleted || 0);
            return `<button type="button" class="wa-bucket-btn" data-wa-bucket="${esc(b.bucket)}" aria-pressed="${state.bucket === b.bucket ? 'true' : 'false'}">${esc(b.bucket)}${sum ? ` (${fmtN(sum)})` : ''}</button>`;
          }).join('')
        : '';

      const eventRowsHtml = sm
        ? `<div class="wa-empty">ชุดนี้มีเฉพาะยอดสรุป (รายละเอียดรายวันและรายอำเภอ · ${esc(sm.coverageStatus === 'unsupported-scope' ? 'ไม่มีผลระดับ อปท.' : 'ไม่รวมรายชื่อหรือรายการรายแหล่งน้ำ')})</div>`
        : (eventsInfo.items.length
          ? `<div class="wa-table-wrap"><table class="wa-table">
              <thead><tr><th>เวลา</th><th>กิจกรรม</th><th>แหล่งน้ำ</th><th>พื้นที่</th><th>ประเภท</th><th>รายละเอียด</th></tr></thead>
              <tbody>${eventsInfo.items.map((ev) => {
                const isOpen = state.expandedIds.has(ev.eventId);
                const isGroupedUpdate = ev.kind === 'update' && Array.isArray(ev.updates) && ev.updates.length > 1;
                const expandLabel = isGroupedUpdate
                  ? (isOpen ? `ซ่อนรายละเอียด (${fmtN(ev.updates.length)} รายการ)` : `ดูรายละเอียด (${fmtN(ev.updates.length)} รายการ)`)
                  : (isOpen ? 'ซ่อนรายละเอียด' : 'ดูรายละเอียด');
                const titleText = [ev.sourceId ? '#' + ev.sourceId : '', ev.name || 'ไม่ระบุชื่อ'].filter(Boolean).join(' ');
                const badgeCls = ev.kind === 'create' ? 'wa-badge-create' : ev.kind === 'update' ? 'wa-badge-update' : 'wa-badge-delete';
                return `<tr>
                  <td data-lbl="เวลา">${esc(formatBkkDateTime(ev.occurredAt))}</td>
                  <td data-lbl="กิจกรรม"><span class="wa-badge ${badgeCls}">${esc(KIND_LABELS[ev.kind] || ev.kind)}</span></td>
                  <td data-lbl="แหล่งน้ำ">${esc(titleText)}</td>
                  <td data-lbl="พื้นที่">${esc(formatAreaShort(ev.area))}</td>
                  <td data-lbl="ประเภท">${esc(ev.waterType || 'ไม่ระบุ')}</td>
                  <td data-lbl="รายละเอียด">
                    <button type="button" class="wa-detail-btn" data-wa-expand="${esc(ev.eventId)}" aria-expanded="${isOpen ? 'true' : 'false'}">${esc(expandLabel)}</button>
                    ${isOpen ? renderEventDetails(ev) : ''}
                  </td>
                </tr>`;
              }).join('')}</tbody>
            </table></div>`
          : '<div class="wa-empty">ไม่มีรายการในช่วงนี้</div>');

      const pendingHeading = sm
        ? `คำขอลบที่รอดำเนินการ ณ วันที่ ${esc(pendingInfo.asOfDate || sm.checkedOn || '-')} (${pendingInfo.total == null ? 'ไม่มีผลระดับนี้' : `${fmtN(pendingInfo.total)} รายการ`})`
        : `คำขอลบที่รอดำเนินการ (${fmtN(pendingInfo.total)} รายการ)`;

      const pendingRowsHtml = sm
        ? (sm.coverageStatus === 'unsupported-scope'
          ? `<div class="wa-empty">${esc(sm.message || 'ยังไม่มีผลระดับ อปท.')}</div>`
          : (Array.isArray(pendingInfo.districtCounts) && pendingInfo.districtCounts.length
            ? `<div class="wa-table-wrap"><table class="wa-table">
                <thead><tr><th>อำเภอ</th><th>สถานะ</th><th>จำนวนคำขอค้าง</th></tr></thead>
                <tbody>${pendingInfo.districtCounts.map((dc) => `<tr>
                  <td data-lbl="อำเภอ">อำเภอ${esc(dc.district)}</td>
                  <td data-lbl="สถานะ"><span class="wa-badge wa-badge-pending">รอดำเนินการ</span></td>
                  <td data-lbl="จำนวนคำขอค้าง">${fmtN(dc.count)} รายการ</td>
                </tr>`).join('')}</tbody>
              </table></div>`
            : '<div class="wa-empty">ไม่มีคำขอลบค้างในอำเภอที่เลือก</div>'))
        : (pendingInfo.items.length
          ? `<div class="wa-table-wrap"><table class="wa-table">
              <thead><tr><th>เวลาแจ้ง</th><th>สถานะ</th><th>แหล่งน้ำ</th><th>พื้นที่</th><th>เหตุผล</th></tr></thead>
              <tbody>${pendingInfo.items.map((p) => `<tr>
                <td data-lbl="เวลาแจ้ง">${esc(formatBkkDateTime(p.requestedAt))}</td>
                <td data-lbl="สถานะ"><span class="wa-badge wa-badge-pending">รอดำเนินการ</span></td>
                <td data-lbl="แหล่งน้ำ">${esc([p.sourceId ? '#' + p.sourceId : '', p.name || 'ไม่ระบุชื่อ'].filter(Boolean).join(' '))}</td>
                <td data-lbl="พื้นที่">${esc(formatAreaShort(p.area))}</td>
                <td data-lbl="เหตุผล">${esc((p.deleteReason && p.deleteReason.label) || 'ไม่ระบุเหตุผล')}</td>
              </tr>`).join('')}</tbody>
            </table></div>`
          : '<div class="wa-empty">ไม่มีคำขอลบที่รอดำเนินการ</div>');

      const trendTitle = sm && sm.hourlyFallbackToDaily
        ? 'แนวโน้มความเคลื่อนไหว (แสดงยอดรายวัน — ไม่มีข้อมูลรายชั่วโมง)'
        : 'แนวโน้มความเคลื่อนไหว';

      const breakdownBody = isNoDataScopeOrRange
        ? `<div class="wa-empty">${esc(sm.coverageStatus === 'unsupported-scope' ? (sm.message || 'ยังไม่มีผลระดับ อปท.') : 'ไม่มีข้อมูลในไฟล์สำหรับช่วงนี้')}</div>`
        : renderBreakdownBars(state.breakdownMode === 'area' ? (d && d.byArea) : (d && d.byType), state.breakdownMode);

      const fieldBody = sm
        ? '<div class="wa-empty">ชุดนี้มีเฉพาะยอดสรุป (ไม่มีรายละเอียดรายช่องที่แก้)</div>'
        : renderFieldBars(d && d.byField);

      const legendItemsHtml = `<span><span class="wa-dot" aria-hidden="true" style="background:#166534;"></span>เก็บใหม่</span>${!sm ? '<span><span class="wa-dot" aria-hidden="true" style="background:#1d4ed8;"></span>แก้ไข</span>' : ''}<span><span class="wa-dot" aria-hidden="true" style="background:#be123c;"></span>ลบ</span>`;

      wrap.innerHTML = `<div class="wa-stack${state.loading ? ' wa-is-loading' : ''}" aria-busy="${state.loading ? 'true' : 'false'}">
        <div class="wa-sec-head">
          <div class="wa-sec-num" aria-hidden="true">📊</div>
          <div class="wa-sec-title-wrap">
            <h2>ความเคลื่อนไหวข้อมูลแหล่งน้ำ</h2>
          </div>
          <div class="wa-sec-sub">
            <span class="wa-meta-pill wa-meta-scope" data-wa-meta="scope">📍 ${esc(scopeName)}</span>
            ${rangeText ? `<span class="wa-meta-pill wa-meta-range" data-wa-meta="range">🗓️ ${esc(periodLabel)}${esc(rangeText)}</span>` : ''}
            ${updatedText ? `<span class="wa-meta-pill wa-meta-updated" data-wa-meta="updated">🕒 ${esc(updatedText)}</span>` : ''}
          </div>
        </div>

        <section class="wa-card wa-toolbar" aria-label="ตัวกรองช่วงเวลาและพื้นที่">
          <div class="wa-period-row">
            <div class="wa-pills" role="group" aria-label="เลือกช่วงเวลา">
              ${['day', 'week', 'month', 'year'].map((p) => `<button type="button" class="wa-pill" data-wa-period="${p}" aria-pressed="${state.period === p ? 'true' : 'false'}">${PERIOD_LABELS[p]}</button>`).join('')}
            </div>
            <div class="wa-nav-arrows">
              <button type="button" class="wa-arrow-btn" data-wa-shift="-1">◀ ช่วงก่อนหน้า</button>
              <button type="button" class="wa-arrow-btn" data-wa-shift="1">ช่วงถัดไป ▶</button>
            </div>
          </div>
          ${sm ? `<div class="wa-summary-note">ชุดนี้มีรายละเอียดเฉพาะ<strong>รายวันและรายอำเภอ</strong> จึงซ่อนตัวกรอง อปท./ตำบล/ประเภทแหล่งน้ำ</div>` : ''}
          <div class="wa-filter-grid">
            ${showDistrict ? renderFilterSelect('waDistrict', 'อำเภอ', state.district, fOpts.districts) : ''}
            ${showAuthority ? renderFilterSelect('waAuthority', 'อปท.', state.authority, fOpts.authorities) : ''}
            ${showTambon ? renderFilterSelect('waTambon', 'ตำบล', state.tambon, tambonSelectItems) : ''}
            ${showMoo ? renderMooSelect(state.moo, fOpts.moos, isMultiTambonAuthority && !state.tambon) : ''}
            ${!sm ? renderFilterSelect('waWaterType', 'ประเภทแหล่งน้ำ', state.waterType, fOpts.waterTypes) : ''}
          </div>
          ${chips.length ? `<div class="wa-chips">${chips.join('')}<button type="button" class="wa-chip" data-wa-clear="all">ล้างตัวกรองย่อย</button></div>` : ''}
        </section>

        <div class="wa-status-slot">${renderStatusHtml()}</div>

        <div class="wa-kpi-grid" role="group" aria-label="ยอดสรุปความเคลื่อนไหว">
          <button type="button" class="wa-kpi-btn is-create" data-wa-kind="create" aria-pressed="${!sm && state.kind === 'create' ? 'true' : 'false'}">
            <span class="wa-kpi-label">เก็บใหม่</span>
            <span class="wa-kpi-val${isTextKpi(createValText) ? ' is-text-val' : ''}">${esc(createValText)}</span>
            ${createMetaText ? `<span class="wa-kpi-meta">${esc(createMetaText)}</span>` : ''}
          </button>
          <button type="button" class="wa-kpi-btn is-update" data-wa-kind="update" aria-pressed="${!sm && state.kind === 'update' ? 'true' : 'false'}">
            <span class="wa-kpi-label">แก้ไข</span>
            <span class="wa-kpi-val${isTextKpi(updateValText) ? ' is-text-val' : ''}">${esc(updateValText)}</span>
            ${updateSubline ? `<span class="wa-kpi-sub">${esc(updateSubline)}</span>` : ''}
            ${updateMeta ? `<span class="wa-kpi-meta">${esc(updateMeta)}</span>` : ''}
          </button>
          <button type="button" class="wa-kpi-btn is-delete" data-wa-kind="delete" aria-pressed="${!sm && state.kind === 'delete' ? 'true' : 'false'}">
            <span class="wa-kpi-label">${esc(deleteLabel)}</span>
            <span class="wa-kpi-val${isTextKpi(deleteValText) ? ' is-text-val' : ''}">${esc(deleteValText)}</span>
            ${deleteMetaText ? `<span class="wa-kpi-meta">${esc(deleteMetaText)}</span>` : ''}
          </button>
        </div>

        <section class="wa-card" aria-label="แนวโน้มรายช่วงเวลา">
          <div class="wa-chart-head">
            <h3>${esc(trendTitle)}</h3>
            <div class="wa-legend">${legendItemsHtml}</div>
          </div>
          ${(d && Array.isArray(d.trend) && d.trend.length === 0)
            ? `<div class="wa-empty">${esc(sm && sm.coverageStatus === 'unsupported-scope' ? (sm.message || 'ยังไม่มีผลระดับ อปท.') : 'ไม่มีข้อมูลในไฟล์สำหรับช่วงนี้')}</div>`
            : `<div class="wa-canvas-wrap"><canvas id="waTrendCanvas"></canvas></div>`}
          <div class="wa-bucket-strip" role="group" aria-label="กรองตามช่วงย่อยด้วยแป้นพิมพ์">${bucketButtons}</div>
        </section>

        <div class="wa-charts-2col">
          <section class="wa-card" aria-label="สัดส่วนตามพื้นที่และประเภท">
            <div class="wa-chart-head">
              <h3>กระจายตาม${state.breakdownMode === 'area' ? 'พื้นที่' : 'ประเภทแหล่งน้ำ'}</h3>
              ${!sm ? `<div class="wa-toggle-pills">
                <button type="button" class="wa-pill" data-wa-bd="area" aria-pressed="${state.breakdownMode === 'area' ? 'true' : 'false'}">ตามพื้นที่</button>
                <button type="button" class="wa-pill" data-wa-bd="type" aria-pressed="${state.breakdownMode === 'type' ? 'true' : 'false'}">ตามประเภท</button>
              </div>` : ''}
            </div>
            <div class="wa-legend wa-legend-compact">${legendItemsHtml}</div>
            ${breakdownBody}
          </section>

          <section class="wa-card" aria-label="ช่องที่แก้บ่อย">
            <div class="wa-chart-head"><h3>ช่องที่แก้บ่อย (จำนวนช่องที่เปลี่ยน)</h3></div>
            ${fieldBody}
          </section>
        </div>

        <section class="wa-card" aria-label="รายการความเคลื่อนไหวล่าสุด">
          <div class="wa-chart-head">
            <h3>รายละเอียดความเคลื่อนไหว (${esc(eventsHeadingSuffix)})</h3>
          </div>
          ${eventRowsHtml}
          ${!sm ? `<div class="wa-pager">
            <span>${esc(eventsPagerText)}</span>
            <div class="wa-nav-arrows">
              <button type="button" class="wa-btn-secondary" data-wa-page="prev"${curOffset <= 0 ? ' disabled' : ''}>◀ ก่อนหน้า</button>
              <button type="button" class="wa-btn-secondary" data-wa-page="next"${eventsInfo.nextCursor == null ? ' disabled' : ''}>ถัดไป ▶</button>
            </div>
          </div>` : ''}
        </section>

        <section class="wa-card" aria-label="คำขอลบที่รอดำเนินการ">
          <div class="wa-chart-head"><h3>${pendingHeading}</h3></div>
          ${pendingRowsHtml}
        </section>
      </div>`;

      renderTrendChart();
    }

    function onWrapClick(e) {
      const target = e.target.closest('[data-wa-period], [data-wa-shift], [data-wa-kind], [data-wa-bucket], [data-wa-bd], [data-wa-group], [data-wa-field], [data-wa-clear], [data-wa-expand], [data-wa-page], [data-wa-retry]');
      if (!target) return;

      if (target.hasAttribute('data-wa-retry')) {
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-period')) {
        state.period = target.getAttribute('data-wa-period');
        state.bucket = '';
        state.cursor = '0';
        state.expandedIds.clear();
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-shift')) {
        const dir = Number(target.getAttribute('data-wa-shift')) || 0;
        state.anchor = shiftAnchor(state.anchor, state.period, dir);
        state.bucket = '';
        state.cursor = '0';
        state.expandedIds.clear();
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-kind')) {
        const k = target.getAttribute('data-wa-kind');
        state.kind = state.kind === k ? '' : k;
        if (state.kind !== 'update') state.field = '';
        state.cursor = '0';
        state.expandedIds.clear();
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-bucket')) {
        const b = target.getAttribute('data-wa-bucket');
        state.bucket = state.bucket === b ? '' : b;
        state.cursor = '0';
        state.expandedIds.clear();
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-bd')) {
        state.breakdownMode = target.getAttribute('data-wa-bd');
        render();
      } else if (target.hasAttribute('data-wa-group')) {
        const mode = target.getAttribute('data-wa-group');
        const val = target.getAttribute('data-wa-val');
        if (mode === 'type') {
          state.waterType = state.waterType === val ? '' : val;
        } else if (val.startsWith('อำเภอ')) {
          const dist = val.replace(/^อำเภอ/, '');
          state.district = state.district === dist ? '' : dist;
        } else if (val.startsWith('ต.')) {
          const authTambons = getCanonicalAuthTambons(state.data);
          if (!(state.scope === 'authority' && authTambons.length === 1)) {
            const tb = val.replace(/^ต\./, '');
            state.tambon = state.tambon === tb ? '' : tb;
            state.moo = '';
          }
        } else if (val !== 'ไม่ระบุพื้นที่') {
          state.authority = state.authority === val ? '' : val;
          state.moo = '';
        }
        state.cursor = '0';
        state.expandedIds.clear();
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-field')) {
        const f = target.getAttribute('data-wa-field');
        if (state.field === f) {
          state.field = '';
        } else {
          state.field = f;
          state.kind = 'update';
        }
        state.cursor = '0';
        state.expandedIds.clear();
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-clear')) {
        const clr = target.getAttribute('data-wa-clear');
        if (clr === 'all') { state.kind = ''; state.bucket = ''; state.field = ''; }
        else {
          state[clr] = '';
          if (clr === 'kind') state.field = '';
          if (clr === 'tambon') state.moo = '';
        }
        state.cursor = '0';
        state.expandedIds.clear();
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-expand')) {
        const id = target.getAttribute('data-wa-expand');
        const wasFocused = wrap.ownerDocument && wrap.ownerDocument.activeElement === target;
        if (state.expandedIds.has(id)) state.expandedIds.delete(id);
        else state.expandedIds.add(id);
        render();
        if (wasFocused) {
          const btns = wrap.querySelectorAll('[data-wa-expand]');
          for (let i = 0; i < btns.length; i += 1) {
            if (btns[i].getAttribute('data-wa-expand') === id && typeof btns[i].focus === 'function') {
              btns[i].focus();
              break;
            }
          }
        }
      } else if (target.hasAttribute('data-wa-page')) {
        const dir = target.getAttribute('data-wa-page');
        const pageSize = (state.data && state.data.events && state.data.events.pageSize) || 20;
        const cur = Number(state.cursor || 0);
        if (dir === 'next' && state.data && state.data.events && state.data.events.nextCursor != null) {
          state.cursor = String(state.data.events.nextCursor);
          state.expandedIds.clear();
          fetchAndRender();
        } else if (dir === 'prev' && cur > 0) {
          state.cursor = String(Math.max(0, cur - pageSize));
          state.expandedIds.clear();
          fetchAndRender();
        }
      }
    }

    function onWrapChange(e) {
      const sel = e.target;
      if (!sel || !sel.id) return;
      if (sel.id === 'waDistrict') { state.district = sel.value; state.moo = ''; }
      else if (sel.id === 'waAuthority') { state.authority = sel.value; state.moo = ''; }
      else if (sel.id === 'waTambon') { state.tambon = sel.value; state.moo = ''; }
      else if (sel.id === 'waMoo') state.moo = sel.value;
      else if (sel.id === 'waWaterType') state.waterType = sel.value;
      else return;
      state.cursor = '0';
      state.expandedIds.clear();
      fetchAndRender();
    }

    wrap.addEventListener('click', onWrapClick);
    wrap.addEventListener('change', onWrapChange);
    fetchAndRender();

    return {
      reload: fetchAndRender,
      getState: () => ({ ...state, expandedIds: Array.from(state.expandedIds) }),
      destroy: () => {
        destroyed = true;
        destroyChart();
        wrap.removeEventListener('click', onWrapClick);
        wrap.removeEventListener('change', onWrapChange);
        root.replaceChildren();
      },
    };
  }

  global.WaterActivity = Object.freeze({ mountWaterActivity });
})(typeof window !== 'undefined' ? window : globalThis);
