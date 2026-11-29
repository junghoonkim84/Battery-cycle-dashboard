((global) => {
  'use strict';

  global.CYCLE_RULES = global.CYCLE_RULES || {};

  global.CYCLE_RULES.metricFormulas = {
    schemaVersion: '2.0',
    dcirMinDeltaI: 1e-6,

    defaultSpecs: {
      capAh: 5.5,
      engWh: 20.0,
      eolPct: 80
    },

    calcDcirMohm(v0, i0, v1, i1) {
      if (v0 === null || v0 === undefined || v1 === null || v1 === undefined || i1 === null || i1 === undefined) {
        return null;
      }
      const restI = (i0 !== null && i0 !== undefined) ? i0 : 0;
      const deltaV = Math.abs(v1 - v0);
      const deltaI = Math.abs(i1 - restI);
      if (!Number.isFinite(deltaV) || !Number.isFinite(deltaI) || deltaI < this.dcirMinDeltaI) {
        return null;
      }
      return (deltaV / deltaI) * 1000;
    },

    calcDcirGrowthPct(currentMohm, initialMohm) {
      if (currentMohm === null || currentMohm === undefined || initialMohm === null || initialMohm === undefined) {
        return null;
      }
      if (!Number.isFinite(currentMohm) || !Number.isFinite(initialMohm) || initialMohm <= 0) {
        return null;
      }
      return ((currentMohm - initialMohm) / initialMohm) * 100;
    },

    calcRetentionPct(value, refValue) {
      if (value === null || value === undefined || refValue === null || refValue === undefined) {
        return null;
      }
      if (!Number.isFinite(value) || !Number.isFinite(refValue) || refValue <= 0) {
        return null;
      }
      return (value / refValue) * 100;
    },

    y1Metrics: [
      { id: 'retention_init', label: 'Retention % vs Initial', unit: '%' },
      { id: 'retention_spec', label: 'Retention % vs Spec.', unit: '%' },
      { id: 'capacity', label: 'Capacity (Ah)', unit: 'Ah' },
      { id: 'energy', label: 'Energy (Wh)', unit: 'Wh' }
    ],

    y2Metrics: [
      { id: 'none', label: '사용 안 함', field: null },
      { id: 'dcir', label: 'DCIR (mΩ)', field: 'dcirMohm' },
      { id: 'dcir_growth', label: 'DCIR Growth (%)', field: 'dcirGrowthPct' },
      { id: 'chg_end_temp', label: '충전 종료 온도 (℃)', field: 'chgEndTemp' },
      { id: 'chg_max_temp', label: '충전 최고 온도 (℃)', field: 'chgMaxTemp' },
      { id: 'dchg_end_temp', label: '방전 종료 온도 (℃)', field: 'dchgEndTemp' },
      { id: 'dchg_max_temp', label: '방전 최고 온도 (℃)', field: 'dchgMaxTemp' }
    ]
  };
})(typeof window !== 'undefined' ? window : globalThis);
