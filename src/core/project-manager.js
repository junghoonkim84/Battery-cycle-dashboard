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
    position: 'inside-tr',
    fontSize: 11.5,
    showY2Prefix: true,
    customLabels: {}
  };
  const DEFAULT_TYPOGRAPHY = CHART_PRESETS.DEFAULT_TYPOGRAPHY || {
    axisTitleSize: 12.5,
    axisTickSize: 11.5
  };

  function cloneJson(val, fallback = null) {
    if (val === undefined || val === null) return fallback;
    return JSON.parse(JSON.stringify(val));
  }

  const ProjectManager = {
    SCHEMA_ID: 'pne-cycle-project-v2',
    SUPPORTED_SCHEMAS: ['pne-cycle-project-v2', 'pne-cycle-project-v1'],

    state: {
      dirHandle: null,
      folderName: null,
      lastProjectFileName: null
    },

    isDirectoryPickerSupported() {
      return typeof global.showDirectoryPicker === 'function';
    },

    hasWorkFolder() {
      return Boolean(this.state.dirHandle && this.state.folderName);
    },

    getFolderDisplayName() {
      return this.state.folderName || '미지정 (다운로드 방식)';
    },

    clearWorkFolder() {
      this.state.dirHandle = null;
      this.state.folderName = null;
    },

    async verifyPermission(handle, mode = 'readwrite') {
      if (!handle) return false;
      try {
        if (typeof handle.queryPermission === 'function') {
          const cur = await handle.queryPermission({ mode });
          if (cur === 'granted') return true;
        }
        if (typeof handle.requestPermission === 'function') {
          const req = await handle.requestPermission({ mode });
          return req === 'granted';
        }
        return true;
      } catch (_) {
        return false;
      }
    },

    async pickWorkFolder() {
      if (!this.isDirectoryPickerSupported()) {
        return {
          ok: false,
          cancelled: false,
          fallback: true,
          folderName: null,
          reason: '이 브라우저는 폴더 직접 연결을 지원하지 않아 파일 다운로드/선택 방식으로 동작합니다.'
        };
      }
      try {
        const handle = await global.showDirectoryPicker({ mode: 'readwrite' });
        const granted = await this.verifyPermission(handle, 'readwrite');
        if (!granted) {
          return {
            ok: false,
            cancelled: false,
            fallback: true,
            folderName: null,
            reason: '폴더 읽기/쓰기 권한이 허용되지 않아 다운로드 방식으로 동작합니다.'
          };
        }
        this.state.dirHandle = handle;
        this.state.folderName = handle.name || '선택된 폴더';
        return {
          ok: true,
          cancelled: false,
          fallback: false,
          folderName: this.state.folderName,
          reason: ''
        };
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { ok: false, cancelled: true, fallback: false, folderName: null, reason: '' };
        }
        return {
          ok: false,
          cancelled: false,
          fallback: true,
          folderName: null,
          reason: '로컬 file:// 환경 또는 보안 제한으로 폴더 연결을 사용할 수 없어 파일 다운로드/선택 방식으로 동작합니다.'
        };
      }
    },

    suggestProjectFileName() {
      if (this.state.lastProjectFileName) return this.state.lastProjectFileName;
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
      return `cycle-project-${stamp}.cdat`;
    },

    normalizeProjectFileName(rawName) {
      const cleaned = String(rawName || '')
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '_');
      const base = cleaned || this.suggestProjectFileName();
      return /\.(cdat|json)$/i.test(base) ? base : `${base}.cdat`;
    },

    serializeProject(uiState, buildInfo = null) {
      const s = uiState || {};
      const datasets = Array.isArray(s.datasets) ? s.datasets : [];
      const charts = Array.isArray(s.charts) ? s.charts : [];

      return {
        schema: this.SCHEMA_ID,
        savedAt: new Date().toISOString(),
        appVersion: buildInfo?.version || global.CYCLE_BUILD_INFO?.version || '2.0.0',
        rulesHash: buildInfo?.rulesHash || global.CYCLE_BUILD_INFO?.rulesHash || '',
        workspace: {
          gridMode: ['1', '2', '2x2'].includes(s.gridMode) ? s.gridMode : '2',
          syncXAxis: Boolean(s.syncXAxis),
          commonSpecCap: Number.isFinite(Number(s.commonSpecCap)) && Number(s.commonSpecCap) > 0
            ? Number(s.commonSpecCap) : DEFAULT_SPECS.capAh,
          commonSpecEng: Number.isFinite(Number(s.commonSpecEng)) && Number(s.commonSpecEng) > 0
            ? Number(s.commonSpecEng) : DEFAULT_SPECS.engWh,
          eolEnabled: Boolean(s.eolEnabled),
          eolValue: Number.isFinite(Number(s.eolValue)) ? Number(s.eolValue) : DEFAULT_SPECS.eolPct,
          defaultAxisTitlePreset: s.defaultAxisTitlePreset || CHART_PRESETS.defaultAxisTitlePreset || 'en_short',
          defaultTypography: {
            ...DEFAULT_TYPOGRAPHY,
            ...(s.defaultTypography || {})
          },
          defaultLegendFontSize: Number.isFinite(Number(s.defaultLegendFontSize))
            ? Number(s.defaultLegendFontSize) : (DEFAULT_LEGEND.fontSize ?? 11.5),
          activeChartId: s.activeChartId || charts[0]?.id || null
        },
        datasets: datasets.map((ds, idx) => {
          const lf = ds.linkedFiles || {};
          const stepEndFileName = lf.stepEndFileName ?? ds.parsed?.fileName ?? null;
          const stepEndFileSize = Number.isFinite(Number(lf.stepEndFileSize))
            ? Number(lf.stepEndFileSize)
            : (Number.isFinite(Number(ds.parsed?.fileSize)) ? Number(ds.parsed.fileSize) : null);
          return {
            id: ds.id || `cell_restored_${idx}`,
            displayName: ds.displayName || `Cell ${idx + 1}`,
            color: ds.color || '#111827',
            config: cloneJson(ds.config, {
              mainSteps: [],
              rptSteps: [],
              chargeModeBadge: '미확인',
              rptPeriodText: '없음',
              totalCycleCount: Array.isArray(ds.records) ? ds.records.length : 0,
              rptCycleCount: 0
            }),
            records: cloneJson(ds.records || [], []),
            linkedFiles: {
              stepEndFileName,
              stepEndFileSize,
              cycFileName: lf.cycFileName ?? null,
              cycFileSize: Number.isFinite(Number(lf.cycFileSize)) ? Number(lf.cycFileSize) : null
            }
          };
        }),
        charts: charts.map((c, idx) => ({
          id: c.id || `chart_restored_${idx + 1}`,
          title: c.title || `그래프 ${idx + 1}`,
          cellIds: Array.isArray(c.cellIds) ? [...c.cellIds] : [],
          aspectRatio: c.aspectRatio || CHART_PRESETS.defaultAspectRatio || '4:3',
          axisTitlePreset: c.axisTitlePreset || s.defaultAxisTitlePreset || CHART_PRESETS.defaultAxisTitlePreset || 'en_short',
          axisTitles: {
            x: typeof c.axisTitles?.x === 'string' ? c.axisTitles.x : '',
            y1: typeof c.axisTitles?.y1 === 'string' ? c.axisTitles.y1 : '',
            y2: typeof c.axisTitles?.y2 === 'string' ? c.axisTitles.y2 : ''
          },
          style: {
            y1: { ...DEFAULT_STYLE.y1, ...(c.style?.y1 || {}) },
            y2: { ...DEFAULT_STYLE.y2, ...(c.style?.y2 || {}) }
          },
          legend: {
            ...DEFAULT_LEGEND,
            ...(c.legend || {}),
            customLabels: cloneJson(c.legend?.customLabels || {}, {})
          },
          typography: {
            ...DEFAULT_TYPOGRAPHY,
            ...(c.typography || {})
          },
          kpiCollapsed: Boolean(c.kpiCollapsed),
          view: {
            xAxis: c.view?.xAxis || 'totalCycle',
            xMin: c.view?.xMin ?? null,
            xMax: c.view?.xMax ?? null,
            y1Metric: c.view?.y1Metric || 'retention_init',
            y1Unit: c.view?.y1Unit || 'capacity',
            y1Basis: c.view?.y1Basis || 'discharge',
            baseCycle: c.view?.baseCycle ?? null,
            specCapAh: c.view?.specCapAh ?? s.commonSpecCap ?? DEFAULT_SPECS.capAh,
            specEngWh: c.view?.specEngWh ?? s.commonSpecEng ?? DEFAULT_SPECS.engWh,
            showRptOverlay: c.view?.showRptOverlay !== false,
            y2Metric: c.view?.y2Metric || 'dcir',
            y1Min: c.view?.y1Min ?? null,
            y1Max: c.view?.y1Max ?? null,
            y2Min: c.view?.y2Min ?? null,
            y2Max: c.view?.y2Max ?? null
          }
        }))
      };
    },

    deserializeProject(rawTextOrObj) {
      let obj = rawTextOrObj;
      if (typeof rawTextOrObj === 'string') {
        try {
          obj = JSON.parse(rawTextOrObj);
        } catch (err) {
          throw new Error('올바른 JSON/.cdat 프로젝트 파일 형식이 아닙니다.');
        }
      }
      if (!obj || typeof obj !== 'object') {
        throw new Error('프로젝트 파일 내용이 비어 있습니다.');
      }
      if (!this.SUPPORTED_SCHEMAS.includes(obj.schema)) {
        throw new Error(`지원하지 않는 프로젝트 스키마입니다: ${obj.schema || '없음'}`);
      }
      if (!Array.isArray(obj.datasets) || !Array.isArray(obj.charts)) {
        throw new Error('프로젝트 파일에 datasets 또는 charts 배열이 누락되었습니다.');
      }

      const rawWs = obj.workspace || {};
      const validPresets = CHART_PRESETS.AXIS_TITLE_PRESETS || {};
      const defaultAxisTitlePreset = (rawWs.defaultAxisTitlePreset && validPresets[rawWs.defaultAxisTitlePreset])
        ? rawWs.defaultAxisTitlePreset
        : (CHART_PRESETS.defaultAxisTitlePreset || 'en_short');

      const workspace = {
        gridMode: ['1', '2', '2x2'].includes(rawWs.gridMode) ? rawWs.gridMode : '2',
        syncXAxis: Boolean(rawWs.syncXAxis),
        commonSpecCap: Number.isFinite(Number(rawWs.commonSpecCap)) && Number(rawWs.commonSpecCap) > 0
          ? Number(rawWs.commonSpecCap) : DEFAULT_SPECS.capAh,
        commonSpecEng: Number.isFinite(Number(rawWs.commonSpecEng)) && Number(rawWs.commonSpecEng) > 0
          ? Number(rawWs.commonSpecEng) : DEFAULT_SPECS.engWh,
        eolEnabled: Boolean(rawWs.eolEnabled),
        eolValue: Number.isFinite(Number(rawWs.eolValue)) ? Number(rawWs.eolValue) : DEFAULT_SPECS.eolPct,
        defaultAxisTitlePreset,
        defaultTypography: {
          ...DEFAULT_TYPOGRAPHY,
          ...(rawWs.defaultTypography || {})
        },
        defaultLegendFontSize: Number.isFinite(Number(rawWs.defaultLegendFontSize))
          ? Number(rawWs.defaultLegendFontSize) : (DEFAULT_LEGEND.fontSize ?? 11.5),
        activeChartId: rawWs.activeChartId || null
      };

      const datasets = obj.datasets.map((ds, idx) => {
        const records = Array.isArray(ds.records) ? cloneJson(ds.records, []) : [];
        const lf = ds.linkedFiles || {};
        const stepEndFileName = lf.stepEndFileName || `${ds.displayName || `Cell_${idx + 1}`}.csv`;
        const stepEndFileSize = Number.isFinite(Number(lf.stepEndFileSize)) ? Number(lf.stepEndFileSize) : null;
        const linkedFiles = {
          stepEndFileName: lf.stepEndFileName || null,
          stepEndFileSize,
          cycFileName: lf.cycFileName || null,
          cycFileSize: Number.isFinite(Number(lf.cycFileSize)) ? Number(lf.cycFileSize) : null
        };
        const cfg = cloneJson(ds.config, {}) || {};
        if (!Array.isArray(cfg.mainSteps)) cfg.mainSteps = [];
        if (!Array.isArray(cfg.rptSteps)) cfg.rptSteps = [];
        if (!cfg.chargeModeBadge) cfg.chargeModeBadge = '프로젝트 복원';
        if (!cfg.rptPeriodText) cfg.rptPeriodText = cfg.rptSteps.length ? 'RPT 포함' : '없음';
        if (!Number.isFinite(cfg.totalCycleCount)) cfg.totalCycleCount = records.length;

        return {
          id: ds.id || `cell_restored_${Date.now()}_${idx}`,
          displayName: ds.displayName || `Cell ${idx + 1}`,
          color: ds.color || '#111827',
          config: cfg,
          records,
          linkedFiles,
          parsed: {
            fileName: stepEndFileName,
            fileSize: stepEndFileSize,
            encoding: 'Project (.cdat)',
            rowCount: 0,
            fromProject: true
          },
          cycles: null
        };
      });

      const validCellIds = new Set(datasets.map(d => d.id));
      const charts = obj.charts.map((c, idx) => {
        const view = c.view || {};
        return {
          id: c.id || `chart_restored_${Date.now()}_${idx + 1}`,
          title: c.title || `그래프 ${idx + 1}`,
          cellIds: Array.isArray(c.cellIds) ? c.cellIds.filter(id => validCellIds.has(id)) : [],
          aspectRatio: c.aspectRatio || CHART_PRESETS.defaultAspectRatio || '4:3',
          axisTitlePreset: (c.axisTitlePreset && validPresets[c.axisTitlePreset])
            ? c.axisTitlePreset : workspace.defaultAxisTitlePreset,
          axisTitles: {
            x: typeof c.axisTitles?.x === 'string' ? c.axisTitles.x : '',
            y1: typeof c.axisTitles?.y1 === 'string' ? c.axisTitles.y1 : '',
            y2: typeof c.axisTitles?.y2 === 'string' ? c.axisTitles.y2 : ''
          },
          style: {
            y1: { ...DEFAULT_STYLE.y1, ...(c.style?.y1 || {}) },
            y2: { ...DEFAULT_STYLE.y2, ...(c.style?.y2 || {}) }
          },
          legend: {
            ...DEFAULT_LEGEND,
            ...(c.legend || {}),
            customLabels: cloneJson(c.legend?.customLabels || {}, {})
          },
          typography: {
            ...workspace.defaultTypography,
            ...(c.typography || {})
          },
          kpiCollapsed: Boolean(c.kpiCollapsed),
          view: {
            xAxis: view.xAxis || 'totalCycle',
            xMin: view.xMin ?? null,
            xMax: view.xMax ?? null,
            y1Metric: view.y1Metric || 'retention_init',
            y1Unit: view.y1Unit || 'capacity',
            y1Basis: view.y1Basis || 'discharge',
            baseCycle: view.baseCycle ?? null,
            specCapAh: view.specCapAh ?? workspace.commonSpecCap,
            specEngWh: view.specEngWh ?? workspace.commonSpecEng,
            showRptOverlay: view.showRptOverlay !== false,
            y2Metric: view.y2Metric || 'dcir',
            y1Min: view.y1Min ?? null,
            y1Max: view.y1Max ?? null,
            y2Min: view.y2Min ?? null,
            y2Max: view.y2Max ?? null
          }
        };
      });

      if (!workspace.activeChartId || !charts.some(c => c.id === workspace.activeChartId)) {
        workspace.activeChartId = charts[0]?.id || null;
      }

      return {
        schema: obj.schema,
        savedAt: obj.savedAt || null,
        appVersion: obj.appVersion || null,
        workspace,
        datasets,
        charts
      };
    },

    async saveProjectToFile(projectObj, rawFileName) {
      const fileName = this.normalizeProjectFileName(rawFileName);
      const jsonText = JSON.stringify(projectObj, null, 2);
      this.state.lastProjectFileName = fileName;

      let fallbackFromFolder = false;
      if (this.hasWorkFolder()) {
        try {
          const granted = await this.verifyPermission(this.state.dirHandle, 'readwrite');
          if (granted) {
            const fileHandle = await this.state.dirHandle.getFileHandle(fileName, { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(jsonText);
            await writable.close();
            return {
              ok: true,
              mode: 'folder',
              fileName,
              folderName: this.state.folderName,
              fallbackFromFolder: false
            };
          }
          fallbackFromFolder = true;
        } catch (_) {
          fallbackFromFolder = true;
        }
      }

      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return {
        ok: true,
        mode: 'download',
        fileName,
        folderName: null,
        fallbackFromFolder
      };
    },

    async listProjectFilesInFolder() {
      if (!this.hasWorkFolder()) return { ok: false, files: [] };
      try {
        const granted = await this.verifyPermission(this.state.dirHandle, 'read');
        if (!granted) return { ok: false, files: [] };
        const files = [];
        for await (const entry of this.state.dirHandle.values()) {
          if (entry.kind === 'file' && /\.(cdat|json)$/i.test(entry.name)) {
            try {
              const f = await entry.getFile();
              files.push({
                name: entry.name,
                size: f.size,
                lastModified: f.lastModified,
                handle: entry
              });
            } catch (_) {
              files.push({ name: entry.name, size: null, lastModified: 0, handle: entry });
            }
          }
        }
        files.sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
        return { ok: true, files };
      } catch (_) {
        return { ok: false, files: [] };
      }
    },

    async readProjectFileHandle(handle) {
      const file = await handle.getFile();
      const text = await file.text();
      this.state.lastProjectFileName = file.name;
      return { name: file.name, text };
    }
  };

  global.CycleDashboard = global.CycleDashboard || {};
  global.CycleDashboard.ProjectManager = ProjectManager;
})(typeof window !== 'undefined' ? window : globalThis);
