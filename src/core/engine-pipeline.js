((global) => {
  'use strict';

  const RULES = global.CYCLE_RULES || {};
  const PARSER_SCHEMA = RULES.parserSchemas || {};
  const PATTERN_RULES = RULES.patternRules || {};
  const METRIC_FORMULAS = RULES.metricFormulas || {};
  const { DataUtils } = global.CycleDashboard || {};

  /* =========================================================================
   * CsvParser: PNE StepEnd.csv Parser (Driven by CYCLE_RULES.parserSchemas)
   * ========================================================================= */
  const CsvParser = {
    get BLACKLIST_PATTERNS() {
      return PARSER_SCHEMA.blacklistPatterns || [
        /^impedance/i, /^imp($|[\s_(])/i, /^acr($|[\s_(])/i,
        /^dcir($|[\s_(])/i, /^ir($|[\s_(])/i, /임피던스/i, /내부저항/i
      ];
    },

    get FIELD_ALIASES() {
      return PARSER_SCHEMA.fieldAliases || {};
    },

    normalizeHeaderKey(raw) {
      const s = String(raw || '').trim();
      const withoutUnit = s.replace(/\[.*?\]|\(.*?\)/g, '');
      return withoutUnit.toLowerCase().replace(/[\s_.\-/]+/g, '');
    },

    detectUnitMultiplier(rawHeader, field) {
      const m = String(rawHeader || '').match(/\(([^)]+)\)|\[([^\]]+)\]/);
      if (!m) return 1;
      const unit = (m[1] || m[2] || '').trim().toLowerCase();
      const unitTable = (PARSER_SCHEMA.unitMultipliers && PARSER_SCHEMA.unitMultipliers[field]) || null;
      if (unitTable && Number.isFinite(unitTable[unit])) {
        return unitTable[unit];
      }
      return 1;
    },

    isBlacklistedHeader(rawHeader) {
      const trimmed = String(rawHeader || '').trim();
      return this.BLACKLIST_PATTERNS.some(rx => rx.test(trimmed));
    },

    parseCsvLine(line, delimiter = ',') {
      const out = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inQuotes) {
          if (ch === '"') {
            if (i + 1 < line.length && line[i + 1] === '"') {
              cur += '"';
              i++;
            } else {
              inQuotes = false;
            }
          } else {
            cur += ch;
          }
        } else if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          out.push(cur);
          cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur);
      return out;
    },

    detectStepKind(stepTypeRaw, current, avgCurrent) {
      const kindRules = PARSER_SCHEMA.stepKindRules || {};
      const t = String(stepTypeRaw || '').trim().toLowerCase();
      const dchgRx = kindRules.dischargePattern || /방전|dischg|discharge|dchg/;
      const chgRx = kindRules.chargePattern || /충전|chg|charge/;
      const restRx = kindRules.restPattern || /휴지|rest|pause|ocv|wait/;
      const iThresh = Number.isFinite(kindRules.currentSignThreshold) ? kindRules.currentSignThreshold : 0.02;

      if (dchgRx.test(t)) return 'DISCHARGE';
      if (chgRx.test(t)) return 'CHARGE';
      if (restRx.test(t)) return 'REST';

      const iVal = avgCurrent !== null ? avgCurrent : current;
      if (iVal !== null) {
        if (iVal > iThresh) return 'CHARGE';
        if (iVal < -iThresh) return 'DISCHARGE';
        return 'REST';
      }
      return 'OTHER';
    },

    parse(text, fileName = 'StepEnd.csv', encoding = 'UTF-8') {
      const rawLines = String(text || '').split(/\r?\n/);
      const lines = [];
      for (let i = 0; i < rawLines.length; i++) {
        const l = rawLines[i].trim();
        if (l) lines.push(l);
      }
      if (lines.length < 2) {
        throw new Error('유효한 CSV 데이터 행이 부족합니다.');
      }

      let headerIdx = -1;
      let delimiter = ',';
      let colMap = {};
      let unitScale = {};

      const scanLimit = Math.min(PARSER_SCHEMA.headerScanLimit || 20, lines.length);
      for (let idx = 0; idx < scanLimit; idx++) {
        const commaCount = (lines[idx].match(/,/g) || []).length;
        const tabCount = (lines[idx].match(/\t/g) || []).length;
        const delim = tabCount > commaCount ? '\t' : ',';
        const cells = this.parseCsvLine(lines[idx], delim);
        const candidateMap = {};
        const candidateScale = {};
        let matchedCount = 0;

        cells.forEach((rawCell, colIdx) => {
          if (this.isBlacklistedHeader(rawCell)) return;
          const norm = this.normalizeHeaderKey(rawCell);
          if (!norm) return;
          for (const [field, aliases] of Object.entries(this.FIELD_ALIASES)) {
            if (candidateMap[field] !== undefined) continue;
            if (aliases.includes(norm)) {
              candidateMap[field] = colIdx;
              candidateScale[field] = this.detectUnitMultiplier(rawCell, field);
              matchedCount++;
              break;
            }
          }
        });

        if (matchedCount >= 4 && (candidateMap.stepNo !== undefined || candidateMap.voltage !== undefined || candidateMap.capacity !== undefined)) {
          headerIdx = idx;
          delimiter = delim;
          colMap = candidateMap;
          unitScale = candidateScale;
          break;
        }
      }

      if (headerIdx === -1) {
        throw new Error('StepEnd.csv 표준 컬럼 헤더(StepNo, Voltage, Capacity 등)를 찾을 수 없습니다.');
      }

      const rows = [];
      const getVal = (cells, field) => {
        const idx = colMap[field];
        return idx === undefined || idx >= cells.length ? '' : cells[idx].trim();
      };
      const getNum = (cells, field) => {
        const idx = colMap[field];
        if (idx === undefined || idx >= cells.length) return null;
        const n = DataUtils.parseSafeNumber(cells[idx]);
        if (n === null) return null;
        return n * (unitScale[field] || 1);
      };

      for (let r = headerIdx + 1; r < lines.length; r++) {
        const cells = this.parseCsvLine(lines[r], delimiter);
        if (cells.length < 3) continue;

        const stepNoNum = getNum(cells, 'stepNo');
        const stepNo = stepNoNum !== null ? Math.round(stepNoNum) : null;
        const stepType = getVal(cells, 'stepType');
        const current = getNum(cells, 'current');
        const avgCurrent = getNum(cells, 'avgCurrent');
        const stepKind = this.detectStepKind(stepType, current, avgCurrent);
        const stepTimeSec = DataUtils.parseDurationSeconds(getVal(cells, 'stepTime'));
        const totalTimeSec = DataUtils.parseDurationSeconds(getVal(cells, 'totalTime'));

        const row = {
          rowIndex: r - headerIdx,
          module: getVal(cells, 'module'),
          channel: getVal(cells, 'channel'),
          startTime: getVal(cells, 'startTime'),
          endTime: getVal(cells, 'endTime'),
          stepNo,
          stepType,
          stepKind,
          stateCode: getVal(cells, 'stateCode'),
          stepTimeSec,
          totalTimeSec,
          voltage: getNum(cells, 'voltage'),
          current,
          capacity: getNum(cells, 'capacity'),
          power: getNum(cells, 'power'),
          wattHour: getNum(cells, 'wattHour'),
          temp: getNum(cells, 'temp'),
          avgVoltage: getNum(cells, 'avgVoltage'),
          avgCurrent,
          chargeCap: getNum(cells, 'chargeCap'),
          dischargeCap: getNum(cells, 'dischargeCap'),
          curCycle: (() => {
            const n = getNum(cells, 'curCycle');
            return n !== null ? Math.round(n) : null;
          })(),
          totalCycle: (() => {
            const n = getNum(cells, 'totalCycle');
            return n !== null ? Math.round(n) : null;
          })()
        };

        if (row.stepNo === null && row.voltage === null && row.capacity === null) continue;
        rows.push(row);
      }

      if (rows.length === 0) {
        throw new Error('파싱 가능한 유효 스텝 행이 없습니다.');
      }

      return {
        fileName,
        encoding,
        rowCount: rows.length,
        detectedColumns: Object.keys(colMap),
        rows
      };
    }
  };

  /* =========================================================================
   * PatternAnalyzer: Cycle Grouping & Main/RPT Topology Auto-Detection
   * ========================================================================= */
  const PatternAnalyzer = {
    groupCycles(rows) {
      const hasTotal = rows.some(r => r.totalCycle !== null);
      const hasCur = rows.some(r => r.curCycle !== null);
      const cycleMap = new Map();
      const orderedKeys = [];

      if (hasTotal || hasCur) {
        const distinctTotal = new Set(rows.map(r => r.totalCycle).filter(v => v !== null));
        const useTotal = distinctTotal.size > 1;
        const fallbackIdx = 1;

        for (const row of rows) {
          const keyVal = useTotal ? row.totalCycle : (row.curCycle !== null ? row.curCycle : row.totalCycle);
          const key = keyVal !== null ? keyVal : fallbackIdx;
          if (!cycleMap.has(key)) {
            cycleMap.set(key, {
              cycleKey: key,
              totalCycle: row.totalCycle !== null ? row.totalCycle : key,
              curCycle: row.curCycle !== null ? row.curCycle : key,
              rows: []
            });
            orderedKeys.push(key);
          }
          cycleMap.get(key).rows.push(row);
        }
      } else {
        let cycIdx = 1;
        let prevStep = -Infinity;
        for (const row of rows) {
          const s = row.stepNo !== null ? row.stepNo : 0;
          if (cycleMap.has(cycIdx) && s < prevStep) {
            cycIdx++;
          }
          if (!cycleMap.has(cycIdx)) {
            cycleMap.set(cycIdx, { cycleKey: cycIdx, totalCycle: cycIdx, curCycle: cycIdx, rows: [] });
            orderedKeys.push(cycIdx);
          }
          cycleMap.get(cycIdx).rows.push(row);
          prevStep = s;
        }
      }

      return orderedKeys.map(k => {
        const c = cycleMap.get(k);
        const firstTotal = c.rows.find(r => r.totalCycle !== null)?.totalCycle;
        const firstCur = c.rows.find(r => r.curCycle !== null)?.curCycle;
        c.totalCycle = firstTotal !== undefined ? firstTotal : c.cycleKey;
        c.curCycle = firstCur !== undefined ? firstCur : c.cycleKey;
        c.signatureKey = c.rows.map(r => `${r.stepNo ?? '?'}:${r.stepKind}`).join('>');
        return c;
      });
    },

    median(arr) {
      const valid = arr.filter(v => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
      if (!valid.length) return null;
      const mid = Math.floor(valid.length / 2);
      return valid.length % 2 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
    },

    summarizeTemplateSteps(sampleCycles) {
      const shortPulseMaxSec = Number.isFinite(PATTERN_RULES.shortPulseMaxSec) ? PATTERN_RULES.shortPulseMaxSec : 180;
      const len = sampleCycles[0].rows.length;
      const steps = [];
      for (let i = 0; i < len; i++) {
        const groupRows = sampleCycles.map(c => c.rows[i]).filter(Boolean);
        const rep = groupRows[0];
        const currents = groupRows.map(r => r.avgCurrent !== null ? r.avgCurrent : r.current);
        const endCurrents = groupRows.map(r => r.current);
        const times = groupRows.map(r => r.stepTimeSec);
        const stateCodes = groupRows.map(r => r.stateCode).filter(Boolean);
        const medAvgI = this.median(currents);
        const medEndI = this.median(endCurrents);
        const medTime = this.median(times);

        steps.push({
          index: i,
          stepNo: rep.stepNo,
          stepType: rep.stepType || rep.stepKind,
          kind: rep.stepKind,
          stateCode: stateCodes[0] || '',
          medianCurrent: medEndI !== null ? medEndI : medAvgI,
          medianAvgCurrent: medAvgI,
          medianTimeSec: medTime,
          isShortPulse: rep.stepKind !== 'REST' && medTime !== null && medTime > 0 && medTime <= shortPulseMaxSec,
          role: 'IGNORE'
        });
      }
      return steps;
    },

    detectChargeMode(mainSteps) {
      const chgRules = PATTERN_RULES.chargeModeRules || {};
      const minStepChg = Number.isFinite(chgRules.stepChargingMinSteps) ? chgRules.stepChargingMinSteps : 2;
      const cpRx = chgRules.cpPattern || /\bCP\b|POWER/;
      const chgSteps = mainSteps.filter(s => s.role === 'MAIN_CHARGE');
      if (chgSteps.length >= minStepChg) {
        return `Step Charging (${chgSteps.length}단)`;
      }
      if (chgSteps.length === 1) {
        const sc = (chgSteps[0].stateCode || chgSteps[0].stepType || '').toUpperCase();
        if (cpRx.test(sc)) return 'CP 충전';
        return '단일 CC-CV';
      }
      return '충전 미지정';
    },

    detectPeriodText(cyclesList) {
      if (!cyclesList || cyclesList.length === 0) return '감지 안 됨';
      if (cyclesList.length === 1) return `1회 (Cycle ${cyclesList[0].totalCycle})`;
      const nums = cyclesList.map(c => c.totalCycle).sort((a, b) => a - b);
      const diffs = [];
      for (let i = 1; i < nums.length; i++) {
        const d = nums[i] - nums[i - 1];
        if (d > 0) diffs.push(d);
      }
      if (!diffs.length) return `${cyclesList.length}회`;
      const freq = new Map();
      for (const d of diffs) freq.set(d, (freq.get(d) || 0) + 1);
      const best = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return `매 ${best} Cycle (${cyclesList.length}회)`;
    },

    partitionRptSteps(rptSteps) {
      const steps = rptSteps || [];
      const dcirSet = new Set();
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i];
        if (s.role === 'DCIR_REST' || s.role === 'DCIR_PULSE') {
          dcirSet.add(s);
        }
        if (s.isShortPulse) {
          dcirSet.add(s);
          if (i > 0 && steps[i - 1].kind === 'REST') {
            dcirSet.add(steps[i - 1]);
          }
        }
      }
      return {
        refCandidates: steps.filter(s => !dcirSet.has(s)),
        dcirCandidates: steps.filter(s => dcirSet.has(s))
      };
    },

    analyze(dataset) {
      const dcirMinCurrent = Number.isFinite(PATTERN_RULES.dcirMinCurrentA) ? PATTERN_RULES.dcirMinCurrentA : 0.1;
      const minRptSteps = Number.isFinite(PATTERN_RULES.minRptStepCount) ? PATTERN_RULES.minRptStepCount : 2;
      const excludeInitialOneShot = PATTERN_RULES.excludeInitialOneShot !== false;

      const cycles = this.groupCycles(dataset.rows);
      cycles.forEach((c, idx) => { c.orderIdx = idx; });
      const sigBuckets = new Map();

      for (const cyc of cycles) {
        if (!sigBuckets.has(cyc.signatureKey)) {
          sigBuckets.set(cyc.signatureKey, []);
        }
        sigBuckets.get(cyc.signatureKey).push(cyc);
      }

      const buckets = [...sigBuckets.entries()].map(([sig, list]) => {
        const sample = list[0].rows;
        const hasChg = sample.some(r => r.stepKind === 'CHARGE');
        const hasDchg = sample.some(r => r.stepKind === 'DISCHARGE');
        return { sig, list, hasBoth: hasChg && hasDchg, count: list.length };
      }).sort((a, b) => {
        if (a.hasBoth !== b.hasBoth) return a.hasBoth ? -1 : 1;
        return b.count - a.count;
      });

      const mainBucket = buckets[0];
      const mainSteps = mainBucket ? this.summarizeTemplateSteps(mainBucket.list) : [];

      for (const st of mainSteps) {
        if (st.kind === 'CHARGE') st.role = 'MAIN_CHARGE';
        else if (st.kind === 'DISCHARGE') st.role = 'MAIN_DISCHARGE';
        else st.role = 'IGNORE';
      }

      const firstMainOrderIdx = mainBucket ? mainBucket.list[0].orderIdx : 0;
      const lastMainOrderIdx = mainBucket ? mainBucket.list[mainBucket.list.length - 1].orderIdx : cycles.length - 1;

      const rptBuckets = buckets.slice(1).filter(b => {
        const hasValidSteps = b.list[0].rows.length >= minRptSteps && (b.hasBoth || b.list[0].rows.some(r => r.stepKind !== 'REST'));
        if (!hasValidSteps) return false;
        if (excludeInitialOneShot && b.count === 1) {
          const idx = b.list[0].orderIdx;
          if (idx === 0 || idx < firstMainOrderIdx) return false;
          return idx > firstMainOrderIdx && idx < lastMainOrderIdx;
        }
        return b.count >= 2 || !excludeInitialOneShot;
      }).sort((a, b) => {
        if ((a.count >= 2) !== (b.count >= 2)) return a.count >= 2 ? -1 : 1;
        return b.count - a.count;
      });

      let rptSteps = [];
      const rptCycleNumbers = new Set();
      let rptPeriodText = '감지 안 됨';
      let rptSignatureKey = null;

      if (rptBuckets.length > 0) {
        const sortedRpt = rptBuckets;
        const primaryRpt = sortedRpt[0];
        rptSignatureKey = primaryRpt.sig;
        rptSteps = this.summarizeTemplateSteps(primaryRpt.list);
        primaryRpt.list.forEach(c => rptCycleNumbers.add(c.totalCycle));
        rptPeriodText = this.detectPeriodText(primaryRpt.list);

        let dcirRestIdx = -1;
        let dcirPulseIdx = -1;
        for (let i = 1; i < rptSteps.length; i++) {
          const prev = rptSteps[i - 1];
          const curr = rptSteps[i];
          const absI = Math.abs(curr.medianCurrent ?? curr.medianAvgCurrent ?? 0);
          if (prev.kind === 'REST' && curr.isShortPulse && absI >= dcirMinCurrent) {
            dcirRestIdx = i - 1;
            dcirPulseIdx = i;
            break;
          }
        }

        if (dcirRestIdx !== -1 && dcirPulseIdx !== -1) {
          rptSteps[dcirRestIdx].role = 'DCIR_REST';
          rptSteps[dcirPulseIdx].role = 'DCIR_PULSE';
        }

        const dchgCandidates = rptSteps
          .filter(s => s.kind === 'DISCHARGE' && s.role !== 'DCIR_PULSE')
          .sort((a, b) => (b.medianTimeSec || 0) - (a.medianTimeSec || 0));
        if (dchgCandidates.length > 0) {
          dchgCandidates[0].role = 'RPT_DISCHARGE';
        }

        const chgCandidates = rptSteps
          .filter(s => s.kind === 'CHARGE' && s.role !== 'DCIR_PULSE')
          .sort((a, b) => (b.medianTimeSec || 0) - (a.medianTimeSec || 0));
        if (chgCandidates.length > 0) {
          chgCandidates[0].role = 'RPT_CHARGE';
        }

        if (dcirPulseIdx === -1 && sortedRpt.length > 1) {
          const secondaryRpt = sortedRpt[1];
          const secSteps = this.summarizeTemplateSteps(secondaryRpt.list);
          let secRest = -1;
          let secPulse = -1;
          for (let i = 1; i < secSteps.length; i++) {
            const prev = secSteps[i - 1];
            const curr = secSteps[i];
            const absI = Math.abs(curr.medianCurrent ?? curr.medianAvgCurrent ?? 0);
            if (prev.kind === 'REST' && curr.isShortPulse && absI >= dcirMinCurrent) {
              secRest = i - 1;
              secPulse = i;
              break;
            }
          }
          if (secRest !== -1 && secPulse !== -1) {
            secSteps[secRest].role = 'DCIR_REST';
            secSteps[secPulse].role = 'DCIR_PULSE';
            secSteps.forEach(s => {
              s.splitSignature = secondaryRpt.sig;
              rptSteps.push(s);
            });
            secondaryRpt.list.forEach(c => rptCycleNumbers.add(c.totalCycle));
          }
        }
      }

      const config = {
        mainSignatureKey: mainBucket ? mainBucket.sig : '',
        rptSignatureKey,
        mainSteps,
        rptSteps,
        rptPeriodText,
        chargeModeBadge: this.detectChargeMode(mainSteps),
        totalCycleCount: cycles.length,
        mainCycleCount: mainBucket ? mainBucket.count : 0,
        rptCycleCount: rptCycleNumbers.size,
        matchedTemplateName: null
      };

      return { cycles, config };
    }
  };

  /* =========================================================================
   * TemplateMatcher: StepNo- & Current-Independent Topology Templates
   * ========================================================================= */
  const TemplateMatcher = {
    STORAGE_KEY: 'pne_cycle_dash_templates_v1',

    normalizeTemplate(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const sig = raw.signature && typeof raw.signature === 'object' ? raw.signature : null;
      if (!sig || !sig.mainTopologyKey) return null;
      const mainSeq = Array.isArray(sig.mainSeq)
        ? sig.mainSeq.map(item => ({
            kind: item?.kind || 'OTHER',
            role: item?.role || 'IGNORE'
          }))
        : sig.mainTopologyKey.split('>').filter(Boolean).map(kind => ({
            kind,
            role: kind === 'CHARGE' ? 'MAIN_CHARGE' : (kind === 'DISCHARGE' ? 'MAIN_DISCHARGE' : 'IGNORE')
          }));
      const rptSeq = Array.isArray(sig.rptSeq)
        ? sig.rptSeq.map(item => ({
            kind: item?.kind || 'OTHER',
            isShortPulse: Boolean(item?.isShortPulse),
            role: item?.role || 'IGNORE'
          }))
        : [];
      const normalizedSig = {
        mainTopologyKey: sig.mainTopologyKey,
        rptTopologyKey: typeof sig.rptTopologyKey === 'string'
          ? sig.rptTopologyKey
          : rptSeq.map(x => `${x.kind}${x.isShortPulse ? ':PULSE' : ''}`).join('>'),
        mainSeq,
        rptSeq
      };
      return {
        id: raw.id || `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        schemaVersion: raw.schemaVersion || '1.0',
        name: String(raw.name || '패턴 템플릿').trim(),
        createdAt: raw.createdAt || new Date().toISOString(),
        signature: normalizedSig,
        summary: raw.summary || this.formatSignatureSummary(normalizedSig)
      };
    },

    loadTemplates() {
      const builtIn = (Array.isArray(PATTERN_RULES.defaultTemplates) ? PATTERN_RULES.defaultTemplates : [])
        .map(t => this.normalizeTemplate(t))
        .filter(Boolean);
      try {
        const raw = localStorage.getItem(this.STORAGE_KEY);
        if (!raw) return builtIn;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return builtIn;
        const userList = parsed.map(t => this.normalizeTemplate(t)).filter(Boolean);
        const byId = new Map(userList.map(t => [t.id, t]));
        for (const b of builtIn) {
          if (!byId.has(b.id)) byId.set(b.id, b);
        }
        return [...byId.values()];
      } catch (_) {
        return builtIn;
      }
    },

    saveTemplates(list) {
      try {
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
      } catch (_) {}
    },

    extractTopologySignature(config) {
      const mainSeq = (config.mainSteps || []).map(s => ({
        kind: s.kind,
        role: s.role
      }));
      const rptSeq = (config.rptSteps || []).map(s => ({
        kind: s.kind,
        isShortPulse: Boolean(s.isShortPulse),
        role: s.role
      }));
      return {
        mainTopologyKey: mainSeq.map(x => x.kind).join('>'),
        rptTopologyKey: rptSeq.map(x => `${x.kind}${x.isShortPulse ? ':PULSE' : ''}`).join('>'),
        mainSeq,
        rptSeq
      };
    },

    formatSignatureSummary(sig) {
      const compress = (arr, roleLabelMap) => {
        if (!arr || !arr.length) return '없음';
        const runs = [];
        for (const item of arr) {
          const label = roleLabelMap[item.role] || item.kind;
          const last = runs[runs.length - 1];
          if (last && last.label === label) {
            last.count++;
          } else {
            runs.push({ label, count: 1 });
          }
        }
        return runs.map(r => r.count > 1 ? `${r.label}×${r.count}` : r.label).join(' → ');
      };

      const mainText = compress(sig.mainSeq, {
        MAIN_CHARGE: 'Charge',
        MAIN_DISCHARGE: 'Discharge',
        IGNORE: 'Rest/제외'
      });

      const hasRpt = sig.rptSeq && sig.rptSeq.length > 0;
      if (!hasRpt) return `Main: [${mainText}]`;

      const refParts = [];
      const rptChgCount = sig.rptSeq.filter(s => s.role === 'RPT_CHARGE').length;
      const rptDchgCount = sig.rptSeq.filter(s => s.role === 'RPT_DISCHARGE').length;
      const hasDcir = sig.rptSeq.some(s => s.role === 'DCIR_REST') && sig.rptSeq.some(s => s.role === 'DCIR_PULSE');
      if (rptChgCount) refParts.push(`Ref_Charge×${rptChgCount}`);
      if (rptDchgCount) refParts.push(`Ref_Discharge×${rptDchgCount}`);
      if (hasDcir) refParts.push('DCIR(Rest→Pulse)');
      return `Main: [${mainText}] | RPT: [${refParts.join(', ') || '미지정'}]`;
    },

    createTemplate(name, config) {
      const signature = this.extractTopologySignature(config);
      const summary = this.formatSignatureSummary(signature);
      const tpl = {
        id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        schemaVersion: '2.0',
        name: (name || '').trim() || `패턴 템플릿 (${new Date().toLocaleDateString('ko-KR')})`,
        createdAt: new Date().toISOString(),
        signature,
        summary
      };
      const list = this.loadTemplates();
      const filtered = list.filter(t => t.name !== tpl.name);
      filtered.unshift(tpl);
      this.saveTemplates(filtered);
      return tpl;
    },

    deleteTemplate(id) {
      const next = this.loadTemplates().filter(t => t.id !== id);
      this.saveTemplates(next);
      return next;
    },

    findAndBindMatch(detectedConfig) {
      const templates = this.loadTemplates();
      if (!templates.length) return null;

      const curMainKey = (detectedConfig.mainSteps || []).map(s => s.kind).join('>');
      const curRptKey = (detectedConfig.rptSteps || []).map(s => `${s.kind}${s.isShortPulse ? ':PULSE' : ''}`).join('>');

      let matched = templates.find(t =>
        t.signature.mainTopologyKey === curMainKey &&
        t.signature.rptTopologyKey === curRptKey
      );
      if (!matched && !curRptKey) {
        matched = templates.find(t => t.signature.mainTopologyKey === curMainKey);
      }
      if (!matched) return null;

      const boundConfig = JSON.parse(JSON.stringify(detectedConfig));
      matched.signature.mainSeq.forEach((item, idx) => {
        if (boundConfig.mainSteps[idx]) {
          boundConfig.mainSteps[idx].role = item.role;
        }
      });
      if (matched.signature.rptSeq.length === boundConfig.rptSteps.length) {
        matched.signature.rptSeq.forEach((item, idx) => {
          if (boundConfig.rptSteps[idx]) {
            boundConfig.rptSteps[idx].role = item.role;
          }
        });
      }
      boundConfig.chargeModeBadge = PatternAnalyzer.detectChargeMode(boundConfig.mainSteps);
      boundConfig.matchedTemplateName = matched.name;
      return { template: matched, boundConfig };
    },

    exportJsonString() {
      return JSON.stringify({
        schema: 'pne-cycle-dashboard-templates-v2',
        exportedAt: new Date().toISOString(),
        templates: this.loadTemplates()
      }, null, 2);
    },

    importJsonString(jsonStr) {
      const parsed = JSON.parse(jsonStr);
      const incoming = Array.isArray(parsed) ? parsed : parsed?.templates;
      if (!Array.isArray(incoming)) {
        throw new Error('올바른 템플릿 JSON 형식이 아닙니다.');
      }
      const valid = incoming.map(t => this.normalizeTemplate(t)).filter(Boolean);
      if (!valid.length) {
        throw new Error('가져올 유효한 템플릿이 없습니다.');
      }
      const existing = this.loadTemplates();
      const byId = new Map(existing.map(t => [t.id, t]));
      for (const t of valid) {
        byId.set(t.id, t);
      }
      const merged = [...byId.values()];
      this.saveTemplates(merged);
      return merged;
    }
  };

  /* =========================================================================
   * CycleAggregator: Deterministic Sums, DCIR Formula, Retention & Series
   * ========================================================================= */
  const CycleAggregator = {
    getRowChargeCap(row) {
      if (row.chargeCap !== null && row.chargeCap > 0) return row.chargeCap;
      if (row.capacity !== null && row.capacity > 0) return row.capacity;
      return 0;
    },

    getRowDischargeCap(row) {
      if (row.dischargeCap !== null && row.dischargeCap > 0) return row.dischargeCap;
      if (row.capacity !== null && row.capacity > 0) return Math.abs(row.capacity);
      return 0;
    },

    calcDcir(v0, i0, v1, i1) {
      if (typeof METRIC_FORMULAS.calcDcirMohm === 'function') {
        return METRIC_FORMULAS.calcDcirMohm(v0, i0, v1, i1);
      }
      if (v0 === null || v1 === null || i1 === null) return null;
      const dI = Math.abs(i1 - (i0 ?? 0));
      return dI >= 1e-6 ? (Math.abs(v1 - v0) / dI) * 1000 : null;
    },

    calcDcirGrowth(cur, init) {
      if (typeof METRIC_FORMULAS.calcDcirGrowthPct === 'function') {
        return METRIC_FORMULAS.calcDcirGrowthPct(cur, init);
      }
      return (cur !== null && init > 0) ? ((cur - init) / init) * 100 : null;
    },

    calcRetention(val, ref) {
      if (typeof METRIC_FORMULAS.calcRetentionPct === 'function') {
        return METRIC_FORMULAS.calcRetentionPct(val, ref);
      }
      return (val !== null && ref > 0) ? (val / ref) * 100 : null;
    },

    aggregate(cycles, config) {
      const mainStepRoleMap = new Map();
      for (const s of (config.mainSteps || [])) {
        if (s.stepNo !== null) mainStepRoleMap.set(s.stepNo, s.role);
      }

      const rptStepRoleMap = new Map();
      for (const s of (config.rptSteps || [])) {
        if (s.stepNo !== null) rptStepRoleMap.set(s.stepNo, s.role);
      }

      const records = [];
      let initialDcir = null;

      for (const cyc of cycles) {
        const isMainSig = cyc.signatureKey === config.mainSignatureKey;
        const isRptSig = config.rptSignatureKey && (
          cyc.signatureKey === config.rptSignatureKey ||
          cyc.rows.some(r => rptStepRoleMap.has(r.stepNo) && rptStepRoleMap.get(r.stepNo) !== 'IGNORE')
        );

        let mainChgCap = 0, mainChgWh = 0, mainChgTime = 0, hasMainChg = false;
        let mainDchgCap = 0, mainDchgWh = 0, mainDchgTime = 0, hasMainDchg = false;
        let chgEndTemp = null, chgMaxTemp = null;
        let dchgEndTemp = null, dchgMaxTemp = null;

        let rptChgCap = 0, rptChgWh = 0, hasRptChg = false;
        let rptDchgCap = 0, rptDchgWh = 0, hasRptDchg = false;

        let dcirRestRow = null;
        let dcirPulseRow = null;

        for (let i = 0; i < cyc.rows.length; i++) {
          const r = cyc.rows[i];
          const mainRole = isMainSig
            ? (config.mainSteps[i]?.role || mainStepRoleMap.get(r.stepNo) || 'IGNORE')
            : 'IGNORE';

          if (mainRole === 'MAIN_CHARGE') {
            hasMainChg = true;
            mainChgCap += this.getRowChargeCap(r);
            mainChgWh += (r.wattHour !== null ? Math.abs(r.wattHour) : 0);
            mainChgTime += (r.stepTimeSec !== null ? r.stepTimeSec : 0);
            if (r.temp !== null) {
              chgEndTemp = r.temp;
              chgMaxTemp = chgMaxTemp === null ? r.temp : Math.max(chgMaxTemp, r.temp);
            }
          } else if (mainRole === 'MAIN_DISCHARGE') {
            hasMainDchg = true;
            mainDchgCap += this.getRowDischargeCap(r);
            mainDchgWh += (r.wattHour !== null ? Math.abs(r.wattHour) : 0);
            mainDchgTime += (r.stepTimeSec !== null ? r.stepTimeSec : 0);
            if (r.temp !== null) {
              dchgEndTemp = r.temp;
              dchgMaxTemp = dchgMaxTemp === null ? r.temp : Math.max(dchgMaxTemp, r.temp);
            }
          }

          let rptRole = 'IGNORE';
          if (cyc.signatureKey === config.rptSignatureKey && config.rptSteps[i]) {
            rptRole = config.rptSteps[i].role;
          } else if (isRptSig && r.stepNo !== null && rptStepRoleMap.has(r.stepNo)) {
            rptRole = rptStepRoleMap.get(r.stepNo);
          }

          if (rptRole === 'RPT_CHARGE') {
            hasRptChg = true;
            rptChgCap += this.getRowChargeCap(r);
            rptChgWh += (r.wattHour !== null ? Math.abs(r.wattHour) : 0);
          } else if (rptRole === 'RPT_DISCHARGE') {
            hasRptDchg = true;
            rptDchgCap += this.getRowDischargeCap(r);
            rptDchgWh += (r.wattHour !== null ? Math.abs(r.wattHour) : 0);
          } else if (rptRole === 'DCIR_REST') {
            dcirRestRow = r;
          } else if (rptRole === 'DCIR_PULSE') {
            dcirPulseRow = r;
          }
        }

        let dcirMohm = null;
        let dcirGrowthPct = null;
        if (dcirRestRow && dcirPulseRow) {
          const v0 = dcirRestRow.voltage;
          const i0 = dcirRestRow.current !== null ? dcirRestRow.current : 0;
          const v1 = dcirPulseRow.voltage;
          const i1 = dcirPulseRow.current !== null ? dcirPulseRow.current : dcirPulseRow.avgCurrent;
          dcirMohm = this.calcDcir(v0, i0, v1, i1);
          if (dcirMohm !== null) {
            if (initialDcir === null) initialDcir = dcirMohm;
            dcirGrowthPct = this.calcDcirGrowth(dcirMohm, initialDcir);
          }
        }

        const hasAnyMain = hasMainChg || hasMainDchg;
        const hasAnyRpt = hasRptChg || hasRptDchg || dcirMohm !== null;
        if (!hasAnyMain && !hasAnyRpt) continue;

        records.push({
          totalCycle: cyc.totalCycle,
          curCycle: cyc.curCycle,
          isMain: hasAnyMain,
          isRpt: hasAnyRpt,
          chgCapAh: hasMainChg ? mainChgCap : null,
          chgEnergyWh: hasMainChg ? mainChgWh : null,
          chgTimeSec: hasMainChg ? mainChgTime : null,
          dchgCapAh: hasMainDchg ? mainDchgCap : null,
          dchgEnergyWh: hasMainDchg ? mainDchgWh : null,
          dchgTimeSec: hasMainDchg ? mainDchgTime : null,
          chgEndTemp,
          chgMaxTemp,
          dchgEndTemp,
          dchgMaxTemp,
          rptChgCapAh: hasRptChg ? rptChgCap : null,
          rptChgEnergyWh: hasRptChg ? rptChgWh : null,
          rptDchgCapAh: hasRptDchg ? rptDchgCap : null,
          rptDchgEnergyWh: hasRptDchg ? rptDchgWh : null,
          dcirMohm,
          dcirGrowthPct
        });
      }

      return records;
    },

    getPreviewSummary(cycles, config) {
      const recs = this.aggregate(cycles, config);
      const mainRecs = recs.filter(r => r.isMain);
      const rptRefRecs = recs.filter(r => r.rptDchgCapAh !== null || r.rptChgCapAh !== null);
      const dcirRecs = recs.filter(r => r.dcirMohm !== null);

      const firstDchg = mainRecs.find(r => r.dchgCapAh !== null && r.dchgCapAh > 0);
      const firstChg = mainRecs.find(r => r.chgCapAh !== null && r.chgCapAh > 0);
      const firstDcir = dcirRecs[0];

      const capStr = firstDchg
        ? `초기 방전 ${firstDchg.dchgCapAh.toFixed(3)} Ah`
        : (firstChg ? `초기 충전 ${firstChg.chgCapAh.toFixed(3)} Ah` : '유효 용량 없음');

      return {
        mainCount: mainRecs.length,
        rptRefCount: rptRefRecs.length,
        dcirCount: dcirRecs.length,
        initialCapText: capStr,
        initialDcirMohm: firstDcir ? firstDcir.dcirMohm : null,
        text: `집계 미리보기: Main ${mainRecs.length} cyc (${capStr}) | RPT 용량 ${rptRefRecs.length}회 | DCIR ${dcirRecs.length}회`
      };
    },

    isEnergyMode(view) {
      return view.y1Metric === 'energy' ||
        ((view.y1Metric === 'retention_init' || view.y1Metric === 'retention_spec') && view.y1Unit === 'energy');
    },

    buildSeries(dataset, view) {
      const recs = dataset.records || [];
      const xKey = view.xAxis === 'curCycle' ? 'curCycle' : 'totalCycle';
      const isDchg = view.y1Basis !== 'charge';
      const isEnergyMetric = this.isEnergyMode(view);

      const getRawMainVal = (r) => {
        if (isEnergyMetric) return isDchg ? r.dchgEnergyWh : r.chgEnergyWh;
        return isDchg ? r.dchgCapAh : r.chgCapAh;
      };
      const getRawRptVal = (r) => {
        if (isEnergyMetric) return isDchg ? r.rptDchgEnergyWh : r.rptChgEnergyWh;
        return isDchg ? r.rptDchgCapAh : r.rptChgCapAh;
      };

      let baseRecord = null;
      if (view.baseCycle !== null && Number.isFinite(view.baseCycle)) {
        baseRecord = recs.find(r => r[xKey] === view.baseCycle && getRawMainVal(r) !== null && getRawMainVal(r) > 0);
      }
      if (!baseRecord) {
        baseRecord = recs.find(r => r.isMain && getRawMainVal(r) !== null && getRawMainVal(r) > 0);
      }
      const baseVal = baseRecord ? getRawMainVal(baseRecord) : null;
      const rawSpec = isEnergyMetric ? (view.specEngWh ?? view.specValue) : (view.specCapAh ?? view.specValue);
      const specVal = (rawSpec && rawSpec > 0) ? rawSpec : null;

      const toY1 = (raw) => {
        if (raw === null || raw === undefined) return null;
        if (view.y1Metric === 'retention_init') {
          return this.calcRetention(raw, baseVal);
        }
        if (view.y1Metric === 'retention_spec') {
          return this.calcRetention(raw, specVal);
        }
        return raw;
      };

      const getY2 = (r) => {
        switch (view.y2Metric) {
          case 'dcir': return r.dcirMohm;
          case 'dcir_growth': return r.dcirGrowthPct;
          case 'chg_end_temp': return r.chgEndTemp;
          case 'chg_max_temp': return r.chgMaxTemp;
          case 'dchg_end_temp': return r.dchgEndTemp;
          case 'dchg_max_temp': return r.dchgMaxTemp;
          default: return null;
        }
      };

      const y1MainPoints = [];
      const y1RptPoints = [];
      const y2Points = [];

      for (const r of recs) {
        const x = r[xKey];
        if (x === null || x === undefined) continue;
        if (view.xMin !== null && x < view.xMin) continue;
        if (view.xMax !== null && x > view.xMax) continue;

        if (r.isMain) {
          const y1 = toY1(getRawMainVal(r));
          if (y1 !== null) y1MainPoints.push({ x, y: y1, record: r });
        }

        if (view.showRptOverlay) {
          const rptRaw = getRawRptVal(r);
          const yRpt = toY1(rptRaw);
          if (yRpt !== null) y1RptPoints.push({ x, y: yRpt, record: r });
        }

        if (view.y2Metric !== 'none') {
          const y2 = getY2(r);
          if (y2 !== null) y2Points.push({ x, y: y2, record: r });
        }
      }

      return { y1MainPoints, y1RptPoints, y2Points, baseVal };
    },

    computeSummaryRow(dataset, view) {
      const recs = dataset.records || [];
      const mainRecs = recs.filter(r => r.isMain);
      const isDchg = view.y1Basis !== 'charge';
      const isEnergyMetric = this.isEnergyMode(view);
      const metricField = isEnergyMetric
        ? (isDchg ? 'dchgEnergyWh' : 'chgEnergyWh')
        : (isDchg ? 'dchgCapAh' : 'chgCapAh');

      const validRows = mainRecs.filter(r => r[metricField] !== null && r[metricField] > 0);
      let initRec = null;
      if (view.baseCycle !== null && Number.isFinite(view.baseCycle)) {
        const xKey = view.xAxis === 'curCycle' ? 'curCycle' : 'totalCycle';
        initRec = validRows.find(r => r[xKey] === view.baseCycle) || validRows[0];
      } else {
        initRec = validRows[0];
      }
      const latestRec = validRows[validRows.length - 1];

      const initVal = initRec ? initRec[metricField] : null;
      const latestVal = latestRec ? latestRec[metricField] : null;
      const specVal = isEnergyMetric ? (view.specEngWh ?? view.specValue) : (view.specCapAh ?? view.specValue);
      let retentionPct = null;
      if (view.y1Metric === 'retention_spec' && specVal > 0 && latestVal !== null) {
        retentionPct = this.calcRetention(latestVal, specVal);
      } else if (initVal && initVal > 0 && latestVal !== null) {
        retentionPct = this.calcRetention(latestVal, initVal);
      }

      const dcirRecs = recs.filter(r => r.dcirMohm !== null);
      const latestDcirRec = dcirRecs[dcirRecs.length - 1] || null;

      let maxTemp = null;
      for (const r of mainRecs) {
        for (const t of [r.chgMaxTemp, r.dchgMaxTemp]) {
          if (t !== null) maxTemp = maxTemp === null ? t : Math.max(maxTemp, t);
        }
      }

      const chgTimeRecs = mainRecs.filter(r => r.chgTimeSec !== null && r.chgTimeSec > 0);
      const latestChgTimeRec = chgTimeRecs[chgTimeRecs.length - 1] || null;
      const chgTimeMin = latestChgTimeRec ? latestChgTimeRec.chgTimeSec / 60 : null;

      const lastCycleNum = recs.length ? recs[recs.length - 1].totalCycle : 0;

      return {
        name: dataset.displayName,
        color: dataset.color,
        cycleCount: lastCycleNum,
        isEnergyMetric,
        initVal,
        latestVal,
        initCap: initVal,
        latestCap: latestVal,
        retentionPct,
        latestDcir: latestDcirRec ? latestDcirRec.dcirMohm : null,
        latestDcirGrowth: latestDcirRec ? latestDcirRec.dcirGrowthPct : null,
        maxTemp,
        chgTimeMin
      };
    }
  };

  global.CycleDashboard = global.CycleDashboard || {};
  global.CycleDashboard.CsvParser = CsvParser;
  global.CycleDashboard.PatternAnalyzer = PatternAnalyzer;
  global.CycleDashboard.TemplateMatcher = TemplateMatcher;
  global.CycleDashboard.CycleAggregator = CycleAggregator;
})(typeof window !== 'undefined' ? window : globalThis);
