((global) => {
  'use strict';

  const FilePairer = {
    /**
     * 파일 경로·확장자·StepEnd 접미사를 제거한 정규화 식별 키를 반환한다.
     * @param {string|{name?:string}} fileOrName
     * @returns {string}
     */
    normalizeStem(fileOrName) {
      const rawName = typeof fileOrName === 'string'
        ? fileOrName
        : (fileOrName && typeof fileOrName.name === 'string' ? fileOrName.name : '');
      if (!rawName) return '';
      const baseName = rawName.split(/[\\/]/).pop() || '';
      const withoutExt = baseName.replace(/\.[^.]+$/, '');
      const withoutSuffix = withoutExt.replace(/([_\-\s]*step[_\-\s]?end)+$/i, '');
      return withoutSuffix.trim().toLowerCase();
    },

    /**
     * CSV 파일명과 .cyc 파일명이 동일한 채널/시험 쌍인지 판별한다.
     * @param {string|{name?:string}} csvName
     * @param {string|{name?:string}} cycName
     * @returns {boolean}
     */
    isMatchingFileName(csvName, cycName) {
      const k1 = this.normalizeStem(csvName);
      const k2 = this.normalizeStem(cycName);
      return Boolean(k1 && k2 && k1 === k2);
    },

    /**
     * 혼합 투입된 .csv/.txt 파일과 .cyc 파일을 정규화 키 기준으로 자동 페어링한다.
     * @param {FileList|Array<File|{name:string}>} files
     * @returns {{ pairs: Array<{key:string, csvFile:any, cycFile:any}>, csvOnly: Array<any>, cycOnly: Array<any> }}
     */
    pairFiles(files) {
      const list = Array.from(files || []);
      const buckets = new Map();
      const csvOnly = [];
      const cycOnly = [];

      const getBucket = (key) => {
        if (!buckets.has(key)) {
          buckets.set(key, { key, csvList: [], cycList: [] });
        }
        return buckets.get(key);
      };

      for (const file of list) {
        const name = file && typeof file.name === 'string' ? file.name : '';
        if (!name) continue;
        const lower = name.toLowerCase();
        const isCsv = /\.(csv|txt)$/i.test(lower);
        const isCyc = /\.cyc$/i.test(lower);
        if (!isCsv && !isCyc) continue;

        const key = this.normalizeStem(name);
        if (!key) {
          if (isCsv) csvOnly.push(file);
          else cycOnly.push(file);
          continue;
        }
        const bucket = getBucket(key);
        if (isCsv) bucket.csvList.push(file);
        else bucket.cycList.push(file);
      }

      const pairs = [];
      for (const bucket of buckets.values()) {
        if (bucket.csvList.length > 0 && bucket.cycList.length > 0) {
          pairs.push({
            key: bucket.key,
            csvFile: bucket.csvList[0],
            cycFile: bucket.cycList[0]
          });
          for (let i = 1; i < bucket.csvList.length; i++) csvOnly.push(bucket.csvList[i]);
          for (let i = 1; i < bucket.cycList.length; i++) cycOnly.push(bucket.cycList[i]);
        } else {
          for (const f of bucket.csvList) csvOnly.push(f);
          for (const f of bucket.cycList) cycOnly.push(f);
        }
      }

      return { pairs, csvOnly, cycOnly };
    },

    _flattenCsvSteps(cycles) {
      const list = [];
      if (!Array.isArray(cycles)) return list;
      for (const cycle of cycles) {
        if (!cycle) continue;
        const rows = Array.isArray(cycle.rows)
          ? cycle.rows
          : (Array.isArray(cycle.steps) ? cycle.steps : []);
        for (const row of rows) {
          if (!row) continue;
          const totalCycle = row.totalCycle !== undefined && row.totalCycle !== null
            ? row.totalCycle
            : (cycle.totalCycle !== undefined && cycle.totalCycle !== null ? cycle.totalCycle : null);
          const curCycle = row.curCycle !== undefined && row.curCycle !== null
            ? row.curCycle
            : (cycle.curCycle !== undefined && cycle.curCycle !== null ? cycle.curCycle : null);
          list.push({
            csvIndex: list.length,
            totalCycle,
            curCycle,
            stepNo: row.stepNo !== undefined ? row.stepNo : null,
            stepKind: typeof row.stepKind === 'string' ? row.stepKind.toUpperCase() : 'REST',
            stepTimeSec: typeof row.stepTimeSec === 'number' && Number.isFinite(row.stepTimeSec) ? row.stepTimeSec : null,
            voltage: typeof row.voltage === 'number' && Number.isFinite(row.voltage) ? row.voltage : null,
            current: typeof row.current === 'number' && Number.isFinite(row.current) ? row.current : null
          });
        }
      }
      return list;
    },

    _scoreStepMatch(csvStep, cycRange, skipDistance) {
      let score = 0;
      const cycKind = typeof cycRange.kind === 'string' ? cycRange.kind.toUpperCase() : '';
      if (csvStep.stepKind && cycKind) {
        score += (csvStep.stepKind === cycKind) ? 10 : -8;
      }

      if (csvStep.stepTimeSec !== null && typeof cycRange.endTimeSec === 'number' && Number.isFinite(cycRange.endTimeSec)) {
        const denom = Math.max(1, Math.abs(csvStep.stepTimeSec), Math.abs(cycRange.endTimeSec));
        const relDiff = Math.abs(csvStep.stepTimeSec - cycRange.endTimeSec) / denom;
        score += 6 * (1 - Math.min(1, relDiff));
        if (relDiff > 0.5) score -= 4;
      }

      if (csvStep.voltage !== null && typeof cycRange.endVoltage === 'number' && Number.isFinite(cycRange.endVoltage)) {
        if (Math.abs(csvStep.voltage - cycRange.endVoltage) <= 0.1) {
          score += 2;
        }
      }

      score -= 1.5 * skipDistance;
      return score;
    },

    _alignSteps(csvSteps, stepRanges) {
      const mappings = [];
      if (!csvSteps.length || !stepRanges.length) return mappings;

      if (csvSteps.length === stepRanges.length) {
        for (let i = 0; i < csvSteps.length; i++) {
          mappings.push({ csvStep: csvSteps[i], cycRange: stepRanges[i] });
        }
        return mappings;
      }

      const lookahead = Math.min(8, Math.max(3, Math.abs(csvSteps.length - stepRanges.length) + 2));
      let ci = 0;
      let bi = 0;

      while (ci < csvSteps.length && bi < stepRanges.length) {
        let bestScore = this._scoreStepMatch(csvSteps[ci], stepRanges[bi], 0);
        let bestCi = ci;
        let bestBi = bi;

        for (let d = 1; d <= lookahead; d++) {
          if (bi + d < stepRanges.length) {
            const skipCycScore = this._scoreStepMatch(csvSteps[ci], stepRanges[bi + d], d);
            if (skipCycScore > bestScore) {
              bestScore = skipCycScore;
              bestCi = ci;
              bestBi = bi + d;
            }
          }
          if (ci + d < csvSteps.length) {
            const skipCsvScore = this._scoreStepMatch(csvSteps[ci + d], stepRanges[bi], d);
            if (skipCsvScore > bestScore) {
              bestScore = skipCsvScore;
              bestCi = ci + d;
              bestBi = bi;
            }
          }
        }

        mappings.push({ csvStep: csvSteps[bestCi], cycRange: stepRanges[bestBi] });
        ci = bestCi + 1;
        bi = bestBi + 1;
      }

      return mappings;
    },

    _validateMappings(mappings, totalCsvSteps, totalCycSteps) {
      const matchedSteps = mappings.length;
      let checkedSteps = 0;
      let passedSteps = 0;
      let voltageMaxDiff = null;

      for (const pair of mappings) {
        if (checkedSteps >= 5) break;
        const csv = pair.csvStep;
        const cyc = pair.cycRange;

        const hasV = csv.voltage !== null && typeof cyc.endVoltage === 'number' && Number.isFinite(cyc.endVoltage);
        const hasI = csv.current !== null && typeof cyc.endCurrent === 'number' && Number.isFinite(cyc.endCurrent);
        if (!hasV && !hasI) continue;

        checkedSteps++;
        let vOk = true;
        let cOk = true;

        if (hasV) {
          const vDiff = Math.abs(csv.voltage - cyc.endVoltage);
          voltageMaxDiff = voltageMaxDiff === null ? vDiff : Math.max(voltageMaxDiff, vDiff);
          vOk = vDiff <= 0.05;
        }
        if (hasI) {
          const cTol = Math.max(0.1, Math.abs(csv.current) * 0.05);
          cOk = Math.abs(csv.current - cyc.endCurrent) <= cTol;
        }

        if (vOk && cOk) passedSteps++;
      }

      let status = 'mismatch';
      if (totalCsvSteps === 0 || matchedSteps === 0 || checkedSteps === 0) {
        status = 'mismatch';
      } else if (passedSteps === checkedSteps && matchedSteps === totalCsvSteps) {
        status = 'verified';
      } else if (passedSteps > 0 && passedSteps >= Math.ceil(checkedSteps * 0.5)) {
        status = 'partial';
      }

      const vDiffStr = voltageMaxDiff !== null ? voltageMaxDiff.toFixed(4) : '-';
      let message;
      if (status === 'verified') {
        message = `교차 검증 통과 (${passedSteps}/${checkedSteps} 스텝 일치, 매핑 ${matchedSteps}/${totalCsvSteps}, 최대 ΔV=${vDiffStr}V)`;
      } else if (status === 'partial') {
        message = `부분 일치 (${passedSteps}/${checkedSteps} 스텝 통과, 매핑 ${matchedSteps}/${totalCsvSteps}, 최대 ΔV=${vDiffStr}V)`;
      } else {
        message = `데이터 불일치 (${passedSteps}/${checkedSteps} 스텝 통과, 매핑 ${matchedSteps}/${totalCsvSteps}, 최대 ΔV=${vDiffStr}V)`;
      }

      return {
        status,
        matchedSteps,
        totalCsvSteps,
        totalCycSteps,
        checkedSteps,
        passedSteps,
        voltageMaxDiff,
        message
      };
    },

    _addToCycleLookup(map, cycleKey, csvStep, cycRange) {
      if (cycleKey === null || cycleKey === undefined) return;
      if (!map[cycleKey]) {
        map[cycleKey] = {
          startRecord: cycRange.startRecord,
          endRecord: cycRange.endRecord,
          steps: []
        };
      } else {
        if (cycRange.startRecord < map[cycleKey].startRecord) {
          map[cycleKey].startRecord = cycRange.startRecord;
        }
        if (cycRange.endRecord > map[cycleKey].endRecord) {
          map[cycleKey].endRecord = cycRange.endRecord;
        }
      }

      map[cycleKey].steps.push({
        stepNo: csvStep.stepNo,
        stepKind: csvStep.stepKind,
        startRecord: cycRange.startRecord,
        endRecord: cycRange.endRecord,
        stepTimeSec: csvStep.stepTimeSec
      });
    },

    /**
     * PatternAnalyzer.groupCycles() 결과와 CycParser.indexFile() 결과를 매핑하고 물리량을 교차 검증한다.
     * @param {Array} cycles
     * @param {{stepRanges?:Array}|Array} cycIndex
     */
    mapStepsToCyc(cycles, cycIndex) {
      const csvSteps = this._flattenCsvSteps(cycles);
      const stepRanges = Array.isArray(cycIndex)
        ? cycIndex
        : (cycIndex && Array.isArray(cycIndex.stepRanges) ? cycIndex.stepRanges : []);

      const stepMappings = this._alignSteps(csvSteps, stepRanges);
      const validation = this._validateMappings(stepMappings, csvSteps.length, stepRanges.length);

      const byTotalCycle = Object.create(null);
      const byCurCycle = Object.create(null);

      for (const pair of stepMappings) {
        this._addToCycleLookup(byTotalCycle, pair.csvStep.totalCycle, pair.csvStep, pair.cycRange);
        this._addToCycleLookup(byCurCycle, pair.csvStep.curCycle, pair.csvStep, pair.cycRange);
      }

      return {
        byTotalCycle,
        byCurCycle,
        stepMappings,
        validation
      };
    }
  };

  global.CycleDashboard = global.CycleDashboard || {};
  global.CycleDashboard.FilePairer = FilePairer;
})(window);
