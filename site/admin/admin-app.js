(function (global) {
  'use strict';

  const NAV = [
    { group: 'หลัก', id: 'home', icon: '🏠', label: 'ภาพรวม', hash: '#home' },
    { group: 'สถานะ', id: 'status', icon: '📡', label: 'สถานะระบบ', hash: '#status' },
    { group: 'ลิงก์ระบบ', id: 'links', icon: '🔗', label: 'ระบบอื่น', hash: '#links' },
    { group: 'บริหาร', id: 'admins', icon: '🛡️', label: 'ผู้ดูแลระบบ (SA)', hash: '#admins' },
    { group: 'บริหาร', id: 'accounts', icon: '👥', label: 'บัญชีผู้ใช้', hash: '#accounts' },
    { group: 'บริหาร', id: 'deletes', icon: '🗑️', label: 'คำขอลบ', hash: '#deletes' },
    { group: 'บริหาร', id: 'log', icon: '📜', label: 'Log', hash: '#log' },
  ];

  const DISTRICT_TAMBONS = {
    'เมืองพะเยา': ['แม่กา', 'แม่นาเรือ', 'แม่ใส', 'บ้านตุ่น', 'บ้านสาง', 'สันป่าม่วง', 'บ้านต๋อม', 'บ้านต๊ำ', 'ท่าจำปี', 'เทศบาลเมือง', 'แม่ปืม', 'บ้านใหม่', 'จำป่าหวาย'],
    'แม่ใจ': ['เจริญราษฎร์', 'แม่สุก', 'ป่าแฝก', 'บ้านเหล่า', 'แม่ใจ', 'ศรีถ้อย'],
    'ดอกคำใต้': ['สว่างอารมณ์', 'บุญเกิด', 'ดอกคำใต้', 'ดอนศรีชุม', 'คือเวียง', 'บ้านปิน', 'บ้านถ้ำ', 'สันโค้ง'],
    'ภูกามยาว': ['แม่อิง', 'ดงเจน'],
  };

  const LOG_ACTIONS = [
    'เพิ่ม', 'แก้ไข', 'ขอลบ', 'ยกเลิกคำขอลบ', 'อนุมัติลบ', 'ไม่อนุมัติ', 'ลบ',
    'เข้าระบบ admin', 'ผูก SA', 'ถอด SA', 'ออกรหัสเชิญ', 'ยกเลิกรหัสเชิญ',
    'สร้างบัญชี', 'รีเซ็ตรหัส', 'ปิดใช้งาน', 'เปิดใช้งาน',
  ];

  const SYSTEM_LINKS = [
    { key: 'engineering', icon: '🛠️', title: 'ระบบจัดการแหล่งน้ำ', desc: 'ระบบจัดการข้อมูลแหล่งน้ำ (DashboardEngineering)' },
    { key: 'village', icon: '💧', title: 'ประปาหมู่บ้าน', desc: 'แดชบอร์ดระบบประปาหมู่บ้าน' },
    { key: 'technician', icon: '🔧', title: 'ช่างประปา', desc: 'ระบบจัดการช่างประปาหมู่บ้าน' },
    { key: 'report', icon: '📄', title: 'รายงาน PDF', desc: 'สร้างและดาวน์โหลดรายงานสรุป PDF' },
  ];

  const RELOGIN_KEY = 'saRelogin';
  const LOGGED_OUT_KEY = 'saLoggedOut';
  const root = document.getElementById('adminRoot');
  const cfg = global.SUPERADMIN_CONFIG || {};
  let currentProfile = null;
  let drawerOpen = false;
  let escBound = false;
  // จำนวนคำขอลบที่รอตรวจ (null = ยังไม่รู้) แสดงเป็นตัวเลขที่เมนู 🗑️ คำขอลบ
  let pendingDeleteCount = null;
  let pendingDeleteLoading = false;

  function updateDeleteNavBadge() {
    const link = document.querySelector('[data-sa-nav="deletes"]');
    if (!link) return;
    const old = link.querySelector('.sa-nav-count');
    if (old) old.remove();
    if (typeof pendingDeleteCount === 'number' && pendingDeleteCount > 0) {
      const badge = el('span', 'sa-badge is-warn sa-nav-count', pendingDeleteCount > 99 ? '99+' : String(pendingDeleteCount));
      badge.setAttribute('aria-label', `คำขอลบรอตรวจ ${pendingDeleteCount} รายการ`);
      link.append(badge);
    }
  }

  function setPendingDeleteCount(n) {
    pendingDeleteCount = n;
    updateDeleteNavBadge();
  }

  async function fetchPendingDeleteCount() {
    if (pendingDeleteLoading) return;
    pendingDeleteLoading = true;
    try {
      const res = await apiJson('/api/admin/deletes', { auth: true });
      if (res.ok && res.body && Array.isArray(res.body.items)) setPendingDeleteCount(res.body.items.length);
    } catch (_) {
      // เงียบไว้: ตัวเลขเป็นแค่ตัวช่วย ไม่ให้กระทบหน้าอื่น
    } finally {
      pendingDeleteLoading = false;
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function safeHttpUrl(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!/^https?:\/\//i.test(trimmed)) return '';
    return trimmed;
  }

  function fmtDateTime(val) {
    if (!val) return '-';
    const ms = Date.parse(val);
    if (!Number.isFinite(ms)) return String(val);
    return new Date(ms).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' });
  }

  function fmtNum(val) {
    return typeof val === 'number' && Number.isFinite(val) ? val.toLocaleString('th-TH') : '-';
  }

  function renderGate({ icon, title, desc, actionLabel, onAction, extra }) {
    const gate = el('div', 'sa-gate');
    const card = el('section', 'sa-gate-card');

    const head = el('div', 'sa-gate-head');
    const chip = el('span', 'sa-sec-num', icon || '🛡️');
    chip.setAttribute('aria-hidden', 'true');
    const h1 = el('h1', '', title);
    head.append(chip, h1);
    card.append(head);

    if (desc) {
      const p = el('p', 'sa-gate-desc', desc);
      card.append(p);
    }
    if (extra) card.append(extra);
    if (actionLabel && typeof onAction === 'function') {
      const btn = el('button', 'sa-btn-primary', actionLabel);
      btn.type = 'button';
      btn.addEventListener('click', onAction);
      card.append(btn);
    }

    gate.append(card);
    root.replaceChildren(gate);
  }

  async function apiJson(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.auth) {
      const tok = global.liff && typeof global.liff.getIDToken === 'function' ? global.liff.getIDToken() : '';
      if (tok) headers.Authorization = `Bearer ${tok}`;
    }
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      cache: 'no-store',
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, body };
  }

  function handleUnauthorized() {
    let already = false;
    try { already = sessionStorage.getItem(RELOGIN_KEY) === '1'; } catch (_) {}
    if (!already && global.liff) {
      try { sessionStorage.setItem(RELOGIN_KEY, '1'); } catch (_) {}
      try {
        if (typeof global.liff.logout === 'function') global.liff.logout();
      } catch (_) {}
      if (typeof global.liff.isInClient === 'function' && global.liff.isInClient()) {
        global.location.reload();
        return true;
      }
      if (typeof global.liff.login === 'function') {
        global.liff.login({ redirectUri: global.location.href });
        return true;
      }
    }
    renderGate({
      icon: '🔒',
      title: 'เซสชัน LINE หมดอายุ',
      desc: 'ไม่สามารถยืนยันตัวตนได้ กรุณากดลองใหม่อีกครั้ง',
      actionLabel: 'ลองใหม่',
      onAction: () => {
        try { sessionStorage.removeItem(RELOGIN_KEY); } catch (_) {}
        boot();
      },
    });
    return false;
  }

  function claimErrorMessage(errCode) {
    if (errCode === 'code_invalid') return 'รหัสไม่ถูกต้อง';
    if (errCode === 'code_used') return 'รหัสนี้ถูกใช้แล้ว';
    if (errCode === 'already_superadmin') return 'บัญชีนี้เป็นผู้ดูแลระบบอยู่แล้ว';
    if (errCode === 'rate_limited') return 'ลองผิดหลายครั้ง กรุณารอ 15 นาที';
    if (errCode === 'invalid_request') return 'กรุณากรอกรหัสให้ครบถ้วน';
    return 'ไม่สามารถยืนยันรหัสได้ กรุณาลองใหม่';
  }

  function renderCodeForm(mode = 'unbound') {
    const form = el('form', 'sa-gate-form');
    const lbl = el('label', 'sa-field-lbl', mode === 'invite' ? 'รหัสเชิญ' : 'รหัสยืนยันครั้งเดียว');
    lbl.htmlFor = 'saCode';
    const input = el('input', 'sa-input');
    input.id = 'saCode';
    input.name = 'code';
    input.type = 'text';
    input.autocomplete = 'off';
    input.placeholder = 'SA-XXXX-XXXX-XXXX';
    input.required = true;

    const msg = el('div', 'sa-msg');
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');

    const submit = el('button', 'sa-btn-primary', 'ยืนยันรหัส');
    submit.type = 'submit';

    form.append(lbl, input, msg, submit);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) {
        msg.textContent = 'กรุณากรอกรหัส';
        return;
      }
      submit.disabled = true;
      msg.textContent = '';
      try {
        const res = await apiJson('/api/admin/claim', {
          method: 'POST',
          auth: true,
          body: { code: val },
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (res.status === 404 && res.body.error === 'disabled') {
          renderGate({ icon: '⛔', title: 'ปิดใช้งาน', desc: 'หน้านี้ไม่เปิดใช้บนเว็บนี้' });
          return;
        }
        if (!res.ok) {
          msg.textContent = claimErrorMessage(res.body && res.body.error);
          submit.disabled = false;
          return;
        }
        try { sessionStorage.removeItem(RELOGIN_KEY); } catch (_) {}
        currentProfile = res.body.profile || { name: 'ผู้ดูแลระบบ', picture: '' };
        renderShell();
      } catch (_) {
        msg.textContent = 'เชื่อมต่อระบบไม่สำเร็จ กรุณาลองใหม่';
        submit.disabled = false;
      }
    });

    const isInvite = mode === 'invite';
    renderGate({
      icon: '🔑',
      title: isInvite ? 'รับเชิญเป็นผู้ดูแลระบบ' : 'ยืนยันสิทธิ์ผู้ดูแลระบบ',
      desc: isInvite
        ? 'กรอกรหัสเชิญจากผู้ดูแลระบบเพื่อเข้าร่วม (ใช้ได้ครั้งเดียวภายใน 24 ชม.)'
        : 'กรอกรหัสครั้งเดียวที่สร้างจากเครื่องผู้ดูแล เพื่อผูกบัญชี LINE นี้เป็นผู้ดูแลระบบ',
      extra: form,
    });
  }

  function activeNavItem() {
    const rawHash = (global.location.hash || '#home').toLowerCase();
    return NAV.find((item) => item.hash === rawHash) || NAV[0];
  }

  function renderHomeView(container) {
    const frame = el('iframe', 'sa-home-frame');
    frame.src = '/';
    frame.title = 'แดชบอร์ดภาพรวมจังหวัด';
    container.replaceChildren(frame);
  }

  function makeStatusCard(title, badgeText, badgeCls) {
    const card = el('article', 'sa-card');
    const head = el('div', '');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.style.gap = '8px';

    const h2 = el('h2', 'sa-card-title', title);
    const badge = el('span', `sa-badge ${badgeCls || 'is-neutral'}`, badgeText);
    head.append(h2, badge);

    const val = el('div', 'sa-card-val', 'กำลังโหลด…');
    const meta = el('div', 'sa-card-meta', '');
    card.append(head, val, meta);
    return { card, badge, val, meta };
  }

  function renderStatusView(container) {
    const grid = el('div', 'sa-grid');

    const waterCard = makeStatusCard('ข้อมูลแหล่งน้ำ', 'กำลังตรวจสอบ', 'is-neutral');
    const agencyCard = makeStatusCard('ข้อมูลหน่วยงาน', 'กำลังตรวจสอบ', 'is-neutral');
    const activityCard = makeStatusCard('พื้นที่', 'กำลังตรวจสอบ', 'is-neutral');
    const quotaCard = makeStatusCard('โควตา LINE', 'กำลังตรวจสอบ', 'is-neutral');
    quotaCard.card.setAttribute('data-sa-card', 'line-quota');

    grid.append(waterCard.card, agencyCard.card, activityCard.card, quotaCard.card);

    const areaCard = el('article', 'sa-card sa-area-users-card');
    areaCard.setAttribute('data-sa-card', 'line-area-users');
    const areaHead = el('div', 'sa-area-users-head');
    const areaTotal = el('span', 'sa-area-users-total', 'กำลังโหลด…');
    areaHead.append(el('h2', 'sa-card-title', '👥 ผู้ใช้งาน LINE ตามพื้นที่'), areaTotal);
    const areaBody = el('div', 'sa-area-users-body');
    areaBody.append(el('div', 'sa-card-meta', 'กำลังโหลด…'));
    areaCard.append(areaHead, areaBody);
    container.replaceChildren(grid, areaCard);

    function renderAreaError() {
      areaTotal.replaceChildren(el('span', 'sa-badge is-warn', 'ผิดพลาด'));
      areaBody.replaceChildren(el('div', 'sa-card-meta', 'โหลดข้อมูลผู้ใช้งานไม่สำเร็จ'));
    }

    function renderAreaUsers(data) {
      if (!data || data.error || !Array.isArray(data.areas)) {
        renderAreaError();
        return;
      }
      areaTotal.textContent = `รวม ${fmtNum(data.total || 0)} คน`;
      const general = Number(data.general) || 0;
      const active = data.areas.filter((a) => a.count > 0);
      const zero = data.areas.filter((a) => !(a.count > 0));
      if (!active.length && general === 0) {
        areaBody.replaceChildren(el('div', 'sa-card-meta', 'ยังไม่มีผู้ใช้งาน'));
        return;
      }
      const makeRow = (name, codes, count, cls) => {
        const tr = el('tr', cls || '');
        tr.append(el('td', '', name), el('td', '', codes), el('td', 'is-num', fmtNum(count)));
        return tr;
      };
      const codesText = (a) => (Array.isArray(a.codes) && a.codes.length ? a.codes.join(', ') : '–');
      const table = el('table', 'sa-area-table');
      const headRow = el('tr');
      headRow.append(el('th', '', 'พื้นที่'), el('th', '', 'รหัส'), el('th', 'is-num', 'จำนวนคน'));
      const thead = el('thead');
      thead.append(headRow);
      const tbody = el('tbody');
      active.forEach((a) => tbody.append(makeRow(a.name, codesText(a), a.count)));
      tbody.append(makeRow('ประชาชนทั่วไป', '–', general, 'sa-area-row-general'));
      const zeroBody = el('tbody', 'sa-area-zero-body');
      zeroBody.hidden = true;
      zero.forEach((a) => zeroBody.append(makeRow(a.name, codesText(a), 0)));
      table.append(thead, tbody, zeroBody);
      const wrap = el('div', 'sa-table-wrap');
      wrap.append(table);
      areaBody.replaceChildren(wrap);
      if (zero.length) {
        const showLabel = `แสดงพื้นที่ที่ยังไม่มีผู้ใช้ (${zero.length})`;
        const toggle = el('button', 'sa-area-toggle', showLabel);
        toggle.type = 'button';
        toggle.setAttribute('data-sa-action', 'toggle-zero-areas');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.addEventListener('click', () => {
          zeroBody.hidden = !zeroBody.hidden;
          toggle.setAttribute('aria-expanded', zeroBody.hidden ? 'false' : 'true');
          toggle.textContent = zeroBody.hidden ? showLabel : 'ซ่อนพื้นที่ที่ยังไม่มีผู้ใช้';
        });
        areaBody.append(toggle);
      }
    }

    apiJson('/api/waterresources/version').then((res) => {
      if (!res.ok) {
        waterCard.badge.className = 'sa-badge is-warn';
        waterCard.badge.textContent = 'ผิดพลาด';
        waterCard.val.textContent = '-';
        waterCard.meta.textContent = 'โหลดข้อมูลไม่สำเร็จ';
        return;
      }
      waterCard.badge.className = 'sa-badge is-ok';
      waterCard.badge.textContent = 'ปกติ';
      waterCard.val.textContent = `${fmtNum(res.body.count)} รายการ`;
      waterCard.meta.textContent = `อัปเดตล่าสุด: ${fmtDateTime(res.body.updatedAt || res.body.version)}`;
    }).catch(() => {
      waterCard.badge.className = 'sa-badge is-warn';
      waterCard.badge.textContent = 'ผิดพลาด';
      waterCard.val.textContent = '-';
    });

    apiJson('/api/agency-points/version').then((res) => {
      if (!res.ok) {
        agencyCard.badge.className = 'sa-badge is-warn';
        agencyCard.badge.textContent = 'ผิดพลาด';
        agencyCard.val.textContent = '-';
        agencyCard.meta.textContent = 'โหลดข้อมูลไม่สำเร็จ';
        return;
      }
      agencyCard.badge.className = 'sa-badge is-ok';
      agencyCard.badge.textContent = 'ปกติ';
      agencyCard.val.textContent = `${fmtNum(res.body.count)} รายการ`;
      agencyCard.meta.textContent = `อัปเดตล่าสุด: ${fmtDateTime(res.body.updatedAt || res.body.version)}`;
    }).catch(() => {
      agencyCard.badge.className = 'sa-badge is-warn';
      agencyCard.badge.textContent = 'ผิดพลาด';
      agencyCard.val.textContent = '-';
    });

    apiJson('/api/waterresources/activity?scope=province&period=month').then((res) => {
      if (!res.ok) {
        activityCard.badge.className = 'sa-badge is-warn';
        activityCard.badge.textContent = 'ผิดพลาด';
        activityCard.val.textContent = '-';
        activityCard.meta.textContent = 'โหลดข้อมูลไม่สำเร็จ';
        return;
      }
      activityCard.badge.className = 'sa-badge is-ok';
      activityCard.badge.textContent = 'ปกติ';
      activityCard.val.textContent = res.body.scope && res.body.scope.name ? res.body.scope.name : 'จังหวัดพะเยา';
      activityCard.meta.textContent = `อัปเดตล่าสุด: ${fmtDateTime(res.body.updatedAt)}`;
    }).catch(() => {
      activityCard.badge.className = 'sa-badge is-warn';
      activityCard.badge.textContent = 'ผิดพลาด';
      activityCard.val.textContent = '-';
    });

    apiJson('/api/admin/status', { auth: true }).then((res) => {
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      renderAreaUsers(res.ok && res.body ? res.body.lineAreaUsers : null);
      if (!res.ok || !res.body || !res.body.lineQuota) {
        quotaCard.badge.className = 'sa-badge is-warn';
        quotaCard.badge.textContent = 'ผิดพลาด';
        quotaCard.val.textContent = '-';
        quotaCard.meta.textContent = 'โหลดข้อมูลไม่สำเร็จ';
        return;
      }
      const q = res.body.lineQuota;
      if (!q.configured) {
        quotaCard.badge.className = 'sa-badge is-neutral';
        quotaCard.badge.textContent = 'ยังไม่ตั้งค่า';
        quotaCard.val.textContent = 'ไม่ได้ตั้งค่า';
        quotaCard.meta.textContent = 'ไม่พบ LINE_CHANNEL_ACCESS_TOKEN';
        return;
      }
      if (q.error) {
        quotaCard.badge.className = 'sa-badge is-warn';
        quotaCard.badge.textContent = 'เชื่อมต่อไม่ได้';
        quotaCard.val.textContent = '-';
        quotaCard.meta.textContent = 'LINE API ไม่พร้อมใช้งานชั่วคราว';
        return;
      }
      const hasLimit = typeof q.limit === 'number' && q.limit > 0;
      const used = typeof q.used === 'number' ? q.used : 0;
      const nearLimit = hasLimit && (used / q.limit) >= 0.8;
      if (nearLimit) {
        quotaCard.card.classList.add('is-warn');
        quotaCard.badge.className = 'sa-badge is-warn';
        quotaCard.badge.textContent = 'ใกล้เต็มโควตา';
      } else {
        quotaCard.badge.className = 'sa-badge is-ok';
        quotaCard.badge.textContent = 'ปกติ';
      }
      quotaCard.val.textContent = hasLimit ? `${fmtNum(used)} / ${fmtNum(q.limit)}` : `${fmtNum(used)} ข้อความ`;
      quotaCard.meta.textContent = q.type === 'limited' ? 'ประเภทโควตา: จำกัดต่อเดือน' : `ประเภท: ${q.type || 'ไม่ระบุ'}`;
    }).catch(() => {
      renderAreaError();
      quotaCard.badge.className = 'sa-badge is-warn';
      quotaCard.badge.textContent = 'ผิดพลาด';
      quotaCard.val.textContent = '-';
    });
  }

  function renderLinksView(container) {
    const linksCfg = (cfg && cfg.links) || {};
    const list = el('div', 'sa-card sa-link-list');

    SYSTEM_LINKS.forEach((item) => {
      const url = safeHttpUrl(linksCfg[item.key]);
      if (url && item.key === 'report') {
        list.append(makeReportRow(item, url));
      } else if (url) {
        const row = el('a', 'sa-link-card sa-link-row');
        row.href = url;
        row.target = '_blank';
        row.rel = 'noopener noreferrer';
        row.append(...linkRowText(item), linkAction(el('span', 'sa-link-open', 'เปิด ↗')));
        list.append(row);
      } else {
        const row = el('div', 'sa-link-card sa-link-row is-disabled');
        row.append(...linkRowText(item), linkAction(el('span', 'sa-badge is-neutral', 'ยังไม่ได้ตั้งลิงก์')));
        list.append(row);
      }
    });

    container.replaceChildren(list);
  }

  function linkAction(child) {
    const action = el('div', 'sa-link-action');
    action.append(child);
    return action;
  }

  function linkRowText(item) {
    const text = el('div', 'sa-link-text');
    text.append(el('div', 'sa-link-title', item.title), el('div', 'sa-card-meta', item.desc));
    return [el('span', 'sa-link-icon', item.icon), text];
  }

  // แถวรายงาน PDF: เลือกภาพรวมจังหวัด / อำเภอ / อปท. แล้วเปิด web app รายงานของพื้นที่นั้น (?type=&slug= แบบเดียวกับปุ่มรายงานใน LINE)
  function makeReportRow(item, baseUrl) {
    const row = el('div', 'sa-link-card sa-link-row sa-report-row');
    const select = el('select', 'sa-select sa-report-select');
    select.setAttribute('aria-label', 'เลือกพื้นที่ของรายงาน');
    const addOpt = (parent, type, slug, label) => {
      const opt = el('option', '', label);
      opt.value = `${type}:${slug}`;
      parent.append(opt);
    };
    addOpt(select, 'province', 'phayao', 'ภาพรวมจังหวัดพะเยา');
    const districts = (global.DistrictRoutes && global.DistrictRoutes.entries) || [];
    const authorities = (global.AuthorityRoutes && global.AuthorityRoutes.entries) || [];
    if (districts.length) {
      const g = el('optgroup', '');
      g.label = 'อำเภอ';
      districts.forEach((d) => addOpt(g, 'district', d.slug, 'อำเภอ' + d.district));
      select.append(g);
    }
    if (authorities.length) {
      const g = el('optgroup', '');
      g.label = 'อปท.';
      authorities.forEach((a) => addOpt(g, 'authority', a.slug, a.authority));
      select.append(g);
    }
    const open = el('button', 'sa-link-open sa-report-open', 'เปิด ↗');
    open.type = 'button';
    open.addEventListener('click', () => {
      const [type, slug] = select.value.split(':');
      const sep = baseUrl.includes('?') ? '&' : '?';
      global.open(`${baseUrl}${sep}type=${encodeURIComponent(type)}&slug=${encodeURIComponent(slug)}`, '_blank', 'noopener,noreferrer');
    });
    const action = el('div', 'sa-link-action');
    action.append(select, open);
    row.append(...linkRowText(item), action);
    return row;
  }

  function renderSoonView(container, item) {
    const card = el('section', 'sa-card');
    const title = el('h2', 'sa-card-title', `${item.icon} ${item.label}`);
    const desc = el('div', 'sa-card-meta', 'เปิดใช้ในรอบถัดไป');
    const badge = el('span', 'sa-badge is-soon', 'เร็ว ๆ นี้');
    card.append(title, desc, badge);
    container.replaceChildren(card);
  }

  // ตรวจรหัสที่ SA ตั้งเอง (กฎเดียวกับฝั่ง Netlify validateCustomPassword) — ว่าง = ให้ระบบสุ่ม
  function customPasswordError(value) {
    if (!value) return '';
    if (value !== value.trim()) return 'รหัสต้องไม่มีช่องว่างหน้า-หลัง';
    if (value.length < 6 || value.length > 128) return 'รหัสต้องยาว 6–128 ตัว';
    if (/^[=+\-@]/.test(value)) return 'รหัสห้ามขึ้นต้นด้วย = + - @';
    if (!/[A-Za-z\u0E00-\u0E7F]/.test(value) || !/[0-9]/.test(value)) return 'รหัสต้องมีทั้งตัวอักษรและตัวเลข';
    return '';
  }

  const PASSWORD_ERROR_TH = {
    password_spaces: 'รหัสต้องไม่มีช่องว่างหน้า-หลัง',
    password_length: 'รหัสต้องยาว 6–128 ตัว',
    password_formula: 'รหัสห้ามขึ้นต้นด้วย = + - @',
    password_letter_digit: 'รหัสต้องมีทั้งตัวอักษรและตัวเลข',
    password_invalid: 'รหัสไม่ถูกต้อง',
  };

  function buildPasswordField() {
    const wrap = el('div', 'sa-filter-field');
    wrap.setAttribute('data-sa-field', 'custom-password');
    const lbl = el('label', 'sa-field-lbl', 'ตั้งรหัสเอง (เว้นว่าง = ให้ระบบสุ่ม)');
    const row = el('div', 'sa-password-row');
    const input = el('input', 'sa-text-input');
    input.type = 'password';
    input.name = 'customPassword';
    input.autocomplete = 'new-password';
    input.maxLength = 128;
    input.placeholder = 'อย่างน้อย 6 ตัว มีทั้งตัวอักษรและตัวเลข';
    input.setAttribute('aria-label', 'ตั้งรหัสเอง');
    const toggle = el('button', 'sa-btn-ghost', '👁️');
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'แสดงหรือซ่อนรหัส');
    toggle.addEventListener('click', () => {
      input.type = input.type === 'password' ? 'text' : 'password';
    });
    row.append(input, toggle);
    wrap.append(lbl, row);
    return { wrap, input };
  }

  function openConfirmModal({ modalId, title, message, confirmLabel = 'ยืนยัน', reasonPlaceholder, passwordField = false, onConfirm }) {
    const prev = document.querySelector('.sa-modal-backdrop');
    if (prev) prev.remove();

    const backdrop = el('div', 'sa-modal-backdrop');
    const dialog = el('div', 'sa-modal-card');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    if (modalId) dialog.setAttribute('data-sa-modal', modalId);

    const h2 = el('h2', 'sa-card-title', title);
    const body = el('p', 'sa-gate-desc', message);
    body.style.margin = '0';

    let reasonInput = null;
    if (reasonPlaceholder) {
      reasonInput = el('textarea', 'sa-textarea');
      reasonInput.placeholder = reasonPlaceholder;
      reasonInput.maxLength = 300;
      reasonInput.setAttribute('aria-label', title);
    }

    const pw = passwordField ? buildPasswordField() : null;

    const errBox = el('div', 'sa-msg');
    errBox.setAttribute('role', 'status');
    errBox.setAttribute('aria-live', 'polite');

    const actions = el('div', 'sa-modal-actions');
    const cancelBtn = el('button', 'sa-btn-ghost', 'ยกเลิก');
    cancelBtn.type = 'button';
    const confirmBtn = el('button', 'sa-btn-danger', confirmLabel);
    confirmBtn.type = 'button';

    const close = () => {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') close();
    };

    cancelBtn.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    document.addEventListener('keydown', onEsc);

    confirmBtn.addEventListener('click', async () => {
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;
      errBox.textContent = '';
      try {
        const reasonVal = reasonInput ? reasonInput.value.trim() : '';
        const pwVal = pw ? pw.input.value : '';
        const pwErr = pw ? customPasswordError(pwVal) : '';
        if (pwErr) {
          errBox.textContent = pwErr;
          return;
        }
        await onConfirm({
          close,
          setError: (t) => { errBox.textContent = t; },
          reason: reasonVal,
          password: pwVal,
        });
      } finally {
        if (backdrop.isConnected) {
          confirmBtn.disabled = false;
          cancelBtn.disabled = false;
        }
      }
    });

    actions.append(cancelBtn, confirmBtn);
    dialog.append(h2, body);
    if (reasonInput) dialog.append(reasonInput);
    if (pw) dialog.append(pw.wrap);
    dialog.append(errBox, actions);
    backdrop.append(dialog);
    document.body.append(backdrop);
    if (reasonInput) reasonInput.focus();
    else cancelBtn.focus();
  }

  function copyWithFeedback(button, text, doneLabel) {
    const orig = button.textContent;
    const finish = (ok) => {
      button.textContent = ok ? doneLabel : 'คัดลอกไม่สำเร็จ';
      setTimeout(() => {
        if (button.isConnected) button.textContent = orig;
      }, 1800);
    };
    if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.writeText === 'function') {
      global.navigator.clipboard.writeText(text).then(() => finish(true), () => finish(false));
    } else {
      finish(false);
    }
  }

  function formatAddedBy(val) {
    if (!val || val === 'script') return 'CLI Script';
    if (val === 'legacy') return 'ระบบเดิม';
    return val;
  }

  function renderAdminsView(container) {
    const wrap = el('div', 'sa-admins-wrap');

    const topCard = el('section', 'sa-card');
    const bar = el('div', 'sa-admins-bar');
    const heading = el('div', 'sa-admins-heading');
    const title = el('h2', 'sa-card-title', '🛡️ ผู้ดูแลระบบ (SA)');
    const summary = el('div', 'sa-card-meta', 'กำลังโหลดข้อมูล…');
    heading.append(title, summary);

    const addBtn = el('button', 'sa-btn-primary', '➕ เพิ่ม SA');
    addBtn.type = 'button';
    addBtn.disabled = true;
    bar.append(heading, addBtn);

    const statusMsg = el('div', 'sa-msg');
    statusMsg.setAttribute('role', 'status');
    statusMsg.setAttribute('aria-live', 'polite');

    topCard.append(bar, statusMsg);

    const revealSlot = el('div');
    const adminsCard = el('section', 'sa-card');
    adminsCard.setAttribute('data-sa-card', 'admins-list');
    const adminsTitle = el('h2', 'sa-card-title', 'รายชื่อผู้ดูแลระบบ');
    const adminsBody = el('div', 'sa-admin-list', 'กำลังโหลดข้อมูล…');
    adminsCard.append(adminsTitle, adminsBody);

    const invitesCard = el('section', 'sa-card');
    invitesCard.setAttribute('data-sa-card', 'invites-list');
    const invitesTitle = el('h2', 'sa-card-title', 'รหัสเชิญที่ยังไม่ถูกใช้ (0/5)');
    const invitesBody = el('div', 'sa-invite-list', 'กำลังโหลดข้อมูล…');
    invitesCard.append(invitesTitle, invitesBody);

    wrap.append(topCard, revealSlot, adminsCard, invitesCard);
    container.replaceChildren(wrap);

    function renderInviteReveal(inv) {
      const box = el('section', 'sa-card sa-invite-reveal');
      box.setAttribute('data-sa-card', 'invite-reveal');

      const rHead = el('div', 'sa-reveal-head');
      const rTitle = el('h2', 'sa-card-title', '🔑 รหัสเชิญใหม่ (แสดงครั้งเดียว)');
      const closeBtn = el('button', 'sa-btn-ghost', 'ปิด');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', () => { revealSlot.replaceChildren(); });
      rHead.append(rTitle, closeBtn);

      const codeRow = el('div', 'sa-code-row');
      const codeEl = el('code', 'sa-code-box', inv.code);
      const copyCodeBtn = el('button', 'sa-btn-primary', '📋 คัดลอกรหัส');
      copyCodeBtn.type = 'button';
      copyCodeBtn.addEventListener('click', () => copyWithFeedback(copyCodeBtn, inv.code, 'คัดลอกรหัสแล้ว ✓'));
      codeRow.append(codeEl, copyCodeBtn);

      const shareUrl = `${global.location.origin}/admin/`;
      const urlRow = el('div', 'sa-code-row');
      const urlMeta = el('span', 'sa-card-meta', `ลิงก์เข้าใช้งาน: ${shareUrl}`);
      const copyUrlBtn = el('button', 'sa-btn-ghost', '🔗 คัดลอกลิงก์');
      copyUrlBtn.type = 'button';
      copyUrlBtn.addEventListener('click', () => copyWithFeedback(copyUrlBtn, shareUrl, 'คัดลอกลิงก์แล้ว ✓'));
      urlRow.append(urlMeta, copyUrlBtn);

      const note = el('div', 'sa-card-meta', `ใช้ได้ครั้งเดียว · หมดอายุอัตโนมัติใน 24 ชม. (${fmtDateTime(inv.expiresAt)})`);
      box.append(rHead, codeRow, urlRow, note);
      revealSlot.replaceChildren(box);
    }

    function renderAdminsList(admins) {
      if (!admins.length) {
        adminsBody.replaceChildren(el('div', 'sa-empty', 'ไม่พบข้อมูลผู้ดูแลระบบ'));
        return;
      }
      const rows = admins.map((a) => {
        const row = el('div', 'sa-admin-row');
        row.setAttribute('data-sa-admin-id', a.id || '');

        const left = el('div', 'sa-admin-main');
        const pic = safeHttpUrl(a.picture);
        if (pic) {
          const img = document.createElement('img');
          img.className = 'sa-avatar';
          img.src = pic;
          img.alt = '';
          img.referrerPolicy = 'no-referrer';
          left.append(img);
        } else {
          const fallback = el('div', 'sa-avatar', '🛡️');
          fallback.setAttribute('aria-hidden', 'true');
          left.append(fallback);
        }

        const info = el('div', 'sa-admin-info');
        const nameLine = el('div', 'sa-admin-name');
        nameLine.append(document.createTextNode(a.name || 'ผู้ดูแลระบบ'));
        if (a.self) {
          nameLine.append(el('span', 'sa-badge is-ok', 'คุณ'));
        }
        if (a.protected) {
          nameLine.append(el('span', 'sa-badge', 'ผู้ดูแลหลัก'));
        }
        const meta1 = el('div', 'sa-card-meta', `LINE ID: ${a.maskedUserId || '-'} · เพิ่มโดย: ${formatAddedBy(a.addedBy)}`);
        const meta2 = el('div', 'sa-card-meta', `ยืนยันสิทธิ์: ${fmtDateTime(a.boundAt)} · เข้าล่าสุด: ${fmtDateTime(a.lastLoginAt)}`);
        info.append(nameLine, meta1, meta2);
        left.append(info);
        row.append(left);

        // แสดงปุ่มตามสิทธิ์จาก API: ถอดตัวเองไม่ได้ และถอดผู้ดูแลหลัก (ผูกด้วยสคริปต์) ไม่ได้
        if (a.removable === true) {
          const rmBtn = el('button', 'sa-btn-danger-outline', 'ถอดสิทธิ์');
          rmBtn.type = 'button';
          rmBtn.addEventListener('click', () => {
            openConfirmModal({
              title: 'ยืนยันการถอดสิทธิ์',
              message: `ถอด "${a.name || a.maskedUserId}" ออกจากผู้ดูแลระบบ? คนนี้จะเข้าหน้านี้ไม่ได้อีก จนกว่าจะได้รหัสเชิญใหม่`,
              confirmLabel: 'ถอดสิทธิ์',
              onConfirm: async ({ close, setError }) => {
                const res = await apiJson('/api/admin/admins', {
                  method: 'POST',
                  auth: true,
                  body: { action: 'remove', id: a.id },
                });
                if (res.status === 401) {
                  close();
                  handleUnauthorized();
                  return;
                }
                if (res.status === 403) {
                  close();
                  boot();
                  return;
                }
                if (!res.ok) {
                  const err = res.body && res.body.error;
                  if (res.status === 409 && err === 'last_admin') {
                    setError('ต้องมีผู้ดูแลระบบอย่างน้อย 1 คน');
                  } else if (res.status === 409 && err === 'cannot_remove_self') {
                    setError('ถอดสิทธิ์ตัวเองไม่ได้');
                  } else if (res.status === 409 && err === 'protected_admin') {
                    setError('ผู้ดูแลหลักถอดจากหน้านี้ไม่ได้');
                  } else {
                    setError('ไม่สามารถถอดสิทธิ์ได้ กรุณาลองใหม่');
                  }
                  return;
                }
                close();
                loadData();
              },
            });
          });
          row.append(rmBtn);
        }

        return row;
      });
      adminsBody.replaceChildren(...rows);
    }

    function renderInvitesList(invites) {
      invitesTitle.textContent = `รหัสเชิญที่ยังไม่ถูกใช้ (${invites.length}/5)`;
      if (!invites.length) {
        invitesBody.replaceChildren(el('div', 'sa-empty', 'ไม่มีรหัสเชิญที่รอใช้งาน'));
        return;
      }
      const rows = invites.map((inv) => {
        const row = el('div', 'sa-invite-row');
        row.setAttribute('data-sa-invite-id', inv.id || '');

        const info = el('div', 'sa-admin-info');
        const head = el('div', 'sa-admin-name');
        head.append(el('span', 'sa-badge is-soon', 'รอใช้งาน'), document.createTextNode(`รหัสอ้างอิง #${inv.id}`));
        const expText = inv.expiresAt ? `หมดอายุ: ${fmtDateTime(inv.expiresAt)}` : 'ไม่หมดอายุ (CLI)';
        const meta = el('div', 'sa-card-meta', `สร้างโดย: ${formatAddedBy(inv.createdBy)} · สร้างเมื่อ: ${fmtDateTime(inv.createdAt)} · ${expText}`);
        info.append(head, meta);

        const revBtn = el('button', 'sa-btn-danger-outline', 'ยกเลิก');
        revBtn.type = 'button';
        revBtn.addEventListener('click', () => {
          openConfirmModal({
            title: 'ยืนยันการยกเลิกรหัสเชิญ',
            message: `ต้องการยกเลิกรหัสเชิญ #${inv.id} ใช่หรือไม่? รหัสนี้จะไม่สามารถใช้งานได้อีก`,
            confirmLabel: 'ยกเลิกรหัส',
            onConfirm: async ({ close, setError }) => {
              const res = await apiJson('/api/admin/invites', {
                method: 'POST',
                auth: true,
                body: { action: 'revoke', id: inv.id },
              });
              if (res.status === 401) {
                close();
                handleUnauthorized();
                return;
              }
              if (res.status === 403) {
                close();
                boot();
                return;
              }
              if (!res.ok) {
                setError('ไม่สามารถยกเลิกรหัสเชิญได้ กรุณาลองใหม่');
                return;
              }
              close();
              loadData();
            },
          });
        });

        row.append(info, revBtn);
        return row;
      });
      invitesBody.replaceChildren(...rows);
    }

    async function loadData() {
      statusMsg.textContent = '';
      addBtn.disabled = true;
      try {
        const res = await apiJson('/api/admin/admins', { auth: true });
        if (!container.isConnected) return;
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (res.status === 403) {
          boot();
          return;
        }
        if (!res.ok || !res.body) {
          throw new Error('load failed');
        }
        const admins = Array.isArray(res.body.admins) ? res.body.admins : [];
        const invites = Array.isArray(res.body.invites) ? res.body.invites : [];
        summary.textContent = `ผู้ดูแลระบบทั้งหมด ${admins.length} คน · รหัสเชิญค้างอยู่ ${invites.length}/5`;
        addBtn.disabled = false;
        renderAdminsList(admins);
        renderInvitesList(invites);
      } catch (_) {
        if (!container.isConnected) return;
        summary.textContent = 'โหลดข้อมูลไม่สำเร็จ';
        statusMsg.textContent = 'ไม่สามารถโหลดรายชื่อผู้ดูแลระบบได้';
        const retryBtn = el('button', 'sa-btn-ghost', 'ลองใหม่');
        retryBtn.type = 'button';
        retryBtn.addEventListener('click', loadData);
        adminsBody.replaceChildren(retryBtn);
        invitesBody.replaceChildren(el('div', 'sa-empty', '-'));
      }
    }

    addBtn.addEventListener('click', async () => {
      addBtn.disabled = true;
      statusMsg.textContent = '';
      try {
        const res = await apiJson('/api/admin/invites', {
          method: 'POST',
          auth: true,
          body: { action: 'create' },
        });
        if (!container.isConnected) return;
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (res.status === 403) {
          boot();
          return;
        }
        if (res.status === 409 && res.body && res.body.error === 'too_many_invites') {
          statusMsg.textContent = 'มีรหัสเชิญค้างอยู่ครบ 5 รหัสแล้ว กรุณายกเลิกรหัสเก่าก่อน';
          addBtn.disabled = false;
          return;
        }
        if (!res.ok || !res.body || !res.body.code) {
          statusMsg.textContent = 'สร้างรหัสเชิญไม่สำเร็จ กรุณาลองใหม่';
          addBtn.disabled = false;
          return;
        }
        renderInviteReveal(res.body);
        loadData();
      } catch (_) {
        if (!container.isConnected) return;
        statusMsg.textContent = 'เชื่อมต่อระบบไม่สำเร็จ กรุณาลองใหม่';
        addBtn.disabled = false;
      }
    });

    loadData();
  }

  function renderDeletesView(container) {
    const wrap = el('div', 'sa-admins-wrap');

    const topCard = el('section', 'sa-card');
    const bar = el('div', 'sa-admins-bar');
    const heading = el('div', 'sa-admins-heading');
    const title = el('h2', 'sa-card-title', '🗑️ คำขอลบข้อมูลแหล่งน้ำ');
    const summary = el('div', 'sa-card-meta', 'กำลังโหลด… (อาจใช้เวลาหลายวินาที)');
    heading.append(title, summary);

    const refreshBtn = el('button', 'sa-btn-ghost', '🔄 รีเฟรช');
    refreshBtn.type = 'button';
    bar.append(heading, refreshBtn);

    const feedbackSlot = el('div');
    topCard.append(bar, feedbackSlot);

    const listCard = el('section', 'sa-card');
    listCard.setAttribute('data-sa-card', 'deletes-list');
    const listBody = el('div', 'sa-delete-list', 'กำลังโหลด… (อาจใช้เวลาหลายวินาที)');
    listCard.append(listBody);

    wrap.append(topCard, listCard);
    container.replaceChildren(wrap);

    function showBanner(kind, text) {
      if (!text) {
        feedbackSlot.replaceChildren();
        return;
      }
      const cls = kind === 'ok' ? 'sa-strip is-ok' : 'sa-strip is-warn';
      const box = el('div', cls, text);
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      feedbackSlot.replaceChildren(box);
    }

    // GAS อาจทำงานเสร็จแล้วแต่ตอบช้าเกิน 9 วินาที (หรือหลุดกลางทาง) — ผลไม่แน่นอน ต้องเช็กรายการจริงก่อนแจ้ง
    function isUncertainResult(res) {
      const err = res && res.body && res.body.error;
      // 5xx ทุกแบบ: รวมกรณีฟังก์ชันถูกตัดที่ 10 วินาที (ตรวจ LINE + รอ GAS 9 วินาที) ซึ่งตอบเป็น 500
      if (err === 'gas_not_configured') return false;
      return res.status >= 500 || err === 'timeout' || err === 'gas_error';
    }

    async function reconcileAfterSlow(item, okText, failText) {
      showBanner('warn', 'ระบบหลังบ้านตอบช้า กำลังตรวจสอบผล…');
      const items = await loadDeletes(true);
      if (!container.isConnected) return;
      if (!Array.isArray(items)) {
        showBanner('warn', 'ระบบหลังบ้านตอบช้า ยังยืนยันผลไม่ได้ กรุณากดรีเฟรชเพื่อตรวจสอบ');
        return;
      }
      const stillPending = items.some((x) => x && x.requestId === item.requestId);
      showBanner(stillPending ? 'warn' : 'ok', stillPending ? failText : okText);
    }

    function renderItems(items) {
      summary.textContent = `คำขอลบที่รอตรวจสอบ ${items.length} รายการ`;
      setPendingDeleteCount(items.length);
      if (!items.length) {
        listBody.replaceChildren(el('div', 'sa-empty', 'ไม่มีคำขอลบที่รอตรวจ'));
        return;
      }
      const cards = items.map((item) => {
        const card = el('article', 'sa-delete-card');
        card.setAttribute('data-sa-request-id', item.requestId || '');

        const head = el('div', 'sa-log-head');
        const headLeft = el('div', 'sa-log-head-left');
        headLeft.append(
          el('span', 'sa-badge is-warn', 'รอตรวจสอบ'),
          el('strong', '', item.waterName || item.waterSourceId || '-'),
        );
        head.append(headLeft, el('span', 'sa-log-time', `#${item.requestId || '-'}`));

        const loc = `ต.${item.tambon || '-'}${item.moo ? ` ม.${item.moo}` : ''} · รหัสแหล่งน้ำ: ${item.waterSourceId || '-'}`;
        const meta1 = el('div', 'sa-card-meta', loc);
        const meta2 = el('div', 'sa-card-meta', `ผู้แจ้ง: ${item.requestedBy || '-'} · แจ้งเมื่อ: ${fmtDateTime(item.requestedAt)}`);
        const reasonLine = el('div', 'sa-card-meta', `เหตุผลที่ขอลบ: ${item.reason || '-'}`);

        const actions = el('div', 'sa-delete-actions');
        const approveBtn = el('button', 'sa-btn-danger', 'อนุมัติลบ');
        approveBtn.type = 'button';
        approveBtn.addEventListener('click', () => {
          openConfirmModal({
            title: 'ยืนยันการอนุมัติลบแหล่งน้ำ',
            message: 'ลบแหล่งน้ำนี้ถาวร ข้อมูลจะถูกย้ายไปเก็บใน DeletedWaterResources',
            confirmLabel: 'อนุมัติลบ',
            onConfirm: async ({ close, setError }) => {
              const res = await apiJson('/api/admin/deletes', {
                method: 'POST',
                auth: true,
                body: { action: 'approve', requestId: item.requestId },
              });
              if (res.status === 401) {
                close();
                handleUnauthorized();
                return;
              }
              if (res.status === 403) {
                close();
                boot();
                return;
              }
              if (res.status === 409) {
                close();
                showBanner('warn', 'คำขอนี้ถูกดำเนินการแล้ว');
                loadDeletes(true);
                return;
              }
              if (!res.ok) {
                if (isUncertainResult(res)) {
                  close();
                  reconcileAfterSlow(item, `อนุมัติลบ "${item.waterName || item.waterSourceId}" เรียบร้อยแล้ว`, 'ไม่สามารถอนุมัติคำขอลบได้ กรุณาลองใหม่');
                  return;
                }
                setError(`ไม่สามารถอนุมัติคำขอลบได้ กรุณาลองใหม่ (รหัส ${res.status}${res.body && res.body.error ? ` ${res.body.error}` : ''})`);
                return;
              }
              close();
              showBanner('ok', `อนุมัติลบ "${item.waterName || item.waterSourceId}" เรียบร้อยแล้ว`);
              loadDeletes(true);
            },
          });
        });

        const rejectBtn = el('button', 'sa-btn-ghost', 'ไม่อนุมัติ');
        rejectBtn.type = 'button';
        rejectBtn.addEventListener('click', () => {
          openConfirmModal({
            title: 'ไม่อนุมัติคำขอลบ',
            message: `ระบุเหตุผลที่ไม่อนุมัติคำขอ "${item.waterName || item.waterSourceId || item.requestId}"`,
            confirmLabel: 'ยืนยันไม่อนุมัติ',
            reasonPlaceholder: 'ระบุเหตุผลที่ไม่อนุมัติ (จำเป็น, สูงสุด 300 ตัวอักษร)',
            onConfirm: async ({ close, setError, reason }) => {
              if (!reason) {
                setError('กรุณาระบุเหตุผลที่ไม่อนุมัติ');
                return;
              }
              const res = await apiJson('/api/admin/deletes', {
                method: 'POST',
                auth: true,
                body: { action: 'reject', requestId: item.requestId, reason },
              });
              if (res.status === 401) {
                close();
                handleUnauthorized();
                return;
              }
              if (res.status === 403) {
                close();
                boot();
                return;
              }
              if (res.status === 409) {
                close();
                showBanner('warn', 'คำขอนี้ถูกดำเนินการแล้ว');
                loadDeletes(true);
                return;
              }
              if (!res.ok) {
                if (isUncertainResult(res)) {
                  close();
                  reconcileAfterSlow(item, `บันทึกไม่อนุมัติคำขอ #${item.requestId} เรียบร้อยแล้ว`, 'ไม่สามารถบันทึกผลการพิจารณาได้ กรุณาลองใหม่');
                  return;
                }
                setError(`ไม่สามารถบันทึกผลการพิจารณาได้ กรุณาลองใหม่ (รหัส ${res.status}${res.body && res.body.error ? ` ${res.body.error}` : ''})`);
                return;
              }
              close();
              showBanner('ok', `บันทึกไม่อนุมัติคำขอ #${item.requestId} เรียบร้อยแล้ว`);
              loadDeletes(true);
            },
          });
        });

        actions.append(approveBtn, rejectBtn);
        card.append(head, meta1, meta2, reasonLine, actions);
        return card;
      });
      listBody.replaceChildren(...cards);
    }

    async function loadDeletes(keepBanner = false) {
      if (!keepBanner) showBanner('', '');
      refreshBtn.disabled = true;
      summary.textContent = 'กำลังโหลด… (อาจใช้เวลาหลายวินาที)';
      listBody.replaceChildren(el('div', 'sa-empty', 'กำลังโหลด… (อาจใช้เวลาหลายวินาที)'));
      try {
        const res = await apiJson('/api/admin/deletes', { auth: true });
        if (!container.isConnected) return;
        refreshBtn.disabled = false;
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (res.status === 403) {
          boot();
          return;
        }
        if (!res.ok || !res.body) {
          const err = res.body && res.body.error;
          const msg = err === 'gas_not_configured'
            ? 'ยังไม่ได้ตั้งค่าเชื่อมต่อ Google Apps Script'
            : err === 'timeout'
              ? 'เชื่อมต่อระบบหลังบ้านช้าเกินกำหนด (9 วินาที)'
              : 'ไม่สามารถโหลดคำขอลบได้';
          summary.textContent = msg;
          const retryBtn = el('button', 'sa-btn-ghost', 'ลองใหม่');
          retryBtn.type = 'button';
          retryBtn.addEventListener('click', () => loadDeletes(false));
          listBody.replaceChildren(el('div', 'sa-msg', msg), retryBtn);
          return;
        }
        const list = Array.isArray(res.body.items) ? res.body.items : [];
        renderItems(list);
        return list;
      } catch (_) {
        if (!container.isConnected) return;
        refreshBtn.disabled = false;
        summary.textContent = 'เชื่อมต่อระบบไม่สำเร็จ';
        const retryBtn = el('button', 'sa-btn-ghost', 'ลองใหม่');
        retryBtn.type = 'button';
        retryBtn.addEventListener('click', () => loadDeletes(false));
        listBody.replaceChildren(el('div', 'sa-msg', 'เชื่อมต่อระบบไม่สำเร็จ'), retryBtn);
      }
    }

    refreshBtn.addEventListener('click', () => loadDeletes(false));
    loadDeletes(false);
  }

  function bkkYmd(offsetDays = 0) {
    const bkkMs = Date.now() + 7 * 3600 * 1000 + offsetDays * 86400 * 1000;
    const d = new Date(bkkMs);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }

  function logBadgeClass(actionLabel) {
    if (actionLabel === 'เพิ่ม' || actionLabel === 'ผูก SA' || actionLabel === 'เข้าระบบ admin') return 'is-ok';
    if (actionLabel === 'อนุมัติลบ' || actionLabel === 'ลบ' || actionLabel === 'ถอด SA' || actionLabel === 'ไม่อนุมัติ') return 'is-warn';
    return 'is-soon';
  }

  function formatChangeLine(c) {
    if (c.field === 'เบอร์โทร' && (c.from === null || c.from === undefined) && (c.to === null || c.to === undefined)) {
      return 'เบอร์โทร: แก้เบอร์โทร';
    }
    const fromTxt = c.from === null || c.from === undefined || c.from === '' ? '-' : String(c.from);
    const toTxt = c.to === null || c.to === undefined || c.to === '' ? '-' : String(c.to);
    return `${c.field || 'ข้อมูล'}: ${fromTxt} → ${toTxt}`;
  }

  function renderLogView(container) {
    const wrap = el('div', 'sa-admins-wrap');

    const topCard = el('section', 'sa-card');
    const title = el('h2', 'sa-card-title', '📜 ประวัติการทำงาน (Log)');
    const noteStrip = el('div', 'sa-strip is-info', 'ℹ️ ประวัติระบบประปาจะเพิ่มในรอบรวมบัญชี');

    const form = el('form', '');
    const grid = el('div', 'sa-filter-grid');

    function makeField(labelText, control) {
      const f = el('div', 'sa-filter-field');
      const l = el('label', 'sa-field-lbl', labelText);
      l.style.marginBottom = '0';
      f.append(l, control);
      return f;
    }

    const systemSel = el('select', 'sa-select');
    systemSel.name = 'system';
    [['all', 'ทั้งหมด'], ['water', 'แหล่งน้ำ'], ['admin', 'หน้า admin']].forEach(([v, t]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      systemSel.append(o);
    });

    const actionSel = el('select', 'sa-select');
    actionSel.name = 'action';
    [['all', 'ทั้งหมด'], ...LOG_ACTIONS.map((a) => [a, a])].forEach(([v, t]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      actionSel.append(o);
    });

    const districtSel = el('select', 'sa-select');
    districtSel.name = 'district';
    const dAll = document.createElement('option');
    dAll.value = '';
    dAll.textContent = 'ทุกอำเภอ';
    districtSel.append(dAll);
    Object.keys(DISTRICT_TAMBONS).forEach((d) => {
      const o = document.createElement('option');
      o.value = d;
      o.textContent = d;
      districtSel.append(o);
    });

    const tambonSel = el('select', 'sa-select');
    tambonSel.name = 'tambon';
    function populateTambons(district) {
      tambonSel.replaceChildren();
      const first = document.createElement('option');
      first.value = '';
      first.textContent = 'ทุกตำบล';
      tambonSel.append(first);
      const list = district && DISTRICT_TAMBONS[district]
        ? DISTRICT_TAMBONS[district]
        : Object.values(DISTRICT_TAMBONS).flat();
      list.forEach((t) => {
        const o = document.createElement('option');
        o.value = t;
        o.textContent = t;
        tambonSel.append(o);
      });
    }
    populateTambons('');
    districtSel.addEventListener('change', () => {
      populateTambons(districtSel.value);
    });

    const sinceIn = el('input', 'sa-text-input');
    sinceIn.type = 'date';
    sinceIn.name = 'since';
    sinceIn.value = bkkYmd(-30);

    const untilIn = el('input', 'sa-text-input');
    untilIn.type = 'date';
    untilIn.name = 'until';
    untilIn.value = bkkYmd(0);

    const qIn = el('input', 'sa-text-input');
    qIn.type = 'search';
    qIn.name = 'q';
    qIn.placeholder = 'ค้นชื่อแหล่งน้ำ / ผู้ทำรายการ…';

    const filterBtn = el('button', 'sa-btn-primary', 'ค้นหา');
    filterBtn.type = 'submit';
    const resetBtn = el('button', 'sa-btn-ghost', 'ล้างตัวกรอง');
    resetBtn.type = 'button';

    grid.append(
      makeField('ระบบ', systemSel),
      makeField('การกระทำ', actionSel),
      makeField('อำเภอ', districtSel),
      makeField('ตำบล', tambonSel),
      makeField('จากวันที่', sinceIn),
      makeField('ถึงวันที่', untilIn),
      makeField('ค้นหา', qIn),
    );
    const actionsRow = el('div', 'sa-filter-actions');
    actionsRow.style.marginTop = '10px';
    actionsRow.append(filterBtn, resetBtn);
    form.append(grid, actionsRow);

    const stripsSlot = el('div');
    stripsSlot.style.display = 'flex';
    stripsSlot.style.flexDirection = 'column';
    stripsSlot.style.gap = '6px';

    topCard.append(title, noteStrip, form, stripsSlot);

    const listCard = el('section', 'sa-card');
    listCard.setAttribute('data-sa-card', 'log-list');
    const listBody = el('div', 'sa-log-list', 'กำลังโหลด… (อาจใช้เวลาหลายวินาที)');
    const loadMoreBtn = el('button', 'sa-btn-ghost', 'โหลดเพิ่ม');
    loadMoreBtn.type = 'button';
    loadMoreBtn.style.display = 'none';
    loadMoreBtn.style.alignSelf = 'center';
    listCard.append(listBody, loadMoreBtn);

    wrap.append(topCard, listCard);
    container.replaceChildren(wrap);

    let nextCursor = null;
    let loading = false;

    function renderLogRowNode(row) {
      const card = el('article', 'sa-log-row');
      const head = el('div', 'sa-log-head');
      const left = el('div', 'sa-log-head-left');
      left.append(
        el('span', `sa-badge ${logBadgeClass(row.action)}`, row.action || '-'),
        el('span', 'sa-badge is-neutral', row.system === 'admin' ? 'หน้า admin' : 'แหล่งน้ำ'),
      );
      head.append(left, el('span', 'sa-log-time', fmtDateTime(row.at)));

      const actorDisplay = [
        row.actorName || row.actorAccount || '-',
        row.actorMasked ? `(${row.actorMasked})` : '',
        row.actorAccount && row.actorName ? `· ${row.actorAccount}` : '',
      ].filter(Boolean).join(' ');
      const actorLine = el('div', 'sa-card-meta', `ผู้ทำรายการ: ${actorDisplay}`);

      card.append(head, actorLine);

      const tgt = row.target || {};
      if (tgt.name || tgt.id || tgt.tambon) {
        const tgtParts = [
          tgt.name || tgt.id || '-',
          tgt.id && tgt.name ? `(${tgt.id})` : '',
          tgt.tambon ? `ต.${tgt.tambon}` : '',
          tgt.district ? `อ.${tgt.district}` : '',
        ].filter(Boolean).join(' ');
        card.append(el('div', 'sa-card-meta', `เป้าหมาย: ${tgtParts}`));
      }

      if (row.note) {
        card.append(el('div', 'sa-card-meta', `รายละเอียด: ${row.note}`));
      }

      if (Array.isArray(row.changes) && row.changes.length > 0) {
        const det = document.createElement('details');
        det.className = 'sa-log-changes';
        const sum = document.createElement('summary');
        sum.textContent = `รายละเอียดการแก้ไข (${row.changes.length} ฟิลด์)`;
        det.append(sum);
        row.changes.forEach((c) => {
          det.append(el('div', 'sa-log-change-item', formatChangeLine(c)));
        });
        card.append(det);
      }

      return card;
    }

    async function fetchLogPage(append = false) {
      if (loading) return;
      loading = true;
      filterBtn.disabled = true;
      loadMoreBtn.disabled = true;
      if (!append) {
        stripsSlot.replaceChildren();
        loadMoreBtn.style.display = 'none';
        listBody.replaceChildren(el('div', 'sa-empty', 'กำลังโหลด… (อาจใช้เวลาหลายวินาที)'));
      }

      const params = new URLSearchParams();
      if (sinceIn.value) params.set('since', sinceIn.value);
      if (untilIn.value) params.set('until', untilIn.value);
      if (systemSel.value && systemSel.value !== 'all') params.set('system', systemSel.value);
      if (actionSel.value && actionSel.value !== 'all') params.set('action', actionSel.value);
      if (districtSel.value) params.set('district', districtSel.value);
      if (tambonSel.value) params.set('tambon', tambonSel.value);
      if (qIn.value.trim()) params.set('q', qIn.value.trim());
      if (append && nextCursor) params.set('cursor', nextCursor);

      try {
        const res = await apiJson(`/api/admin/log?${params.toString()}`, { auth: true });
        if (!container.isConnected) return;
        loading = false;
        filterBtn.disabled = false;
        loadMoreBtn.disabled = false;

        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (res.status === 403) {
          boot();
          return;
        }
        if (!res.ok || !res.body) {
          const msg = res.body && res.body.error === 'invalid_window'
            ? 'ช่วงวันที่เกิน 90 วัน กรุณาลดช่วงวันที่'
            : 'ไม่สามารถโหลดประวัติได้';
          const retryBtn = el('button', 'sa-btn-ghost', 'ลองใหม่');
          retryBtn.type = 'button';
          retryBtn.addEventListener('click', () => fetchLogPage(append));
          if (!append) listBody.replaceChildren(el('div', 'sa-msg', msg), retryBtn);
          else stripsSlot.replaceChildren(el('div', 'sa-strip is-warn', msg));
          return;
        }

        const strips = [];
        if (res.body.sources && res.body.sources.sheet !== 'ok') {
          strips.push(el('div', 'sa-strip is-warn', '⚠️ ดึงประวัติจากชีตไม่ได้ แสดงเฉพาะประวัติหน้า admin'));
        }
        if (res.body.capped) {
          strips.push(el('div', 'sa-strip is-info', 'ℹ️ แสดงเฉพาะ 3,000 รายการล่าสุดในช่วงนี้ — ลดช่วงวันที่'));
        }
        if (!append) stripsSlot.replaceChildren(...strips);

        const items = Array.isArray(res.body.items) ? res.body.items : [];
        const nodes = items.map(renderLogRowNode);
        if (append) {
          listBody.append(...nodes);
        } else if (nodes.length === 0) {
          listBody.replaceChildren(el('div', 'sa-empty', 'ไม่พบประวัติที่ตรงกับเงื่อนไข'));
        } else {
          listBody.replaceChildren(...nodes);
        }

        nextCursor = res.body.nextCursor || null;
        loadMoreBtn.style.display = nextCursor ? 'inline-flex' : 'none';
      } catch (_) {
        if (!container.isConnected) return;
        loading = false;
        filterBtn.disabled = false;
        loadMoreBtn.disabled = false;
        const retryBtn = el('button', 'sa-btn-ghost', 'ลองใหม่');
        retryBtn.type = 'button';
        retryBtn.addEventListener('click', () => fetchLogPage(append));
        if (!append) listBody.replaceChildren(el('div', 'sa-msg', 'เชื่อมต่อระบบไม่สำเร็จ'), retryBtn);
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      nextCursor = null;
      fetchLogPage(false);
    });
    resetBtn.addEventListener('click', () => {
      systemSel.value = 'all';
      actionSel.value = 'all';
      districtSel.value = '';
      populateTambons('');
      sinceIn.value = bkkYmd(-30);
      untilIn.value = bkkYmd(0);
      qIn.value = '';
      nextCursor = null;
      fetchLogPage(false);
    });
    loadMoreBtn.addEventListener('click', () => fetchLogPage(true));

    fetchLogPage(false);
  }

  function renderAccountsView(container) {
    const wrap = el('div', 'sa-admins-wrap');

    const topCard = el('section', 'sa-card');
    const bar = el('div', 'sa-admins-bar');
    const heading = el('div', 'sa-admins-heading');
    const title = el('h2', 'sa-card-title', '👥 บัญชีผู้ใช้');
    const summary = el('div', 'sa-card-meta', 'กำลังโหลด…');
    heading.append(title, summary);

    const createBtn = el('button', 'sa-btn-primary', '➕ สร้างบัญชี');
    createBtn.type = 'button';
    createBtn.setAttribute('data-sa-action', 'open-create-account');
    createBtn.disabled = true;
    bar.append(heading, createBtn);

    const toolbar = el('div', 'sa-account-toolbar');
    const searchWrap = el('div', 'sa-filter-field sa-account-search');
    const searchLbl = el('label', 'sa-field-lbl', 'ค้นหา');
    searchLbl.style.marginBottom = '0';
    const searchIn = el('input', 'sa-text-input');
    searchIn.type = 'search';
    searchIn.placeholder = 'ชื่อผู้ใช้, ชื่อที่แสดง, พื้นที่…';
    searchWrap.append(searchLbl, searchIn);

    const statusWrap = el('div', 'sa-filter-field sa-account-filter');
    const statusLbl = el('label', 'sa-field-lbl', 'สถานะ');
    statusLbl.style.marginBottom = '0';
    const statusSel = el('select', 'sa-select');
    [['all', 'ทั้งหมด'], ['ACTIVE', 'ใช้งาน'], ['DISABLED', 'ปิดใช้งาน']].forEach(([v, t]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      statusSel.append(o);
    });
    statusWrap.append(statusLbl, statusSel);
    toolbar.append(searchWrap, statusWrap);

    const bannerSlot = el('div');
    topCard.append(bar, toolbar, bannerSlot);

    const listCard = el('section', 'sa-card');
    listCard.setAttribute('data-sa-card', 'accounts-list');
    const listBody = el('div', '', 'กำลังโหลด…');
    listCard.append(listBody);

    wrap.append(topCard, listCard);
    container.replaceChildren(wrap);

    let allAccounts = [];
    let allAreas = [];

    function showBanner(kind, text) {
      if (!text) {
        bannerSlot.replaceChildren();
        return;
      }
      const cls = kind === 'ok' ? 'sa-strip is-ok' : 'sa-strip is-warn';
      const box = el('div', cls, text);
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      bannerSlot.replaceChildren(box);
    }

    function sheetMessage(sheet) {
      if (sheet === 'ok') return '✅ อัปเดตชีตแล้ว';
      if (sheet === 'no_row') return 'ℹ️ ชีตยังไม่มีแถวบัญชีนี้ — จะสร้างในรอบรวมบัญชี DE';
      if (sheet === 'exists') return '⚠️ ชีตมีชื่อผู้ใช้นี้อยู่แล้ว — ตรวจแถวในชีตเอง';
      return '⚠️ ชีตยังไม่อัปเดต — รหัสใหม่ใช้ได้แล้ว';
    }

    function openPasswordModal({ username, password, sheet, isCreate }) {
      const prev = document.querySelector('.sa-modal-backdrop');
      if (prev) prev.remove();

      const backdrop = el('div', 'sa-modal-backdrop');
      const dialog = el('div', 'sa-modal-card');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('data-sa-modal', 'password');

      const h2 = el('h2', 'sa-card-title', isCreate ? `🔑 รหัสผ่านบัญชีใหม่ (${username})` : `🔑 รหัสผ่านใหม่ (${username})`);
      const warn = el('div', 'sa-strip is-warn', 'รหัสนี้จะแสดงครั้งเดียว — คัดลอกเก็บไว้ก่อนปิด');

      const codeRow = el('div', 'sa-code-row');
      const pwBox = el('code', 'sa-code-box', password);
      const copyBtn = el('button', 'sa-btn-primary', '📋 คัดลอก');
      copyBtn.type = 'button';
      copyBtn.addEventListener('click', () => copyWithFeedback(copyBtn, password, 'คัดลอกแล้ว ✓'));
      codeRow.append(pwBox, copyBtn);

      const sheetLine = el('div', 'sa-card-meta', sheetMessage(sheet));

      const actions = el('div', 'sa-modal-actions');
      const closeBtn = el('button', 'sa-btn-ghost', 'ปิด');
      closeBtn.type = 'button';
      closeBtn.setAttribute('data-sa-action', 'close-modal');

      const close = () => {
        document.removeEventListener('keydown', onEsc);
        pwBox.textContent = '';
        backdrop.remove();
      };
      const onEsc = (e) => {
        if (e.key === 'Escape') close();
      };
      closeBtn.addEventListener('click', close);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
      });
      document.addEventListener('keydown', onEsc);

      actions.append(closeBtn);
      dialog.append(h2, warn, codeRow, sheetLine, actions);
      backdrop.append(dialog);
      document.body.append(backdrop);
      closeBtn.focus();
    }

    function openCreateModal() {
      const prev = document.querySelector('.sa-modal-backdrop');
      if (prev) prev.remove();

      const backdrop = el('div', 'sa-modal-backdrop');
      const dialog = el('div', 'sa-modal-card');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('data-sa-modal', 'create-account');

      const h2 = el('h2', 'sa-card-title', '➕ สร้างบัญชีผู้ใช้ใหม่');
      const form = el('form', 'sa-gate-form');

      const fRole = el('div', 'sa-filter-field');
      const lRole = el('label', 'sa-field-lbl', 'บทบาท');
      const roleGroup = el('div', 'sa-radio-group');
      const mkRoleOpt = (val, labelText, checked) => {
        const lbl = el('label', 'sa-radio-opt');
        const radio = el('input', '');
        radio.type = 'radio';
        radio.name = 'role';
        radio.value = val;
        radio.checked = checked;
        const txt = el('span', '', labelText);
        lbl.append(radio, txt);
        return { lbl, radio };
      };
      const optTech = mkRoleOpt('TECHNICIAN', 'เจ้าหน้าที่พื้นที่', true);
      const optAdmin = mkRoleOpt('ADMIN', 'ผู้ดูแลทั้งจังหวัด (ADMIN)', false);
      roleGroup.append(optTech.lbl, optAdmin.lbl);
      fRole.append(lRole, roleGroup);

      const fUser = el('div', 'sa-filter-field');
      const lUser = el('label', 'sa-field-lbl', 'ชื่อผู้ใช้');
      const inUser = el('input', 'sa-text-input');
      inUser.name = 'username';
      inUser.required = true;
      inUser.autocomplete = 'off';
      inUser.placeholder = 'เช่น test-area-1';
      fUser.append(lUser, inUser);

      const fDisp = el('div', 'sa-filter-field');
      const lDisp = el('label', 'sa-field-lbl', 'ชื่อที่แสดง');
      const inDisp = el('input', 'sa-text-input');
      inDisp.name = 'displayName';
      inDisp.required = true;
      inDisp.placeholder = 'ชื่อหน่วยงาน / เจ้าหน้าที่';
      fDisp.append(lDisp, inDisp);

      const fArea = el('div', 'sa-filter-field');
      const lArea = el('label', 'sa-field-lbl', 'พื้นที่รับผิดชอบ');
      const selArea = el('select', 'sa-select');
      selArea.name = 'areaCode';
      selArea.required = true;
      const defOpt = document.createElement('option');
      defOpt.value = '';
      defOpt.textContent = '-- เลือกพื้นที่ --';
      selArea.append(defOpt);
      allAreas.forEach((ar) => {
        const o = document.createElement('option');
        o.value = ar.code;
        o.textContent = ar.label || ar.code;
        selArea.append(o);
      });
      fArea.append(lArea, selArea);

      const pwCreate = buildPasswordField();

      const errMsg = el('div', 'sa-msg');
      errMsg.setAttribute('role', 'status');
      errMsg.setAttribute('aria-live', 'polite');

      const actions = el('div', 'sa-modal-actions');
      const cancelBtn = el('button', 'sa-btn-ghost', 'ยกเลิก');
      cancelBtn.type = 'button';
      cancelBtn.setAttribute('data-sa-action', 'close-modal');
      const submitBtn = el('button', 'sa-btn-primary', 'สร้างบัญชี');
      submitBtn.type = 'submit';
      actions.append(cancelBtn, submitBtn);

      const close = () => {
        document.removeEventListener('keydown', onEsc);
        backdrop.remove();
      };
      const onEsc = (e) => {
        if (e.key === 'Escape') close();
      };
      cancelBtn.addEventListener('click', close);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
      });
      document.addEventListener('keydown', onEsc);

      const currentRole = () => (optAdmin.radio.checked ? 'ADMIN' : 'TECHNICIAN');
      const syncRoleUi = () => {
        const isAdmin = currentRole() === 'ADMIN';
        fArea.hidden = isAdmin;
        selArea.required = !isAdmin;
        errMsg.textContent = '';
      };
      optTech.radio.addEventListener('change', syncRoleUi);
      optAdmin.radio.addEventListener('change', syncRoleUi);

      async function submitCreate({ role, username, displayName, areaCode, customPw, onError, closeCurrent, onFinally }) {
        const payload = { action: 'create', role, username, displayName };
        if (role !== 'ADMIN') payload.areaCode = areaCode;
        if (customPw) payload.password = customPw;
        try {
          const res = await apiJson('/api/admin/accounts', {
            method: 'POST',
            auth: true,
            body: payload,
          });
          if (res.status === 401) { closeCurrent(); handleUnauthorized(); return; }
          if (res.status === 403 && res.body && res.body.error === 'not_superadmin') { closeCurrent(); boot(); return; }
          if (!res.ok) {
            const err = res.body && res.body.error;
            if (err === 'USERNAME_IN_USE') onError('ชื่อผู้ใช้นี้มีอยู่แล้ว');
            else if (PASSWORD_ERROR_TH[err]) onError(PASSWORD_ERROR_TH[err]);
            else if (err === 'outcome_unknown' || (res.status >= 500 && res.status !== 503)) onError('ไม่แน่ใจว่าสร้างสำเร็จหรือไม่ — ปิดหน้าต่างนี้แล้วดูในรายการ ถ้ามีบัญชีนี้แล้วให้กด 🔑 รีเซ็ตรหัส เพื่อรับรหัส');
            else if (res.status === 503) onError('ยังไม่ได้ตั้งค่าเชื่อมต่อ Supabase');
            else onError('ไม่สามารถสร้างบัญชีได้ กรุณาลองใหม่');
            if (onFinally) onFinally();
            return;
          }
          closeCurrent();
          openPasswordModal({
            username: (res.body.user && res.body.user.username) || username,
            password: res.body.password,
            sheet: res.body.sheet,
            isCreate: true,
          });
          loadAccounts(true);
        } catch (_) {
          onError('เชื่อมต่อระบบไม่สำเร็จ กรุณาลองใหม่');
          if (onFinally) onFinally();
        }
      }

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const role = currentRole();
        const username = inUser.value.trim();
        const displayName = inDisp.value.trim();
        const areaCode = role === 'ADMIN' ? '' : selArea.value.trim();
        if (!username || !displayName || (role !== 'ADMIN' && !areaCode)) {
          errMsg.textContent = 'กรุณากรอกข้อมูลให้ครบถ้วน';
          return;
        }
        const customPw = pwCreate.input.value;
        const pwErr = customPasswordError(customPw);
        if (pwErr) {
          errMsg.textContent = pwErr;
          return;
        }
        if (role === 'ADMIN') {
          close();
          openConfirmModal({
            modalId: 'confirm-admin-create',
            title: 'ยืนยันสร้างบัญชี ADMIN',
            message: 'บัญชีนี้จะเห็นและแก้ไขข้อมูลได้ทั้งจังหวัด ทั้ง DE และระบบประปา',
            confirmLabel: 'สร้างบัญชี ADMIN',
            onConfirm: ({ close: closeConfirm, setError }) => submitCreate({
              role: 'ADMIN',
              username,
              displayName,
              areaCode: '',
              customPw,
              onError: setError,
              closeCurrent: closeConfirm,
            }),
          });
          return;
        }
        submitBtn.disabled = true;
        cancelBtn.disabled = true;
        errMsg.textContent = '';
        await submitCreate({
          role: 'TECHNICIAN',
          username,
          displayName,
          areaCode,
          customPw,
          onError: (t) => { errMsg.textContent = t; },
          closeCurrent: close,
          onFinally: () => {
            submitBtn.disabled = false;
            cancelBtn.disabled = false;
          },
        });
      });

      form.append(fRole, fUser, fDisp, fArea, pwCreate.wrap, errMsg, actions);
      dialog.append(h2, form);
      backdrop.append(dialog);
      document.body.append(backdrop);
      inUser.focus();
    }

    function handleAccountActionError(res) {
      const err = res.body && res.body.error;
      if (res.status === 409 && err === 'CONFLICT') {
        showBanner('warn', 'ข้อมูลบัญชีเปลี่ยนแล้ว — โหลดรายการใหม่');
        loadAccounts(true);
        return true;
      }
      if (err === 'outcome_unknown' || (res.status >= 500 && res.status !== 503)) {
        showBanner('warn', 'ไม่แน่ใจว่าสำเร็จหรือไม่ — กดอีกครั้งเพื่อให้ได้รหัสที่ใช้ได้แน่นอน');
        return true;
      }
      if (res.status === 503) {
        showBanner('warn', 'ยังไม่ได้ตั้งค่าเชื่อมต่อ Supabase');
        return true;
      }
      return false;
    }

    function triggerReset(acc) {
      openConfirmModal({
        title: 'ยืนยันการรีเซ็ตรหัสผ่าน',
        message: `รีเซ็ตรหัสของ ${acc.username}? รหัสเดิมจะใช้ไม่ได้ทันที`,
        confirmLabel: 'รีเซ็ตรหัส',
        passwordField: true,
        onConfirm: async ({ close, setError, password }) => {
          const body = { action: 'reset', userId: acc.userId, expectedVersion: acc.recordVersion };
          if (password) body.password = password;
          const res = await apiJson('/api/admin/accounts', {
            method: 'POST',
            auth: true,
            body,
          });
          if (res.status === 401) { close(); handleUnauthorized(); return; }
          if (res.status === 403 && res.body && res.body.error === 'not_superadmin') { close(); boot(); return; }
          if (!res.ok) {
            const perr = res.body && res.body.error;
            if (PASSWORD_ERROR_TH[perr]) { setError(PASSWORD_ERROR_TH[perr]); return; }
            if (handleAccountActionError(res)) { close(); return; }
            setError('ไม่สามารถรีเซ็ตรหัสได้ กรุณาลองใหม่');
            return;
          }
          close();
          openPasswordModal({
            username: acc.username,
            password: res.body.password,
            sheet: res.body.sheet,
            isCreate: false,
          });
          loadAccounts(true);
        },
      });
    }

    function triggerToggleStatus(acc) {
      const isActive = acc.status === 'ACTIVE';
      openConfirmModal({
        title: isActive ? 'ยืนยันการปิดใช้งานบัญชี' : 'ยืนยันการเปิดใช้งานบัญชี',
        message: isActive
          ? `ปิดใช้งาน ${acc.username}? จะเข้าระบบประปาและ DE ไม่ได้ และหยุดรับแจ้งเตือน LINE`
          : `เปิดใช้งาน ${acc.username}?`,
        confirmLabel: isActive ? 'ปิดใช้งาน' : 'เปิดใช้งาน',
        onConfirm: async ({ close, setError }) => {
          const res = await apiJson('/api/admin/accounts', {
            method: 'POST',
            auth: true,
            body: { action: isActive ? 'disable' : 'enable', userId: acc.userId, expectedVersion: acc.recordVersion },
          });
          if (res.status === 401) { close(); handleUnauthorized(); return; }
          if (res.status === 403 && res.body && res.body.error === 'not_superadmin') { close(); boot(); return; }
          if (!res.ok) {
            if (handleAccountActionError(res)) { close(); return; }
            setError('ไม่สามารถเปลี่ยนสถานะบัญชีได้ กรุณาลองใหม่');
            return;
          }
          close();
          showBanner('ok', `${isActive ? 'ปิดใช้งาน' : 'เปิดใช้งาน'} ${acc.username} เรียบร้อย · ${sheetMessage(res.body.sheet)}`);
          loadAccounts(true);
        },
      });
    }

    function makeActionButtons(acc) {
      const box = el('div', 'sa-row-actions');
      const resetBtn = el('button', 'sa-btn-ghost sa-btn-sm', '🔑 รีเซ็ตรหัส');
      resetBtn.type = 'button';
      resetBtn.setAttribute('data-sa-action', 'reset');
      resetBtn.addEventListener('click', () => triggerReset(acc));
      box.append(resetBtn);

      if (acc.role !== 'ADMIN') {
        const isActive = acc.status === 'ACTIVE';
        const toggleBtn = el(
          'button',
          `${isActive ? 'sa-btn-danger-outline' : 'sa-btn-ghost'} sa-btn-sm`,
          isActive ? '⛔ ปิดใช้งาน' : '✅ เปิดใช้งาน',
        );
        toggleBtn.type = 'button';
        toggleBtn.setAttribute('data-sa-action', 'toggle-status');
        toggleBtn.addEventListener('click', () => triggerToggleStatus(acc));
        box.append(toggleBtn);
      }
      return box;
    }

    function renderFiltered() {
      const q = searchIn.value.trim().toLowerCase();
      const st = statusSel.value;
      const rows = allAccounts.filter((a) => {
        if (st !== 'all' && a.status !== st) return false;
        if (q) {
          const hay = [a.username, a.displayName, a.areaCode, a.areaLabel, a.district].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      summary.textContent = `บัญชีทั้งหมด ${allAccounts.length} บัญชี (แสดง ${rows.length})`;

      if (!rows.length) {
        listBody.replaceChildren(el('div', 'sa-empty', 'ไม่พบบัญชีที่ตรงกับเงื่อนไข'));
        return;
      }

      const tableWrap = el('div', 'sa-table-wrap');
      const table = el('table', 'sa-account-table');
      const thead = document.createElement('thead');
      const htr = document.createElement('tr');
      ['ชื่อผู้ใช้', 'ชื่อที่แสดง', 'บทบาท', 'พื้นที่', 'สถานะ', 'เข้าใช้ล่าสุด', 'จัดการ'].forEach((h) => {
        htr.append(el('th', '', h));
      });
      thead.append(htr);

      const tbody = document.createElement('tbody');
      rows.forEach((a) => {
        const tr = document.createElement('tr');
        tr.append(
          el('td', '', a.username || '-'),
          el('td', '', a.displayName || '-'),
          el('td', '', a.role === 'ADMIN' ? 'ผู้ดูแล (ADMIN)' : 'เจ้าหน้าที่พื้นที่'),
          el('td', '', a.areaLabel || a.district || '-'),
        );
        const stTd = document.createElement('td');
        stTd.append(el('span', `sa-badge ${a.status === 'ACTIVE' ? 'is-ok' : 'is-warn'}`, a.status === 'ACTIVE' ? 'ใช้งาน' : 'ปิดใช้งาน'));
        tr.append(stTd, el('td', '', fmtDateTime(a.lastLoginAt)));
        const actTd = document.createElement('td');
        actTd.append(makeActionButtons(a));
        tr.append(actTd);
        tbody.append(tr);
      });
      table.append(thead, tbody);
      tableWrap.append(table);

      const cardsWrap = el('div', 'sa-account-cards');
      rows.forEach((a) => {
        const card = el('article', 'sa-account-card');
        const head = el('div', 'sa-log-head');
        const left = el('div', 'sa-log-head-left');
        left.append(
          el('strong', '', a.username || '-'),
          el('span', `sa-badge ${a.status === 'ACTIVE' ? 'is-ok' : 'is-warn'}`, a.status === 'ACTIVE' ? 'ใช้งาน' : 'ปิดใช้งาน'),
        );
        head.append(left, el('span', 'sa-badge is-neutral', a.role === 'ADMIN' ? 'ADMIN' : 'พื้นที่'));
        card.append(
          head,
          el('div', 'sa-card-meta', `ชื่อที่แสดง: ${a.displayName || '-'}`),
          el('div', 'sa-card-meta', `พื้นที่: ${a.areaLabel || a.district || '-'}`),
          el('div', 'sa-card-meta', `เข้าใช้ล่าสุด: ${fmtDateTime(a.lastLoginAt)}`),
          makeActionButtons(a),
        );
        cardsWrap.append(card);
      });

      listBody.replaceChildren(tableWrap, cardsWrap);
    }

    async function loadAccounts(keepBanner = false) {
      if (!keepBanner) showBanner('', '');
      createBtn.disabled = true;
      summary.textContent = 'กำลังโหลด…';
      listBody.replaceChildren(el('div', 'sa-empty', 'กำลังโหลด…'));
      try {
        const res = await apiJson('/api/admin/accounts', { auth: true });
        if (!container.isConnected) return;
        if (res.status === 401) { handleUnauthorized(); return; }
        if (res.status === 403 && res.body && res.body.error === 'not_superadmin') { boot(); return; }
        if (!res.ok || !res.body) {
          const msg = res.status === 503
            ? 'ยังไม่ได้ตั้งค่าเชื่อมต่อ Supabase'
            : 'ไม่สามารถโหลดบัญชีผู้ใช้ได้';
          summary.textContent = msg;
          const retryBtn = el('button', 'sa-btn-ghost', 'ลองใหม่');
          retryBtn.type = 'button';
          retryBtn.addEventListener('click', () => loadAccounts(false));
          listBody.replaceChildren(el('div', 'sa-msg', msg), retryBtn);
          return;
        }
        allAccounts = Array.isArray(res.body.accounts) ? res.body.accounts : [];
        allAreas = Array.isArray(res.body.areas) ? res.body.areas : [];
        createBtn.disabled = false;
        renderFiltered();
      } catch (_) {
        if (!container.isConnected) return;
        summary.textContent = 'เชื่อมต่อระบบไม่สำเร็จ';
        const retryBtn = el('button', 'sa-btn-ghost', 'ลองใหม่');
        retryBtn.type = 'button';
        retryBtn.addEventListener('click', () => loadAccounts(false));
        listBody.replaceChildren(el('div', 'sa-msg', 'เชื่อมต่อระบบไม่สำเร็จ'), retryBtn);
      }
    }

    searchIn.addEventListener('input', renderFiltered);
    statusSel.addEventListener('change', renderFiltered);
    createBtn.addEventListener('click', openCreateModal);
    loadAccounts(false);
  }

  function renderShell() {
    const current = activeNavItem();
    const shell = el('div', 'sa-shell');
    const backdrop = el('div', 'sa-backdrop');
    const sidebar = el('aside', 'sa-sidebar');
    sidebar.id = 'saSidebar';
    sidebar.setAttribute('aria-label', 'เมนูผู้ดูแลระบบ');

    const closeDrawer = () => {
      drawerOpen = false;
      sidebar.classList.remove('is-open');
      backdrop.classList.remove('is-open');
    };
    const openDrawer = () => {
      drawerOpen = true;
      sidebar.classList.add('is-open');
      backdrop.classList.add('is-open');
    };

    backdrop.addEventListener('click', closeDrawer);

    // Brand header
    const brand = el('div', 'sa-brand');
    const brandIcon = el('div', 'sa-brand-icon', '🛡️');
    brandIcon.setAttribute('aria-hidden', 'true');
    const brandText = el('div');
    brandText.append(
      el('p', 'sa-brand-title', 'กว๊านกักเก็บ Admin'),
      el('p', 'sa-brand-sub', 'ศูนย์จัดการข้อมูลแหล่งน้ำพะเยา'),
    );
    brand.append(brandIcon, brandText);

    // Grouped navigation driven by NAV array
    const nav = el('nav', 'sa-nav');
    const groupOrder = [];
    const groupMap = new Map();
    NAV.forEach((item) => {
      if (!groupMap.has(item.group)) {
        groupOrder.push(item.group);
        groupMap.set(item.group, []);
      }
      groupMap.get(item.group).push(item);
    });

    groupOrder.forEach((groupName) => {
      const groupWrap = el('div', 'sa-nav-group');
      groupWrap.append(el('div', 'sa-nav-group-label', groupName));

      groupMap.get(groupName).forEach((item) => {
        const link = el('a', `sa-nav-item${item.id === current.id ? ' is-active' : ''}`);
        link.href = item.hash;
        if (item.id === current.id) link.setAttribute('aria-current', 'page');

        const left = el('span', 'sa-nav-item-main');
        left.append(el('span', '', item.icon), el('span', 'sa-nav-item-lbl', item.label));
        link.append(left);

        if (item.soon) {
          link.append(el('span', 'sa-badge is-soon', 'เร็ว ๆ นี้'));
        }
        link.setAttribute('data-sa-nav', item.id);

        link.addEventListener('click', (e) => {
          e.preventDefault();
          if (global.location.hash !== item.hash) {
            global.location.hash = item.hash;
          }
          closeDrawer();
          renderShell();
        });

        groupWrap.append(link);
      });

      nav.append(groupWrap);
    });

    // Bottom user card + logout
    const userCard = el('div', 'sa-user-card');
    const userRow = el('div', 'sa-user-row');
    const picUrl = safeHttpUrl(currentProfile && currentProfile.picture);
    let avatar;
    if (picUrl) {
      avatar = el('img', 'sa-avatar');
      avatar.src = picUrl;
      avatar.alt = '';
    } else {
      avatar = el('div', 'sa-avatar', '👤');
      avatar.setAttribute('aria-hidden', 'true');
    }
    const userMeta = el('div', 'sa-user-meta');
    userMeta.append(
      el('div', 'sa-user-name', (currentProfile && currentProfile.name) || 'ผู้ดูแลระบบ'),
      el('div', 'sa-user-role', 'Superadmin'),
    );
    userRow.append(avatar, userMeta);

    const logoutBtn = el('button', 'sa-logout-btn', 'ออกจากระบบ');
    logoutBtn.type = 'button';
    logoutBtn.addEventListener('click', () => {
      try { sessionStorage.removeItem(RELOGIN_KEY); } catch (_) {}
      // ในแอป LINE liff.logout() ไม่ทำให้หลุดจริง จึงจำไว้ว่าออกแล้ว เพื่อไม่ให้เข้าอัตโนมัติ (แบบ tanjai)
      try { localStorage.setItem(LOGGED_OUT_KEY, '1'); } catch (_) {}
      try {
        if (global.liff && typeof global.liff.logout === 'function') global.liff.logout();
      } catch (_) {}
      global.location.reload();
    });

    userCard.append(userRow, logoutBtn);
    sidebar.append(brand, nav, userCard);

    // Main column: topbar + content
    const main = el('div', 'sa-main');
    const topbar = el('header', 'sa-topbar');
    const topLeft = el('div', 'sa-topbar-left');
    const menuBtn = el('button', 'sa-menu-btn', '☰');
    menuBtn.type = 'button';
    menuBtn.id = 'saMenuBtn';
    menuBtn.setAttribute('aria-label', 'เปิดเมนู');
    menuBtn.addEventListener('click', () => {
      if (drawerOpen) closeDrawer();
      else openDrawer();
    });

    const pageTitle = el('h1', '', current.label);
    topLeft.append(menuBtn, pageTitle);
    topbar.append(topLeft);

    const content = el('main', 'sa-content');
    if (current.id === 'home') renderHomeView(content);
    else if (current.id === 'status') renderStatusView(content);
    else if (current.id === 'links') renderLinksView(content);
    else if (current.id === 'admins') renderAdminsView(content);
    else if (current.id === 'accounts') renderAccountsView(content);
    else if (current.id === 'deletes') renderDeletesView(content);
    else if (current.id === 'log') renderLogView(content);
    else renderSoonView(content, current);

    main.append(topbar, content);
    shell.append(backdrop, sidebar, main);
    root.replaceChildren(shell);
    updateDeleteNavBadge();
    // หน้าคำขอลบโหลดรายการเองและอัปเดตตัวเลขให้ หน้าอื่นโหลดตัวเลขครั้งแรกครั้งเดียว
    if (pendingDeleteCount === null && current.id !== 'deletes') fetchPendingDeleteCount();

    if (!escBound) {
      escBound = true;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          const sb = document.getElementById('saSidebar');
          const bd = document.querySelector('.sa-backdrop');
          drawerOpen = false;
          if (sb) sb.classList.remove('is-open');
          if (bd) bd.classList.remove('is-open');
        }
      });
      global.addEventListener('hashchange', () => {
        if (currentProfile) renderShell();
      });
    }
  }

  async function boot() {
    if (!root) return;
    if (!cfg || !String(cfg.liffId || '').trim()) {
      renderGate({
        icon: '⚙️',
        title: 'ยังไม่ได้ตั้งค่า LIFF',
        desc: 'กรุณาใส่ liffId ในไฟล์ site/admin/admin-config.js ก่อนเปิดใช้งาน',
      });
      return;
    }

    renderGate({
      icon: '⏳',
      title: 'กำลังตรวจสอบสิทธิ์…',
      desc: 'กำลังเชื่อมต่อ LINE Login และตรวจสอบสิทธิ์ผู้ดูแลระบบ',
    });

    try {
      if (!global.liff || typeof global.liff.init !== 'function') {
        throw new Error('LIFF SDK unavailable');
      }
      await global.liff.init({ liffId: cfg.liffId });
      let loggedOut = false;
      try { loggedOut = localStorage.getItem(LOGGED_OUT_KEY) === '1'; } catch (_) {}
      const renderLoginCard = () => renderGate({
        icon: '💧',
        title: 'กว๊านกักเก็บ',
        desc: 'ผู้ดูแลระบบ · เข้าสู่ระบบด้วยบัญชี LINE ที่ได้รับสิทธิ์',
        actionLabel: 'เข้าสู่ระบบด้วย LINE',
        onAction: () => {
          try { localStorage.removeItem(LOGGED_OUT_KEY); } catch (_) {}
          if (global.liff.isLoggedIn()) boot();
          else global.liff.login({ redirectUri: global.location.href });
        },
      });
      // กดออกจากระบบไว้: แสดงการ์ดเสมอ ไม่เข้าอัตโนมัติ แม้อยู่ในแอป LINE
      if (loggedOut) {
        renderLoginCard();
        return;
      }
      if (!global.liff.isLoggedIn()) {
        // ในแอป LINE เข้าระบบอัตโนมัติ; เบราว์เซอร์ทั่วไปแสดงการ์ดให้กดเข้าสู่ระบบ (แบบต้นแบบ tanjai)
        const inClient = typeof global.liff.isInClient === 'function' && global.liff.isInClient();
        if (inClient) {
          global.liff.login({ redirectUri: global.location.href });
          return;
        }
        renderLoginCard();
        return;
      }
      const token = typeof global.liff.getIDToken === 'function' ? global.liff.getIDToken() : '';
      if (!token) {
        handleUnauthorized();
        return;
      }

      const res = await apiJson('/api/admin/me', { auth: true });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (res.status === 404 && res.body && res.body.error === 'disabled') {
        renderGate({ icon: '⛔', title: 'ปิดใช้งาน', desc: 'หน้านี้ไม่เปิดใช้บนเว็บนี้' });
        return;
      }
      if (res.status === 403 && res.body && res.body.error === 'not_superadmin') {
        try { sessionStorage.removeItem(RELOGIN_KEY); } catch (_) {}
        renderGate({ icon: '🚫', title: 'ไม่มีสิทธิ์เข้าถึง', desc: 'บัญชี LINE นี้ไม่มีสิทธิ์เข้าหน้านี้' });
        return;
      }
      if (!res.ok || !res.body) {
        throw new Error('unexpected response');
      }

      try { sessionStorage.removeItem(RELOGIN_KEY); } catch (_) {}
      if (res.body.state === 'unbound' || res.body.state === 'invite') {
        renderCodeForm(res.body.state);
        return;
      }
      if (res.body.state === 'superadmin') {
        currentProfile = res.body.profile || { name: 'ผู้ดูแลระบบ', picture: '' };
        renderShell();
        return;
      }
      throw new Error('unknown state');
    } catch (_) {
      renderGate({
        icon: '⚠️',
        title: 'เชื่อมต่อไม่สำเร็จ',
        desc: 'ไม่สามารถโหลดข้อมูลการเข้าสู่ระบบได้ กรุณาลองใหม่อีกครั้ง',
        actionLabel: 'ลองใหม่',
        onAction: () => boot(),
      });
    }
  }

  boot();
})(window);
