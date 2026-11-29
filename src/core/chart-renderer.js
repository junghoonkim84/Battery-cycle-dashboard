((global) => {
  'use strict';

  const RULES = global.CYCLE_RULES || {};
  const CHART_PRESETS = RULES.chartPresets || {};
  const DEFAULT_STYLE = CHART_PRESETS.DEFAULT_CHART_STYLE || {
    y1: { lineStyle: 'solid', lineWidth: 2.0, marker: 'none', markerSize: 3.5 },
    y2: { lineStyle: 'dashed', lineWidth: 1.6, marker: 'circle', markerSize: 3.5, colorMode: 'cell', customColor: '#BE123C' }
  };
  const DEFAULT_LEGEND = CHART_PRESETS.DEFAULT_LEGEND_CONFIG || {
    visible: true,
    position: 'inside-tr',
    fontSize: 11.5,
    showY2Prefix: true,
    customLabels: {}
  };
  const DEFAULT_TYPOGRAPHY = CHART_PRESETS.DEFAULT_TYPOGRAPHY || {
    axisTitleSize: 12.5,
    axisTickSize: 11.5
  };
  const { DataUtils, CycleAggregator } = global.CycleDashboard || {};

  function normalizeDisplayConfig(raw) {
    const src = raw || {};
    const y1Src = src.style?.y1 || {};
    const y2Src = src.style?.y2 || {};
    const legSrc = src.legend || {};
    const titlesSrc = src.axisTitles || {};
    const typoSrc = src.typography || {};
    return {
      axisTitlePreset: src.axisTitlePreset || CHART_PRESETS.defaultAxisTitlePreset || 'en_short',
      axisTitles: {
        x: typeof titlesSrc.x === 'string' ? titlesSrc.x : '',
        y1: typeof titlesSrc.y1 === 'string' ? titlesSrc.y1 : '',
        y2: typeof titlesSrc.y2 === 'string' ? titlesSrc.y2 : ''
      },
      style: {
        y1: { ...DEFAULT_STYLE.y1, ...y1Src },
        y2: { ...DEFAULT_STYLE.y2, ...y2Src }
      },
      legend: {
        ...DEFAULT_LEGEND,
        ...legSrc,
        customLabels: { ...(legSrc.customLabels || {}) }
      },
      typography: {
        ...DEFAULT_TYPOGRAPHY,
        ...typoSrc
      }
    };
  }

  class ChartRenderer {
    constructor(canvas, tooltipEl, onZoomChange) {
      this.canvas = canvas;
      this.tooltipEl = tooltipEl;
      this.onZoomChange = onZoomChange;
      this.state = {
        datasets: [],
        view: null,
        aspectRatio: CHART_PRESETS.defaultAspectRatio || '4:3',
        hoverPoint: null,
        dragStart: null,
        dragCurrent: null,
        zoomOverride: null,
        syncedXRange: null,
        eolConfig: { enabled: false, value: 80 },
        displayConfig: normalizeDisplayConfig(null),
        lastLayout: null,
        lastRenderedSeries: []
      };
      this._boundMouseUp = (e) => this._handleMouseUp(e);
      this._bindEvents();
    }

    _bindEvents() {
      this.canvas.addEventListener('mousemove', (e) => this._handleMouseMove(e));
      this.canvas.addEventListener('mouseleave', () => this._handleMouseLeave());
      this.canvas.addEventListener('mousedown', (e) => this._handleMouseDown(e));
      window.addEventListener('mouseup', this._boundMouseUp);
      this.canvas.addEventListener('dblclick', () => {
        if (this.state.zoomOverride || this.state.syncedXRange) {
          this.state.zoomOverride = null;
          if (this.onZoomChange) this.onZoomChange(null);
          this.render();
        }
      });
    }

    destroy() {
      window.removeEventListener('mouseup', this._boundMouseUp);
    }

    setData(datasets, view, aspectRatio, syncedXRange = null, eolConfig = null, displayConfig = null) {
      this.state.datasets = datasets;
      this.state.view = view;
      this.state.aspectRatio = aspectRatio || CHART_PRESETS.defaultAspectRatio || '4:3';
      this.state.syncedXRange = syncedXRange;
      this.state.eolConfig = eolConfig || { enabled: false, value: 80 };
      if (displayConfig !== null) {
        this.state.displayConfig = normalizeDisplayConfig(displayConfig);
      }
      this.render();
    }

    resetZoom() {
      this.state.zoomOverride = null;
      this.render();
    }

    static resolvePresetAxisLabels(view, presetKey = null) {
      const presets = CHART_PRESETS.AXIS_TITLE_PRESETS || {};
      const key = (presetKey && presets[presetKey])
        ? presetKey
        : (CHART_PRESETS.defaultAxisTitlePreset || 'en_short');
      const p = presets[key];
      const basisEn = view.y1Basis === 'charge' ? 'Charge' : 'Discharge';
      const basisKo = view.y1Basis === 'charge' ? '충전' : '방전';
      const unitKey = view.y1Unit === 'energy' ? 'energy' : 'capacity';

      if (p) {
        const xLabel = p.x?.[view.xAxis === 'curCycle' ? 'curCycle' : 'totalCycle'] || '';
        let y1Key = view.y1Metric;
        if (view.y1Metric === 'retention_init') y1Key = `retention_init_${unitKey}`;
        else if (view.y1Metric === 'retention_spec') y1Key = `retention_spec_${unitKey}`;
        const y1Tpl = p.y1?.[y1Key] || '';
        const y1Label = y1Tpl
          .replace(/\{basis\}/g, basisEn)
          .replace(/\{basisKo\}/g, basisKo);
        const y2Label = p.y2?.[view.y2Metric] || '';
        return { xLabel, y1Label, y2Label };
      }

      const xLabel = view.xAxis === 'curCycle' ? 'Cycle (CurCycle)' : 'Cycle Number (TotalCycle)';
      const unitEn = unitKey === 'energy' ? 'Energy' : 'Capacity';
      let y1Label = '';
      if (view.y1Metric === 'retention_init') y1Label = `${basisEn} ${unitEn} Retention vs Initial (%)`;
      else if (view.y1Metric === 'retention_spec') y1Label = `${basisEn} ${unitEn} Retention vs Spec. (%)`;
      else if (view.y1Metric === 'energy') y1Label = `${basisEn} Energy (Wh)`;
      else y1Label = `${basisEn} Capacity (Ah)`;
      const y2Map = CHART_PRESETS.y2AxisLabels || {};
      return { xLabel, y1Label, y2Label: y2Map[view.y2Metric] || '' };
    }

    getAxisLabels(view, displayConfig = null) {
      const cfg = displayConfig || this.state.displayConfig;
      const presetLabels = ChartRenderer.resolvePresetAxisLabels(view, cfg?.axisTitlePreset);
      const custom = cfg?.axisTitles || {};
      return {
        xLabel: (custom.x && custom.x.trim()) ? custom.x.trim() : presetLabels.xLabel,
        y1Label: (custom.y1 && custom.y1.trim()) ? custom.y1.trim() : presetLabels.y1Label,
        y2Label: (custom.y2 && custom.y2.trim()) ? custom.y2.trim() : presetLabels.y2Label
      };
    }

    _getLineDash(lineStyle) {
      if (lineStyle === 'none') return null;
      if (lineStyle === 'dashed') return [6, 4];
      if (lineStyle === 'dotted') return [2, 3];
      return [];
    }

    _drawMarker(ctx, shape, x, y, size, fillColor, strokeColor = '#FFFFFF', strokeWidth = 1.2) {
      if (!shape || shape === 'none') return;
      const r = Math.max(1.5, Number(size) || 3.5);
      ctx.beginPath();
      if (shape === 'square') {
        ctx.rect(x - r, y - r, r * 2, r * 2);
      } else if (shape === 'diamond') {
        const dr = r * 1.18;
        ctx.moveTo(x, y - dr);
        ctx.lineTo(x + dr, y);
        ctx.lineTo(x, y + dr);
        ctx.lineTo(x - dr, y);
        ctx.closePath();
      } else {
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.fillStyle = fillColor;
      ctx.fill();
      if (strokeColor && strokeWidth > 0) {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = strokeWidth;
        ctx.stroke();
      }
    }

    _drawLegendSwatch(ctx, it, x, cy) {
      ctx.save();
      ctx.strokeStyle = it.color;
      ctx.fillStyle = it.color;
      if (it.kind === 'rpt') {
        this._drawMarker(ctx, 'diamond', x + 8, cy, 4, '#FFFFFF', it.color, 1.8);
        ctx.restore();
        return;
      }

      const dash = this._getLineDash(it.lineStyle || (it.kind === 'y2' ? 'dashed' : 'solid'));
      if (dash !== null) {
        ctx.lineWidth = Math.min(2.6, Math.max(1.2, Number(it.lineWidth) || 2));
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(x, cy);
        ctx.lineTo(x + 16, cy);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (it.marker && it.marker !== 'none') {
        const mSize = Math.min(4.2, Math.max(2.2, (Number(it.markerSize) || 3.5) * 0.85));
        this._drawMarker(ctx, it.marker, x + 8, cy, mSize, it.color, '#FFFFFF', 0.9);
      }
      ctx.restore();
    }

    computeAutoXBounds(xMax, viewXMin, viewXMax) {
      const autoMin = 0;
      const safeMax = (Number.isFinite(xMax) && xMax > 0) ? xMax : 100;
      const autoMax = Math.max(100, Math.ceil(safeMax / 100) * 100);
      const min = (viewXMin !== null && viewXMin !== undefined) ? viewXMin : autoMin;
      let max = (viewXMax !== null && viewXMax !== undefined) ? viewXMax : autoMax;
      if (min >= max) max = min + 100;
      const ticks = DataUtils.niceScale(min, max, 6).ticks.filter(t => t >= min - 1e-9 && t <= max + 1e-9);
      return { min, max, ticks };
    }

    computeAutoY1Bounds(y1Max, view) {
      const autoMin = 0;
      const safeMax = (Number.isFinite(y1Max) && y1Max > 0) ? y1Max : 100;
      const rawTop = safeMax * 1.10;
      const isRetention = view?.y1Metric === 'retention_init' || view?.y1Metric === 'retention_spec';
      const snap = isRetention
        ? (rawTop > 150 ? 10 : 5)
        : (rawTop < 25 ? 0.5 : (rawTop < 50 ? 1 : (rawTop < 150 ? 5 : 10)));
      const autoMax = Number((Math.ceil(rawTop / snap - 1e-9) * snap).toFixed(6));

      const min = (view?.y1Min !== null && view?.y1Min !== undefined) ? view.y1Min : autoMin;
      let max = (view?.y1Max !== null && view?.y1Max !== undefined) ? view.y1Max : autoMax;
      if (min >= max) max = min + snap;
      const ticks = DataUtils.niceScale(min, max, 6).ticks.filter(t => t >= min - 1e-9 && t <= max + 1e-9);
      return { min, max, ticks };
    }

    computeAutoY2Bounds(y2Min, y2Max, view) {
      const dMin = Number.isFinite(y2Min) ? y2Min : 0;
      const dMax = Number.isFinite(y2Max) ? y2Max : 10;
      const span = Math.max(dMax - dMin, Math.abs(dMax) * 0.1, 1);

      const hasMin = view?.y2Min !== null && view?.y2Min !== undefined;
      const hasMax = view?.y2Max !== null && view?.y2Max !== undefined;

      if (hasMin && hasMax) {
        let min = view.y2Min;
        let max = view.y2Max;
        if (min >= max) max = min + 1;
        const ticks = DataUtils.niceScale(min, max, 6).ticks.filter(t => t >= min - 1e-9 && t <= max + 1e-9);
        return { min, max, ticks };
      }

      let autoMin;
      if (hasMin) {
        autoMin = view.y2Min;
      } else {
        const minCandidate = dMin >= 0 ? Math.max(0, dMin - span * 0.25) : (dMin - span * 0.25);
        const baseScale = DataUtils.niceScale(minCandidate, dMax, 5);
        autoMin = dMin >= 0 ? Math.max(0, baseScale.min) : baseScale.min;
      }

      let autoMax;
      if (hasMax) {
        autoMax = view.y2Max;
      } else {
        const neededSpan = Math.max(2 * (dMax - autoMin), span * 2, 1e-3);
        const targetTop = autoMin + neededSpan;
        const topScale = DataUtils.niceScale(autoMin, targetTop, 6);
        autoMax = topScale.max;
      }

      if (autoMin >= autoMax) autoMax = autoMin + 1;
      const ticks = DataUtils.niceScale(autoMin, autoMax, 6).ticks.filter(t => t >= autoMin - 1e-9 && t <= autoMax + 1e-9);
      return { min: autoMin, max: autoMax, ticks };
    }

    _layoutTopLegendRows(ctx, legendItems, maxRowW, legendFontSize) {
      const rowStep = Math.max(17, legendFontSize + 6);
      if (!legendItems.length) return { rows: [], rowStep };
      ctx.save();
      ctx.font = `${legendFontSize}px "Roboto Condensed", "Noto Sans KR", "Malgun Gothic", sans-serif`;
      const limitW = Math.max(120, maxRowW);
      const rows = [];
      let curRow = [];
      let curW = 0;

      for (const it of legendItems) {
        const itemW = 24 + ctx.measureText(it.label).width + 12;
        if (curRow.length > 0 && (curW - 12 + itemW) > limitW) {
          rows.push(curRow);
          curRow = [{ item: it, width: itemW }];
          curW = itemW;
        } else {
          curRow.push({ item: it, width: itemW });
          curW += itemW;
        }
      }
      if (curRow.length) rows.push(curRow);
      ctx.restore();
      return { rows, rowStep };
    }

    computePlotBox(totalW, totalH, aspectRatio, hasY2, legendRows, legendConfig = null, typography = null) {
      const compact = totalW < 520 || totalH < 340;
      const outerPadX = compact ? 10 : 18;
      const outerPadY = compact ? 8 : 14;
      const titleExtra = Math.max(0, ((typography?.axisTitleSize || 12.5) - 12.5) * 1.4);
      const tickExtra = Math.max(0, ((typography?.axisTickSize || 11.5) - 11.5) * 1.2);
      const padLeft = Math.ceil((compact ? 58 : 70) + outerPadX + titleExtra + tickExtra);
      const padRight = Math.ceil((hasY2 ? ((compact ? 58 : 70) + titleExtra + tickExtra) : 20) + outerPadX);
      const isTopLegend = !legendConfig || (legendConfig.visible !== false && (!legendConfig.position || legendConfig.position === 'top'));
      const legendFontSize = Math.min(14, Math.max(9, Number(legendConfig?.fontSize) || 11.5));
      const rowStep = Math.max(17, legendFontSize + 6);
      const topLegendSpace = (isTopLegend && legendRows > 0)
        ? (18 + Math.max(0, legendRows - 1) * rowStep + Math.ceil(legendFontSize * 0.6))
        : 0;
      const padTop = (isTopLegend && legendRows > 0) ? (topLegendSpace + outerPadY) : ((compact ? 14 : 18) + outerPadY);
      const padBottom = Math.ceil((compact ? 44 : 52) + outerPadY + titleExtra + tickExtra);

      const availW = Math.max(100, totalW - padLeft - padRight);
      const availH = Math.max(100, totalH - padTop - padBottom);

      let plotW = availW;
      let plotH = availH;

      const ratioMap = CHART_PRESETS.aspectRatioMap || { '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9 };
      const target = ratioMap[aspectRatio];
      if (target) {
        if (availW / availH > target) {
          plotH = availH;
          plotW = Math.floor(plotH * target);
        } else {
          plotW = availW;
          plotH = Math.floor(plotW / target);
        }
      }

      const usedW = padLeft + plotW + padRight;
      const usedH = padTop + plotH + padBottom;
      const offsetX = Math.floor((totalW - usedW) / 2);
      const offsetY = Math.floor((totalH - usedH) / 2);

      return {
        x: offsetX + padLeft,
        y: offsetY + padTop,
        w: plotW,
        h: plotH,
        compact
      };
    }

    render(exportScale = null) {
      const datasets = this.state.datasets;
      const view = this.state.view;
      if (!view) return null;

      const isExport = exportScale !== null;
      const dpr = isExport ? exportScale : (window.devicePixelRatio || 1);
      const targetCanvas = isExport ? document.createElement('canvas') : this.canvas;
      const wrap = this.canvas.parentElement;

      if (!datasets.length) {
        const emptyW = isExport ? 560 : Math.max(220, wrap.clientWidth);
        const emptyH = isExport ? 420 : Math.max(180, wrap.clientHeight);
        if (!isExport) {
          this.canvas.style.width = `${emptyW}px`;
          this.canvas.style.height = `${emptyH}px`;
        }
        targetCanvas.width = Math.round(emptyW * dpr);
        targetCanvas.height = Math.round(emptyH * dpr);
        const emptyCtx = targetCanvas.getContext('2d');
        emptyCtx.save();
        emptyCtx.scale(dpr, dpr);
        emptyCtx.fillStyle = '#FFFFFF';
        emptyCtx.fillRect(0, 0, emptyW, emptyH);
        emptyCtx.restore();
        return isExport ? targetCanvas : null;
      }

      const renderedSeries = datasets.map(ds => ({
        dataset: ds,
        ...CycleAggregator.buildSeries(ds, view)
      }));

      const hasY2 = view.y2Metric !== 'none' && renderedSeries.some(s => s.y2Points.length > 0);
      const hasRptMarkers = view.showRptOverlay && renderedSeries.some(s => s.y1RptPoints.length > 0);

      const dispCfg = this.state.displayConfig || normalizeDisplayConfig(null);
      const y1Style = dispCfg.style.y1;
      const y2Style = dispCfg.style.y2;
      const legendCfg = dispCfg.legend;
      const typoCfg = dispCfg.typography || DEFAULT_TYPOGRAPHY;
      const legendFontSize = Math.min(14, Math.max(9, Number(legendCfg.fontSize) || 11.5));
      const axisTitleSize = Math.min(18, Math.max(9, Number(typoCfg.axisTitleSize) || 12.5));
      const axisTickSize = Math.min(16, Math.max(8, Number(typoCfg.axisTickSize) || 11.5));
      const customLegendLabels = legendCfg.customLabels || {};
      const { xLabel, y1Label, y2Label } = this.getAxisLabels(view, dispCfg);
      const y2CustomAxisColor = (y2Style.colorMode === 'custom' && y2Style.customColor) ? y2Style.customColor : null;

      const legendItems = [];
      for (const s of renderedSeries) {
        const customName = typeof customLegendLabels[s.dataset.id] === 'string'
          ? customLegendLabels[s.dataset.id].trim()
          : '';
        legendItems.push({
          label: customName || s.dataset.displayName,
          color: s.dataset.color,
          kind: 'y1',
          lineStyle: y1Style.lineStyle,
          lineWidth: y1Style.lineWidth,
          marker: y1Style.marker,
          markerSize: y1Style.markerSize
        });
      }
      if (hasRptMarkers) {
        const customRpt = typeof customLegendLabels.__rpt === 'string' ? customLegendLabels.__rpt.trim() : '';
        legendItems.push({ label: customRpt || 'RPT Ref.', color: '#334155', kind: 'rpt' });
      }
      if (hasY2) {
        const y2LegBase = y2Label || ChartRenderer.resolvePresetAxisLabels(view, dispCfg.axisTitlePreset).y2Label || 'Y2';
        const autoY2Legend = `${legendCfg.showY2Prefix !== false ? 'Y2: ' : ''}${y2LegBase}`;
        const customY2 = typeof customLegendLabels.__y2 === 'string' ? customLegendLabels.__y2.trim() : '';
        legendItems.push({
          label: customY2 || autoY2Legend,
          color: y2CustomAxisColor || '#475569',
          kind: 'y2',
          lineStyle: y2Style.lineStyle,
          lineWidth: y2Style.lineWidth,
          marker: y2Style.marker,
          markerSize: y2Style.markerSize
        });
      }

      const isTopLegend = legendCfg.visible !== false && (!legendCfg.position || legendCfg.position === 'top');
      const measureCtx = targetCanvas.getContext('2d');
      let cssW, cssH, plot, topLegendLayout = { rows: [], rowStep: Math.max(17, legendFontSize + 6) };

      if (isExport) {
        const exportSizes = CHART_PRESETS.EXPORT_PLOT_SIZES || {
          '4:3': { w: 520, h: 390 },
          '1:1': { w: 440, h: 440 },
          '16:9': { w: 576, h: 324 },
          free: { w: 520, h: 390 }
        };
        const canon = exportSizes[this.state.aspectRatio] || exportSizes['4:3'] || { w: 520, h: 390 };
        const plotW = canon.w;
        const plotH = canon.h;
        const padLeft = 50 + Math.round(axisTickSize * 0.7) + Math.ceil(axisTitleSize * 0.65);
        const padRight = hasY2 ? (52 + Math.round(axisTickSize * 0.7) + Math.ceil(axisTitleSize * 0.65)) : 18;
        const padBottom = 29 + Math.round(axisTickSize * 0.65) + Math.ceil(axisTitleSize);

        let padTop = 14 + Math.ceil(axisTickSize * 0.4);
        if (isTopLegend && legendItems.length) {
          topLegendLayout = this._layoutTopLegendRows(measureCtx, legendItems, plotW + padLeft * 0.4, legendFontSize);
          const rowCount = Math.max(1, topLegendLayout.rows.length);
          padTop = 20 + (rowCount - 1) * topLegendLayout.rowStep + Math.ceil(legendFontSize * 0.6);
        }

        cssW = padLeft + plotW + padRight;
        cssH = padTop + plotH + padBottom;
        plot = { x: padLeft, y: padTop, w: plotW, h: plotH, compact: false };
      } else {
        cssW = Math.max(220, wrap.clientWidth);
        cssH = Math.max(180, wrap.clientHeight);
        if (isTopLegend && legendItems.length) {
          const preBox = this.computePlotBox(cssW, cssH, this.state.aspectRatio, hasY2, 1, legendCfg, { axisTitleSize, axisTickSize });
          topLegendLayout = this._layoutTopLegendRows(measureCtx, legendItems, Math.max(preBox.w, cssW - 60), legendFontSize);
        }
        const legendRows = isTopLegend ? Math.max(1, topLegendLayout.rows.length) : 0;
        plot = this.computePlotBox(cssW, cssH, this.state.aspectRatio, hasY2, legendRows, legendCfg, { axisTitleSize, axisTickSize });
        if (isTopLegend && legendItems.length) {
          topLegendLayout = this._layoutTopLegendRows(measureCtx, legendItems, Math.max(plot.w + 40, cssW - 40), legendFontSize);
        }
        this.canvas.style.width = `${cssW}px`;
        this.canvas.style.height = `${cssH}px`;
      }

      targetCanvas.width = Math.round(cssW * dpr);
      targetCanvas.height = Math.round(cssH * dpr);

      const ctx = targetCanvas.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, cssW, cssH);

      let xMin = Infinity, xMax = -Infinity;
      let y1Min = Infinity, y1Max = -Infinity;
      let y2Min = Infinity, y2Max = -Infinity;

      for (const s of renderedSeries) {
        for (const pt of s.y1MainPoints) {
          if (pt.x < xMin) xMin = pt.x;
          if (pt.x > xMax) xMax = pt.x;
          if (pt.y < y1Min) y1Min = pt.y;
          if (pt.y > y1Max) y1Max = pt.y;
        }
        for (const pt of s.y1RptPoints) {
          if (pt.x < xMin) xMin = pt.x;
          if (pt.x > xMax) xMax = pt.x;
          if (pt.y < y1Min) y1Min = pt.y;
          if (pt.y > y1Max) y1Max = pt.y;
        }
        for (const pt of s.y2Points) {
          if (pt.x < xMin) xMin = pt.x;
          if (pt.x > xMax) xMax = pt.x;
          if (pt.y < y2Min) y2Min = pt.y;
          if (pt.y > y2Max) y2Max = pt.y;
        }
      }

      if (!Number.isFinite(xMin)) { xMin = 0; xMax = 100; }
      if (!Number.isFinite(y1Min)) { y1Min = 0; y1Max = 100; }
      if (!Number.isFinite(y2Min)) { y2Min = 0; y2Max = 10; }

      const zoom = this.state.zoomOverride;
      const syncedX = this.state.syncedXRange;

      let xBounds;
      if (zoom) {
        xBounds = DataUtils.niceScale(zoom.xMin, zoom.xMax, 6);
      } else if (syncedX) {
        xBounds = DataUtils.niceScale(syncedX[0], syncedX[1], 6);
      } else {
        xBounds = this.computeAutoXBounds(xMax, view.xMin, view.xMax);
      }

      let y1Bounds;
      if (zoom) {
        y1Bounds = DataUtils.niceScale(zoom.y1Min, zoom.y1Max, 6);
      } else {
        y1Bounds = this.computeAutoY1Bounds(y1Max, view);
      }

      const y2Bounds = this.computeAutoY2Bounds(y2Min, y2Max, view);

      const mapX = (x) => plot.x + ((x - xBounds.min) / Math.max(1e-9, xBounds.max - xBounds.min)) * plot.w;
      const mapY1 = (y) => plot.y + plot.h - ((y - y1Bounds.min) / Math.max(1e-9, y1Bounds.max - y1Bounds.min)) * plot.h;
      const mapY2 = (y) => plot.y + plot.h - ((y - y2Bounds.min) / Math.max(1e-9, y2Bounds.max - y2Bounds.min)) * plot.h;

      // Subtle Gridlines
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      for (const tick of y1Bounds.ticks) {
        if (tick < y1Bounds.min - 1e-9 || tick > y1Bounds.max + 1e-9) continue;
        const py = Math.round(mapY1(tick)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(plot.x, py);
        ctx.lineTo(plot.x + plot.w, py);
        ctx.stroke();
      }
      for (const tick of xBounds.ticks) {
        if (tick < xBounds.min - 1e-9 || tick > xBounds.max + 1e-9) continue;
        const px = Math.round(mapX(tick)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(px, plot.y);
        ctx.lineTo(px, plot.y + plot.h);
        ctx.stroke();
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(plot.x, plot.y, plot.w, plot.h);
      ctx.clip();

      // 1) Y1 Lines & Optional Markers
      const y1Dash = this._getLineDash(y1Style.lineStyle);
      const y1Width = Math.min(3.5, Math.max(0.8, Number(y1Style.lineWidth) || 2.0));
      for (const s of renderedSeries) {
        const pts = s.y1MainPoints;
        if (!pts.length) continue;
        if (y1Dash !== null) {
          ctx.strokeStyle = s.dataset.color;
          ctx.lineWidth = y1Width;
          ctx.setLineDash(y1Dash);
          ctx.beginPath();
          pts.forEach((p, idx) => {
            const px = mapX(p.x);
            const py = mapY1(p.y);
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (y1Style.marker && y1Style.marker !== 'none') {
          for (const p of pts) {
            this._drawMarker(ctx, y1Style.marker, mapX(p.x), mapY1(p.y), y1Style.markerSize, s.dataset.color, '#FFFFFF', 1.1);
          }
        }
      }

      // 2) RPT Markers
      if (view.showRptOverlay) {
        for (const s of renderedSeries) {
          const pts = s.y1RptPoints;
          if (!pts.length) continue;
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = s.dataset.color;
          ctx.lineWidth = 2.0;
          for (const p of pts) {
            const px = mapX(p.x);
            const py = mapY1(p.y);
            ctx.beginPath();
            ctx.moveTo(px, py - 5);
            ctx.lineTo(px + 5, py);
            ctx.lineTo(px, py + 5);
            ctx.lineTo(px - 5, py);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        }
      }

      // 3) Y2 Lines & Optional Markers
      if (hasY2) {
        const y2Dash = this._getLineDash(y2Style.lineStyle);
        const y2Width = Math.min(3.5, Math.max(0.8, Number(y2Style.lineWidth) || 1.6));
        for (const s of renderedSeries) {
          const pts = s.y2Points;
          if (!pts.length) continue;
          const y2Color = y2CustomAxisColor || s.dataset.color;
          if (y2Dash !== null) {
            ctx.strokeStyle = y2Color;
            ctx.lineWidth = y2Width;
            ctx.setLineDash(y2Dash);
            ctx.beginPath();
            pts.forEach((p, idx) => {
              const px = mapX(p.x);
              const py = mapY2(p.y);
              if (idx === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.stroke();
            ctx.setLineDash([]);
          }

          if (y2Style.marker && y2Style.marker !== 'none') {
            for (const p of pts) {
              this._drawMarker(ctx, y2Style.marker, mapX(p.x), mapY2(p.y), y2Style.markerSize, y2Color, '#FFFFFF', 1.2);
            }
          }
        }
      }

      // 4) Optional EoL Horizontal Reference Line (Retention %)
      const eol = this.state.eolConfig;
      if (eol && eol.enabled && Number.isFinite(eol.value) &&
          (view.y1Metric === 'retention_init' || view.y1Metric === 'retention_spec') &&
          eol.value >= y1Bounds.min && eol.value <= y1Bounds.max) {
        const py = mapY1(eol.value);
        ctx.save();
        ctx.strokeStyle = '#BE123C';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(plot.x, py);
        ctx.lineTo(plot.x + plot.w, py);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#BE123C';
        ctx.font = `bold ${plot.compact ? 10 : 11}px "Roboto Condensed", "Noto Sans KR", sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`EoL ${eol.value}%`, plot.x + plot.w - 6, py - 3);
        ctx.restore();
      }

      ctx.restore();

      // Frame
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(Math.round(plot.x) + 0.5, Math.round(plot.y) + 0.5, plot.w, plot.h);

      const effTickSize = plot.compact ? Math.max(8, axisTickSize - 1) : axisTickSize;
      const effTitleSize = plot.compact ? Math.max(9, axisTitleSize - 1) : axisTitleSize;
      const numFont = `${effTickSize}px "Roboto Condensed", "Noto Sans KR", "Malgun Gothic", sans-serif`;
      const titleFont = `bold ${effTitleSize}px "Roboto Condensed", "Noto Sans KR", "Malgun Gothic", sans-serif`;
      ctx.fillStyle = '#334155';
      ctx.font = numFont;

      // X ticks
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const tick of xBounds.ticks) {
        if (tick < xBounds.min - 1e-9 || tick > xBounds.max + 1e-9) continue;
        const px = mapX(tick);
        ctx.beginPath();
        ctx.moveTo(px, plot.y + plot.h);
        ctx.lineTo(px, plot.y + plot.h + 4);
        ctx.strokeStyle = '#334155';
        ctx.stroke();
        ctx.fillText(String(Math.round(tick * 100) / 100), px, plot.y + plot.h + 6);
      }

      // Y1 ticks
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const y1Dec = (y1Bounds.max - y1Bounds.min) < 5 ? 2 : 1;
      for (const tick of y1Bounds.ticks) {
        if (tick < y1Bounds.min - 1e-9 || tick > y1Bounds.max + 1e-9) continue;
        const py = mapY1(tick);
        ctx.beginPath();
        ctx.moveTo(plot.x - 4, py);
        ctx.lineTo(plot.x, py);
        ctx.strokeStyle = '#334155';
        ctx.stroke();
        ctx.fillText(tick.toFixed(y1Dec).replace(/\.0$/, ''), plot.x - 7, py);
      }

      // Y2 ticks
      if (hasY2) {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = y2CustomAxisColor || '#334155';
        const y2Dec = (y2Bounds.max - y2Bounds.min) < 5 ? 2 : 1;
        for (const tick of y2Bounds.ticks) {
          if (tick < y2Bounds.min - 1e-9 || tick > y2Bounds.max + 1e-9) continue;
          const py = mapY2(tick);
          ctx.beginPath();
          ctx.moveTo(plot.x + plot.w, py);
          ctx.lineTo(plot.x + plot.w + 4, py);
          ctx.strokeStyle = y2CustomAxisColor || '#334155';
          ctx.stroke();
          ctx.fillText(tick.toFixed(y2Dec).replace(/\.0$/, ''), plot.x + plot.w + 7, py);
        }
      }

      // Axis Titles
      ctx.fillStyle = '#0F172A';
      ctx.font = titleFont;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(xLabel, plot.x + plot.w / 2, plot.y + plot.h + (plot.compact ? 16 : 19) + Math.round(effTickSize * 0.65));

      ctx.save();
      ctx.translate(plot.x - ((plot.compact ? 36 : 42) + Math.round(effTickSize * 0.7)), plot.y + plot.h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(y1Label, 0, 0);
      ctx.restore();

      if (hasY2) {
        ctx.save();
        ctx.fillStyle = y2CustomAxisColor || '#0F172A';
        ctx.translate(plot.x + plot.w + ((plot.compact ? 38 : 44) + Math.round(effTickSize * 0.7)), plot.y + plot.h / 2);
        ctx.rotate(Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(y2Label, 0, 0);
        ctx.restore();
      }

      // Legend (Top external or Inside-plot boxed)
      if (legendCfg.visible !== false && legendItems.length) {
        ctx.font = `${legendFontSize}px "Roboto Condensed", "Noto Sans KR", "Malgun Gothic", sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';

        if (!legendCfg.position || legendCfg.position === 'top') {
          const rows = topLegendLayout.rows;
          const rowStep = topLegendLayout.rowStep;
          for (let row = 0; row < rows.length; row++) {
            const slice = rows[row];
            const rowW = slice.reduce((a, entry) => a + entry.width, 0) - 12;
            let curX = Math.max(8, plot.x + (plot.w - rowW) / 2);
            const curY = plot.y - 12 - (rows.length - 1 - row) * rowStep;

            slice.forEach((entry) => {
              const it = entry.item;
              this._drawLegendSwatch(ctx, it, curX, curY);
              ctx.fillStyle = '#0F172A';
              ctx.fillText(it.label, curX + 21, curY);
              curX += entry.width;
            });
          }
        } else {
          const padX = 10;
          const padY = 7;
          const rowH = Math.max(16, legendFontSize + 5);
          const maxLabelW = legendItems.reduce((m, it) => Math.max(m, ctx.measureText(it.label).width), 0);
          const boxW = Math.min(plot.w - 16, Math.ceil(21 + maxLabelW + padX * 2));
          const boxH = Math.min(plot.h - 16, padY * 2 + legendItems.length * rowH);
          const inset = 10;
          const isRight = legendCfg.position === 'inside-tr' || legendCfg.position === 'inside-br';
          const isBottom = legendCfg.position === 'inside-br' || legendCfg.position === 'inside-bl';
          const bx = isRight ? (plot.x + plot.w - boxW - inset) : (plot.x + inset);
          const by = isBottom ? (plot.y + plot.h - boxH - inset) : (plot.y + inset);

          ctx.save();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.strokeStyle = '#CBD5E1';
          ctx.lineWidth = 1;
          ctx.fillRect(bx, by, boxW, boxH);
          ctx.strokeRect(bx + 0.5, by + 0.5, boxW, boxH);
          ctx.beginPath();
          ctx.rect(bx + 1, by + 1, Math.max(0, boxW - 2), Math.max(0, boxH - 2));
          ctx.clip();

          legendItems.forEach((it, idx) => {
            const cy = by + padY + rowH * idx + rowH / 2;
            this._drawLegendSwatch(ctx, it, bx + padX, cy);
            ctx.fillStyle = '#0F172A';
            ctx.fillText(it.label, bx + padX + 21, cy);
          });
          ctx.restore();
        }
      }

      if (!isExport) {
        if (this.state.hoverPoint) {
          const hx = mapX(this.state.hoverPoint.x);
          ctx.save();
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(hx, plot.y);
          ctx.lineTo(hx, plot.y + plot.h);
          ctx.stroke();
          ctx.restore();
        }

        if (this.state.dragStart && this.state.dragCurrent) {
          const x1 = Math.max(plot.x, Math.min(plot.x + plot.w, this.state.dragStart.x));
          const x2 = Math.max(plot.x, Math.min(plot.x + plot.w, this.state.dragCurrent.x));
          const y1 = Math.max(plot.y, Math.min(plot.y + plot.h, this.state.dragStart.y));
          const y2 = Math.max(plot.y, Math.min(plot.y + plot.h, this.state.dragCurrent.y));
          ctx.fillStyle = 'rgba(30, 58, 95, 0.12)';
          ctx.strokeStyle = '#1E3A5F';
          ctx.lineWidth = 1;
          ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
          ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        }

        this.state.lastLayout = { plot, xBounds, y1Bounds, y2Bounds, mapX, mapY1, mapY2, hasY2 };
        this.state.lastRenderedSeries = renderedSeries;
        const hintEl = this.canvas.parentElement?.querySelector('.chart-hint-bar');
        if (hintEl) {
          hintEl.style.display = plot.compact ? 'none' : '';
        }
      }

      ctx.restore();
      return isExport ? targetCanvas : null;
    }

    _getCanvasPos(e) {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    _handleMouseDown(e) {
      if (e.button !== 0 || !this.state.lastLayout) return;
      const pos = this._getCanvasPos(e);
      const { plot } = this.state.lastLayout;
      if (pos.x >= plot.x && pos.x <= plot.x + plot.w && pos.y >= plot.y && pos.y <= plot.y + plot.h) {
        this.state.dragStart = pos;
        this.state.dragCurrent = pos;
      }
    }

    _handleMouseUp(e) {
      if (!this.state.dragStart || !this.state.lastLayout) return;
      const pos = this._getCanvasPos(e);
      const { plot, xBounds, y1Bounds } = this.state.lastLayout;
      const dx = Math.abs(pos.x - this.state.dragStart.x);
      const dy = Math.abs(pos.y - this.state.dragStart.y);

      if (dx > 14 && dy > 14) {
        const px1 = Math.max(plot.x, Math.min(pos.x, this.state.dragStart.x));
        const px2 = Math.min(plot.x + plot.w, Math.max(pos.x, this.state.dragStart.x));
        const py1 = Math.max(plot.y, Math.min(pos.y, this.state.dragStart.y));
        const py2 = Math.min(plot.y + plot.h, Math.max(pos.y, this.state.dragStart.y));

        const newXMin = xBounds.min + ((px1 - plot.x) / plot.w) * (xBounds.max - xBounds.min);
        const newXMax = xBounds.min + ((px2 - plot.x) / plot.w) * (xBounds.max - xBounds.min);
        const newY1Max = y1Bounds.max - ((py1 - plot.y) / plot.h) * (y1Bounds.max - y1Bounds.min);
        const newY1Min = y1Bounds.max - ((py2 - plot.y) / plot.h) * (y1Bounds.max - y1Bounds.min);

        this.state.zoomOverride = { xMin: newXMin, xMax: newXMax, y1Min: newY1Min, y1Max: newY1Max };
        if (this.onZoomChange) this.onZoomChange([newXMin, newXMax]);
      }

      this.state.dragStart = null;
      this.state.dragCurrent = null;
      this.render();
    }

    _handleMouseMove(e) {
      const layout = this.state.lastLayout;
      if (!layout || !this.state.lastRenderedSeries.length) return;
      const pos = this._getCanvasPos(e);

      if (this.state.dragStart) {
        this.state.dragCurrent = pos;
        this.tooltipEl.style.display = 'none';
        this.render();
        return;
      }

      const { plot, xBounds, mapX } = layout;
      if (pos.x < plot.x || pos.x > plot.x + plot.w || pos.y < plot.y || pos.y > plot.y + plot.h) {
        this._handleMouseLeave();
        return;
      }

      const targetX = xBounds.min + ((pos.x - plot.x) / plot.w) * (xBounds.max - xBounds.min);
      let nearestX = null;
      let bestDist = Infinity;

      for (const s of this.state.lastRenderedSeries) {
        for (const pt of [...s.y1MainPoints, ...s.y1RptPoints, ...s.y2Points]) {
          const d = Math.abs(pt.x - targetX);
          if (d < bestDist) {
            bestDist = d;
            nearestX = pt.x;
          }
        }
      }

      if (nearestX === null || Math.abs(mapX(nearestX) - pos.x) > 28) {
        this._handleMouseLeave();
        return;
      }

      this.state.hoverPoint = { x: nearestX };
      this.render();
      this._renderTooltip(e.clientX, e.clientY, nearestX);
    }

    _handleMouseLeave() {
      if (this.state.hoverPoint) {
        this.state.hoverPoint = null;
        this.render();
      }
      this.tooltipEl.style.display = 'none';
    }

    _renderTooltip(clientX, clientY, cycleX) {
      const view = this.state.view;
      const rowsHtml = [];
      const dispCfg = this.state.displayConfig || normalizeDisplayConfig(null);
      const { y2Label } = this.getAxisLabels(view, dispCfg);
      const y2CustomColor = (dispCfg.style?.y2?.colorMode === 'custom' && dispCfg.style?.y2?.customColor)
        ? dispCfg.style.y2.customColor
        : null;
      const y1Unit = view.y1Metric.startsWith('retention') ? '%' : (view.y1Metric === 'energy' ? 'Wh' : 'Ah');

      for (const s of this.state.lastRenderedSeries) {
        const pMain = s.y1MainPoints.find(p => p.x === cycleX);
        const pRpt = s.y1RptPoints.find(p => p.x === cycleX);
        const pY2 = s.y2Points.find(p => p.x === cycleX);
        if (!pMain && !pRpt && !pY2) continue;

        if (pMain) {
          rowsHtml.push(`
            <div class="tt-row">
              <span class="tt-label"><span class="tt-dot" style="background:${s.dataset.color}"></span>${s.dataset.displayName}</span>
              <span class="tt-val">${pMain.y.toFixed(view.y1Metric === 'capacity' || view.y1Metric === 'energy' ? 3 : 2)} ${y1Unit}</span>
            </div>
          `);
        }
        if (pRpt) {
          rowsHtml.push(`
            <div class="tt-row">
              <span class="tt-label"><span class="tt-dot" style="background:${s.dataset.color}"></span>${s.dataset.displayName} (RPT)</span>
              <span class="tt-val">${pRpt.y.toFixed(2)} ${y1Unit}</span>
            </div>
          `);
        }
        if (pY2) {
          rowsHtml.push(`
            <div class="tt-row">
              <span class="tt-label"><span class="tt-dot" style="background:${y2CustomColor || s.dataset.color}"></span>${y2Label || 'Y2'}</span>
              <span class="tt-val">${pY2.y.toFixed(2)}</span>
            </div>
          `);
        }
      }

      if (!rowsHtml.length) {
        this.tooltipEl.style.display = 'none';
        return;
      }

      this.tooltipEl.innerHTML = `<div class="tt-title">Cycle ${cycleX}</div>${rowsHtml.join('')}`;
      this.tooltipEl.style.display = 'block';

      const tipW = this.tooltipEl.offsetWidth;
      const tipH = this.tooltipEl.offsetHeight;
      const left = (clientX + 16 + tipW > window.innerWidth) ? clientX - tipW - 14 : clientX + 16;
      const top = (clientY + 14 + tipH > window.innerHeight) ? clientY - tipH - 12 : clientY + 14;
      this.tooltipEl.style.left = `${Math.max(6, left)}px`;
      this.tooltipEl.style.top = `${Math.max(6, top)}px`;
    }

    async copyHighResPng(chartTitle, onToast) {
      const offscreen = this.render(3);
      if (!offscreen) return;

      const blob = await new Promise(resolve => offscreen.toBlob(resolve, 'image/png'));
      if (!blob) {
        onToast('PNG 이미지 생성에 실패했습니다.', 'error');
        return;
      }

      if (navigator.clipboard && window.ClipboardItem) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          onToast(`'${chartTitle}' 고해상도(3x) PNG가 클립보드에 복사되었습니다.`, 'success');
          return;
        } catch (_) {}
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(chartTitle || 'cycle-chart').replace(/[^\w가-힣-]+/g, '_')}-${this.state.aspectRatio.replace(':', 'x')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('클립보드 권한 제한으로 고해상도 PNG 파일을 자동 다운로드했습니다.', 'warn');
    }
  }

  global.CycleDashboard = global.CycleDashboard || {};
  global.CycleDashboard.ChartRenderer = ChartRenderer;
})(typeof window !== 'undefined' ? window : globalThis);
