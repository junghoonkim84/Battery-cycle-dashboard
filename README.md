# Battery Cycle Evaluation Dashboard (v2.0.0)

PNE 충방전기 `StepEnd.csv` 데이터로부터 **사이클 수명(Capacity / Energy Retention)** 과 **RPT 기반 DCIR(직류내부저항)** 을 자동 분석하고, 연구 보고서·PPT 붙여넣기용 고해상도(`3x` HiDPI) 차트와 정제 데이터를 생성하는 **100% 오프라인 독립형 단일 HTML 대시보드**입니다.

개발 및 규칙 관리는 VS Code 환경에 맞춰 `src/rules/*` 와 `src/core/*` 로 모듈화되어 있으며, Node.js 내장 모듈만 사용하는 `build.js` 를 통해 단일 배포 파일(`dist/cycle-dashboard-v2.html`)로 병합·검증됩니다.

---

## 1. 주요 산출물

| 파일 | 설명 |
| :--- | :--- |
| `dist/cycle-dashboard-v2.html` | **최신 빌드 산출물 (v2.0.0)**. 외부 CDN·서버 없이 브라우저에서 단독 실행 가능한 단일 HTML 파일 |
| `dist/cycle-dashboard-v1.html` | 이전 Level 1 단일 파일 아카이브 (로컬 전용, `.gitignore` 로 Git 업로드 제외) |

---

## 2. 폴더 구조 및 모듈 아키텍처

```text
Battery cycle dashboard/
├── .gitignore                    # 원본 시험 데이터(*.csv, *.cyc, *.cts 등) 및 v1 아카이브 추적 제외
├── package.json                  # 프로젝트 메타데이터 (v2.0.0) 및 build/test/check 스크립트 (외부 의존성 0개)
├── build.js                      # src/* 병합 · 4단계 정적/구문/런타임 검증 · dist/cycle-dashboard-v2.html 생성기
├── README.md                     # 앱 실행, 아키텍처 구조, VS Code 검증 및 유지보수 안내
├── dist/
│   ├── cycle-dashboard-v1.html   # 로컬 전용 v1 아카이브 (.gitignore 제외)
│   └── cycle-dashboard-v2.html   # build.js로 생성되는 최종 배포용 단일 HTML (Git 추적 대상)
├── src/
│   ├── template.html             # HTML 골격 및 플레이스홀더 ({{TITLE_VERSION}}, {{STYLES}}, {{SCRIPTS}} 등)
│   ├── styles/
│   │   └── dashboard.css         # 3단 박스 레이아웃, 세로 블록 HITL 모달, 반응형 차트 스타일
│   ├── rules/                    # 분리 관리 영역 → window.CYCLE_RULES 등록
│   │   ├── parser-schemas.js     # CSV 컬럼 별칭, 단위 환산, Impedance 블랙리스트, Sentinel/인코딩 규칙, Level 2/3 슬롯
│   │   ├── pattern-rules.js      # 단기 펄스 임계값, 초기 1회성 사이클 RPT 제외, 충전 모드 규칙, 확장 패턴 슬롯
│   │   ├── metric-formulas.js    # DCIR(|V1-V0|/|I1-I0|*1000), DCIR 증가율, Retention, Spec 기본값, Y1/Y2 지표 정의
│   │   └── chart-presets.js      # 차트 팔레트(6색), 기본 종횡비(4:3), Y2 축 레이블, 차트 유형 프리셋
│   └── core/                     # 통합 코어 엔진 → window.CycleDashboard 등록
│       ├── data-utils.js         # UTF-8/CP949(EUC-KR) 자동 디코딩, 안전 숫자 파싱, 시간 변환, Nice 축 스케일링
│       ├── engine-pipeline.js    # CsvParser, PatternAnalyzer, TemplateMatcher, CycleAggregator
│       ├── chart-renderer.js     # Canvas 2D 이중 Y축 렌더러, EoL 선, 드래그 줌, 3x PNG 복사, destroy() 누수 방지
│       └── ui-controller.js      # 3단 멀티 차트 상태 관리, HITL 확인 모달, TSV/CSV 내보내기, localStorage 영속화
└── tests/
    └── verify-dist.js            # 빌드 결과물(dist/cycle-dashboard-v2.html) 대상 8개 자동 검증 스위트
```

### 의존성 계약
- **`src/rules/*`**: 비즈니스 규칙·수식·스키마·팔레트만 정의하는 순수 IIFE 모듈로, `window.CYCLE_RULES` 네임스페이스에 등록됩니다.
- **`src/core/*`**: `window.CYCLE_RULES` 를 참조해 파싱·패턴 분석·집계·렌더링·UI를 수행하며 `window.CycleDashboard` 에 등록됩니다.
- **오프라인 및 UI 제약**: 외부 네트워크 요청, 외부 npm 패키지, 브라우저 네이티브 팝업(`alert`, `confirm`, `prompt`)을 사용하지 않고 커스텀 모달/토스트로만 동작합니다. 폰트는 `Roboto Condensed` + `Noto Sans KR` 조합을 사용합니다.

---

## 3. VS Code에서 빌드 · 검증 · 실행하기

외부 패키지 설치(`npm install`)가 전혀 필요하지 않으며, **Node.js**(내장 `fs`, `path`, `vm`, `crypto` 등)만 있으면 즉시 빌드와 테스트가 가능합니다.

### 3.1 빌드 및 검증 명령

VS Code 터미널에서 아래 명령을 실행하세요.

```powershell
# 1) src/* 병합 및 4단계 무결성 게이트 통과 후 dist/cycle-dashboard-v2.html 생성
node build.js

# 2) 생성된 단일 HTML(dist/cycle-dashboard-v2.html) 대상 8개 기능/안정성 테스트 실행
node tests/verify-dist.js
```

> **Windows PowerShell 실행 정책 참고**
> 기본 PowerShell 정책에서는 `npm run check` 실행 시 `npm.ps1` 스크립트 실행이 차단되어 `PSSecurityException` 이 발생할 수 있습니다. 이 경우 아래 중 하나를 사용하세요.
> - `node build.js; node tests/verify-dist.js`
> - `npm.cmd run check`
> - VS Code 터미널 프로필을 **Command Prompt (cmd)** 또는 **Git Bash** 로 전환 후 `npm run check`

### 3.2 `build.js` 4단계 빌드 게이트

`node build.js` 는 단순 문자열 결합이 아니라 다음 4개 게이트를 모두 통과해야만 `dist/cycle-dashboard-v2.html` 을 출력합니다.

1. **파일 존재 및 비어있지 않음 검사**: 매니페스트에 정의된 모든 `rules`, `core`, `styles`, `template.html` 존재 확인
2. **오프라인·네이티브 팝업 금지 정적 검사**: 외부 CDN/원격 스크립트 참조 및 `alert`/`confirm`/`prompt` 사용 여부 검사
3. **구문 검사 (`vm.Script`)**: 각 JS 모듈의 문법 오류 사전 차단
4. **런타임 계약 검사 (`vm.runInNewContext`)**: `window.CYCLE_RULES` 와 `window.CycleDashboard` 가 정상 등록되고 핵심 클래스/함수가 존재하는지 검증 (빌드 시 `window.CYCLE_BUILD_INFO` 에 버전 및 `rulesHash` 삽입)

### 3.3 `tests/verify-dist.js` 검증 항목 (8개 스위트)

`node tests/verify-dist.js` 는 실제 산출물 `dist/cycle-dashboard-v2.html` 의 인라인 `<script>` 를 샌드박스(`vm`)에서 실행해 다음 8가지 항목을 검증합니다.

1. 오프라인 무결성 및 `CYCLE_BUILD_INFO` / `CYCLE_RULES` 존재 확인
2. Sentinel 값(`1e10` 이상) 필터링 및 `CP949(EUC-KR)` 인코딩 디코딩
3. CSV 내 `Impedance` / `imp` / `acr` / `dcir` / `ir` / `임피던스` / `내부저항` 컬럼 블랙리스트 완전 배제
4. RPT 확인 모달용 스텝 분할(`partitionRptSteps`)에서 일반 `REST` 가 용량/에너지 영역과 DCIR 영역에 중복 배치되지 않는지 확인
5. 1번 사이클에만 1회 등장하는 초기 방전(포메이션 등)의 RPT 오인 제외 확인
6. `Energy Retention (%)` 선택 시 `Wh` 기준 계산 및 `Spec 용량 (Ah)` / `Spec 에너지 (Wh)` 분리 적용 확인
7. `StepNo`·전류 독립형 구조 템플릿(`localStorage`) 정규화 및 매칭 확인
8. `ChartRenderer.destroy()` 호출 시 `window.mouseup` 리스너 해제(메모리 누수 방지) 확인

### 3.4 로컬 브라우저 실행 방법

- **방법 A (직접 열기)**: 탐색기나 VS Code에서 `dist/cycle-dashboard-v2.html` 을 브라우저(Chrome / Edge)로 바로 엽니다.
  - *참고*: `file://` 경로에서는 브라우저 보안 정책에 따라 `3x PNG 복사` 시 클립보드 쓰기가 제한될 수 있으며, 이 경우 자동으로 `.png` 파일 다운로드로 폴백됩니다.
- **방법 B (로컬 HTTP 서버 — 클립보드 PNG 복사 권장)**:
  ```powershell
  python -m http.server 8765 --bind 127.0.0.1
  ```
  브라우저에서 `http://127.0.0.1:8765/dist/cycle-dashboard-v2.html` 접속 (또는 VS Code `Live Server` 확장으로 `dist/cycle-dashboard-v2.html` 실행)

---

## 4. 유지보수 및 기능 업데이트 방법

새로운 CSV 포맷이나 지표가 추가될 때는 **`src/core/*` 를 직접 수정하기 전에 먼저 `src/rules/*` 에 규칙으로 추가 가능한지 확인**하세요.

| 추가/변경하려는 항목 | 수정할 파일 | 주요 객체 / 위치 |
| :--- | :--- | :--- |
| 새 충방전기 CSV 컬럼명 또는 단위 | `src/rules/parser-schemas.js` | `fieldAliases`, `unitMultipliers`, `blacklistPatterns` |
| 펄스 시간 기준 / 충전 판별 규칙 | `src/rules/pattern-rules.js` | `shortPulseMaxSec`, `dcirMinCurrentA`, `chargeModeRules` |
| 새 KPI 수식, Spec 기본값, Y1/Y2 지표 | `src/rules/metric-formulas.js` | `defaultSpecs`, `calcDcirMohm`, `y1Metrics`, `y2Metrics` |
| 차트 색상 팔레트, 종횡비, 레이블 | `src/rules/chart-presets.js` | `palette`, `aspectRatioOptions`, `y2AxisLabels` |
| 파싱·패턴·집계 로직 / UI 변경 | `src/core/*.js`, `src/styles/dashboard.css`, `src/template.html` | `CsvParser`, `PatternAnalyzer`, `CycleAggregator`, `UiController` |

### 업데이트 표준 절차
1. 위 표에 맞춰 `src/rules/*` 또는 `src/core/*` 파일을 수정합니다.
2. 필요 시 `tests/verify-dist.js` 에 신규 규칙/버그 회귀 테스트를 추가합니다.
3. 버전을 올릴 경우 `package.json` 의 `"version"` 값을 갱신합니다 (`build.js` 가 이를 읽어 HTML 제목·배지·`CYCLE_BUILD_INFO` 에 자동 반영합니다).
4. 아래 명령으로 빌드 및 검증을 완료합니다.
   ```powershell
   node build.js
   node tests/verify-dist.js
   ```
5. 두 명령 모두 오류 없이 통과하면 갱신된 `dist/cycle-dashboard-v2.html` 을 배포·사용합니다.

### 향후 확장 슬롯 (Level 2 / Level 3)
`src/rules/parser-schemas.js` 및 `src/rules/pattern-rules.js` 에는 향후 확장을 위한 예약 슬롯(`binaryFormats.cyc120B`, `binaryFormats.cts172B`, `advancedPatterns.hppc`, `advancedPatterns.voltageMonitoring`, `chart-presets.js` 의 `chartTypes`)이 이미 정의되어 있어, 코어 파서/렌더러 확장 시 일관된 규칙 계약 아래 단계적으로 활성화할 수 있습니다.

---

## 5. GitHub 동기화 워크플로우 (개발 PC ↔ 회사 클라우드)

원격 저장소: `https://github.com/junghoonkim84/Battery-cycle-dashboard.git` (`main` 브랜치)

### 개발 PC에서 수정 후 푸시하기
`dist/cycle-dashboard-v2.html` 을 함께 추적하므로, 수정 후 **반드시 빌드·테스트를 통과한 뒤 커밋/푸시**합니다.

```powershell
node build.js
node tests/verify-dist.js
git status
git add .
git commit -m "chore: update dashboard"
git push
```

### 회사 클라우드/PC에서 내려받아 테스트하기
- **최초 1회 클론**:
  ```powershell
  git clone https://github.com/junghoonkim84/Battery-cycle-dashboard.git
  ```
- **업데이트 내려받기**:
  ```powershell
  git pull
  ```
- 내려받은 폴더에서 별도 빌드 없이 `dist/cycle-dashboard-v2.html` 을 브라우저로 바로 열어 테스트합니다. (Git 사용이 어려운 환경에서는 GitHub 웹에서 `dist/cycle-dashboard-v2.html` 만 직접 다운로드해 실행할 수도 있습니다.)
- **보안 주의**: `*.csv`, `*.txt`, `*.cyc`, `*.cts`, `*.xlsx` 등 시험 데이터 파일은 `.gitignore` 로 차단되어 있으나, `git status` 로 데이터 파일이 포함되지 않았는지 항상 한 번 확인하세요.
