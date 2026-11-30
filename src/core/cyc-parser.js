((global) => {
  'use strict';

  const RULES = global.CYCLE_RULES || {};
  const PARSER_SCHEMA = RULES.parserSchemas || {};
  const { DataUtils } = global.CycleDashboard || {};

  const CycParser = {
    CHUNK_RECORDS: 100000,

    _getCycProfiles() {
      const profiles = PARSER_SCHEMA.binaryFormats?.cyc120B?.cycProfiles;
      if (Array.isArray(profiles) && profiles.length) return profiles;
      return [{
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
      }];
    },

    _computeRecordLayout(fileSize, profile) {
      const headerBytes = profile?.headerBytes ?? 480;
      const recordBytes = profile?.recordBytes ?? 120;
      const declaredTail = profile?.tailBytes ?? 44;
      if (!Number.isFinite(fileSize) || fileSize < headerBytes + recordBytes) {
        return {
          valid: false,
          headerBytes,
          recordBytes,
          remAfterHeader: Number.isFinite(fileSize) ? Math.max(0, fileSize - headerBytes) : 0,
          effectiveTailBytes: 0,
          totalRecords: 0
        };
      }
      const afterHeader = fileSize - headerBytes;
      const remAfterHeader = afterHeader % recordBytes;
      const effectiveTailBytes = (declaredTail > 0 && remAfterHeader === declaredTail)
        ? declaredTail
        : remAfterHeader;
      const totalRecords = Math.floor((fileSize - headerBytes - effectiveTailBytes) / recordBytes);
      return {
        valid: totalRecords > 0,
        headerBytes,
        recordBytes,
        remAfterHeader,
        effectiveTailBytes,
        totalRecords
      };
    },

    _getSentinelLimit() {
      return DataUtils?.SENTINEL_ABS_LIMIT || PARSER_SCHEMA.sentinelAbsLimit || 1e10;
    },

    _readRawScalar(view, bytePos, type, littleEndian) {
      if (bytePos < 0 || bytePos + 4 > view.byteLength) return null;
      if (type === 'int32') return view.getInt32(bytePos, littleEndian);
      if (type === 'uint32') return view.getUint32(bytePos, littleEndian);
      return view.getFloat32(bytePos, littleEndian);
    },

    _readField(view, baseOffset, fieldSpec, littleEndian, sentinelLimit) {
      if (!fieldSpec) return null;
      const raw = this._readRawScalar(view, baseOffset + fieldSpec.offset, fieldSpec.type, littleEndian);
      if (raw !== null && Number.isFinite(raw) && Math.abs(raw) < sentinelLimit) {
        const scaled = raw * (fieldSpec.scale ?? 1);
        if (Number.isFinite(scaled) && Math.abs(scaled) < sentinelLimit) {
          return scaled;
        }
      }
      if (Array.isArray(fieldSpec.fallbackOffsets)) {
        for (const altOffset of fieldSpec.fallbackOffsets) {
          const altRaw = this._readRawScalar(view, baseOffset + altOffset, fieldSpec.type, littleEndian);
          if (altRaw !== null && Number.isFinite(altRaw) && Math.abs(altRaw) < sentinelLimit) {
            const altScaled = altRaw * (fieldSpec.scale ?? 1);
            if (Number.isFinite(altScaled) && Math.abs(altScaled) < sentinelLimit) {
              return altScaled;
            }
          }
        }
      }
      return null;
    },

    _decodeRecord(view, baseOffset, profile, sentinelLimit) {
      const littleEndian = profile.endianness !== 'big';
      const f = profile.fields;
      // NOTE: offset 112 (equipment Impedance/DCIR) is strictly excluded and never read
      return {
        timeSec: this._readField(view, baseOffset, f.stepTime, littleEndian, sentinelLimit),
        voltage: this._readField(view, baseOffset, f.voltage, littleEndian, sentinelLimit),
        current: this._readField(view, baseOffset, f.current, littleEndian, sentinelLimit),
        capacity: this._readField(view, baseOffset, f.capacity, littleEndian, sentinelLimit),
        wattHour: this._readField(view, baseOffset, f.wattHour, littleEndian, sentinelLimit),
        temp: this._readField(view, baseOffset, f.temp, littleEndian, sentinelLimit)
      };
    },

    _fmtDiagList(arr, digits) {
      if (!arr || !arr.length) return '-';
      return arr.map(v => (v === null || v === undefined || !Number.isFinite(v) ? 'null' : v.toFixed(digits))).join(',');
    },

    async detectProfile(file) {
      if (!file || typeof file.slice !== 'function' || !Number.isFinite(file.size)) {
        throw new Error('유효한 바이너리 File/Blob 객체가 아닙니다.');
      }

      const profiles = this._getCycProfiles();
      const sentinelLimit = this._getSentinelLimit();
      let diag = {
        rem: Math.max(0, file.size - (profiles[0]?.headerBytes ?? 480)),
        validCount: 0,
        sampleCount: 0,
        sampleV: '-',
        sampleTemp: '-',
        sampleTime: '-'
      };
      let bestValidScore = -1;

      for (const profile of profiles) {
        const layout = this._computeRecordLayout(file.size, profile);
        if (!layout.valid) {
          if (bestValidScore < 0) {
            diag.rem = layout.remAfterHeader;
          }
          continue;
        }

        const { validation } = profile;
        const { headerBytes, recordBytes, totalRecords } = layout;
        const sampleCount = Math.min(validation?.sampleRecords || 30, totalRecords);
        const sliceEnd = headerBytes + sampleCount * recordBytes;
        const buf = await file.slice(headerBytes, sliceEnd).arrayBuffer();
        const view = new DataView(buf);

        const [vMin, vMax] = validation?.voltageRange || [0, 6];
        const [tMin, tMax] = validation?.tempRange || [-40, 120];
        const minStepTime = validation?.minStepTime ?? 0;
        const minActiveVoltage = validation?.minActiveVoltage ?? 0.01;
        const minValidRatio = validation?.minValidRatio ?? 0.7;

        let validCount = 0;
        let hasActiveVoltage = false;
        const sampleVs = [];
        const sampleTemps = [];
        const sampleTimes = [];

        for (let i = 0; i < sampleCount; i++) {
          const rec = this._decodeRecord(view, i * recordBytes, profile, sentinelLimit);
          if (i < 3) {
            sampleVs.push(rec.voltage);
            sampleTemps.push(rec.temp);
            sampleTimes.push(rec.timeSec);
          }

          const timeOk = rec.timeSec !== null && rec.timeSec >= minStepTime;
          const voltOk = rec.voltage !== null && rec.voltage >= vMin && rec.voltage <= vMax;
          const tempOk = rec.temp === null || (rec.temp >= tMin && rec.temp <= tMax);

          if (timeOk && voltOk && tempOk) {
            validCount++;
            if (rec.voltage > minActiveVoltage) {
              hasActiveVoltage = true;
            }
          }
        }

        const validRatio = sampleCount > 0 ? (validCount / sampleCount) : 0;
        if (validRatio >= minValidRatio && hasActiveVoltage) {
          return {
            profile,
            totalRecords,
            effectiveTailBytes: layout.effectiveTailBytes,
            remAfterHeader: layout.remAfterHeader,
            validRatio,
            fileSize: file.size
          };
        }

        if (validCount > bestValidScore) {
          bestValidScore = validCount;
          diag = {
            rem: layout.remAfterHeader,
            validCount,
            sampleCount,
            sampleV: this._fmtDiagList(sampleVs, 3),
            sampleTemp: this._fmtDiagList(sampleTemps, 1),
            sampleTime: this._fmtDiagList(sampleTimes, 2)
          };
        }
      }

      throw new Error(
        `.cyc 바이너리 포맷 불일치 (fileSize=${file.size}B, rem=${diag.rem}B, valid=${diag.validCount}/${diag.sampleCount}, sampleV=[${diag.sampleV}], sampleTemp=[${diag.sampleTemp}], sampleTime=[${diag.sampleTime}])`
      );
    },

    _classifyStepKind(peakAbsCurrent, lastNonZeroCurrent, endCurrent) {
      const thr = PARSER_SCHEMA.stepKindRules?.currentSignThreshold ?? 0.02;
      const cur = Math.abs(endCurrent ?? 0) >= thr ? endCurrent : lastNonZeroCurrent;
      if (peakAbsCurrent < thr || cur === null || cur === undefined) return 'REST';
      return cur >= 0 ? 'CHARGE' : 'DISCHARGE';
    },

    async indexFile(file, onProgress = null) {
      const detected = await this.detectProfile(file);
      const { profile, totalRecords } = detected;
      const { headerBytes, recordBytes, fields, endianness } = profile;
      const littleEndian = endianness !== 'big';
      const sentinelLimit = this._getSentinelLimit();
      const thr = PARSER_SCHEMA.stepKindRules?.currentSignThreshold ?? 0.02;
      const chunkRecords = Math.max(1, this.CHUNK_RECORDS);

      const stepRanges = [];
      let curStep = null;
      let prevStepTime = null;
      let processedRecords = 0;

      if (typeof onProgress === 'function') onProgress(0);

      while (processedRecords < totalRecords) {
        const count = Math.min(chunkRecords, totalRecords - processedRecords);
        const byteStart = headerBytes + processedRecords * recordBytes;
        const byteEnd = byteStart + count * recordBytes;
        const chunkBuf = await file.slice(byteStart, byteEnd).arrayBuffer();
        const view = new DataView(chunkBuf);

        for (let i = 0; i < count; i++) {
          const recIdx = processedRecords + i;
          const base = i * recordBytes;
          const stepTime = this._readField(view, base, fields.stepTime, littleEndian, sentinelLimit);
          const voltage = this._readField(view, base, fields.voltage, littleEndian, sentinelLimit);
          const current = this._readField(view, base, fields.current, littleEndian, sentinelLimit);
          const capacity = this._readField(view, base, fields.capacity, littleEndian, sentinelLimit);
          const temp = this._readField(view, base, fields.temp, littleEndian, sentinelLimit);

          const isBoundary = curStep === null ||
            (stepTime !== null && prevStepTime !== null && stepTime < prevStepTime - 1e-6);

          if (isBoundary) {
            if (curStep) {
              curStep.kind = this._classifyStepKind(
                curStep._peakAbsCurrent,
                curStep._lastNonZeroCurrent,
                curStep.endCurrent
              );
              delete curStep._peakAbsCurrent;
              delete curStep._lastNonZeroCurrent;
              stepRanges.push(curStep);
            }
            const absCur = Math.abs(current ?? 0);
            curStep = {
              stepIndex: stepRanges.length + 1,
              startRecord: recIdx,
              endRecord: recIdx,
              recordCount: 1,
              startTimeSec: stepTime,
              endTimeSec: stepTime,
              endVoltage: voltage,
              endCurrent: current,
              endCapacity: capacity,
              endTemp: temp,
              kind: 'REST',
              _peakAbsCurrent: absCur,
              _lastNonZeroCurrent: absCur >= thr ? current : null
            };
          } else {
            curStep.endRecord = recIdx;
            curStep.recordCount += 1;
            if (stepTime !== null) curStep.endTimeSec = stepTime;
            if (voltage !== null) curStep.endVoltage = voltage;
            if (current !== null) {
              curStep.endCurrent = current;
              const absCur = Math.abs(current);
              if (absCur > curStep._peakAbsCurrent) curStep._peakAbsCurrent = absCur;
              if (absCur >= thr) curStep._lastNonZeroCurrent = current;
            }
            if (capacity !== null) curStep.endCapacity = capacity;
            if (temp !== null) curStep.endTemp = temp;
          }

          if (stepTime !== null) prevStepTime = stepTime;
        }

        processedRecords += count;
        if (typeof onProgress === 'function') {
          const pct = Math.min(100, Math.round((processedRecords / totalRecords) * 100));
          onProgress(pct);
        }
      }

      if (curStep) {
        curStep.kind = this._classifyStepKind(
          curStep._peakAbsCurrent,
          curStep._lastNonZeroCurrent,
          curStep.endCurrent
        );
        delete curStep._peakAbsCurrent;
        delete curStep._lastNonZeroCurrent;
        stepRanges.push(curStep);
      }

      if (typeof onProgress === 'function') onProgress(100);

      return {
        profileId: profile.id,
        profile,
        fileName: file.name || '',
        fileSize: file.size,
        totalRecords,
        stepRanges
      };
    },

    _decimateMinMax(points, maxPoints) {
      const n = points.length;
      if (n <= maxPoints || maxPoints < 3) {
        return maxPoints >= n ? points : points.slice(0, maxPoints);
      }

      const selected = new Set([0, n - 1]);
      const innerCount = n - 2;
      const bucketBudget = Math.max(1, Math.floor((maxPoints - 2) / 2));
      const bucketSize = innerCount / bucketBudget;

      for (let b = 0; b < bucketBudget; b++) {
        const bStart = 1 + Math.floor(b * bucketSize);
        const bEnd = Math.min(n - 2, Math.floor((b + 1) * bucketSize));
        if (bStart > bEnd) continue;

        let minIdx = -1;
        let maxIdx = -1;
        let minV = Infinity;
        let maxV = -Infinity;

        for (let i = bStart; i <= bEnd; i++) {
          const v = points[i].voltage;
          if (v !== null && Number.isFinite(v)) {
            if (v < minV) { minV = v; minIdx = i; }
            if (v > maxV) { maxV = v; maxIdx = i; }
          }
        }

        if (minIdx === -1) {
          selected.add(bStart);
        } else {
          selected.add(minIdx);
          selected.add(maxIdx);
        }
      }

      const indices = Array.from(selected).sort((a, b) => a - b);
      if (indices.length > maxPoints) {
        return indices.slice(0, maxPoints - 1).concat(n - 1).map(idx => points[idx]);
      }
      return indices.map(idx => points[idx]);
    },

    async readRange(file, startRecord, endRecord, options = {}) {
      const detected = options.profile
        ? {
            profile: options.profile,
            totalRecords: this._computeRecordLayout(file.size, options.profile).totalRecords
          }
        : await this.detectProfile(file);

      const { profile, totalRecords } = detected;
      if (totalRecords <= 0) return [];

      const s = Math.max(0, Math.floor(Number(startRecord) || 0));
      const e = Math.min(totalRecords - 1, Math.floor(Number(endRecord ?? (totalRecords - 1))));
      if (s > e) return [];

      const { headerBytes, recordBytes } = profile;
      const byteStart = headerBytes + s * recordBytes;
      const byteEnd = headerBytes + (e + 1) * recordBytes;
      const buf = await file.slice(byteStart, byteEnd).arrayBuffer();
      const view = new DataView(buf);
      const sentinelLimit = this._getSentinelLimit();
      const count = e - s + 1;

      const points = new Array(count);
      for (let i = 0; i < count; i++) {
        points[i] = this._decodeRecord(view, i * recordBytes, profile, sentinelLimit);
      }

      const maxPoints = Number.isFinite(Number(options.maxPoints)) && Number(options.maxPoints) > 0
        ? Math.floor(Number(options.maxPoints))
        : 2000;

      return points.length > maxPoints ? this._decimateMinMax(points, maxPoints) : points;
    }
  };

  global.CycleDashboard = global.CycleDashboard || {};
  global.CycleDashboard.CycParser = CycParser;
})(typeof window !== 'undefined' ? window : globalThis);
