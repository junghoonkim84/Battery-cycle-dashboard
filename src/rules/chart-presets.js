((global) => {
  'use strict';

  global.CYCLE_RULES = global.CYCLE_RULES || {};

  global.CYCLE_RULES.chartPresets = {
    schemaVersion: '2.0',
    palette: ['#1E3A5F', '#0D9488', '#D97706', '#BE123C', '#475569', '#4338CA'],
    defaultAspectRatio: '4:3',

    aspectRatioMap: {
      '1:1': 1,
      '4:3': 4 / 3,
      '16:9': 16 / 9
    },

    aspectRatioOptions: [
      { value: '4:3', cardLabel: '비율 4:3', propLabel: '4:3 (기본)' },
      { value: '1:1', cardLabel: '비율 1:1', propLabel: '1:1 정사각형' },
      { value: '16:9', cardLabel: '비율 16:9', propLabel: '16:9 와이드' },
      { value: 'free', cardLabel: '자유', propLabel: '자유 비율' }
    ],

    y2AxisLabels: {
      none: '',
      dcir: 'DCIR (mΩ)',
      dcir_growth: 'DCIR Growth (%)',
      chg_end_temp: 'Charge End Temp. (℃)',
      chg_max_temp: 'Charge Max Temp. (℃)',
      dchg_end_temp: 'Discharge End Temp. (℃)',
      dchg_max_temp: 'Discharge Max Temp. (℃)'
    },

    // Extension slots for Level 2 time-series / 1-cycle V-Q profiles
    chartTypes: {
      cycleDualY: {
        id: 'cycle_dual_y',
        label: '수명 듀얼 Y축 차트',
        enabled: true
      },
      vqProfile: {
        id: 'vq_profile',
        label: 'V-Q 용량-전압 프로파일',
        enabled: false
      },
      singleCycleProfile: {
        id: 'single_cycle_profile',
        label: '1-Cycle 시계열 프로파일',
        enabled: false
      }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
