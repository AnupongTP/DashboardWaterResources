/* Shared water-resources area preparation and executive summary calculations (browser + Node). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.WaterReportSummary = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const SUMMARY_FORMULA_VERSION = '2026-12-08.r3';

  const NETWORK_TAMBONS = Object.freeze([
    'ดอยลาน', 'แม่ไร่', 'ป่าตุ้ม', 'เวียง', 'งิม',
    'บ่อสวก', 'ยาบหัวนา', 'ศรีบัวบาน', 'ทาทุ่งหลวง'
  ]);
  const NETWORK_TAMBON_SET = new Set(NETWORK_TAMBONS);

  const STRUCTURE_STATUS = Object.freeze({
    existing: 'โครงสร้างเดิม',
    repair: 'โครงสร้างชำรุด/ซ่อมแซม',
    planned: 'โครงการก่อสร้างใหม่ (มีแผน)',
    unplanned: 'โครงการที่จะก่อสร้างใหม่ (ไม่มีแผน)'
  });

  const DAMAGE_KW = Object.freeze([
    'ชำรุด', 'ไม่มีน้ำ/แห้งแล้ง', 'น้ำเน่าเสีย', 'น้ำมีสี', 'น้ำมีกลิ่น', 'น้ำเค็ม'
  ]);

  const TYPES_O = Object.freeze([
    'สระน้ำ/บ่อน้ำ(มนุษย์สร้าง)', 'ฝาย', 'ห้วย/คลอง', 'บ่อน้ำตื้น/บ่อตอก/บ่อวง',
    'ประตูน้ำ', 'บ่อบาดาล', 'รางส่งน้ำ/ท่อส่งน้ำ', 'อ่างเก็บน้ำ',
    'อ่างเก็บน้ำ/ ถังเก็บน้ำ', 'สถานีสูบน้ำไฟฟ้า', 'ลำน้ำ/แม่น้ำ',
    'บ่อน้ำ (ตามธรรมชาติ)', 'ฝายชะลอน้ำ', 'บ่อจิ๋ว'
  ]);

  const PROB_T = Object.freeze([
    'ใช้งานได้', 'วัชพืชปกคลุม', 'น้ำตื้นเขิน', 'ชำรุด',
    'ไม่มีน้ำ/แห้งแล้ง', 'น้ำมีสี', 'น้ำเน่าเสีย', 'น้ำมีกลิ่น'
  ]);

  const PROVINCE_SCOPE = Object.freeze({
    type: 'province',
    slug: 'phayao',
    name: 'ภาพรวมจังหวัดพะเยา',
    district: '',
    authority: ''
  });

  function cleanText(val) {
    return val == null ? '' : String(val).trim();
  }

  function hasUsableCoordinate(record) {
    const lat = Number(record && record.lat);
    const lng = Number(record && record.lng);
    if (record == null || record.lat == null || record.lng == null) return false;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
    return !(lat === 0 && lng === 0);
  }

  function structureKey(r) {
    const v = r && r.structureStatus;
    if (v === STRUCTURE_STATUS.existing) return 'existing';
    if (v === STRUCTURE_STATUS.repair) return 'repair';
    if (v === STRUCTURE_STATUS.planned) return 'planned';
    if (v === STRUCTURE_STATUS.unplanned) return 'unplanned';
    return null;
  }

  function isPlannedRecord(r) {
    const k = structureKey(r);
    return k === 'planned' || k === 'unplanned';
  }

  function isDamaged(r) {
    return Boolean(r && r.problem && DAMAGE_KW.some((k) => r.problem.includes(k)));
  }

  function isUsable(r) {
    return Boolean(r && r.problem && r.problem.includes('ใช้งานได้'));
  }

  function isWeed(r) {
    return Boolean(r && r.problem && r.problem.includes('วัชพืช'));
  }

  function isShallow(r) {
    return Boolean(r && r.problem && r.problem.includes('ตื้นเขิน'));
  }

  function isInspectedAgency(r) {
    return Boolean(
      r && typeof r.id === 'string' && r.id.startsWith('ag:') && cleanText(r.problem) !== ''
    );
  }

  function gfDupKey(r) {
    const n = (r && r.name ? r.name : '').toString().replace(/\s+/g, ' ').trim();
    if (!n || r.lat == null || r.lng == null) return '';
    return n + '|' + (r.tambon || '') + '|' + Number(r.lat).toFixed(5) + '|' + Number(r.lng).toFixed(5);
  }

  function markDupVolume(records) {
    const list = (Array.isArray(records) ? records : []).map((r) => ({ ...r, _dupSkip: false }));
    const best = Object.create(null);
    for (let i = 0; i < list.length; i += 1) {
      const r = list[i];
      const k = gfDupKey(r);
      if (!k) continue;
      const o = best[k];
      if (!o) {
        best[k] = r;
        continue;
      }
      if ((r.volume || 0) > (o.volume || 0)) {
        o._dupSkip = true;
        best[k] = r;
      } else {
        r._dupSkip = true;
      }
    }
    return list;
  }

  function effectiveVolume(r) {
    return (!r._dupSkip && typeof r.volume === 'number' && r.volume > 0) ? r.volume : 0;
  }

  function fmtN(n) {
    return Number(n).toLocaleString('th-TH');
  }

  function agencyTambonKey(r, masterTambonSet) {
    if (!r || !r.tambon) return '';
    if (masterTambonSet && masterTambonSet.has(r.tambon)) return r.tambon;
    return r.amphoe ? `${r.tambon} (อ.${r.amphoe})` : r.tambon;
  }

  function getDeps(deps) {
    const d = deps || {};
    const area = d.area || (typeof window !== 'undefined' ? window.AreaResponsibility : null);
    const authorityRoutes = d.authorityRoutes || (typeof window !== 'undefined' ? window.AuthorityRoutes : null);
    const districtRoutes = d.districtRoutes || (typeof window !== 'undefined' ? window.DistrictRoutes : null);
    return { area, authorityRoutes, districtRoutes };
  }

  function listCanonicalScopes(deps) {
    const { authorityRoutes, districtRoutes } = getDeps(deps);
    if (!authorityRoutes || !Array.isArray(authorityRoutes.entries) ||
        !districtRoutes || !Array.isArray(districtRoutes.entries)) {
      throw new Error('AuthorityRoutes and DistrictRoutes are required to list canonical scopes');
    }
    return [
      PROVINCE_SCOPE,
      ...districtRoutes.entries.map((entry) => Object.freeze({
        type: 'district',
        slug: entry.slug,
        name: 'อำเภอ' + entry.district,
        district: entry.district,
        authority: ''
      })),
      ...authorityRoutes.entries.map((entry) => Object.freeze({
        type: 'authority',
        slug: entry.slug,
        name: entry.authority,
        district: '',
        authority: entry.authority
      }))
    ];
  }

  function resolveCanonicalScope(type, slug, deps) {
    const cleanType = cleanText(type);
    const cleanSlug = cleanText(slug);
    if (!cleanType || !cleanSlug) return null;
    if (!/^[a-z]+$/.test(cleanType) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleanSlug)) {
      return null;
    }
    const scopes = listCanonicalScopes(deps);
    return scopes.find((s) => s.type === cleanType && s.slug === cleanSlug) || null;
  }

  function resolveTambonLabels(survey, agency, scope, area, provGeoTambons) {
    const masterSet = new Set(area.TAMBON_ORDER || []);
    let candidates;
    if (scope.type === 'authority') {
      candidates = area.tambonsForAuthority(scope.authority).slice();
    } else if (scope.type === 'district') {
      const bare = area.tambonsForDistrict(scope.district).slice();
      const extra = [];
      const seen = new Set(bare);
      (Array.isArray(provGeoTambons) ? provGeoTambons : []).forEach((t) => {
        if (!t || !t.tambon || masterSet.has(t.tambon)) return;
        if (t.amphoe !== scope.district) return;
        const lbl = t.amphoe ? `${t.tambon} (อ.${t.amphoe})` : t.tambon;
        if (!seen.has(lbl)) {
          seen.add(lbl);
          extra.push(lbl);
        }
      });
      agency.forEach((r) => {
        const lbl = agencyTambonKey(r, masterSet);
        if (lbl && !seen.has(lbl)) {
          seen.add(lbl);
          extra.push(lbl);
        }
      });
      candidates = bare.concat(extra);
    } else {
      const bare = area.TAMBON_ORDER.slice();
      const extra = [];
      const seen = new Set(bare);
      (Array.isArray(provGeoTambons) ? provGeoTambons : []).forEach((t) => {
        if (!t || !t.tambon || masterSet.has(t.tambon)) return;
        const lbl = t.amphoe ? `${t.tambon} (อ.${t.amphoe})` : t.tambon;
        if (!seen.has(lbl)) {
          seen.add(lbl);
          extra.push(lbl);
        }
      });
      agency.forEach((r) => {
        const lbl = agencyTambonKey(r, masterSet);
        if (lbl && !seen.has(lbl)) {
          seen.add(lbl);
          extra.push(lbl);
        }
      });
      candidates = bare.concat(extra);
    }

    return candidates.filter((tb) =>
      survey.some((r) => r.tambon === tb) ||
      agency.some((r) => agencyTambonKey(r, masterSet) === tb)
    );
  }

  /**
   * Filter raw survey & agency datasets to an unfiltered canonical scope, matching dashboard rules.
   */
  function prepareAreaData(allSurveyRows, allAgencyRows, scope, deps) {
    const { area } = getDeps(deps);
    if (!area) throw new Error('AreaResponsibility is required');
    const canonical = scope && scope.type && scope.slug
      ? resolveCanonicalScope(scope.type, scope.slug, deps)
      : null;
    if (!canonical) {
      throw new Error(`Invalid report scope: ${scope && scope.type}/${scope && scope.slug}`);
    }

    const masterSet = new Set(area.TAMBON_ORDER || []);
    const clonedSurvey = (Array.isArray(allSurveyRows) ? allSurveyRows : []).map((r) => ({ ...r }));
    const decoratedSurvey = area.decorateRecords(clonedSurvey);
    const countedSurvey = decoratedSurvey.filter((r) => {
      if (!hasUsableCoordinate(r)) return false;
      if (NETWORK_TAMBON_SET.has(r.tambon)) return false;
      if (isPlannedRecord(r)) return false;
      if (canonical.type === 'district') return area.recordMatchesDistrict(r, canonical.district);
      if (canonical.type === 'authority') return area.recordMatchesAuthority(r, canonical.authority);
      return true;
    });
    const survey = markDupVolume(countedSurvey);

    const agency = (Array.isArray(allAgencyRows) ? allAgencyRows : []).filter((r) => {
      if (!r || !hasUsableCoordinate(r)) return false;
      if (cleanText(r.amphoe) === 'เทิง') return false;
      if (canonical.type === 'district') return r.amphoe === canonical.district;
      if (canonical.type === 'authority') {
        return area.districtForTambon(r.tambon) === r.amphoe &&
          area.recordMatchesAuthority({ tambon: r.tambon, moo: r.moo }, canonical.authority);
      }
      return true;
    });

    const provGeoTambons = deps && deps.provGeoTambons;
    const tambonLabels = resolveTambonLabels(survey, agency, canonical, area, provGeoTambons);

    return {
      scope: canonical,
      survey,
      agency,
      tambonLabels,
      masterTambonSet: masterSet
    };
  }

  /**
   * Compute all 8 executive KPIs, 4 base charts, verification breakdown, and tambon summary table.
   */
  function summarizeWaterArea(surveyRows, agencyRows, options) {
    const opts = options || {};
    const survey = Array.isArray(surveyRows) ? surveyRows : [];
    const agency = Array.isArray(agencyRows) ? agencyRows : [];
    const masterTambonSet = opts.masterTambonSet instanceof Set ? opts.masterTambonSet : null;

    const recTb = (r) => (r && r.source ? agencyTambonKey(r, masterTambonSet) : cleanText(r && r.tambon));
    const inspectedAgency = agency.filter(isInspectedAgency);
    const statData = inspectedAgency.length ? survey.concat(inspectedAgency) : survey;
    const allExec = survey.concat(agency);

    const nSurvey = survey.length;
    const nAll = allExec.length;
    const statN = statData.length;

    const nWells = agency.filter((r) => r.layer === 'wells').length;
    const nDams = agency.filter((r) => r.layer === 'dams').length;
    const nPonds = agency.filter((r) => r.layer === 'ponds').length;

    const typeCountAll = new Set(allExec.map((r) => r.type)).size;
    const tambonCountAll = new Set(allExec.map(recTb).filter(Boolean)).size;

    const totalDam = statData.filter(isDamaged).length;
    const totalOk = statData.filter(isUsable).length;
    const totalWeed = statData.filter(isWeed).length;
    const totalShal = statData.filter(isShallow).length;

    const usableRate = statN ? (totalOk / statN * 100).toFixed(1) : '0';
    const damRate = statN ? (totalDam / statN * 100).toFixed(1) : '0';

    const totalVol = allExec.reduce((s, r) => s + effectiveVolume(r), 0);
    const volCount = allExec.filter((r) => effectiveVolume(r) > 0).length;
    const avgVol = volCount ? Math.round(totalVol / volCount) : 0;

    const totalSubline = 'สำรวจ ' + fmtN(nSurvey) + ' · บาดาล ' + fmtN(nWells) + ' · ฝาย ' + fmtN(nDams) + ' · บ่อจิ๋ว ' + fmtN(nPonds);
    const surveySuffix = inspectedAgency.length
      ? (' · จาก ' + fmtN(statN) + ' แห่งที่มีผลสำรวจ')
      : (' · จากข้อมูลสำรวจ ' + fmtN(nSurvey) + ' แห่ง');

    const kpis = {
      total: {
        key: 'total',
        count: nAll,
        surveyCount: nSurvey,
        wells: nWells,
        dams: nDams,
        ponds: nPonds,
        value: fmtN(nAll),
        label: 'จำนวนแหล่งน้ำทั้งหมด',
        subline: totalSubline
      },
      types: {
        key: 'types',
        count: typeCountAll,
        value: fmtN(typeCountAll),
        label: 'ประเภทแหล่งน้ำ',
        subline: fmtN(nAll) + ' แห่ง ทุกประเภท'
      },
      tambons: {
        key: 'tambons',
        count: tambonCountAll,
        value: fmtN(tambonCountAll),
        label: 'ตำบลในพื้นที่',
        subline: fmtN(nAll) + ' แห่ง ทุกตำบล'
      },
      usableRate: {
        key: 'usable',
        rate: usableRate,
        count: totalOk,
        denominator: statN,
        value: usableRate + '%',
        label: 'อัตราการใช้งานได้',
        subline: fmtN(totalOk) + ' แห่งที่ใช้งานได้' + surveySuffix
      },
      damagedRate: {
        key: 'damaged',
        rate: damRate,
        count: totalDam,
        denominator: statN,
        value: damRate + '%',
        label: 'อัตราแหล่งน้ำมีปัญหา',
        subline: fmtN(totalDam) + ' แห่งต้องแก้ไข' + surveySuffix
      },
      damagedCount: {
        key: 'problemcount',
        count: totalDam,
        denominator: statN,
        value: fmtN(totalDam),
        label: 'แหล่งน้ำที่มีปัญหา',
        subline: 'จำแนกตามประเภทปัญหา' + surveySuffix
      },
      maintenance: {
        key: 'maintenance',
        count: totalWeed + totalShal,
        weed: totalWeed,
        shallow: totalShal,
        value: fmtN(totalWeed + totalShal),
        label: 'ต้องบำรุงรักษา',
        subline: 'วัชพืช ' + totalWeed + ' + ตื้นเขิน ' + totalShal
      },
      volume: {
        key: 'volume',
        total: totalVol,
        avg: avgVol,
        value: (totalVol / 1e6).toFixed(1) + 'M',
        label: 'ปริมาตรรวม (ลบ.ม.)',
        subline: 'เฉลี่ย ' + fmtN(avgVol) + ' ลบ.ม./แห่ง'
      }
    };

    let tambonLabels = Array.isArray(opts.tambonLabels) ? opts.tambonLabels.slice() : null;
    if (!tambonLabels) {
      tambonLabels = [];
      const seen = new Set();
      allExec.forEach((r) => {
        const tb = recTb(r);
        if (tb && !seen.has(tb)) {
          seen.add(tb);
          tambonLabels.push(tb);
        }
      });
    }

    const charts = {
      countByType: {
        labels: TYPES_O.slice(),
        values: TYPES_O.map((t) => allExec.filter((r) => r.type === t).length)
      },
      countByTambon: {
        labels: tambonLabels.slice(),
        values: tambonLabels.map((tb) => allExec.filter((r) => recTb(r) === tb).length)
      },
      problems: {
        labels: PROB_T.slice(),
        values: PROB_T.map((tag) => statData.filter((r) => r.problem && r.problem.includes(tag)).length),
        denominator: statN
      },
      volumeByType: {
        labels: TYPES_O.slice(),
        values: TYPES_O.map((t) => Math.round(
          allExec.filter((r) => r.type === t).reduce((s, r) => s + effectiveVolume(r), 0)
        ))
      }
    };

    const checked = survey.filter((r) => cleanText(r.status) === 'ตรวจสอบแล้ว').length;
    const pending = survey.filter((r) => {
      const s = cleanText(r.status);
      return s === 'รอการตรวจสอบ' || s === 'รอตรวจสอบ';
    }).length;
    const other = Math.max(0, nSurvey - checked - pending);
    const villageCount = new Set(survey.map((r) => cleanText(r.village)).filter(Boolean)).size;

    const tambonDetails = tambonLabels.map((tb) => {
      const subAll = allExec.filter((r) => recTb(r) === tb);
      const subSurvey = survey.filter((r) => r.tambon === tb);
      const subStat = statData.filter((r) => recTb(r) === tb);
      const vTotal = subAll.reduce((s, r) => s + effectiveVolume(r), 0);
      const villages = new Set(subAll.map((r) => cleanText(r.village)).filter(Boolean)).size;
      const nStatSub = subStat.length;
      const usableCount = subStat.filter(isUsable).length;
      const damagedCount = subStat.filter(isDamaged).length;
      return {
        tambon: tb,
        totalCount: subAll.length,
        surveyCount: subSurvey.length,
        agencyCount: subAll.length - subSurvey.length,
        volume: Math.round(vTotal),
        villageCount: villages,
        usableCount,
        damagedCount,
        statDenominator: nStatSub,
        usablePct: nStatSub ? +(usableCount / nStatSub * 100).toFixed(1) : 0
      };
    }).sort((a, b) => b.totalCount - a.totalCount || a.tambon.localeCompare(b.tambon, 'th'));

    return {
      formulaVersion: SUMMARY_FORMULA_VERSION,
      kpis,
      charts,
      verification: {
        total: nSurvey,
        checked,
        pending,
        other,
        villageCount
      },
      tambonDetails
    };
  }

  return Object.freeze({
    SUMMARY_FORMULA_VERSION,
    NETWORK_TAMBONS,
    STRUCTURE_STATUS,
    DAMAGE_KW,
    TYPES_O,
    PROB_T,
    PROVINCE_SCOPE,
    hasUsableCoordinate,
    structureKey,
    isPlannedRecord,
    isDamaged,
    isUsable,
    isInspectedAgency,
    gfDupKey,
    markDupVolume,
    effectiveVolume,
    agencyTambonKey,
    listCanonicalScopes,
    resolveCanonicalScope,
    prepareAreaData,
    summarizeWaterArea
  });
});
