((global) => {
  'use strict';

  global.CYCLE_RULES = global.CYCLE_RULES || {};

  global.CYCLE_RULES.parserSchemas = {
    schemaVersion: '2.0',
    sentinelAbsLimit: 1e10,
    nullTokenPattern: /^(?:-|–|--|na|nan|null)$/i,
    headerScanLimit: 20,
    supportedExtensions: ['.csv', '.txt'],

    // Equipment Impedance / ACR / internal resistance columns MUST be completely excluded
    blacklistPatterns: [
      /^impedance/i,
      /^imp($|[\s_(])/i,
      /^acr($|[\s_(])/i,
      /^dcir($|[\s_(])/i,
      /^ir($|[\s_(])/i,
      /임피던스/i,
      /내부저항/i
    ],

    // Flexible header aliases (case/space/unit-insensitive normalized keys)
    fieldAliases: {
      module: ['module', '모듈'],
      channel: ['channel', 'ch', '채널'],
      startTime: ['starttime', '시작시간', '시작시각'],
      endTime: ['endtime', '종료시간', '종료시각'],
      stepNo: ['stepno', 'stepnum', 'step', '스텝번호', '스텝'],
      stepType: ['steptype', 'stepmode', 'type', '스텝타입', '스텝유형', '상태'],
      stateCode: ['statecode', 'code', 'state', '상태코드', '종료코드'],
      stepTime: ['steptime', '스텝시간', '스텝경과시간'],
      totalTime: ['totaltime', '누적시간', '전체시간', '총시간'],
      voltage: ['voltage', 'volt', '전압', '종료전압', 'step전압'],
      current: ['current', 'curr', '전류', '종료전류', 'step전류'],
      capacity: ['capacity', 'cap', '용량', '스텝용량'],
      power: ['power', 'pwr', '전력'],
      wattHour: ['watthour', 'energy', 'wh', '전력량', '에너지'],
      temp: ['temp', 'temperature', '온도', '셀온도'],
      avgVoltage: ['avgvoltage', 'avgvolt', '평균전압'],
      avgCurrent: ['avgcurrent', 'avgcurr', '평균전류'],
      chargeCap: ['chargecap', 'chgcap', 'chargecapacity', '충전용량'],
      dischargeCap: ['dischargecap', 'dchgcap', 'discap', 'dischargecapacity', '방전용량'],
      curCycle: ['curcycle', 'currentcycle', '현재사이클', '그룹사이클'],
      totalCycle: ['totalcycle', 'totcycle', 'cycle', '누적사이클', '총사이클', '사이클']
    },

    // Unit conversion multipliers detected inside header parentheses/brackets
    unitMultipliers: {
      capacity: { mah: 0.001 },
      chargeCap: { mah: 0.001 },
      dischargeCap: { mah: 0.001 },
      current: { ma: 0.001 },
      avgCurrent: { ma: 0.001 },
      voltage: { mv: 0.001 },
      avgVoltage: { mv: 0.001 },
      wattHour: { mwh: 0.001 }
    },

    // StepKind normalization rules (DISCHARGE checked before CHARGE)
    stepKindRules: {
      dischargePattern: /방전|dischg|discharge|dchg/,
      chargePattern: /충전|chg|charge/,
      restPattern: /휴지|rest|pause|ocv|wait/,
      currentSignThreshold: 0.02
    },

    // Extension slots for Level 2 (.cyc 120B) and Level 3 (.cts 172B) binary parsers
    binaryFormats: {
      cyc120B: {
        id: 'pne_cyc_120b',
        headerBytes: 480,
        recordBytes: 120,
        tailBytes: 44,
        enabled: true,
        endianness: 'little',
        excludedOffsets: [112],
        cycProfiles: [
          {
            id: 'pne_cyc_120b_h480',
            label: 'PNE .cyc 120B Float32 (Header 480B / Tail 44B)',
            headerBytes: 480,
            recordBytes: 120,
            tailBytes: 44,
            endianness: 'little',
            excludedOffsets: [112],
            fields: {
              stepTime: { offset: 48, type: 'float32', scale: 1 },
              voltage: { offset: 60, type: 'float32', scale: 1 },
              current: { offset: 64, type: 'float32', scale: 1 },
              capacity: { offset: 68, type: 'float32', scale: 1 },
              wattHour: { offset: 84, type: 'float32', scale: 1, fallbackOffsets: [92, 96] },
              temp: { offset: 108, type: 'float32', scale: 1 }
            },
            validation: {
              sampleRecords: 30,
              minValidRatio: 0.7,
              voltageRange: [0, 6],
              minActiveVoltage: 0.01,
              tempRange: [-40, 120],
              minStepTime: 0
            }
          },
          {
            id: 'pne_cyc_120b_h480_i32',
            label: 'PNE .cyc 120B Int32 Micro-Unit (Header 480B / Tail 44B)',
            headerBytes: 480,
            recordBytes: 120,
            tailBytes: 44,
            endianness: 'little',
            excludedOffsets: [112],
            fields: {
              stepTime: { offset: 48, type: 'uint32', scale: 0.01 },
              voltage: { offset: 60, type: 'int32', scale: 1e-6 },
              current: { offset: 64, type: 'int32', scale: 1e-6 },
              capacity: { offset: 68, type: 'int32', scale: 1e-6 },
              wattHour: { offset: 84, type: 'int32', scale: 1e-6, fallbackOffsets: [92, 96] },
              temp: { offset: 108, type: 'int32', scale: 1e-3 }
            },
            validation: {
              sampleRecords: 30,
              minValidRatio: 0.7,
              voltageRange: [0, 6],
              minActiveVoltage: 0.01,
              tempRange: [-40, 120],
              minStepTime: 0
            }
          },
          {
            id: 'pne_cyc_120b_h480_i32_mv',
            label: 'PNE .cyc 120B Int32 Milli-Unit (Header 480B)',
            headerBytes: 480,
            recordBytes: 120,
            tailBytes: 44,
            endianness: 'little',
            excludedOffsets: [112],
            fields: {
              stepTime: { offset: 48, type: 'uint32', scale: 0.01 },
              voltage: { offset: 60, type: 'int32', scale: 1e-3 },
              current: { offset: 64, type: 'int32', scale: 1e-3 },
              capacity: { offset: 68, type: 'int32', scale: 1e-3 },
              wattHour: { offset: 84, type: 'int32', scale: 1e-3, fallbackOffsets: [92, 96] },
              temp: { offset: 108, type: 'int32', scale: 1e-3 }
            },
            validation: {
              sampleRecords: 30,
              minValidRatio: 0.7,
              voltageRange: [0, 6],
              minActiveVoltage: 0.01,
              tempRange: [-40, 120],
              minStepTime: 0
            }
          }
        ],
        notes: 'Level 2 time-series .cyc binary record schema (offset 112 Impedance excluded)'
      },
      cts172B: {
        id: 'pne_cts_172b',
        recordBytes: 172,
        enabled: false,
        endianness: 'little',
        notes: 'Level 3 fallback .cts binary record schema slot'
      }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
