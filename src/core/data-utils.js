((global) => {
  'use strict';

  const RULES = global.CYCLE_RULES || {};
  const PARSER_SCHEMA = RULES.parserSchemas || {};
  const CHART_PRESETS = RULES.chartPresets || {};

  const DataUtils = {
    get ENGINEERING_PALETTE() {
      return CHART_PRESETS.palette || ['#111827', '#DC2626', '#2563EB', '#16A34A', '#EA580C', '#7C3AED', '#0891B2', '#64748B'];
    },

    get SENTINEL_ABS_LIMIT() {
      return Number.isFinite(PARSER_SCHEMA.sentinelAbsLimit) ? PARSER_SCHEMA.sentinelAbsLimit : 1e10;
    },

    decodeBuffer(arrayBuffer) {
      const bytes = new Uint8Array(arrayBuffer);
      if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
        const text = new TextDecoder('utf-8').decode(bytes.subarray(3));
        return { text, encoding: 'UTF-8 (BOM)' };
      }
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        return { text, encoding: 'UTF-8' };
      } catch (_) {
        try {
          const text = new TextDecoder('euc-kr').decode(bytes);
          return { text, encoding: 'CP949/EUC-KR' };
        } catch (err) {
          const text = new TextDecoder('utf-8').decode(bytes);
          return { text, encoding: 'UTF-8 (fallback)' };
        }
      }
    },

    parseSafeNumber(raw) {
      const limit = this.SENTINEL_ABS_LIMIT;
      if (raw === null || raw === undefined) return null;
      if (typeof raw === 'number') {
        if (!Number.isFinite(raw) || Math.abs(raw) > limit) return null;
        return raw;
      }
      const s = String(raw).trim();
      const nullRx = PARSER_SCHEMA.nullTokenPattern || /^(?:-|–|--|na|nan|null)$/i;
      if (!s || nullRx.test(s)) return null;
      const cleaned = s.replace(/,/g, '');
      const n = Number(cleaned);
      if (!Number.isFinite(n) || Math.abs(n) > limit) return null;
      return n;
    },

    parseDurationSeconds(raw) {
      if (raw === null || raw === undefined) return null;
      if (typeof raw === 'number') return this.parseSafeNumber(raw);
      const s = String(raw).trim();
      if (!s) return null;

      if (s.includes(':')) {
        const parts = s.split(':').map(p => Number(p.trim()));
        if (parts.some(p => !Number.isFinite(p))) return null;
        if (parts.length === 4) {
          return parts[0] * 86400 + parts[1] * 3600 + parts[2] * 60 + parts[3];
        }
        if (parts.length === 3) {
          return parts[0] * 3600 + parts[1] * 60 + parts[2];
        }
        if (parts.length === 2) {
          return parts[0] * 60 + parts[1];
        }
      }

      const unitMatch = s.match(/^([+-]?\d+(?:\.\d+)?)\s*(ms|s|sec|m|min|h|hr)$/i);
      if (unitMatch) {
        const v = Number(unitMatch[1]);
        const u = unitMatch[2].toLowerCase();
        if (!Number.isFinite(v)) return null;
        if (u === 'ms') return v / 1000;
        if (u === 's' || u === 'sec') return v;
        if (u === 'm' || u === 'min') return v * 60;
        if (u === 'h' || u === 'hr') return v * 3600;
      }

      return this.parseSafeNumber(s);
    },

    formatDurationCompact(sec) {
      if (sec === null || sec === undefined || !Number.isFinite(sec)) return '-';
      if (sec < 60) return `${sec.toFixed(0)}초`;
      const mins = sec / 60;
      if (mins < 60) return `${mins >= 10 ? mins.toFixed(0) : mins.toFixed(1)}분`;
      const h = Math.floor(mins / 60);
      const m = Math.round(mins % 60);
      return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
    },

    escapeCsvCell(val) {
      if (val === null || val === undefined) return '';
      const s = String(val);
      if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    },

    niceScale(rawMin, rawMax, maxTicks = 6) {
      if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
        return { min: 0, max: 100, step: 20, ticks: [0, 20, 40, 60, 80, 100] };
      }
      let min = rawMin;
      let max = rawMax;
      if (min === max) {
        const pad = min === 0 ? 1 : Math.abs(min) * 0.1;
        min -= pad;
        max += pad;
      }
      if (min > max) [min, max] = [max, min];

      const range = this._niceNum(max - min, false);
      const step = this._niceNum(range / Math.max(2, maxTicks - 1), true);
      const niceMin = Math.floor(min / step) * step;
      const niceMax = Math.ceil(max / step) * step;
      const ticks = [];
      const eps = step * 1e-6;
      for (let v = niceMin; v <= niceMax + eps; v += step) {
        ticks.push(Math.abs(v) < eps ? 0 : Number(v.toPrecision(12)));
      }
      return { min: niceMin, max: niceMax, step, ticks };
    },

    _niceNum(range, round) {
      const exp = Math.floor(Math.log10(range));
      const frac = range / Math.pow(10, exp);
      let niceFrac;
      if (round) {
        if (frac < 1.5) niceFrac = 1;
        else if (frac < 3) niceFrac = 2;
        else if (frac < 7) niceFrac = 5;
        else niceFrac = 10;
      } else {
        if (frac <= 1) niceFrac = 1;
        else if (frac <= 2) niceFrac = 2;
        else if (frac <= 5) niceFrac = 5;
        else niceFrac = 10;
      }
      return niceFrac * Math.pow(10, exp);
    }
  };

  global.CycleDashboard = global.CycleDashboard || {};
  global.CycleDashboard.DataUtils = DataUtils;
})(typeof window !== 'undefined' ? window : globalThis);
