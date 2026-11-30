#!/usr/bin/env node
'use strict';

const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

const distPath = path.resolve(__dirname, '..', 'dist', 'cycle-dashboard-v2.html');
assert(fs.existsSync(distPath), `Built file not found: ${distPath}`);
const html = fs.readFileSync(distPath, 'utf8');

// 1. Offline & clean policy checks
assert(!/https?:\/\//i.test(html), 'dist HTML must not contain any external http/https URLs');
assert(!/<script[^>]+src=/i.test(html), 'dist HTML must not contain external <script src=...>');
assert(!/<link[^>]+href=/i.test(html), 'dist HTML must not contain external <link href=...>');
assert(!/SampleDataGenerator|btnSampleMenu|btnEmptySampleA/i.test(html), 'dist HTML must not contain built-in sample data');
assert(!/\b(alert|confirm|prompt)\s*\(/.test(html), 'dist HTML must not contain native popups');
console.log('[PASS] Offline standalone, zero sample data, zero native popups verified');

const m = html.match(/<script>([\s\S]*?)<\/script>/);
assert(m && m[1], 'Inline <script> not found in dist HTML');

const storage = new Map();
const windowListeners = new Map();
const windowObj = {
  devicePixelRatio: 2,
  innerWidth: 1440,
  innerHeight: 900,
  addEventListener: (ev, fn) => {
    if (!windowListeners.has(ev)) windowListeners.set(ev, new Set());
    windowListeners.get(ev).add(fn);
  },
  removeEventListener: (ev, fn) => {
    if (windowListeners.has(ev)) windowListeners.get(ev).delete(fn);
  }
};
const sandbox = {
  window: windowObj,
  globalThis: windowObj,
  document: {
    addEventListener: () => {},
    createElement: () => ({ getContext: () => ({}), addEventListener: () => {} })
  },
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v))
  },
  TextDecoder,
  console,
  Math,
  Number,
  String,
  Array,
  Object,
  Map,
  Set,
  Date,
  JSON,
  Error,
  RegExp,
  Promise,
  URL,
  Blob,
  setTimeout,
  requestAnimationFrame: (fn) => fn()
};
vm.createContext(sandbox);
vm.runInContext(m[1], sandbox);

const BI = sandbox.window.CYCLE_BUILD_INFO;
const CR = sandbox.window.CYCLE_RULES;
const CD = sandbox.window.CycleDashboard;

assert(BI && BI.version && BI.builtAt && BI.rulesHash, 'CYCLE_BUILD_INFO missing');
assert(CR && CR.parserSchemas && CR.patternRules && CR.metricFormulas && CR.chartPresets, 'CYCLE_RULES registry incomplete');
assert(CD && CD.DataUtils && CD.CsvParser && CD.PatternAnalyzer && CD.TemplateMatcher && CD.CycleAggregator && CD.CycParser && CD.FilePairer && CD.ChartRenderer && CD.ProjectManager && CD.UiController, 'CycleDashboard modules incomplete');
console.log(`[PASS] Bundle initialized cleanly (v${BI.version}, rulesHash=${BI.rulesHash})`);

// 2. Sentinel, Duration & CP949/EUC-KR decoding
assert.strictEqual(CD.DataUtils.parseSafeNumber('9.99e37'), null);
assert.strictEqual(CD.DataUtils.parseSafeNumber('-1.5e12'), null);
assert.strictEqual(CD.DataUtils.parseDurationSeconds('01:02:03.5'), 3723.5);
const euckrBytes = new Uint8Array([0xC3, 0xE6, 0xC0, 0xFC, 0x2C, 0xB9, 0xE6, 0xC0, 0xFC, 0x2C, 0xC8, 0xDE, 0xC1, 0xF6]);
assert.strictEqual(CD.DataUtils.decodeBuffer(euckrBytes.buffer).text, '충전,방전,휴지');
console.log('[PASS] Sentinel, duration, and CP949/EUC-KR decoding verified');

function formatHMS(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const min = Math.floor((s % 3600) / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:${rem}`;
}

function makeTestCsv({ shiftedSteps = false, withInitialFormation = false, withRpt = true } = {}) {
  const headers = [
    'Module', 'Channel', 'StartTime', 'EndTime', 'StepNo', 'StepType', 'StateCode',
    'StepTime', 'TotalTime', 'Voltage(V)', 'Current(A)', 'Capacity(Ah)', 'Power(W)',
    'WattHour(Wh)', 'Temp(C)', 'AvgVoltage', 'AvgCurrent', 'ChargeCap', 'DischargeCap',
    'Impedance', 'CurCycle', 'TotalCycle'
  ];
  const lines = [headers.join(',')];
  const st = shiftedSteps
    ? { c1: 9, c2: 10, c3: 11, r1: 12, d: 13, r2: 14, rc: 20, rr1: 21, rd: 22, rr2: 23, rs: 24, dr: 25, dp: 26, da: 27 }
    : { c1: 6, c2: 7, c3: 8, r1: 9, d: 10, r2: 11, rc: 12, rr1: 13, rd: 14, rr2: 15, rs: 16, dr: 17, dp: 18, da: 19 };

  let cum = 0;
  let cur = 0;
  const push = (no, type, code, sec, v, i, cap, wh, t, cc, dc, tot, curC) => {
    cum += sec;
    lines.push([
      'M1', 'CH1', '2026-10-01 00:00:00', '2026-10-01 00:10:00',
      no, type, code, formatHMS(sec), formatHMS(cum),
      v.toFixed(4), i.toFixed(4), cap.toFixed(4), (v * i).toFixed(3), wh.toFixed(4),
      t.toFixed(2), v.toFixed(4), i.toFixed(4), cc.toFixed(4), dc.toFixed(4),
      '999.99', curC, tot
    ].join(','));
  };

  if (withInitialFormation) {
    push(2, '방전', 'CC', 1800, 2.5, -2.0, 5.1, 18.0, 25, 0, 5.1, 1, 1);
    push(3, '휴지', 'TIME', 300, 2.9, 0, 0, 0, 25, 0, 0, 1, 1);
  }

  const startCyc = withInitialFormation ? 2 : 1;
  const endCyc = withInitialFormation ? 50 : 200;
  for (let cyc = startCyc; cyc <= endCyc; cyc++) {
    const prog = (cyc - startCyc) / Math.max(1, endCyc - startCyc);
    const dCap = 5.527 * (1 - 0.1 * prog);
    const dWh = 20.00 * (1 - 0.14 * prog);
    if (withRpt && (cyc === 100 || cyc === 200)) {
      cur = 1;
      push(st.rc, '충전', 'CCCV', 6000, 4.2, 0.275, dCap, dWh * 1.04, 28, dCap, 0, cyc, cur);
      push(st.rr1, '휴지', 'TIME', 1800, 4.19, 0, 0, 0, 27, 0, 0, cyc, cur);
      push(st.rd, '방전', 'CC', 6200, 2.5, -2.75, dCap, dWh, 29, 0, dCap, cyc, cur);
      push(st.rr2, '휴지', 'TIME', 1800, 2.85, 0, 0, 0, 27, 0, 0, cyc, cur);
      push(st.rs, '충전', 'CC', 3000, 3.74, 2.75, dCap * 0.5, dWh * 0.5, 27, dCap * 0.5, 0, cyc, cur);
      const v0 = 3.71;
      const targetDcir = cyc === 100 ? 17.0 : 20.4;
      const v1 = v0 - (targetDcir / 1000) * 10.0;
      push(st.dr, '휴지', 'TIME', 1800, v0, 0, 0, 0, 26, 0, 0, cyc, cur);
      push(st.dp, '방전', 'PULSE', 10, v1, -10.0, 0.0278, 0.1, 26.5, 0, 0.0278, cyc, cur);
      push(st.da, '휴지', 'TIME', 600, 3.69, 0, 0, 0, 26, 0, 0, cyc, cur);
    } else {
      cur++;
      const c1 = dCap * 0.18, c2 = dCap * 0.50, c3 = dCap - c1 - c2;
      push(st.c1, '충전', 'CC', 360, 4.02, shiftedSteps ? 9.5 : 10.0, c1, c1 * 3.8, 34, c1, 0, cyc, cur);
      push(st.c2, '충전', 'CC', 1740, 4.15, shiftedSteps ? 5.4 : 5.7, c2, c2 * 3.98, 33, c2, 0, cyc, cur);
      push(st.c3, '충전', 'CCCV', 2940, 4.20, 0.5, c3, c3 * 4.14, 30, c3, 0, cyc, cur);
      push(st.r1, '휴지', 'TIME', 300, 4.19, 0, 0, 0, 29, 0, 0, cyc, cur);
      push(st.d, '방전', 'CC', 1980, 2.50, -10.0, dCap, dWh, 36, 0, dCap, cyc, cur);
      push(st.r2, '휴지', 'TIME', 300, 2.91, 0, 0, 0, 34, 0, 0, cyc, cur);
    }
  }
  return lines.join('\n');
}

// 3. Parsing, Impedance exclusion, RPT disjoint partition, DCIR formula
const csvA = makeTestCsv({ shiftedSteps: false, withInitialFormation: false, withRpt: true });
const parsedA = CD.CsvParser.parse(csvA, 'Cell_A.csv', 'UTF-8');
assert(!parsedA.detectedColumns.includes('impedance'), 'Impedance must be excluded');
const analyzedA = CD.PatternAnalyzer.analyze(parsedA);
assert.strictEqual(analyzedA.config.chargeModeBadge, 'Step Charging (3단)');
assert.strictEqual(analyzedA.config.rptCycleCount, 2);

const parts = CD.PatternAnalyzer.partitionRptSteps(analyzedA.config.rptSteps);
const refStepNos = Array.from(parts.refCandidates, s => s.stepNo);
const dcirStepNos = Array.from(parts.dcirCandidates, s => s.stepNo);
assert.strictEqual(refStepNos.filter(n => dcirStepNos.includes(n)).length, 0);
assert.deepStrictEqual(dcirStepNos, [17, 18]);
console.log('[PASS] Impedance exclusion, 3-stage detection, and RPT disjoint partitioning verified');

// 4. 1-time initial formation cycle excluded from RPT
const csvFormation = makeTestCsv({ shiftedSteps: false, withInitialFormation: true, withRpt: false });
const analyzedFormation = CD.PatternAnalyzer.analyze(CD.CsvParser.parse(csvFormation, 'Formation.csv', 'UTF-8'));
assert.strictEqual(analyzedFormation.config.mainSteps.length, 6);
assert.strictEqual(analyzedFormation.config.rptSteps.length, 0);
console.log('[PASS] 1-time initial formation cycle excluded from RPT auto-detection');

// 5. Energy Retention & Separate Spec (Cap Ah vs Eng Wh) + DCIR Growth
const recordsA = CD.CycleAggregator.aggregate(analyzedA.cycles, analyzedA.config);
const dsA = { displayName: 'Cell_A', color: '#1E3A5F', records: recordsA };
const r100 = recordsA.find(r => r.totalCycle === 100);
const r200 = recordsA.find(r => r.totalCycle === 200);
assert(Math.abs(r100.dcirMohm - 17.0) < 1e-3);
assert(Math.abs(r200.dcirGrowthPct - 20.0) < 1e-2);

const viewCapSpec = {
  xAxis: 'totalCycle', xMin: null, xMax: null,
  y1Metric: 'retention_spec', y1Unit: 'capacity', y1Basis: 'discharge',
  baseCycle: null, specCapAh: 5.527, specEngWh: 22.0, showRptOverlay: true, y2Metric: 'dcir'
};
const viewEngSpec = { ...viewCapSpec, y1Unit: 'energy' };
assert(Math.abs(CD.CycleAggregator.buildSeries(dsA, viewCapSpec).y1MainPoints[0].y - 100.0) < 1e-3);
assert(Math.abs(CD.CycleAggregator.buildSeries(dsA, viewEngSpec).y1MainPoints[0].y - (20 / 22) * 100) < 1e-3);
console.log('[PASS] Energy Retention, separate Spec, and DCIR Growth verified');

// 6. TemplateMatcher StepNo-independent matching + legacy schema fallback
const tpl = CD.TemplateMatcher.createTemplate('3단 Step + RPT', analyzedA.config);
const parsedB = CD.CsvParser.parse(makeTestCsv({ shiftedSteps: true }), 'Cell_B.csv', 'UTF-8');
const matchB = CD.TemplateMatcher.findAndBindMatch(CD.PatternAnalyzer.analyze(parsedB).config);
assert(matchB && matchB.template.id === tpl.id);
assert.deepStrictEqual(
  Array.from(matchB.boundConfig.mainSteps.filter(s => s.role === 'MAIN_CHARGE'), s => s.stepNo),
  [9, 10, 11]
);

// Legacy v1 template missing schemaVersion, summary, and rptSeq
const legacyJson = JSON.stringify([{
  id: 'legacy_1',
  name: 'Legacy_3Step',
  signature: { mainTopologyKey: 'CHARGE>CHARGE>CHARGE>REST>DISCHARGE>REST' }
}]);
storage.set(CD.TemplateMatcher.STORAGE_KEY, legacyJson);
const loadedLegacy = CD.TemplateMatcher.loadTemplates();
assert.strictEqual(loadedLegacy.length, 1);
assert.strictEqual(loadedLegacy[0].signature.mainSeq.length, 6);
assert(loadedLegacy[0].summary.includes('Main:'));
console.log('[PASS] Template topology matching & legacy localStorage fallback verified');

// 7. ChartRenderer default 4:3, axis presets, custom labels, style/legend, and destroy() cleanup
const makeMockCtx = (drawLog) => ({
  save: () => {},
  restore: () => {},
  scale: () => {},
  fillRect: (x, y, w, h) => drawLog.fillRects.push({ x, y, w, h, fillStyle: drawLog.fillStyle }),
  strokeRect: (x, y, w, h) => drawLog.strokeRects.push({ x, y, w, h, strokeStyle: drawLog.strokeStyle }),
  beginPath: () => {},
  closePath: () => {},
  rect: () => {},
  clip: () => {},
  moveTo: () => {},
  lineTo: () => {},
  arc: () => drawLog.arcs.push(drawLog.fillStyle),
  fill: () => {},
  stroke: () => drawLog.strokes.push(drawLog.strokeStyle),
  fillText: (txt, x, y) => drawLog.texts.push({ txt, x, y, fillStyle: drawLog.fillStyle, font: drawLog.font }),
  translate: () => {},
  rotate: () => {},
  setLineDash: () => {},
  measureText: (txt) => ({ width: String(txt || '').length * 6.5 }),
  set fillStyle(v) { drawLog.fillStyle = v; },
  get fillStyle() { return drawLog.fillStyle; },
  set strokeStyle(v) { drawLog.strokeStyle = v; },
  get strokeStyle() { return drawLog.strokeStyle; },
  set font(v) { drawLog.font = v; },
  get font() { return drawLog.font; }
});
const drawLog = { fillRects: [], strokeRects: [], arcs: [], strokes: [], texts: [], fillStyle: '', strokeStyle: '', font: '' };
const origCreateElement = sandbox.document.createElement;
sandbox.document.createElement = (tag) => {
  if (tag === 'canvas') {
    return { width: 800, height: 600, style: {}, getContext: () => makeMockCtx(drawLog) };
  }
  return origCreateElement(tag);
};

const mockCanvas = {
  parentElement: { clientWidth: 800, clientHeight: 600, querySelector: () => null },
  style: {},
  addEventListener: () => {},
  getContext: () => makeMockCtx(drawLog)
};
const renderer = new CD.ChartRenderer(mockCanvas, {}, () => {});
assert.strictEqual(renderer.state.aspectRatio, '4:3');

assert(CR.chartPresets.AXIS_TITLE_PRESETS?.en_short && CR.chartPresets.AXIS_TITLE_PRESETS?.en_full && CR.chartPresets.AXIS_TITLE_PRESETS?.ko, 'AXIS_TITLE_PRESETS must include en_short, en_full, ko');
assert(CR.chartPresets.DEFAULT_CHART_STYLE?.y1 && CR.chartPresets.DEFAULT_CHART_STYLE?.y2, 'DEFAULT_CHART_STYLE missing');
assert(CR.chartPresets.DEFAULT_LEGEND_CONFIG?.position === 'inside-tr', 'DEFAULT_LEGEND_CONFIG.position must be inside-tr');
assert.strictEqual(
  CD.DataUtils.ENGINEERING_PALETTE.slice(0, 5).join(','),
  '#111827,#DC2626,#2563EB,#16A34A,#EA580C',
  'Default palette must start with Black/Red/Blue/Green/Orange'
);
assert(Array.isArray(CR.chartPresets.quickColorSwatches) && CR.chartPresets.quickColorSwatches.length >= 8, 'quickColorSwatches missing');

const viewRetEng = { xAxis: 'totalCycle', y1Metric: 'retention_init', y1Unit: 'energy', y1Basis: 'discharge', y2Metric: 'dcir', xMin: null, xMax: null, y1Min: null, y1Max: null, y2Min: null, y2Max: null };
assert.strictEqual(
  renderer.getAxisLabels(viewRetEng, { axisTitlePreset: 'en_full', axisTitles: {} }).y1Label,
  'Discharge Energy Retention vs Initial (%)'
);
assert.strictEqual(
  renderer.getAxisLabels(viewRetEng, { axisTitlePreset: 'en_short', axisTitles: {} }).y1Label,
  'Energy Retention (% vs. Initial)'
);
assert.strictEqual(
  renderer.getAxisLabels(viewRetEng, { axisTitlePreset: 'ko', axisTitles: {} }).xLabel,
  '사이클 수 (Cycle)'
);
assert.strictEqual(
  renderer.getAxisLabels(viewRetEng, { axisTitlePreset: 'en_short', axisTitles: { y1: 'Custom Retention (%)' } }).y1Label,
  'Custom Retention (%)'
);

const plotTop = renderer.computePlotBox(800, 600, '4:3', true, 1, { visible: true, position: 'top', fontSize: 11.5 });
const plotInside = renderer.computePlotBox(800, 600, '4:3', true, 1, { visible: true, position: 'inside-tr', fontSize: 11.5 });
const plotHidden = renderer.computePlotBox(800, 600, '4:3', true, 1, { visible: false, position: 'top', fontSize: 11.5 });
assert(plotInside.h >= plotTop.h && plotHidden.h === plotInside.h, 'Inside/hidden legend should expand plot box');

// 8. Auto-axis range rules (X 100-ceil, Y1 zero+10% snap, Y2 <= 50% plot height), typography & custom legend labels
const ax310 = renderer.computeAutoXBounds(310, null, null);
assert.strictEqual(ax310.min, 0);
assert.strictEqual(ax310.max, 400);
const ax60 = renderer.computeAutoXBounds(60, null, null);
assert.strictEqual(ax60.min, 0);
assert.strictEqual(ax60.max, 100);

const ay1Init = renderer.computeAutoY1Bounds(100, { y1Metric: 'retention_init', y1Min: null, y1Max: null });
assert.strictEqual(ay1Init.min, 0);
assert.strictEqual(ay1Init.max, 110);
const ay1Spec = renderer.computeAutoY1Bounds(102, { y1Metric: 'retention_spec', y1Min: null, y1Max: null });
assert.strictEqual(ay1Spec.min, 0);
assert.strictEqual(ay1Spec.max, 115);
const ay1Eng = renderer.computeAutoY1Bounds(18.5, { y1Metric: 'energy', y1Min: null, y1Max: null });
assert.strictEqual(ay1Eng.min, 0);
assert.strictEqual(ay1Eng.max, 20.5);
const ay1Cap = renderer.computeAutoY1Bounds(5.5, { y1Metric: 'capacity', y1Min: null, y1Max: null });
assert.strictEqual(ay1Cap.min, 0);
assert.strictEqual(ay1Cap.max, 6.5);

const ay2Dcir = renderer.computeAutoY2Bounds(17.0, 20.4, { y2Min: null, y2Max: null });
assert((20.4 - ay2Dcir.min) / (ay2Dcir.max - ay2Dcir.min) <= 0.5 + 1e-9, 'Y2 max data must stay at or below 50% plot height');

dsA.id = 'cell_test_a';
drawLog.fillRects.length = 0; drawLog.arcs.length = 0; drawLog.texts.length = 0;
renderer.setData([dsA], { ...viewCapSpec, y2Metric: 'dcir' }, '4:3', null, null, {
  axisTitlePreset: 'en_short',
  axisTitles: { x: 'Custom Cycle (N)' },
  style: {
    y1: { lineStyle: 'solid', lineWidth: 2.0, marker: 'none', markerSize: 3.5 },
    y2: { lineStyle: 'dashed', lineWidth: 1.6, marker: 'none', markerSize: 3.5, colorMode: 'custom', customColor: '#DC2626' }
  },
  legend: {
    visible: true,
    position: 'inside-tr',
    fontSize: 12,
    showY2Prefix: false,
    customLabels: { cell_test_a: 'Ref Cell 1', __rpt: 'Ref Check', __y2: 'Cell DCIR' }
  },
  typography: { axisTitleSize: 15, axisTickSize: 13 }
});
assert.strictEqual(drawLog.arcs.length, 0, 'marker: none must not draw arc markers');
assert(drawLog.texts.some(t => t.txt === 'Custom Cycle (N)' && String(t.font).startsWith('bold 15px')), 'Custom X axis title and 15px title font must apply');
assert(drawLog.texts.some(t => t.txt === '0' && String(t.font).startsWith('13px')), 'Custom 13px tick font must apply');
assert(drawLog.texts.some(t => t.txt === 'DCIR (mΩ)' && t.fillStyle === '#DC2626'), 'Custom Y2 color must apply to Y2 axis title');
assert(drawLog.fillRects.some(r => r.fillStyle === 'rgba(255, 255, 255, 0.92)'), 'inside-tr legend box must render');
assert(drawLog.texts.some(t => t.txt === 'Ref Cell 1'), 'Custom cell legend label must render');
assert(drawLog.texts.some(t => t.txt === 'Ref Check'), 'Custom RPT legend label must render');
assert(drawLog.texts.some(t => t.txt === 'Cell DCIR'), 'Custom Y2 legend label must render');

mockCanvas.parentElement.clientWidth = 320;
mockCanvas.parentElement.clientHeight = 240;
drawLog.texts.length = 0;
const expNarrow = renderer.render(3);

mockCanvas.parentElement.clientWidth = 1600;
mockCanvas.parentElement.clientHeight = 900;
drawLog.texts.length = 0;
const expWide = renderer.render(3);

assert(expNarrow && expWide && expNarrow.width === expWide.width && expNarrow.height === expWide.height, '3x export size must be identical regardless of browser window size');
assert(drawLog.texts.some(t => t.txt === 'Ref Cell 1') && drawLog.texts.some(t => t.txt === 'Cell DCIR'), '3x export must keep custom legend text');

// Verify multi-row top external legend never clips above canvas (y >= 8)
const dsMany = [0, 1, 2, 3, 4].map(i => ({ ...dsA, id: `c_${i}`, displayName: `Long_Cell_Sample_Name_${i}` }));
drawLog.texts.length = 0;
renderer.setData(dsMany, { ...viewCapSpec, y2Metric: 'dcir' }, '4:3', null, null, {
  axisTitlePreset: 'en_short',
  axisTitles: {},
  style: CR.chartPresets.DEFAULT_CHART_STYLE,
  legend: { visible: true, position: 'top', fontSize: 12, showY2Prefix: true, customLabels: {} },
  typography: CR.chartPresets.DEFAULT_TYPOGRAPHY
});
const expTopLegend = renderer.render(3);
assert(expTopLegend && expTopLegend.height > expNarrow.height, 'Multi-row top legend export must expand top padding cleanly');
assert(drawLog.texts.filter(t => t.txt.startsWith('Long_Cell')).every(t => t.y >= 8), 'Top legend labels must not clip at top edge');

assert.strictEqual(windowListeners.get('mouseup')?.size, 1);
renderer.destroy();
assert.strictEqual(windowListeners.get('mouseup')?.size, 0);
console.log('[PASS] Auto-axis rules, typography, custom legend labels, 3x export, and destroy() verified');

// 9. ProjectManager (.cdat) serialization & deserialization round-trip integrity
const PM = CD.ProjectManager;
assert.strictEqual(PM.SCHEMA_ID, 'pne-cycle-project-v2');
assert.strictEqual(PM.getFolderDisplayName(), '미지정 (다운로드 방식)');

const sampleUiState = {
  gridMode: '2x2',
  syncXAxis: true,
  commonSpecCap: 5.5,
  commonSpecEng: 20.0,
  eolEnabled: true,
  eolValue: 80,
  defaultAxisTitlePreset: 'en_short',
  defaultTypography: { axisTitleSize: 14, axisTickSize: 12 },
  defaultLegendFontSize: 11,
  activeChartId: 'chart_rt_1',
  datasets: [{
    id: 'cell_rt_1',
    displayName: 'Cell #RT',
    color: '#DC2626',
    parsed: { fileName: 'Original_StepEnd.csv', fileSize: 123456, rows: [{ raw: 'must_strip' }] },
    cycles: [{ cycleNo: 1, steps: [] }],
    config: analyzedA.config,
    records: recordsA,
    linkedFiles: {
      stepEndFileName: 'Original_StepEnd.csv',
      stepEndFileSize: 123456,
      cycFileName: null,
      cycFileSize: null
    }
  }],
  charts: [{
    id: 'chart_rt_1',
    title: 'Life & DCIR',
    cellIds: ['cell_rt_1', 'dangling_id'],
    aspectRatio: '16:9',
    axisTitlePreset: 'ko',
    axisTitles: { x: 'Cycle (N)', y1: 'Retention (%)', y2: '' },
    style: {
      y1: { lineStyle: 'solid', lineWidth: 2.2, marker: 'square', markerSize: 4 },
      y2: { lineStyle: 'dotted', lineWidth: 1.8, marker: 'none', markerSize: 3, colorMode: 'custom', customColor: '#2563EB' }
    },
    legend: {
      visible: true,
      position: 'inside-br',
      fontSize: 11,
      showY2Prefix: false,
      customLabels: { cell_rt_1: 'Cell #RT Custom', __y2: 'DCIR' }
    },
    typography: { axisTitleSize: 14, axisTickSize: 12 },
    kpiCollapsed: true,
    view: { ...viewCapSpec, y2Metric: 'dcir' }
  }]
};

const serialized = PM.serializeProject(sampleUiState, BI);
assert.strictEqual(serialized.schema, 'pne-cycle-project-v2');
assert.strictEqual(serialized.appVersion, BI.version);
assert.strictEqual(serialized.rulesHash, BI.rulesHash);
const jsonStr = JSON.stringify(serialized);
assert(!jsonStr.includes('must_strip'), 'Raw CSV rows must NOT be serialized into .cdat');
assert.strictEqual(serialized.datasets[0].linkedFiles.stepEndFileName, 'Original_StepEnd.csv');
assert.strictEqual(serialized.datasets[0].linkedFiles.stepEndFileSize, 123456);

const restored = PM.deserializeProject(jsonStr);
assert.strictEqual(restored.workspace.gridMode, '2x2');
assert.strictEqual(restored.workspace.eolEnabled, true);
assert.strictEqual(restored.datasets.length, 1);
assert.strictEqual(restored.datasets[0].cycles, null);
assert.strictEqual(restored.datasets[0].parsed.fromProject, true);
assert.strictEqual(restored.datasets[0].records.length, recordsA.length);
assert.strictEqual(restored.charts[0].cellIds.join(','), 'cell_rt_1', 'Dangling cellIds must be stripped');
assert.strictEqual(restored.charts[0].style.y2.customColor, '#2563EB');
assert.strictEqual(restored.charts[0].legend.customLabels.cell_rt_1, 'Cell #RT Custom');

// Restored dataset renders cleanly without raw CSV
const restoredRenderer = new CD.ChartRenderer(mockCanvas, {}, () => {});
drawLog.texts.length = 0;
restoredRenderer.setData(restored.datasets, restored.charts[0].view, restored.charts[0].aspectRatio, null, null, restored.charts[0]);
const restoredExport = restoredRenderer.render(3);
assert(restoredExport && restoredExport.width > 0 && drawLog.texts.some(t => t.txt === 'Cell #RT Custom'), 'Restored .cdat dataset must render & export cleanly');
restoredRenderer.destroy();

// Partial legacy/incomplete project fallback & invalid schema rejection
const partial = PM.deserializeProject({
  schema: 'pne-cycle-project-v1',
  datasets: [{ id: 'c1', displayName: 'Partial', records: recordsA }],
  charts: [{ id: 'ch1', cellIds: ['c1'] }]
});
assert.strictEqual(partial.charts[0].aspectRatio, '4:3');
assert.strictEqual(partial.charts[0].legend.position, 'inside-tr');
assert.throws(() => PM.deserializeProject('{"schema":"unknown-schema","datasets":[],"charts":[]}'), /지원하지 않는/);
console.log('[PASS] ProjectManager (.cdat) round-trip serialization, restore render, and schema validation verified');

// 10. CycParser (.cyc 120B binary streaming indexer & on-demand slicer)
(async () => {
  const CP = CD.CycParser;
  const H = 480;
  const R = 120;
  const T = 44;
  const totalRecs = 2500; // 3 steps: [0..499 CHARGE], [500..1999 DISCHARGE], [2000..2499 REST]
  const buf = new ArrayBuffer(H + totalRecs * R + T);
  const view = new DataView(buf);

  for (let i = 0; i < totalRecs; i++) {
    const base = H + i * R;
    let stepTime, v, cur, cap, wh, temp;
    if (i < 500) {
      stepTime = i * 2;
      v = 3.2 + (i / 499) * 1.0;
      cur = 5.0;
      cap = (i / 499) * 5.2;
      wh = cap * 3.8;
      temp = 26.0 + (i / 499) * 3.0;
    } else if (i < 2000) {
      const local = i - 500;
      stepTime = local * 1.5;
      v = 4.18 - (local / 1499) * 1.6;
      if (local === 300) v = 2.15; // sharp min voltage peak
      if (local === 900) v = 4.35; // sharp max voltage peak
      cur = -10.0;
      cap = (local / 1499) * 5.4;
      wh = cap * 3.6;
      temp = 28.0 + (local / 1499) * 8.0;
      if (local === 100) temp = NaN; // NaN defense
      if (local === 200) { cap = 1.5e12; wh = 1.5e12; } // Sentinel defense
      if (local === 201) wh = NaN; // Trigger fallback offset 92
    } else {
      const local = i - 2000;
      stepTime = local * 1.0;
      v = 2.95 + (local / 499) * 0.15;
      cur = 0.0;
      cap = 0.0;
      wh = 0.0;
      temp = 27.5;
    }

    view.setFloat32(base + 48, stepTime, true);
    view.setFloat32(base + 60, v, true);
    view.setFloat32(base + 64, cur, true);
    view.setFloat32(base + 68, cap, true);
    view.setFloat32(base + 84, wh, true);
    if (i === 700) {
      view.setFloat32(base + 92, 1.5e12, true);
      view.setFloat32(base + 96, 1.5e12, true);
    } else if (i === 701) {
      view.setFloat32(base + 92, 4.25, true);
    }
    view.setFloat32(base + 108, temp, true);
    view.setFloat32(base + 112, 999.77, true); // forbidden equipment impedance offset
  }

  const cycBlob = new Blob([buf]);
  cycBlob.name = 'Synthetic_Test.cyc';

  const detected = await CP.detectProfile(cycBlob);
  assert.strictEqual(detected.profile.id, 'pne_cyc_120b_h480');
  assert.strictEqual(detected.totalRecords, totalRecs);
  assert.strictEqual(CR.parserSchemas.binaryFormats.cyc120B.enabled, true);

  const progressLog = [];
  const indexed = await CP.indexFile(cycBlob, (pct) => progressLog.push(pct));
  assert.strictEqual(indexed.totalRecords, totalRecs);
  assert.strictEqual(indexed.stepRanges.length, 3, 'Must detect 3 step resets');
  assert.strictEqual(
    Array.from(indexed.stepRanges, s => `${s.stepIndex}:${s.startRecord}-${s.endRecord}:${s.kind}`).join(','),
    '1:0-499:CHARGE,2:500-1999:DISCHARGE,3:2000-2499:REST'
  );
  assert.strictEqual(progressLog[progressLog.length - 1], 100);

  // Slice Step 2 (1500 records) downsampled to <= 200 points preserving endpoints & V peaks
  const sliced = await CP.readRange(cycBlob, 500, 1999, { maxPoints: 200, profile: detected.profile });
  assert(sliced.length <= 200 && sliced.length >= 10, `Unexpected decimated length: ${sliced.length}`);
  assert(Math.abs(sliced[0].timeSec - 0) < 1e-6, 'Must preserve start endpoint');
  assert(Math.abs(sliced[sliced.length - 1].timeSec - 1499 * 1.5) < 1e-3, 'Must preserve end endpoint');
  assert(sliced.some(p => Math.abs((p.voltage ?? 0) - 2.15) < 1e-4), 'Min-Max decimation must preserve min voltage peak');
  assert(sliced.some(p => Math.abs((p.voltage ?? 0) - 4.35) < 1e-4), 'Min-Max decimation must preserve max voltage peak');
  assert(!('impedance' in sliced[0]) && !('dcir' in sliced[0]), 'Offset 112 impedance must never be exposed');

  // Verify exact NaN / Sentinel -> null conversion & wattHour fallback offset on non-decimated sub-slice
  const exactCheck = await CP.readRange(cycBlob, 600, 705, { maxPoints: 500, profile: detected.profile });
  assert.strictEqual(exactCheck[0].temp, null, 'NaN temp must become null');
  assert.strictEqual(exactCheck[100].capacity, null, 'Sentinel >1e10 capacity must become null');
  assert.strictEqual(exactCheck[100].wattHour, null, 'Sentinel >1e10 wattHour must become null');
  assert(Math.abs(exactCheck[101].wattHour - 4.25) < 1e-4, 'Fallback offset 92 wattHour must decode when 84 is NaN');

  // Tail=0 .cyc file + mixed initialization rows (first 2 rows invalid, >= 70% valid)
  const zeroTailRecs = 60;
  const zeroTailBuf = new ArrayBuffer(480 + zeroTailRecs * 120);
  const zeroTailView = new DataView(zeroTailBuf);
  for (let i = 0; i < zeroTailRecs; i++) {
    const base = 480 + i * 120;
    if (i === 0) {
      // Init row 0: negative stepTime & NaN voltage/temp
      zeroTailView.setFloat32(base + 48, -1.0, true);
      zeroTailView.setFloat32(base + 60, NaN, true);
      zeroTailView.setFloat32(base + 108, NaN, true);
    } else if (i === 1) {
      // Init row 1: invalid out-of-range temp & zero voltage
      zeroTailView.setFloat32(base + 48, 0.0, true);
      zeroTailView.setFloat32(base + 60, 0.0, true);
      zeroTailView.setFloat32(base + 108, -99.0, true);
    } else {
      zeroTailView.setFloat32(base + 48, (i - 2) * 1.0, true);
      zeroTailView.setFloat32(base + 60, 3.65 + i * 0.005, true);
      zeroTailView.setFloat32(base + 64, 2.0, true);
      zeroTailView.setFloat32(base + 68, i * 0.01, true);
      zeroTailView.setFloat32(base + 84, i * 0.036, true);
      zeroTailView.setFloat32(base + 108, 25.0, true);
    }
  }
  const zeroTailBlob = new Blob([zeroTailBuf]);
  zeroTailBlob.name = 'ZeroTail_InitRows.cyc';
  const zeroTailDetected = await CP.detectProfile(zeroTailBlob);
  assert.strictEqual(zeroTailDetected.totalRecords, zeroTailRecs);
  assert.strictEqual(zeroTailDetected.effectiveTailBytes, 0);
  const zeroTailIdx = await CP.indexFile(zeroTailBlob);
  assert.strictEqual(zeroTailIdx.totalRecords, zeroTailRecs);
  assert(zeroTailIdx.stepRanges.length >= 1);
  const zeroTailPts = await CP.readRange(zeroTailBlob, 0, zeroTailRecs - 1, { profile: zeroTailDetected.profile });
  assert.strictEqual(zeroTailPts.length, zeroTailRecs);

  // Invalid / mismatched binary must reject cleanly with detailed diagnostic metrics
  const badBlob = new Blob([new ArrayBuffer(512)]);
  await assert.rejects(() => CP.detectProfile(badBlob), /불일치.*fileSize=512B.*rem=32B.*sampleV=\[.*\].*sampleTemp=\[.*\].*sampleTime=\[.*\]/);

  const zeroPayloadBlob = new Blob([new ArrayBuffer(480 + 30 * 120 + 44)]);
  await assert.rejects(() => CP.detectProfile(zeroPayloadBlob), /불일치.*fileSize=4124B.*rem=44B.*sampleV=\[.*\].*sampleTemp=\[.*\].*sampleTime=\[.*\]/);

  console.log('[PASS] CycParser (.cyc 120B) profile detection, flexible tail=0, init-row tolerance, chunk indexing, Min-Max decimation, and Sentinel/112 exclusion verified');

  // 11. FilePairer: filename auto-pairing, step boundary mapping, and physical cross-validation
  const FP = CD.FilePairer;
  const mockPairInputs = [
    { name: 'M01Ch009_StepEnd.csv' },
    { name: 'CellB-stepend.txt' },
    { name: 'M01Ch009.cyc' },
    { name: 'Solo_StepEnd.csv' },
    { name: 'CellB.CYC' },
    { name: 'Orphan.cyc' }
  ];
  const paired = FP.pairFiles(mockPairInputs);
  assert.strictEqual(paired.pairs.length, 2, 'Must pair 2 CSV+CYC pairs');
  assert.strictEqual(Array.from(paired.pairs, p => p.key).join(','), 'm01ch009,cellb');
  assert.strictEqual(paired.pairs[0].csvFile.name, 'M01Ch009_StepEnd.csv');
  assert.strictEqual(paired.pairs[0].cycFile.name, 'M01Ch009.cyc');
  assert.strictEqual(paired.csvOnly.length, 1);
  assert.strictEqual(paired.csvOnly[0].name, 'Solo_StepEnd.csv');
  assert.strictEqual(paired.cycOnly.length, 1);
  assert.strictEqual(paired.cycOnly[0].name, 'Orphan.cyc');
  assert.strictEqual(FP.isMatchingFileName('M01Ch009_StepEnd.csv', 'M01Ch009.cyc'), true);
  assert.strictEqual(FP.isMatchingFileName('M01Ch009_StepEnd.csv', 'M01Ch010.cyc'), false);

  const syntheticCycles = [
    {
      totalCycle: 1,
      curCycle: 1,
      rows: [
        { totalCycle: 1, curCycle: 1, stepNo: 1, stepKind: 'CHARGE', stepTimeSec: 1200, voltage: 4.20, current: 2.50 },
        { totalCycle: 1, curCycle: 1, stepNo: 2, stepKind: 'REST', stepTimeSec: 600, voltage: 4.18, current: 0.00 },
        { totalCycle: 1, curCycle: 1, stepNo: 3, stepKind: 'DISCHARGE', stepTimeSec: 1800, voltage: 3.00, current: -2.50 }
      ]
    },
    {
      totalCycle: 2,
      curCycle: 2,
      rows: [
        { totalCycle: 2, curCycle: 2, stepNo: 1, stepKind: 'CHARGE', stepTimeSec: 1180, voltage: 4.20, current: 2.50 },
        { totalCycle: 2, curCycle: 2, stepNo: 2, stepKind: 'REST', stepTimeSec: 600, voltage: 4.17, current: 0.00 },
        { totalCycle: 2, curCycle: 2, stepNo: 3, stepKind: 'DISCHARGE', stepTimeSec: 1790, voltage: 3.01, current: -2.50 }
      ]
    }
  ];

  const syntheticRanges = [
    { stepIndex: 1, startRecord: 0, endRecord: 99, kind: 'CHARGE', endTimeSec: 1200, endVoltage: 4.198, endCurrent: 2.50 },
    { stepIndex: 2, startRecord: 100, endRecord: 149, kind: 'REST', endTimeSec: 600, endVoltage: 4.181, endCurrent: 0.00 },
    { stepIndex: 3, startRecord: 150, endRecord: 299, kind: 'DISCHARGE', endTimeSec: 1800, endVoltage: 3.005, endCurrent: -2.50 },
    { stepIndex: 4, startRecord: 300, endRecord: 399, kind: 'CHARGE', endTimeSec: 1180, endVoltage: 4.201, endCurrent: 2.49 },
    { stepIndex: 5, startRecord: 400, endRecord: 449, kind: 'REST', endTimeSec: 600, endVoltage: 4.169, endCurrent: 0.01 },
    { stepIndex: 6, startRecord: 450, endRecord: 599, kind: 'DISCHARGE', endTimeSec: 1790, endVoltage: 3.012, endCurrent: -2.51 }
  ];

  const mappedExact = FP.mapStepsToCyc(syntheticCycles, { stepRanges: syntheticRanges });
  assert.strictEqual(mappedExact.validation.status, 'verified');
  assert.strictEqual(mappedExact.validation.matchedSteps, 6);
  assert.strictEqual(mappedExact.validation.totalCsvSteps, 6);
  assert(mappedExact.validation.voltageMaxDiff !== null && mappedExact.validation.voltageMaxDiff <= 0.05);
  assert.strictEqual(mappedExact.byTotalCycle[1].startRecord, 0);
  assert.strictEqual(mappedExact.byTotalCycle[1].endRecord, 299);
  assert.strictEqual(mappedExact.byTotalCycle[1].steps.length, 3);
  assert.strictEqual(mappedExact.byTotalCycle[2].startRecord, 300);
  assert.strictEqual(mappedExact.byTotalCycle[2].endRecord, 599);
  assert.strictEqual(mappedExact.byCurCycle[2].endRecord, 599);

  // Slight step count difference (+1 extra trailing .cyc step) must still recover & verify cleanly
  const extraTrailingRanges = syntheticRanges.concat([
    { stepIndex: 7, startRecord: 600, endRecord: 620, kind: 'REST', endTimeSec: 20, endVoltage: 3.05, endCurrent: 0.0 }
  ]);
  const mappedExtra = FP.mapStepsToCyc(syntheticCycles, { stepRanges: extraTrailingRanges });
  assert.strictEqual(mappedExtra.validation.status, 'verified');
  assert.strictEqual(mappedExtra.validation.matchedSteps, 6);
  assert.strictEqual(mappedExtra.byTotalCycle[2].endRecord, 599);

  // Corrupted voltages (+1.5V) must flag mismatch
  const corruptedRanges = syntheticRanges.map(r => Object.assign({}, r, { endVoltage: r.endVoltage + 1.5 }));
  const mappedCorrupted = FP.mapStepsToCyc(syntheticCycles, { stepRanges: corruptedRanges });
  assert.strictEqual(mappedCorrupted.validation.status, 'mismatch');
  assert(mappedCorrupted.validation.voltageMaxDiff >= 1.4, 'Voltage mismatch diff must exceed 1.4V');

  console.log('[PASS] FilePairer (.csv <-> .cyc pairing, step boundary mapping, and physical cross-validation) verified');

  // 12. Step 2-1B-3 UI & .cdat auto-reconnect integration checks
  assert(html.includes('accept=".csv,.txt,.cyc"'), 'csvFileInput must accept .csv,.txt,.cyc');
  assert(html.includes('id="linkCsvFileInput"'), 'linkCsvFileInput must exist in HTML');
  assert(html.includes('id="linkCycFileInput"'), 'linkCycFileInput must exist in HTML');
  assert(html.includes('+ 데이터 추가 (CSV / .cyc)'), 'Add files button label must be updated');
  assert(html.includes('StepEnd.csv 또는 .cyc 파일을 여기에 드롭하세요'), 'Dropzone headline must mention .cyc');
  assert(typeof CD.UiController.attachAndIndexCyc === 'function', 'UiController.attachAndIndexCyc missing');
  assert(typeof CD.UiController.autoReconnectCycFromWorkFolder === 'function', 'UiController.autoReconnectCycFromWorkFolder missing');

  // Functional probe: attachAndIndexCyc + autoReconnectCycFromWorkFolder against synthetic cycBlob
  const dsStub = {
    id: 'ds_probe_1',
    displayName: 'ProbeCell',
    color: '#111827',
    records: [],
    cycles: null,
    linkedFiles: {
      stepEndFileName: null,
      stepEndFileSize: null,
      cycFileName: 'Synthetic_Test.cyc',
      cycFileSize: null
    },
    cycState: null
  };
  const toastLog = [];
  const uiProbe = Object.create(CD.UiController);
  uiProbe.dom = { cellList: null };
  uiProbe.state = {
    datasets: [dsStub],
    charts: [],
    selectedDatasetId: 'ds_probe_1'
  };
  uiProbe.renderCellList = () => {};
  uiProbe.renderSelectedPatternCard = () => {};
  uiProbe.showToast = (msg, type) => toastLog.push({ msg, type });

  const attachedOk = await uiProbe.attachAndIndexCyc(dsStub, cycBlob);
  assert.strictEqual(attachedOk, true, 'attachAndIndexCyc must succeed on valid cycBlob');
  assert.strictEqual(dsStub.cycState.status, 'ready');
  assert.strictEqual(dsStub.cycState.index.stepRanges.length, 3);
  assert.strictEqual(dsStub.linkedFiles.cycFileName, 'Synthetic_Test.cyc');

  // Reset cycState to simulate .cdat restore and test autoReconnectCycFromWorkFolder
  dsStub.cycState = null;
  const prevDirHandle = CD.ProjectManager.state.dirHandle;
  const prevFolderName = CD.ProjectManager.state.folderName;
  try {
    CD.ProjectManager.state.folderName = 'MockWorkFolder';
    CD.ProjectManager.state.dirHandle = {
      queryPermission: async () => 'granted',
      values: async function* () {
        yield { kind: 'file', name: 'Synthetic_Test.cyc', getFile: async () => cycBlob };
      }
    };
    const reconnected = await uiProbe.autoReconnectCycFromWorkFolder();
    assert.strictEqual(reconnected, 1, 'autoReconnectCycFromWorkFolder must reconnect 1 matching .cyc');
    assert.strictEqual(dsStub.cycState.status, 'ready');
    assert.strictEqual(dsStub.cycState.index.stepRanges.length, 3);
    assert(toastLog.some(t => t.msg.includes('자동 재연결')), 'Auto-reconnect toast must be emitted');
  } finally {
    CD.ProjectManager.state.dirHandle = prevDirHandle;
    CD.ProjectManager.state.folderName = prevFolderName;
  }

  console.log('[PASS] Step 2-1B-3 UI integration (.cyc input/badges, attachAndIndexCyc, .cdat folder auto-reconnect) verified');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
