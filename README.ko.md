# Bulgasari (불가사리)

**Bulgasari** (`bulgasari`)는 자체 LLM을 내장하지 않는 **100% 결정론적(Deterministic) AI 시각 디자인 품질 증폭·조형 X-Ray 비평·Golden/패리티 검증 CLI이자 `Haeryong` 공식 시각 번들 동반 도구**입니다.

오각 방사 대칭을 이루는 **불가사리**의 다섯 팔처럼, 코딩 AI(`agy`, `claude`, `codex`, `zcode` 및 `Dolgorae` Design PGE)에게 수치적 조형 계측기와 다중 시안 스튜디오를 제공해 흔한 "AI 티(AI Slop)"와 시각 회귀를 막습니다:

1. **`extract-style` (디자인 DNA 추출 & 아키타입 팩):** 레퍼런스 화면이나 내장 아키타입(`cockpit-dense`, `consumer-clean`, `editorial-calm`, `game-tactile`)에서 OKLCH 표면 명도 단차, 타이포 스케일·숫자 정렬(`tabular-nums`), 여백 그리드, 동심원 곡률(`R_outer = R_inner + padding`)을 추출해 `design/tokens/*.yaml`로 구조화합니다.
2. **`variants` (다중 시안 병렬 렌더링 스튜디오):** 백엔드 결합 전 2~4개 시안을 뷰포트(Desktop/Mobile) × 테마(Light/Dark) × 상태(기본/로딩/빈 화면/오류/긴 텍스트) 매트릭스로 캡처해 `Haeryong` 비교 보드 번들을 생성합니다.
3. **`critique` (7대 조형 "디자이너 X-Ray" 비평기):** 여백·곡률 엔트로피, 주 액션(CTA) 시선 집중도, APCA(`Lc`) 지각 명도 대비 및 다크모드 역전, `1~4px` 미세 정렬 오차, 한국어 조판(`word-break: keep-all`·1음절 외톨이 줄바꿈), 콘텐츠 스트레스 오버플로우, 토큰 우회 하드코딩 컬러를 정량 검출합니다.
4. **`storyboard` · `replay` · `golden` (상태 그래프 & 무단 갱신 불가 Golden):** `Concept Frame != Golden` 원칙과 `Aquarium-Golden-Approval:` 커밋 트레일러로 Golden 무단 덮어쓰기를 차단하고, UI 상태 그래프를 정적 검증·컴파일합니다(Stage 2).
5. **`parity` (Web-to-Flutter 디자인·흐름 패리티):** Web에서 승인한 흐름·상태·접근성 시맨틱·디자인 토큰 비례가 Flutter(`dart/bulgasari_flutter`, Stage 3)에 무손실 이식되었는지 교차 검증합니다.

> 영문 정본 개요: [`README.md`](README.md) | 메인테이너 문서 인덱스: [`docs/README.md`](docs/README.md)

## CLI 명령어 (`v0.1.0` Stage 1 + 예정 Stage 2~3)

```bash
# TIDE-CLI, TIDE-1 인트로스펙션 및 정리 (0 MCP, 무데몬 CLI)
bulgasari version [--json | --contract --json]
bulgasari doctor [-C <repo-root> | --target <repo-root>] [--json | --contract --json]
bulgasari clean [-C <repo-root> | --global] (--older-than <Nd> | --all) [--dry-run] [--json]

# Stage 1 (v0.1.0): 디자인 DNA, 다중 시안, X-Ray 비평, Golden 및 Haeryong 루트 index.html 번들
bulgasari extract-style (--archetype <id> | --from <html-or-url>) [--out <tokens.yaml>] [--json]
bulgasari variants --spec <variants.yaml> --bundle-dir <haeryong-spool>/ui-variants [--json]
bulgasari critique (--html <file> | --target-url <url> | --capture <dir>) [--tokens design/tokens/] [--json | --receipt-json | --receipt-file <abs-path>]
bulgasari capture (--spec <capture.yaml> | --html <file>) --out-dir <dir> [--json | --receipt-json | --receipt-file <abs-path>]
bulgasari golden compare [-C <repo-root>] [--spec <golden.yaml>] [--threshold 0.001] [--json | --receipt-json | --receipt-file <abs-path>]
bulgasari golden propose [-C <repo-root>] [--spec <golden.yaml> | --html <file>] --out-dir <staging-dir> [--json]
bulgasari report --from <critique-or-golden.json> --bundle-dir <haeryong-spool>/ui-evidence [--json]

# Stage 2 & Stage 3 확장 예정 명령
bulgasari storyboard <validate | paths | coverage | compile> <storyboard.yaml> [--json]
bulgasari replay <storyboard.yaml> [--json | --receipt-json | --receipt-file <abs-path>]
bulgasari parity --design-revision <rev.yaml> --web <dir> --flutter <dir> [--json | --receipt-json | --receipt-file <abs-path>]
```

## 로컬 개발 시작하기

필수 런타임: Bun `1.3.14`, Node `24+`, Git `2.39+`, Python `3.11+` (`pytest`, `ruff` — [`mise.toml`](mise.toml) 참조). 루트 [`Makefile`](Makefile)이 유일한 최상위 테스트 오케스트레이터(`aquarium-test-contract/v2`)입니다.

```bash
make test-prepare     # 읽기 전용 JSON·Markdown 링크/#앵커·Ruff·tsc 정적 검사
make test-e2e         # 직렬 CLI 시스템(test-e2e-system) + Haeryong UI 번들(test-e2e-ui) 검증
make test             # 전체 로컬 게이트: prepare -> unit -> int -> e2e
make test-deploy      # darwin-arm64 패키징 아카이브·40프레임 매트릭스·TIDE 적합성 검증
make install          # 로컬 시스템 설치 (~/.local/bin/bulgasari + ~/.agents/skills/use-bulgasari)
```

상세 테스트 계약은 [`TESTING.md`](TESTING.md), 아키텍처·명세·ADR·단계별 로드맵은 [`docs/README.md`](docs/README.md)에서 확인할 수 있습니다.

## 라이선스

[MIT License](LICENSE) — Copyright (c) 2026 Root Kernel.
