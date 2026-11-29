((global) => {
  'use strict';

  const RULES = global.CYCLE_RULES || {};
  const METRIC_FORMULAS = RULES.metricFormulas || {};
  const CHART_PRESETS = RULES.chartPresets || {};
  const DEFAULT_SPECS = METRIC_FORMULAS.defaultSpecs || { capAh: 5.5, engWh: 20.0, eolPct: 80 };
  const DEFAULT_STYLE = CHART_PRESETS.DEFAULT_CHART_STYLE || {
    y1: { lineStyle: 'solid', lineWidth: 2.0, marker: 'none', markerSize: 3.5 },
    y2: { lineStyle: 'dashed', lineWidth: 1.6, marker: 'circle', markerSize: 3.5, colorMode: 'cell', customColor: '#BE123C' }
  };
  const DEFAULT_LEGEND = CHART_PRESETS.DEFAULT_LEGEND_CONFIG || {
    visible: true,
    position: 'top',
    fontSize: 11.5,
    showY2Prefix: true,
    customLabels: {}
  };
  const DEFAULT_TYPOGRAPHY = CHART_PRESETS.DEFAULT_TYPOGRAPHY || {
    axisTitleSize: 12.5,
    axisTickSize: 11.5
  };
  const {
    DataUtils,
    CsvParser,
    PatternAnalyzer,
    TemplateMatcher,
    CycleAggregator,
    ChartRenderer
  } = global.CycleDashboard || {};

  const UiController = {
    PREFS_KEY: 'pne_cycle_dash_prefs_v2',

    state: {
      datasets: [],
      charts: [],
      activeChartId: null,
      selectedDatasetId: null,
      focusedChartId: null,
      gridMode: '2',
      syncXAxis: false,
      syncedXRange: null,
      sharedKpiCollapsed: false,
      activePropTab: 'metrics',
      defaultAxisTitlePreset: CHART_PRESETS.defaultAxisTitlePreset || 'en_short',
      commonSpecCap: DEFAULT_SPECS.capAh,
      commonSpecEng: DEFAULT_SPECS.engWh,
      eolEnabled: false,
      eolValue: DEFAULT_SPECS.eolPct,
      pendingQueue: [],
      currentHitlItem: null,
      chartSeq: 0
    },

    renderers: new Map(),
    cardResizeObservers: new Map(),

    createEmptyChartConfig(customTitle) {
      this.state.chartSeq++;
      return {
        id: `chart_${Date.now()}_${this.state.chartSeq}`,
        title: customTitle || `그래프 ${this.state.chartSeq}`,
        cellIds: [],
        aspectRatio: CHART_PRESETS.defaultAspectRatio || '4:3',
        axisTitlePreset: this.state.defaultAxisTitlePreset || CHART_PRESETS.defaultAxisTitlePreset || 'en_short',
        axisTitles: { x: '', y1: '', y2: '' },
        style: {
          y1: { ...DEFAULT_STYLE.y1 },
          y2: { ...DEFAULT_STYLE.y2 }
        },
        legend: { ...DEFAULT_LEGEND, customLabels: {} },
        typography: { ...DEFAULT_TYPOGRAPHY },
        kpiCollapsed: false,
        view: {
          xAxis: 'totalCycle',
          xMin: null,
          xMax: null,
          y1Metric: 'retention_init',
          y1Unit: 'capacity',
          y1Basis: 'discharge',
          baseCycle: null,
          specCapAh: this.state.commonSpecCap,
          specEngWh: this.state.commonSpecEng,
          showRptOverlay: true,
          y2Metric: 'dcir',
          y1Min: null,
          y1Max: null,
          y2Min: null,
          y2Max: null
        }
      };
    },

    init() {
      this.cacheDom();
      this.loadPreferences();
      if (!this.state.charts.length) {
        const first = this.createEmptyChartConfig('그래프 1');
        this.state.charts.push(first);
        this.state.activeChartId = first.id;
      }
      this.bindEvents();
      this.renderAll();
    },

    cacheDom() {
      const $ = (id) => document.getElementById(id);
      this.dom = {
        headerStatusDot: $('headerStatusDot'),
        headerStatusText: $('headerStatusText'),
        btnManageTemplates: $('btnManageTemplates'),

        leftPanel: $('leftPanel'),
        rightPanel: $('rightPanel'),
        btnToggleLeft: $('btnToggleLeft'),
        btnToggleRight: $('btnToggleRight'),

        csvFileInput: $('csvFileInput'),
        btnAddFiles: $('btnAddFiles'),
        btnLeftTemplates: $('btnLeftTemplates'),
        cellCountBadge: $('cellCountBadge'),
        cellList: $('cellList'),
        btnQuickEditPattern: $('btnQuickEditPattern'),
        selectedPatternBody: $('selectedPatternBody'),
        commonSpecCapInput: $('commonSpecCapInput'),
        commonSpecEngInput: $('commonSpecEngInput'),
        eolLineEnabledCheck: $('eolLineEnabledCheck'),
        eolLineValueInput: $('eolLineValueInput'),
        btnExportCsv: $('btnExportCsv'),

        chartCountBadge: $('chartCountBadge'),
        btnAddChart: $('btnAddChart'),
        gridModeSegmented: $('gridModeSegmented'),
        btnSyncXAxis: $('btnSyncXAxis'),
        chartsViewport: $('chartsViewport'),
        chartsGrid: $('chartsGrid'),

        sharedKpiDrawer: $('sharedKpiDrawer'),
        sharedKpiHead: $('sharedKpiHead'),
        sharedKpiChevron: $('sharedKpiChevron'),
        sharedKpiCount: $('sharedKpiCount'),
        btnCopySharedKpi: $('btnCopySharedKpi'),
        sharedKpiBody: $('sharedKpiBody'),

        propActiveChartBadge: $('propActiveChartBadge'),
        propTabs: $('propTabs'),
        propTabMetrics: $('propTabMetrics'),
        propTabAxes: $('propTabAxes'),
        propCellList: $('propCellList'),
        btnPropSelectAll: $('btnPropSelectAll'),
        btnPropClearAll: $('btnPropClearAll'),

        xAxisSegmented: $('xAxisSegmented'),
        y1MetricSelect: $('y1MetricSelect'),
        y1UnitRow: $('y1UnitRow'),
        y1UnitSegmented: $('y1UnitSegmented'),
        y1BasisSegmented: $('y1BasisSegmented'),
        baseCycleRow: $('baseCycleRow'),
        baseCycleInput: $('baseCycleInput'),
        specValueRow: $('specValueRow'),
        specCapInput: $('specCapInput'),
        specEngInput: $('specEngInput'),
        rptOverlayCheck: $('rptOverlayCheck'),
        y2MetricSelect: $('y2MetricSelect'),

        xMinInput: $('xMinInput'),
        xMaxInput: $('xMaxInput'),
        y1MinInput: $('y1MinInput'),
        y1MaxInput: $('y1MaxInput'),
        y2MinInput: $('y2MinInput'),
        y2MaxInput: $('y2MaxInput'),
        xTitleInput: $('xTitleInput'),
        y1TitleInput: $('y1TitleInput'),
        y2TitleInput: $('y2TitleInput'),
        btnResetAxes: $('btnResetAxes'),
        propChartTitleInput: $('propChartTitleInput'),
        propAspectSelect: $('propAspectSelect'),
        propAxisPresetSelect: $('propAxisPresetSelect'),

        y1LineStyleSelect: $('y1LineStyleSelect'),
        y1LineWidthInput: $('y1LineWidthInput'),
        y1MarkerSelect: $('y1MarkerSelect'),
        y1MarkerSizeInput: $('y1MarkerSizeInput'),
        y2LineStyleSelect: $('y2LineStyleSelect'),
        y2LineWidthInput: $('y2LineWidthInput'),
        y2MarkerSelect: $('y2MarkerSelect'),
        y2MarkerSizeInput: $('y2MarkerSizeInput'),
        y2ColorModeSelect: $('y2ColorModeSelect'),
        y2CustomColorInput: $('y2CustomColorInput'),

        legendVisibleCheck: $('legendVisibleCheck'),
        legendPositionSelect: $('legendPositionSelect'),
        legendFontSizeInput: $('legendFontSizeInput'),
        legendShowY2PrefixCheck: $('legendShowY2PrefixCheck'),
        btnResetLegendLabels: $('btnResetLegendLabels'),
        propLegendLabelsList: $('propLegendLabelsList'),

        tooltip: $('chartTooltip'),
        dropOverlay: $('dropOverlay'),

        hitlModal: $('hitlModal'),
        hitlModalTitle: $('hitlModalTitle'),
        hitlModalMeta: $('hitlModalMeta'),
        hitlDisplayNameInput: $('hitlDisplayNameInput'),
        hitlOriginalFileHint: $('hitlOriginalFileHint'),
        hitlAxisPresetSelect: $('hitlAxisPresetSelect'),
        hitlChargeModeBadge: $('hitlChargeModeBadge'),
        hitlMainFlow: $('hitlMainFlow'),
        hitlRptBadge: $('hitlRptBadge'),
        hitlRptContent: $('hitlRptContent'),
        hitlPreviewBar: $('hitlPreviewBar'),
        chkSaveTemplate: $('chkSaveTemplate'),
        txtTemplateName: $('txtTemplateName'),
        btnHitlClose: $('btnHitlClose'),
        btnHitlCancel: $('btnHitlCancel'),
        btnHitlConfirm: $('btnHitlConfirm'),

        templateModal: $('templateModal'),
        templateList: $('templateList'),
        btnTplClose: $('btnTplClose'),
        btnTplDone: $('btnTplDone'),
        btnTplExport: $('btnTplExport'),
        btnTplImport: $('btnTplImport'),
        tplImportInput: $('tplImportInput'),

        toastStack: $('toastStack')
      };
    },

    loadPreferences() {
      try {
        const raw = localStorage.getItem(this.PREFS_KEY) || localStorage.getItem('pne_cycle_dash_prefs_v1');
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.gridMode && ['1', '2', '2x2'].includes(parsed.gridMode)) {
            this.state.gridMode = parsed.gridMode;
          }
          if (parsed.defaultAxisTitlePreset && CHART_PRESETS.AXIS_TITLE_PRESETS?.[parsed.defaultAxisTitlePreset]) {
            this.state.defaultAxisTitlePreset = parsed.defaultAxisTitlePreset;
          }
          const legacySpec = parsed.commonSpec ?? parsed.view?.specValue;
          if (Number.isFinite(parsed.commonSpecCap) && parsed.commonSpecCap > 0) {
            this.state.commonSpecCap = parsed.commonSpecCap;
          } else if (Number.isFinite(legacySpec) && legacySpec > 0) {
            this.state.commonSpecCap = legacySpec;
          }
          if (Number.isFinite(parsed.commonSpecEng) && parsed.commonSpecEng > 0) {
            this.state.commonSpecEng = parsed.commonSpecEng;
          }
          if (this.dom.commonSpecCapInput) this.dom.commonSpecCapInput.value = this.state.commonSpecCap;
          if (this.dom.commonSpecEngInput) this.dom.commonSpecEngInput.value = this.state.commonSpecEng;
        }
      } catch (_) {}
    },

    savePreferences() {
      try {
        localStorage.setItem(this.PREFS_KEY, JSON.stringify({
          gridMode: this.state.gridMode,
          defaultAxisTitlePreset: this.state.defaultAxisTitlePreset,
          commonSpecCap: this.state.commonSpecCap,
          commonSpecEng: this.state.commonSpecEng
        }));
      } catch (_) {}
    },

    getActiveChart() {
      return this.state.charts.find(c => c.id === this.state.activeChartId) || this.state.charts[0] || null;
    },

    getChartDatasets(chart) {
      if (!chart) return [];
      const idSet = new Set(chart.cellIds);
      return this.state.datasets.filter(d => idSet.has(d.id));
    },

    bindEvents() {
      const d = this.dom;

      d.btnAddFiles.addEventListener('click', () => {
        this.pendingTargetChartId = this.state.activeChartId;
        d.csvFileInput.click();
      });
      d.csvFileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length) {
          this.ingestFiles([...e.target.files], this.pendingTargetChartId || this.state.activeChartId);
          e.target.value = '';
        }
      });

      let dragDepth = 0;
      window.addEventListener('dragenter', (e) => {
        if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) {
          dragDepth++;
          d.dropOverlay.classList.add('visible');
        }
      });
      window.addEventListener('dragleave', () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) d.dropOverlay.classList.remove('visible');
      });
      window.addEventListener('dragover', (e) => e.preventDefault());
      window.addEventListener('drop', (e) => {
        e.preventDefault();
        dragDepth = 0;
        d.dropOverlay.classList.remove('visible');
        const cardEl = e.target.closest?.('.multi-chart-card');
        const targetChartId = cardEl?.dataset?.chartId || this.state.activeChartId;
        const files = [...(e.dataTransfer?.files || [])].filter(f => /\.(csv|txt)$/i.test(f.name));
        if (files.length) {
          this.ingestFiles(files, targetChartId);
        } else if (e.dataTransfer?.files?.length) {
          this.showToast('CSV 또는 TXT 형식의 StepEnd 파일을 드롭해 주세요.', 'warn');
        }
      });

      d.btnToggleLeft.addEventListener('click', () => {
        d.leftPanel.classList.toggle('collapsed');
        d.btnToggleLeft.textContent = d.leftPanel.classList.contains('collapsed') ? '▶' : '◀';
        setTimeout(() => this.redrawAllCharts(), 180);
      });
      d.btnToggleRight.addEventListener('click', () => {
        d.rightPanel.classList.toggle('collapsed');
        d.btnToggleRight.textContent = d.rightPanel.classList.contains('collapsed') ? '◀' : '▶';
        setTimeout(() => this.redrawAllCharts(), 180);
      });

      d.btnAddChart.addEventListener('click', () => this.addEmptyChart());
      d.gridModeSegmented.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
          this.state.gridMode = btn.dataset.grid;
          this.state.focusedChartId = null;
          if (this.state.gridMode === '2x2' && this.state.charts.length >= 2) {
            this.state.charts.forEach(c => { c.kpiCollapsed = true; });
          }
          this.savePreferences();
          this.renderWorkspace();
        });
      });
      d.btnSyncXAxis.addEventListener('click', () => {
        this.state.syncXAxis = !this.state.syncXAxis;
        if (!this.state.syncXAxis) this.state.syncedXRange = null;
        this.updateCenterToolbar();
        this.redrawAllCharts();
      });

      d.sharedKpiHead.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        this.state.sharedKpiCollapsed = !this.state.sharedKpiCollapsed;
        d.sharedKpiDrawer.classList.toggle('collapsed', this.state.sharedKpiCollapsed);
        d.sharedKpiChevron.textContent = this.state.sharedKpiCollapsed ? '▸' : '▾';
        setTimeout(() => this.redrawAllCharts(), 40);
      });
      d.btnCopySharedKpi.addEventListener('click', () => {
        const active = this.getActiveChart();
        if (active) this.copyChartKpiTsv(active);
      });

      d.propTabs.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
          this.state.activePropTab = btn.dataset.tab;
          this.syncRightPanel();
        });
      });

      d.btnPropSelectAll.addEventListener('click', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        chart.cellIds = this.state.datasets.map(ds => ds.id);
        this.renderAfterChartChange(chart.id);
      });
      d.btnPropClearAll.addEventListener('click', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        chart.cellIds = [];
        this.renderAfterChartChange(chart.id);
      });

      d.xAxisSegmented.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
          const chart = this.getActiveChart();
          if (!chart) return;
          chart.view.xAxis = btn.dataset.xaxis;
          this.syncRightPanel();
          this.redrawSingleChart(chart.id);
        });
      });

      const bindNumProp = (el, key, affectsKpi = false) => {
        el.addEventListener('input', () => {
          const chart = this.getActiveChart();
          if (!chart) return;
          const v = el.value.trim() === '' ? null : Number(el.value);
          chart.view[key] = (v !== null && Number.isFinite(v)) ? v : null;
          this.redrawSingleChart(chart.id);
          if (affectsKpi) this.renderChartKpiViews();
        });
      };
      bindNumProp(d.xMinInput, 'xMin');
      bindNumProp(d.xMaxInput, 'xMax');
      bindNumProp(d.baseCycleInput, 'baseCycle', true);
      bindNumProp(d.specCapInput, 'specCapAh', true);
      bindNumProp(d.specEngInput, 'specEngWh', true);
      bindNumProp(d.y1MinInput, 'y1Min');
      bindNumProp(d.y1MaxInput, 'y1Max');
      bindNumProp(d.y2MinInput, 'y2Min');
      bindNumProp(d.y2MaxInput, 'y2Max');

      d.y1MetricSelect.addEventListener('change', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        chart.view.y1Metric = d.y1MetricSelect.value;
        chart.view.y1Min = null;
        chart.view.y1Max = null;
        this.renderers.get(chart.id)?.resetZoom();
        this.syncRightPanel();
        this.redrawSingleChart(chart.id);
        this.renderChartKpiViews();
      });

      d.y1UnitSegmented.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
          const chart = this.getActiveChart();
          if (!chart) return;
          chart.view.y1Unit = btn.dataset.unit;
          chart.view.y1Min = null;
          chart.view.y1Max = null;
          this.renderers.get(chart.id)?.resetZoom();
          this.syncRightPanel();
          this.redrawSingleChart(chart.id);
          this.renderChartKpiViews();
        });
      });

      d.y1BasisSegmented.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
          const chart = this.getActiveChart();
          if (!chart) return;
          chart.view.y1Basis = btn.dataset.basis;
          this.syncRightPanel();
          this.redrawSingleChart(chart.id);
          this.renderChartKpiViews();
        });
      });

      d.rptOverlayCheck.addEventListener('change', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        chart.view.showRptOverlay = d.rptOverlayCheck.checked;
        this.syncRightPanelLegendLabels();
        this.redrawSingleChart(chart.id);
      });

      d.y2MetricSelect.addEventListener('change', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        chart.view.y2Metric = d.y2MetricSelect.value;
        chart.view.y2Min = null;
        chart.view.y2Max = null;
        this.syncRightPanel();
        this.redrawSingleChart(chart.id);
      });

      d.btnResetAxes.addEventListener('click', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        Object.assign(chart.view, { xMin: null, xMax: null, y1Min: null, y1Max: null, y2Min: null, y2Max: null });
        chart.axisTitles = { x: '', y1: '', y2: '' };
        this.state.syncedXRange = null;
        this.renderers.get(chart.id)?.resetZoom();
        this.syncRightPanel();
        this.redrawAllCharts();
      });

      d.propChartTitleInput.addEventListener('input', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        chart.title = d.propChartTitleInput.value.trim() || '그래프';
        d.propActiveChartBadge.textContent = chart.title;
        const cardTitle = d.chartsGrid.querySelector(`.multi-chart-card[data-chart-id="${chart.id}"] .chart-title-input`);
        if (cardTitle && cardTitle.value !== chart.title) cardTitle.value = chart.title;
      });

      d.propAspectSelect.addEventListener('change', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        chart.aspectRatio = d.propAspectSelect.value;
        const cardSelect = d.chartsGrid.querySelector(`.multi-chart-card[data-chart-id="${chart.id}"] .chart-ratio-select`);
        if (cardSelect) cardSelect.value = chart.aspectRatio;
        this.redrawSingleChart(chart.id);
      });

      d.propAxisPresetSelect.addEventListener('change', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        chart.axisTitlePreset = d.propAxisPresetSelect.value;
        this.syncRightPanel();
        this.redrawSingleChart(chart.id);
      });

      const bindAxisTitle = (el, axisKey) => {
        el.addEventListener('input', () => {
          const chart = this.getActiveChart();
          if (!chart) return;
          this.ensureChartDisplayDefaults(chart);
          chart.axisTitles[axisKey] = el.value;
          this.redrawSingleChart(chart.id);
        });
      };
      bindAxisTitle(d.xTitleInput, 'x');
      bindAxisTitle(d.y1TitleInput, 'y1');
      bindAxisTitle(d.y2TitleInput, 'y2');

      const bindStyleVal = (el, axisKey, prop, isNum = false, minVal = 0.5, maxVal = 10, eventName = 'change') => {
        el.addEventListener(eventName, () => {
          const chart = this.getActiveChart();
          if (!chart) return;
          this.ensureChartDisplayDefaults(chart);
          if (isNum) {
            const v = Number(el.value);
            if (!Number.isFinite(v)) return;
            chart.style[axisKey][prop] = Math.min(maxVal, Math.max(minVal, v));
          } else {
            chart.style[axisKey][prop] = el.value;
          }
          if (axisKey === 'y2' && prop === 'colorMode') {
            this.syncRightPanel();
          }
          this.redrawSingleChart(chart.id);
        });
      };
      bindStyleVal(d.y1LineStyleSelect, 'y1', 'lineStyle', false);
      bindStyleVal(d.y1LineWidthInput, 'y1', 'lineWidth', true, 1.0, 3.0, 'input');
      bindStyleVal(d.y1MarkerSelect, 'y1', 'marker', false);
      bindStyleVal(d.y1MarkerSizeInput, 'y1', 'markerSize', true, 2.0, 6.0, 'input');

      bindStyleVal(d.y2LineStyleSelect, 'y2', 'lineStyle', false);
      bindStyleVal(d.y2LineWidthInput, 'y2', 'lineWidth', true, 1.0, 3.0, 'input');
      bindStyleVal(d.y2MarkerSelect, 'y2', 'marker', false);
      bindStyleVal(d.y2MarkerSizeInput, 'y2', 'markerSize', true, 2.0, 6.0, 'input');
      bindStyleVal(d.y2ColorModeSelect, 'y2', 'colorMode', false);
      bindStyleVal(d.y2CustomColorInput, 'y2', 'customColor', false, 0, 0, 'input');

      d.legendVisibleCheck.addEventListener('change', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        this.ensureChartDisplayDefaults(chart);
        chart.legend.visible = d.legendVisibleCheck.checked;
        this.syncRightPanel();
        this.redrawSingleChart(chart.id);
      });
      d.legendPositionSelect.addEventListener('change', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        this.ensureChartDisplayDefaults(chart);
        chart.legend.position = d.legendPositionSelect.value;
        this.redrawSingleChart(chart.id);
      });
      d.legendFontSizeInput.addEventListener('input', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        this.ensureChartDisplayDefaults(chart);
        const v = Number(d.legendFontSizeInput.value);
        if (!Number.isFinite(v)) return;
        chart.legend.fontSize = Math.min(14, Math.max(9, v));
        const popVal = d.chartsGrid.querySelector(`.multi-chart-card[data-chart-id="${chart.id}"] .font-step-val[data-font-key="legendSize"]`);
        if (popVal) popVal.textContent = `${chart.legend.fontSize.toFixed(1).replace(/\.0$/, '')}px`;
        this.redrawSingleChart(chart.id);
      });
      d.legendShowY2PrefixCheck.addEventListener('change', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        this.ensureChartDisplayDefaults(chart);
        chart.legend.showY2Prefix = d.legendShowY2PrefixCheck.checked;
        this.syncRightPanelLegendLabels();
        this.redrawSingleChart(chart.id);
      });
      d.btnResetLegendLabels.addEventListener('click', () => {
        const chart = this.getActiveChart();
        if (!chart) return;
        this.ensureChartDisplayDefaults(chart);
        chart.legend.customLabels = {};
        this.syncRightPanelLegendLabels();
        this.redrawSingleChart(chart.id);
      });

      document.addEventListener('click', (e) => {
        if (e.target.closest('.font-popover-wrap')) return;
        this.closeAllFontPopovers();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.closeAllFontPopovers();
      });

      d.btnExportCsv.addEventListener('click', () => this.exportCleanedCsv());

      d.btnQuickEditPattern.addEventListener('click', () => {
        const ds = this.state.datasets.find(x => x.id === this.state.selectedDatasetId) || this.state.datasets[0];
        if (!ds) return;
        this.openHitlModal({
          existingDatasetId: ds.id,
          targetChartId: null,
          parsed: ds.parsed,
          cycles: ds.cycles,
          config: JSON.parse(JSON.stringify(ds.config))
        });
      });

      d.commonSpecCapInput.addEventListener('input', () => {
        const v = Number(d.commonSpecCapInput.value);
        if (!Number.isFinite(v) || v <= 0) return;
        this.state.commonSpecCap = v;
        this.state.charts.forEach(c => { c.view.specCapAh = v; });
        this.savePreferences();
        this.syncRightPanel();
        this.redrawAllCharts();
        this.renderChartKpiViews();
      });

      d.commonSpecEngInput.addEventListener('input', () => {
        const v = Number(d.commonSpecEngInput.value);
        if (!Number.isFinite(v) || v <= 0) return;
        this.state.commonSpecEng = v;
        this.state.charts.forEach(c => { c.view.specEngWh = v; });
        this.savePreferences();
        this.syncRightPanel();
        this.redrawAllCharts();
        this.renderChartKpiViews();
      });

      d.eolLineEnabledCheck.addEventListener('change', () => {
        this.state.eolEnabled = d.eolLineEnabledCheck.checked;
        this.redrawAllCharts();
      });

      d.eolLineValueInput.addEventListener('input', () => {
        const v = Number(d.eolLineValueInput.value);
        if (!Number.isFinite(v)) return;
        this.state.eolValue = v;
        if (this.state.eolEnabled) this.redrawAllCharts();
      });

      d.btnManageTemplates.addEventListener('click', () => this.openTemplateModal());
      d.btnLeftTemplates.addEventListener('click', () => this.openTemplateModal());
      d.btnTplClose.addEventListener('click', () => d.templateModal.classList.remove('open'));
      d.btnTplDone.addEventListener('click', () => d.templateModal.classList.remove('open'));
      d.btnTplExport.addEventListener('click', () => this.exportTemplatesJson());
      d.btnTplImport.addEventListener('click', () => d.tplImportInput.click());
      d.tplImportInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        file.text().then(txt => {
          TemplateMatcher.importJsonString(txt);
          this.renderTemplateList();
          this.showToast('템플릿 JSON을 불러왔습니다.', 'success');
        }).catch(err => this.showToast(err.message, 'error'));
        e.target.value = '';
      });

      d.btnHitlClose.addEventListener('click', () => this.cancelHitlModal());
      d.btnHitlCancel.addEventListener('click', () => this.cancelHitlModal());
      d.btnHitlConfirm.addEventListener('click', () => this.confirmHitlModal());
      d.chkSaveTemplate.addEventListener('change', () => {
        d.txtTemplateName.disabled = !d.chkSaveTemplate.checked;
        if (d.chkSaveTemplate.checked && !d.txtTemplateName.value.trim()) {
          d.txtTemplateName.value = this.suggestTemplateName(this.state.currentHitlItem?.config);
        }
      });

      window.addEventListener('resize', () => this.redrawAllCharts());
    },

    addEmptyChart() {
      const chart = this.createEmptyChartConfig();
      this.state.charts.push(chart);
      this.state.activeChartId = chart.id;
      this.state.focusedChartId = null;

      if (this.state.charts.length === 2 && this.state.gridMode === '1') {
        this.state.gridMode = '2';
      } else if (this.state.charts.length >= 3 && this.state.gridMode === '1') {
        this.state.gridMode = '2x2';
      }
      if (this.state.gridMode === '2x2' && this.state.charts.length >= 2) {
        this.state.charts.forEach(c => { c.kpiCollapsed = true; });
      }

      this.savePreferences();
      this.renderAll();
    },

    selectActiveChart(chartId) {
      if (this.state.activeChartId === chartId) return;
      this.state.activeChartId = chartId;
      this.dom.chartsGrid.querySelectorAll('.multi-chart-card').forEach(el => {
        el.classList.toggle('active-chart', el.dataset.chartId === chartId);
      });
      this.renderCellList();
      this.syncRightPanel();
      this.updateExportAndSharedKpi();
    },

    deleteOrClearChart(chartId) {
      if (this.state.charts.length <= 1) {
        const only = this.state.charts[0];
        if (only) {
          only.cellIds = [];
          this.renderAll();
        }
        return;
      }
      this.state.charts = this.state.charts.filter(c => c.id !== chartId);
      if (this.state.focusedChartId === chartId) this.state.focusedChartId = null;
      if (this.state.activeChartId === chartId) {
        this.state.activeChartId = this.state.charts[0]?.id || null;
      }
      this.renderAll();
    },

    async ingestFiles(files, targetChartId = null) {
      for (const file of files) {
        try {
          const buf = await file.arrayBuffer();
          const { text, encoding } = DataUtils.decodeBuffer(buf);
          const parsed = CsvParser.parse(text, file.name, encoding);
          this.enqueueParsedDataset(parsed, targetChartId);
        } catch (err) {
          this.showToast(`${file.name}: ${err.message}`, 'error');
        }
      }
      this.processPendingQueue();
    },

    enqueueParsedDataset(parsed, targetChartId = null) {
      const analyzed = PatternAnalyzer.analyze(parsed);
      const match = TemplateMatcher.findAndBindMatch(analyzed.config);
      const config = match ? match.boundConfig : analyzed.config;
      this.state.pendingQueue.push({
        existingDatasetId: null,
        targetChartId,
        parsed,
        cycles: analyzed.cycles,
        config
      });
    },

    processPendingQueue() {
      if (this.state.currentHitlItem || !this.state.pendingQueue.length) return;
      const next = this.state.pendingQueue.shift();
      this.openHitlModal(next);
    },

    suggestTemplateName(config) {
      if (!config) return 'Cycle 패턴 템플릿';
      const mainChargeMode = PatternAnalyzer.detectChargeMode(config.mainSteps);
      const hasRpt = config.rptSteps && config.rptSteps.length > 0;
      return hasRpt ? `${mainChargeMode} + RPT` : mainChargeMode;
    },

    openHitlModal(item) {
      this.state.currentHitlItem = item;
      const d = this.dom;
      const { parsed, config, existingDatasetId } = item;

      const remaining = this.state.pendingQueue.length;
      d.hitlModalTitle.textContent = `평가 패턴 자동 분석 확인 — ${parsed.fileName}`;

      const metaTags = [
        `<span class="meta-tag">${parsed.encoding}</span>`,
        `<span class="meta-tag">${parsed.rowCount.toLocaleString()} 스텝</span>`,
        `<span class="meta-tag">${config.totalCycleCount} 사이클</span>`
      ];
      if (remaining > 0) {
        metaTags.push(`<span class="meta-tag">대기 파일 +${remaining}개</span>`);
      }
      if (config.matchedTemplateName) {
        metaTags.push(`<span class="meta-tag matched">✓ 저장 템플릿 자동 매칭: ${config.matchedTemplateName}</span>`);
      }
      d.hitlModalMeta.innerHTML = metaTags.join('');

      const existingDs = existingDatasetId ? this.state.datasets.find(x => x.id === existingDatasetId) : null;
      const baseName = parsed.fileName.replace(/\.[^/.]+$/, '');
      d.hitlDisplayNameInput.value = existingDs ? existingDs.displayName : baseName;
      d.hitlOriginalFileHint.textContent = `원본: ${parsed.fileName}`;
      d.hitlAxisPresetSelect.value = this.state.defaultAxisTitlePreset || CHART_PRESETS.defaultAxisTitlePreset || 'en_short';

      d.chkSaveTemplate.checked = false;
      d.txtTemplateName.disabled = true;
      d.txtTemplateName.value = this.suggestTemplateName(config);

      this.renderHitlCards();
      d.hitlModal.classList.add('open');
    },

    renderHitlCards() {
      const item = this.state.currentHitlItem;
      if (!item) return;
      const { cycles, config } = item;
      const d = this.dom;

      config.chargeModeBadge = PatternAnalyzer.detectChargeMode(config.mainSteps);
      d.hitlChargeModeBadge.textContent = config.chargeModeBadge;

      d.hitlMainFlow.innerHTML = '';
      const mainRoles = [
        { value: 'MAIN_CHARGE', label: '메인 충전' },
        { value: 'MAIN_DISCHARGE', label: '메인 방전' },
        { value: 'IGNORE', label: '휴지·제외' }
      ];
      const mainCycleOrder = ['MAIN_CHARGE', 'MAIN_DISCHARGE', 'IGNORE'];

      config.mainSteps.forEach((step, idx) => {
        if (idx > 0) {
          const arrow = document.createElement('div');
          arrow.className = 'seq-arrow';
          arrow.textContent = '↓';
          d.hitlMainFlow.appendChild(arrow);
        }
        const block = this._createStepBlock(step, mainRoles, mainCycleOrder, (newRole) => {
          step.role = newRole;
          this.renderHitlCards();
        });
        d.hitlMainFlow.appendChild(block);
      });

      const rptSteps = config.rptSteps || [];
      d.hitlRptContent.innerHTML = '';

      if (!rptSteps.length) {
        d.hitlRptBadge.textContent = '미감지';
        d.hitlRptBadge.className = 'mode-badge inactive-badge';
        d.hitlRptContent.innerHTML = `<div class="rpt-empty-box">반복되는 별도의 RPT(주기 점검) 사이클이 감지되지 않았습니다.<br/>Main Cycle 수명 데이터만 집계됩니다.</div>`;
      } else {
        d.hitlRptBadge.textContent = config.rptPeriodText || 'RPT 감지됨';
        d.hitlRptBadge.className = 'mode-badge rpt-badge';

        const container = document.createElement('div');
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
        container.style.gap = '10px';

        const refSec = document.createElement('div');
        refSec.className = 'rpt-subsection';
        refSec.innerHTML = `
          <div class="rpt-subsection-head">
            <span class="rpt-subsection-title">1. 용량/에너지 측정 (Ref. Cycle)</span>
            <span class="meta-tag">${config.rptPeriodText}</span>
          </div>
        `;
        const refFlow = document.createElement('div');
        refFlow.className = 'seq-flow';
        const refRoles = [
          { value: 'RPT_CHARGE', label: 'RPT 충전' },
          { value: 'RPT_DISCHARGE', label: 'RPT 방전' },
          { value: 'IGNORE', label: '제외' }
        ];
        const { refCandidates, dcirCandidates } = PatternAnalyzer.partitionRptSteps(rptSteps);
        const refOrder = ['RPT_CHARGE', 'RPT_DISCHARGE', 'IGNORE'];

        refCandidates.forEach((step, idx) => {
          if (idx > 0) {
            const arrow = document.createElement('div');
            arrow.className = 'seq-arrow';
            arrow.textContent = '↓';
            refFlow.appendChild(arrow);
          }
          const block = this._createStepBlock(step, refRoles, refOrder, (newRole) => {
            step.role = newRole;
            this.renderHitlCards();
          });
          refFlow.appendChild(block);
        });
        refSec.appendChild(refFlow);
        container.appendChild(refSec);

        const dcirSec = document.createElement('div');
        dcirSec.className = 'rpt-subsection';
        dcirSec.innerHTML = `
          <div class="rpt-subsection-head">
            <span class="rpt-subsection-title">2. DCIR 저항 측정 (|V₁-V₀| / |I₁-I₀| × 1000)</span>
            <span class="meta-tag">${config.rptPeriodText}</span>
          </div>
        `;
        const dcirFlow = document.createElement('div');
        dcirFlow.className = 'seq-flow';
        const dcirRoles = [
          { value: 'DCIR_REST', label: 'DCIR 기준 휴지' },
          { value: 'DCIR_PULSE', label: 'DCIR 펄스' },
          { value: 'IGNORE', label: '제외' }
        ];
        const dcirOrder = ['DCIR_REST', 'DCIR_PULSE', 'IGNORE'];

        if (!dcirCandidates.length) {
          const none = document.createElement('div');
          none.style.fontSize = '11.5px';
          none.style.color = 'var(--text-muted)';
          none.textContent = '단기 펄스 DCIR 스텝이 감지되지 않았습니다.';
          dcirFlow.appendChild(none);
        } else {
          dcirCandidates.forEach((step, idx) => {
            if (idx > 0) {
              const arrow = document.createElement('div');
              arrow.className = 'seq-arrow';
              arrow.textContent = '↓';
              dcirFlow.appendChild(arrow);
            }
            const block = this._createStepBlock(step, dcirRoles, dcirOrder, (newRole) => {
              step.role = newRole;
              this.renderHitlCards();
            });
            dcirFlow.appendChild(block);
          });
        }
        dcirSec.appendChild(dcirFlow);

        const preview = CycleAggregator.getPreviewSummary(cycles, config);
        if (preview.initialDcirMohm !== null) {
          const checkBox = document.createElement('div');
          checkBox.className = 'dcir-formula-check';
          checkBox.textContent = `직접 계산 검증 (첫 RPT): DCIR = ${preview.initialDcirMohm.toFixed(2)} mΩ (CSV Impedance 컬럼은 완전 배제됨)`;
          dcirSec.appendChild(checkBox);
        }
        container.appendChild(dcirSec);
        d.hitlRptContent.appendChild(container);
      }

      const preview = CycleAggregator.getPreviewSummary(cycles, config);
      d.hitlPreviewBar.textContent = preview.text;
    },

    _createStepBlock(step, roleOptions, cycleOrder, onRoleChange) {
      const block = document.createElement('div');
      block.className = `step-block role-${step.role}`;

      const currStr = step.medianCurrent !== null ? `${step.medianCurrent.toFixed(1)}A` : '-';
      const timeStr = DataUtils.formatDurationCompact(step.medianTimeSec);
      const stepLabel = step.stepNo !== null ? `Step ${step.stepNo}` : 'Step ?';
      const typeLabel = step.stepType || step.kind;

      const info = document.createElement('div');
      info.className = 'step-block-info';
      info.innerHTML = `
        <div class="step-block-main">
          <span>${stepLabel} ${typeLabel}</span>
        </div>
        <div class="step-block-sub">${currStr}, ${timeStr}${step.stateCode ? ` · ${step.stateCode}` : ''}</div>
      `;

      const select = document.createElement('select');
      select.className = 'step-role-select';
      for (const opt of roleOptions) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        if (opt.value === step.role) o.selected = true;
        select.appendChild(o);
      }

      select.addEventListener('click', (e) => e.stopPropagation());
      select.addEventListener('change', (e) => onRoleChange(e.target.value));

      block.addEventListener('click', () => {
        const idx = cycleOrder.indexOf(step.role);
        const nextRole = cycleOrder[(idx + 1) % cycleOrder.length];
        onRoleChange(nextRole);
      });

      block.appendChild(info);
      block.appendChild(select);
      return block;
    },

    cancelHitlModal() {
      this.dom.hitlModal.classList.remove('open');
      this.state.currentHitlItem = null;
      this.processPendingQueue();
    },

    confirmHitlModal() {
      const item = this.state.currentHitlItem;
      if (!item) return;

      const { existingDatasetId, targetChartId, parsed, cycles, config } = item;
      const records = CycleAggregator.aggregate(cycles, config);
      const baseName = parsed.fileName.replace(/\.[^/.]+$/, '');
      const customDisplayName = (this.dom.hitlDisplayNameInput?.value || '').trim() || baseName;
      const selectedPreset = this.dom.hitlAxisPresetSelect?.value;
      if (selectedPreset && CHART_PRESETS.AXIS_TITLE_PRESETS?.[selectedPreset]) {
        this.state.defaultAxisTitlePreset = selectedPreset;
        this.savePreferences();
      }

      if (this.dom.chkSaveTemplate.checked) {
        const tpl = TemplateMatcher.createTemplate(this.dom.txtTemplateName.value, config);
        this.showToast(`템플릿 '${tpl.name}'이 저장되었습니다.`, 'success');
      }

      if (existingDatasetId) {
        const ds = this.state.datasets.find(d => d.id === existingDatasetId);
        if (ds) {
          ds.displayName = customDisplayName;
          ds.config = config;
          ds.records = records;
        }
        const activeChart = this.getActiveChart();
        if (activeChart && selectedPreset && CHART_PRESETS.AXIS_TITLE_PRESETS?.[selectedPreset]) {
          activeChart.axisTitlePreset = selectedPreset;
        }
      } else {
        const idx = this.state.datasets.length;
        const palette = DataUtils.ENGINEERING_PALETTE;
        const ds = {
          id: `cell_${Date.now()}_${idx}`,
          displayName: customDisplayName,
          color: palette[idx % palette.length],
          parsed,
          cycles,
          config,
          records
        };
        this.state.datasets.push(ds);
        this.state.selectedDatasetId = ds.id;

        const targetChart = this.state.charts.find(c => c.id === (targetChartId || this.state.activeChartId)) || this.getActiveChart();
        if (targetChart) {
          if (selectedPreset && CHART_PRESETS.AXIS_TITLE_PRESETS?.[selectedPreset]) {
            targetChart.axisTitlePreset = selectedPreset;
          }
          if (!targetChart.cellIds.includes(ds.id)) {
            targetChart.cellIds.push(ds.id);
            this.state.activeChartId = targetChart.id;
          }
        }
      }

      this.dom.hitlModal.classList.remove('open');
      this.state.currentHitlItem = null;
      this.renderAll();
      this.processPendingQueue();
    },

    renderAll() {
      this.updateHeaderStatus();
      this.renderCellList();
      this.renderSelectedPatternCard();
      this.renderWorkspace();
      this.syncRightPanel();
    },

    renderAfterChartChange(chartId) {
      this.renderCellList();
      this.syncRightPanel();
      this.updateSingleCardEmptyState(chartId);
      this.redrawSingleChart(chartId);
      this.renderChartKpiViews();
      this.updateExportAndSharedKpi();
    },

    updateHeaderStatus() {
      const count = this.state.datasets.length;
      this.dom.headerStatusText.textContent = `로드된 셀 ${count}개`;
      this.dom.headerStatusDot.classList.toggle('online', count > 0);
      this.dom.btnExportCsv.disabled = count === 0;
    },

    updateCenterToolbar() {
      const d = this.dom;
      const chartsCount = this.state.charts.length;
      d.chartCountBadge.textContent = String(chartsCount);
      d.gridModeSegmented.querySelectorAll('button').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.grid === this.state.gridMode);
      });
      d.btnSyncXAxis.disabled = chartsCount < 2;
      d.btnSyncXAxis.classList.toggle('active', this.state.syncXAxis && chartsCount >= 2);
      d.btnSyncXAxis.textContent = `X축 동기화: ${this.state.syncXAxis && chartsCount >= 2 ? 'ON' : 'OFF'}`;
    },

    renderCellList() {
      const d = this.dom;
      const activeChart = this.getActiveChart();
      const activeSet = new Set(activeChart ? activeChart.cellIds : []);
      d.cellCountBadge.textContent = String(this.state.datasets.length);
      d.cellList.innerHTML = '';

      if (!this.state.datasets.length) {
        this.state.selectedDatasetId = null;
        d.cellList.innerHTML = '<div class="cell-empty-note">StepEnd.csv 파일을 추가하거나 중앙 그래프 상자에 드래그 앤 드롭하세요.</div>';
        return;
      }

      if (!this.state.selectedDatasetId || !this.state.datasets.some(x => x.id === this.state.selectedDatasetId)) {
        this.state.selectedDatasetId = this.state.datasets[0].id;
      }

      for (const ds of this.state.datasets) {
        const inActive = activeSet.has(ds.id);
        const isSelected = ds.id === this.state.selectedDatasetId;
        const item = document.createElement('div');
        item.className = `cell-item${inActive ? ' in-active-chart' : ''}${isSelected ? ' selected-cell' : ''}`;
        item.addEventListener('click', (e) => {
          if (e.target.closest('input, button')) return;
          this.state.selectedDatasetId = ds.id;
          this.renderCellList();
          this.renderSelectedPatternCard();
        });

        const top = document.createElement('div');
        top.className = 'cell-item-top';

        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = inActive;
        chk.title = '현재 선택된 그래프에 포함/제외';
        chk.style.accentColor = ds.color;
        chk.addEventListener('change', () => {
          const chart = this.getActiveChart();
          if (!chart) return;
          if (chk.checked) {
            if (!chart.cellIds.includes(ds.id)) chart.cellIds.push(ds.id);
          } else {
            chart.cellIds = chart.cellIds.filter(id => id !== ds.id);
          }
          this.renderAfterChartChange(chart.id);
        });

        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.className = 'cell-color-picker';
        colorInput.value = ds.color;
        colorInput.title = '시리즈 대표 컬러 변경';
        colorInput.addEventListener('input', () => {
          ds.color = colorInput.value;
          chk.style.accentColor = ds.color;
          this.redrawAllCharts();
          this.renderChartKpiViews();
          this.syncRightPanelCellList();
        });

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'cell-name-input';
        nameInput.value = ds.displayName;
        nameInput.addEventListener('change', () => {
          ds.displayName = nameInput.value.trim() || ds.parsed.fileName;
          this.redrawAllCharts();
          this.renderChartKpiViews();
          this.syncRightPanelCellList();
          this.renderSelectedPatternCard();
        });

        top.appendChild(chk);
        top.appendChild(colorInput);
        top.appendChild(nameInput);

        const meta = document.createElement('div');
        meta.className = 'cell-item-meta';
        const mainCycCount = ds.records.filter(r => r.isMain).length;
        const span = document.createElement('span');
        span.className = 'num';
        span.textContent = `${mainCycCount} cyc · ${ds.config.chargeModeBadge}`;

        const actions = document.createElement('div');
        actions.className = 'cell-item-actions';

        const btnEdit = document.createElement('button');
        btnEdit.className = 'btn-ghost btn-xs';
        btnEdit.title = '패턴 재설정';
        btnEdit.textContent = '⚙';
        btnEdit.addEventListener('click', () => {
          this.openHitlModal({
            existingDatasetId: ds.id,
            targetChartId: null,
            parsed: ds.parsed,
            cycles: ds.cycles,
            config: JSON.parse(JSON.stringify(ds.config))
          });
        });

        const btnDel = document.createElement('button');
        btnDel.className = 'btn-ghost btn-xs';
        btnDel.title = '셀 제거';
        btnDel.textContent = '✕';
        btnDel.addEventListener('click', () => {
          this.state.datasets = this.state.datasets.filter(x => x.id !== ds.id);
          this.state.charts.forEach(c => {
            c.cellIds = c.cellIds.filter(id => id !== ds.id);
          });
          this.renderAll();
        });

        actions.appendChild(btnEdit);
        actions.appendChild(btnDel);
        meta.appendChild(span);
        meta.appendChild(actions);

        item.appendChild(top);
        item.appendChild(meta);
        d.cellList.appendChild(item);
      }
    },

    renderSelectedPatternCard() {
      const d = this.dom;
      const ds = this.state.datasets.find(x => x.id === this.state.selectedDatasetId) || this.state.datasets[0] || null;
      if (!ds) {
        d.btnQuickEditPattern.classList.add('hidden');
        d.selectedPatternBody.innerHTML = '<div class="cell-empty-note" style="padding:10px 6px;">셀을 추가하거나 선택하면 확정된 Main/RPT Step 구조가 표시됩니다.</div>';
        return;
      }

      d.btnQuickEditPattern.classList.remove('hidden');
      const cfg = ds.config;
      const fmtSteps = (arr) => arr.length ? arr.map(s => `S${s.stepNo ?? '?'}`).join('+') : '없음';
      const mainChg = (cfg.mainSteps || []).filter(s => s.role === 'MAIN_CHARGE');
      const mainDchg = (cfg.mainSteps || []).filter(s => s.role === 'MAIN_DISCHARGE');
      const rptRef = (cfg.rptSteps || []).filter(s => s.role === 'RPT_CHARGE' || s.role === 'RPT_DISCHARGE');
      const dcirRest = (cfg.rptSteps || []).find(s => s.role === 'DCIR_REST');
      const dcirPulse = (cfg.rptSteps || []).find(s => s.role === 'DCIR_PULSE');

      const dcirSummary = (dcirRest && dcirPulse)
        ? `S${dcirRest.stepNo ?? '?'} → S${dcirPulse.stepNo ?? '?'}`
        : '미감지';
      const rptSummary = rptRef.length
        ? `${cfg.rptPeriodText || '주기'} (${fmtSteps(rptRef)})`
        : (cfg.rptCycleCount ? `${cfg.rptPeriodText}` : '없음');

      d.selectedPatternBody.innerHTML = `
        <div class="pat-head-row">
          <span class="pat-cell-name" title="${ds.displayName}">${ds.displayName}</span>
          <span class="pat-badge">${cfg.chargeModeBadge}</span>
        </div>
        <div class="pat-row">
          <span class="pat-key">메인 충전</span>
          <span class="pat-val">${fmtSteps(mainChg)}${mainChg.length >= 2 ? ` (${mainChg.length}단 합산)` : ''}</span>
        </div>
        <div class="pat-row">
          <span class="pat-key">메인 방전</span>
          <span class="pat-val">${fmtSteps(mainDchg)}</span>
        </div>
        <div class="pat-row">
          <span class="pat-key">RPT Ref.</span>
          <span class="pat-val">${rptSummary}</span>
        </div>
        <div class="pat-row">
          <span class="pat-key">DCIR 쌍</span>
          <span class="pat-val">${dcirSummary}</span>
        </div>
      `;
    },

    closeAllFontPopovers(exceptChartId = null) {
      this.dom.chartsGrid.querySelectorAll('.font-popover-wrap').forEach(wrap => {
        if (exceptChartId && wrap.dataset.chartId === exceptChartId) return;
        wrap.querySelector('.font-popover')?.classList.remove('open');
        wrap.querySelector('.btn-font-toggle')?.classList.remove('active');
      });
    },

    _createFontPopoverWrap(chart) {
      this.ensureChartDisplayDefaults(chart);
      const wrap = document.createElement('div');
      wrap.className = 'font-popover-wrap';
      wrap.dataset.chartId = chart.id;

      const btnToggle = document.createElement('button');
      btnToggle.type = 'button';
      btnToggle.className = 'btn-font-toggle';
      btnToggle.textContent = 'Aa';
      btnToggle.title = '축 제목 · 눈금 · 범례 글씨 크기 조절';

      const pop = document.createElement('div');
      pop.className = 'font-popover';
      pop.addEventListener('click', (e) => e.stopPropagation());
      pop.addEventListener('mousedown', (e) => e.stopPropagation());

      const popHead = document.createElement('div');
      popHead.className = 'font-popover-head';
      popHead.innerHTML = '<span>글씨 크기 (px)</span>';
      pop.appendChild(popHead);

      const fmtVal = (v) => `${Number(v).toFixed(1).replace(/\.0$/, '')}px`;
      const stepperRows = [
        {
          key: 'axisTitleSize',
          label: '축 제목',
          min: 9,
          max: 18,
          step: 0.5,
          get: () => chart.typography.axisTitleSize,
          set: (val) => { chart.typography.axisTitleSize = val; }
        },
        {
          key: 'axisTickSize',
          label: '축 눈금',
          min: 8,
          max: 16,
          step: 0.5,
          get: () => chart.typography.axisTickSize,
          set: (val) => { chart.typography.axisTickSize = val; }
        },
        {
          key: 'legendSize',
          label: '범례',
          min: 9,
          max: 14,
          step: 0.5,
          get: () => chart.legend.fontSize,
          set: (val) => {
            chart.legend.fontSize = val;
            if (chart.id === this.state.activeChartId && this.dom.legendFontSizeInput) {
              this.dom.legendFontSizeInput.value = val;
            }
          }
        }
      ];

      const valEls = {};
      for (const spec of stepperRows) {
        const row = document.createElement('div');
        row.className = 'font-popover-row';

        const lbl = document.createElement('span');
        lbl.textContent = spec.label;

        const grp = document.createElement('div');
        grp.className = 'font-step-group';

        const btnDown = document.createElement('button');
        btnDown.type = 'button';
        btnDown.className = 'font-step-btn';
        btnDown.textContent = '▼';
        btnDown.title = `${spec.label} 축소`;

        const valSpan = document.createElement('span');
        valSpan.className = 'font-step-val';
        valSpan.dataset.fontKey = spec.key;
        valSpan.textContent = fmtVal(spec.get());
        valEls[spec.key] = valSpan;

        const btnUp = document.createElement('button');
        btnUp.type = 'button';
        btnUp.className = 'font-step-btn';
        btnUp.textContent = '▲';
        btnUp.title = `${spec.label} 확대`;

        const applyDelta = (delta) => {
          const next = Math.min(spec.max, Math.max(spec.min, Math.round((spec.get() + delta) * 10) / 10));
          spec.set(next);
          valSpan.textContent = fmtVal(next);
          this.redrawSingleChart(chart.id);
        };
        btnDown.addEventListener('click', () => applyDelta(-spec.step));
        btnUp.addEventListener('click', () => applyDelta(spec.step));

        grp.appendChild(btnDown);
        grp.appendChild(valSpan);
        grp.appendChild(btnUp);
        row.appendChild(lbl);
        row.appendChild(grp);
        pop.appendChild(row);
      }

      const foot = document.createElement('div');
      foot.className = 'font-popover-foot';
      const btnReset = document.createElement('button');
      btnReset.type = 'button';
      btnReset.className = 'btn-xs';
      btnReset.textContent = '기본값 초기화';
      btnReset.addEventListener('click', () => {
        chart.typography = { ...DEFAULT_TYPOGRAPHY };
        chart.legend.fontSize = DEFAULT_LEGEND.fontSize ?? 11.5;
        stepperRows.forEach(s => { valEls[s.key].textContent = fmtVal(s.get()); });
        if (chart.id === this.state.activeChartId && this.dom.legendFontSizeInput) {
          this.dom.legendFontSizeInput.value = chart.legend.fontSize;
        }
        this.redrawSingleChart(chart.id);
      });
      foot.appendChild(btnReset);
      pop.appendChild(foot);

      btnToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = pop.classList.contains('open');
        this.closeAllFontPopovers(isOpen ? null : chart.id);
        if (!isOpen) {
          stepperRows.forEach(s => { valEls[s.key].textContent = fmtVal(s.get()); });
          pop.classList.add('open');
          btnToggle.classList.add('active');
        }
      });

      wrap.appendChild(btnToggle);
      wrap.appendChild(pop);
      return wrap;
    },

    renderWorkspace() {
      this.updateCenterToolbar();

      this.cardResizeObservers.forEach(ro => ro.disconnect());
      this.cardResizeObservers.clear();
      this.renderers.forEach(r => r.destroy());
      this.renderers.clear();

      const grid = this.dom.chartsGrid;
      grid.innerHTML = '';

      const charts = this.state.charts;
      const isFocused = Boolean(this.state.focusedChartId && charts.some(c => c.id === this.state.focusedChartId));
      const displayedCharts = isFocused ? charts.filter(c => c.id === this.state.focusedChartId) : charts;

      grid.className = 'charts-grid';
      if (displayedCharts.length === 1) {
        grid.classList.add('single-fill');
      } else if (this.state.gridMode === '1') {
        grid.classList.add('mode-1-multi');
      } else if (this.state.gridMode === '2') {
        grid.classList.add(displayedCharts.length <= 2 ? 'mode-2-fit' : 'mode-2-scroll');
      } else {
        grid.classList.add(displayedCharts.length <= 4 ? 'mode-2x2-fit' : 'mode-2x2-scroll');
      }

      const showPerCardKpi = charts.length >= 2 && !isFocused;

      for (const chart of displayedCharts) {
        const card = document.createElement('div');
        card.className = `multi-chart-card${chart.id === this.state.activeChartId ? ' active-chart' : ''}`;
        card.dataset.chartId = chart.id;

        card.addEventListener('mousedown', () => this.selectActiveChart(chart.id));
        card.addEventListener('dragover', (e) => {
          e.preventDefault();
          card.classList.add('card-drop-hover');
        });
        card.addEventListener('dragleave', () => card.classList.remove('card-drop-hover'));
        card.addEventListener('drop', () => card.classList.remove('card-drop-hover'));

        const head = document.createElement('div');
        head.className = 'chart-card-head';

        const titleInput = document.createElement('input');
        titleInput.type = 'text';
        titleInput.className = 'chart-title-input';
        titleInput.value = chart.title;
        titleInput.addEventListener('click', (e) => e.stopPropagation());
        titleInput.addEventListener('input', () => {
          chart.title = titleInput.value.trim() || '그래프';
          if (chart.id === this.state.activeChartId) {
            this.dom.propActiveChartBadge.textContent = chart.title;
            this.dom.propChartTitleInput.value = chart.title;
          }
        });

        const ctrls = document.createElement('div');
        ctrls.className = 'chart-card-controls';

        const ratioSel = document.createElement('select');
        ratioSel.className = 'chart-ratio-select';
        ratioSel.title = 'Plot 영역 비율 선택';
        const ratioOpts = CHART_PRESETS.aspectRatioOptions || [
          { value: '4:3', cardLabel: '비율 4:3' },
          { value: '1:1', cardLabel: '비율 1:1' },
          { value: '16:9', cardLabel: '비율 16:9' },
          { value: 'free', cardLabel: '자유' }
        ];
        ratioOpts.forEach(opt => {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.cardLabel;
          if (opt.value === chart.aspectRatio) o.selected = true;
          ratioSel.appendChild(o);
        });
        ratioSel.addEventListener('click', (e) => e.stopPropagation());
        ratioSel.addEventListener('change', () => {
          chart.aspectRatio = ratioSel.value;
          if (chart.id === this.state.activeChartId) {
            this.dom.propAspectSelect.value = chart.aspectRatio;
          }
          this.redrawSingleChart(chart.id);
        });

        const btnCopyPng = document.createElement('button');
        btnCopyPng.type = 'button';
        btnCopyPng.className = 'btn-accent btn-xs';
        btnCopyPng.textContent = 'PNG 복사';
        btnCopyPng.title = '이 차트를 3x 고화질 PNG로 클립보드 복사';
        btnCopyPng.addEventListener('click', (e) => {
          e.stopPropagation();
          this.renderers.get(chart.id)?.copyHighResPng(chart.title, (msg, type) => this.showToast(msg, type));
        });

        ctrls.appendChild(this._createFontPopoverWrap(chart));
        ctrls.appendChild(ratioSel);
        ctrls.appendChild(btnCopyPng);

        if (charts.length >= 2) {
          const btnFocus = document.createElement('button');
          btnFocus.type = 'button';
          btnFocus.className = 'btn-ghost btn-xs';
          btnFocus.textContent = isFocused ? '축소' : '⤢';
          btnFocus.title = isFocused ? '분할 보기로 복귀' : '이 차트만 크게 보기';
          btnFocus.addEventListener('click', (e) => {
            e.stopPropagation();
            this.state.focusedChartId = isFocused ? null : chart.id;
            this.state.activeChartId = chart.id;
            this.renderWorkspace();
            this.syncRightPanel();
          });
          ctrls.appendChild(btnFocus);
        }

        const btnClose = document.createElement('button');
        btnClose.type = 'button';
        btnClose.className = 'btn-ghost btn-xs';
        btnClose.textContent = charts.length >= 2 ? '✕' : '비우기';
        btnClose.title = charts.length >= 2 ? '그래프 창 닫기' : '이 그래프의 셀 비우기';
        btnClose.addEventListener('click', (e) => {
          e.stopPropagation();
          this.deleteOrClearChart(chart.id);
        });
        ctrls.appendChild(btnClose);

        head.appendChild(titleInput);
        head.appendChild(ctrls);
        card.appendChild(head);

        const canvasArea = document.createElement('div');
        canvasArea.className = 'chart-canvas-area';

        const canvasInner = document.createElement('div');
        canvasInner.className = 'chart-canvas-inner';

        const canvas = document.createElement('canvas');
        const hintBar = document.createElement('div');
        hintBar.className = 'chart-hint-bar';
        hintBar.textContent = '드래그: 확대 · 더블클릭: 초기화';

        const emptyOverlay = document.createElement('div');
        emptyOverlay.className = 'chart-empty-overlay';

        canvasInner.appendChild(canvas);
        canvasInner.appendChild(hintBar);
        canvasInner.appendChild(emptyOverlay);
        canvasArea.appendChild(canvasInner);
        card.appendChild(canvasArea);

        if (showPerCardKpi) {
          const kpiDrawer = document.createElement('div');
          kpiDrawer.className = `card-kpi-drawer${chart.kpiCollapsed ? ' collapsed' : ''}`;
          kpiDrawer.dataset.kpiChartId = chart.id;

          const kpiHead = document.createElement('div');
          kpiHead.className = 'card-kpi-head';
          const leftSpan = document.createElement('span');
          leftSpan.className = 'card-kpi-title';
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'btn-ghost btn-xs';
          copyBtn.textContent = '표 복사';
          copyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.copyChartKpiTsv(chart);
          });

          kpiHead.appendChild(leftSpan);
          kpiHead.appendChild(copyBtn);
          kpiHead.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            chart.kpiCollapsed = !chart.kpiCollapsed;
            kpiDrawer.classList.toggle('collapsed', chart.kpiCollapsed);
            this.renderChartKpiViews();
            setTimeout(() => this.redrawSingleChart(chart.id), 30);
          });

          const kpiBody = document.createElement('div');
          kpiBody.className = 'card-kpi-body';

          kpiDrawer.appendChild(kpiHead);
          kpiDrawer.appendChild(kpiBody);
          card.appendChild(kpiDrawer);
        }

        grid.appendChild(card);

        const renderer = new ChartRenderer(canvas, this.dom.tooltip, (xRange) => {
          if (this.state.syncXAxis && this.state.charts.length >= 2) {
            this.state.syncedXRange = xRange;
            this.redrawAllCharts();
          }
        });
        this.renderers.set(chart.id, renderer);

        if (window.ResizeObserver) {
          const ro = new ResizeObserver(() => this.redrawSingleChart(chart.id));
          ro.observe(canvasInner);
          this.cardResizeObservers.set(chart.id, ro);
        }

        this.updateSingleCardEmptyState(chart.id);
      }

      this.updateExportAndSharedKpi();
      this.renderChartKpiViews();
      requestAnimationFrame(() => this.redrawAllCharts());
    },

    updateSingleCardEmptyState(chartId) {
      const chart = this.state.charts.find(c => c.id === chartId);
      const card = this.dom.chartsGrid.querySelector(`.multi-chart-card[data-chart-id="${chartId}"]`);
      if (!chart || !card) return;

      const dsList = this.getChartDatasets(chart);
      const hasData = dsList.length > 0;
      const emptyOverlay = card.querySelector('.chart-empty-overlay');
      const hintBar = card.querySelector('.chart-hint-bar');
      const pngBtn = card.querySelector('.chart-card-controls .btn-accent');

      if (pngBtn) pngBtn.disabled = !hasData;
      if (hintBar) hintBar.classList.toggle('hidden', !hasData);
      if (!emptyOverlay) return;

      emptyOverlay.classList.toggle('hidden', hasData);
      if (!hasData) {
        if (this.state.datasets.length === 0) {
          emptyOverlay.innerHTML = `
            <div class="chart-empty-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 16V4m0 0-4 4m4-4 4 4" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" stroke-linecap="round"/>
              </svg>
            </div>
            <h4>StepEnd.csv 파일을 여기에 드롭하세요</h4>
            <p>좌측 [셀 &amp; 패턴 관리 → + StepEnd.csv 추가] 또는 이 상자에 CSV 파일을 드롭해 데이터를 불러오세요.</p>
          `;
        } else {
          emptyOverlay.innerHTML = `
            <div class="chart-empty-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M3 3v18h18" />
                <path d="m19 9-5 5-4-4-3 3" />
              </svg>
            </div>
            <h4>빈 그래프입니다</h4>
            <p>우측 [그래프 속성 → 지표/데이터 설정] 또는 좌측 [로드된 셀 목록]에서 이 그래프에 표시할 셀을 선택하세요.</p>
          `;
        }
      }
    },

    ensureChartDisplayDefaults(chart) {
      if (!chart) return chart;
      if (!chart.axisTitlePreset) {
        chart.axisTitlePreset = this.state.defaultAxisTitlePreset || CHART_PRESETS.defaultAxisTitlePreset || 'en_short';
      }
      if (!chart.axisTitles || typeof chart.axisTitles !== 'object') {
        chart.axisTitles = { x: '', y1: '', y2: '' };
      }
      if (!chart.style || typeof chart.style !== 'object') {
        chart.style = {
          y1: { ...DEFAULT_STYLE.y1 },
          y2: { ...DEFAULT_STYLE.y2 }
        };
      } else {
        chart.style.y1 = { ...DEFAULT_STYLE.y1, ...(chart.style.y1 || {}) };
        chart.style.y2 = { ...DEFAULT_STYLE.y2, ...(chart.style.y2 || {}) };
      }
      if (!chart.legend || typeof chart.legend !== 'object') {
        chart.legend = { ...DEFAULT_LEGEND, customLabels: {} };
      } else {
        chart.legend = {
          ...DEFAULT_LEGEND,
          ...chart.legend,
          customLabels: { ...(chart.legend.customLabels || {}) }
        };
      }
      if (!chart.typography || typeof chart.typography !== 'object') {
        chart.typography = { ...DEFAULT_TYPOGRAPHY };
      } else {
        chart.typography = { ...DEFAULT_TYPOGRAPHY, ...chart.typography };
      }
      return chart;
    },

    redrawSingleChart(chartId) {
      const chart = this.state.charts.find(c => c.id === chartId);
      const renderer = this.renderers.get(chartId);
      if (!chart || !renderer) return;
      this.ensureChartDisplayDefaults(chart);
      const dsList = this.getChartDatasets(chart);
      renderer.setData(
        dsList,
        chart.view,
        chart.aspectRatio,
        this.state.syncXAxis ? this.state.syncedXRange : null,
        { enabled: this.state.eolEnabled, value: this.state.eolValue },
        {
          axisTitlePreset: chart.axisTitlePreset,
          axisTitles: chart.axisTitles,
          style: chart.style,
          legend: chart.legend,
          typography: chart.typography
        }
      );
    },

    redrawAllCharts() {
      for (const chart of this.state.charts) {
        this.redrawSingleChart(chart.id);
      }
    },

    updateExportAndSharedKpi() {
      const d = this.dom;
      const charts = this.state.charts;
      const isFocused = Boolean(this.state.focusedChartId && charts.some(c => c.id === this.state.focusedChartId));
      const showShared = charts.length === 1 || isFocused;
      d.sharedKpiDrawer.classList.toggle('hidden', !showShared);
      d.sharedKpiDrawer.classList.toggle('collapsed', this.state.sharedKpiCollapsed);
      d.sharedKpiChevron.textContent = this.state.sharedKpiCollapsed ? '▸' : '▾';
    },

    buildKpiTableHtml(datasets, view) {
      if (!datasets.length) {
        return '<div class="kpi-empty-note">이 그래프에 연결된 셀 데이터가 없습니다.</div>';
      }
      const isEnergy = CycleAggregator.isEnergyMode(view);
      const metricColTitle = isEnergy ? '초기/최신 에너지(Wh)' : '초기/최신 용량(Ah)';
      const rowsHtml = datasets.map(ds => {
        const r = CycleAggregator.computeSummaryRow(ds, view);
        const valText = (r.initVal !== null && r.latestVal !== null)
          ? `${r.initVal.toFixed(isEnergy ? 2 : 3)} / ${r.latestVal.toFixed(isEnergy ? 2 : 3)}`
          : '-';
        const dcirText = r.latestDcir !== null
          ? `${r.latestDcir.toFixed(2)} (${r.latestDcirGrowth !== null ? `${r.latestDcirGrowth >= 0 ? '+' : ''}${r.latestDcirGrowth.toFixed(1)}%` : '-'})`
          : '-';
        return `
          <tr>
            <td title="${r.name}"><span class="kpi-color-dot" style="background:${r.color}"></span>${r.name}</td>
            <td>${r.cycleCount}</td>
            <td>${valText}</td>
            <td>${r.retentionPct !== null ? `${r.retentionPct.toFixed(1)}%` : '-'}</td>
            <td>${dcirText}</td>
            <td>${r.maxTemp !== null ? r.maxTemp.toFixed(1) : '-'}</td>
            <td>${r.chgTimeMin !== null ? r.chgTimeMin.toFixed(1) : '-'}</td>
          </tr>
        `;
      }).join('');

      return `
        <table class="kpi-table">
          <thead>
            <tr>
              <th>셀명</th>
              <th>진행 Cycle</th>
              <th>${metricColTitle}</th>
              <th>Retention (%)</th>
              <th>최신 DCIR (증가율 %)</th>
              <th>최고 온도 (℃)</th>
              <th>충전 시간 (min)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    },

    renderChartKpiViews() {
      const charts = this.state.charts;
      const isFocused = Boolean(this.state.focusedChartId && charts.some(c => c.id === this.state.focusedChartId));
      const useShared = charts.length === 1 || isFocused;

      if (useShared) {
        const targetChart = isFocused
          ? (charts.find(c => c.id === this.state.focusedChartId) || this.getActiveChart())
          : this.getActiveChart();
        const dsList = this.getChartDatasets(targetChart);
        this.dom.sharedKpiCount.textContent = String(dsList.length);
        this.dom.btnCopySharedKpi.disabled = dsList.length === 0;
        this.dom.sharedKpiBody.innerHTML = targetChart
          ? this.buildKpiTableHtml(dsList, targetChart.view)
          : '<div class="kpi-empty-note">표시할 그래프가 없습니다.</div>';
      } else {
        for (const chart of charts) {
          const drawer = this.dom.chartsGrid.querySelector(`.card-kpi-drawer[data-kpi-chart-id="${chart.id}"]`);
          if (!drawer) continue;
          const dsList = this.getChartDatasets(chart);
          const titleEl = drawer.querySelector('.card-kpi-title');
          const copyBtn = drawer.querySelector('button');
          const bodyEl = drawer.querySelector('.card-kpi-body');
          if (titleEl) {
            titleEl.textContent = `${chart.kpiCollapsed ? '▸' : '▾'} 핵심 지표 요약 (${dsList.length})`;
          }
          if (copyBtn) copyBtn.disabled = dsList.length === 0;
          if (bodyEl && !chart.kpiCollapsed) {
            bodyEl.innerHTML = this.buildKpiTableHtml(dsList, chart.view);
          }
        }
      }
    },

    syncRightPanel() {
      const d = this.dom;
      const chart = this.getActiveChart();
      const isMetrics = this.state.activePropTab === 'metrics';

      d.propTabs.querySelectorAll('button').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === this.state.activePropTab);
      });
      d.propTabMetrics.classList.toggle('hidden', !isMetrics);
      d.propTabAxes.classList.toggle('hidden', isMetrics);

      if (!chart) return;
      const v = chart.view;
      d.propActiveChartBadge.textContent = chart.title;

      d.xAxisSegmented.querySelectorAll('button').forEach(b => {
        b.classList.toggle('active', b.dataset.xaxis === v.xAxis);
      });
      d.y1UnitSegmented.querySelectorAll('button').forEach(b => {
        b.classList.toggle('active', b.dataset.unit === (v.y1Unit || 'capacity'));
      });
      d.y1BasisSegmented.querySelectorAll('button').forEach(b => {
        b.classList.toggle('active', b.dataset.basis === v.y1Basis);
      });

      d.y1MetricSelect.value = v.y1Metric;
      d.y2MetricSelect.value = v.y2Metric;
      d.rptOverlayCheck.checked = v.showRptOverlay;

      const isRetention = v.y1Metric === 'retention_init' || v.y1Metric === 'retention_spec';
      d.y1UnitRow.classList.toggle('hidden', !isRetention);
      d.baseCycleRow.classList.toggle('hidden', v.y1Metric !== 'retention_init');
      d.specValueRow.classList.toggle('hidden', v.y1Metric !== 'retention_spec');

      d.xMinInput.value = v.xMin ?? '';
      d.xMaxInput.value = v.xMax ?? '';
      d.baseCycleInput.value = v.baseCycle ?? '';
      d.specCapInput.value = v.specCapAh ?? this.state.commonSpecCap;
      d.specEngInput.value = v.specEngWh ?? this.state.commonSpecEng;
      d.y1MinInput.value = v.y1Min ?? '';
      d.y1MaxInput.value = v.y1Max ?? '';
      d.y2MinInput.value = v.y2Min ?? '';
      d.y2MaxInput.value = v.y2Max ?? '';

      this.ensureChartDisplayDefaults(chart);
      d.propChartTitleInput.value = chart.title;
      d.propAspectSelect.value = chart.aspectRatio;
      d.propAxisPresetSelect.value = chart.axisTitlePreset;

      const presetLabels = ChartRenderer.resolvePresetAxisLabels(v, chart.axisTitlePreset);
      d.xTitleInput.value = chart.axisTitles.x || '';
      d.xTitleInput.placeholder = presetLabels.xLabel || '자동 (프리셋 제목)';
      d.y1TitleInput.value = chart.axisTitles.y1 || '';
      d.y1TitleInput.placeholder = presetLabels.y1Label || '자동 (프리셋 제목)';
      d.y2TitleInput.value = chart.axisTitles.y2 || '';
      d.y2TitleInput.placeholder = presetLabels.y2Label || '자동 (프리셋 제목)';

      const y1s = chart.style.y1;
      d.y1LineStyleSelect.value = y1s.lineStyle;
      d.y1LineWidthInput.value = y1s.lineWidth;
      d.y1MarkerSelect.value = y1s.marker;
      d.y1MarkerSizeInput.value = y1s.markerSize;

      const y2s = chart.style.y2;
      d.y2LineStyleSelect.value = y2s.lineStyle;
      d.y2LineWidthInput.value = y2s.lineWidth;
      d.y2MarkerSelect.value = y2s.marker;
      d.y2MarkerSizeInput.value = y2s.markerSize;
      d.y2ColorModeSelect.value = y2s.colorMode;
      d.y2CustomColorInput.value = y2s.customColor || '#BE123C';
      d.y2CustomColorInput.disabled = y2s.colorMode !== 'custom';

      const leg = chart.legend;
      d.legendVisibleCheck.checked = leg.visible !== false;
      d.legendPositionSelect.value = leg.position || 'top';
      d.legendFontSizeInput.value = leg.fontSize ?? 11.5;
      d.legendShowY2PrefixCheck.checked = leg.showY2Prefix !== false;
      const legendDisabled = leg.visible === false;
      d.legendPositionSelect.disabled = legendDisabled;
      d.legendFontSizeInput.disabled = legendDisabled;
      d.legendShowY2PrefixCheck.disabled = legendDisabled;

      this.syncRightPanelCellList();
      this.syncRightPanelLegendLabels();
    },

    syncRightPanelLegendLabels() {
      const container = this.dom.propLegendLabelsList;
      if (!container) return;
      container.innerHTML = '';

      const chart = this.getActiveChart();
      const dsList = this.getChartDatasets(chart);
      if (this.dom.btnResetLegendLabels) {
        this.dom.btnResetLegendLabels.disabled = !chart || dsList.length === 0;
      }

      if (!chart || !dsList.length) {
        container.innerHTML = '<div class="cell-empty-note" style="padding:6px 4px;">표시할 셀을 선택하면 범례 텍스트를 수정할 수 있습니다.</div>';
        return;
      }

      this.ensureChartDisplayDefaults(chart);
      const customLabels = chart.legend.customLabels || {};
      const legendDisabled = chart.legend.visible === false;

      const addLabelRow = (key, autoText, swatchColor, isRpt = false) => {
        const row = document.createElement('div');
        row.className = 'legend-label-row';

        const sw = document.createElement('span');
        sw.className = `legend-label-swatch${isRpt ? ' rpt' : ''}`;
        if (!isRpt) sw.style.background = swatchColor;

        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = customLabels[key] || '';
        inp.placeholder = autoText;
        inp.title = `범례 텍스트 (기본값: ${autoText})`;
        inp.disabled = legendDisabled;
        inp.addEventListener('input', () => {
          chart.legend.customLabels[key] = inp.value;
          this.redrawSingleChart(chart.id);
        });

        row.appendChild(sw);
        row.appendChild(inp);
        container.appendChild(row);
      };

      for (const ds of dsList) {
        addLabelRow(ds.id, ds.displayName, ds.color, false);
      }
      if (chart.view.showRptOverlay) {
        addLabelRow('__rpt', 'RPT Ref.', '#334155', true);
      }
      if (chart.view.y2Metric && chart.view.y2Metric !== 'none') {
        const y2Style = chart.style?.y2 || DEFAULT_STYLE.y2;
        const y2Color = (y2Style.colorMode === 'custom' && y2Style.customColor) ? y2Style.customColor : '#475569';
        const customY2Axis = (chart.axisTitles?.y2 || '').trim();
        const presetY2 = ChartRenderer.resolvePresetAxisLabels(chart.view, chart.axisTitlePreset).y2Label || 'Y2';
        const autoY2 = `${chart.legend.showY2Prefix !== false ? 'Y2: ' : ''}${customY2Axis || presetY2}`;
        addLabelRow('__y2', autoY2, y2Color, false);
      }
    },

    syncRightPanelCellList() {
      const chart = this.getActiveChart();
      const container = this.dom.propCellList;
      container.innerHTML = '';

      if (!this.state.datasets.length) {
        container.innerHTML = '<div class="cell-empty-note" style="padding:8px 4px;">로드된 셀이 없습니다.</div>';
        return;
      }

      const selectedSet = new Set(chart ? chart.cellIds : []);
      for (const ds of this.state.datasets) {
        const label = document.createElement('label');
        label.className = 'prop-cell-row';

        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = selectedSet.has(ds.id);
        chk.style.accentColor = ds.color;
        chk.addEventListener('change', () => {
          if (!chart) return;
          if (chk.checked) {
            if (!chart.cellIds.includes(ds.id)) chart.cellIds.push(ds.id);
          } else {
            chart.cellIds = chart.cellIds.filter(id => id !== ds.id);
          }
          this.renderAfterChartChange(chart.id);
        });

        const dot = document.createElement('span');
        dot.className = 'prop-cell-dot';
        dot.style.background = ds.color;

        const name = document.createElement('span');
        name.className = 'prop-cell-name';
        name.textContent = ds.displayName;
        name.title = ds.displayName;

        label.appendChild(chk);
        label.appendChild(dot);
        label.appendChild(name);
        container.appendChild(label);
      }
    },

    async copyChartKpiTsv(chart) {
      const dsList = this.getChartDatasets(chart);
      if (!dsList.length) return;
      const isEnergy = CycleAggregator.isEnergyMode(chart.view);
      const headers = isEnergy
        ? ['셀명', '진행 Cycle', '초기 에너지(Wh)', '최신 에너지(Wh)', 'Retention(%)', '최신 DCIR(mOhm)', 'DCIR 증가율(%)', '최고 온도(C)', '충전 시간(min)']
        : ['셀명', '진행 Cycle', '초기 용량(Ah)', '최신 용량(Ah)', 'Retention(%)', '최신 DCIR(mOhm)', 'DCIR 증가율(%)', '최고 온도(C)', '충전 시간(min)'];
      const lines = [headers.join('\t')];
      for (const ds of dsList) {
        const r = CycleAggregator.computeSummaryRow(ds, chart.view);
        lines.push([
          r.name,
          r.cycleCount,
          r.initVal !== null ? r.initVal.toFixed(isEnergy ? 2 : 3) : '',
          r.latestVal !== null ? r.latestVal.toFixed(isEnergy ? 2 : 3) : '',
          r.retentionPct !== null ? r.retentionPct.toFixed(2) : '',
          r.latestDcir !== null ? r.latestDcir.toFixed(2) : '',
          r.latestDcirGrowth !== null ? r.latestDcirGrowth.toFixed(2) : '',
          r.maxTemp !== null ? r.maxTemp.toFixed(2) : '',
          r.chgTimeMin !== null ? r.chgTimeMin.toFixed(1) : ''
        ].join('\t'));
      }
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        this.showToast(`'${chart.title}' 핵심 지표 표가 Excel/PPT용으로 복사되었습니다.`, 'success');
      } catch (_) {
        this.showToast('클립보드 복사에 실패했습니다. 브라우저 권한을 확인하세요.', 'error');
      }
    },

    exportCleanedCsv() {
      const activeChart = this.getActiveChart();
      const chartDs = this.getChartDatasets(activeChart);
      const targets = chartDs.length ? chartDs : this.state.datasets;
      if (!targets.length) return;

      const view = activeChart ? activeChart.view : { y1Basis: 'discharge', xAxis: 'totalCycle', baseCycle: null, y1Unit: 'capacity' };
      const headers = [
        'Cell', 'TotalCycle', 'CurCycle', 'IsMain', 'IsRPT',
        'ChargeCap(Ah)', 'ChargeEnergy(Wh)', 'ChargeTime(min)',
        'DischargeCap(Ah)', 'DischargeEnergy(Wh)', 'DischargeTime(min)',
        'Retention_vs_Initial(%)', 'ChgEndTemp(C)', 'ChgMaxTemp(C)',
        'DchgEndTemp(C)', 'DchgMaxTemp(C)',
        'RPT_ChargeCap(Ah)', 'RPT_DischargeCap(Ah)', 'DCIR(mOhm)', 'DCIR_Growth(%)'
      ];
      const lines = [headers.join(',')];

      const isEnergy = CycleAggregator.isEnergyMode(view);
      for (const ds of targets) {
        const seriesInfo = CycleAggregator.buildSeries(ds, { ...view, y1Metric: 'retention_init', xMin: null, xMax: null });
        const baseVal = seriesInfo.baseVal;
        const isDchg = view.y1Basis !== 'charge';

        for (const r of ds.records) {
          const rawMetric = isEnergy
            ? (isDchg ? r.dchgEnergyWh : r.chgEnergyWh)
            : (isDchg ? r.dchgCapAh : r.chgCapAh);
          const ret = (rawMetric !== null && baseVal) ? ((rawMetric / baseVal) * 100).toFixed(3) : '';
          lines.push([
            DataUtils.escapeCsvCell(ds.displayName),
            r.totalCycle,
            r.curCycle,
            r.isMain ? '1' : '0',
            r.isRpt ? '1' : '0',
            r.chgCapAh !== null ? r.chgCapAh.toFixed(4) : '',
            r.chgEnergyWh !== null ? r.chgEnergyWh.toFixed(4) : '',
            r.chgTimeSec !== null ? (r.chgTimeSec / 60).toFixed(2) : '',
            r.dchgCapAh !== null ? r.dchgCapAh.toFixed(4) : '',
            r.dchgEnergyWh !== null ? r.dchgEnergyWh.toFixed(4) : '',
            r.dchgTimeSec !== null ? (r.dchgTimeSec / 60).toFixed(2) : '',
            ret,
            r.chgEndTemp !== null ? r.chgEndTemp.toFixed(2) : '',
            r.chgMaxTemp !== null ? r.chgMaxTemp.toFixed(2) : '',
            r.dchgEndTemp !== null ? r.dchgEndTemp.toFixed(2) : '',
            r.dchgMaxTemp !== null ? r.dchgMaxTemp.toFixed(2) : '',
            r.rptChgCapAh !== null ? r.rptChgCapAh.toFixed(4) : '',
            r.rptDchgCapAh !== null ? r.rptDchgCapAh.toFixed(4) : '',
            r.dcirMohm !== null ? r.dcirMohm.toFixed(3) : '',
            r.dcirGrowthPct !== null ? r.dcirGrowthPct.toFixed(3) : ''
          ].join(','));
        }
      }

      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cycle-cleaned-export-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.showToast('정제된 사이클별 CSV 파일이 다운로드되었습니다.', 'success');
    },

    openTemplateModal() {
      this.renderTemplateList();
      this.dom.templateModal.classList.add('open');
    },

    renderTemplateList() {
      const list = TemplateMatcher.loadTemplates();
      const container = this.dom.templateList;
      container.innerHTML = '';

      if (!list.length) {
        container.innerHTML = `<div class="rpt-empty-box">저장된 패턴 템플릿이 없습니다.<br/>파일 분석 확인 팝업에서 [이 패턴 구조 저장]을 선택하면 등록됩니다.</div>`;
        return;
      }

      for (const tpl of list) {
        const card = document.createElement('div');
        card.className = 'template-card';

        const info = document.createElement('div');
        info.className = 'template-card-info';
        info.innerHTML = `
          <h4>${tpl.name}</h4>
          <div class="template-sig">${tpl.summary || TemplateMatcher.formatSignatureSummary(tpl.signature)}</div>
          <div class="template-date">저장일: ${new Date(tpl.createdAt).toLocaleString('ko-KR')}</div>
        `;

        const del = document.createElement('button');
        del.className = 'btn-sm';
        del.textContent = '삭제';
        del.addEventListener('click', () => {
          TemplateMatcher.deleteTemplate(tpl.id);
          this.renderTemplateList();
          this.showToast(`템플릿 '${tpl.name}'이 삭제되었습니다.`);
        });

        card.appendChild(info);
        card.appendChild(del);
        container.appendChild(card);
      }
    },

    exportTemplatesJson() {
      const jsonStr = TemplateMatcher.exportJsonString();
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cycle-pattern-templates-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.showToast('템플릿 JSON 파일이 내보내졌습니다.', 'success');
    },

    showToast(message, type = 'success') {
      const el = document.createElement('div');
      el.className = `toast ${type}`;
      el.textContent = message;
      this.dom.toastStack.appendChild(el);
      requestAnimationFrame(() => el.classList.add('show'));
      setTimeout(() => {
        el.classList.remove('show');
        setTimeout(() => el.remove(), 220);
      }, 3200);
    }
  };

  global.CycleDashboard = global.CycleDashboard || {};
  global.CycleDashboard.UiController = UiController;

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('DOMContentLoaded', () => {
      UiController.init();
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
