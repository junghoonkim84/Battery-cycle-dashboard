((global) => {
  'use strict';

  const RULES = global.CYCLE_RULES || {};
  const CHART_PRESETS = RULES.chartPresets || {};
  const { DataUtils, CycleAggregator } = global.CycleDashboard || {};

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

    setData(datasets, view, aspectRatio, syncedXRange = null, eolConfig = null) {
      this.state.datasets = datasets;
      this.state.view = view;
      this.state.aspectRatio = aspectRatio || CHART_PRESETS.defaultAspectRatio || '4:3';
      this.state.syncedXRange = syncedXRange;
      this.state.eolConfig = eolConfig || { enabled: false, value: 80 };
      this.render();
    }

    resetZoom() {
      this.state.zoomOverride = null;
      this.render();
    }

    getAxisLabels(view) {
      const xLabel = view.xAxis === 'curCycle' ? 'Cycle (CurCycle)' : 'Cycle Number (TotalCycle)';
      const basisKo = view.y1Basis === 'charge' ? 'Charge' : 'Discharge';
      const unitKo = view.y1Unit === 'energy' ? 'Energy' : 'Capacity';
      let y1Label = '';
      if (view.y1Metric === 'retention_init') y1Label = `${basisKo} ${unitKo} Retention vs Initial (%)`;
      else if (view.y1Metric === 'retention_spec') y1Label = `${basisKo} ${unitKo} Retention vs Spec. (%)`;
      else if (view.y1Metric === 'energy') y1Label = `${basisKo} Energy (Wh)`;
      else y1Label = `${basisKo} Capacity (Ah)`;

      const y2Map = CHART_PRESETS.y2AxisLabels || {
        none: '',
        dcir: 'DCIR (mΩ)',
        dcir_growth: 'DCIR Growth (%)',
        chg_end_temp: 'Charge End Temp. (℃)',
        chg_max_temp: 'Charge Max Temp. (℃)',
        dchg_end_temp: 'Discharge End Temp. (℃)',
        dchg_max_temp: 'Discharge Max Temp. (℃)'
      };
      return { xLabel, y1Label, y2Label: y2Map[view.y2Metric] || '' };
    }

    computePlotBox(totalW, totalH, aspectRatio, hasY2, legendRows) {
      const compact = totalW < 520 || totalH < 340;
      const outerPadX = compact ? 10 : 18;
      const outerPadY = compact ? 8 : 14;
      const padLeft = (compact ? 58 : 70) + outerPadX;
      const padRight = (hasY2 ? (compact ? 58 : 70) : 20) + outerPadX;
      const padTop = (compact ? 16 : 20) + legendRows * 19 + outerPadY;
      const padBottom = (compact ? 44 : 52) + outerPadY;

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

      const wrap = this.canvas.parentElement;
      const cssW = Math.max(220, wrap.clientWidth);
      const cssH = Math.max(180, wrap.clientHeight);

      const isExport = exportScale !== null;
      const dpr = isExport ? exportScale : (window.devicePixelRatio || 1);
      const targetCanvas = isExport ? document.createElement('canvas') : this.canvas;

      if (!isExport) {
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

      if (!datasets.length) {
        ctx.restore();
        return isExport ? targetCanvas : null;
      }

      const renderedSeries = datasets.map(ds => ({
        dataset: ds,
        ...CycleAggregator.buildSeries(ds, view)
      }));

      const hasY2 = view.y2Metric !== 'none' && renderedSeries.some(s => s.y2Points.length > 0);
      const hasRptMarkers = view.showRptOverlay && renderedSeries.some(s => s.y1RptPoints.length > 0);

      const legendItems = [];
      for (const s of renderedSeries) {
        legendItems.push({ label: s.dataset.displayName, color: s.dataset.color, kind: 'y1' });
      }
      if (hasRptMarkers) {
        legendItems.push({ label: 'RPT Ref.', color: '#334155', kind: 'rpt' });
      }
      if (hasY2) {
        const { y2Label } = this.getAxisLabels(view);
        legendItems.push({ label: `Y2: ${y2Label}`, color: '#475569', kind: 'y2' });
      }

      const itemsPerRow = cssW < 520 ? 2 : 4;
      const legendRows = Math.max(1, Math.ceil(legendItems.length / itemsPerRow));
      const plot = this.computePlotBox(cssW, cssH, this.state.aspectRatio, hasY2, legendRows);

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

      const y1Pad = (y1Max - y1Min) * 0.06 || 1;
      const y2Pad = (y2Max - y2Min) * 0.1 || 0.5;

      const zoom = this.state.zoomOverride;
      const syncedX = this.state.syncedXRange;

      let xBounds;
      if (zoom) {
        xBounds = DataUtils.niceScale(zoom.xMin, zoom.xMax, 6);
      } else if (syncedX) {
        xBounds = DataUtils.niceScale(syncedX[0], syncedX[1], 6);
      } else {
        xBounds = DataUtils.niceScale(
          view.xMin !== null ? view.xMin : Math.max(0, xMin),
          view.xMax !== null ? view.xMax : xMax,
          6
        );
      }

      const y1RawMin = zoom ? zoom.y1Min : (view.y1Min !== null ? view.y1Min : y1Min - y1Pad);
      const y1RawMax = zoom ? zoom.y1Max : (view.y1Max !== null ? view.y1Max : y1Max + y1Pad);
      const y1Bounds = (view.y1Min !== null && view.y1Max !== null && !zoom)
        ? { min: view.y1Min, max: view.y1Max, ticks: DataUtils.niceScale(view.y1Min, view.y1Max, 6).ticks }
        : DataUtils.niceScale(y1RawMin, y1RawMax, 6);
      if (view.y1Min !== null && !zoom) y1Bounds.min = view.y1Min;
      if (view.y1Max !== null && !zoom) y1Bounds.max = view.y1Max;

      const y2RawMin = view.y2Min !== null ? view.y2Min : Math.max(0, y2Min - y2Pad);
      const y2RawMax = view.y2Max !== null ? view.y2Max : y2Max + y2Pad;
      const y2Bounds = DataUtils.niceScale(y2RawMin, y2RawMax, 6);
      if (view.y2Min !== null) y2Bounds.min = view.y2Min;
      if (view.y2Max !== null) y2Bounds.max = view.y2Max;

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

      // 1) Y1 Solid Lines
      for (const s of renderedSeries) {
        const pts = s.y1MainPoints;
        if (!pts.length) continue;
        ctx.strokeStyle = s.dataset.color;
        ctx.lineWidth = 2.0;
        ctx.setLineDash([]);
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const px = mapX(p.x);
          const py = mapY1(p.y);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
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

      // 3) Y2 Dashed + Markers
      if (hasY2) {
        for (const s of renderedSeries) {
          const pts = s.y2Points;
          if (!pts.length) continue;
          ctx.strokeStyle = s.dataset.color;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          pts.forEach((p, idx) => {
            const px = mapX(p.x);
            const py = mapY2(p.y);
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = s.dataset.color;
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.2;
          for (const p of pts) {
            const px = mapX(p.x);
            const py = mapY2(p.y);
            ctx.beginPath();
            ctx.arc(px, py, 3.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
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

      const numFont = `${plot.compact ? 10.5 : 11.5}px "Roboto Condensed", "Noto Sans KR", "Malgun Gothic", sans-serif`;
      const titleFont = `bold ${plot.compact ? 11.5 : 12.5}px "Roboto Condensed", "Noto Sans KR", "Malgun Gothic", sans-serif`;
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
        const y2Dec = (y2Bounds.max - y2Bounds.min) < 5 ? 2 : 1;
        for (const tick of y2Bounds.ticks) {
          if (tick < y2Bounds.min - 1e-9 || tick > y2Bounds.max + 1e-9) continue;
          const py = mapY2(tick);
          ctx.beginPath();
          ctx.moveTo(plot.x + plot.w, py);
          ctx.lineTo(plot.x + plot.w + 4, py);
          ctx.strokeStyle = '#334155';
          ctx.stroke();
          ctx.fillText(tick.toFixed(y2Dec).replace(/\.0$/, ''), plot.x + plot.w + 7, py);
        }
      }

      // Axis Titles
      const { xLabel, y1Label, y2Label } = this.getAxisLabels(view);
      ctx.fillStyle = '#0F172A';
      ctx.font = titleFont;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(xLabel, plot.x + plot.w / 2, plot.y + plot.h + (plot.compact ? 22 : 26));

      ctx.save();
      ctx.translate(plot.x - (plot.compact ? 42 : 50), plot.y + plot.h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(y1Label, 0, 0);
      ctx.restore();

      if (hasY2) {
        ctx.save();
        ctx.translate(plot.x + plot.w + (plot.compact ? 44 : 52), plot.y + plot.h / 2);
        ctx.rotate(Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(y2Label, 0, 0);
        ctx.restore();
      }

      // Top Legend
      ctx.font = `${plot.compact ? 10.5 : 11.5}px "Roboto Condensed", "Noto Sans KR", "Malgun Gothic", sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      for (let row = 0; row < legendRows; row++) {
        const slice = legendItems.slice(row * itemsPerRow, (row + 1) * itemsPerRow);
        const widths = slice.map(it => 24 + ctx.measureText(it.label).width + 12);
        const rowW = widths.reduce((a, b) => a + b, 0) - 12;
        let curX = plot.x + (plot.w - rowW) / 2;
        const curY = plot.y - 13 - (legendRows - 1 - row) * 18;

        slice.forEach((it, idx) => {
          ctx.strokeStyle = it.color;
          ctx.fillStyle = it.color;
          if (it.kind === 'y1') {
            ctx.lineWidth = 2.2;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(curX, curY);
            ctx.lineTo(curX + 16, curY);
            ctx.stroke();
          } else if (it.kind === 'rpt') {
            ctx.fillStyle = '#FFFFFF';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            const cx = curX + 8;
            ctx.moveTo(cx, curY - 4.5);
            ctx.lineTo(cx + 4.5, curY);
            ctx.lineTo(cx, curY + 4.5);
            ctx.lineTo(cx - 4.5, curY);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.lineWidth = 1.6;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(curX, curY);
            ctx.lineTo(curX + 16, curY);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.arc(curX + 8, curY, 3, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = '#0F172A';
          ctx.fillText(it.label, curX + 21, curY);
          curX += widths[idx];
        });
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
      const { y2Label } = this.getAxisLabels(view);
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
              <span class="tt-label"><span class="tt-dot" style="background:${s.dataset.color}"></span>${y2Label}</span>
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
