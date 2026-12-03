/* Water Data Activity UI widget — consumes caller-injected loadActivity without direct network fetches. */
(function (global) {
  'use strict';

  const PERIOD_LABELS = { day: 'วัน', week: 'สัปดาห์', month: 'เดือน', year: 'ปี' };
  const KIND_LABELS = { create: 'เก็บใหม่', update: 'แก้ไข', delete: 'ลบแล้ว' };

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
      return 'ประวัติเทียบช่วงก่อนไม่ครบ';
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
    const state = {
      scope: opts.scope || 'province',
      slug: opts.slug || '',
      period: 'month',
      anchor: bkkTodayStr(nowFn),
      district: '',
      authority: '',
      tambon: '',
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

    function buildQueryParams() {
      const p = {
        scope: state.scope,
        slug: state.slug,
        period: state.period,
        anchor: state.anchor,
        cursor: state.cursor,
      };
      if (state.district) p.district = state.district;
      if (state.authority) p.authority = state.authority;
      if (state.tambon) p.tambon = state.tambon;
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
          state.error = { status: (res && res.status) || 503, message: (res && res.message) || 'โหลดข้อมูลความเคลื่อนไหวไม่สำเร็จ' };
        } else {
          state.data = res;
        }
      } catch (err) {
        if (destroyed || mySeq !== reqSeq) return;
        state.loading = false;
        const st = err && err.status ? err.status : 503;
        const msg = st === 401
          ? 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ผ่าน LINE ก่อนดูความเคลื่อนไหวข้อมูล'
          : st === 403
            ? 'บัญชีของคุณไม่มีสิทธิ์เข้าถึงความเคลื่อนไหวข้อมูลในพื้นที่นี้'
            : 'ไม่สามารถโหลดข้อมูลความเคลื่อนไหวได้ในขณะนี้';
        state.error = { status: st, message: msg };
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
            { label: 'ลบแล้ว', data: dData, backgroundColor: '#be123c' },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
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

    function renderStatusHtml() {
      if (state.loading) {
        return `<div class="wa-status" role="status" aria-live="polite" data-status="loading"><span>⏳ กำลังโหลดความเคลื่อนไหวข้อมูล…</span></div>`;
      }
      if (state.error) {
        return `<div class="wa-status is-error" role="status" aria-live="polite" data-status="error"><span>⚠️ ${esc(state.error.message)}</span>${state.error.status >= 500 ? '<button type="button" class="wa-btn-primary" data-wa-retry>ลองใหม่</button>' : ''}</div>`;
      }
      const d = state.data;
      if (!d) return '';
      const t = d.totals || {};
      const incomplete = t.created?.complete === false || t.updated?.complete === false || t.deleted?.complete === false || t.updatedSources?.complete === false;
      const totalAll = (t.created?.count || 0) + (t.updated?.count || 0) + (t.deleted?.count || 0) + (t.updated?.uncountedFieldChanges || 0);
      if (incomplete) {
        return `<div class="wa-status is-warn" role="status" aria-live="polite" data-status="incomplete"><span>ℹ️ ประวัติบางช่วงยังไม่ครบ ระบบเว้นผลต่างหรือยอดที่ยังยืนยันจำนวนครั้งไม่ได้</span></div>`;
      }
      if (totalAll === 0 && (d.pending?.total || 0) === 0) {
        return `<div class="wa-status" role="status" aria-live="polite" data-status="empty"><span>ไม่มีรายการความเคลื่อนไหวในช่วงนี้</span></div>`;
      }
      return `<div class="wa-status" role="status" aria-live="polite" data-status="ready" hidden></div>`;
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

    function renderEventDetails(ev) {
      if (ev.kind === 'delete') {
        const dr = ev.deleteReason || { kind: 'unspecified', label: 'ไม่ระบุเหตุผล' };
        const prefix = dr.kind === 'source' ? 'ที่มาการลบ' : 'เหตุผล';
        return `<div class="wa-detail-box"><strong>${prefix}:</strong> ${esc(dr.label)}</div>`;
      }
      if (ev.kind === 'update') {
        const rows = (ev.changes || []).map((c) => {
          if (c.redacted) return `<li>${esc(c.label)}: <em>ปกปิดข้อมูลตามสิทธิ์</em></li>`;
          return `<li><strong>${esc(c.label)}:</strong> ${esc(c.oldValue ?? '-')} → ${esc(c.newValue ?? '-')}</li>`;
        }).join('');
        return `<div class="wa-detail-box">${rows ? `<ul style="margin:0;padding-left:18px;">${rows}</ul>` : 'ไม่มีรายละเอียดช่องที่เปลี่ยน'}</div>`;
      }
      return `<div class="wa-detail-box">บันทึกแหล่งน้ำใหม่เข้าระบบสำรวจ${ev.sourceInstanceKey ? '' : ' (รหัสอ้างอิงไม่ครบ)'}</div>`;
    }

    function render() {
      const d = state.data;
      const scopeName = (d && d.scope && d.scope.name) || 'ภาพรวม';
      const rangeText = d && d.range ? `${d.range.start.slice(0, 10)} ถึง ${d.range.end.slice(0, 10)}` : '';
      const updatedText = d && d.updatedAt ? `อัปเดตล่าสุด ${formatBkkDateTime(d.updatedAt)}` : '';

      const fOpts = (d && d.filters) || { districts: [], authorities: [], tambons: [], waterTypes: [] };
      const showDistrict = state.scope === 'province' && fOpts.districts.length > 0;
      const showAuthority = state.scope !== 'authority' && fOpts.authorities.length > 0;

      const chips = [];
      if (state.kind) chips.push(`<button type="button" class="wa-chip" data-wa-clear="kind">กิจกรรม: ${esc(KIND_LABELS[state.kind] || state.kind)} ×</button>`);
      if (state.bucket) chips.push(`<button type="button" class="wa-chip" data-wa-clear="bucket">ช่วงย่อย: ${esc(state.bucket)} ×</button>`);
      if (state.field) chips.push(`<button type="button" class="wa-chip" data-wa-clear="field">ช่อง: ${esc(state.field)} ×</button>`);

      const totals = (d && d.totals) || {
        created: { count: 0, delta: null, complete: false },
        updated: { count: 0, delta: null, complete: false, uncountedFieldChanges: 0 },
        updatedSources: { count: 0, complete: false },
        deleted: { count: 0, delta: null, complete: false },
      };

      const updateSubline = totals.updatedSources
        ? `${fmtN(totals.updatedSources.count)} แหล่งน้ำ${totals.updatedSources.complete === false ? ' (ยืนยันแหล่งน้ำไม่ครบ)' : ''}`
        : '0 แหล่งน้ำ';
      const updateMeta = totals.updated.complete === false
        ? `ประวัติจำนวนครั้งไม่ครบ${totals.updated.uncountedFieldChanges ? ` · แก้ ${fmtN(totals.updated.uncountedFieldChanges)} ช่อง` : ''}`
        : formatDelta(totals.updated, state.period);

      const eventsInfo = (d && d.events) || { total: 0, pageSize: 20, cursor: '0', nextCursor: null, items: [] };
      const curOffset = Number(eventsInfo.cursor || 0);
      const pendingInfo = (d && d.pending) || { total: 0, items: [] };

      const bucketButtons = d && Array.isArray(d.trend)
        ? d.trend.map((b) => {
            const sum = (b.created || 0) + (b.updated || 0) + (b.deleted || 0);
            return `<button type="button" class="wa-bucket-btn" data-wa-bucket="${esc(b.bucket)}" aria-pressed="${state.bucket === b.bucket ? 'true' : 'false'}">${esc(b.bucket)}${sum ? ` (${fmtN(sum)})` : ''}</button>`;
          }).join('')
        : '';

      const eventRowsHtml = eventsInfo.items.length
        ? `<div class="wa-table-wrap"><table class="wa-table">
            <thead><tr><th>เวลา</th><th>กิจกรรม</th><th>แหล่งน้ำ</th><th>พื้นที่</th><th>ประเภท</th><th>รายละเอียด</th></tr></thead>
            <tbody>${eventsInfo.items.map((ev) => {
              const isOpen = state.expandedIds.has(ev.eventId);
              const titleText = [ev.sourceId ? '#' + ev.sourceId : '', ev.name || 'ไม่ระบุชื่อ'].filter(Boolean).join(' ');
              const badgeCls = ev.kind === 'create' ? 'wa-badge-create' : ev.kind === 'update' ? 'wa-badge-update' : 'wa-badge-delete';
              return `<tr>
                <td data-lbl="เวลา">${esc(formatBkkDateTime(ev.occurredAt))}</td>
                <td data-lbl="กิจกรรม"><span class="wa-badge ${badgeCls}">${esc(KIND_LABELS[ev.kind] || ev.kind)}</span></td>
                <td data-lbl="แหล่งน้ำ">${esc(titleText)}</td>
                <td data-lbl="พื้นที่">${esc(formatAreaShort(ev.area))}</td>
                <td data-lbl="ประเภท">${esc(ev.waterType || 'ไม่ระบุ')}</td>
                <td data-lbl="รายละเอียด">
                  <button type="button" class="wa-detail-btn" data-wa-expand="${esc(ev.eventId)}" aria-expanded="${isOpen ? 'true' : 'false'}">${isOpen ? 'ซ่อนรายละเอียด' : 'ดูรายละเอียด'}</button>
                  ${isOpen ? renderEventDetails(ev) : ''}
                </td>
              </tr>`;
            }).join('')}</tbody>
          </table></div>`
        : '<div class="wa-empty">ไม่มีรายการในช่วงนี้</div>';

      const pendingRowsHtml = pendingInfo.items.length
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
        : '<div class="wa-empty">ไม่มีคำขอลบที่รอดำเนินการ</div>';

      wrap.innerHTML = `<div class="wa-stack">
        <div class="wa-sec-head">
          <div class="wa-sec-num" aria-hidden="true">📊</div>
          <h2>ความเคลื่อนไหวข้อมูลแหล่งน้ำ</h2>
          <div class="wa-sec-sub">${esc(scopeName)}${rangeText ? ` · ${esc(rangeText)}` : ''}${updatedText ? ` · ${esc(updatedText)}` : ''}</div>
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
          <div class="wa-filter-grid">
            ${showDistrict ? renderFilterSelect('waDistrict', 'อำเภอ', state.district, fOpts.districts) : ''}
            ${showAuthority ? renderFilterSelect('waAuthority', 'อปท.', state.authority, fOpts.authorities) : ''}
            ${renderFilterSelect('waTambon', 'ตำบล', state.tambon, fOpts.tambons)}
            ${renderFilterSelect('waWaterType', 'ประเภทแหล่งน้ำ', state.waterType, fOpts.waterTypes)}
          </div>
          ${chips.length ? `<div class="wa-chips">${chips.join('')}<button type="button" class="wa-chip" data-wa-clear="all">ล้างตัวกรองย่อย</button></div>` : ''}
        </section>

        ${renderStatusHtml()}

        <div class="wa-kpi-grid" role="group" aria-label="ยอดสรุปความเคลื่อนไหว">
          <button type="button" class="wa-kpi-btn is-create" data-wa-kind="create" aria-pressed="${state.kind === 'create' ? 'true' : 'false'}">
            <span class="wa-kpi-label">เก็บใหม่</span>
            <span class="wa-kpi-val">${fmtN(totals.created.count)}</span>
            <span class="wa-kpi-meta">${esc(formatDelta(totals.created, state.period))}</span>
          </button>
          <button type="button" class="wa-kpi-btn is-update" data-wa-kind="update" aria-pressed="${state.kind === 'update' ? 'true' : 'false'}">
            <span class="wa-kpi-label">แก้ไข</span>
            <span class="wa-kpi-val">${fmtN(totals.updated.count)} ครั้ง</span>
            <span class="wa-kpi-sub">${esc(updateSubline)}</span>
            <span class="wa-kpi-meta">${esc(updateMeta)}</span>
          </button>
          <button type="button" class="wa-kpi-btn is-delete" data-wa-kind="delete" aria-pressed="${state.kind === 'delete' ? 'true' : 'false'}">
            <span class="wa-kpi-label">ลบแล้ว</span>
            <span class="wa-kpi-val">${fmtN(totals.deleted.count)}</span>
            <span class="wa-kpi-meta">${esc(formatDelta(totals.deleted, state.period))}</span>
          </button>
        </div>

        <section class="wa-card" aria-label="แนวโน้มรายช่วงเวลา">
          <div class="wa-chart-head">
            <h3>แนวโน้มความเคลื่อนไหว</h3>
            <div class="wa-legend">
              <span><span class="wa-dot" style="background:#166534;"></span>เก็บใหม่</span>
              <span><span class="wa-dot" style="background:#1d4ed8;"></span>แก้ไข</span>
              <span><span class="wa-dot" style="background:#be123c;"></span>ลบแล้ว</span>
            </div>
          </div>
          <div class="wa-canvas-wrap"><canvas id="waTrendCanvas"></canvas></div>
          <div class="wa-bucket-strip" role="group" aria-label="กรองตามช่วงย่อยด้วยแป้นพิมพ์">${bucketButtons}</div>
        </section>

        <div class="wa-charts-2col">
          <section class="wa-card" aria-label="สัดส่วนตามพื้นที่และประเภท">
            <div class="wa-chart-head">
              <h3>กระจายตาม${state.breakdownMode === 'area' ? 'พื้นที่' : 'ประเภทแหล่งน้ำ'}</h3>
              <div class="wa-toggle-pills">
                <button type="button" class="wa-pill" data-wa-bd="area" aria-pressed="${state.breakdownMode === 'area' ? 'true' : 'false'}">ตามพื้นที่</button>
                <button type="button" class="wa-pill" data-wa-bd="type" aria-pressed="${state.breakdownMode === 'type' ? 'true' : 'false'}">ตามประเภท</button>
              </div>
            </div>
            ${renderBreakdownBars(state.breakdownMode === 'area' ? (d && d.byArea) : (d && d.byType), state.breakdownMode)}
          </section>

          <section class="wa-card" aria-label="ช่องที่แก้บ่อย">
            <div class="wa-chart-head"><h3>ช่องที่แก้บ่อย (จำนวนช่องที่เปลี่ยน)</h3></div>
            ${renderFieldBars(d && d.byField)}
          </section>
        </div>

        <section class="wa-card" aria-label="รายการความเคลื่อนไหวล่าสุด">
          <div class="wa-chart-head">
            <h3>รายละเอียดความเคลื่อนไหว (${fmtN(eventsInfo.total)} รายการ)</h3>
          </div>
          ${eventRowsHtml}
          <div class="wa-pager">
            <span>แสดง ${eventsInfo.items.length ? `${fmtN(curOffset + 1)}–${fmtN(curOffset + eventsInfo.items.length)}` : '0'} จาก ${fmtN(eventsInfo.total)}</span>
            <div class="wa-nav-arrows">
              <button type="button" class="wa-btn-secondary" data-wa-page="prev"${curOffset <= 0 ? ' disabled' : ''}>◀ ก่อนหน้า</button>
              <button type="button" class="wa-btn-secondary" data-wa-page="next"${eventsInfo.nextCursor == null ? ' disabled' : ''}>ถัดไป ▶</button>
            </div>
          </div>
        </section>

        <section class="wa-card" aria-label="คำขอลบที่รอดำเนินการ">
          <div class="wa-chart-head"><h3>คำขอลบที่รอดำเนินการ (${fmtN(pendingInfo.total)} รายการ)</h3></div>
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
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-shift')) {
        const dir = Number(target.getAttribute('data-wa-shift')) || 0;
        state.anchor = shiftAnchor(state.anchor, state.period, dir);
        state.bucket = '';
        state.cursor = '0';
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-kind')) {
        const k = target.getAttribute('data-wa-kind');
        state.kind = state.kind === k ? '' : k;
        state.cursor = '0';
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-bucket')) {
        const b = target.getAttribute('data-wa-bucket');
        state.bucket = state.bucket === b ? '' : b;
        state.cursor = '0';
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
          const tb = val.replace(/^ต\./, '');
          state.tambon = state.tambon === tb ? '' : tb;
        } else if (val !== 'ไม่ระบุพื้นที่') {
          state.authority = state.authority === val ? '' : val;
        }
        state.cursor = '0';
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-field')) {
        const f = target.getAttribute('data-wa-field');
        state.field = state.field === f ? '' : f;
        state.cursor = '0';
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-clear')) {
        const clr = target.getAttribute('data-wa-clear');
        if (clr === 'all') { state.kind = ''; state.bucket = ''; state.field = ''; }
        else state[clr] = '';
        state.cursor = '0';
        fetchAndRender();
      } else if (target.hasAttribute('data-wa-expand')) {
        const id = target.getAttribute('data-wa-expand');
        if (state.expandedIds.has(id)) state.expandedIds.delete(id);
        else state.expandedIds.add(id);
        render();
      } else if (target.hasAttribute('data-wa-page')) {
        const dir = target.getAttribute('data-wa-page');
        const pageSize = (state.data && state.data.events && state.data.events.pageSize) || 20;
        const cur = Number(state.cursor || 0);
        if (dir === 'next' && state.data && state.data.events && state.data.events.nextCursor != null) {
          state.cursor = String(state.data.events.nextCursor);
          fetchAndRender();
        } else if (dir === 'prev' && cur > 0) {
          state.cursor = String(Math.max(0, cur - pageSize));
          fetchAndRender();
        }
      }
    }

    function onWrapChange(e) {
      const sel = e.target;
      if (!sel || !sel.id) return;
      if (sel.id === 'waDistrict') state.district = sel.value;
      else if (sel.id === 'waAuthority') state.authority = sel.value;
      else if (sel.id === 'waTambon') state.tambon = sel.value;
      else if (sel.id === 'waWaterType') state.waterType = sel.value;
      else return;
      state.cursor = '0';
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
