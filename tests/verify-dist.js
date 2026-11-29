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
assert(CD && CD.DataUtils && CD.CsvParser && CD.PatternAnalyzer && CD.TemplateMatcher && CD.CycleAggregator && CD.ChartRenderer && CD.UiController, 'CycleDashboard modules incomplete');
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
  fillText: (txt) => drawLog.texts.push({ txt, fillStyle: drawLog.fillStyle, font: drawLog.font }),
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
assert(CR.chartPresets.DEFAULT_LEGEND_CONFIG?.position === 'top', 'DEFAULT_LEGEND_CONFIG missing');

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

drawLog.texts.length = 0;
const expCanvas = renderer.render(3);
assert(expCanvas && expCanvas.width === 2400 && expCanvas.height === 1800, '3x export canvas must scale properly');
assert(drawLog.texts.some(t => t.txt === 'Ref Cell 1') && drawLog.texts.some(t => t.txt === 'Cell DCIR'), '3x export must keep custom legend text');

assert.strictEqual(windowListeners.get('mouseup')?.size, 1);
renderer.destroy();
assert.strictEqual(windowListeners.get('mouseup')?.size, 0);
console.log('[PASS] Auto-axis rules, typography, custom legend labels, 3x export, and destroy() verified');
