# AGENTS.md — 프로젝트 AI 협업 규칙 & 컨텍스트 가이드

이 문서는 **Antigravity**, **VS Code GitHub Copilot** 등 모든 AI 코딩 에이전트가 본 저장소(`Battery-cycle-dashboard`)에서 일관된 설계 원칙과 작업 이력을 유지하며 협업하기 위한 기준 문서입니다.

---

## 1. 세션 시작 · 종료 필수 루틴 (Handoff 프로토콜)

1. **작업 시작 시**: 반드시 루트의 `HANDOFF.md` 를 먼저 읽어 직전 작업 환경(`Antigravity` / `VS Code Copilot`), 최근 변경 내용, 현재 빌드 기준선, 남은 TODO를 파악하세요.
2. **작업 중**: 아래 **2장 프로젝트 구조**와 **3장 절대 준수 원칙**을 지키며 수정합니다.
3. **작업 완료 시**: 커밋/푸시 전 `node build.js` 와 `node tests/verify-dist.js` 를 모두 통과시킨 뒤, `HANDOFF.md` 상단 **현재 상태 요약**과 **세션 작업 일지**에 이번 수정 내역·검증 결과·다음 작업(Next TODO)을 누적 기록하세요.
   - *참고*: Git 커밋 및 푸시는 사용자가 직접 요청할 때만 수행하거나 안내하세요.

---

## 2. 프로젝트 모듈 구조

```text
├── build.js                        # src/* 병합 · 4단계 검증 · dist/cycle-dashboard-v2.html 생성기
├── package.json                    # 버전(현재 2.0.0) 및 scripts (외부 npm 패키지 0개)
├── dist/
│   ├── cycle-dashboard-v1.html     # 로컬 전용 v1 아카이브 (.gitignore 제외)
│   └── cycle-dashboard-v2.html     # build.js가 생성하는 최종 100% 오프라인 단일 HTML
├── src/
│   ├── template.html               # HTML 골격 및 플레이스홀더 ({{TITLE_VERSION}}, {{STYLES}}, {{SCRIPTS}})
│   ├── styles/dashboard.css        # 전체 UI 스타일
│   ├── rules/                      # 분리 규칙 레지스트리 → window.CYCLE_RULES
│   │   ├── parser-schemas.js       # CSV 별칭, 단위 환산, Impedance 블랙리스트, Sentinel/인코딩, L2/3 슬롯
│   │   ├── pattern-rules.js        # 단기 펄스 임계값, 초기 1회성 사이클 제외, 충전 모드, 확장 슬롯
│   │   ├── metric-formulas.js      # DCIR, DCIR 증가율, Retention, Spec 기본값, Y1/Y2 지표
│   │   └── chart-presets.js        # 팔레트, 4:3 기본 비율, AXIS_TITLE_PRESETS, DEFAULT_CHART_STYLE/LEGEND
│   └── core/                       # 코어 엔진 → window.CycleDashboard
│       ├── data-utils.js           # UTF-8/CP949 디코딩, 안전 숫자 파싱, 시간 변환, Nice 스케일
│       ├── engine-pipeline.js      # CsvParser, PatternAnalyzer, TemplateMatcher, CycleAggregator
│       ├── chart-renderer.js       # Canvas 2D 렌더러, 스타일/마커/범례, 3x HiDPI PNG, destroy()
│       └── ui-controller.js        # 3단 멀티 차트 상태, HITL 모달, 우측 속성 패널, CSV/TSV 추출
└── tests/verify-dist.js            # dist/cycle-dashboard-v2.html 대상 8개 자동 검증 스위트
```

---

## 3. 절대 준수 원칙 (Inviolable Rules)

1. **`dist/cycle-dashboard-v2.html` 직접 수정 금지**: 항상 `src/rules/*`, `src/core/*`, `src/styles/*`, `src/template.html` 을 수정한 뒤 `node build.js` 로 재생성하세요.
2. **100% 오프라인 독립형 & 외부 의존성 0개**:
   - 외부 `npm` 패키지, CDN URL(`http://`, `https://`), `<script src>`, `<link href>` 사용 금지 (`build.js` 정적 게이트가 차단).
   - 브라우저 기본 팝업(`alert`, `confirm`, `prompt`) 사용 금지 (커스텀 모달/토스트만 사용).
   - 폰트 조합: `Roboto Condensed` + `Noto Sans KR`.
3. **배터리 도메인 핵심 규칙**:
   - CSV의 `Impedance` / `imp` / `acr` / `dcir` / `ir` / `임피던스` / `내부저항` 컬럼은 파싱 단계에서 **완전 배제**하고, DCIR은 `|V1 - V0| / |I1 - I0| * 1000` (mΩ)으로 직접 계산합니다.
   - `Capacity Retention (%)` 과 `Energy Retention (%)` 및 `Spec 용량 (Ah)` / `Spec 에너지 (Wh)` 는 각각 분리 관리·계산합니다.
   - 전체 사이클 중 **1번 사이클에 1회만 등장하는 초기 방전/포메이션**은 RPT 자동 후보에서 제외합니다.
   - RPT 확인 모달에서 `[1. 용량/에너지 측정]` 과 `[2. DCIR 저항 측정]` 영역의 스텝(`REST` 포함)은 중복 없이 상호 배타적으로 분할(`partitionRptSteps`)합니다.
4. **UI · 차트 동작 원칙**:
   - Plot Area 기본 비율은 **`4:3`** 을 유지합니다.
   - 멀티 차트 환경에서 각 차트(`chart`)의 축 제목, 스타일(`y1`/`y2` 선·마커·색상), 범례 설정은 **차트별로 독립 저장**되어 다른 차트에 영향을 주지 않아야 합니다.
   - `ChartRenderer.destroy()` 에서 `window` 리스너를 반드시 해제합니다.
   - 초기 로드 화면에 임의 샘플/예시 데이터를 넣지 않습니다.
5. **보안 및 기밀 보호 (Public 저장소)**:
   - 실제 시험 데이터 파일(`*.csv`, `*.txt`, `*.cyc`, `*.cts`, `*.xlsx` 등) 및 사내 셀 모델명·기밀 스펙을 저장소 파일, 커밋 메시지, `HANDOFF.md` 에 절대 기록하지 마세요.

---

## 4. 빌드 및 검증 명령

```powershell
node build.js
node tests/verify-dist.js
```

> Windows PowerShell에서는 기본 실행 정책으로 `npm run check`(`npm.ps1`)가 차단될 수 있으므로 위 `node` 명령 또는 `npm.cmd run check` 를 사용하세요.
