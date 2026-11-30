# HANDOFF.md — Antigravity ↔ VS Code Copilot 작업 인수인계 일지

> **사용법**:
> - **작업 시작 시**: AI에게 `"HANDOFF.md 확인하고 이어서 작업하자"` 라고 지시하면 이전 맥락을 자동 파악합니다.
> - **작업 종료 시**: `node build.js` · `node tests/verify-dist.js` 통과 후 아래 **현재 상태 요약**과 **세션 작업 일지**에 변경 내역을 추가하세요.
> - **주의**: 본 저장소는 Public이므로 사내 기밀 셀 모델명, 원시 시험 수치, 데이터 파일명은 기록하지 마세요.

---

## 현재 상태 요약 (Current Baseline)

- **버전**: `v2.0.0` (`package.json`)
- **최종 빌드 산출물**: `dist/cycle-dashboard-v2.html` (`380.3 KB`, `rulesHash=d6c8481787ce`)
- **검증 상태**:
  - `node build.js`: 통과 (4개 게이트 정상, `4 rules + 7 core + 1 css`)
  - `node tests/verify-dist.js`: 12/12 스위트 통과
- **Git / 동기화 상태**:
  - `origin/main` 동기화 완료 (`[2026-11-29 #6]` ~ `#14` 커밋·푸시 반영)

---

## 다음 작업 후보 (Next TODO)

- [ ] **Step 2-2**: `CycParser` 기반 지정 시점 DCIR(RPT 펄스 구간) 및 1-Cycle 시계열 / V-Q 프로파일 차트 구현 (`ui-controller.js`, `chart-renderer.js`, `template.html`, `chart-presets.js` 연계)
- [ ] 회사 PC에서 `git pull` 후 실제 `StepEnd.csv` / `.cyc` 파일 실데이터 테스트 및 피드백 반영

---

## 세션 작업 일지 (최신순)

### [2026-11-29 #14] `.cyc` "바이너리 포맷 불일치" 진단·수정 (테일 유연화 · 초기화 레코드 허용 · 상세 진단 메시지) (`Antigravity`)
- **수정 파일**: `src/rules/parser-schemas.js`, `src/core/cyc-parser.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - `parser-schemas.js`: `cycProfiles` 초기 검증 샘플 수를 `10` → `30` (`minValidRatio: 0.7`) 로 완화하고 `pne_cyc_120b_h480_i32_mv` (Int32 밀리단위 `1e-3`) 프로파일 후보 추가
  - `cyc-parser.js`:
    - `_computeRecordLayout(fileSize, profile)` 도입: `(fileSize - 480 - 44) % 120 === 0` 고정 검사를 제거하고 `tailBytes = 0` 또는 `120B` 미만의 가변 테일(`remAfterHeader`)에서도 `totalRecords = Math.floor((fileSize - headerBytes - effectiveTailBytes) / recordBytes)` 로 안전 계산 (`readRange` 동일 적용)
    - `detectProfile()`: 앞부분 최대 30개 레코드를 샘플링해 유효 비율 `>= 70%` (`stepTime >= 0`, `V 0~6V`, 온도 미연결 `null` 또는 `-40~120℃`) 및 활성 전압(`> 0.01V`) 충족 시 통과하도록 개선
    - 프로파일 매칭 실패 시 `fileSize`, `rem`, `valid`, `sampleV`, `sampleTemp`, `sampleTime` 실측 값을 포함한 상세 진단 에러 메시지 출력
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (12/12 PASS — `tailBytes = 0` + 초반 2행 초기화/무효 레코드 혼합 케이스, 불일치 시 상세 진단 필드 출력 검증 포함)

### [2026-11-29 #13] Step 2-1B-3: `.cyc` / `StepEnd.csv` 통합 입력 UI · 셀 카드 페어링 상태 · `.cdat` 자동 재연결 (`Antigravity`)
- **수정 파일**: `src/template.html`, `src/styles/dashboard.css`, `src/core/ui-controller.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - **통합 입력 및 드롭존 확장**: `template.html` 의 `+ StepEnd.csv 추가` 버튼을 **`+ 데이터 추가 (CSV / .cyc)`** 로 변경하고 `accept=".csv,.txt,.cyc"` 및 개별 연결용 히든 입력(`#linkCsvFileInput`, `#linkCycFileInput`) 추가. 중앙 빈 그래프 드롭존·전역 드롭 오버레이·드롭 필터(`/\\.(csv|txt|cyc)$/i`)를 통합 안내로 확장
  - **`FilePairer` + `CycParser` 투입 흐름 (`ingestFiles`)**:
    - `pairs`(CSV + `.cyc` 동시 투입): HITL 모달에 페어링된 `.cyc` 메타 표시 후 확정 시 `attachAndIndexCyc()` 로 경량 인덱싱 및 `mapStepsToCyc()` 교차 검증 수행(`linkedFiles` 및 `dataset.cycState` 기록)
    - `csvOnly` / `cycOnly`: 기존 로드 셀(또는 `.cyc` 단독 셀)과 파일명이 매칭(`FilePairer.isMatchingFileName`)되면 자동 연결·HITL 승격하고, 매칭되는 셀이 없는 `.cyc` 는 **`.cyc 단독 셀`** (`records: []`)로 등록해 인덱싱
  - **좌측 셀 카드 연결 상태 UI (`renderCellList`)**: 각 셀 카드 하단 `.cell-link-row` 에 `CSV ✓` / `[+ CSV 연결]`, `CYC ✓`(교차 검증 상태 `verified`/`partial`/`mismatch` 색상 및 상세 툴팁) / `CYC 인덱싱 xx%...` / `[+ .cyc 연결]`(원본 파일명 툴팁 포함) 배지 및 1클릭 연결 버튼 추가
  - **`.cdat` 프로젝트 열기 자동 재연결 (`autoReconnectCycFromWorkFolder`)**: 작업 폴더 핸들이 연결된 상태에서 `.cdat` 복원 시 `linkedFiles.cycFileName` 과 일치하는 `.cyc` 파일을 작업 폴더에서 탐색해 자동 재연결·인덱싱(폴더 미지정 또는 파일 부재 시 에러 없이 복원 후 1클릭 `[+ .cyc 연결]` 안내)
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (12/12 PASS — DOM 마크업 확장, `attachAndIndexCyc` 합성 `.cyc` 인덱싱, 모의 작업 폴더 핸들 기반 `.cdat` 복원 자동 재연결 검증 포함)

### [2026-11-29 #12] Step 2-1B-2: `StepEnd.csv` ↔ `.cyc` 자동 페어링 및 스텝 경계 매핑/교차 검증 코어 (`Antigravity`)
- **신규 파일**: `src/core/file-pairer.js` (`CycleDashboard.FilePairer`)
- **수정 파일**: `build.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html` *(UI/차트 파일 `ui-controller.js`, `chart-renderer.js`, `template.html`, `dashboard.css` 미수정)*
- **주요 변경**:
  - `FilePairer.normalizeStem(fileName)` / `isMatchingFileName(csvName, cycName)`: 경로·확장자·`_StepEnd`/`-StepEnd`/`StepEnd` 접미사(대소문자 무관)를 제거한 정규화 키 비교 헬퍼 구현 (`.cdat` 프로젝트 재연결 및 자동 매칭 공용)
  - `FilePairer.pairFiles(files)`: 혼합 투입된 `.csv`/`.txt` 와 `.cyc` 파일을 `{ pairs: [{ key, csvFile, cycFile }], csvOnly, cycOnly }` 구조로 자동 분류
  - `FilePairer.mapStepsToCyc(cycles, cycIndex)`: CSV 스텝 행과 `.cyc` `stepRanges` 를 1:1 매핑(개수 미세 불일치 시 `stepKind` + `stepTimeSec`/`endTimeSec` + 전압 유사도 기반 룩어헤드 순차 정렬로 복구)하고, 초반 최대 5개 유효 스텝의 종단 전압(`±0.05V`)·전류(`±0.1A` 또는 `±5%`) 교차 검증(`verified` / `partial` / `mismatch`) 및 `byTotalCycle` / `byCurCycle` 고속 레코드 조회 목차(`startRecord`, `endRecord`, `steps`) 반환
  - `build.js`: `MANIFEST.core` 에 `src/core/file-pairer.js` 추가 및 `FilePairer` 존재 검증 추가
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (11/11 PASS — 파일명 자동 페어링 및 단독 CSV/CYC 분리, 정확 1:1 `verified` 매핑 및 `byTotalCycle`/`byCurCycle` 레코드 경계, 후단 여유 스텝 1개 추가 시 룩어헤드 복구, 전압 `+1.5V` 왜곡 시 `mismatch` 판정 검증)

- **신규 파일**: `src/core/cyc-parser.js` (`CycleDashboard.CycParser`)
- **수정 파일**: `src/rules/parser-schemas.js`, `build.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html` *(UI/차트 파일 `ui-controller.js`, `chart-renderer.js`, `template.html`, `dashboard.css` 미수정)*
- **주요 변경**:
  - `parser-schemas.js`: `binaryFormats.cyc120B.enabled = true` 활성화 및 확장 가능한 `cycProfiles` 배열(`pne_cyc_120b_h480` Float32 1순위, `pne_cyc_120b_h480_i32` Int32 2순위) 정의 (`header 480B / record 120B / tail 44B / little-endian`, offset `48/60/64/68/84(92,96)/108`, offset `112` 장비 Impedance 완전 배제)
  - `CycParser.detectProfile(file)`: `(fileSize - headerBytes - tailBytes) % recordBytes === 0` 및 초기 10개 레코드 물리량(`V: 0~6V`, `Temp: -40~120℃`, `stepTime ≥ 0`) 검증, 불일치 시 명확한 에러 throw
  - `CycParser.indexFile(file, onProgress)`: `120 × 100000` 바이트(12MB) 레코드 정렬 `File.slice()` 청크 스트리밍으로 `stepTime` 리셋 경계를 탐지해 경량 `stepRanges` 목차만 생성(원본 버퍼 미보유, 0~100% 진행률 콜백)
  - `CycParser.readRange(file, startRecord, endRecord, options)`: 요청 바이트 구간만 `File.slice()`로 파싱하고 `maxPoints`(기본 `2000`) 초과 시 양끝점 및 구간 Min/Max 전압 피크 보존 다운샘플링 적용 (`NaN` / `±1e10` 초과 센티넬 → `null`)
  - `build.js`: `MANIFEST.core`에 `src/core/cyc-parser.js` 등록 및 `CycParser` 계약 검증 추가
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (10/10 PASS — 합성 480B+2500×120B+44B `.cyc` Blob 대상 `detectProfile`, 3개 스텝 경계 탐지, `readRange` Min/Max 피크 다운샘플링, `NaN`/센티넬 `null` 처리, `wattHour` 보조 오프셋 `92` 폴백, 오프셋 `112` 배제, 포맷 불일치 에러 검증)

### [2026-11-29 #10] Level 2-1A: 작업 폴더 지정 및 프로젝트(`.cdat`) 저장/복원 체계 구축 (`Antigravity`)
- **신규 파일**: `src/core/project-manager.js` (`CycleDashboard.ProjectManager`)
- **수정 파일**: `build.js`, `src/template.html`, `src/styles/dashboard.css`, `src/core/ui-controller.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - **작업 폴더 지정 UX**: 앱 최초 시작 시 `#workFolderModal` (`[작업 폴더 선택]` / `[나중에 지정]`) 안내 및 좌측 패널 최상단 `.work-folder-bar` (폴더명 + `[폴더 지정/변경]`) 추가
  - **File System Access API + 안전 폴백**: `window.showDirectoryPicker({ mode: 'readwrite' })` 지원 시 폴더 핸들로 직접 `.cdat` 읽기/쓰기, `file://` 또는 미지원 환경에서는 에러 없이 표준 파일 다운로드/선택 방식으로 자동 폴백
  - **`.cdat` 프로젝트 저장/복원 (`schema: "pne-cycle-project-v2"`)**: 글로벌 헤더에 `[프로젝트 열기]` / `[프로젝트 저장]` 추가. 원본 CSV 행(`parsed.rows`)을 제외한 `workspace`, `datasets`(`config`, `records`, `linkedFiles`), `charts`(스타일·범례·타이포·뷰 전체) 경량 직렬화 및 복원 구현 (원본 CSV 없이 그래프 편집·지표 전환·PNG 복사 즉시 동작, `linkedFiles` 좌측 패턴 요약 카드 표시)
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (9/9 PASS — `.cdat` 왕복 직렬화/복원, 무원본 렌더링/3x 내보내기, 누락 필드 폴백 및 잘못된 스키마 거부 검증 포함)

### [2026-11-29 #9] 3x PNG 내보내기 표준 고정 크기 · 여백 최적화 · 상단 범례 잘림 방지 (`Antigravity`)
- **배경**: 브라우저 창 크기/화면 분할에 따라 PNG 복사본의 크기·글자 비율이 변하고 여백 과다 또는 상단 범례 잘림이 발생하던 문제 해결
- **수정 파일**: `src/rules/chart-presets.js`, `src/core/chart-renderer.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - `chart-presets.js`: `EXPORT_PLOT_SIZES` 추가 (`4:3` `520×390`, `1:1` `440×440`, `16:9` `576×324`, `free` `520×390`)
  - `ChartRenderer.render(exportScale)`: `isExport` 시 브라우저 창 크기를 무시하고 표준 Plot 크기 + 폰트·Y2축·상단 범례 줄바꿈(`_layoutTopLegendRows`) 기반 최소 안전 여백(`padLeft`/`padRight`/`padTop`/`padBottom`)을 계산해 언제나 일정한 크기와 글자 비율로 출력 (불필요한 좌우 여백 제거, 상단 범례·축 제목 잘림 방지)
  - 화면(`!isExport`) 렌더링에도 `_layoutTopLegendRows()` 실제 폭 측정 줄바꿈 반영
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (8/8 PASS — 창 크기 `320×240` vs `1600×900` 동일 내보내기 크기 및 다중 행 상단 범례 `y >= 8` 검증 포함)

### [2026-11-29 #8] 범례 기본 위치(차트 우상(내부))·명칭 개편 및 `Aa` 글씨 크기 기본값 저장 (`Antigravity`)
- **수정 파일**: `src/rules/chart-presets.js`, `src/core/chart-renderer.js`, `src/template.html`, `src/styles/dashboard.css`, `src/core/ui-controller.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - 범례 기본 위치를 `inside-tr` (`차트 우상(내부)`)로 변경하고, 위치 옵션 명칭을 `차트 우상(내부)` / `차트 좌상(내부)` / `차트 우하(내부)` / `차트 좌하(내부)` / `차트 상단(외부)` 로 통일
  - `Aa` 팝오버 하단에 **`기본값 저장`** 버튼 추가 → 현재 차트의 `축 제목`/`축 눈금`/`범례` 글씨 크기를 `localStorage`(`pne_cycle_dash_prefs_v2`)에 저장해 이후 새로 생성되는 그래프에만 자동 반영(기존 다른 그래프에는 미영향)
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (8/8 PASS)

### [2026-11-29 #7] 기본 셀 색상 검/빨/파/녹/주 순서 변경 및 기본/RGB 색상 팝오버 (`Antigravity`)
- **수정 파일**: `src/rules/chart-presets.js`, `src/core/data-utils.js`, `src/template.html`, `src/styles/dashboard.css`, `src/core/ui-controller.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - `palette` 기본 순서 변경: 검정(`#111827`) → 빨강(`#DC2626`) → 파랑(`#2563EB`) → 초록(`#16A34A`) → 주황(`#EA580C`) → 보라 → 청록 → 회색
  - `quickColorSwatches` 10색 및 `<datalist id="mainColorDatalist">` 추가 (Y2 전용 색상 피커에도 연결)
  - 좌측 셀 목록의 색상 버튼(`.cell-color-btn`) 클릭 시 플로팅 색상 팝오버(`#colorPickerPopover`) 오픈 → 기본 메인 10색 원클릭 선택 + `RGB 직접 선택` 제공
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (8/8 PASS)

### [2026-11-29 #6] 좌/우 사이드 패널 드래그 너비 조절 추가 (`Antigravity`)
- **수정 파일**: `src/template.html`, `src/styles/dashboard.css`, `src/core/ui-controller.js`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - `#leftResizer`, `#rightResizer` 세로 드래그 핸들 추가 (`.workspace` 의 10px 간격 유지, 호버/드래그 시 그립 하이라이트)
  - 좌(`200~440px`)·우(`240~480px`) 너비 드래그 조절(가운데 패널 최소 `340px` 보장), 드래그 중 `requestAnimationFrame` 실시간 차트 리드로우
  - 핸들 더블클릭 시 기본 너비(`252px` / `296px`) 복원, `localStorage`(`pne_cycle_dash_prefs_v2`) 영속 저장, 접기(`.collapsed`) 시 리사이저 비활성화
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (8/8 PASS)

### [2026-11-29 #5] 자동 축 범위 규칙 · `Aa` 글씨 크기 팝오버 · 범례 텍스트 커스텀 (`Antigravity`)
- **수정 파일**: `src/rules/chart-presets.js`, `src/core/chart-renderer.js`, `src/template.html`, `src/styles/dashboard.css`, `src/core/ui-controller.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - **자동 축 범위 규칙** (`ChartRenderer.computeAutoXBounds` / `computeAutoY1Bounds` / `computeAutoY2Bounds`):
    - X축: `0` ~ 데이터 최대 Cycle `100` 단위 올림 (예: 310 → `400`)
    - Y1축 (`Retention` / `Capacity` / `Energy`): `min=0` 고정, `max`는 `최대값 × 1.10` 이상을 깔끔한 단위(Retention `5`/`10`, Cap/Eng `0.5`/`1`/`5`/`10`)로 올림
    - Y2축 (`DCIR` / `DCIR Growth` / `온도`): 실제 데이터 범위 기준 자동 계산하되 최고값이 플롯 높이 `50%` 이하에 위치하도록 상한 확장(Y1/Y2 중첩 방지)
  - **`Aa` 글씨 크기 팝오버 (안 A)**: 차트 카드 헤더에 `Aa` 버튼 배치 → `축 제목(9~18px)`, `축 눈금(8~16px)`, `범례(9~14px, 우측 패널 입력과 양방향 동기화)` `▼/▲` 스텝 조절 및 `기본값 초기화` 제공 (3x PNG 복사 동일 반영)
  - **범례 텍스트 직접 편집**: 우측 `[④ 범례(Legend) 설정]` 에 셀·`RPT Ref.`·`Y2` 별 커스텀 범례 입력란 및 `[텍스트 초기화]` 버튼 추가 (비워두면 자동 이름 사용, 차트별 독립 저장)
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (8/8 PASS)

### [2026-11-29 #4] 크로스 툴 협업 · 컨텍스트 공유 체계 구축 (`Antigravity`)
- **목적**: 집(Antigravity) ↔ GitHub ↔ 회사 PC(VS Code Copilot) 간 작업 이력/규칙 자동 공유
- **생성 파일**:
  - `.gitattributes`: PC 간 LF 줄바꿈 통일 및 이미지 바이너리 처리
  - `AGENTS.md`: Antigravity 및 에이전트 공통 아키텍처·도메인 원칙·핸드오프 규칙
  - `.github/copilot-instructions.md`: VS Code Copilot 자동 로드용 지침 (`AGENTS.md` 및 `HANDOFF.md` 참조)
  - `HANDOFF.md`: 현재 베이스라인 및 세션별 변경 일지
- **비고**: 커밋/푸시는 사용자 직접 요청 시 진행 예정

### [2026-11-29 #3] 우측 `그래프 속성` 패널 컴팩트 · 가로 배치 최적화 (`Antigravity`)
- **배경**: `차트/축 표시 설정` 탭 세로 길이 단축 요청
- **수정 파일**: `src/styles/dashboard.css`, `src/template.html`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - `.right-panel` 입력칸/셀렉트 높이 `25px` (상하 여백 유지), 섹션 패딩/간격 축소
  - `.inline-row`, `.inline-field`, `.inline-field.compact-num` 추가해 `Min/Max`, `두께`, `크기`, `범례 글자 크기`, `비율/프리셋`, `Y2 색상` 등을 가로 1줄 배치로 전환
  - `② X·Y1·Y2 축 제목·범위` 헤더가 `[축·제목 초기화]` 버튼 옆에서 말줄임(`...`)되지 않도록 조정
- **검증**: `node build.js` 및 `node tests/verify-dist.js` (8/8 PASS)

### [2026-11-29 #2] 우측 패널 개편 · 축/범례/선 스타일링 · HITL 표시명 설정 (`Antigravity`)
- **수정 파일**: `src/rules/chart-presets.js`, `src/template.html`, `src/styles/dashboard.css`, `src/core/chart-renderer.js`, `src/core/ui-controller.js`, `tests/verify-dist.js`, `dist/cycle-dashboard-v2.html`
- **주요 변경**:
  - `chart-presets.js`: `AXIS_TITLE_PRESETS` (`en_short`, `en_full`, `ko`), `DEFAULT_CHART_STYLE`, `DEFAULT_LEGEND_CONFIG` 추가
  - 우측 탭 명칭 변경: `지표/데이터 설정`, `차트/축 표시 설정` (① 차트 기본 ② X/Y1/Y2 축 제목·범위 ③ 선·마커·색상 스타일 ④ 범례 설정)
  - HITL 모달(`#hitlModal`): 상단 `셀 표시명 (범례명)` 입력란(`#hitlDisplayNameInput`) 및 하단 `기본 축 제목 스타일`(`#hitlAxisPresetSelect`) 추가
  - `ChartRenderer`: 커스텀 축 제목, 선 형태(`solid`/`dashed`/`dotted`/`none`), 마커(`none`/`circle`/`square`/`diamond`), Y2 전용 색상 모드(Y2 축 눈금·제목 연동), 범례 숨김 및 플롯 내부 4모서리(`inside-tr/tl/br/bl`) 박스 렌더링 및 `render(3)` 3x PNG 일관 출력 구현
  - `UiController`: 차트별 독립 상태(`axisTitlePreset`, `axisTitles`, `style`, `legend`) 관리 및 즉시 `redrawSingleChart()` 반영
- **검증**: `node build.js` + `node tests/verify-dist.js` (8/8 PASS) + 로컬 HTTP 브라우저 E2E (콘솔 에러 0건, PNG 복사 토스트, 축 초기화 확인)

### [2026-11-29 #1] v2 모듈화 · 빌드 파이프라인 · GitHub 초기 연동 (`Antigravity`)
- **커밋**: `ebdeadf` (`main...origin/main`)
- **주요 내용**:
  - `src/rules/*`, `src/core/*`, `src/styles/dashboard.css`, `src/template.html`, `build.js`, `tests/verify-dist.js` 구축
  - `.gitignore` (시험 데이터 확장자 및 `dist/cycle-dashboard-v1.html` 제외) 및 `README.md` 작성, `origin` 최초 푸시 완료

---

## 새 세션 기록 템플릿 (복사용)

```markdown
### [YYYY-MM-DD #N] 작업 제목 (`VS Code Copilot` 또는 `Antigravity`)
- **수정 파일**: `src/...`
- **주요 변경**:
  - ...
- **검증**: `node build.js` / `node tests/verify-dist.js` 결과
- **다음 작업 (TODO)**:
  - ...
```
