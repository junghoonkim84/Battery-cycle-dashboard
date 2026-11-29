((global) => {
  'use strict';

  global.CYCLE_RULES = global.CYCLE_RULES || {};

  global.CYCLE_RULES.patternRules = {
    schemaVersion: '2.0',
    shortPulseMaxSec: 180,
    dcirMinCurrentA: 0.1,
    minRptStepCount: 2,
    excludeInitialOneShot: true,

    chargeModeRules: {
      cpPattern: /\bCP\b|POWER/,
      stepChargingMinSteps: 2
    },

    // Optional built-in structural topology templates (merged safely with user templates)
    defaultTemplates: [],

    // Extension slots for future Level 2/3 automated pattern detection
    advancedPatterns: {
      hppc: {
        enabled: false,
        multiPulseSocLevels: []
      },
      voltageMonitoring: {
        enabled: false,
        ocvWindowHours: 24
      }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
