((global) => {
  'use strict';

  global.CYCLE_RULES = global.CYCLE_RULES || {};

  global.CYCLE_RULES.chartPresets = {
    schemaVersion: '2.0',
    palette: ['#111827', '#DC2626', '#2563EB', '#16A34A', '#EA580C', '#7C3AED', '#0891B2', '#64748B'],
    quickColorSwatches: [
      { hex: '#111827', name: '검정' },
      { hex: '#DC2626', name: '빨강' },
      { hex: '#2563EB', name: '파랑' },
      { hex: '#16A34A', name: '초록' },
      { hex: '#EA580C', name: '주황' },
      { hex: '#7C3AED', name: '보라' },
      { hex: '#0891B2', name: '청록' },
      { hex: '#64748B', name: '회색' },
      { hex: '#1E3A5F', name: '남색' },
      { hex: '#BE123C', name: '자주' }
    ],
    defaultAspectRatio: '4:3',
    defaultAxisTitlePreset: 'en_short',

    AXIS_TITLE_PRESETS: {
      en_short: {
        label: '영문 축약형',
        x: {
          totalCycle: 'Cycle Number (N)',
          curCycle: 'CurCycle (N)'
        },
        y1: {
          retention_init_capacity: 'Capacity Retention (% vs. Initial)',
          retention_init_energy: 'Energy Retention (% vs. Initial)',
          retention_spec_capacity: 'Capacity Retention (% vs. Spec.)',
          retention_spec_energy: 'Energy Retention (% vs. Spec.)',
          capacity: 'Capacity (Ah)',
          energy: 'Energy (Wh)'
        },
        y2: {
          none: '',
          dcir: 'DCIR (mΩ)',
          dcir_growth: 'DCIR Growth (%)',
          chg_end_temp: 'Chg. End Temp. (℃)',
          chg_max_temp: 'Chg. Max Temp. (℃)',
          dchg_end_temp: 'Dchg. End Temp. (℃)',
          dchg_max_temp: 'Dchg. Max Temp. (℃)'
        }
      },
      en_full: {
        label: '영문 표준형',
        x: {
          totalCycle: 'Cycle Number (TotalCycle)',
          curCycle: 'Cycle (CurCycle)'
        },
        y1: {
          retention_init_capacity: '{basis} Capacity Retention vs Initial (%)',
          retention_init_energy: '{basis} Energy Retention vs Initial (%)',
          retention_spec_capacity: '{basis} Capacity Retention vs Spec. (%)',
          retention_spec_energy: '{basis} Energy Retention vs Spec. (%)',
          capacity: '{basis} Capacity (Ah)',
          energy: '{basis} Energy (Wh)'
        },
        y2: {
          none: '',
          dcir: 'DCIR (mΩ)',
          dcir_growth: 'DCIR Growth (%)',
          chg_end_temp: 'Charge End Temp. (℃)',
          chg_max_temp: 'Charge Max Temp. (℃)',
          dchg_end_temp: 'Discharge End Temp. (℃)',
          dchg_max_temp: 'Discharge Max Temp. (℃)'
        }
      },
      ko: {
        label: '한글형',
        x: {
          totalCycle: '사이클 수 (Cycle)',
          curCycle: '현재 사이클 (CurCycle)'
        },
        y1: {
          retention_init_capacity: '{basisKo} 용량 유지율 (%)',
          retention_init_energy: '{basisKo} 에너지 유지율 (%)',
          retention_spec_capacity: '{basisKo} 용량 유지율 (% vs Spec)',
          retention_spec_energy: '{basisKo} 에너지 유지율 (% vs Spec)',
          capacity: '{basisKo} 용량 (Ah)',
          energy: '{basisKo} 에너지 (Wh)'
        },
        y2: {
          none: '',
          dcir: 'DCIR (mΩ)',
          dcir_growth: 'DCIR 증가율 (%)',
          chg_end_temp: '충전 종료 온도 (℃)',
          chg_max_temp: '충전 최고 온도 (℃)',
          dchg_end_temp: '방전 종료 온도 (℃)',
          dchg_max_temp: '방전 최고 온도 (℃)'
        }
      }
    },

    DEFAULT_CHART_STYLE: {
      y1: {
        lineStyle: 'solid',
        lineWidth: 2.0,
        marker: 'none',
        markerSize: 3.5
      },
      y2: {
        lineStyle: 'dashed',
        lineWidth: 1.6,
        marker: 'circle',
        markerSize: 3.5,
        colorMode: 'cell',
        customColor: '#BE123C'
      }
    },

    DEFAULT_LEGEND_CONFIG: {
      visible: true,
      position: 'inside-tr',
      fontSize: 11.5,
      showY2Prefix: true,
      customLabels: {}
    },

    DEFAULT_TYPOGRAPHY: {
      axisTitleSize: 12.5,
      axisTickSize: 11.5
    },

    aspectRatioMap: {
      '1:1': 1,
      '4:3': 4 / 3,
      '16:9': 16 / 9
    },

    EXPORT_PLOT_SIZES: {
      '4:3': { w: 520, h: 390 },
      '1:1': { w: 440, h: 440 },
      '16:9': { w: 576, h: 324 },
      free: { w: 520, h: 390 }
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
