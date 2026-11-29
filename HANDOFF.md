# HANDOFF.md — Antigravity ↔ VS Code Copilot 작업 인수인계 일지

> **사용법**:
> - **작업 시작 시**: AI에게 `"HANDOFF.md 확인하고 이어서 작업하자"` 라고 지시하면 이전 맥락을 자동 파악합니다.
> - **작업 종료 시**: `node build.js` · `node tests/verify-dist.js` 통과 후 아래 **현재 상태 요약**과 **세션 작업 일지**에 변경 내역을 추가하세요.
> - **주의**: 본 저장소는 Public이므로 사내 기밀 셀 모델명, 원시 시험 수치, 데이터 파일명은 기록하지 마세요.

---

## 현재 상태 요약 (Current Baseline)

- **버전**: `v2.0.0` (`package.json`)
- **최종 빌드 산출물**: `dist/cycle-dashboard-v2.html` (`270.1 KB`, `rulesHash=761c52a4dcd8`)
- **검증 상태**:
  - `node build.js`: 통과 (4개 게이트 정상)
  - `node tests/verify-dist.js`: 8/8 스위트 통과
- **Git / 동기화 상태**:
  - `main...origin/main` 최신 동기화 상태 (`[2026-11-29 #1]` ~ `#5` 전체 반영)

---

## 다음 작업 후보 (Next TODO)

- [ ] 회사 PC에서 `git pull` 후 실제 `StepEnd.csv` 파일로 신규 우측 속성 패널(`차트/축 표시 설정`, HITL 셀 표시명, 자동 축 범위 규칙, `Aa` 글씨 크기 팝오버, 범례 커스텀 텍스트, 3x PNG 복사) 실데이터 테스트 및 피드백 반영
- [ ] (향후 확장) `src/rules/parser-schemas.js`, `pattern-rules.js`, `chart-presets.js` 에 예약된 Level 2/3 슬롯(`.cyc` 120B, `.cts` 172B, 1-Cycle 프로파일, V-Q 프로파일) 구현 여부 결정

---

## 세션 작업 일지 (최신순)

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
