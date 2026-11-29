# GitHub Copilot Repository Instructions

이 저장소는 **Antigravity**와 **VS Code GitHub Copilot**이 GitHub(`main` 브랜치)를 통해 번갈아 이어서 개발하는 배터리 사이클 평가 대시보드(`Battery-cycle-dashboard`)입니다.

## 작업 시작 및 종료 규칙
1. **세션 시작**: 코드를 수정하기 전에 먼저 루트의 `AGENTS.md` 와 `HANDOFF.md` 를 읽어 현재 구현 상태, 최근 변경점, 남은 작업을 파악하세요.
2. **세션 종료**: 수정이 끝나면 아래 검증 명령을 모두 실행해 통과를 확인한 뒤, `HANDOFF.md` 상단 **현재 상태 요약**과 **세션 작업 일지**를 업데이트하세요. (커밋·푸시는 사용자가 요청할 때만 수행하거나 안내)

## 핵심 제약 요약 (`AGENTS.md` 상세 참조)
- **직접 수정 금지**: `dist/cycle-dashboard-v2.html` 을 직접 편집하지 말고, `src/rules/*`, `src/core/*`, `src/styles/dashboard.css`, `src/template.html` 만 수정 후 `node build.js` 로 빌드하세요.
- **오프라인 & 무의존성**: 외부 `npm` 패키지, `http(s)://` URL, `<script src>`, `<link href>`, 네이티브 팝업(`alert`/`confirm`/`prompt`) 사용 금지. 폰트는 `Roboto Condensed` + `Noto Sans KR` 유지.
- **도메인 규칙 보존**:
  - CSV `Impedance` 계열 컬럼은 블랙리스트로 완전 배제, DCIR은 `|V1 - V0| / |I1 - I0| * 1000` (mΩ) 직접 계산
  - Capacity vs Energy Retention 및 `Spec 용량 (Ah)` / `Spec 에너지 (Wh)` 분리 유지
  - 초기 1회성 사이클(1번 사이클) RPT 오인 제외 및 RPT Ref/DCIR 스텝 중복 분리 유지
  - Plot 기본 비율 `4:3`, 차트별 독립 스타일/범례/축 제목 상태 유지, `ChartRenderer.destroy()` 누수 방지 유지
  - 초기 화면에 예시/샘플 데이터 넣지 않음
- **보안**: Public 저장소이므로 시험 데이터 파일(`*.csv`, `*.cyc`, `*.cts` 등)이나 사내 기밀 셀명·스펙을 코드, 커밋, `HANDOFF.md` 에 포함하지 마세요.

## 필수 검증 명령 (VS Code 터미널)
```powershell
node build.js
node tests/verify-dist.js
```
*(Windows PowerShell에서 `npm.ps1` 차단 시 `npm.cmd run check` 또는 위 `node` 직접 실행 사용)*
