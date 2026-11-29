#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = __dirname;
const PKG_PATH = path.join(ROOT, 'package.json');
const DIST_DIR = path.join(ROOT, 'dist');
const OUT_FILE = path.join(DIST_DIR, 'cycle-dashboard-v2.html');

const MANIFEST = {
  template: 'src/template.html',
  styles: ['src/styles/dashboard.css'],
  rules: [
    'src/rules/parser-schemas.js',
    'src/rules/pattern-rules.js',
    'src/rules/metric-formulas.js',
    'src/rules/chart-presets.js'
  ],
  core: [
    'src/core/data-utils.js',
    'src/core/engine-pipeline.js',
    'src/core/cyc-parser.js',
    'src/core/file-pairer.js',
    'src/core/chart-renderer.js',
    'src/core/project-manager.js',
    'src/core/ui-controller.js'
  ]
};

function fail(msg) {
  console.error(`\n[BUILD FAILED] ${msg}\n`);
  process.exit(1);
}

function readRequiredFile(relPath) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    fail(`Missing required source file: ${relPath}`);
  }
  const content = fs.readFileSync(fullPath, 'utf8');
  if (!content.trim()) {
    fail(`Required source file is empty: ${relPath}`);
  }
  return { relPath, content };
}

function checkStaticPolicies(label, text) {
  if (/https?:\/\//i.test(text)) {
    fail(`External URL detected in ${label}. 100% offline standalone policy violated.`);
  }
  if (/<script[^>]+src=/i.test(text) || /<link[^>]+href=/i.test(text)) {
    fail(`External <script src> or <link href> detected in ${label}.`);
  }
  const lines = text.split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (/\b(alert|confirm|prompt)\s*\(/.test(line)) {
      fail(`Native popup call (alert/confirm/prompt) detected in ${label}:${idx + 1}`);
    }
  });
}

function validateBundleInSandbox(mergedJs) {
  // Gate 3: Syntax check via vm.Script
  try {
    new vm.Script(mergedJs, { filename: 'cycle-dashboard-v2.bundle.js' });
  } catch (err) {
    fail(`JavaScript syntax error in merged bundle: ${err.message}`);
  }

  // Gate 4: Runtime contract & CYCLE_RULES schema check in isolated vm context
  const windowObj = {
    devicePixelRatio: 1,
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const sandbox = {
    window: windowObj,
    globalThis: windowObj,
    document: {
      addEventListener: () => {},
      createElement: () => ({ getContext: () => ({}), addEventListener: () => {} })
    },
    localStorage: { getItem: () => null, setItem: () => {} },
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

  try {
    vm.runInNewContext(mergedJs, sandbox, { filename: 'cycle-dashboard-v2.bundle.js' });
  } catch (err) {
    fail(`Runtime initialization error in sandbox: ${err.message}`);
  }

  const rules = sandbox.window.CYCLE_RULES;
  if (!rules || typeof rules !== 'object') {
    fail('window.CYCLE_RULES registry was not initialized.');
  }

  const requiredRuleKeys = ['parserSchemas', 'patternRules', 'metricFormulas', 'chartPresets'];
  for (const key of requiredRuleKeys) {
    if (!rules[key] || typeof rules[key] !== 'object') {
      fail(`CYCLE_RULES.${key} is missing or invalid.`);
    }
  }

  if (!Array.isArray(rules.parserSchemas.blacklistPatterns) || !rules.parserSchemas.blacklistPatterns.length) {
    fail('CYCLE_RULES.parserSchemas.blacklistPatterns is missing.');
  }
  if (!rules.parserSchemas.fieldAliases || !rules.parserSchemas.fieldAliases.stepNo) {
    fail('CYCLE_RULES.parserSchemas.fieldAliases.stepNo is missing.');
  }
  if (typeof rules.metricFormulas.calcDcirMohm !== 'function' || typeof rules.metricFormulas.calcRetentionPct !== 'function') {
    fail('CYCLE_RULES.metricFormulas pure calculation functions are missing.');
  }
  if (rules.chartPresets.defaultAspectRatio !== '4:3') {
    fail(`Expected defaultAspectRatio '4:3', got '${rules.chartPresets.defaultAspectRatio}'.`);
  }

  const cd = sandbox.window.CycleDashboard;
  if (!cd) fail('window.CycleDashboard was not initialized.');
  const requiredCoreClasses = [
    'DataUtils', 'CsvParser', 'PatternAnalyzer', 'TemplateMatcher',
    'CycleAggregator', 'CycParser', 'FilePairer', 'ChartRenderer', 'ProjectManager', 'UiController'
  ];
  for (const cls of requiredCoreClasses) {
    if (!cd[cls]) fail(`CycleDashboard.${cls} is missing.`);
  }
  if (typeof cd.ChartRenderer.prototype.destroy !== 'function') {
    fail('CycleDashboard.ChartRenderer.prototype.destroy() method is missing.');
  }
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
  const version = pkg.version || '2.0.0';
  const builtAt = new Date().toISOString();

  // Gate 1: Read & verify required files
  const tplFile = readRequiredFile(MANIFEST.template);
  const styleFiles = MANIFEST.styles.map(readRequiredFile);
  const ruleFiles = MANIFEST.rules.map(readRequiredFile);
  const coreFiles = MANIFEST.core.map(readRequiredFile);

  // Gate 2: Static security & offline policy checks
  checkStaticPolicies(tplFile.relPath, tplFile.content);
  styleFiles.forEach(f => checkStaticPolicies(f.relPath, f.content));
  ruleFiles.forEach(f => checkStaticPolicies(f.relPath, f.content));
  coreFiles.forEach(f => checkStaticPolicies(f.relPath, f.content));

  const rulesSource = ruleFiles.map(f => `/* === ${f.relPath} === */\n${f.content}`).join('\n\n');
  const rulesHash = crypto.createHash('sha256').update(rulesSource, 'utf8').digest('hex').slice(0, 12);

  const buildBannerJs = [
    '/* === Build Metadata === */',
    `window.CYCLE_BUILD_INFO = ${JSON.stringify({ version, builtAt, rulesHash })};`
  ].join('\n');

  const coreSource = coreFiles.map(f => `/* === ${f.relPath} === */\n${f.content}`).join('\n\n');
  const mergedJs = `${buildBannerJs}\n\n${rulesSource}\n\n${coreSource}`;

  // Gate 3 & 4: Syntax + Sandbox Schema Validation
  validateBundleInSandbox(mergedJs);

  // Indent CSS nicely inside <style> and build final single HTML
  const mergedCss = styleFiles
    .map(f => f.content.split(/\r?\n/).map(line => (line ? `    ${line}` : '')).join('\n'))
    .join('\n');

  const indentedJs = mergedJs
    .split(/\r?\n/)
    .map(line => (line ? `    ${line}` : ''))
    .join('\n');

  const buildComment = `<!-- Built by build.js | v${version} | ${builtAt} | rulesHash=${rulesHash} -->`;

  const finalHtml = tplFile.content
    .replace('{{TITLE_VERSION}}', `Level 1 · v${version.split('.')[0]}`)
    .replace('{{VERSION_BADGE}}', `Level 1 · v${version}`)
    .replace('{{BUILD_COMMENT}}', buildComment)
    .replace('{{STYLES}}', mergedCss)
    .replace('{{SCRIPTS}}', indentedJs);

  if (/\{\{[A-Z0-9_]+\}\}/.test(finalHtml)) {
    fail('Unresolved template placeholder found in final HTML.');
  }

  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, finalHtml, 'utf8');

  const sizeKb = (Buffer.byteLength(finalHtml, 'utf8') / 1024).toFixed(1);
  console.log('==========================================================');
  console.log('[BUILD PASSED] dist/cycle-dashboard-v2.html generated');
  console.log(`  Version    : v${version}`);
  console.log(`  Built At   : ${builtAt}`);
  console.log(`  Rules Hash : ${rulesHash}`);
  console.log(`  Modules    : ${ruleFiles.length} rules + ${coreFiles.length} core + ${styleFiles.length} css`);
  console.log(`  Output     : ${path.relative(ROOT, OUT_FILE)} (${sizeKb} KB)`);
  console.log('==========================================================');
}

main();
