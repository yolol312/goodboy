<div align="center">

# Good Boy

> 세상에 나쁜 AI는 없다 — There Are No Bad Agents

Claude Code 등 agentic LLM-CLI 환경에서 LLM의 약점(컨텍스트 오염·환각·부족한 프롬프트·검증 부재)과 토큰 낭비를 hook + skill 조합으로 결정적으로 억제하는 가드레일 레이어.

[![version](https://img.shields.io/github/package-json/v/yolol312/goodboy)](package.json)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-D97757)
![runtime: Bun](https://img.shields.io/badge/runtime-Bun-000000?logo=bun&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)

[설치](#설치) · [사용법](#사용법) · [검증 4층](#검증-4층) · [버전별 개선 이력](#버전별-개선-이력) · [트러블슈팅](#트러블슈팅)

</div>

## 목차

- [핵심 원칙](#핵심-원칙)
- [어떤 문제를 푸나](#어떤-문제를-푸나)
- [한눈에 보기](#한눈에-보기)
- [설치](#설치)
- [사용법](#사용법)
- [층0 인용 검증](#층0-인용-검증)
- [결정 근거 기록 (4분류)](#결정-근거-기록-4분류)
- [위험도 게이트](#위험도-게이트)
- [설치 범위와 전환](#설치-범위와-전환)
- [컨텍스트 자동 관리 (auto-compact)](#컨텍스트-자동-관리-auto-compact)
- [상태바 (선택 설치)](#상태바-선택-설치)
- [계측 (게이트 무력화 감지)](#계측-게이트-무력화-감지)
- [디렉터리 구조](#디렉터리-구조)
- [층1 테스트 게이트](#층1-테스트-게이트)
- [층2 리뷰 — 크기에 맞춰 (v0.32.0, 트랙 H7)](#층2-리뷰--크기에-맞춰-v0320-트랙-h7)
- [트러블슈팅](#트러블슈팅)
- [버전별 개선 이력](#버전별-개선-이력)
- [개발 상태](#개발-상태)
- [라이센스](#라이센스)
- [기여](#기여)

## 핵심 원칙

- **결정성은 hook으로** — 모델 판단에 맡기지 않고 hook 7종(SessionStart / PreToolUse / PostToolUse / PostToolUseFailure / UserPromptSubmit / Stop / SubagentStop)으로 강제
- **결정 근거 기록** — 사실 / 판단 / 가정 / 추측 4분류로 결론과 근거를 작업 전에 짧게 요약 (기본은 권장 + 1회 안내, `GOODBOY_REASONING_GATE=deny`면 차단 강제)
- **검증된 방법만** — 변경 후 별도 서브에이전트가 리뷰하고 구조화 JSON으로 결과 반환
- **사용자 결정권 보존** — 위험 작업은 명시적 승인 마커 없이 진행 불가

## 어떤 문제를 푸나

LLM이 코드 작성 시 자주 발생하는 4가지 약점과 Good Boy의 해결책:

1. **컨텍스트 오염** → 넓게 훑는 탐색 도구를 서브에이전트로 위임 강제 (PreToolUse hook)
2. **환각** → 결정 근거 기록(4분류) + Read-before-edit + 자동 검증 + 리뷰 강제
3. **부족한 프롬프트** → 카테고리별 필수요소 사전 검증 + "확인 필요" 답변 허용
4. **검증 부재** → 별도 서브에이전트가 리뷰 후 구조화 JSON 결과 → Stop hook이 통과/차단 결정

## 한눈에 보기

| 기능 | 하는 일 | 자세히 |
|---|---|---|
| 카테고리 커맨드 | `/fix-bug`, `/add-feature` 등 8개 작업 카테고리를 필수 입력 점검과 함께 실행한다 | [카테고리 슬래시 커맨드](#카테고리-슬래시-커맨드) |
| 층0 인용 검증 | 답변에 인용한 `파일:줄`이 실재하는지, 이 세션에서 읽은 파일인지 매 턴 확인한다 | [층0 인용 검증](#층0-인용-검증) |
| 자동 검증 | Edit/Write 직후 타입체크를 돌리고, 실패가 남아 있으면 턴 종료를 막는다. 실패한 검증 명령을 셸에서 그대로 다시 돌려 통과해도 풀린다 | [검증 4층](#검증-4층) |
| 층1 테스트 게이트 | 변경된 코드가 실제로 동작하고 요구사항을 만족하는지 실행으로 확인한다(red-green, 뮤테이션 프로브) | [층1 테스트 게이트](#층1-테스트-게이트) |
| 층2 리뷰 | 테스트 통과 후 별도 서브에이전트가 환각·리팩토링·보안·성능·UI 축으로 리뷰한다 | [층2 리뷰](#층2-리뷰--크기에-맞춰-v0320-트랙-h7) |
| 결정 근거 기록 | 작업 전에 `## 근거` 섹션에 사실/판단/가정/추측 4분류로 결론과 근거를 요약한다 | [결정 근거 기록](#결정-근거-기록-4분류) |
| 도구 위임 | 웹 도구(WebSearch/WebFetch)는 서브에이전트로 위임한다. 코드 검색(Grep/Glob, Bash 검색)은 메인이 직접 한다 | [도구 위임](#도구-위임) |
| 규칙과 역할 | 게이트는 근거가 있을 때만 통과하고, 근거 없이 넘어가는 것은 사용자만 할 수 있다. 에이전트 24개 | [규칙과 역할](#규칙과-역할-v0310-트랙-g) |
| 프로젝트 지식·모드 | `.goodboy/policy.md`·`.goodboy/docs.json`이 가리킨 문서의 내용을 세션 시작 때 컨텍스트에 넣고, 바뀌면 다음 도구 호출 전에 다시 넣는다. 비프로젝트 폴더는 테스트 게이트를 끈다 | [프로젝트 지식 파일](#프로젝트-지식-파일과-내용-주입-v0320-트랙-h) |
| 위험도 게이트 | 위험(risky) 작업은 사용자가 직접 만든 승인 마커가 있어야 진행한다 | [위험도 게이트](#위험도-게이트) |
| 컨텍스트 자동 관리 | 매 턴 컨텍스트 점유율을 계산해 30%부터 경고하고, 50% 이상이면 `/compact`를 권한다 | [컨텍스트 자동 관리](#컨텍스트-자동-관리-auto-compact) |
| 토큰 낭비 게이트 | 출력 홍수, 웹 재페치 같은 습관을 막거나 경고한다 | [토큰 낭비 게이트](#토큰-낭비-게이트-tokenhabit-카탈로그-기반) |
| 상태바 | 컨텍스트 %, 카테고리·위험도, 리뷰 대기, 검증 실패, 게이트 차단 수를 표시한다(선택 설치) | [상태바](#상태바-선택-설치) |
| 계측 | 게이트의 deny/warn/판단불가를 `gate-log.jsonl`에 남기고, 측정이 연속 실패하면 경고한다 | [계측](#계측-게이트-무력화-감지) |

## 설치

### Marketplace 설치 (권장)

```bash
/plugin marketplace add yolol312/goodboy
/plugin install goodboy@goodboy --scope project   # 또는 user | local. 기본은 user(글로벌)
```

설치 범위(user/project/local/session)와 이미 설치된 플러그인의 범위 전환은
[설치 범위와 전환](#설치-범위와-전환)을 참고하세요.

### 로컬 개발 모드 (플러그인 자체를 수정할 때)

```bash
claude --plugin-dir /path/to/goodboy
```

### 요구사항

- Claude Code v2.1.138+
- Bun (hook과 CLI 런타임) — **미리 설치할 필요는 없습니다.** 첫 프롬프트에서 자동 설치를
  안내하고, 프롬프트를 한 번 더 입력하면 플러그인 전용 폴더(`~/.claude/goodboy-runtime`)에
  자동 설치됩니다(시스템 전역을 건드리지 않음). 자세한 동작은
  [트러블슈팅 > "Bun 런타임이 필요합니다"](#bun-런타임이-필요합니다-라며-차단됩니다) 참고.
- **macOS / 리눅스**: 추가 요구사항 없음.
- **Windows**: [Git for Windows](https://git-scm.com/downloads/win) **필수** —
  아래 [Windows 지원](#windows-지원) 참고.

### Windows 지원

Claude Code는 Windows 네이티브에서 hook 명령을 **Git Bash가 설치돼 있으면 Git Bash로,
없으면 PowerShell로** 실행합니다. goodboy의 hook 런처(`bin/goodboy-run.sh`)와 Bash 게이트는
POSIX 셸을 전제하므로 **Git for Windows 설치가 필수**입니다. 이는 Claude Code가 Bash 도구를
쓰기 위해 권장하는 구성과 동일합니다.

| 환경 | 동작 |
|---|---|
| macOS / 리눅스 | 전 기능 |
| Windows + Git for Windows | 전 기능 (Bun 자동 설치는 Git Bash에 `unzip`이 없어 실패할 수 있음 → `powershell -c "irm bun.sh/install.ps1 \| iex"` 안내로 폴백) |
| Windows, Git Bash 없음 | **미지원.** hook이 PowerShell로 실행되어 런처가 뜨지 않고, 안전장치 전체가 동작하지 않습니다 |

알려진 공백: Git Bash가 없는 Windows에서 Claude Code는 Bash 도구 대신 PowerShell 도구를
사용합니다. goodboy의 토큰 낭비 게이트 중 Bash 명령을 검사하는 항목(대용량 출력 차단)은
PowerShell 도구 호출에는 적용되지 않습니다.

## 사용법

### 카테고리 슬래시 커맨드

8개 카테고리:

- `/fix-bug <설명>` — 버그 수정 (effort high)
- `/add-feature <설명>` — 기능 추가 (effort high)
- `/refactor-code <설명>` — 리팩토링 (effort high, 구 `/refactor`)
- `/prepare-migration <설명>` — 마이그레이션 준비: 작성·롤백·로컬 dry run까지, 공유·운영 환경 적용은 사용자가 직접 (위험도: 위험, effort xhigh, 구 `/migrate`)
- `/diagnose-failure <증상>` — 원인 진단, 수정은 `/fix-bug`로 (effort high, 구 `/debug`)
- `/write-doc <주제>` — 문서 작성 (effort medium)
- `/request-review <기준>` — 리뷰 요청 (effort low)
- `/backfill-tests [이 프로젝트만 | 폴더]` — 기존 코드 테스트 보강: 등록된 프로젝트 조사, 테스트 도구 구성(승인 후), 현재 동작을 고정하는 테스트를 묶음 단위로 작성 (effort high, v0.36.0, [아래](#기존-코드-테스트-보강-v0360-트랙-l)). 격리 샌드박스를 만들면 목표가 완전 테스트(100%)로 바뀐다 (v0.37.0, [아래](#기존-코드-완전-테스트--격리-샌드박스-v0370-트랙-m))

각 스킬은 적힌 effort로 그 턴만 실행된다(끝나면 원래 설정). 각 카테고리에 위험도 override 가능: `/fix-bug --risk risky <설명>`

### 일반 프롬프트의 부족-입력 질문 유도 (B2)

슬래시 커맨드 없이 자연어로 요청해도, 매 프롬프트에 self-assessment 지시가 주입된다:
착수에 필요한 핵심 정보(대상/기대 동작/재현 방법 등)가 부족하면 **지어내지 말고
AskUserQuestion으로 묶어 질문**하고, 답 없는 항목은 `## 근거 > 가정`에 기록하라는 규칙.
충분한지의 판단은 모델이 하지만, 묻지 않고 가정으로 진행하면 근거 게이트(A1)와
추측-리뷰 연동(A2)이 그 가정의 기록·검증을 강제한다. 끄기: `GOODBOY_ASK_UNCLEAR=off`

### 동작 흐름 (예: /fix-bug)

<details>
<summary>단계별 흐름 펼쳐 보기</summary>

```
사용자: /fix-bug 로그인 후 401 떨어짐
   ↓
UserPromptSubmit hook:
   - 인자가 아예 없으면(/fix-bug만) 차단하고 필수 질문 목록 안내 (결정적 차단)
   - 인자가 있으면 필수 입력 체크리스트를 모델에게 주입 → 모델이 자기점검(self-assessment)
     후 실제로 부족한 항목만 AskUserQuestion으로 질문 ("확인 필요" 옵션 포함)
   ↓
모델: ## 근거 섹션에 결정 근거 요약 (사실/판단/가정/추측 4분류) — 기본은 권장(없거나 비면 1회 안내),
      GOODBOY_REASONING_GATE=deny면 필수 + 내용까지 검사(빈 섹션 차단)
   ↓
위험도 게이트 (PreToolUse hook): 위험도 risky면 사용자 승인 마커 확인
   ↓
모델 작업: Read → Edit/Write
   - Read-before-edit hook이 Edit/Write 시 같은 파일 Read 이력 검증 (프로젝트 안의 파일만, 내용 해시로 변경 확인)
   - 근거 게이트가 ## 근거 섹션 존재 + 실질 내용 검사 (기본 warn=안내만, deny=차단, off=검사 안 함)
   ↓
PostToolUse hook이 자동 검증 실행 — 기본은 타입체크만 (GOODBOY_AUTOVALIDATE=all이면
린트/테스트까지). 실패 시 실패 마커를 남기고, 마커가 해소될 때까지 Stop hook이
턴 종료를 차단한다(재검증 통과 시 자동 해제. 셸에서 실패한 검증 명령을 정확히 그대로, 프로젝트 루트에서
실행해 종료 코드 0으로 끝나도 해제).
   ↓
모델이 작업 완료 시도 → Stop hook 층1 **테스트 게이트** (리뷰보다 먼저)
   - 없음 → 차단, "goodboy:test-unit 서브에이전트를 부르세요"
   ↓
test-unit 서브에이전트가 동작을 검증
   - 컨테이너(docker compose)로 서버/DB 기동 → 단위·통합·E2E(Playwright) 작성·실행
   - dev-cycle 프로토타입이 있으면 **정답지로 대조** (구조·능력·상태, 픽셀 아님)
   - red-green + 뮤테이션 프로브로 "통과하지만 아무것도 검증하지 않는 테스트" 배제
   → .claude/tests/<ts>.json 작성. 테스트 파일 자체는 repo에 남는다
   ↓
Stop hook 재검사(층1): 스위트 실패 0 / test_files 실재 / red가 실패했는지 /
   UI 기준의 뮤테이션 감지 / 수용 기준 커버리지 / 가짜 테스트 패턴 → 하나라도 미달이면 차단
   ↓
모델이 다시 완료 시도 → Stop hook 층2 **리뷰 게이트**
   - 리뷰 대상 = 마지막 리뷰 이후 **메인이 편집한** 파일 (서브에이전트가 만든 프로브/임시
     파일은 대상 아님 — 리뷰 에이전트가 자기 프로브 파일 때문에 다시 차단되는 자기참조
     루프를 막는다)
   - 없음 → 차단, "goodboy:review-all 서브에이전트를 부르세요"
   ↓
review-all 서브에이전트 호출: 작은 변경(실질 200줄 이하)은 **1개가 모든 축**, 큰 변경은 **최대 3개 병렬**
   hallucination(항상) · refactoring · security · performance · ui
   → 각 리뷰가 .claude/reviews/<ts>.json 작성. Stop이 합집합으로 커버리지 판정
   → 리뷰 뒤 고친 파일만 남았으면 그 파일만 보는 **delta 리뷰**(`mode: delta`)로 충분
   ↓
Stop hook 재검사(층2):
   - verdict=pass → 통과
   - high severity finding → 자동 수정 시도 (재시도 3회 cap)
   - ## 근거 섹션에 추측/가정을 선언했는데 리뷰가 가정 검증을 안 했으면 → 차단
   - 필수 차원 누락 → 차단
   - medium/low → 사용자에게 표시 후 결정 위임
```

</details>

### 검증 4층

```mermaid
flowchart TD
    W["모델 작업"] -->|"Edit/Write"| V["자동 검증<br/>Edit/Write 직후"]
    V --> W
    W -->|"턴 종료 시도"| L0["층0 인용 검증<br/>매 턴, 편집 없어도"]
    L0 -->|"편집 없음"| E["턴 종료"]
    L0 -->|"편집 있음"| L1["층1 테스트<br/>리뷰보다 먼저"]
    L1 -->|"통과"| L2["층2 리뷰<br/>테스트 통과 후"]
    L2 -->|"통과"| E
    V -.->|"실패 마커"| B["턴 종료 차단<br/>고친 뒤 다시 시도"]
    L0 -.->|"실패"| B
    L1 -.->|"실패"| B
    L2 -.->|"실패"| B
```

| 층 | 언제 | 무엇을 묻나 | 산출물 |
|---|---|---|---|
| **층0 인용 검증** | **매 턴 (편집 없어도)** | 인용한 `파일:줄`이 실재하는가 · 실제로 읽었는가 | (없음, 기계 판정) |
| **자동 검증** | Edit/Write 직후 | 타입이 맞는가 | (마커) |
| **층1 테스트** | 턴 종료 시, 리뷰보다 먼저 | **동작하는가 · 요구를 만족하는가** | `.claude/tests/*.json` + repo의 테스트 파일 |
| **층2 리뷰** | 테스트 통과 후 | 환각 · 리팩토링 · 성능 · 보안 | `.claude/reviews/*.json` |

순서가 뒤집히면 안 된다 — 리뷰(리팩토링·성능·보안)는 "동작은 맞다"를 전제로 하는 검토다.

## 층0 인용 검증

다른 모든 게이트는 **편집이 있을 때만** 발동한다. 그래서 코드베이스를 설명만 하는 답변 턴은
통째로 무검증이었다 — `파일:줄`을 대고 단정해도 아무도 확인하지 않았다. 층0이 그 구멍을 메운다.

| 검사 | 위반 시 |
|---|---|
| 인용한 파일이 실재하는가 | **확정 환각** → 즉시 차단, 정정 요구 |
| 인용한 줄이 파일 길이 안인가 | **확정 환각** → 즉시 차단 |
| 그 파일을 이 세션에서 읽었는가 | 근거 미확인 → 차단. 반복되면 `hallucination` 축 리뷰로 승격 |

**오탐을 막는 설계**가 핵심이다. 이 게이트는 모든 턴에 발동하므로 오탐이 잦으면 통째로 꺼진다:

- **`파일:줄` 형식만** 인용으로 본다. 백틱 경로 단순 언급(`` `package.json` ``)이나 URL, 버전
  문자열은 건드리지 않는다
- 줄 번호는 **파일 길이 초과**만 본다(내용 일치까지 보지 않음 — 편집으로 줄이 밀리는 것은 정상)
- **읽기 기록이 통째로 없으면 판정을 생략**한다 — 압축(compact) 직후에는 기록이 비므로

이 게이트가 성립하려면 **Bash 읽기 추적**이 필요하다. bypass permissions 모드에서는 시스템이
"파일은 `cat`/`sed -n`으로 읽어라"라고 지시하는데, 예전에는 `Read` 도구만 기록해서 정직하게
읽은 세션조차 읽기 이력이 0이었다. 이제 `cat`/`head`/`tail`/`sed -n`/`bat`/`less` 로 읽은
프로젝트 파일도 읽기로 기록한다(`grep`/`rg`는 제외 — 검색은 "그 파일을 봤다"는 증거가 아니다).

### 판정 대상은 "이번 턴의 답변"이다

Stop 훅은 이번 턴의 답변이 transcript에 기록되기 **전에** 실행될 수 있다(실측 130ms 차).
그대로 두면 게이트가 판정 대상을 못 보고 환각을 통째로 놓치거나, 반대로 **직전 턴 답변**을
판정해 이미 정정한 주장을 재차단한다. 그래서:

- 마지막 사용자 프롬프트 뒤에 답변 텍스트가 있어야 판정한다
- 없으면 최대 3초 폴링한다 (`GOODBOY_CLAIM_FLUSH_WAIT_MS`, 상한 8초)
- 사용자 프롬프트 자체가 없는 transcript는 기다리지 않고 건너뛴다
- 끝내 안 보이면 판정하지 않는다 — 정정된 주장을 재차단하는 쪽이 미검출보다 나쁘다

### 훅 발화는 사용자 발화가 아니다

하니스는 차단 사유를 *user* 엔트리로 되먹인다. 그 사유에는 문제의 인용이 그대로 들어 있어서,
"사용자가 먼저 쓴 인용은 모델 주장이 아니다" 규칙에 걸려 **첫 차단 이후 같은 환각이 영구
면역**됐다(실측). 이제 모든 차단 메시지에 `[goodboy 훅]` 출처가 붙고, 층0은 그 표식이 붙은
발화를 사용자 발화로 세지 않는다. 같은 표식이 **서브에이전트가 게이트 메시지를 프롬프트
인젝션으로 오인해 무시하던 문제**도 함께 막는다.

끄기: `GOODBOY_CLAIM_GATE=off`

### 도구 위임

웹 도구는 서브에이전트로 위임하고, 코드 검색·읽기·고치기·판단은 메인이 직접 한다.

| 동작 | 도구 | 수행 주체 |
|---|---|---|
| 웹 검색·페이지 읽기 (강제 위임) | WebSearch / WebFetch | 서브에이전트 |
| 코드 검색 | Grep / Glob / Bash 검색(`grep -r`, `rg`, `find`) | 메인 |
| 읽기 | Read | 메인 |
| 편집·판단 | Edit / Write / 그 외 | 메인 |

PreToolUse hook이 메인에서 웹 도구 호출을 차단하고 서브에이전트 위임을 유도한다.
(서브에이전트 내부에서는 면제.) v0.39.0부터 Grep·Glob과 Bash 검색은 위임하지 않는다:
위임에 드는 비용이 검색보다 컸다(계획서 §22 O1a).

위임 강제 비활성화 (디버깅용): `GOODBOY_DISABLE_DELEGATION=1`

### 토큰 낭비 게이트 (tokenhabit 카탈로그 기반)

| 습관 | 제어 | 기본 |
|---|---|---|
| 위임 재독 | 위임 프롬프트에 메인이 최근 읽은 파일이 있으면 warn (같은 파일 재-Read 차단 H2-01은 v0.39.0에서 없앰) | `GOODBOY_DELEGATED_REREAD_WARN=on`, 최근의 기준 `GOODBOY_REREAD_WINDOW=30`(턴) |
| H2-02 출력 홍수 | bare `cat <대용량>` 사전 deny + 사후 경고(패턴별 1회) | `GOODBOY_CAT_GATE=deny`, 임계 `GOODBOY_CAT_DENY_BYTES=256000` |
| (우회 차단) Bash 파일 쓰기 | deny — `> >> tee sed -i dd of=`로 프로젝트 파일 쓰기 금지 (Edit/Write 도구로 유도). 산출물(`dist/ build/ node_modules/ .git/ .claude/`, 단 `.claude/tests`·`.claude/reviews`·`.claude/pending`은 제외)·`*.log`·프로젝트 밖 경로는 허용 | `GOODBOY_BASH_WRITE_GATE=deny`, 추가 허용 `GOODBOY_BASH_WRITE_ALLOW=a,b` |
| H2-04 웹 재페치 | 동일 URL 재페치 warn (세션 스코프) | `GOODBOY_WEBFETCH_REFETCH_WARN=on` |
| H1-01 컨텍스트 성장 | 30%부터 +10%p마다 반복 경고 | `GOODBOY_CTX_WARN_START_PCT=30`, `GOODBOY_CTX_WARN_STEP_PCT=10` |
| H1-03 compact 권고 | 50% 이상이면 `/compact` 권고를 넘을 때마다 1회 안내 (차단하지 않음 — compact는 사용자만 할 수 있음) | `GOODBOY_COMPACT_FORCE_PCT=50` |
| H4-03 모델 전환(캐시 킬) | 세션 내 메인 모델 전환 감지 시 1회 경고 | 상시 |

### 규칙과 역할 (v0.31.0, 트랙 G)

훅은 **규칙**이다. 규칙은 근거가 있을 때만 통과하고, 막을 때는 무엇이 있으면 통과하는지 알려 준다.
사유를 적거나 재시도 횟수를 채워서 통과하는 길은 없고, 근거 없이 넘어가는 것은 **사용자만** 할 수 있다.
한계: 차단 직후 이어지는 Stop은 한 번 끝날 수 있다(무한 루프 방지, 커서는 그대로라 다음 턴에 다시 막는다).
Stop이 막을 때는 그 Stop이 찾은 미충족 의무를 한 번에 모두 나열한다(v0.38.2, N8). 검증·인용·다른 체크아웃·테스트·문서·리뷰(리뷰
없음, 리뷰 검증 실패, high 지적, 검증 안 된 가정, 빠진 품질 차원, 약해진 테스트)마다 Stop을 넘어도 바뀌지 않는 id(`[test]`,
`[review.high]` 등)를 붙이고, 끝에 최소 재실행 순서(수정 → 테스트 1회 → 문서 → 마지막에 리뷰 계획 1회)를 붙인다. 예전에는
게이트마다 하나씩 막아서, 하나를 해결하면 다음 게이트가 또 막았다. 다른 의무가 남아 있으면 리뷰를 수락하지 않는다(문서 규칙이
리뷰 커서를 기준으로 보기 때문). 처음 볼 때 변경 목록을 만들지 못한 체크아웃(#33)·확인 못 한 Bash 쓰기·부풀린 게이트 로그는 뒤
게이트의 입력을 믿을 수 없게 하므로, 그때는 그 항목과 앞서 찾은 수정 항목만 나열한다.
일부 파일의 리뷰나 테스트를 릴리스 때 하기로 했다면, 사용자가 `.goodboy/policy.md`의 `decide: human` 항목에
`defer-review: <글롭>`이나 `defer-test: <글롭>`을 적는다(v0.38.3, N8b, #44). 그러면 Stop의 리뷰 게이트와 테스트 게이트는 그
파일을 판정에서 빼고(문서 규칙은 그대로), 상태 표시줄에 `⏸ push 때 리뷰 N·테스트 M`으로 남은 개수를 보여 준다. 대신 다음
`git push`가 그 근거를 요구한다: 미룬 테스트 파일은 push하는 트리의 통과한 층1 기록이 `tested_files`에 적고 있어야 하고, 미룬
리뷰 파일은 push하는 그 내용을 본 리뷰가 있고 그 파일에 high 지적이 없어야 한다. 없으면 push를 막고, 넘기려면 push 승인 마커를
쓴다. 미룸은 사용자가 지울 때까지 남으므로 push마다 그때가 릴리스 시점이다. 이 항목은 사용자만 추가한다(모델의 Edit·Write는
막힌다). 세션 시작 뒤에 추가한 항목은, 그 세션에서 작업 중에 정책 파일이 바뀐 적이 없으면 바로 다음 Stop부터, 바뀐 적이 있으면
다음 세션부터 적용된다. push가 보내는 커밋은 로컬의 원격 추적 ref가 아니라 실제 원격에 `git ls-remote`로 물어서 정한다. 이때
저장소·사용자·ssh 설정은 읽지 않으므로(모델이 그 설정에 심은 프로그램이 훅 안에서 돌지 않게), 사용자 설정이 있어야 읽히는
원격(사용자 자격 증명 도우미가 필요한 비공개 https, `~/.ssh/config`의 호스트 별칭·키)은 미룸이 있는 동안 push가 막힌다. macOS
기본 git의 키체인 도우미처럼 root 소유 시스템 설정은 그대로 쓴다. 원격에 push URL이 여러 개면 git처럼 모두 확인해서, 그중
하나라도 없는 커밋을 보내는 것으로 본다. 상대 경로 원격은 git처럼 저장소 최상위 기준으로 읽고, `~`로 시작하는 로컬 경로 원격과
git 2.32 미만(사용자 설정을 끌 수 없음)은 미룸이 있는 동안 push가 막힌다. `GOODBOY_PUSH_REGRESSION=warn`은 회귀 검사만 경고로
바꾸고, 미룬 파일의 근거는 그 push에서도 요구한다.
훅과 모델의 Bash는 같은 OS 사용자로 돌기 때문에, 아래 보호는 우회를 어렵게 하고 드러나게 할 뿐 원리적으로 막지는 못한다
(예: 호출이 끝난 뒤 백그라운드 프로세스가 만드는 마커, 인터프리터로 만든 결과 파일). 자세한 목록은 계획서 §10.10.

<details>
<summary>규칙 17개 표 펼쳐 보기</summary>

| 규칙 | 동작 | 끄기/조정 |
|---|---|---|
| Stop 게이트 탈출구 제거 | 리뷰·테스트·검증·인용 게이트는 근거가 생길 때까지 계속 막는다(횟수로 통과하지 않음). 2번 연속 막히면 사용자에게 `! touch .claude/.goodboy-stop-approved-<세션>.txt`(이번 한 번 통과) 안내. 테스트를 돌릴 수 없는 환경이면 근거(실행한 명령과 출력)가 있는 `blocked` 결과로 "검증 안 됨" 상태로 턴을 마친다 | 각 게이트의 기존 env |
| 실행 중인 에이전트를 기다림 (v0.37.1, #44) | 미루는 것은 결과를 만드는 에이전트의 종류에 따라 정해진다. `goodboy:test-*` 에이전트가 실행 중이면 검증 게이트의 차단이 경고로 바뀌고(실패 표시는 남고 근거 게이트부터 뒤 게이트는 그대로 돈다), 테스트 게이트의 차단도 경고로 바뀌며(세션 시작 시점을 알 수 없는 저장소라 막는 시작 게이트(#33)는 미루지 않는다) 그 Stop은 거기서 끝난다(뒤의 문서 규칙·리뷰 게이트도 그 턴에는 돌지 않는다. 게이트 로그에 `deferred-for-agents(에이전트 이름)`). `goodboy:review-*` 에이전트가 실행 중이면 근거 게이트 뒤에서 Stop이 끝나므로 테스트·문서·리뷰 게이트가 함께 기다린다(v0.38.2부터는 검증·인용 항목이 이미 있으면 그 항목으로 막고, 시계는 시작하지 않는다). 다른 에이전트나 백그라운드 셸은 아무것도 미루지 않는다. 대기마다 첫 보류부터 45분이 지나면 더는 기다리지 않는다(v0.38.2부터: 실행 중인 작업 목록(`background_tasks`)을 받았는데 테스트·리뷰 에이전트가 하나도 없는 Stop에서 대기가 끝나고, 다음 보류가 새 시계를 연다. 예전에는 세션의 첫 보류부터 재서 긴 세션 후반에는 미루지 못했다. 시계는 상태 보호 대상인 세션 파일 `agent-deferral.json`에 있고, 읽거나 쓸 수 없으면 미루지 않는다). 보류는 근거가 아니다: 에이전트가 끝난 뒤 기록이 없거나 맞지 않으면 다음 Stop이 막는다. 테스트 게이트가 막을 때마다 게이트 로그에 그 시점의 `background_tasks` 요약이 한 줄 남는다 | 없음(45분 상한) |
| 승인 마커는 사용자만 | 모델이 `.claude/.goodboy-*-approved-*` 마커(대소문자 무관)를 만들거나 고치면 차단한다. Bash 호출이 새로 만든 마커는 호출이 끝나면 지우고(이름으로 비교하므로 `touch -t`로 시각을 바꿔도 소용없음), 모델의 Bash 호출 중에 생긴 마커(다른 폴더 포함, 커널이 정하는 ctime으로 판단)는 쓰지 않는다. 사용자의 `! touch`는 도구 훅을 거치지 않으므로 그대로 동작한다 | `GOODBOY_MARKER_GUARD=off` |
| 게이트 상태 보호 | Stop 게이트가 읽는 주요 세션 상태(편집 기록·리뷰/테스트 커서·디스패치 로그·스킬 근거·검증 실패 표시·에이전트 보류 시계)와 프로젝트의 검증 통과 기록(`goodboy-project-*/validation-passed.json`, v0.37.1부터 Write·Edit 도구로도 쓸 수 없다)을 Bash로 바꾸는 명령은 막고, 그래도 바뀌면 호출 뒤(사후 훅이 없으면 다음 Stop에서) 되돌린다 | — |
| 결과 기록 제한 | 테스트 결과(`test-write`)는 테스트 에이전트만, 리뷰 결과(`review-write`)는 리뷰 에이전트만 기록한다(메인 세션 불가). `.claude/tests`·`.claude/reviews`에 직접 쓰거나 복사하는 것도 막는다(경로가 적힌 `python3 -c` 같은 스크립트 포함). `cat`·`sed -n`·`jq`·`git log` 같은 읽기와 다른 프로젝트(`mktemp` 샌드박스)의 결과 폴더는 해당 없음 | `GOODBOY_RESULT_GUARD=off` |
| 간접 쓰기 기록 | `python3`/`node`/`sh -c`/`find -exec` 등이 쓴 프로젝트 파일과, `mv`/`cp`/`git mv`·`git checkout` 등으로 옮기거나 복사한 파일(시간이 그대로여도, 디렉터리째 옮겨도)은 편집 기록에 남겨 리뷰·테스트 대상이 되게 한다(차단은 아님) | `GOODBOY_BASH_WRITE_GATE=off` |
| push 전 테스트 확인 | `git push`(기능 브랜치·태그 포함, `--dry-run`·삭제 제외; `sh -c`·git 별칭 안의 push 포함), MR/PR 생성(`gh pr create`, `glab mr create`), 샌드박스가 아닌 곳으로의 배포, `/ship`·`/land-and-deploy` 전에, **보내는 내용과 정확히 같은 트리**를 테스트한 통과 결과(실행된 스위트와 실재하는 테스트 파일 포함)가 있어야 한다. 테스트 후 커밋은 괜찮고, 테스트 후 편집은 다시 테스트해야 한다. 배포·publish는 작업 트리를 그대로 보내므로 작업 트리와 비교한다. `--all`·`--tags`·`--mirror`·`--follow-tags`, 설정(`remote.*.push`, `push.default=matching`)이나 환경 변수가 정하는 push, ref가 `$(…)`에서 나오는 push처럼 무엇이 나가는지 알 수 없는 push는 막는다(이름을 지정해 push). 환경 변수(`GIT_DIR`, `HOME`, `GIT_CONFIG*` 등)나 `--git-dir`·`-c include.*`로 설정·저장소를 바꾼 push, 그리고 그렇게 바꾼 상태의 별칭일 수 있는 git 명령도 막는다(`git log` 같은 내장 명령은 별칭이 될 수 없어 통과). `blocked` 결과로는 통과하지 않는다. 테스트 없이 보내려면 사용자가 `! touch .claude/.goodboy-push-test-approved-<세션>.txt`(한 번) 트랙 I(I4)부터는 같은 트리의 **전체 회귀** 통과 기록도 필요하다: 테스트 에이전트가 `cli.ts regression`을 실행하면 goodboy가 프로젝트의 전체 테스트 명령(package.json의 `test:all` 또는 `test`와 e2e 스크립트, pytest, `go test ./...`, `cargo test`, Gradle `./gradlew test`, Maven `./mvnw test`(래퍼가 없으면 `gradle test`·`mvn test`), `make test`)을 직접 찾아 돌리고 종료 코드·시간·트리를 기록한다(`.claude/tests/regression/`). 여러 언어가 섞인 저장소는 찾은 명령을 모두 돌리고, 실행 중에 작업 트리가 바뀌면(커밋도 ignore도 안 된 생성 파일 등) 실패로 기록한다. 실패하면 실패한 명령과 출력 끝부분을 알려 준다. goodboy가 잰 통과 회귀가 1시간을 넘는 프로젝트는 그 트리의 층1 통과 결과로 확인한다(바뀐 코드를 불러오는 기존 테스트를 함께 돌리는 것은 Stop의 기존 테스트 규칙이 맡는다). 테스트한 트리 위에 문서(`docs/`·`doc/`의 Markdown·reST·AsciiDoc, 루트의 README·CHANGELOG·LICENSE 등)만 바꾼 커밋은 새 테스트 결과 없이 통과하고, 전체 회귀는 그 테스트한 트리의 기록으로 확인한다(트랙 I6). 막을 때는 기록이 인정되지 않은 이유와 사용자 승인 마커 경로를 알려 준다 | `GOODBOY_PUSH_TEST_GATE=on\|warn\|off`, 전체 회귀만 `GOODBOY_PUSH_REGRESSION=on\|warn\|off` |
| 커밋 이슈 번호 | 모든 `git commit`(메인·에이전트, `sh -c`·heredoc 스크립트·git 별칭 안 포함)은 메시지에 이슈 번호가 있어야 한다: Jira 키(`ABC-123`) 또는 `#123`·`owner/repo#123`(`UTF-8`, `GPL-3` 같은 표준·라이선스 표기는 제외). `-m`, `--trailer`, `-F` 파일(일반 파일만), heredoc 메시지(`-m "$(cat <<'EOF' …)"`)를 읽고, `--amend --no-edit`·`-C`·`--fixup`은 재사용하는 커밋의 메시지를, 충돌 병합 뒤 `--no-edit`은 병합 메시지를 본다. 메시지 없이 편집기를 여는 커밋도 막는다. 이슈 번호를 모르면 모델은 사용자에게 묻는다. 프로젝트별로 `.goodboy/commit-issue` 첫 줄에 정규식(예: `\bPROJ-\d+\b`)이나 `off`를 적는다. 세션은 시작할 때의 설정을 쓴다: 세션 중에 바꾸거나 지우거나 심볼릭 링크로 바꾼 파일은 다음 세션(재개 포함)부터 적용된다(모델이 스스로 끌 수 없게). `git merge`·`revert`·`cherry-pick`이 만드는 커밋은 대상이 아니다 | `GOODBOY_COMMIT_ISSUE=on\|off` |
| 커밋·푸시 검사 (실제 데이터, v0.37.0 M6f) | 실제 데이터가 든 프로젝트에서 `git commit`·`git push`(Bash·Monitor·PowerShell, `-C`·별칭·`sh -c` 포함)가 내보낼 내용(커밋될 트리·메시지·경로, 푸시로 나가는 객체)에 주민번호·사업자번호·카드·전화·이메일·비밀값 모양이 있거나 검사하지 못한 파일(이진·4 MB 초과·예산 초과)이나 명령(실행 때 만들어지는 git 호출, 약어로 쓴 옵션, 원격 추적 ref를 옮기는 `update-ref`)이 있으면 `경로:줄 종류`(값 없이)로 막는다. 사용자가 거부 메시지의 `! echo <다이제스트> > .claude/.goodboy-commit-scan-approved-<세션>.txt`를 실행하면 그 내용에 한해 한 번 통과(서브에이전트는 BLOCKED). Claude Code 밖의 커밋은 `cli.ts git-hooks install` hook이 검사 ([아래](#기존-코드-완전-테스트--격리-샌드박스-v0370-트랙-m)) | 스위치 없음 (`git-hooks uninstall`) |
| 실제 데이터 접근 (v0.37.0 M6b) | 실제 데이터가 든 프로젝트(또는 사용자 등록부에 오른 프로젝트)에서 덤프·입력 로그·등록부·샌드박스 원본 출력을 읽거나 옮기는 호출(Read·Grep·Glob, `cat`·`file -f` 등의 셸 읽기, `docker exec/cp/logs/inspect/debug`·샌드박스 DB를 향한 DB 클라이언트·docker 소켓, 그런 경로를 바인드하거나 `--privileged`·`--pid=host`로 띄우는 `docker run`, 그런 경로로 가는 링크 만들기)을 막고 `sandbox-data`(스키마·건수·핸들만)로 안내한다. 개인정보 게이트 스위치를 명령에 붙이는 호출은 래퍼 뒤에 있어도 언제나 막는다. 사용자가 거부 메시지의 마커를 만들면 한 번 통과(서브에이전트는 BLOCKED) ([아래](#기존-코드-완전-테스트--격리-샌드박스-v0370-트랙-m)) | `GOODBOY_SANDBOX_DATA_GATE=off`(설정의 환경변수) |
| 외부·운영 시스템 (R2) | `.goodboy/hosts`에 `production`으로 적힌 곳을 바꾸는 명령은 사용자 승인 마커가 있어야 한 번 실행된다. 서브에이전트가 목록에 없는 외부 시스템을 바꾸려 하면 차단(샌드박스로 바꾸거나 BLOCKED로 반환). 조회는 항상 통과. 항목에는 포트를 붙일 수 있다(`allow db.dev:5433`, `production db.corp:5432`, IPv6는 `[::1]:5432`): 같은 호스트의 데이터베이스를 포트로 구분한다. 포트가 없는 항목은 모든 포트에 적용되어 기존 파일은 그대로 동작한다. 포트가 붙은 production 항목은 그 포트와, 명령에 포트가 드러나지 않는 대상(`psql -h db`처럼)을 막고, 포트가 붙은 allow 항목은 그 포트만 허용한다. 같은 대상에 production과 allow가 함께 해당하면 production이 이긴다. hosts 파일은 상위 폴더까지 모두 합쳐 읽으므로 하위 폴더의 파일이 상위의 production 항목을 없애지 못한다. 모델은 hosts를 추가할 수 있지만 production 항목을 지우거나 낮출 수 없다(Bash로 지우면 되돌림). 한 세션 안에서는 한 번 본 production 항목이 사라지지 않는다(파일을 못 읽게 만들어도 마찬가지). hosts 파일을 일반 파일로 읽을 수 없으면(권한 없음, 폴더로 바뀜 등) 고칠 때까지 모든 외부 호스트를 production으로 본다(다음 세션에도, 차단 문구에 그 파일 경로가 나옴). 사용자가 직접 지운 항목은 다음 세션부터 적용된다 | `GOODBOY_OUTWARD_GATE=on\|warn\|off` |
| 위임 가드 | 메인 → 리드 → 멤버 2단계까지. 리드만 자기 멤버를 부르고, 그 호출은 포그라운드로 바꿔 결과를 합친다. 같은 에이전트·같은 프롬프트 재호출은 근거(새 요청, 범위 파일 변경, BLOCKED 1회 재시도, 더 강한 모델/effort 1회)가 있을 때만. 서브에이전트의 `claude -p` 차단(`timeout`·`nohup`·`sh -c` 안 포함). 실패한 에이전트 호출은 실행 중에서 빠지고 1회 재시도 가능. 폭주는 반복으로 판단한다: 한 요청 안에서 같은 에이전트에 거의 같은 지시(앞뒤 200자와 가리키는 파일이 같음)를 세 번째 내는데 그사이 바뀐 것이 없으면 막는다 | `GOODBOY_SPAWN_GATE=on\|warn\|off`, 퓨즈 `GOODBOY_SPAWN_LIMIT`(요청당 30, 넘으면 사용자에게 계속할지 묻게 함), `GOODBOY_SPAWN_LIMIT_LEAD`(리드 실행당 멤버 6), `GOODBOY_SPAWN_CONCURRENCY`(메인 세션에서 동시에 3), `GOODBOY_SPAWN_LIMIT_SESSION`(150) |
| 역할별 model/effort | goodboy 에이전트 호출에 정책표의 model·effort를 적용(낮추지는 않음) | `GOODBOY_ROUTING_GATE=off` |
| 역할 제한 | goodboy 에이전트는 자기 역할이 허용한 파일만 쓰고 자기 도구 스킬만 쓴다. 읽기 전용 역할은 Bash의 `cp`/`mv`/`rm`/`touch`, `perl -i`, 변경하는 git 명령, `.git/`·`.claude/` 쓰기도 막힌다 | — |
| 워크플로 스킬 | 메인이 부른 워크플로 스킬을 기록한다. 맞는 스킬이 없었으면 `skill-gap`으로 이유를 남길 수 있다(월간 점검용). v0.39.0부터 스킬 없이 코드를 고쳐도 막지 않는다 | 기록 위치 `GOODBOY_LOG_DIR` |
| effort 조언 | 같은 게이트에 두 번 막히면 한 단계 위를, 문서만 고치면 아래를 턴 끝에 한 번 권고 | `GOODBOY_EFFORT_ADVICE=off` |
| 설정 경고 | 새/재개 세션에서 `CLAUDE_CODE_EFFORT_LEVEL`(모든 effort 덮어씀), 깊이 2 미만 설정을 경고 | — |
| 스킬 effort | goodboy 스킬은 자기 effort(frontmatter)로 그 턴만 실행되고, 세션 effort와 다르면 한 줄로 알린다 | `GOODBOY_SKILL_EFFORT=auto\|off` |
| 테스트 기록 측정 | 테스트 결과의 스위트마다 유형(`unit`·`integration`·`ui`·`e2e`)과 걸린 시간을 기록하고, 유형별 개수·시간 합계(`by_type`)를 남긴다. 커버리지는 프로젝트에 있는 도구로 재고(설치하지 않음), 바뀐 줄 중 실행된 줄(`cli.ts diff-coverage`)을 함께 기록한다. 퍼센트는 기록만 하고, 바뀐 줄은 트랙 I부터 모두 실행돼야 통과한다(층1 표 참고) | — |
| Codex 2차 의견 | 켜면 리뷰마다 로컬 Codex CLI가 변경분을 읽기 전용으로 리뷰하고, 그 결과를 `source: "codex"`로 같은 리뷰 결과에 넣는다. 변경분이 사용자 본인의 Codex 로그인으로 OpenAI에 전송되므로 기본은 꺼짐. Codex가 없거나 실패하면 `skipped`로 기록하고 진행 | `GOODBOY_CODEX=on\|off`, `GOODBOY_CODEX_MODEL` |

</details>

#### 프로젝트 모드 (v0.32.0, 트랙 H)

현재 폴더(세션의 cwd)의 `CLAUDE.md`에 `goodboy: non-project` 한 줄이 있으면 **비프로젝트** 폴더이고,
나머지는 모두 프로젝트다(하위 폴더로 이어지지 않고, `~/.claude/CLAUDE.md`는 보지 않는다). 비프로젝트
폴더에서는 테스트 게이트와 프로젝트 문서 규칙이 꺼지고, 리뷰 게이트와 안전 규칙(R2, 위임 가드, 간접 쓰기
기록)은 그대로다. 이 줄은 사용자만 넣을 수 있다: 이번 세션에서 사용자가 그 줄을 직접 입력했거나,
AskUserQuestion에서 `non-project`가 들어간 답을 고른 경우에만 모델의 쓰기가 통과한다. 세션은 시작할 때의
모드를 쓴다: 세션 중에 생긴 줄은 위 근거가 있어야 효과가 있다(어떤 방법으로 썼든). 줄을 지우는 것은 바로
적용된다. 편집 도구로 goodboy의 세션 상태(`$TMPDIR/goodboy-session-*`)를 쓰는 것도 막는다.

#### 프로젝트 지식 파일과 내용 주입 (v0.32.0, 트랙 H)

프로젝트마다 `.goodboy/policy.md`(정책과 지난 결정, 항목마다 `decide: ai|human`·출처·날짜·확인일)와
`.goodboy/docs.json`(문서 지도: 문서별로 다루는 코드 경로와 세션 시작 시 읽을지)을 git으로 관리한다.
세션이 시작되면(새 세션, 재개, `/clear`, 압축 후) goodboy가 그 파일들의 **내용을 컨텍스트에 직접 넣는다**
(`policy.md` 먼저). 파일마다 프로젝트 기준 경로, sha256 앞 12자, 줄 수와 BEGIN/END 표시줄로 감싼 본문이 붙는다. 본문은 파일을 UTF-8로
읽은 텍스트이고(UTF-8이 아닌 바이트는 U+FFFD로 보인다), 끝 줄바꿈이 없으면 하나 붙인다. 해시는 원본 바이트의 것이다.
프로젝트 밖을 가리키는 링크(`policy.md`나 문서 항목)는 따라가지 않는다.
Claude Code는 한 번에 넣는 추가 컨텍스트를 10,000자로 자르므로, 결정 권한·테스트 안내·알림과 합쳐 9,500자를
넘기지 않는다. 한 파일이 통째로 들어가지 못하면 잘라 넣지 않고, 그 파일을 끝까지 Read 하라는 한 줄(경로, 크기,
"여기 들어갈 크기를 넘음")만 넣는다. 넣은 뒤 파일이 바뀌면(사용자·git·서브에이전트의 편집) 다음 도구 호출 전
(PostToolUse)과 다음 턴 시작(UserPromptSubmit)에 바뀐 파일의 새 내용을 다시 넣는다. 예전에는 이 파일을 다 읽기 전까지
다른 도구를 막는 읽기 게이트였고, 지금은 게이트 없이 내용을 넣는다. 메인 세션 자신의 Edit/Write/
MultiEdit는 모델이 아는 내용이라 조용히 기록만 갱신한다. 정책 파일이 없으면 `keep-project-knowledge` 스킬로 먼저
만들라고 안내한다(작업을 마친 뒤 한 번 제안하고, 저장소를 살펴 초안을 만든 뒤 사람이 정할 항목만 묻는다). 정책
파일은 200줄 예산이 있다. 끄기: `GOODBOY_POLICY_GATE=off`(주입을 끈다; 이름은 예전 읽기 게이트에서 그대로).
완료 확인: `bun lib/cli.ts knowledge-check`.

#### 문서 규칙과 테스트 카탈로그 (v0.32.0, 트랙 H)

문서 지도에서 어떤 문서가 다루는 코드(`covers` 글롭)가 이번 작업에서 바뀌었는데 그 문서는 그대로면, 턴을
끝낼 때 그 문서를 짚어 막는다(프로젝트 폴더만, 테스트 게이트 다음·리뷰 게이트 앞). 통과하는 길은 둘이다:
문서를 고치거나, 문서가 여전히 맞으면 `docs.json`의 그 문서 항목에 `checked`(UTC 시각)를 적는다. `checked`는
바뀐 뒤의 시각이어야 하고, 이번 작업에서 `docs.json`을 편집한 기록보다 늦을 수 없다(미래 시각을 미리 적어 두는
것은 통하지 않는다). 지도가 못 보는 변경은 리뷰 몫이다. 끄기: `GOODBOY_DOCS_GATE=off`.
`bun lib/cli.ts test-catalog`는 테스트 파일에서 `.goodboy/test-catalog.md`(기능 → 테스트 종류: unit,
integration, ui, e2e)를 만든다. 생성 파일이라 문서 규칙은 편집 기록 대신 다시 만들어 비교한다(git이 테스트
파일 목록을 못 주면 카탈로그를 쓰지 않고 규칙도 통과). v0.37.1부터는 카탈로그가 문서 지도에 있고 문서 규칙이
오래됐다고 판정하면, 턴을 끝낼 때(다른 게이트의 차단에 답하는 `stop_hook_active` Stop 포함) goodboy가 같은 생성기로
카탈로그를 다시 쓰고 그 판정에서 카탈로그를 뺀다. 내용이 다를 때만 임시 파일로 쓰고 바꿔치기하며, 리베이스·머지 중이거나
카탈로그가 심볼릭 링크이면 쓰지 않고(규칙은 전과 같이 막는다. git이 목록을 못 주면 쓰지 않고 규칙도 통과한다),
파일 이름과 제목의 줄바꿈은 공백으로, `|`는 `\|`로 바꿔 적고 심볼릭 링크인 테스트 파일은 건너뛴다. 이 쓰기는 편집 기록이
아니라서 리뷰·테스트 대상이 되지 않는다. 세션이 받는 CLAUDE.md가 하나도 없으면(현재 폴더와 상위
폴더 포함) 새 세션에서 `/init`을 프로젝트당 한 번 권하고, 300줄을 넘으면 새 세션·재개 때 알린다(사용자에게만).

#### 전역 CLAUDE.md 없이 (v0.32.0, 트랙 H)

goodboy는 CLAUDE.md를 배포하지 않는다. 훅이 강제하는 규칙은 글이 필요 없고(위임 가드: 리드가 아닌 서브에이전트의
Agent 도구와 모든 서브에이전트의 `claude -p` 차단), 훅이 검사할 수 없는 안내는 goodboy의 주입으로 전달된다
(일반 작업 프롬프트에 R1, goodboy 명령에는 그 대신 필수 입력 체크리스트, 둘 다 R2, 세션 시작 시 지식
파일·결정 권한, 모든 goodboy 에이전트가 미리 읽는 follow-agent-rules).

#### 테스트 티어 조언 (v0.32.0, 트랙 H)

`test-write`가 기록할 때마다 프로젝트의 테스트 프로필(`.claude/.goodboy-test-profile.json`, 로컬 파일)에
종류별 테스트 수·시간·측정 시각을 남긴다. 일부만 돌린 기록은 프로필을 줄이지 않는다(30일 지나면 갱신).
측정된 전체 시간이 10분을 넘으면 세션 시작 때 한 번 권한다. 1시간 이하면 커밋 때 unit·integration, 푸시 전
전체를 돌리고, 1시간을 넘으면 푸시 전 영향받는 테스트, 릴리스나 요청 때 전체 E2E를 돌린다. 조언일 뿐 막지
않으며, 구성 적용은 사용자가 정한다.

#### 결정 권한: ai와 human (v0.32.0, 트랙 H)

모든 확인 항목은 `ai`(증거로 판정: 명령·테스트·파일 확인으로 통과시키고 묻지 않는다) 아니면 `human`(사용자가
정한다: 정해질 때까지 그 일은 멈춘다)이다. 이유를 적는다고 바뀌지 않는다. 기본 human 항목은 요구사항 해석,
범위 변경, UX 선택, 라이브·외부 시스템, 되돌릴 수 없는 삭제·마이그레이션, 보안·비용 트레이드오프, 정책 예외,
문구·어조, 증거로 판정하지 못한 ai 항목이다. 훅은 이 가운데 일부만 막는다: `.goodboy/hosts`에 production으로
적힌 호스트를 바꾸는 명령(다른 호스트는 R2 안내만), goodboy 워크플로 명령(`/fix-bug` 등)의 프롬프트에
`rm -rf`·`--force`·마이그레이션이 있는 작업(위험 게이트, 사용자 승인 마커까지). 나머지는 묻는 것이 모델의 몫이다. 기본 ai 항목은 goodboy 훅이 이미 증거로 판정하는 것들이다(지식 파일
읽기, 편집 전 읽기, 인용 확인, 타입 검사, 테스트, 리뷰, 커밋 이슈 번호). 프로젝트 항목은 `.goodboy/policy.md`가
더한다: `ai`는 `evidence:`가 있어야 ai이고, 그 밖에는 모두 human으로 친다(애매하면 사람이 정한다). 메인 세션은
게이트마다 열린 human 항목을 한 번에 묶어 한국어로 묻고, 서브에이전트는 `status: blocked`로 질문을 돌려준다.
요청이나 사용자 답, 정책 항목으로 이미 정해진 것은 다시 묻지 않는다. 세션 시작 시 이 규칙이 모델에 전달되고
(프로젝트 폴더만), 리뷰(check-evidence, check-spec-coverage)는 `bun lib/cli.ts decisions` 목록으로 사용자 결정
없이 정해진 human 항목을 찾는다(프로젝트 항목은 high, 기본 항목은 medium). 사용자가 내린 결정은 정책 항목으로
기록되어(`keep-project-knowledge` 갱신 모드) 다음부터 ai 항목이 된다.

#### 에이전트 24개와 도구 스킬 29개

에이전트 이름은 `<팀>-<역할>`이고 리드는 `-lead`로 끝난다(전체 표: 계획서 §10.3). 리뷰 게이트는
`goodboy:review-all`(구 review-changes), 테스트 게이트와 push 확인은 `goodboy:test-unit`(구 test-changes)을
안내한다. 실제 실행에서 결과 파일을 남기는 것이 확인된 에이전트만 게이트가 안내하고, 나머지는 직접
불러 쓸 수 있다.

| 팀 | 에이전트 |
|---|---|
| research | research-lead, research-web, research-code, research-cause |
| build | build-backend, build-frontend, build-data, build-infra, build-docs, build-run |
| review | review-lead, review-all, review-spec, review-quality, review-security, review-ui, review-infra, review-evidence |
| test | test-lead, test-unit, test-spec, test-ui, test-security, test-probe |

에이전트 정의는 역할·한계·쓸 도구 스킬만 담고, 절차는 도구 스킬(`skills/<이름>/SKILL.md`, `/` 메뉴에는
안 보임)에 있다. 모든 에이전트는 `follow-agent-rules`(leaf 실행, R1/R2, 결과는 CLI로만, 반환 형식)를 미리
읽는다. 도구 스킬: write-migration, isolate-cause, write-api-contract, edit-infra-safely,
check-spec-coverage, check-security, check-infra-config, check-evidence, write-regression-test,
probe-runtime, attack-sandbox, cite-sources, summarize-diff, follow-design-tokens, check-code-quality,
check-ui-states, run-e2e, record-review, record-tests, run-long-command, run-codex-review,
measure-coverage, follow-agent-rules, keep-project-knowledge(`/` 메뉴에도 보임, 트랙 H),
report-goodboy(`/report-goodboy`, 트랙 J: goodboy 자체의 문제를 현장 리포트로 남김),
cli-update-check(`/cli-update-check`, 트랙 K: CLI 업데이트 뒤 사용자 설정 점검),
setup-test-infra(트랙 L: `/backfill-tests`가 쓰는 테스트 도구 구성),
run-sandbox(트랙 M: 격리 샌드박스가 있는 프로젝트에서 테스트 에이전트가 스위트를 돌리는 절차),
check-data-privacy(트랙 M, M6g: 실제 데이터 샌드박스의 설정과 데이터 헬퍼를 쓰는 테스트가 데이터를 꺼낼 수 있는지 보는 개인정보 점검).

## 결정 근거 기록 (4분류)

모든 카테고리 Skill이 작업 전에 `## 근거` 섹션에 결론과 근거를 짧게 요약하도록 요구한다.
리뷰(`hallucination` 축)가 이 섹션의 가정·추측을 검증한다. 구 헤딩 `## 추론` / `### 추론`도 계속 인식한다.
영문 응답(예: 서브에이전트)은 `## Rationale` 아래 `### Facts` / `### Judgments` / `### Assumptions` /
`### Speculation`으로 써도 같은 섹션으로 읽는다. 소제목 뒤의 설명(`### 사실 (검증됨)`)은 무시하고 앞 낱말로 분류한다.

```markdown
## 근거

### 사실 (검증됨)
- 실제 Read한 코드/문서로 확인된 것만

### 판단 (확인된 사실에서 나온 결론)
- 결론만 한 줄씩

### 가정 (정보 부족)
- 사용자가 "확인 필요"라 답한 항목 — 어떻게 가정하고 진행할지

### 추측 ⚠️ (근거 약함)
- 검증 없이 채운 부분. 리뷰 서브에이전트가 우선 검증
```

PreToolUse의 근거 게이트는 코드 편집(Edit/Write/MultiEdit) 직전에 최근 assistant 텍스트에서 이 섹션을 찾는다.
문서와 정적 미리보기 편집은 기본 면제(트랙 I3a 분류기 기준, MDX는 코드).

| env | 효과 |
|---|---|
| `GOODBOY_REASONING_GATE=warn` (기본) | 차단하지 않는다. 섹션이 없거나 비어 있으면 에이전트 스코프(메인/서브에이전트별)당 1회만 안내하고 이후는 게이트 로그만 남긴다. 텍스트 없이 바로 편집(무언 편집)은 로그만 |
| `GOODBOY_REASONING_GATE=deny` | 섹션 미인식·무언 편집·빈 섹션을 차단 (2회 차단 후 3번째에 지연 모드 escape, 재시도 플러시 대기, 지연 확정 포함 — 아래 트러블슈팅 참조) |
| `GOODBOY_REASONING_GATE=off` | 근거 게이트 전체를 끈다 |

## 위험도 게이트

룰 기반 위험도 분류:

- 카테고리 기본값 (Skill frontmatter의 `risk_default`)
- 변경 파일 3+개면 한 단계 상향
- 위험 키워드 감지 (prod, production, 운영, DROP TABLE, migrate, rm -rf, --force) → 위험으로 고정

위험도별 게이트:

- **단순(simple)**: 자동 진행 — 결정 근거 기록만 필수
- **중간(medium)**: 추측 카테고리에 항목 있으면 사용자 확인 권장
- **위험(risky)**: 항상 사용자 승인 마커 (`.claude/.goodboy-risk-approved-<세션 태그>.txt`) 확인

사용자가 위험 작업 승인하려면 **사용자가 직접** 마커를 만듭니다(Claude Code 프롬프트에서 `!` 접두로 실행).
마커 이름에는 세션 태그(세션 ID 앞 8자)가 붙고, 정확한 명령은 차단 메시지에 그대로 나옵니다:

```bash
! touch .claude/.goodboy-risk-approved-7d9ae000.txt   # 예시 — 차단 메시지의 명령을 쓰세요
```

승인은 그 세션의 그 작업에만 적용됩니다. 같은 저장소의 다른 세션을 풀지 않고, 다른 세션의 새 작업이 이 승인을
지우지도 않습니다. 같은 세션이 새 카테고리 커맨드를 시작하면, 하위 디렉터리(`pkg/` 등)에서 준 승인까지
모두 회수됩니다. `.claude/` 폴더가 없는 저장소라도 차단 시점에 폴더가 만들어지므로 명령이 그대로 동작합니다.
위험 세션에서는 모델의 Bash/Write가 막혀 있어 모델은 마커를 만들 수 없습니다. 분류가 틀렸다면
같은 커맨드를 `--risk simple`로 다시 실행하세요. 조회용 명령(`git status/diff/log/show`, `ls`, `cat`,
`head`, `tail`)은 위험 세션에서도 허용됩니다. 단 파일을 쓰거나 프로그램을 실행하는 옵션(`--output`,
`--ext-diff` 등)이 붙으면 허용하지 않습니다 — 승인 마커도 파일이라 모델의 자기 승인 경로가 되기 때문입니다.
영문 키워드는 단어 단위로 판정합니다(`prod`는 위험, `product`는 아님).

## 설치 범위와 전환

Good Boy는 표준 플러그인 설치 범위를 따른다.

| 범위 | 위치 | 적용 대상 |
|---|---|---|
| **user** (글로벌) | `~/.claude/settings.json` | 내 모든 프로젝트 |
| **project** | `<repo>/.claude/settings.json` | 이 프로젝트 + (git 공유 시) 팀 |
| **local** | `<repo>/.claude/settings.local.json` | 이 프로젝트, 본인만 |
| **session** | `claude --plugin-dir <path>` | 그 세션만 (일시적) |

설치:

```bash
/plugin install goodboy@goodboy --scope project   # 또는 user | local. 기본은 user(글로벌)
```

> Good Boy는 모든 편집마다 근거·리뷰 게이트가 끼어드는 무거운 플러그인이다.
> **글로벌(user)보다 project / local / session 범위를 권장한다.**

### 범위 전환 (이미 설치된 플러그인의 범위 변경)

<details>
<summary>재설치·UI·비활성화 방법과 주의점 펼쳐 보기</summary>

**범위만 바꾸는 단일 명령은 없다.** 재설치 패턴을 쓴다:

```bash
claude plugin uninstall goodboy@goodboy --scope <기존>
claude plugin install   goodboy@goodboy --scope <새범위>
/reload-plugins
```

UI로:

```
/plugin → Installed 탭(User/Project/Local로 그룹화) → goodboy 선택 → Uninstall
        → Discover 탭에서 원하는 scope로 재설치
```

제거 없이 잠깐 끄려면(비활성화/재활성화):

```bash
claude plugin disable goodboy@goodboy
claude plugin enable  goodboy@goodboy
```

주의:

- 언인스톨은 CLI(`claude plugin uninstall`)가 TUI보다 안정적이다 (이슈 #52456).
- `enabledPlugins`를 `settings.local.json`에만 두면 무시되는 버그가 있다 (이슈 #25086).
  local 범위를 쓸 때는 `settings.json`에도 같은 키를 함께 둘 것.

</details>

## 컨텍스트 자동 관리 (auto-compact)

긴 세션에서 컨텍스트가 가득 차는 것을 막기 위해, Good Boy의 **Stop hook이 매 턴 transcript에서
컨텍스트 점유율을 계산**한다.

- 점유율 30%부터 +10%p마다 **컨텍스트 경고(H1-01)** 를 `systemMessage`로 띄우고, 점유율이
  **임계(기본 50%, `GOODBOY_COMPACT_FORCE_PCT`)를 넘고 한도가 확정적이면 H1-03이 `/compact`를
  권하는 안내를 한 번** 띄운다. v0.31.0부터 턴 종료를 막지 않는다 — compact는 사용자만 할 수 있어서,
  막아도 모델이 할 수 있는 일이 없었다. 사용률이 임계 밑으로 내려갔다가 다시 넘으면 다시 안내한다
  (한도 미확정이면 보류).
- 모델/환경과 무관하게 작동한다(transcript의 input + cache_read + cache_creation 토큰을 모델
  컨텍스트 한도로 나눠 계산. 1M 모델은 자동으로 1,000,000 한도로 인식).
- **단 hook이 `/compact` 자체를 실행하지는 못한다** — 실제 압축은 사용자가 수행한다.
- **긴 세션 경고(H1-01)의 토큰 임계**는 한도의 25%가 기본(200K 창=50K, 1M 창=250K —
  v0.27.8, 절대값 50K가 1M 세션을 상시 "긴 세션"으로 오판하던 문제 수정).
  `GOODBOY_TOKEN_WARN`으로 절대값 지정 가능.
- **압축 경계 인식**(v0.27.6): `/compact` 직후에는 압축 후 usage 기록이 플러시될 때까지
  압축 **전** 수치가 최신으로 읽힐 수 있다(실측: 압축 후 6%인데 53%로 재차단). 이제 경계
  마커 이전의 usage는 버리므로, 압축 직후에는 측정 불가로 안내를 보류하고 새 기록이
  플러시되는 대로 압축 후 수치로 판정한다.

### 컨텍스트 한도 판별 방식 (모델별 자동 + env 폴백)

<details>
<summary>판별 순서와 env 설정 펼쳐 보기</summary>

compact 안내(H1-03)는 **모델의 컨텍스트 한도를 확신할 수 있을 때만** 나온다(오탐 방지).
한도는 다음 순서로 판별한다:

1. `GOODBOY_CONTEXT_LIMIT` env (최우선, 사용자 명시)
2. 세션 1M 표식 감지 (`[1m]` — hook 입력 / transcript / settings.json)
3. **모델별 확정 테이블**: Fable/Mythos 패밀리 → **1M 확정**(1M이 기본값이자 최대인
   패밀리라 토글 모호함이 없음, 설정 불필요) · haiku, claude-2/3 세대 → 200K 확정
4. 그 외(1M 토글이 가능한 opus/sonnet 4.6+에 표식이 없는 세션, 미지 신규 패밀리)
   → **한도 미확정으로 간주되어 안내가 보류된다.**

미확정 상태(상태바에 `N%?`로 표시)에서는 셸에서 한도를 명시해 안내를 복구한다
(세션에서 `/context`를 실행하면 창 크기를 확인할 수 있다):

```bash
export GOODBOY_CONTEXT_LIMIT=200000    # 또는 1000000 (1M 세션)
```

(선택) 네이티브 auto-compact도 함께 낮추려면 셸에서:

```bash
export CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=50   # 기본 발동은 ~83%
```

> **주의:** 1M extended-context 모델(예: Opus 1M)에선 이 override가 버그로 무시될 수 있고
> (이슈 #53801), `settings.json`의 `env` 블록도 무시되므로(이슈 #63186) **셸 export로 설정**해야
> 하며, 그래도 동작이 불확실하다. 그래서 **위 Stop hook 경고가 신뢰할 수 있는 기본 메커니즘**이다.

</details>

## 상태바 (선택 설치)

Good Boy의 상태는 3층으로 노출된다:

1. **대화 내 경고 (기본)** — 컨텍스트 성장/긴 세션/게이트 차단 사유. 아무 설정 없이 작동.
2. **상태 파일 (공용 원천)** — Stop hook이 매 턴 `$TMPDIR/goodboy-session-<id>/status.json`에
   스냅샷 기록: 컨텍스트 %(게이트가 쓰는 계산값 그대로), 카테고리/위험도, 리뷰 대기,
   검증 실패, 게이트 deny 누계. 같은 디렉터리의 `gate-log.jsonl`에 게이트 발동/판단불가 이력.
3. **상태바 (선택)** — `/setup-statusline` 스킬로 동봉 상태바를 설치하거나,
   **이미 상태바가 있다면** 그 스크립트가 위 status.json을 읽어 한 칸 추가하면 된다
   (설치 스킬이 두 경우를 모두 안내하며, 기존 상태바를 덮어쓰지 않는다).

동봉 상태바 표시 예: `🐶 🧠 16% | 🟡fix-bug | 📋 리뷰대기 | 🚧 3`
`🧠 N%?`처럼 물음표가 붙으면 모델 한도 미확정(compact 안내 보류 중) — `GOODBOY_CONTEXT_LIMIT`을 설정하라.

## 계측 (게이트 무력화 감지)

모든 게이트는 fail-open(불확실하면 조용히 통과)이라, 게이트가 죽어도 겉으로 티가 나지 않는다.
이를 가시화하기 위해:

- 게이트의 deny/warn/판단불가(fail-open)를 세션 디렉터리 `gate-log.jsonl`에 기록한다.
- 컨텍스트 측정이 연속 3회 실패하면 "컨텍스트 자동 관리가 비활성일 수 있다"는 canary 경고를
  세션당 1회 띄운다 (transcript 포맷 변경 등으로 인한 소리 없는 무력화 감지).

## 디렉터리 구조

<details>
<summary>플러그인 파일 트리 펼쳐 보기</summary>

```
goodboy/                                # 플러그인 루트
├── .claude-plugin/
│   ├── plugin.json
│   └── marketplace.json
├── hooks/                              # hook 7종 (hooks.json에 등록)
│   ├── hooks.json
│   ├── session-start.ts
│   ├── pre-tool-use.ts
│   ├── post-tool-use.ts
│   ├── post-tool-use-failure.ts
│   ├── user-prompt-submit.ts
│   ├── subagent-stop.ts
│   └── stop.ts
├── skills/                             # 작업 카테고리 8종 + 설치 스킬
│   ├── fix-bug/SKILL.md
│   ├── add-feature/SKILL.md
│   ├── refactor-code/SKILL.md
│   ├── prepare-migration/SKILL.md
│   ├── diagnose-failure/SKILL.md
│   ├── write-doc/SKILL.md
│   ├── request-review/SKILL.md
│   ├── backfill-tests/SKILL.md         # 기존 코드 테스트 보강 (트랙 L)
│   ├── setup-statusline/SKILL.md       # 상태바 설치/연동
│   └── <도구 스킬 29개>/SKILL.md        # 에이전트가 쓰는 절차 (check-*, record-*, run-*, write-* …, keep-project-knowledge, report-goodboy, cli-update-check, setup-test-infra, run-sandbox, check-data-privacy)
├── agents/                             # 에이전트 24개 (research-*, build-*, review-*, test-*)
│   ├── test-unit.md                    # 층1 — 테스트 작성/실행·red-green·커버리지 (구 test-changes)
│   └── review-all.md                   # 층2 — 전 축 또는 축 하나 리뷰 (구 review-changes)
├── statusline/
│   └── statusline.ts                   # 동봉 상태바 (선택 설치)
├── lib/
│   ├── index.ts
│   ├── types.ts
│   ├── required-inputs.ts
│   ├── reasoning-parser.ts
│   ├── risk-classifier.ts
│   ├── review-validator.ts
│   ├── review-cursor.ts                # 리뷰/테스트 커서 (게이트별 분리)
│   ├── review-dimensions.ts            # 변경 → 필수 차원 + 병렬 리뷰 축 매핑
│   ├── acceptance.ts                   # dev-cycle 산출물 → 수용 기준 (층1 정답지)
│   ├── test-validator.ts               # 테스트 결과 검증 (red-green·뮤테이션·커버리지)
│   ├── claim-check.ts                  # 층0 인용 검증 (파일:줄 실재·읽음 여부)
│   ├── bash-read.ts                    # Bash로 읽은 파일 추적 (cat/head/sed -n …)
│   ├── context-usage.ts                # auto-compact 점유율 계산 (게이트/상태바 공용)
│   ├── transcript-parser.ts
│   ├── file-tracker.ts
│   ├── validation-state.ts             # 자동 검증 실패 마커 (Stop 게이트용)
│   ├── gate-log.ts                     # 게이트 발동 로그 + 상태 스냅샷
│   ├── token-habits.ts                 # 토큰 낭비 습관 카탈로그 + 게이트 헬퍼
│   ├── recursion-guard.ts
│   ├── routing-policy.ts               # 역할·model·effort·도구 스킬·위임 상한 표
│   ├── diff-coverage.ts                # 바뀐 줄 커버리지 (lcov·Cobertura·JaCoCo·Go)
│   ├── hook-git.ts                     # 훅이 돌리는 git의 안전 설정
│   ├── git-run.ts                      # 모든 git 호출의 공용 실행기 (안전 설정, Stop 단위 메모)
│   ├── git-binary.ts                   # macOS에서 /usr/bin/git 대신 실제 git 바이너리 선택
│   ├── lcov-report.ts                  # 테스트 실행이 만든 lcov 보고서의 좁은 예외
│   ├── path-spelling.ts                # NFC/NFD 경로 표기를 파일 시스템 동일성으로만 맞춤
│   └── cli.ts
├── package.json
└── README.md
```

</details>

<details>
<summary>프로젝트별 데이터와 세션 상태 펼쳐 보기</summary>

프로젝트별 데이터:

```
<project>/.claude/
├── reviews/                            # 리뷰 결과 JSON (축별로 여러 개)
├── tests/                              # 층1 테스트 결과 JSON
└── (승인 마커 — .goodboy-risk-approved-<세션 태그>.txt, .goodboy-bash-write-approved-<세션 태그>.txt,
    작업 분류 기록 — .goodboy-session-state.json)

$TMPDIR/
├── goodboy-session-<세션 ID>/          # 세션별 게이트 상태 (아래 설명)
└── goodboy-project-<경로 해시>/        # 프로젝트별 자동 검증 통과 기록 (명령별 시작 시각)
```

세션별 상태(턴 번호, 읽기·편집 기록, 재시도 카운터, 리뷰·테스트 커서, 자동 검증 실패
마커, 위험도 판정)는 `$TMPDIR/goodboy-session-<세션 ID>/`에 둡니다. 리뷰·테스트 커서는 작업
디렉터리별로 따로 둡니다. 같은 저장소에서 여러 세션을 동시에 열어도 서로의 게이트 상태와 승인을
덮어쓰지 않습니다. `$TMPDIR`에 쓸 수 없을 때는 저장소의 `.goodboy-session-state.json`이 위험도
판정을 대신 보관해 위험 게이트가 계속 동작합니다. 세션 폴더의 기록이 있으면 언제나 그쪽을 따릅니다.
세션 폴더의 기존 파일만 덮어쓰지 못한 경우에는 그 파일을 지워서, 저장소 쪽에 기록된 새 작업의
위험도가 적용되게 합니다(세션 폴더 자체도 쓰기 금지라 지울 수 없으면 이전 작업의 위험도가 남습니다).

리뷰 지적은 이 세션이 편집한 파일을 다룬 리뷰의 것만 이 세션을 막습니다. 어느 세션이 쓴 리뷰인지는
따지지 않으므로, 두 세션이 같은 파일을 편집했다면 다른 세션 리뷰의 high 지적도 이 세션을 막습니다.
이 세션의 편집 기록에 없는 파일만 다룬 리뷰의 high 지적은 막지 않고, 리뷰 커서가 넘어갈 때(통과,
또는 재시도 한도를 넘긴 통과) 메시지에 한 번 보여 줍니다. 나중에 옮기거나 지운 파일도 편집 기록에
남은 옛 경로로는 이 세션이 편집한 파일로 칩니다. 옮긴 뒤의 새 경로만 다룬 리뷰는 편집 기록에 없는
파일의 리뷰로 봅니다.

지적은 고친 뒤 같은 축으로 다시 리뷰받으면 풀립니다. 세 조건이 모두 맞아야 합니다.

- 지적한 리뷰가 다룬 파일(지적된 파일, 또는 호출부처럼 함께 리뷰한 파일)이 그 리뷰 뒤에
  바뀌었습니다(수정, 또는 지적된 파일의 삭제). 리뷰 때 이미 없던 다른 파일은 변경으로 치지 않습니다.
- 그 **변경 뒤에** 쓰인 리뷰가 지적된 파일을 다룹니다.
- 그 리뷰들이 원래 리뷰의 축을 모두 다시 봤습니다. 축은 `dimensions_checked`로 판단하고, 차원이
  없는 리뷰(또는 `hallucination` 표시가 있는 리뷰 — 한 번에 전 축을 도는 실행이 붙입니다)는 환각
  축으로 봅니다. 고친 파일만 다시 리뷰해서 차원 목록이 줄어도 같은 축이면 되고, 축별 리뷰를 합쳐서
  채워도 됩니다.

그래서 보안 축의 high 지적은 나중에 쓰인 리팩토링 축 리뷰로 풀리지 않고, 파일을 바꾸지 않은 채
리뷰만 다시 돌리거나 파일을 건드리기만 해서(`touch`)도 풀리지 않습니다. 차단 메시지에 다시 돌려야
할 축이 나옵니다.

자동 검증은 모든 세션이 공유하는 작업 트리를 검사합니다. 그래서 실패한 검증 명령이 모두, 실패가 기록된
**뒤에 시작한** 실행에서 통과하면 다른 세션에 남은 그 실패 기록도 풀립니다. 실패한 검증 명령을 셸에서 직접
돌려 통과하는 경우도 같은 통과 기록으로 칩니다(v0.37.1, #44). 명령이 실패 기록의 명령과 글자 그대로 같아야
하고(앞에 `cd <프로젝트 루트> &&`와 `rtk `·`rtk proxy ` 접두만 허용), 프로젝트 루트에서 시작해 종료 코드 0으로
끝나야 하며, `|`, `;`, `||`, `&`, 리다이렉트, `$(…)`, 백틱, 줄바꿈이 있으면 인정하지 않습니다. 통과 기록
파일(`validation-passed.json`)은 상태 가드 대상이라 셸 명령이 그 호출 안에서 위조하면 되돌려집니다(호출이 끝난
뒤에도 살아 있는 백그라운드 프로세스가 쓰는 것은 다른 세션 상태와 마찬가지로 막지 못합니다). 통과 기록은 명령별로
`$TMPDIR/goodboy-project-<프로젝트 경로 해시>/`에 두며, 이 폴더가 다른 사용자 소유이거나 그룹·다른
사용자 권한이 열려 있으면 기록을 쓰지도 읽지도 않습니다(공유 `/tmp` 대비). 그 경우 실패는 그 세션이
직접 통과하거나 재시도 한도를 넘길 때까지 유지됩니다. 플러그인을 이번 버전으로 올린 직후에는, 이전
버전이 저장소에 남긴 검증 실패 기록(`.claude/.goodboy-validation-failed.json`)을 읽지 않습니다. 다음
편집 때 검증이 다시 돌면서 바로잡힙니다.

</details>

## 층1 테스트 게이트

변경된 코드가 **실제로 동작하는지**, **앞서 확정한 요구사항을 만족하는지**를 실행으로 확인한다.
리뷰보다 먼저 돈다.

### 무엇을 결정적으로 검사하나

| 검사 | 왜 |
|---|---|
| 변경 파일 커버리지 + 파일별 staleness | 편집 후 다시 테스트하지 않으면 통과 못 함 |
| 스위트 실패 0 | — |
| `test_files` 실재 | 임시 디렉터리에 만들고 지운 프로브를 테스트로 위장하는 것을 막음 |
| **red-green** | 되돌린 상태에서 **실패(exit≠0)** 했음을 보여야 함. 통과 사실만으로는 그 테스트가 무언가를 붙잡고 있다는 증거가 안 됨 |
| **뮤테이션 프로브** (`PT-*`/`UIUX-*`) | 검증 대상을 훼손하면 실패해야 함. UI 단언은 훼손해도 통과하기 쉬움 |
| 수용 기준 커버리지 | dev-cycle 산출물이 요구한 항목을 실제로 커버했는가. 트랙 I2(v0.33.0)부터는 UIUX·프로토타입 기준에 더해, `REQUIREMENTS.md`에서 세션 시작 때나 지금 `구현중`인 행과 세션 시작 뒤 `구현완료`가 된 행(`REQ-<순위>`), 그리고 `.goodboy/policy.md`에서 이번 세션에 `test:` 줄이 새로 생기거나 바뀐 항목(`POL-<id>`)도 테스트가 있어야 한다. 세션 시작 때의 행과 `test:` 줄을 고정해 두고 한 번 요구한 기준은 세션 내내 기억하므로, 문서를 고치거나(상태 되돌리기·행 삭제·제목 변경·파일 삭제) 세션 중에 커밋해도 기준이 빠지지 않는다. 읽을 수 없는 요구사항 파일은 기준 없음이 아니라 차단으로 처리한다. 제품 기준(`PT-*`·`UIUX-*`·`REQ-*`)은 문서 검사로 채울 수 없다. 테스트와 뮤테이션이 망가뜨린 파일(`mutation.file`: 저장소 기준 경로, `PT-*`·`UIUX-*`는 필수)은 제품 코드여야 하고, 문서나 dev-cycle 산출물(`docs/versions/` 아래 요구사항·프로토타입)이면 막힌다 |
| 가짜 테스트 패턴 | `waitForTimeout`, 빈 `catch`, `toBeGreaterThanOrEqual(0)`, `it.skip` 등 |
| **바뀐 줄 100% 실행** (v0.33.0, 트랙 I) | 바뀐 코드 줄이 모두 기록된 테스트 실행에서 돌았는가(`cli.ts diff-coverage`). 파일마다 마지막 편집 뒤에 만든 통과 기록만 인정한다. 커버리지 보고서에 아예 없는 바뀐 코드 파일(어떤 테스트도 불러오지 않음, 자식 프로세스에서만 도는 코드)도 미실행으로 친다(타입만 있는 TS 파일, JSON·YAML 같은 코드가 아닌 파일은 제외). 비교 기준(base)이 세션 시작 뒤의 커밋이면 커밋된 변경이 가려지므로 인정하지 않는다. 편집한 파일이 diff에 없으면(ignore 등으로 가려짐) base와 내용이 같을 때만 통과한다. 예외는 사용자가 정한 정책 항목(`decide: human` + `coverage-exempt: <글롭>`)뿐이며, 세션 중에 추가한 예외는 다음 세션부터 적용된다(모델이 스스로 예외를 쓰는 Edit/Write는 막힌다). 커버리지 도구가 없으면 근거와 함께 `blocked`로 기록한다. 프로젝트 폴더가 저장소가 아니고 그 안에 `be/`·`fe/` 같은 저장소가 있으면, `diff-coverage`를 저장소마다 그 안에서 돌려 `coverage.changed`에 출력을 저장소마다 하나씩 목록으로 적는다(출력의 `top`이 저장소를 가리키고, 프로젝트 폴더 안의 저장소가 아닌 `top`은 경고와 함께 빠진다. `coverage.subprocess` 항목도 `top`을 적을 수 있다). 이런 중첩 저장소에서 `--base` 없이 돌리면 세션 시작 때 고정한 그 저장소의 시작 커밋을 기준으로 재며(`base_source: "start"`, 파일은 쓰지 않음), 시작을 알 수 없으면 이유와 함께 실패한다. 이런 프로젝트 폴더에서는 Stop이 저장소마다 따로 판정하며, 그 판정(테스트 게이트, 리뷰 게이트 각각)이 저장소들 전체에서 쓸 수 있는 시간은 기본 6초다(`GOODBOY_STOP_GROUP_BUDGET_MS`, 밀리초). 넘으면 아직 못 본 저장소는 "검사 시간 초과"로 막고 다음 Stop이 다시 판정한다. git이 제때 답하지 않는 `.git`(읽을 수 없는 FIFO, 느린 디스크, 깨진 저장소)은 저장소로 확인하지 못한 것으로 보고 그 안의 변경을 시작을 알 수 없는 것으로 막는다(Stop 전체는 훅 시간 안에 끝난다). 끄기·경고: `GOODBOY_DIFF_COVERAGE=off`/`warn` |
| **테스트 유형** (v0.33.0, 트랙 I) | 바뀐 코드 파일마다 어떤 유형이든 테스트가 있어야 하고, 그 위에 **경계 코드**는 `integration` 또는 `e2e` 스위트가, **UI 코드**는 `ui` 또는 `e2e` 스위트가 필요하다. 경계 코드: 경로에 server·route·api·handler·db·sql·migration·shell·exec·spawn·cli 같은 단어가 있거나 `bin/` 아래·셸 스크립트인 파일, 또는 파일·네트워크·DB·프로세스 IO를 쓰는 코드(JS/TS의 `fs`·`child_process`·`http`·`fetch(`·DB 클라이언트·`Bun.spawn` 등, Python의 `subprocess`·`requests`·`open(` 등, Go의 `os/exec`·`net/http` 등; 타입만 가져오는 import는 제외). UI 코드: `.tsx`·`.jsx`·`.vue`·`.svelte`·`.html`·`.css` 등과 `client` 경로. 파일의 마지막 편집 뒤에 만든 통과 기록이 그 파일을 `tested_files`에 담고 해당 유형의 통과 스위트를 가져야 인정한다(여러 기록을 합쳐도 된다). UI와 다른 유형이 함께 필요하면 `goodboy:test-lead`, UI만이면 `goodboy:test-ui`를 안내하는데, 두 에이전트는 실제 실행 검증(capability check)을 통과한 뒤에 안내하고 그 전에는 `goodboy:test-unit`과 필요한 유형을 안내한다. 읽을 수 없거나 2MB가 넘는 소스는 경계 코드로 본다. 오탐 예외는 사용자가 정한 정책 항목(`decide: human` + `test-type-exempt: <글롭>`)뿐이다(세션 중에 추가하면 다음 세션부터, 모델의 Edit/Write는 막힌다). 끄기·경고: `GOODBOY_TEST_TYPES=off`/`warn` |
| **기존 테스트** (v0.33.0, 트랙 I) | 바뀐 코드 파일을 불러오는 **기존 테스트**(세션 시작 시점 커밋에 있던 `*.test.*`·`*.spec.*`·`*_test.go`·`test_*.py`; 시작 시점 내용 기준으로 JS/TS 상대 import, Python 모듈 import, Go 같은 폴더)도 이번 변경과 함께 돌아야 한다: 파일의 마지막 편집 뒤 통과 기록에 그 테스트나 그 폴더를 지정하거나 전체를 돈 스위트가 있어야 한다(v0.37.3부터 `test_files`에 적혀 있을 필요는 없다; `-t`·`-k`·`-m`·`x.py::t` 같은 이름 필터·일부 선택은 일부 실행). 이름을 바꾼 테스트는 새 경로로 따라간다. 기존 테스트의 assertion·케이스가 줄거나 skip·`.only`가 늘면(삭제·이름 변경 포함, 어떤 명령으로 바꿨든 git으로 확인) **리뷰 finding**이 있어야 리뷰 게이트를 통과한다(의도한 변경이면 이유와 함께 low). 한 번 판단받은 상태는 다시 묻지 않는다. 끄기·경고: `GOODBOY_EXISTING_TESTS=off`/`warn` |

### 정답지 — dev-cycle 산출물

`docs/CYCLE.md` 의 현재 버전에서 `docs/versions/<VER>/` 를 찾아 수용 기준을 산출한다:

```bash
bun ${CLAUDE_PLUGIN_ROOT}/lib/cli.ts acceptance-list
```

| ID | 정답지 |
|---|---|
| `UIUX-NEW-<n>` / `UIUX-CHG-<n>` | `UIUX.md` 의 화면 목록 · 변경 화면 표 |
| `UIUX-COMP-<n>` | `UIUX.md` 의 컴포넌트 표 — 명세된 변형으로 렌더되고 동작 |
| `UIUX-STATE-<n>` | 같은 표의 `상태` 칸 — **빈 상태·에러·로딩이 실제로 표시됨** |
| `PT-STRUCT` | 프로토타입 앱 영역의 구조/클래스가 구현에 존재 |
| `PT-CTRL-<id>` | 이번 버전이 도입한 선택지가 실제로 동작 |
| `PT-REGRESSION` | `수정 전`/`적용 후` 가 같은 항목은 구현에서도 그대로 |

`UIUX-STATE-*` 는 **그 상황을 실제로 만들어서** 확인한다 — 데이터 0건, 요청 실패(`page.route` 로 503),
응답 지연. 코드에 분기가 있다는 것만으로는 충족이 아니다. 이 세 상태가 실무에서 가장 자주
누락되고, 누락되면 아무 안내 없는 빈 화면이 된다. 그래서 컴포넌트 기준 하나로 뭉치지 않고
**상태마다 따로** 기준을 만든다 — 뭉치면 "컴포넌트 만들었다"로 한 번에 커버 처리된다.

프로토타입 대조는 **픽셀 비교가 아니다.** 목업 데이터는 실제 값과 다르므로, 비교하는 것은
구조·클래스·능력·상태의 존재다. 조작 바(`pt-*`)는 앱에 없는 것이므로 대조에서 제외한다
(dev-cycle `PROTOTYPE-SPEC.md` 7절 "대조 계약").

dev-cycle을 쓰지 않는 프로젝트에서는 수용 기준이 비고, 단위/통합 + red-green + 뮤테이션만 남는다.

영문으로 쓴 dev-cycle 문서도 읽는다: `- **Current version**:`, `## Screens`(또는 `## Screen list`),
`## … What changes`, `## Components`, 구분 값 `new` / `changed` / `unchanged`(대소문자 무관).
dev-cycle 문서가 있는데 수용 기준이 하나도 나오지 않으면(현재 버전 줄이 없거나, `docs/CYCLE.md`를 읽을
수 없거나, 표 제목·구분 값을 못 알아본 경우) 세션당 한 번 경고한다. 이번 버전에 신규·변경 화면이 정말
없다면 그 경고는 무시해도 된다.

### 언제 켜지는가

`GOODBOY_TEST_GATE` = **`auto`(기본)** | `on` | `off`.

`auto`는 **테스트를 돌릴 수단이 있을 때만** 강제한다. 무조건 켜면 인프라가 없는 저장소에서
2회 차단 후 escape로 끝나는데, 그건 검증은 0이고 경고만 남는 결말이다(라이브 실측).

| 신호 | 예 |
|---|---|
| 테스트 디렉터리 | `tests/` `test/` `__tests__/` `spec/` `e2e/` |
| 테스트 설정 파일 | `jest.config.*` `vitest.config.*` `playwright.config.*` `pytest.ini` `tox.ini` `phpunit.xml` `.rspec` |
| 패키지 스크립트 | `package.json` 의 `scripts.test` (npm 자리표시자는 제외) |
| 파이썬 | `pyproject.toml` 에 `pytest` 언급 |
| 언어 표준 러너 | `go.mod` `Cargo.toml` |
| JVM 빌드 도구 | `build.gradle(.kts)` `settings.gradle(.kts)` `pom.xml` `src/test/` |
| dev-cycle 산출물 | `docs/CYCLE.md` + `docs/versions/<VER>/` — 인프라가 없어도 켠다 |

신호가 하나도 없으면 게이트는 조용히 꺼지고, 세션당 1회 안내만 남긴다. 그래도 강제하려면
`GOODBOY_TEST_GATE=on`, 완전히 끄려면 `off`. 테스트 도구와 기존 코드의 테스트를 갖추려면
`/backfill-tests`를 쓴다(아래).

### 기존 코드 테스트 보강 (v0.36.0, 트랙 L)

테스트 게이트는 **이번에 바꾼 줄**만 본다. 손대지 않은 기존 코드는 테스트가 없어도 통과한다.
테스트가 부족한 기존 프로젝트를 지금 상태에서 채우려면 `/backfill-tests`를 실행한다. 사용자가
실행할 때만 동작하고, 새 게이트는 없다.

1. **조사 (읽기만 함)**: `bun lib/cli.ts test-survey`가 프로젝트의 테스트 현황을 보고한다.
   - 스택과 프레임워크, 종류별 테스트 도구(실행기·커버리지·통합·e2e·UI);
   - 종류별 테스트 파일 수;
   - 테스트가 없는 코드: 경계 코드(API·DB 등) → 화면 → 그 외 순서, 같은 순서 안에서는 큰 파일부터.

   `/backfill-tests`는 기본으로 `--all`을 써서, `/cli-update-check`에 등록한 프로젝트까지
   함께 조사한다. 이 프로젝트만 보거나(인자 없이) 특정 폴더만 볼 수도 있다(`--dir <폴더>`).
   FE·BE 저장소가 나뉜 작업 폴더라면 그 아래 저장소를 각각 조사한다. 조사는 아무것도 쓰지 않고
   프로젝트의 도구도 실행하지 않는다. "테스트 없음"은 추정이다: 테스트 파일이 그 코드의 이름을
   부르면 테스트가 있는 것으로 본다.
2. **테스트 도구 구성**: 없는 도구(커버리지, 통합 테스트용 컨테이너, e2e용 Playwright 등)는
   추가할 패키지·파일·명령 목록을 보여 주고 **승인받은 것만** 설치한다. 도구마다 테스트 하나를
   실제로 돌려 동작을 확인한다. 테스트 실행기 설정 파일(`vitest.config.ts` 등)은 테스트 파일처럼
   테스트가 필요 없다.
3. **묶음 단위 작성**: 5개씩(최대 20개) 테스트 에이전트가 테스트를 쓴다.
   - 기대값은 **현재 동작**이다. 버그로 보이는 동작도 고치지 않고 테스트에 그대로 고정한 뒤,
     `suspect`로 표시해 보고한다.
   - 테스트는 로컬(코드, 컨테이너, 로컬 서버)에서만 돈다. 앱을 띄우기 전에 설정에서 로컬이 아닌
     주소(DB·API·메일 등)를 찾아 로컬 컨테이너나 더미 값으로 바꾼다. 공유·운영 시스템과 실제
     자격 증명은 쓰지 않는다.
   - 대상이 `done`이 되려면 기록이 있어야 한다. 그 테스트를 실제로 돌려 통과한 기록, 그리고
     대상 코드를 일부러 망가뜨렸을 때 테스트가 실패했다는 기록이다. 테스트만 바뀐 턴은 테스트
     게이트가 보지 않으므로 이 확인은 `backfill-mark`가 직접 한다.
   - 묶음이 끝날 때마다 계속할지 묻는다. 멈추면 커버리지 도구가 있을 때 전체 테스트를 한 번
     돌려 커버리지를 보고한다.
4. **진행 상태**: `.goodboy/test-backfill.json`에 남는다. 다시 실행하면 이어서 진행한다.

만든 테스트를 커밋한 뒤에 약하게 고치거나 지우면, 기존 테스트 규칙(I5)이 리뷰를 요구한다.
v0.36.0부터 Java·Kotlin 테스트(`src/test/` 등 테스트 소스 폴더의 `*Test.java`, `*IT.java`,
`*Spec.kt` 등)도 이 규칙과 테스트 카탈로그에 포함된다.

### 기존 코드 완전 테스트 — 격리 샌드박스 (v0.37.0, 트랙 M)

트랙 L의 테스트는 앱을 띄우지 못하는 프로젝트에서 목(mock)에 기대고, e2e는 건너뛴다. 실제 DB와 외부
시스템이 필요한 코드는 그대로 남는다. 샌드박스는 이를 안전하게 풀어 준다. 프로젝트 소스와 실제 DB 덤프의
복사본을 컨테이너에서 돌려, 화면에 닿는 동작은 브라우저 e2e로, 나머지 코드는 단위·통합 테스트로
**완전하게** 테스트한다. `/backfill-tests` 3단계에서 사용자가 한 번 승인하면 만들어지고, 만들지 않으면
트랙 L 그대로 동작한다.

**안전 모델**
- **준비와 실행을 나눈다.** 준비(`sandbox-prepare`)만 네트워크를 쓴다: 이미지, Maven·npm·pip 패키지,
  빌드. 앱과 모든 테스트는 `internal: true` 네트워크 하나에서만, 밖으로 나가는 길 없이 오프라인으로 돈다.
  DB 덤프는 준비 단계에서 올리지 않는다.
- **외부 호스트는 더미로 간다.** 앱이 부르는 외부 호스트(HTTP API, 메일, LDAP 등)는 같은 이름의 더미
  컨테이너(WireMock, Mailpit, OpenLDAP)가 대신 받아 기록하고 더 보내지 않는다. 설정이 가리키는 호스트가
  더미가 아닌 곳으로 남으면 조사가 알려 준다.
- **DB 덤프는 로컬에만 있다.** 덤프는 사용자가 지정한 경로(`sandbox-local --dump`, git에 안 들어가는 로컬
  파일)에서 읽기 전용으로 컨테이너에 올라가고, 매 실행 전에 처음 상태로 되돌린다. 덤프의 행과 개인정보는
  테스트·픽스처·기록·주석·보고서에 쓰지 않는다. 데이터는 앱의 화면과 id를 통해 실행 시점에 찾는다.
- **실행마다 탈출 검사.** `sandbox-run`은 스위트 전에 매번 확인한다: 실행 중인 모든 컨테이너가 내부
  네트워크에만 있는지(`inner_only`), 내부 네트워크의 프로브가 공개 이름을 찾지도 공개 IP에 닿지도
  못하는지(`egress_blocked`, 내부 네트워크의 게이트웨이 포함), 외부 호스트가 더미로 향하는지
  (`hosts_to_dummies`). 하나라도 실패하면 스위트는 돌지 않는다. 테스트 기록에는 실행 id만 적고
  (`sandbox: {run}`), `test-write`가 그 실행의 결과 파일에서 세 검사 값과 해시를 옮겨 적는다.
  샌드박스가 있는 프로젝트에서 `backfill-mark`는 결과 파일을 다시 읽어, 해시가 같고 세 값이 모두
  true이며 스위트가 `sandbox-run`으로 돈 기록만 인정한다.
- **추적은 로컬에, 실패한 것만.** 스크린샷과 트레이스는 무시되는 로컬 폴더(`.goodboy/sandbox/out/`)에만
  남고, 통과한 실행의 것은 지운다.

**두 개의 100% 게이트** (샌드박스가 있으면 `backfill-status`의 `goal`이 `batches`에서 `complete`로 바뀐다)
- `coverage-check`: 화면이 아닌 모든 코드 파일이 단위·통합·e2e 커버리지를 합쳐 줄 100%, 분기 100%여야
  한다. 코드가 닿을 수 없는 부분은 사용자가 승인한 `coverage-exempt:` 정책 항목(이유 포함)으로만 뺀다.
- `ui-check`: `ui-inventory`가 컨트롤러 매핑과 템플릿의 폼·링크·버튼·AJAX(React·Next는 라우트와 핸들러)에서
  뽑은 모든 화면과 동작에, 통과한 `<id>:ok` e2e 테스트가 있고 그 테스트의 요청이 실제로 그 경로에
  닿아야 한다(프록시 접근 로그로 확인). 입력을 받는 동작은 `<id>:error` 테스트도 필요하다.

**흐름**: `sandbox-scan`(읽기만: 빌드·포트·데이터 저장소·외부 호스트) → `sandbox-local --dump <경로>`
→ `sandbox-init` → `sandbox-prepare` → `sandbox-up` → `sandbox-check` 통과 → 묶음마다 테스트 에이전트가
`run-sandbox` 절차로 `sandbox-run --suite unit|e2e|all` → 끝나면 `coverage-check`와 `ui-check` → 둘 다
통과할 때까지 반복. e2e 테스트는 `e2e/`에 두고 `.goodboy/sandbox/e2e/goodboy-ui.ts`의 `uiTest`로 쓴다.
DB 행이 필요한 테스트는 `.goodboy/sandbox/data.json`에 조건을 적고 `.goodboy/sandbox/data/`의 헬퍼로 값을
쓴다(값을 테스트에 적지 않는다). 기대값은 지금 동작이다(현재 동작 고정). 필요한 것은 Colima로 돌리는 Docker이고, 저장소와 덤프는 `$HOME`
아래에 있어야 한다. 끝나면 `sandbox-down [--volumes]`.

| 명령 | 하는 일 |
|---|---|
| `sandbox-scan` | 프로젝트를 읽기만 해서 빌드·포트·저장소·외부 호스트를 보고 |
| `sandbox-local --dump <경로> [--input <경로>]...` | 덤프 경로와 등록할 입력 로그를 로컬 파일에 기록 (사용자가 정한 것만) |
| `sandbox-data schema\|shape\|count\|pick` | 복원된 DB를 구조·구간·건수·핸들로만 본다 (SQL 없음) |
| `sandbox-init` / `sandbox-prepare` / `sandbox-up` | compose 파일 생성 / 준비(네트워크 사용) / 기동 |
| `sandbox-check` | `inner_only`·`egress_blocked`·`hosts_to_dummies` 검사 |
| `sandbox-run --suite unit\|e2e\|all` | 검사 후 DB를 되돌리고 스위트 실행, `result.json`에 접근 로그·Playwright 보고서·커버리지 보고서 경로 기록 |
| `coverage-check <보고서...> --root-map /work=.` | 줄·분기 100% 게이트 |
| `ui-inventory [--summary]` / `ui-check [--run <ts>]` | 화면·동작 목록 / UI e2e 게이트 |
| `sandbox-down [--volumes]` | 컨테이너 정리 |
| `git-hooks install [--force]` / `git-hooks uninstall` | 실제 데이터 프로젝트의 커밋·푸시 검사 hook(`pre-commit`·`commit-msg`·`pre-push`)을 설치·제거, 설치한 hooks 폴더를 출력 (Claude Code 밖의 커밋용, v0.37.0 M6f) |
| `commit-scan` / `push-scan [<원격> [<refspec>...]]` | 지금 인덱스 / 나갈 객체를 손으로 검사해 JSON으로 보고 (실제 데이터 프로젝트에서 걸리면 종료 코드 1). hook은 `--hook`으로 같은 검사를 돌린다 |

보증하지 않는 것: 더미는 테스트가 정한 대로만 답하므로 실제 외부 시스템과의 호환은 증명되지 않는다.
현재 동작을 고정하는 테스트라서 100%는 "모두 실행되고 고정됐다"는 뜻이지 "맞다"는 뜻이 아니다.

## 층2 리뷰 — 크기에 맞춰 (v0.32.0, 트랙 H7)

리뷰는 축으로 나뉘고 Stop hook이 `dimensions_checked`의 **합집합**으로 커버리지를 판정한다. 몇 개를
띄울지는 변경 크기로 정한다. `review-axes`가 실질 변경 줄 수(빈 줄·문서 제외, 세션 시작 커밋 대비, 새 파일은
전체)와 실행 목록 `assignments`를 알려 준다. 200줄 이하이거나 축이 하나면 review-all **1개가 모든 축**을 보고,
그보다 크거나 크기를 알 수 없으면(저장소 밖·무시된·바이너리·이름 바뀐 파일, 기준과 차이가 없는 파일, 1 MiB가
넘거나 NUL 바이트가 든 새 파일, 추적되지 않은 심볼릭 링크, git 실패, 세션 시작을 몰라 HEAD와 비교했는데 이미
커밋된 변경) **최대 3개**로 나눠 돈다(v0.38.1, N6).
리뷰 뒤에 고친 파일만 남았으면 Stop이 **delta 리뷰**(`review-axes --delta`, `mode: delta`, 그 파일만, 직전
리뷰의 지적과 새로 바뀐 부분만 보되 차원은 `review-axes`가 그 파일에 요구하는 전부)를 안내한다. 새 전체 라운드는 high가 나왔을 때만 돌린다. medium은 고치고 테스트로 확인한 뒤
delta 리뷰로 마무리하고, low는 보류한다.

**문서 변경** (v0.33.0, 트랙 I1b): 바뀐 파일이 모두 문서이면 Stop의 리뷰 안내가 먼저 파일·분류(`class:
document`)·예산을 보여 준다.

**문서·미리보기·코드 분류** (v0.33.0, 트랙 I3a): 모든 게이트가 한 분류기(`lib/verification-scope.ts`)로 파일을 나눈다.
- 문서: `.md`·`.txt`·`.rst` 같은 글, `docs/` 아래의 이미지·PDF·동영상·다이어그램 원본, `.goodboy/docs.json`.
  스크립트가 든 SVG, 다른 경로와 내용을 공유하는 하드 링크는 코드로 본다.
- 정적 미리보기: `docs/versions/<버전>/preview/` 아래의 html/css. 다른 위치는 사용자가 정책 항목(`decide: human` +
  `static-preview: <글롭>`)으로 정하고, 세션 중에 추가한 글롭은 다음 세션부터 적용된다(모델이 쓰는 Edit/Write는 막힌다).
  내용도 검사한다. 스크립트, 이벤트 핸들러, `javascript:` URL, iframe 같은 내장 문서, 템플릿 지시자가 있거나
  미리보기 폴더 밖에서 자원을 불러오면 코드로 본다.
- 코드: 그 밖의 전부. `docs/` 아래의 코드와 `prototype` 폴더, MDX, `requirements*.txt` 같은 매니페스트도 코드라서
  테스트가 필요하다.

문서와 미리보기는 테스트가 필요 없고, 리뷰 차원은 요구사항 Markdown(`docs/versions/` 아래, `REQUIREMENTS*.md`,
`BACKLOG*.md`, `docs/CYCLE.md`)이 plan-completeness, 미리보기 HTML은 ui-ux-accessibility와 plan-completeness, 미리보기
CSS는 ui-ux-accessibility이며 다른 문서는 없다. 이 안내는
리뷰 에이전트에게 보이지 않으므로 메인 세션이 리뷰 프롬프트에 그대로 넣는다. 예산은
**리뷰 1회, 최대 10분**이고 테스트는 돌리지 않는다(문서는 테스트가 필요 없다). 예산은 한도일 뿐
통과 기준이 아니다. 리뷰어는 바뀐 부분과 그 영향(개수·ID·상호 참조·공유 스타일)만 확인하고,
바뀐 주장은 출처와 대조하며, 표현은 바뀐 곳만 본다(인쇄는 쪽 나눔이 바뀔 수 있을 때만). 새 하네스·
뮤테이션 스윕은 만들지 않고, 예산이 다 되면 확인하지 못한 것을 적고 멈춘다. medium·low 지적은 사용자에게
보고하고 다음 계획된 편집 때 고친다. 코드가 섞인 변경에는 문서 예산이 없다. 편집 전에 열린 결정을 한 번에
묻는 규칙도 매 프롬프트 안내(B2)에 들어 있다.

```bash
bun ${CLAUDE_PLUGIN_ROOT}/lib/cli.ts review-axes <변경 파일...>           # 축, 실질 변경 줄 수, assignments, schedule
bun ${CLAUDE_PLUGIN_ROOT}/lib/cli.ts review-axes --delta <변경 파일...>   # 마지막 리뷰 이후 바뀐 만큼의 델타 리뷰 계획
```

리뷰 실행 수(v0.38.1, N6): 실질 변경 줄(빈 줄과 문서 파일을 뺀 추가·삭제 줄)이 200줄 이하면 review-all 1회가 모든
축을 맡고, 그보다 크거나 크기를 모르면 최대 3회로 나눈다(근거·리팩토링·성능 / 보안·데이터 프라이버시 / UI).
크기는 세션 시작 커밋 기준이라 세션 중 커밋해도 모르는 크기가 되지 않는다(세션 시작을 모르면 HEAD 기준이라, 이미
커밋한 변경은 크기를 모르는 것으로 나뉜다). 바이너리·이름 바뀐 파일·추적되지 않은 심볼릭 링크도 크기를 모른다. `--delta`는 각 파일을 마지막으로 리뷰한
기록의 트리와 비교하고, 작은 델타는 1회, 보안 민감 파일(인젝션·인가·웹 하드닝·의존성·프로토타입 오염·데이터
프라이버시)을 건드리면 보안 1회를 더한다. `schedule`은 동시 실행 한도에서 이미 돌고 있는 에이전트를 뺀 빈 자리로
지금 몇 개를 띄울지 알려 준다.

| 축 | 담당 차원 |
|---|---|
| `hallucination` | (차원 없음 — 환각·근거 4분류·가정 검증). **항상** 돈다 |
| `refactoring` | `refactoring-quality` |
| `security` | `security-secrets`, `security-injection`, `security-authz`, `dependency-risk`, `web-hardening`, `error-path`, `proto-pollution` |
| `performance` | `performance` |
| `ui` | `ui-ux-accessibility`, `plan-completeness` |
| `data-privacy` | `data-privacy` (실제 데이터 프로젝트에서 샌드박스 파일·`data.json`·데이터 헬퍼를 쓰는 테스트가 바뀔 때만 요구되고, 담당은 `review-all`의 `axis: data-privacy`) |

호출은 **한 메시지에서 여러 Agent 호출을 동시에** 보내야 실제로 병렬이 된다.

## 트러블슈팅

### "Bun 런타임이 필요합니다" 라며 차단됩니다

<details>
<summary>해결 방법 보기</summary>

goodboy의 hook은 Bun으로 실행됩니다. Bun이 없으면 hook 앞단의 셸 가드(Bun 불필요)가
개입합니다:

1. **첫 프롬프트**: "다시 입력하면 자동 설치" 안내와 함께 프롬프트 반려
2. **10분 내 재입력**: `~/.claude/goodboy-runtime`에 Bun 자동 설치(공식 설치 스크립트,
   시스템 전역 아님) 후 그대로 정상 진행
3. 설치 전까지 도구 사용(PreToolUse)도 차단됩니다 — 게이트가 조용히 무력화된 채
   작동하는 척하는 것을 막기 위함

관련 스위치:

| env | 효과 |
|---|---|
| `GOODBOY_AUTO_INSTALL=off` | 자동 설치 끔 (차단 + 수동 설치 안내는 유지) |
| `GOODBOY_BUN_GUARD=off` | 가드 전체 끔 — Bun 없으면 예전처럼 조용히 무동작 (비상용) |
| `GOODBOY_RUNTIME_DIR` | 자동 설치 위치 변경 |
| `GOODBOY_INSTALL_CMD` | 설치 명령 대체 (사내 미러 등; `BUN_INSTALL`이 export됨) |

수동 설치를 원하면 macOS/리눅스는 `curl -fsSL https://bun.sh/install | bash`,
Windows(Git Bash)는 `powershell -c "irm bun.sh/install.ps1 | iex"` 후 다시 시도하면 됩니다.
자동 설치가 실패하는 경우(네트워크 차단, `curl`/`unzip` 부재)에도 플랫폼에 맞는 수동 설치
안내가 표시됩니다.

</details>

### "WebSearch가 차단됩니다"

<details>
<summary>해결 방법 보기</summary>

정상 동작입니다. WebSearch/WebFetch는 메인에서 차단되고 서브에이전트로 위임 강제됩니다
(Grep/Glob은 v0.39.0부터 메인에서 바로 씁니다).

```
Agent 도구로 서브에이전트 호출 (예: general-purpose)
```

</details>

### "Edit가 차단됩니다 — Read-before-edit"

<details>
<summary>해결 방법 보기</summary>

편집 전에 같은 파일을 Read 도구로 먼저 읽으세요. 새 파일 생성은 면제. 큰 파일이면 편집할
범위만 offset/limit로 부분 읽기 해도 충분합니다. 몇 턴 전에 읽었든 인정합니다(예전의 턴 창과
`GOODBOY_READ_BEFORE_EDIT_WINDOW`는 없앴습니다).

v0.31.0부터는 "편집하는 쪽이 지금 그 파일을 알고 있는가"를 봅니다.

- **자기 기록만** 인정합니다 — 서브에이전트가 읽은 기록으로 메인이 편집할 수 없고, 반대도 마찬가지입니다.
- **마지막으로 읽거나 편집한 뒤 파일 내용이 바뀌었으면**(다른 에이전트, 사용자, 포매터) 다시 읽어야 합니다.
  직접 편집한 파일도 그 뒤에 누가 바꿨으면 마찬가지입니다. 수정 시각이 달라도 내용이 같으면(예: git autostash가
  같은 글을 다시 쓴 경우) 바뀐 것으로 보지 않습니다. 읽거나 편집한 시점의 내용 해시(sha256)와 비교하며, 4MB를 넘는
  파일이나 해시가 없는 옛 기록은 수정 시각으로 판단합니다.
- **프로젝트 안의 파일만** 검사합니다. 프로젝트 밖의 파일(스크래치패드, `~/.claude` 메모리, 플러그인 파일)은 검사하지
  않습니다. 프로젝트는 훅의 작업 폴더가 속한 프로젝트 루트(중첩 워크트리가 아니라 바깥 루트)와 `CLAUDE_PROJECT_DIR`이고,
  적은 경로 그대로나 실제 경로 중 하나가 그 아래면 프로젝트 파일로 봅니다(프로젝트 안의 링크가 밖을 가리켜도 검사합니다).
- **압축(`/compact`) 뒤에는** 그 전에 읽거나 편집한 내용이 컨텍스트에 없으므로 다시 읽어야 합니다.

</details>

### 같은 웹 대상 재요청 주의 (H2-04)

<details>
<summary>해결 방법 보기</summary>

같은 세션에서 동일 URL WebFetch를 반복하면 사후(PostToolUse) 비차단 경고를 냅니다
(앞선 결과 참조 유도). v0.27.9부터 동일 검색어 WebSearch 반복도 잡고, 컨텍스트 압축이
감지되면 웹 기록도 함께 리셋되어(압축 후 "앞선 결과"는 컨텍스트에 없음) 거짓 경고가
없습니다. 페이지 갱신 확인 같은 정당한 재요청은 막지 않습니다.
`GOODBOY_WEBFETCH_REFETCH_WARN=off`로 비활성.

</details>

### "Edit가 차단됩니다 — 근거 게이트"

<details>
<summary>해결 방법 보기</summary>

기본(`GOODBOY_REASONING_GATE=warn`)에서는 차단되지 않습니다 — 이 절은 `deny` 모드일 때의 동작입니다.
편집 전에 `## 근거` 섹션에 결정 근거를 요약하세요 (사실/판단/가정/추측 4분류).

같은 응답 안에서 근거를 쓰고 바로 편집하면 transcript 기록 지연으로 아직 인식되지 않을 수
있습니다 — 같은 편집을 다시 시도하세요. **재시도 플러시 대기**(v0.27.7): 차단 직후의 재시도인데
섹션이 아직 안 보이면 즉시 재거부하지 않고 기록이 플러시될 때까지 최대 20초
(`GOODBOY_REASONING_FLUSH_WAIT_MS`, 0=비활성) 기다린 뒤 판정합니다 — 재시도가 플러시보다
빨라 2회째도 헛 차단되던 경우가 대기로 흡수됩니다. 게이트는 두 경로로 **지연 모드**에 진입해
이후 이 세션에서 차단 없이 경고만 냅니다: (1) 3회 연속 미인식(escape), (2) **지연 확정**(v0.27.4) —
재시도에서 인식된 근거 텍스트의 생성 시각이 직전 차단보다 앞서면(= 차단이 기록 지연 오탐이었다는
직접 증거) 1회 차단 만에 즉시 전환. 헛 차단은 세션당 최대 1회로 수렴합니다(hook이 현재 턴의
텍스트를 입력받지 못해 최초 1회는 구조적으로 남음). 차단 이후 새로 출력된 근거(순응)는 전환
사유가 아니므로 지연 없는 하니스에서 게이트 강도가 유지됩니다. 지연 모드는 세션 내내 유지되며,
인식 성공 시 재무장하는 구 동작은 `GOODBOY_REASONING_LAG_STICKY=rearm`, 지연 확정만 끄려면
`GOODBOY_REASONING_LAG_CONFIRM=off`. 문서와 정적 미리보기 편집은 기본
면제됩니다(`GOODBOY_REASONING_DOC_EXEMPT=off`로 복원). 서브에이전트가 편집할 때는
**서브에이전트 자신이 쓴** 근거 섹션으로 판정합니다(메인의 글이 아님).

</details>

### "Stop이 차단됩니다 — 리뷰 필요"

<details>
<summary>해결 방법 보기</summary>

차단 메시지에 나온 `review-axes` 명령으로 실행 목록 `assignments`를 확인한 뒤, 항목마다 `goodboy:review-all`
하나를 그 항목의 `brief`(예: `axes: security`)를 프롬프트에 넣어 `schedule`대로 실행하세요. 리뷰 뒤 고친 파일만
남았으면 `review-axes --delta <파일>`이 알려 주는 `mode: delta` 리뷰로 충분합니다. `/request-review` 를 쓰면 이 과정을 대신 진행합니다.
(리뷰용 슬래시 커맨드는 없습니다. 축 하나짜리 general-purpose 리뷰는 필수 차원 누락으로 다시 차단됩니다.)

</details>

### `.claude/reviews/*.json`이 쌓입니다

<details>
<summary>해결 방법 보기</summary>

리뷰 결과 파일은 Stop 리뷰 게이트의 판정 근거로, 유효창(기본 24시간) 안의 것만 읽힙니다.
v0.27.5부터 보존 기간(기본 3일, `GOODBOY_REVIEW_RETENTION_MIN` 분 단위)이 지난 파일을
Stop마다 자동 삭제합니다(`0`으로 비활성; 유효창보다 짧게 설정해도 유효한 리뷰는 지우지
않습니다). v0.37.1부터는 푸시 안 된 커밋이 하나라도 있는 동안(`git rev-list --branches --not --remotes -n1`이
비어 있지 않을 때; git이 답하지 못하면 푸시 안 된 것으로 봅니다) git 트리가 적힌 리뷰·테스트 기록(`tree`)은
최대 30일 된 것까지 읽히고 3일 정리에서 빠집니다: 리베이스가 같은 내용으로 파일을 다시 써도 내용에 묶인 기록이
남아 있습니다(30일이 지나면 항상 삭제). 트리가 없는 기록은 전처럼 24시간 유효창과 3일 정리를 따릅니다. 푸시 전
테스트 확인은 푸시 자체가 푸시 안 된 작업이므로 트리가 적힌 테스트 기록을 늘 30일까지 읽습니다(기록의 트리가
푸시할 트리와 같아야 하므로 30일 안이면 나이는 따지지 않습니다). 리뷰 커서는 세션 상태 디렉터리(`$TMPDIR/goodboy-session-<세션 ID>/`)에 있어
이 정리와 무관합니다. 예전 버전이 남긴 `.claude/.goodboy-last-review.json` 등은 더 이상
읽지 않으므로 지워도 됩니다. git 추적에서 빼려면 프로젝트 `.gitignore`에 추가하세요:

```
.claude/reviews/
.claude/.goodboy-*
```

</details>

### "위험 작업이 차단됩니다"

<details>
<summary>해결 방법 보기</summary>

사용자 승인이 필요합니다. 차단 메시지에 나온 명령(`! touch .claude/.goodboy-risk-approved-<세션 태그>.txt`)을
사용자가 직접 실행하세요(모델은 만들 수 없습니다). 예전 이름(`.goodboy-risk-approved.txt`)은 더 이상
인정하지 않습니다. 분류가 틀렸다면 커맨드를 `--risk simple`로 다시 실행하세요.

</details>

### "Bash로 프로젝트 파일을 쓰려 합니다" 라며 차단됩니다

<details>
<summary>해결 방법 보기</summary>

정상 동작입니다. `cat > src/x.ts <<EOF`, `sed -i`, `tee` 같은 Bash 쓰기는 read-before-edit·
근거 게이트를 지나치고 편집 기록에도 남지 않아 **리뷰 강제와 자동 검증까지 통째로 무력화**
합니다(라이브 검증에서 서브에이전트가 추론 게이트에 8회 막힌 뒤 heredoc으로 우회한 사례가
실측되었습니다). 파일 생성·수정은 Edit/Write 도구를 쓰세요.

- 리다이렉션이 명령 중간에 있어도 그 뒤의 파일 인자를 봅니다(`sed -i 's/a/b/' 2>/dev/null src/a.ts`,
  `tee 2>&1 src/a.ts`). `2>/dev/null`의 `2`처럼 연산자에 붙은 fd 번호는 파일로 보지 않습니다.
  `>&` 뒤가 숫자나 `-`가 아니면(`echo x >& src/a.ts`) 파일 쓰기로 봅니다. `>|`와 zsh의 `>>|`·`>&|`도
  마찬가지입니다.
- heredoc 본문은 검사하지 않습니다(`git commit -m "$(cat <<'EOF' … )"`의 본문도 마찬가지). 따옴표 안,
  주석(`#`) 안, 산술식 안의 `<<`는 heredoc으로 보지 않고, 주석 안의 `>`도 쓰기로 보지 않습니다.
  알려진 한계: 따옴표 없는 heredoc 본문 안의 `$( … )`는 실제로 실행되지만, 그 안의 쓰기는 잡지 못합니다.
- 임시 프로브 파일은 `mktemp -d`가 만든 프로젝트 밖 디렉터리에 만드세요(허용됨).
- 빌드 산출물(`dist/`, `build/`, `node_modules/`, `.git/`, `.claude/`)과 `*.log`는 허용됩니다. 단 게이트 결과 폴더(`.claude/tests`, `.claude/reviews`, `.claude/pending`)는 CLI로만 씁니다.
- 특정 경로를 더 허용하려면 `GOODBOY_BASH_WRITE_ALLOW=scratch,tmpout` (cwd 기준 상대 경로).
- 게이트 해제: `GOODBOY_BASH_WRITE_GATE=off` (또는 `warn`으로 경고만). env는 Claude Code를
  띄운 셸(또는 settings의 env)에 설정해야 hook 프로세스에 전달됩니다 — 대화 중 Bash 명령
  앞에 붙이는 방식은 hook에 적용되지 않습니다.

**대량 범위 편집** (수백 줄 주석 블록 삭제 등 Edit의 old_string 재현이 비현실적인 경우):

1. 권장 — Read로 범위를 확인한 뒤 **Write 도구로 파일 전체를 재작성**합니다.
2. 사용자가 승인하는 경우 — 사용자가 차단 메시지에 나온 `! touch .claude/.goodboy-bash-write-approved-<세션 태그>.txt`를
   직접 실행한 뒤(v0.31.0부터 모델은 마커를 만들 수 없음) 같은 명령(`sed -i` 등)을 다시 실행하세요. **1회용**이고 그 세션에만 적용되는 승인이며, 대상
   파일은 편집 기록에 남아 리뷰 추적·Stop 리뷰 게이트가 그대로 유지됩니다.

**한계**: `python -c "open('x','w')"` 처럼 인터프리터 내부에서 쓰는 경로는 잡지 못합니다.
"무심코 우회"를 막는 것이 목적이며, 결심한 우회를 원천 봉쇄하지는 못합니다.

</details>

### 자동 검증 실행 안 됨

<details>
<summary>해결 방법 보기</summary>

- **기본 모드는 typecheck만 실행한다** (`GOODBOY_AUTOVALIDATE=typecheck` 기본).
  린트/테스트까지 돌리려면 `GOODBOY_AUTOVALIDATE=all` (미신뢰 repo의 스크립트 자동 실행
  위험이 있어 기본에서 제외). `off`면 검증 안 함.
- `package.json`에 해당 스크립트(`typecheck`/`lint`/`test`)가 있어야 실행됨
- `pyproject.toml`은 `ruff`(all이면 `pytest`)가 PATH에 있어야 함
- 없으면 검증 스킵 (실패 아님)

</details>

### "Stop이 차단됩니다 — 검증 게이트"

<details>
<summary>해결 방법 보기</summary>

자동 검증이 실패한 상태입니다. 실패한 검증(타입 에러 등)을 수정하세요 — 파일을 편집하면
검증이 자동 재실행되고, 통과하면 차단이 해제됩니다. 코드가 이미 깨끗하다면(서브에이전트가 편집 도중 남긴
실패 등) 실패한 검증 명령을 프로젝트 루트의 셸에서 글자 그대로 다시 실행해 통과해도 풀립니다(v0.37.1).
`goodboy:test-*` 에이전트가 실행 중이면 45분까지는 막지 않고 경고만 합니다. v0.31.0부터 횟수로 통과하지 않습니다 — 2번 연속
막히면 사용자에게 1회 통과 마커 안내가 나옵니다. 검증 명령이 시간 제한을 넘기면 실패가 아니라 "판정 불가"로 보고 차단하지 않으며, 도구 부재는
종료 코드 127일 때만 인정합니다.

</details>

### "Stop이 차단됩니다 — 층0 인용 검증"

<details>
<summary>해결 방법 보기</summary>

답변에서 인용한 `파일:줄`이 실재하지 않거나, 그 파일을 이 세션에서 읽은 기록이 없습니다.

- **"no such file" / "the file has only N lines"** → 확정 환각입니다. 파일을 실제로 읽어 확인하고
  인용을 정정하거나, 근거가 없으면 `## 근거 > 추측`으로 낮추세요.
- **"no record of reading this file"** → `Read`(또는 `cat`/`sed -n`)로 실제 확인한 뒤 답하세요.
- **"ambiguous file name"** → 같은 이름의 파일이 여러 개입니다. 저장소 기준 경로(`hooks/stop.ts:12`)로 쓰세요.
- **"could not resolve this file name"** → 파일명만 쓴 인용을 확인하지 못했습니다. 저장소 기준 경로로 쓰세요.

범위(`a.ts:10-20`)와 목록(`a.ts:14,51`) 인용도 검사합니다. 디렉터리 없이 파일명만 쓴 인용은 저장소에
그 이름의 파일이 하나뿐일 때 그 파일로 봅니다. 이 확인은 저장소 탐색이 끝까지 돌았을 때만 가능합니다.
항목이 2만 개를 넘거나 탐색이 300ms를 넘는 큰 저장소, 또는 `node_modules`·`dist` 같은 제외 디렉터리에
있을 수 있는 이름이면 "could not resolve"로 저장소 기준 경로를 요구합니다. 인용 뒤에 바로 붙은 `?`, `!`,
`:열 번호`, 한글 조사(`a.ts:42에서`)도 인용으로 인식합니다. 횟수로 통과하지 않으며, 2번 연속 막히면 사용자에게 1회 통과 마커 안내가 나옵니다.
끄기: `GOODBOY_CLAIM_GATE=off`

</details>

### "게이트 산출물은 편집 도구로 직접 쓸 수 없습니다"

<details>
<summary>해결 방법 보기</summary>

`.claude/tests/`·`.claude/reviews/`에 Write/Edit으로 직접 파일을 만들려 한 경우입니다.
반드시 CLI를 거쳐야 합니다. 차단 메시지에 CLI의 실제 절대경로가 들어 있습니다
(Bash 안에서는 `${CLAUDE_PLUGIN_ROOT}` 가 비어 있어 그대로 쓰면 실패합니다):

```bash
cat <<'JSON' | bun "<메시지에 나온 경로>/lib/cli.ts" test-write     # 또는 review-write
{ ... }
JSON
```

라이브 검증에서 에이전트가 CLI를 쓰지 않고 자기 형식으로 JSON을 써서, 게이트가 읽지 못해
"결과 없음"으로 계속 차단되고 쓰레기 파일만 쌓이는 일이 반복 관측됐습니다. CLI가 스키마를
검증하고 파일명·timestamp를 맞춥니다. 끄기: `GOODBOY_ARTIFACT_WRITE_GATE=off`

</details>

### "Stop이 차단됩니다 — 테스트 게이트"

<details>
<summary>해결 방법 보기</summary>

층1 게이트입니다. 사유별로 대응이 다릅니다:

| 사유 | 대응 |
|---|---|
| "No test result covers the changed code" | `goodboy:test-unit` 서브에이전트를 호출하세요 |
| "테스트되지 않은 변경 파일" | 그 파일까지 커버하도록 다시 테스트 |
| "test_files … 존재하지 않습니다" | 테스트를 `mktemp` 가 아니라 **repo 안에** 만드세요 |
| "red 증거가 성공(exit 0)" | 되돌린 상태에서 실패하는 것을 먼저 보여야 합니다 |
| "뮤테이션 프로브가 없습니다" | UI 기준은 대상을 훼손했을 때 실패하는지 확인이 필요합니다 |
| "acceptance가 비어 있습니다" | dev-cycle 기준이 없어도 무엇을 검증했는지 최소 1건은 red-green으로 적어야 합니다 |
| "수용 기준이 커버되지 않았습니다" | 메시지에 나온 기준(세션 시작부터 센 목록)을 채우세요. `acceptance-list` 는 지금 문서의 기준만 보여 줍니다 |
| "아무것도 검증하지 않는 테스트 패턴" | `waitForTimeout`·빈 `catch`·항상 참인 단언을 제거하세요 |

횟수로 통과하지 않습니다. 이 환경에서 테스트를 아예 돌릴 수 없으면(러너·컨테이너 런타임·환경 없음)
테스트 에이전트가 근거(실행한 명령과 출력)를 담은 `blocked` 결과를 기록하고, 턴은 "검증 안 됨" 안내와 함께
끝납니다 — 이 상태로는 push할 수 없습니다. 2번 연속 막히면 사용자에게 1회 통과 마커 안내가 나옵니다.
테스트 인프라가 없는 프로젝트에서는 기본값 `auto`가 게이트를 알아서 끕니다(위 "언제 켜지는가"). 항상 끄려면 `GOODBOY_TEST_GATE=off`.

</details>

### 리뷰가 "필수 차원 누락"으로 계속 차단됩니다

<details>
<summary>해결 방법 보기</summary>

축을 나눠 병렬로 돌렸는데 일부 축이 실패했거나, 한 에이전트에게 여러 축을 몰아준 경우입니다.

1. `bun ${CLAUDE_PLUGIN_ROOT}/lib/cli.ts review-axes <변경 파일...>` 로 필요한 축을 확인
2. 누락된 차원을 담당하는 축을 다시 호출

각 축은 **자기 차원만** `dimensions_checked` 에 적어야 합니다. Stop hook은 커서 이후의
fresh 리뷰 전부를 합집합으로 보므로, 축을 나눠 적어도 커버리지가 채워집니다.

</details>

### "Edit가 차단됩니다 — 근거 섹션이 비어 있습니다"

<details>
<summary>해결 방법 보기</summary>

`deny` 모드에서 `## 근거` 제목만 출력하고 내용이 없으면 차단됩니다(기본 warn은 1회 안내만). 4분류 각각에 결론과 근거를 짧게 쓰세요
(해당 없는 분류는 `- 없음`으로 명시). `- 없음`·`- 해당 사항 없음`·`- none` 같은 자리표시 항목은 Stop의
추측-리뷰 연동에서 선언된 가정·추측으로 세지 않습니다. 뒤에 붙은 짧은 설명(`- 없음 (모두 Read로
확인)`, `- 없음 — 확인 완료`)도 자리표시로 봅니다. 그러니 실제 가정은 그런 괄호 안에 적지 말고 따로
한 줄로 적으세요.

</details>

### auto-compact 경고가 안 뜸

<details>
<summary>해결 방법 보기</summary>

Stop hook은 transcript의 토큰 usage를 best-effort로 파싱합니다. Claude Code transcript 포맷이
비공식이라 파싱에 실패하면(usage 정보 없음 등) 경고 없이 조용히 통과합니다(측정 실패는 차단이
아닙니다). 점유율이 50% 이하면 경고가 뜨지 않는 것이 정상입니다.

</details>

## 버전별 개선 이력

git 커밋 기록을 기준으로 정리했다. 최신 버전이 위에 있다. 각 버전을 펼치면 바뀐 점을 볼 수 있다.
v0.8.0까지의 환경변수는 `VCF_` 접두였고, v0.9.0부터 `GOODBOY_`로 바뀌었다.

| 버전 | 날짜 | 상태 | 한 줄 요약 |
|---|---|---|---|
| v0.39.1 | 2026-12-02 | 개발 중 | 트랙 O1b — 정책 파일을 읽으라고 막는 대신 세션 시작 때 내용을 넣어 줌. 편집 전 읽기 검사는 프로젝트 안 파일만, 내용 해시로 판단 (#50) |
| v0.39.0 | 2026-12-02 | 배포됨 | 트랙 O1a — 비용이 더 큰 검사 셋(스킬 강제, 검색 위임, 재-Read 차단)을 없앰. 실데이터 보호는 재귀 검색의 글롭·셸 변수 경로까지 봄 (#50) |
| v0.38.4 | 2026-11-27 | 배포됨 | 전체 회귀가 실패해 push를 막을 때, 바뀌기 전 커밋에서도 같은 테스트가 실패하면 N30 전까지 `GOODBOY_PUSH_REGRESSION=warn`을 쓸 수 있다고 알려 줌 |
| v0.38.3 | 2026-11-27 | 배포됨 | 트랙 N8b — 사용자가 정책에 적은 리뷰·테스트 미룸(`defer-review`/`defer-test`)을 Stop이 지키고 다음 push에서 근거를 요구 (#44) |
| v0.38.2 | 2026-11-26 | 배포됨 | 트랙 N8 — Stop이 미충족 의무를 한 번에 모두 나열(고정 id와 최소 재실행 순서), 에이전트 대기 시계를 대기마다 새로, `test-write`가 Stop이 무시할 커버리지 기록을 거부 (#49) |
| v0.38.1 | 2026-11-25 | 배포됨 | 트랙 N6 리뷰 계획 — 큰 변경도 리뷰 실행은 최대 3회, 크기는 빈 줄·문서를 뺀 실질 줄을 세션 시작 커밋 기준으로, 델타 리뷰는 마지막 리뷰 이후만 재고 보안 민감이면 보안 1회 추가, 빈 에이전트 자리에 맞춘 시작 순서 (#47) |
| v0.38.0 | 2026-11-24 | 배포됨 | 트랙 N 첫 묶음 — push 거부가 패턴을 이름으로 말함, 테스트 역할이 `.testkit-run/` 정리 가능, 결과 기록 읽기 명령 `results`, JSP 같은 서버 템플릿을 UI로 판정, 파일 도구가 `링크/../` 경로로 고친 파일을 실제 경로로 기록 (#31) |
| v0.37.3 | 2026-11-23 | 배포됨 | 전체 스위트를 이미 돌렸는데도 기록의 `test_files`에 파일이 빠졌다고 기존 테스트 게이트가 막던 문제, 테스트가 남긴 `coverage/` 때문에 push 검사가 맞지 않던 문제 수정 |
| v0.37.2 | 2026-11-21 | 배포됨 | 토큰이 200k를 넘을 때 한도를 1M으로 다시 잡으면서 압축으로 오인해 읽기 기록을 지우던 문제 수정(정책 읽기 게이트·편집 전 읽기 게이트가 다시 걸리던 원인), v0.37.1 리뷰의 남은 지적 정리 |
| v0.37.1 | 2026-11-20 | 배포됨 | 이미 있는 근거로도 막던 Stop 게이트 수정 — 푸시 전 작업의 기록을 30일까지 읽고 보존, 실행 중인 테스트·리뷰 에이전트만 해당 게이트를 최대 45분 미룸, 실패한 검증 명령을 셸에서 그대로 다시 돌려 통과하면 해제, 오래된 테스트 카탈로그를 Stop이 다시 만듦 (#44) |
| v0.37.0 | 2026-11-19 | 배포됨 | 기존 코드 완전 테스트: 컨테이너 격리 샌드박스(내부 네트워크, 외부 호스트는 더미, DB 덤프는 로컬에만)에서 줄·분기 100% 게이트와 화면·동작별 e2e 게이트를 통과할 때까지 `/backfill-tests` 진행, 실제 데이터 보호(출력 경계·데이터 접근 제한·기록 정화·개인정보 리뷰·커밋 검사) (트랙 M, #19) |
| v0.36.19 | 2026-11-12 | 배포됨 | 세션 폴더 밖 형제 저장소의 push가 통과한 테스트 기록을 찾지 못하던 문제 수정 — 그 저장소에서 쓴 테스트·회귀 기록의 사본을 세션 폴더에도 남긴다 (#42) |
| v0.36.18 | 2026-11-12 | 배포됨 | 상태 가드·리뷰 게이트의 빈틈을 막는다 — 세션 파일 읽기를 일반 파일로 제한하고 `turn.txt`를 보호, 스냅샷 index를 키 해시로 봉인 (#12), 리뷰 차원을 파일별로 판정하고 셸 스크립트에 차원을 요구, 차원 계산 오류 시 막음 (#27) — 에이전트의 `git branch -r` 같은 읽기와 `review-axes … lib/regression.ts`를 쓰기로 막던 오탐 수정 |
| v0.36.17 | 2026-11-11 | 배포됨 | 로컬 전용 파일을 두는 저장소도 push 검사를 통과할 수 있게, 깨끗한 worktree에서 돌린 테스트를 그 커밋의 기록으로 남긴다(`test-write --worktree`, `regression --worktree`), 거부 메시지가 `.git/info/exclude`를 안내 (#41) — 뮤테이션 실행을 suite로 적으면 경고(#25), 테스트 파일이 사라져 빠진 기록을 한 번 알림(#36), 상태 가드의 `tree -I…` 오탐 |
| v0.36.16 | 2026-11-05 | 배포됨 | 작은 수정 넷 — 문서만 바뀐 커밋의 push가 오래된 `test.todo` 때문에 거부되던 문제, 세션 폴더를 읽기만 하는 명령(`rtk proxy grep`, `cut` 등)을 상태 변경으로 막던 문제, `test-write`가 `notes`를 버리던 문제, 이름이 `.git`인 일반 폴더 아래 저장소의 간접 쓰기가 기록되지 않던 문제 |
| v0.36.15 | 2026-11-05 | 배포됨 | 훅이 부르는 git을 모두 훅 시간 안에 묶고, git이 응답하지 않아 확인하지 못한 Bash 쓰기를 버리지 않고 남겨 Stop이 다시 확인하고 막는다 — 추적되지 않은 폴더 안의 읽을 수 없는 `.git`이 `git status`를 멈춰 Bash 쓰기가 리뷰·테스트 없이 지나가던 문제 (#40) |
| v0.36.14 | 2026-11-04 | 배포됨 | git 저장소가 아닌 폴더 안에 저장소 여러 개를 둔 프로젝트에서 Stop의 바뀐 줄 검사가 끝없이 막던 문제 수정 — 저장소마다 자기 시작점·자기 기록으로 판정하고, `diff-coverage`도 그 저장소의 시작 커밋을 기준으로 잰다 (#39) |
| v0.36.13 | 2026-11-03 | 배포됨 | Bash 명령의 파일 경로를 OS가 실제로 여는 경로로 판정 — `링크/../파일`이 링크를 거쳐 가는 곳으로 보고, macOS `/var` 같은 별칭 경로에서도 프로젝트 안 쓰기가 밖으로 새지 않음 (#31) |
| v0.36.12 | 2026-11-02 | 배포됨 | git 저장소가 아닌 폴더 안에 저장소 여러 개를 둔 프로젝트에서 테스트를 마친 push가 통과하지 못하던 문제 수정 — test-write가 테스트한 파일의 저장소마다 트리를 기록하고, 회귀 실행은 셸이 있는 저장소에서 돈다 (#39) |
| v0.36.11 | 2026-11-02 | 배포됨 | 리뷰 게이트가 high 지적의 "수정 후 재리뷰"를 파일 수정 시각이 아니라 리뷰 당시 내용으로 판정 — 브랜치 전환·병합이 같은 내용으로 파일을 다시 써도 이미 풀린 high가 다시 열리지 않음 (#38) |
| v0.36.10 | 2026-11-02 | 배포됨 | 리뷰 게이트도 파일을 바꾸지 않은 턴은 다시 막지 않음(테스트 게이트 v0.36.8과 같은 방식), 프로젝트 안에 세션 도중 만든 git worktree를 독립 체크아웃으로 인정 — 자기 시작점·자기 기록으로 판정하고, 다른 체크아웃에 검증 안 된 편집이 남아 있으면 알려 줌 (#35) |
| v0.36.9 | 2026-10-30 | 배포됨 | push 검사 오차단 수정: 원격에 이미 있던 테스트의 `test.todo` 등은 이번 push가 추가한 줄이 아니면 세지 않음(Stop 게이트와 같은 기준), JaCoCo·Cobertura 보고서의 빈 파일 항목(`<sourcefile …/>`)이 다음 파일의 줄을 가져가던 문제 수정 (#25) |
| v0.36.8 | 2026-10-30 | 배포됨 | 테스트 게이트 오탐 수정 (#32, #34, #36, #37): 코드를 바꾸지 않은 턴은 다시 막지 않음, 진행 중이 아니거나 이 세션이 다루지 않은 dev-cycle의 UI 기준은 요구하지 않음, git이 같은 내용으로 되돌린 파일은 편집이 아님, Java·Kotlin은 이름의 단어만으로 통합 테스트를 요구하지 않음 |
| v0.36.7 | 2026-10-27 | 배포됨 | 연결된 worktree 오판 수정 (#33): 세션 시작 기준을 저장소 최상위(체크아웃)마다 따로 고정 — worktree에서는 자기 시작 커밋과 비교하고, 시작을 알 수 없으면 막음(이력 있는 다른 저장소도 알 수 없음으로, 0.36.6의 빈 트리 비교에서 바뀜). 사용자 결정 대기 상태는 v0.36.8로 이동 |
| v0.36.6 | 2026-10-27 | 배포됨 | 게이트 비용과 오차단 수정: 기록 유효성을 시간이 아니라 파일 내용으로 판단(git checkout 후에도 정확), 테스트 파일이 사라진 기록은 증거로 세지 않음, 커버리지 기준 커밋은 파일별로 판단, git 호출 공용화로 Stop의 git 호출 28 → 22회(첫 Stop 약 840ms → 약 350ms) |
| v0.36.5 | 2026-10-26 | 배포됨 | 테스트 게이트 수정 (#32): 기록의 상대 경로를 프로젝트 기준으로 해석, git 무시 빌드 복사본은 테스트 불필요, dev-cycle 폴더의 제품 테스트 인정. 사용자 결정 대기 상태는 다음 버전에서 안내 |
| v0.36.4 | 2026-10-26 | 배포됨 | 테스트 게이트 수정 (#30, #29): .gitignore 등 저장소 관리 파일과 버전만 바뀐 package.json·plugin.json은 테스트 기록 불필요, 링크 뒤 `..` 경로로 테스트 판정을 피하던 문제 수정 |
| v0.36.3 | 2026-10-26 | 배포됨 | 테스트 게이트 수정 (#28): testkit 테스트 도구 폴더는 테스트 대상에서 제외 |
| v0.36.2 | 2026-10-22 | 배포됨 | 리뷰 게이트 수정 (#26): 순변경 없는 파일 제외, 내용 기준 리뷰 유효성 |
| v0.36.1 | 2026-10-22 | 배포됨 | 테스트 게이트 수정 (#23): 순변경 없는 파일 제외, 내용 기준 기록 유효성, 빈틈을 한 번에 알림, 세션에서 추가한 줄만 금지 패턴 검사, 하위 프로세스 실행 증거 |
| v0.36.0 | 2026-10-22 | 배포됨 | 기존 코드 테스트 보강: 읽기 전용 조사, 승인 후 테스트 도구 구성, 현재 동작을 고정하는 테스트를 묶음 단위로 작성하는 `/backfill-tests` + Java·Kotlin 테스트 인식 (트랙 L) + 실사용 시험 수정 + 현장 리포트 #20–#22 수정 |
| v0.35.0 | 2026-10-21 | 배포됨 | 업데이트 점검: CLI 업데이트 뒤 사용자 설정이 계속 동작하는지 점검하는 `/cli-update-check` (트랙 K) + 릴리스 전 실사용·Codex 리뷰 수정 (I9·I10) |
| v0.34.0 | 2026-10-21 | 배포됨(v0.35.0과 함께) | 현장 리포트: 사용 중 겪은 문제를 정해진 양식으로 이 저장소에 전달 (트랙 J) |
| v0.33.0 | 2026-10-17 | 배포됨(v0.35.0과 함께) | 테스트 자동화: 바뀐 줄 실행·수용 기준마다 테스트·문서 변경 검증 범위 제한·변경 종류별 테스트 유형·push 전 전체 회귀·기존 테스트 동반 실행·실사용 검증 반영 (트랙 I) |
| v0.32.0 | 2026-10-16 | 배포됨(v0.35.0과 함께) | 프로젝트 지식: 프로젝트 모드·정책 파일과 읽기 게이트·결정 권한·문서 규칙·가벼운 검증 (트랙 H) |
| v0.31.0 | 2026-10-15 | 배포됨(v0.35.0과 함께) | 규칙·역할·도구로 재편: 근거로만 통과하는 게이트, push 테스트 확인, 24개 역할 에이전트 (트랙 G) |
| v0.30.0 | 2026-10-13 | 배포됨 | 안정화 A단계(무음 실패·데드락 수정) + dev-cycle 한/영 키 인식 |
| v0.29.0 | 2026-09-14 | 배포됨 | 서버 안전장치 오탐 완화: 근거 게이트 기본 warn, 명칭 변경, H2-03 완화 |
| v0.28.2 | 2026-09-09 | 배포됨 | 컴포넌트 상태(빈/에러/로딩)를 수용 기준으로 강제 |
| v0.28.1 | 2026-09-04 | 배포됨 | 층1이 자기 저장소에서 통과할 수 없던 오탐 3건 수정 |
| v0.28.0 | 2026-09-04 | 배포됨 | 검증 4층 재편: 층0 인용 검증 + 층1 테스트 강제 + 층2 축별 병렬 리뷰 |
| v0.27.9 | 2026-07-30 | 배포됨 | 토큰 습관 리포트 대응: WebSearch 반복 경고, Read-before-edit 창 정렬 |
| v0.27.8 | 2026-07-24 | 배포됨 | 1M 세션의 긴 세션 오인식과 컨텍스트 % 과대계산 수정 |
| v0.27.7 | 2026-07-21 | 배포됨 | 추론 게이트 재시도 때 transcript 기록을 기다려 헛 차단 흡수 |
| v0.27.6 | 2026-07-21 | 배포됨 | `/compact` 직후 압축 전 수치를 읽고 다시 막던 문제 수정 |
| v0.27.5 | 2026-07-20 | 배포됨 | 보존 기간 지난 리뷰 파일 자동 삭제 |
| v0.27.4 | 2026-07-20 | 배포됨 | 추론 게이트 지연 확정: 헛 차단을 편집당 1회에서 세션당 1회로 |
| v0.27.3 | 2026-07-20 | 배포됨 | macOS에서 승인 마커 하나로 두 번 승인되던 문제 수정 |
| v0.27.2 | 2026-07-20 | 배포됨 | 승인 마커 원자 소비 + 위험 게이트 차단 시 복원 |
| v0.27.1 | 2026-07-20 | 배포됨 | 승인 마커가 차단된 명령에 소진되던 문제 수정 |
| v0.27.0 | 2026-07-20 | 배포됨 | 실사용 마찰 대응: 지연 모드 유지, 문서 편집 면제, Bash 쓰기 승인 마커 |
| v0.26.9 | 2026-07-16 | 배포됨 | 가정 검증 수락 보류 경로 회귀 테스트 추가 |
| v0.26.8 | 2026-07-16 | 배포됨 | 리뷰 수락 조건을 정식 Stop과 동일하게 맞춰 우회 차단 |
| v0.26.7 | 2026-07-16 | 배포됨 | 리뷰를 수락하지 못하던 데드락 해소, 유효창 24시간 |
| v0.26.6 | 2026-07-16 | 배포됨 | 리뷰 finding이 경고 없이 사라지던 사각지대 제거 |
| v0.26.5 | 2026-07-16 | 배포됨 | 파일별 누적 리뷰 커버리지: 부분 리뷰끼리 서로 무효화하지 않음 |
| v0.26.4 | 2026-07-16 | 배포됨 | 추론 게이트 상태를 메인·서브에이전트별로 분리 |
| v0.26.3 | 2026-07-16 | 배포됨 | 편집마다 반복되던 추론 게이트 차단 사이클 제거 |
| v0.26.2 | 2026-07-13 | 배포됨 | Bash 쓰기 게이트 오탐: 따옴표 안 명령 단어 |
| v0.26.1 | 2026-07-13 | 배포됨 | 추론 게이트 무한 차단 + Bash 쓰기 게이트 오탐 4종 수정 |
| v0.26.0 | 2026-07-13 | 배포됨 | Stop 리뷰 게이트 영구 데드락 수정 + 미래 timestamp 우회 차단 |
| v0.25.0 | 2026-07-10 | 배포됨 | 편집 게이트 우회 차단: Bash 파일 쓰기, 서브에이전트 근거 오판 |
| v0.24.0 | 2026-07-10 | 배포됨 | 리뷰가 자기가 만든 파일을 다시 리뷰하던 루프 차단 |
| v0.23.2 | 2026-07-10 | 배포됨 | Windows 지원 정합화 + 크로스플랫폼 결함 2건 |
| v0.23.1 | 2026-07-10 | 배포됨 | 추론 게이트 차단 메시지에 재시도 안내 추가 |
| v0.23.0 | 2026-07-10 | 배포됨 | Bun이 없을 때의 가드 + 첫 실행 자동 설치 |
| v0.22.0 | 2026-07-09 | 배포됨 | 라이브 검증에서 찾은 결함 2건 수정 |
| v0.21.0 | 2026-07-09 | 배포됨 | 재-Read 게이트 보강: 압축 감지 리셋, 30턴 윈도우 |
| v0.20.0 | 2026-07-09 | 배포됨 | 일반 프롬프트에서도 부족한 입력은 질문하도록 유도 |
| v0.19.0 | 2026-07-09 | 배포됨 | 모델별 컨텍스트 창 자동 판별 (Fable/Mythos 1M) |
| v0.18.0 | 2026-07-08 | 배포됨 | 동봉 상태바 + 설치 스킬, README 정합화 |
| v0.17.0 | 2026-07-08 | 배포됨 | 인자 없는 카테고리 커맨드 차단 |
| v0.16.0 | 2026-07-08 | 배포됨 | 경고 3종: 컨텍스트 성장, 모델 전환, 웹 재페치 |
| v0.15.0 | 2026-07-08 | 배포됨 | 출력 홍수 게이트 확장: 유형별 경고 + 큰 파일 `cat` 사전 차단 |
| v0.14.0 | 2026-07-08 | 배포됨 | 재-Read 게이트 에이전트별 판정 + 10턴 윈도우 |
| v0.13.0 | 2026-07-08 | 배포됨 | 빈 추론 섹션 차단 + 가정 선언과 리뷰 검증 연동 |
| v0.12.0 | 2026-07-08 | 배포됨 | 게이트 발동 로그 + 상태 스냅샷 + 측정 실패 감지 |
| v0.11.0 | 2026-07-08 | 배포됨 | 자동 검증 실패 시 턴 종료 차단 |
| v0.10.0 | 2026-07-08 | 배포됨 | 컨텍스트 한도 판별 개정: 모르는 모델은 미확정으로 |
| v0.9.0 | 2026-07-03 | 배포됨 | Good Boy로 리브랜드 + 배포 준비(MIT 라이선스) |
| v0.8.0 | 2026-07-03 | 배포됨 | Bash 재귀 검색을 서브에이전트로 위임하게 하는 게이트 |
| v0.7.0 | 2026-07-03 | 배포됨 | 하드닝: 세션 디렉터리 권한, 정규식 상한, 값 범위 제한 |
| v0.6.0 | 2026-07-03 | 배포됨 | 1M 오탐 강제 compact 정합화 + 재귀 가드 원자 정리 |
| v0.5.0 | 2026-07-03 | 배포됨 | 자동 검증 예산·모드, 위험 게이트 범위, 스킬 경로 하드닝 |
| v0.4.0 | 2026-07-03 | 배포됨 | 재-Read 게이트 서브에이전트 면제 + 리뷰 파일 경로 이스케이프 차단 |
| v0.3.2 | 2026-07-02 | 배포됨 | 컨텍스트 창 런타임 동적 감지 |
| v0.3.1 | 2026-07-02 | 배포됨 | 컨텍스트 한도 감지 오류(1M 창 오탐) 수정 |
| v0.3.0 | 2026-07-02 | 배포됨 | 컨텍스트 자동 compact 강제 + 재귀 기준 강화 |
| v0.2.0 | 2026-07-02 | 배포됨 | 재귀 폭주 방어 + 토큰 낭비 방지 게이트 |
| v0.1.0 (초기 버전) | 2026-06-24 | 배포됨 | 첫 커밋: vcf (Vibe Coding Framework) |

<details>
<summary><b>v0.39.1</b> — 2026-12-02 · 트랙 O1b: 읽기 게이트 대신 내용 주입</summary>

- 정책 읽기 게이트: 세션이 `.goodboy/policy.md`와 문서 맵의 세션 시작 문서를 다 읽기 전까지 다른 도구를 막던 검사를 없앴다. 대신 세션 시작(새 세션·재개·`/clear`·압축 후) 때 그 내용을 경로·해시와 함께 컨텍스트에 넣는다(계획서 §22, #50)
- 세션 시작 메시지 전체를 9,500자 안에 맞춘다. Claude Code는 훅 메시지를 10,000자까지만 통째로 보여 준다. 다 들어가지 않는 파일은 자르지 않고 "직접 읽으라"는 한 줄로 대신한다
- 파일이 바뀌면(사용자 편집, 체크아웃, 서브에이전트 편집) 다음 도구 호출 뒤나 다음 요청 때 새 내용을 다시 넣는다. 메인 세션이 직접 고친 경우에는 다시 넣지 않는다
- 프로젝트 밖을 가리키는 링크로 된 지식 파일은 내용 주입과 결정 목록에서 읽지 않는다. 바깥 파일 내용이 컨텍스트로 들어가지 않게 하기 위해서다. 읽는 도중 상위 폴더를 링크로 바꿔치기하는 동시 실행 프로세스와의 좁은 경합은 남는다(계획서 §22.3)
- 편집 전 읽기 검사: 프로젝트 안 파일만 본다. 30턴 창(`GOODBOY_READ_BEFORE_EDIT_WINDOW`)을 없앴다. 읽은 뒤 수정 시각이 바뀌었어도 내용 해시가 같으면 통과한다(git autostash가 같은 내용을 다시 쓴 경우 등. v0.36.8에서 테스트 게이트에 넣은 것과 같은 규칙)
- `GOODBOY_POLICY_GATE=off`는 이제 내용 주입을 끈다
</details>

<details>
<summary><b>v0.39.0</b> — 2026-12-02 · 트랙 O1a: 비용이 더 큰 검사 없애기</summary>

- 6주 실사용 측정에서 막힌 도구 호출 약 1,600번의 대부분이 절차 검사의 재시도였다. 그중 보호 효과 없이 비용만 큰 셋을 없앴다(계획서 §22, #50)
- 스킬 강제: 메인이 워크플로 스킬 없이 코드를 고쳐도 막지 않는다. 작업 요청마다 맞는 스킬을 권하는 한 줄이 안내에 들어간다. `skill-gap` 기록은 선택으로 남는다
- 검색 위임: Grep·Glob과 Bash 검색(`grep -r`, `rg`, `find`)을 메인이 직접 쓴다. WebSearch·WebFetch 위임은 그대로다
- 재-Read 차단(H2-01): 같은 파일을 다시 읽어도 막지 않는다. 읽기 기록은 편집 전 읽기 검사를 위해 그대로 남는다
- 실데이터 보호: 검색 위임이 덮고 있던 경로를 보호 규칙이 직접 본다. 재귀 검색이 글롭으로 가리키는 폴더(`grep -r x ~/d*`)는 글롭이 닿는 곳으로 판단하고, 셸 변수나 치환으로 만든 폴더(`$D`, `$(…)`)는 실데이터가 있을 수 있는 곳에서 막는다
- v0.38.4의 변경(회귀 실패 안내의 warn 모드)도 이 버전으로 함께 배포된다
</details>

<details>
<summary><b>v0.38.4</b> — 2026-11-27 · 회귀 실패 안내에 warn 모드</summary>

- 바뀌기 전 커밋에 이미 실패하는 테스트가 있는 프로젝트에서 전체 회귀가 실패하면, push 차단 메시지는 원인을 고치고 다시 돌리라고만 했고 사용자 안내도 승인 마커나 `off`만 알려 줬다(#48 항목 4)
- 이제 모델에게는 같은 실패가 바뀌기 전 커밋에도 있으면 사용자에게 알리라고 하고(스스로 켜지 않음), 사용자 안내에는 `GOODBOY_PUSH_REGRESSION=warn`으로 경고만 받을 수 있다고 덧붙인다. 기존 실패를 빼고 세는 방식(N30)이 나올 때까지의 임시 안내다
- warn 모드에서도 push 때로 미룬 리뷰·테스트의 근거는 그대로 요구한다(v0.38.3)
</details>

<details>
<summary><b>v0.38.3</b> — 2026-11-27 · 트랙 N8b: push까지 미루는 리뷰·테스트</summary>

- 일부 파일의 리뷰·테스트를 릴리스 때 하기로 해도 기록할 곳이 없어서, 한 번 쓰는 Stop 마커를 쓰고 나면 다음 Stop마다 같은 파일로 다시 막혔다(#44 항목 2)
- 사용자가 `.goodboy/policy.md`의 `decide: human` 항목에 `defer-review: <글롭>`·`defer-test: <글롭>`을 적으면, Stop의 리뷰 게이트·테스트 게이트가 그 파일을 판정에서 뺀다. 문서 규칙은 그대로다. 상태 표시줄이 남은 개수를 보여 주고, 세션마다 한 번 알린다
- 다음 `git push`가 그 근거를 요구한다: 미룬 테스트 파일은 push하는 트리의 통과 기록이 `tested_files`에 적어야 하고, 미룬 리뷰 파일은 그 내용을 본 리뷰가 있고 high 지적이 없어야 한다. 넘기려면 push 승인 마커를 쓴다
- 모델이 이 항목을 추가하는 Edit·Write는 막힌다(정책 파일로 가는 링크로 써도). 세션 중에 사용자가 추가한 항목은, 그 세션에서 작업 중에 정책 파일이 바뀐 적이 없을 때만 바로 적용되고 아니면 다음 세션부터 적용된다. 바뀌었는지는 도구 호출마다 내용을 비교해서 본다
- push 범위는 실제 원격에 `git ls-remote`로 물어서 정한다. 원격 추적 ref를 위조해도 범위가 비지 않는다. 원격을 읽지 못하면 push를 막는다(승인 마커로 넘길 수 있다)
- 모델이 미룸 줄을 지우거나 좁혀도 push가 요구하는 근거는 줄지 않는다. 세션 중에 본 미룸은 그 세션의 push까지 유지된다
</details>

<details>
<summary><b>v0.38.2</b> — 2026-11-26 · 트랙 N8: 한 번의 차단에 모든 미충족 의무</summary>

- Stop 게이트가 하나씩 막아서, 하나를 해결하면 다음 게이트가 또 막았다(현장 보고: 요구사항 하나에 차단 26회). 이제 한 번의 차단이 검증·인용·다른 체크아웃·테스트·문서·리뷰의 미충족 의무를 모두 나열한다. 리뷰 쪽은 리뷰 없음·검증 실패·high 지적·검증 안 된 가정·빠진 품질 차원·약해진 테스트를 따로 나열한다
- 각 의무에는 고정 id(`[validation]`, `[test]`, `[docs]`, `[review.high]` 등)가 붙고, 끝에 최소 재실행 순서가 붙는다: 수정 → 테스트 1회 → 문서 → 마지막에 리뷰 계획(`review-axes`) 1회. 의무가 하나면 예전 문구 앞에 id만 붙는다
- 다른 의무가 남아 있으면 리뷰를 수락하지 않는다(커서가 움직이면 문서 규칙이 바뀐 파일을 놓친다). 훅 시간이 2초도 안 남았으면 문서·리뷰 판정은 다음 Stop으로 넘긴다
- 에이전트 대기 시계(45분)를 세션의 첫 보류가 아니라 대기마다 잰다: 테스트·리뷰 에이전트가 하나도 돌지 않는 Stop에서 대기가 끝난다. 멈춘 에이전트는 계속 실행 중으로 보이므로 시계가 새로 열리지 않는다
- `test-write`가 `coverage.changed`에 `files`, `in_report`, `diff_lines`, `base` 중 하나라도 없으면 거부한다. 예전에는 받아 둔 기록을 Stop이 조용히 건너뛰어 "측정한 기록 없음"으로만 막았다
</details>

<details>
<summary><b>v0.38.1</b> — 2026-11-25 · 트랙 N6: 리뷰 실행 수를 줄이는 리뷰 계획</summary>

- 변경이 200줄을 넘거나 크기를 모르면 리뷰 축마다 review-all을 하나씩(최대 6개) 띄웠다. 현장 보고에서는 요구사항 하나에 리뷰만 16회가 돌았다. 이제 `review-axes`의 `assignments`가 최대 3회로 묶는다: 근거·리팩토링·성능, 보안·데이터 프라이버시, UI. 각 실행은 `brief`(`axes: …`)를 프롬프트에 넣는다
- 크기는 빈 줄과 문서 파일(Markdown·텍스트 등)을 뺀 실질 추가·삭제 줄로 센다. 테스트·SQL·템플릿·스타일·설정 줄은 센다. 기준은 현재 HEAD가 아니라 세션 시작 커밋이라, 세션 중에 커밋해도 크기를 모르는 것으로 바뀌지 않는다
- `review-axes --delta <파일>`: 리뷰 뒤에 바뀐 파일은 그 파일을 나열한 최신 리뷰의 트리와 비교해 바뀐 만큼만 잰다. 작은 델타는 `mode: delta` 1회, 인젝션·인가·웹 하드닝·의존성·프로토타입 오염·데이터 프라이버시 차원이 필요한 파일이면 보안 1회를 더한다. 큰 델타나 크기를 모를 때는 위의 최대 3회를 델타 모드로 돌린다. Stop의 재리뷰 안내가 이 명령을 가리킨다
- `schedule`: 동시 실행 한도(기본 3)에서 이미 돌고 있는 메인 세션 에이전트를 뺀 빈 자리를 보고, 지금 몇 개를 띄우고 나머지는 언제 띄울지 알려 준다
- review-all은 `axes: a, b`로 여러 축을 한 번에 맡고, 워크플로 스킬(fix-bug·add-feature·refactor-code·request-review·prepare-migration·backfill-tests)은 `assignments`대로 리뷰를 띄운다
</details>

<details>
<summary><b>v0.38.0</b> — 2026-11-24 · 트랙 N 첫 묶음: 현장에서 반복된 거부와 판정 빈틈</summary>

- push 검사가 테스트 기록을 받지 않을 때, 통과하지만 아무것도 검증하지 않는 패턴을 모두 "항상 참인 패턴"이라고만 했다(`test.todo`도 그렇게 불렀다). 이제 파일, 줄, 패턴 이름을 세 개까지 말한다(N2)
- 테스트 역할(test-unit 등)이 testkit 하니스의 실행 결과 폴더 `.testkit-run/`을 지울 수 없어 다시 돌리기 전 정리가 거부됐다. 이제 `testkit/testkit.config.json`이 일반 파일인 프로젝트의 최상위 `.testkit-run/`은 지울 수 있다. 쓰기·복사·이동은 계속 막고, 경로에 링크가 있거나 패턴·`..` 경로로 지우는 것도 막는다(N3)
- 결과 기록을 스크립트로 읽으면 결과 폴더 쓰기로 보고 거부했다(현장 보고 7건). 이제 `bun <goodboy>/lib/cli.ts results query [--kind] [--verdict] [--since] [--limit]`로 최신 기록의 요약을, `results show <이름> [--fields a,b.c] [--max-bytes N]`으로 기록 하나나 일부 필드를 읽는다. 경로가 아닌 기록 이름만 받고, 출력이 상한(기본 20,000바이트)을 넘으면 키별 크기만 돌려준다(N4)
- `.jsp`·`.jspf`·`.jspx`·`.tag`·`.xhtml`·FreeMarker·Velocity·Mustache·Handlebars·EJS·Pug·ERB·Twig·Nunjucks 템플릿이 UI 파일이 아니어서, 리뷰에 UI 차원이 붙지 않고 테스트 종류도 UI를 묻지 않았다. 이제 UI 파일로 판정하고, 테스트 보강 조사(`/backfill-tests`)도 같은 목록을 쓴다(N5)
- `링크/../파일` 같은 경로를 Claude Code의 파일 도구(Read·Edit·Write)는 글자대로 접어서 연다(직접 측정: `w/lnk/../x`는 링크 대상이 아니라 `w/x`를 읽고 고치고 만든다. 셸의 `cat`은 링크 대상 쪽을 연다). 그런데 v0.36.4(#29)부터 파일 도구의 읽기·편집 기록은 셸처럼 링크 대상 쪽 경로로 남겨서, 이런 경로로 고친 파일이 실제와 다른 경로로 기록되어 테스트·리뷰 게이트가 놓칠 수 있었다. 이제 파일 도구는 접은 경로로 기록하고, 셸 명령만 링크를 따라간다. 경로를 판단하는 가드(역할 쓰기 제한, hosts·정책 파일 보호 등)는 원래 접은 경로를 써서 그대로 둔다(N7, #31)
- Codex 두 번째 의견(N1)은 이미 들어가 있어 바꾸지 않았다. 모델은 `GOODBOY_CODEX_MODEL`이 있으면 늘 넘기고, 실패한 실행은 이유와 함께 건너뜀으로 기록한다
</details>

<details>
<summary><b>v0.37.3</b> — 2026-11-23 · 실행 결과가 이미 보여 주는 근거는 다시 요구하지 않음</summary>

- 기존 테스트 게이트(I5)는 바뀐 코드를 쓰는 기존 테스트마다, 통과한 suite가 그 테스트를 돌렸을 뿐 아니라 기록의 `test_files`에도 적혀 있기를 요구했다. 그래서 전체 스위트를 돌려 다 통과해도 에이전트가 목록에 빠뜨린 파일이 있으면 Stop이 막고 같은 테스트를 다시 돌리게 했다. 이제 suite 명령이 그 테스트를 돌렸으면(경로 없이 돈 전체 스위트 포함, 테스트 이름 필터 없음) 목록 없이도 인정한다. 목록에 적힌 테스트만 받던 '아무것도 검증하지 않는 테스트 패턴' 검사는, 이제 그런 기존 테스트에서 이번 세션이 더한 줄도 직접 검사한다
- coverage 측정 스킬이 bun의 보고서를 저장소 안 `coverage/`에 쓰게 해서, 그 폴더가 테스트 기록의 트리에 들어가고 어떤 커밋과도 맞지 않아 push 검사가 막혔다. 이제 모든 coverage 보고서는 임시 폴더에 쓰고, `test-write`는 기록하는 트리에 추적되지 않는 파일이 있으면 경고한다
</details>

<details>
<summary><b>v0.37.2</b> — 2026-11-21 · 압축 오인으로 다시 걸리던 정책 읽기 게이트</summary>

- 모델 이름에 `[1m]` 표시가 없으면(예: 설정의 `opus`) goodboy는 컨텍스트 한도를 200k로 보다가, 토큰이 200k를 넘으면 1M으로 다시 잡는다. 그 순간 점유율이 96.7%에서 20.2%로 떨어져 Stop이 이를 압축으로 보고 읽기 기록을 지웠고, 이미 읽은 정책 파일을 다시 읽으라는 정책 읽기 게이트와 편집 전 읽기 게이트가 다시 걸렸다(현장 보고, 로컬). 이제 압축은 토큰 수로 판단한다: 직전 Stop보다 토큰이 현재 한도의 15%(`GOODBOY_COMPACT_DETECT_DROP_PCT`)를 넘게 줄었을 때만 읽기 기록을 지운다. 실제 압축 뒤에 다시 읽으라는 것은 그대로다(압축하면 내용이 컨텍스트에서 빠진다)
- v0.37.1 리뷰의 남은 지적: 셸의 상태 보호 사전 검사가 `goodboy_project`·`goodboy-project`·`goodboy-project/`·`goodboy-project.md` 같은 사용자 이름을 막지 않고, `goodboy-pr*`처럼 상태 폴더에 맞을 수 있는 글롭과 `$'\x2d'`·`{-x,}`·`@(-x)`처럼 확장으로 하이픈을 이어 붙인 이름은 막는다. 거부 문구가 `goodboy-project-*`도 말한다. 테스트 카탈로그가 JS/TS 주석 속 `it (`를 테스트로 세지 않는다. 문서 규칙에 막힌 뒤의 `stop_hook_active` Stop이 테스트 파일을 두 번 읽고 판정하지 않는다. README와 계획서의 카탈로그·보류·30일 문구를 코드에 맞게 고쳤다
</details>

<details>
<summary><b>v0.37.1</b> — 2026-11-20 · 이미 있는 근거로도 막던 Stop 게이트 (#44)</summary>

- 리베이스가 같은 내용으로 파일을 다시 쓰면 내용에 묶인 리뷰·테스트 기록이 24시간 창을 넘겨 사라져, 같은 리뷰와 테스트를 다시 돌려야 했다(#44 항목 1 일부). 이제 푸시 안 된 커밋이 하나라도 있는 동안(`git rev-list --branches --not --remotes -n1`, git이 실패하면 있다고 본다) 트리가 적힌 기록은 30일까지 읽고 지우지 않는다. push 검사도 트리가 맞는 테스트 기록을 30일까지 읽는다. 트리가 없는 기록은 예전처럼 24시간 창과 3일 정리를 따른다
- 테스트 에이전트를 띄워 둔 채 턴을 마쳐도 테스트·검증 게이트가 막아서, 모델이 같은 테스트를 또 돌렸다(항목 3). 이제 `goodboy:test-*` 에이전트가 실행 중이면 테스트·검증 게이트의 차단이 경고로 바뀌고, 리뷰 게이트는 `goodboy:review-*` 에이전트가 실행 중일 때만 기다린다. 다른 에이전트나 백그라운드 셸은 아무것도 미루지 않는다(예전에는 어떤 서브에이전트든 근거 게이트 뒤의 모든 게이트를 미뤘다). 세션의 첫 보류부터 45분이 지나면 더 기다리지 않고, 보류는 근거가 아니다(에이전트가 끝난 뒤 기록이 없거나 맞지 않으면 다음 Stop이 막는다)
- 자동 검증이 실패한 뒤 원인을 셸에서 고치고 같은 명령을 셸에서 다시 돌려 통과해도, 파일을 한 번 더 편집할 때까지 검증 게이트가 막았다(항목 4). 이제 실패한 검증 명령과 글자 그대로 같은 명령(앞에 `cd <프로젝트 루트> &&`, `rtk `·`rtk proxy `만 허용)을 프로젝트 루트에서 돌려 exit 0으로 끝나면 통과로 기록하고 실패 표시를 지운다. 파이프·`;`·`||`·`&`·리다이렉트·`$(…)`·백틱·줄바꿈이 섞이면 통과로 치지 않는다. 통과 기록(`validation-passed.json`)은 게이트 상태 보호 대상이 되었고, Write·Edit 도구로도 쓸 수 없다
- 테스트 파일이 바뀌면 문서 규칙이 `.goodboy/test-catalog.md`를 오래됐다며 막아 `cli.ts test-catalog`를 직접 돌려야 했다(항목 5). 이제 카탈로그가 문서 지도에 있고 오래됐으면 Stop이 같은 생성기로 다시 만든다(내용이 다를 때만 쓰고, 리베이스·병합 중이거나 링크이거나 git이 파일 목록을 못 주면 쓰지 않는다). 이 쓰기는 편집 기록에 남지 않는다
- 한계: 호출이 끝난 뒤에도 살아 있는 백그라운드 프로세스의 쓰기, 스냅샷 폴더를 함께 지우는 호출, 실행 때 만들어지는 이름은 상태 보호가 막지 못한다(기존 상태 보호와 같은 종류). 잠만 자는 에이전트도 최대 45분까지 미룰 수 있다
- 항목 2(사용자가 정한 시점까지 미루기)는 트랙 N(N8b)으로 넘어갔다
</details>

<details>
<summary><b>v0.37.0</b> — 2026-11-19 · 기존 코드 완전 테스트, 격리 샌드박스, 실제 데이터 보호 (트랙 M, #19)</summary>

- `/backfill-tests`가 샌드박스를 선택할 수 있다(3단계에서 한 번 질문). 샌드박스가 있으면 목표는 완전 테스트이고 `backfill-status`의 `goal`이 `complete`가 된다. 없으면 트랙 L과 같다
- 격리: 준비(`sandbox-prepare`)만 네트워크를 쓰고, 앱과 테스트는 내부 네트워크에서 오프라인으로 돈다. 외부 호스트는 같은 이름의 더미(WireMock·Mailpit·OpenLDAP)가 받는다. DB 덤프는 로컬 컨테이너에만 올라가고 매 실행 전에 되돌린다
- `sandbox-run`은 스위트 전에 매번 탈출 검사(`inner_only`, `egress_blocked`, `hosts_to_dummies`)를 하고, 실패하면 스위트를 돌리지 않는다. 통과한 실행의 트레이스는 지운다
- 테스트 기록에 `sandbox`가 생겼다. 테스터는 실행 id(`run`)만 넘기고, `test-write`가 그 실행의 결과 파일에서 세 검사 값과 해시를 옮겨 적는다. 샌드박스가 있는 프로젝트에서는 결과 파일과 해시가 맞고 세 값이 모두 true인 기록만 `backfill-mark`의 증거로 인정된다
- 격리 보강: 내부 네트워크의 게이트웨이를 막고 검사하며(Docker 28 이상), 준비 단계는 `.goodboy`를 가리고, 덤프는 저장소 밖에 있어야 하고, Colima나 종류를 알 수 없는 Docker에서는 `$HOME` 안에 있어야 한다(Docker Desktop은 공유 폴더 안, 리눅스 기본 Docker는 제한 없음). 복원은 오류가 나면 멈추고 오류 코드와 덤프 줄 번호만 보여 준다
- `ui-check`는 테스트마다 붙는 nonce로 요청을 그 테스트에 묶는다. 화면·폼·링크는 그 테스트가 실제로 페이지를 열어야 인정되고, API 호출만으로는 인정되지 않는다
- 조사·화면 목록·`ui-check`가 큰 입력에서도 선형 시간에 끝난다(병적 입력 45종이 모두 약 1.5초 이하, 수정 전에는 2.2초~1분 이상 걸렸고 약 20종은 30초를 넘겼다)
- 두 게이트: `coverage-check`(화면이 아닌 모든 코드 줄·분기 100%, 승인한 `coverage-exempt:` 항목만 제외)와 `ui-check`(`ui-inventory`의 모든 화면·동작에 통과한 e2e `ok` 테스트, 입력을 받는 동작은 `error` 테스트도)
- 도구 스킬 `run-sandbox`(28번째)를 test-unit·test-ui·test-spec이 쓴다. e2e는 `uiTest`(`.goodboy/sandbox/e2e/goodboy-ui.ts`)와 `ui-inventory`의 id로 쓴다. `setup-test-infra`는 실제 서비스가 필요한 앱에 샌드박스를 안내한다
- 첫 시험 운행의 수정: `.goodboy/sandbox/`에 샌드박스 명령이 만드는 파일(compose, 런타임·DB 스크립트, 인증서 등. 그 밖의 파일은 일반 코드)은 단위 테스트를 요구하지 않고, 검증된 `sandbox-run` 통과 기록(`sandbox: {run}`)이 마지막 편집 뒤에 시작했으면 테스트한 것으로 센다. e2e 전용 파일(`e2e/`, `proxy/`, `runtime/e2e-prep.sh`)은 e2e 단계가 실제로 돌아 통과하고 Playwright 보고서를 남긴 실행이 필요하다(`--suite all -- true`는 안 됨). 바뀐 코드가 그 파일을 import하거나 경로로 가리키면 일반 코드로 돌아가고, 기록이 없으면 Stop이 `sandbox-run --suite all`로 받는 법을 알려 준다. 리뷰는 그대로다
- 테스트가 `import type`으로만 가져오는 모듈은 그 테스트가 로드하는 것으로 보지 않는다(실행 시 지워지는 문장. 주석은 무시하고, `import type from`처럼 기본 import 이름이 `type`인 경우는 값 import라서 그대로 센다). `tests` 역할 에이전트는 다시 돌리기 전에 `build/test-results` 같은 테스트 출력 폴더를 `rm`으로 지울 수 있다(저장소 최상위, 또는 빌드 파일이 있는 모듈 폴더의 `build/`·`target/`만. `node_modules`·`src` 아래와 이름만 같은 폴더는 아님). `tests/{x,../src}`·`build/test-results/*`처럼 프로젝트 경로 뒤에 `{}`·`*`·`$`가 붙은 인자, `..`가 든 인자, 복사·이동·쓰기, `rmdir -p`는 막힌다. `rm -rf "$D"` 같은 임시 폴더 정리는 허용
- M6a 출력 경계(트랙 M, #19): 실제 덤프를 올린 샌드박스(`sandbox-local --dump`이 `realData`를 켜고, 덤프를 지워도 유지된다. `local.json`이 지워져도 프로젝트의 DB 볼륨이 있거나 docker가 볼륨 목록을 답하지 못하면 실제 데이터로 본다. `sandbox-down --volumes`로 DB 볼륨이 사라지고 덤프 지정도 없을 때 끝난다)에서는 모든 `sandbox-*` 명령이 스위트·앱·DB·docker가 낸 글자를 출력하지 않는다. 실패는 고정 코드(`reset-failed`, `restore-failed`, `app-down` 등)와 단계 이름만 나오고 `sandbox-up --app-logs`는 거부된다. 대신 스위트별 건수(JVM은 JUnit XML, Playwright는 stats와 spec 파일별 통과·실패 수. JVM 실행이 XML을 남기지 않았으면 `counts: missing`)가 `summary`로 나온다. 이 모드에서만 원본 출력·트레이스·스크린샷·Playwright 보고서·프록시 접근 로그를 체크아웃이 아니라 Docker 볼륨에만 둔다(앞선 실행이 호스트에 남긴 원본도 다음 `sandbox-*` 명령이 지운다). 실제 데이터가 아닐 때는 호스트의 `out/<ts>/`에 사본을 남기는 예전 방식 그대로다. 볼륨의 원본은 통과한 실행은 끝나자마자, 실패한 실행은 24시간 뒤(`GOODBOY_SANDBOX_RAW_TTL_HOURS`로 줄일 수만 있음) 다음 `sandbox-*` 명령이 지운다(실행 도중 죽은 경우도 같다). `ui-check --run`은 실행이 끝날 때 저장한 판정(화면·동작 id별 빠진 것, 건수)을 보여 주고, 문제 설명에 테스트가 나올 때만 제목 대신 `spec-<해시>` id를 쓴다. 한계: 프로젝트 루트의 테스트 출력 폴더 6개와, 테스트 명령이 이름을 댄 모듈의 JVM 출력 폴더 4개만 볼륨이 덮는다. 그 밖의 `/work` 경로에 쓴 것은 체크아웃에 남는다. 막으려는 것은 일상 작업 중 실수로 새는 값이며, 모델이 일부러 빼내려고 프로그램을 짜는 경우는 막지 못한다. 기존 샌드박스는 `sandbox-init --force`로 새 compose를 받고(`reader` 서비스와 볼륨이 생긴다) `sandbox-down` 뒤 다시 올려야 한다
- M6b 제한된 데이터 접근(트랙 M, #19): 모델에게는 SQL도 DB 클라이언트도 없다. `cli.ts sandbox-data`의 고정된 네 가지만 쓴다: `schema`(테이블·컬럼·타입·PK/FK·행 수 구간), `shape <테이블>.<컬럼>`(null·빈 값·정수·소수·날짜·uuid·이메일꼴·전화꼴·url·기타별 건수, 길이 구간, 서로 다른 값의 수 구간과 `enumLike`), `count <테이블> [--where <json>]`(10 이상이면 정확한 수, 아니면 `"<10"`), `pick <테이블> --where <json> [--n N≤20]`(조건에 맞는 행이 10개 이상일 때만, 행의 기본키로 만든 불투명한 핸들 `h_…`). 조건은 고정된 문법의 JSON(`and`·`or`, `is-null`·`not-null`·`shape`·`<`·`>`·`<=`·`>=`, 그리고 서로 다른 값이 50개 이하인 컬럼에만 `=`·`!=`)이고, 테이블·컬럼은 DB의 카탈로그로 먼저 확인한 뒤 goodboy가 SQL을 만든다. DB의 글자는 출력에 닿지 않는다(실패는 `data-failed`와 op 이름뿐이고, 거부는 `data-refused`와 필드·고정 사유뿐이며 입력을 되풀이하지 않는다). SQL은 컨테이너 안에서 읽기 전용 역할(Postgres `goodboy_reader`, MySQL·MariaDB `gb_reader`: SELECT만, 제한 시간)로 읽기 전용 트랜잭션에서 돌고, 그 역할은 `sandbox-up`과 매 리셋 뒤에 `db/<서비스>/data-role.sh`로 다시 만든다. 핸들은 샌드박스의 `meta` 볼륨에 둔 키의 HMAC이라 같은 행은 리셋 뒤에도 같은 핸들이고 샌드박스마다 다르다(키는 디스크와 출력에 나오지 않는다. `pick`을 하는 동안 goodboy 프로세스의 메모리에만 있고, `sandbox-down --volumes`로 볼륨과 함께 지워진다). 실제 데이터가 들었을 수 있는 프로젝트에서는 PreToolUse 규칙이 샌드박스 컨테이너·볼륨·네트워크에 대한 `docker exec`·`cp`·`logs`·`inspect`·`attach`·`export`·`commit`·`run`(과 `create`·`start`·`top`·`diff`·`save`, 로그를 흘리는 `compose up`(`-d` 없이)), docker 소켓을 직접 여는 프로그램(`curl --unix-socket`, `socat`, `nc -U`; 다른 프로그램 앞의 `DOCKER_HOST=`는 막지 않는다), 샌드박스 호스트(`db`, `db2`, `gb-*`)를 가리킨 DB 클라이언트, 덤프와 등록한 입력 로그(`sandbox-local --input <경로>`, 여러 번 가능, 출력에는 개수만)를 읽는 명령(그 파일이 든 폴더를 통째로 읽는 `grep -r`·`rg`·`tar`·`cp -r`·`find -exec`, `ls | xargs cat` 같은 이름 전달 읽기, 중괄호·`**`·`[[:alpha:]]` 글롭, 경로가 든 변수 포함)과 호스트에 남은 원본 출력(`out/live`, 실행 폴더의 원본 파일; `result.json`은 통과. 프로젝트 루트·`.goodboy`를 통째로 읽는 `grep -r`·`tar` 등도 남은 원본이 있는 동안 막고, 거부 메시지가 지우는 방법을 알려 준다. `rg`와 Grep 도구는 git 저장소에서 `out/`이 `.gitignore`에 있으면 통과한다), Read·Grep·Glob(서브에이전트 포함)을 막는다. 셸 명령을 받는 도구(Bash·Monitor·PowerShell)는 모두 같은 규칙으로 읽고, `watch`·`colima ssh`·`tmux`·`parallel`·`su -c`·heredoc을 `bash`에 넣는 식으로 docker 명령을 감싸면 "읽을 수 없는 docker 호출"로 막는다. 규칙은 사용자 폴더의 등록부(`~/.claude/goodboy/sandbox/real-data.json`, 프로젝트 100개·프로젝트당 경로 200개까지, 명령이 합치기만 하고 경로를 잃지도 지우지도 않는다. 이 파일은 도구 호출로 고치거나 지울 수 없다. 읽기는 된다)에 오른 프로젝트를 셸이 어디에 있든 지킨다. 셸이 그 프로젝트 밖에 있으면 그 프로젝트의 컨테이너 이름과 덤프·입력 경로만 지키므로 일반 프로젝트의 docker·DB 클라이언트·긴 명령은 그대로 통과한다. 등록부를 읽을 수 없으면 프로젝트 폴더 기준으로만 지킨다(게이트 로그에 남는다). `sandbox-*` 명령은 실제 데이터가 아니라고 확인한 프로젝트에 `local.json`(`realData: false`)을 만들어 둔다(등록부에 오른 프로젝트나 원본이 남았을 수 있는 프로젝트에는 만들지 않는다). 일반 docker 사용(`ps`, `images`, `build`, 샌드박스가 아닌 이름의 컨테이너에 `exec` 등)과 goodboy의 `sandbox-*` 명령, `ls`·`stat`·`wc` 같은 파일 정보 조회는 통과한다. 한 번만 넘기려면 사용자가 `! touch .claude/.goodboy-sandbox-data-approved-<세션>.txt`(거부 메시지가 경로를 알려 준다, 서브에이전트에는 적용되지 않는다)를 하거나 `GOODBOY_SANDBOX_DATA_GATE=off`로 끈다. 한계: 같은 조건의 건수 차이로 10건 미만 집단을 짐작하는 것(차분 공격), 모델이 일부러 우회 프로그램을 짜는 것, 폴더 변수에 이름을 이어 붙이는 식으로 조립한 경로는 막지 못하고, MySQL·MariaDB 쿼리는 아직 실제 엔진으로 확인하지 못했다(Postgres는 로컬 Postgres 16으로 확인했다). 기존 샌드박스는 `sandbox-init --force`(새 `meta` 볼륨과 `data-role.sh`)와 `sandbox-down` 뒤 다시 올려야 한다. 거부 메시지는 호출이 경로나 이름으로 지목한 다른 프로젝트의 폴더를 알려 주고(그 폴더로 `cd`해서 `sandbox-data`를 쓰라고), 세션 프로젝트 폴더 안에 중첩된 프로젝트는 그 폴더에서 시작한 세션에서만 물을 수 있다고 알려 준다. 상대 경로·`~`·글롭으로만 닿은 경우는 폴더를 알려 주지 못할 수 있다
- M6c 데이터 헬퍼(트랙 M, #19): 실제 데이터 행이 필요한 테스트는 `.goodboy/sandbox/data.json`에 조건만 적는다(`picks`: 테이블·`sandbox-data`와 같은 문법의 조건·행 수·컬럼, `counts`, `generate`). 값은 적지 않는다. `sandbox-run`이 리셋 뒤마다 스위트 직전에 DB 컨테이너 안에서 읽기 전용 역할로 값을 풀어 새 `data` 볼륨의 `values.tsv`에 쓰고, goodboy는 줄 수와 바이트 수만 읽는다(값은 호스트를 거치지 않는다. 칸 하나 2000자, 파일 4 MiB 상한). 볼륨은 DB 서비스와 정리용 `reader`가 쓰고, 테스트 쪽에서는 runner와 e2e 컨테이너에만 읽기 전용으로 붙으며(앱·프록시에는 붙지 않는다), 실행 시작과 스위트 직후에 비운다. 테스트는 `sandbox-init`이 만드는 헬퍼(`.goodboy/sandbox/data/`의 `goodboy-data.ts`(Playwright·TypeScript), `goodboy-data.cjs`(Node), `GoodboyData.java`(`src/test/java/goodboy/`에 복사))로 `pick`·`valueOf`·`fillFrom`(TS만)·`assertMatches`(실패 시 assertion id만, 값 없음)·`expectedCount`·`generate`(예약 영역 `gbx-…`, `@example.invalid`, `010-0000-…`, 넣기 전 충돌 검사)를 쓴다. 테스트 에이전트와 샌드박스 스킬이 이 헬퍼를 요구하고 DB 값을 테스트에 직접 적지 못하게 한다. Python 헬퍼와 스키마별 할당은 이후 버전. 기존 샌드박스는 `sandbox-init --force`가 필요하다
- M6d 기록 정화(트랙 M, #19): `test-write`·`review-write`·`regression`이 쓰는 기록(형제 저장소 사본 포함)은 자르기 전에 모든 문자열과 키에서 주민번호(날짜·성별 자리)·사업자번호(검증 숫자)·카드번호(카드사 범위와 Luhn)·전화번호·예약 도메인이 아닌 이메일·비밀값을 `[redacted:<종류>]`로 가린다. 게이트가 비교하는 경로·id는 가리지 않고 검사하며, `test-write`와 `review-write`는 그 안에 개인정보 모양이 있으면 기록을 쓰지 않는다(오류에는 필드와 종류만). 실제 데이터로 돈 `sandbox-run`을 가리키는 테스트 기록은 설명 글과 명령을 모두 `[withheld: real-data run]`으로 바꾸고, 그 실행의 `sandbox-run` 줄만 남긴다(`sandbox-run` 뒤 플래그가 `--suite`·`--timeout-ms`뿐일 때). 한계: 이름·주소는 모양이 없어 가리지 못하고(이후 지문 검사), 이미 디스크에 있는 기록은 다시 쓰지 않는다. 비밀값 탐지는 키워드(`token`·`password`·`secret`·`api_key` …) 뒤가 `:` 타입 표기(`token: string`, `Map<string, string>`, `number | null`처럼 값이 따옴표 없이 알려진 타입 이름으로 시작하고 제네릭·`[]`·`?`·유니온이 선언 끝까지 이어진 것; `=` 대입, 점 경로(`password: Tr0ub4dor.string`), 뒤의 `= "값"`은 그대로 걸림)일 때만 비밀값으로 보지 않는다. 정규식처럼 보이는 값(`password = "Hunter[2]xx?"`)도 비밀값이다(사용자 정규식 상수가 걸리면 사용자 승인으로 통과; goodboy 자신의 `GoodboyData.java` 상수는 아래 렌더 면제가 덮는다). `token: "ghp_…"`·`password: hunter2xyz`·`PGPASSWORD=값` 같은 진짜 값은 그대로 걸리고, `:` 뒤에 글자 그대로 타입 이름인 비밀번호(`password: string`)와, 타입 이름 바로 뒤에 닫는 괄호나 주석 시작이 붙은 값(`password: string)Zx9kq2`, `password: string//abc123`)은 못 찾는다
- M6g 개인정보 리뷰(트랙 M, #19): 실제 데이터가 든 프로젝트(`local.json`, 호스트에 남은 원본 출력, 사용자 등록부(`~/.claude/goodboy/sandbox/real-data.json`)로 판단하고, `local.json`을 읽을 수 없으면 실제 데이터로 본다. 읽을 수 없는 등록부는 판단에서 빠진다. M7부터 리뷰 게이트와 `review-axes`도 등록부를 읽어 `git clean` 뒤에도 요구가 사라지지 않는다)에서는 `data-privacy` 차원이 새로 생긴다. 샌드박스가 만드는 파일(compose·런타임·DB 스크립트·오버라이드·더미·프록시·e2e·데이터 헬퍼. 스캔·로컬 답·장부·CA·`.gitignore`는 동작이 없어 제외)과 `data.json`, 데이터 헬퍼를 쓰는 소스 파일(테스트가 아니어도 되고, 코드·스크립트·`.json`·`.yml` 파일이 대상이다. JS/TS는 헬퍼 모듈을 가리키는 상대 import, 어떤 언어든 `GOODBOY_DATA`·`.goodboy/sandbox/data/`·`GoodboyData`를 이름으로 쓰는 파일, 헬퍼 사본)이 바뀌면 리뷰 게이트가 이 차원을 요구한다. 한계: 헬퍼를 감싼 파일(barrel)을 거쳐 쓰거나, 별칭(tsconfig paths 등)·실행 중에 만든 경로로 가리키는 파일은 이름이 없어 찾지 못한다(감싼 파일 자신은 찾는다). `review-axes`도 같은 파일에 `data-privacy` 축을 알려 주고, 담당은 `review-all`(`axis: data-privacy`)이며 새 도구 스킬 `check-data-privacy`(29번째)가 데이터 접근·출력 경로·아티팩트 마운트·헬퍼 단언·내보내기를 이름이 아니라 할 수 있는 일과 증거로 판단한다. 실행 게이트: 실제 데이터로 도는 `sandbox-run`은 인자 확인 직후, `out/`·`result.json`을 만들기 전에 현재 설정(위 파일들과 git이 알려 주는 소스 파일 중 헬퍼를 쓰는 파일. git이 무시하는 파일은 이 목록에 없다)이 `data-privacy`를 확인한 통과 리뷰로 덮여 있는지 본다. 리뷰는 `tree`(또는 `extra_blobs`)가 파일의 현재 내용을 증명해야 하고, `tree`가 없는 기록은 인정되지 않으며, 마지막 리뷰 뒤에 바뀐 파일은 다시 리뷰를 요구한다. 파일마다 그 내용을 덮는 리뷰 중 가장 새것이 판단하며, 통과여야 하고 high·medium 발견이 없어야 한다(더 새 `needs-changes`는 오래된 통과를 되돌린다). 저장소 최상위와 세션 프로젝트 디렉터리의 `.claude/reviews`를 둘 다 읽고(30일 안의 기록을 읽지만 정리 설정(기본 3일)이 먼저 지우면 다시 리뷰해야 한다). 거절은 고정 코드(`privacy-review-missing`: 파일의 상대 경로만 나열, `privacy-setup-unreadable`: git이 목록을 못 주거나 후보 파일 20000개·파일당 512 KB·합계 256 MB 상한을 넘거나 읽을 수 없는 테스트 파일이 있을 때. 테스트가 아닌 큰 파일은 읽지 않고 건너뛴다)와 방법만 알려 주고 내용은 담지 않는다. 거절 문구는 끄는 방법의 이름을 알려 주지 않고 사용자가 설정에서 끌 수 있다고만 한다. 사용자는 설정의 환경변수 `GOODBOY_SANDBOX_PRIVACY_GATE=off`로 끌 수 있고, 명령에 이 변수를 붙이는 호출(`VAR=… cmd`·`export`·`env`·`declare -x` 등)은 PreToolUse 데이터 가드가 메인 세션과 서브에이전트 모두에게 언제나 막는다(승인 마커도 통하지 않는다). Bun은 `.env` 파일을 스스로 읽으므로, CLI가 도는 폴더의 `.env`·`.env.local`·`.env.<development|production|test>[.local]`가 이 변수를 정하거나 `--env-file`로 실행되면 끄기는 무시된다(설정의 환경변수에 넣어야 한다). 실제 데이터가 아닌 프로젝트는 아무것도 바뀌지 않는다. M6 카나리 단계(2026-11-18) 뒤 고친 점: (1) goodboy가 이 프로젝트에 렌더한 내용과 바이트까지 같은 샌드박스 파일은 리뷰를 요구하지 않는다(사용자 결정: goodboy 자신의 코드는 goodboy 저장소에서 리뷰한다). 게이트가 `sandbox-scan`이 쓰는 것과 같은 읽기 전용 스캐너로 프로젝트를 메모리에서 새로 스캔하고 `local.json`과 함께 `sandbox-init`과 같은 순수 렌더러로 직접 렌더해 현재 파일과 비교한다. 장부(`.written.json`)와 `scan.json`처럼 모델이 쓸 수 있는 파일은 증거가 아니고 `scan.json`은 읽지도 않는다(손으로 고친 스캔으로 렌더한 파일은 새 렌더와 달라 리뷰를 요구한다). 렌더와 다른 파일, 이 스캔에서 렌더가 만들지 않는 레이아웃 파일, `data.json`, 헬퍼를 쓰는 소스 파일은 그대로 리뷰를 요구하고, 스캔이 예외를 내거나 `problems`가 있거나 스캐너 자신의 예산(60초) 안에 끝나지 않을 때, 읽을 수 없는 `local.json`, 렌더 실패는 아무것도 면제하지 않고 거절 문구가 "goodboy가 샌드박스 파일을 다시 렌더하지 못했다"는 고정 문장으로 원인을 알린다(스캔·렌더는 리뷰 확인 뒤에도 `.goodboy/sandbox/` 아래 파일이 남을 때만 한 번 돈다. 이 저장소에서 스캔만 한가할 때 약 110~150 ms, 부하가 있으면 수백 ms, 큰 저장소는 약 1.1초). `sandbox-scan` 뒤 소스가 바뀐 프로젝트는 지금 렌더가 달라지므로 `sandbox-init --force`로 새 렌더를 쓸 때까지 리뷰를 요구한다. 한계: 렌더는 goodboy의 더미 글만이 아니라 프로젝트 소스의 글 일부(DB 이름·설정 키 이름·외부 호스트 이름·명령의 경로 단어; 자세한 목록과 글자 제한은 아래 M6f 항목)도 담고, 바이트가 같으면 그 복사본도 리뷰에서 면제된다. (2) goodboy 자신의 기록 파일, 곧 `.claude/reviews/`·`.claude/tests/`·`.claude/tests/regression/` 바로 아래의 `.json` 파일(프로젝트 최상위든 하위 폴더든)은 개인정보 파일이 아니다(Stop 리뷰 게이트와 실행 게이트 목록 모두). 기록이 점검한 헬퍼 경로를 이름으로 들기 때문이다. `.claude/`의 나머지는 제외하지 않아서, 거기 둔 테스트·스크립트·설정이 헬퍼를 쓰면 다른 파일처럼 리뷰를 요구한다. 한계: 기록 폴더 바로 아래에 모델이 넣은 `.json` 파일은 요구하지 않는다. (3) 거절 문구가 두 묶음으로 나뉜다: 현재 내용의 리뷰가 없는 파일, 그리고 가장 새 리뷰가 high·medium 발견(또는 통과가 아닌 판정)으로 통과시키지 않은 파일(파일을 고치거나 답한 뒤 다시 리뷰). (4) `check-data-privacy`는 렌더와 같은 파일을 범위 밖으로 두고, 원본 출력·트레이스·스크린샷·Playwright 리포트·프록시 접근 로그가 샌드박스 볼륨에만 남고 goodboy 명령이 찍지 않으며 통과한 실행 뒤나 24시간 뒤 지워진다는 M6a 보장을 알려 준다
- M6f 커밋·푸시 검사(트랙 M, #19): 실제 데이터가 든 프로젝트(M6g와 같은 판단이고 사용자 폴더의 등록부에 오른 프로젝트도 포함)에서 `git commit`과 `git push`가 내보낼 내용을 검사한다. 길은 둘이다. (1) Claude Code의 Bash·Monitor·PowerShell이 실행하는 `git commit`·`git push`는 PreToolUse가 명령이 돌기 전에 검사한다(`-C`, git 별칭, `sh -c`, `rtk` 접두 포함). (2) Claude Code 밖(IDE·터미널)의 커밋·푸시는 사용자가 `bun lib/cli.ts git-hooks install [--force]`로 설치한 `pre-commit`·`commit-msg`·`pre-push` hook이 검사한다. **검사 대상**: 커밋은 만들어질 트리 그대로다. 일반 커밋은 인덱스, `-a`는 추적 파일의 작업 트리, 경로를 준 커밋은 그 경로의 작업 트리(`--only`), `-i`는 인덱스와 그 경로, `--amend`는 HEAD의 부모와 비교하므로 바꿔 끼우는 커밋도 포함한다. 새로 생기거나 바뀐 파일 전체와 메시지(`-m`·`--message`·`--trailer`·`-F`·heredoc)와 경로 이름을 본다(HEAD와 같은 파일은 읽지 않는다). 푸시는 나가는 모든 ref(refspec, `--all`·`--branches`·`--tags`·`--mirror`·`--follow-tags`, 기본은 현재 브랜치이고 설정이 더 보내면 모든 브랜치)와 그 원격의 추적 ref에 없는 모든 객체(`rev-list --objects <ref들> --not --remotes=<원격 이름>`)의 파일, 커밋·태그 메시지(헤더의 작성자 주소는 제외), 경로를 본다. 제외하는 것은 이 푸시의 원격 하나뿐이다. 설정된 원격 이름이면 그 원격의 추적 ref를, URL이면 `remote.<이름>.url`이나 `pushurl`이 그 문자열과 정확히 같은 원격의 추적 ref를 제외하고, 어느 원격에도 없는 URL이나 이름은 아무것도 제외하지 않는다(다른 원격에만 있는 내용도 검사한다; hook은 원격 이름, 이름이 없으면 URL을 받아 같게 읽는다). 원격을 다른 곳으로 돌리는 명령(`git remote set-url`·`git remote rename`, `remote.<이름>.url`·`pushurl`·`url.<기준>.insteadOf`·`pushInsteadOf` 키의 `git config` 쓰기, 푸시 자체의 `-c` 같은 키, 계산된 키·하위 명령 `git config "$K" x`·`git config --file F "$K" x`·`git remote "$A" origin x`, git 2.46의 `git config set|unset|edit|remove-section|rename-section …`)은 그 뒤 원격 이름이 다른 곳을 뜻해 추적 ref가 그 목적지의 것이 아니게 되므로 "검사 못 함"이다(`.git/config`를 파일 쓰기로 고치는 것은 한계로 남는다). 추적 ref를 손으로 만드는 `git update-ref`·`git symbolic-ref`(`refs/remotes/` 아래 ref, 계산된 ref, `--stdin`)는 푸시 검사가 추적 ref를 "원격이 이미 가진 것"으로 보기 때문에 "검사 못 함"으로 거부한다(사용자 승인으로 통과). 탐지기는 M6d의 `lib/pii-patterns.ts` 모양(주민번호·사업자번호·카드·전화·이메일·비밀값)뿐이다. M6e 지문은 아직 없고, 이름·주소는 모양이 없어 찾지 못한다. **검사하지 못한 것은 막는다**: 이진 내용(첫 8 KB의 NUL)·알려진 이진 확장자·UTF-8이 아닌 글·4 MB 넘는 파일, 예산(호출당 64 MB·blob 20000개·시간, hook의 시계까지)이 다한 뒤의 나머지(한 줄로 묶어 알린다), 정확한 트리를 알 수 없는 명령(`-p`·`--interactive`, `--pathspec-from-file`, heredoc이 아닌 stdin 메시지, 변수·명령 치환으로 만든 메시지, 환경변수가 git 설정이나 저장소를 옮긴 경우, `-a`와 경로를 같이 준 경우)과 같은 명령 안에서 커밋 앞에 인덱스를 바꾸는 git 명령(`git add … && git commit`은 `git add`를 먼저 따로 실행; `-a`·경로·`-F` 파일을 읽는 커밋은 파일을 쓰는 구간(출력 리다이렉트 `>`·`>>`·`>|`·`&>`·`<>`(`2>&1`·`/dev/…` 제외), `tee`, `sort -o`·`--output`과 그 약어; 리다이렉트는 `echo hi>README.md`처럼 단어에 붙여 써도 같고, 따옴표는 이미 벗겨진 글이라 따옴표 안의 `>`도 걸리며, `/dev/null`·`/dev/stdout`·`/dev/stderr`·`/dev/tty`·`/dev/fd/N`만 파일이 아니고(`..`을 푼 뒤) `/dev/shm/x`는 쓰기다)과 읽기 전용 목록에 없는 프로그램(`rg --pre`·`--hostname-bin`은 프로그램을 돌리므로 목록 밖, `uniq 입력 출력`은 출력 파일을 쓴다)과 트리·인덱스를 바꾸는 git 명령(`add`·`rm`·`mv`·`restore`·`apply`·`stash`(`list`·`show` 제외)·`checkout`·`switch`·`reset`·`merge`·`pull`·`cherry-pick`·`revert`·`rebase`·`am`·`clean`)도 해당, 푸시 앞에는 커밋·ref를 바꾸는 git 명령과 다른 프로그램). 메시지는 그 커밋에 묶여 읽는다. `-F <(…)`·빈 `-F`·0번이 아닌 `/dev/fd/…`·`/proc/self/fd/…`는 어떤 heredoc이 있어도 읽지 않고 검사 못 함이다. stdin에서 메시지를 읽는 커밋(`-F -`·`--file=-`·`/dev/stdin`·0번 descriptor·맨 `-m "$(cat)"`)은 그 stdin이 정확히 그 커밋 구간의 heredoc 하나(`git commit -F - <<TAG`)이거나, 유일한 생산자가 파일 인자 없는 `cat`(앞에서 파이프로 들어오는 것도 없다)이고 그 `cat`이 heredoc 하나로 채워질 때(`cat <<TAG | git commit -F -`)만 읽는다. 그 구간이나 생산자에 `<`·`<>` 파일 리다이렉트가 있거나(`git commit -F - <<EOF < real.txt`), 생산자에 파일 인자가 있거나(`cat real.txt <<EOF | …`), here-string이거나, 한 구간에 heredoc이 여럿이거나, 자기 heredoc 없는 `$(cat)`이면 "검사 못 함"이다(고정 사유: 메시지가 파일이나 goodboy가 읽지 않는 스트림에서 온다). stdin을 읽는 커밋의 수와 그 stdin을 채우는 heredoc의 수가 같으면 n번째 커밋이 n번째 heredoc을 가져가므로(명령의 모든 커밋을 센다) 두 번째 커밋이 다른 커밋의 heredoc을 다시 쓰지 못하고, 수가 다르면(예: 파이프로 채운 커밋 옆의 미끼 heredoc) 어느 heredoc이 어느 커밋의 것인지 추측이 되므로 stdin을 읽는 모든 커밋이 "검사 못 함"이며, 미끼 heredoc(`cat <<EOF >/dev/null`)은 어떤 커밋도 채우지 못한다. 셸이 읽는 heredoc 스크립트도 같은 묶음 규칙이라 `sh <<EOF < s.sh`는 파일을 읽는 셸로 보고 읽지 못한 것으로 알린다. 메시지 단어는 `$(cat <<TAG … TAG)`일 때만 heredoc 본문으로 읽고, `$(cat 파일)`·`$(cat < 파일)`·백틱 `cat`·다른 치환은 실행 때 파일을 읽는 메시지라서 검사 못 함이다. 값이 있어야 하는데 읽을 수 있는 값이 없는 옵션도 그렇다, 읽을 수 없는 명령, 저장소를 알 수 없는 git 호출은 "검사 못 함"으로 거부한다(실제 데이터 프로젝트에서만). 읽을 수 없는 명령에는 실행 때 만들어지는 것이 모두 든다. 프로그램 이름을 변수·치환으로 만든 호출(`g=git; $g push`, `` `echo git` push ``), 하위 명령이 글자 그대로의 이름이 아닌 git 호출(`git $S`, `git $(echo push)`), 변수나 치환이 든 `eval`, heredoc이 아닌 파이프·`<`·here-string에서 스크립트를 읽는 셸(`echo git push | sh`, `sh < f`, `bash -s`), 하위 명령이 입력에서 오는 `xargs git`, 같은 명령 안에서 호출 앞의 `git config` 쓰기(별칭을 새로 정의할 수 있다; `--get`·`--list` 같은 읽기 전용 형태만 예외), 앞 구간이 `export`·`declare -x`·`typeset -x`·`readonly`·단순 대입으로 `GIT_DIR`·`GIT_WORK_TREE`·`GIT_INDEX_FILE`·`GIT_OBJECT_DIRECTORY`·`GIT_ALTERNATE_OBJECT_DIRECTORIES`·`GIT_NAMESPACE`·`GIT_CONFIG*`·`HOME`을 바꾼 호출이다(호출 앞의 `env NAME=…` 접두는 그 호출에만 해당). 옵션은 전체 이름으로만 읽는다. git은 긴 옵션의 모호하지 않은 약어(`--mir`, `--mess=`, `--amen`, `--pathspec-from=`)와 `--no-<옵션>`을 받으므로, git 2.39가 `commit`·`push`에 내놓는 전체 이름이 아닌 긴 옵션과 `--end-of-options`는 "검사 못 함"이고(옵션을 풀어 쓴다), 읽는 내용을 바꾸는 옵션의 부정(`--no-all`·`--no-dry-run`·`--no-mirror` …)도 그렇다. 실제 데이터가 아닌 프로젝트는 아무것도 검사하지 않고 git 호출도 하지 않는다(손으로 돌리는 `commit-scan`·`push-scan`은 보고만 하고 종료 코드 0). 커밋·태그 메시지의 이메일은 (a) no-reply 주소(로컬 파트가 `noreply`·`no-reply`이고 `+태그`는 있어도 된다, 또는 `users.noreply.github.com`; Claude Code가 붙이는 `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>` 줄이 이것이다)이거나 (b) 그 커밋 자신의 작성자·커미터 주소일 때만 걸리지 않는다. 푸시되는 커밋은 그 객체 자신의 `author`·`committer` 헤더(태그는 `tagger`)의 주소, PreToolUse와 `commit-msg` hook의 커밋은 저장소의 `git var GIT_AUTHOR_IDENT`·`GIT_COMMITTER_IDENT`(실제 데이터 프로젝트에서만 git 호출 한 번씩, 실패하면 면제 없음)의 주소이고, 줄 위치와 상관없이 주소 전체를 대소문자 무시로 비교한다. 그 밖의 이메일은 어디에 있든 걸린다. 면제 집합은 호출 자신의 `-c` 설정과 명령의 환경(`GIT_CONFIG_PARAMETERS`·`GIT_CONFIG_COUNT`·`GIT_AUTHOR_*`·`GIT_COMMITTER_*`·`EMAIL`)을 뺀 저장소 설정의 신원이다(`git var`에는 저장소를 가리키는 옵션만 주고 그 환경 이름을 지운다). 그래서 `git -c user.email=<실제> commit -m "… <실제>"`는 아무것도 면제하지 못한다. 커밋이 누구의 것인지도 명령이 정할 수 있는 글이라서, 명령이 보여 주는 값은 `<author>` 경로의 글로 걸러 낸다(면제 없음): `-c user.name`·`user.email`·`author.name/email`·`committer.name/email`, `--author`, 호출 앞의 `GIT_AUTHOR_NAME`·`GIT_AUTHOR_EMAIL`·`GIT_COMMITTER_NAME`·`GIT_COMMITTER_EMAIL`·`EMAIL`(앞 구간의 대입·`export` 포함). 값이 단어에 보이지 않으면(`="$N"`, 값 없는 `export EMAIL`, 계산된 `-c`·`--author`) 검사 못 함이다. `commit-msg` hook은 git 환경에 이런 덮어쓰기가 있으면(`GIT_AUTHOR_*`·`GIT_COMMITTER_*`, `EMAIL`, `user.`·`author.`·`committer.`를 이름으로 든 `GIT_CONFIG_PARAMETERS`·`GIT_CONFIG_KEY_n`) `git var GIT_AUTHOR_IDENT`·`GIT_COMMITTER_IDENT`(날짜 제외)를 `<author>` 글로 걸러 내고 저장소 설정 신원의 자기 주소만 면제한다. 푸시 검사는 푸시되는 객체의 `author`·`committer`·`tagger` 헤더를 읽지 않는다(팀원의 주소가 모든 푸시를 막게 되므로). 그래서 두 검사 밖에서(`--no-verify`를 쓴 터미널, 스크립트 파일) 꾸민 신원으로 만든 커밋은 푸시 때 보이지 않는다. 그래서 `Reported-by:`·`Leaked-By:` 줄의 고객 주소는 걸리고, 팀원의 `Co-authored-by: T <t@corp.io>`도 실제 데이터 프로젝트에서는 사용자의 승인이 필요하다. 다른 종류(전화·카드·번호·비밀값)는 그대로 걸리고, 파일은 이 규칙을 쓰지 않는다. **goodboy 자신의 렌더**: 실제 데이터 프로젝트의 `.goodboy/sandbox/` 아래 파일 가운데 커밋·푸시에 들어갈 내용(커밋·푸시가 담은 blob, `-a`·경로 커밋은 읽는 작업 트리 바이트)이 goodboy가 지금 그 프로젝트에 대해 렌더하는 바이트와 같은 파일은 검사하지 않는다(렌더의 더미 비밀번호 `sandbox`가 걸리지 않게 하는 사용자 결정, 2026-11-18). 렌더는 프로젝트를 새로 스캔한 결과와 `local.json`에서 만들고 `scan.json`·`.written.json`은 읽지 않으며(위조해도 면제되지 않는다), 호출당 한 번, 검사의 시간 예산 안에서만 하고 만들지 못하면 면제 없이 예전처럼 검사한다. 한 바이트라도 바뀐 렌더 파일·`data.json`·기록·다른 모든 파일은 그대로 검사한다. 한계: 렌더는 goodboy의 더미 글만이 아니라 프로젝트 소스의 글 일부도 담는다(첫 SQL 저장소의 DB 이름 — 글자·숫자·밑줄, 길이 제한 없음 — 이 `db/*/*.sh`와 override 파일에, 저장소·비밀 설정의 키 이름이 override 파일의 키로, 외부 호스트 이름(소문자 `[a-z0-9-]`와 점, 253자까지)·IPv4가 `compose.yml`의 별칭과 override 값으로, 명령에 모듈·프로젝트 경로·산출물·진입 파일·앱 지정 같은 경로 단어가; 런타임 버전은 숫자만). 바이트가 같으면 이 복사본도 M6g 게이트와 커밋 검사에서 면제되며, 그 값을 가진 원본 설정은 커밋될 때 검사된다(추적하지 않는 원본은 다른 검사가 없다). 푸시는 지금의 렌더와 같은 blob만 면제하므로 히스토리에 든 옛 렌더는 검사된다(한계). 렌더 비용: 호출마다 프로젝트를 새로 스캔하므로(프로세스 사이 캐시 없음; PreToolUse·pre-commit·pre-push가 각각 한다) 작은 프로젝트는 10~19 ms, 이 저장소는 112~147 ms, 큰 저장소는 약 1.1초이고, 검사의 시간 예산을 넘으면 면제 없이 검사한다. **거부 메시지**는 고정된 영어 문구로 `경로:줄 종류`를 20개까지(줄 0은 파일 이름 자체)와 검사 못 한 경로를 알려 준다. 값은 어디에도 찍지 않고 경로도 같은 모양이면 `[redacted:<종류>]`로 가려 보여 준다. 안전한 내용(픽스처·합성 데이터)이면 사용자가 거부 메시지가 알려 주는 `! echo <다이제스트> > .claude/.goodboy-commit-scan-approved-<세션>.txt`를 실행하면 한 번 통과한다. 파일 내용이 메시지가 찍은 16자리 다이제스트(정렬한 `경로·내용 id·종류` 목록의 SHA-256)와 같아야 하므로 승인은 그 내용에만 묶이고 파일을 고치면 새로 승인해야 한다(빈 파일 `touch`나 다른 다이제스트는 통과하지 못한다). 명령 전체에 걸린 "검사 못 함" 사유(앞 구간·읽을 수 없는 명령 등)는 다이제스트가 명령 글에도 묶이므로, `git add ok.txt && git commit` 승인이 `git add -A && git commit`을 통과시키지 않는다(hook의 사유는 사유에만 묶인다). 서브에이전트에는 승인이 없다(BLOCKED로 돌려보낸다). 모델이 이 파일을 쓰는 것은 다른 승인 마커처럼 막힌다. **hook**: `git-hooks install`은 저장소의 hooks 폴더(`core.hooksPath` 존중, 쓴 폴더를 출력한다. 공유 폴더면 그 폴더를 쓰는 모든 저장소가 같은 hook을 쓰고 어느 저장소의 `uninstall`이든 모두에서 지운다)에 세 hook을 쓴다. goodboy가 쓰지 않은 hook이 있으면 아무것도 바꾸지 않고 오류를 내고, `--force`면 `<이름>.goodboy-saved`로 두었다가 goodboy 검사 뒤에 같은 인자와 stdin으로 이어서 실행한다. `git-hooks uninstall`은 goodboy가 쓴 hook만 지우고 저장해 둔 hook을 되돌린다. hook은 `git commit -a`·경로 커밋에서 git이 넘겨주는 임시 인덱스를 그대로 검사하고, 통과하는 승인은 프로젝트 `.claude/`의 `.goodboy-commit-scan-approved-*.txt`에 같은 다이제스트가 든 파일(거부 메시지가 `…-hook.txt` 경로와 명령을 알려 준다)이며 한 번 쓰면 지운다. 모델의 Bash 호출이 만든 이 파일은(이름을 실행 때 만들어도) 호출이 끝난 뒤 지운다(다른 승인 마커와 같은 마커 청소). 설치는 확인을 모두 먼저 하고 새 hook 세 개를 임시 이름으로 쓴 뒤 하나씩 바꿔 넣으므로, 쓰기가 실패하면 기존 hook은 그대로 있다. 플러그인을 업데이트하면 hook이 가리키는 경로가 바뀌므로 `git-hooks install`을 다시 실행한다(CLI가 없어지면 hook이 커밋을 막고 그렇게 알려 준다). 한계: `git commit --no-verify`·`git push --no-verify`는 git의 기능이라 hook을 건너뛴다(PreToolUse 검사는 그대로 돈다). hook을 설치한 저장소에서 Claude Code가 승인받은 커밋을 하면 hook에서 한 번 더 승인이 필요하다. 깨끗한 필터(clean filter)는 돌리지 않으므로 작업 트리 내용 그대로 검사한다. 커밋의 `-C`·`-c`·`--fixup`이 재사용하는 메시지는 커밋 때 읽지 않고 푸시 때 본다. hook은 `--amend`를 알아보지 못해 HEAD와만 비교한다(HEAD가 가진 내용은 푸시 때 본다). 명령 하나에서 검사 대상인 커밋·푸시가 6개를 넘으면 모두 검사하지 못한다(실제 데이터가 아닌 프로젝트의 호출은 세지 않는다). 읽지 않는 것(PreToolUse가 못 보고, 설치한 `pre-push` hook만 막는다): 파일로 된 스크립트(`sh script.sh`, `./push.sh`)와 `make`·`npm run`이 돌리는 git, 푸시하는 다른 도구(`gh pr create`·`gh repo create --push`, `git send-pack`, `git subtree push`, `git svn dcommit`, `git lfs push`), `update-ref`·`symbolic-ref`가 아닌 방법으로 옮긴 원격 추적 ref(로컬 경로로 `git fetch`해 `refs/remotes`에 쓰기, `.git` 아래 파일 쓰기; 원격의 실제 상태를 알려면 푸시마다 네트워크 호출이 필요하다), 등록부에 프로젝트가 있는데 실제 데이터 프로젝트 밖의 셸에서 쓴 `git -C "$X"`(저장소를 몰라 건너뛴다), 명령이 `git`을 한 번도 쓰지 않고 `$g` 같은 이름만 쓰는 호출, 4 MB를 넘는 작업 트리 파일(`-a`·경로)은 다이제스트가 내용이 아니라 크기·수정 시각에 묶여 같은 승인 아래 내용이 바뀔 수 있다(인덱스의 blob은 객체 id에 묶인다), 호출 자신의 `.claude`가 아닌 다른 폴더에 만든 hook 승인 파일. hook은 모델의 Bash 호출 안에서 도므로, 한 호출이 실패한 커밋으로 다이제스트를 찍고 실행 때 만든 이름으로 승인 파일을 쓴 뒤 같은 호출에서 다시 커밋하면 청소가 보기 전에 hook이 그 파일을 쓴다(파일로 된 스크립트가 필요해 PreToolUse가 못 본다). 그래서 hook 승인 파일의 모델 쪽 차단은 남은 파일을 지우는 청소일 뿐 보장이 아니고, 청소는 그 호출 폴더의 새 commit-scan 승인 파일이면 다른 세션 것도 지운다. 읽지 않는 것: `source <(…)`·`. /dev/stdin`, 인터프리터의 인라인 코드(`python3 -c`·`node -e`·`perl -e`·`awk`)가 돌리는 git, `read GIT_DIR`·`printf -v GIT_DIR`로 정한 환경, 실제 데이터 프로젝트 밖의 셸에서 `cd`로 들어간 뒤 `git`이라고 쓰지 않은 이름으로 부르는 git, `.git/config`나 ref를 파일 쓰기로 고치는 것. 등록부에 없고 현재 폴더도 실제 데이터가 아닌 프로젝트를 `git -C`로 가리키는 명령, 등록부를 읽을 수 없을 때, `local.json`이 없는 연결 워크트리는 실제 데이터로 보지 않는다. 같은 호출에 대한 검사 스위치는 없다(승인 마커가 통로이고, hook은 `git-hooks uninstall`로 뺀다. `GOODBOY_TEST_COMMIT_SCAN_FAIL=1`은 hook 프로세스 자신의 환경에서 읽는 테스트용 장치라서 모델이 실행하는 명령으로는 hook에 줄 수 없다)
- M7 출시 전 전체 리뷰(트랙 M, #19, 2026-11-19): 트랙 M 전체를 여섯 묶음으로 나눠 리뷰하고, 고친 부분을 다시 리뷰해 high 1건·medium 15건과 이후 라운드의 지적을 모두 고쳤다(고칠 때마다 고치기 전에는 실패하는 테스트를 붙였다). 주요 변경: (1) 데이터 접근 — 덤프나 덤프를 담은 폴더로 가는 링크 만들기를 막고, 실제 데이터 프로젝트에서는 와일드카드를 디스크에서 펼쳐 링크를 따라 판정한다(작업량·2초를 넘으면 패턴을 좁히라고 막는다). `file -f`·`-m`, `docker debug`·`checkpoint`·`volume export`, 엔진 폴더·소켓 바인드, 래퍼 뒤의 게이트 스위치도 막는다. (2) 커밋 검사 — heredoc 수가 커밋 수와 다르면 검사 못 함, no-reply 주소의 태그에 숨긴 번호도 찾고, 해시·uuid 안의 숫자와 환경변수 참조(`process.env.X`, `${NAME}`)는 걸리지 않으며 `SECRET_KEY`·`private_key`는 걸린다. backfill 메모도 정화한다. (3) 샌드박스 — 같은 프로젝트의 sandbox 명령은 잠금(`out/.lock`)으로 하나씩 돈다. 접미사가 붙은 DB 이미지 태그(`17-alpine`)의 버전을 지킨다. (4) 커버리지 — 분기 기록이 없는 리포트는 통과하지 못한다. 다만 형식 자체에 분기 기록이 없는 Bun lcov는 줄 100%로 통과하고 결과에 `branches: "unmeasured"`를 남긴다(사용자 결정). Express·Next가 아닌 Node 서버와 서블릿은 "프레임워크를 못 읽음"으로 알린다. (5) 테스터는 `.goodboy/sandbox/data.json`을 쓸 수 있고, 리뷰 게이트도 사용자 등록부를 읽으며, 실제 데이터에 닿을 수 없는 git 명령은 커밋 검사 모듈을 불러오지 않는다. 남는 한계(의도적으로 프로그램을 짜서 빼내는 경우, MCP 파일 도구, `rsync`·`tar`로 만든 링크 등)는 계획서 §19에 적었다

</details>

<details>
<summary><b>v0.36.19</b> — 2026-11-12 · 세션 폴더 밖 저장소의 push (#42)</summary>

- 세션을 저장소 A에서 열고 옆의 저장소 B에서 작업·push하면(B가 A 안에 있지 않을 때), B에서 쓴 테스트 기록은 B의 `.claude/tests`에 남는데 push 검사는 A의 기록만 읽어서, 테스트를 몇 번 다시 돌려도 push가 막혔다(#42)
- 이제 `test-write`와 `regression`이 B에서 실행되면 기록은 지금처럼 B에 남기고, B를 표시한(`repo`) 사본을 A에도 남긴다. push 검사는 그 사본을 트리로 맞춰 본다. B를 세션에 추가한 폴더(`/add-dir`)로 쓰는 경우처럼 셸이 B에 머물면 예전처럼 B의 기록을 읽는다
- 사본은 이 세션의 편집 기록에 고친 파일이 있는 저장소에만 남긴다(편집 도구로 고쳤거나, 훅이 찾아낸 Bash 쓰기). 테스트나 임시 저장소에서 실행한 CLI가 실제 프로젝트에 기록을 남기지 않게 하기 위해서다. 편집 기록에 없는 저장소(훅이 못 본 Bash 쓰기, git이 무시하는 파일만 고친 경우 등)에는 사본이 없고, push 거부 메시지가 어느 폴더의 기록을 읽었는지 알려 준다
- 회귀 테스트가 1시간을 넘으면 테스트 기록만으로 push를 허용하는 완화는 이제 저장소별로 따진다. 한 저장소의 느린 테스트가 다른 저장소의 push를 완화하지 않는다
- Stop은 B의 사본을 A의 테스트 증거로 쓰지 않는다(Stop은 A 안의 편집만 검사한다)
- 추적되지 않은 파일 때문에 테스트한 트리가 커밋과 다른 문제는 v0.36.17(#41)의 안내(`.git/info/exclude`, worktree 기록)를 따르면 된다
</details>

<details>
<summary><b>v0.36.18</b> — 2026-11-12 · 상태 가드와 리뷰 게이트의 빈틈 (#12, #27), 가드 오탐 둘</summary>

- 상태 가드(#12): 게이트가 판단에 쓰는 세션 파일은 이제 일반 파일만, 크기 상한 안에서 읽는다. 그래서 그 자리에 폴더나 FIFO를 심어도 훅이 멈추거나 깨지지 않는다. 상한(16MB)을 넘은 기록 로그(편집 기록 등)는 빈 파일이 아니라 최근 부분으로 읽는다. 실제 세션은 그만큼 커지지 않으므로, 넘었다면 명령이 로그를 부풀린 것으로 보고 Stop을 막는다(사용자 승인 마커로 통과). Bash 명령이 처음 편집 전에 `edits.jsonl` 자리에 폴더를 만들어 두면 명령이 끝난 뒤 지운다
- 턴 번호 파일(`turn.txt`)도 상태 가드가 지킨다. Bash 명령이 값을 줄이거나, 지우거나, 크게 튀기면 되돌린다
- 스냅샷 index는 Bash 명령이 고칠 수 있는 세션 폴더 안에 있어서, 고쳐 쓰면 복원을 속일 수 있었다. 이제 키로 만든 해시(HMAC)로 봉인하고, 스냅샷을 찍었다는 메모도 스냅샷 폴더 밖에 남긴다(키와 메모는 이 사용자만 쓰는 세션 폴더 안에 두고, 링크는 따라가지 않는다). 봉인이 맞지 않거나 스냅샷 폴더가 사라졌으면 스냅샷을 믿지 않는다. 그때는 리뷰·테스트 커서와 증거 기록의 사본을 되살리지 않고, 지금 있는 것도 지워 게이트가 다시 묻게 한다(막는 쪽). 세션 시작점 같은 pin은 지우면 오히려 검사를 건너뛰게 되므로 남기고, 명령이 지운 pin은 되살린다. 모델과 훅은 같은 OS 사용자로 돌기 때문에 이것은 장벽을 높일 뿐이다
- 리뷰 게이트(#27): 리뷰가 평가한 품질 차원을 파일별로 판정한다. 이전에는 A 파일 리뷰가 평가한 차원이 B 파일 몫까지 채운 것으로 쳤다. 셸 스크립트(`.sh`, `.bash`, `.zsh`, `.ps1`)는 오류 경로와 인젝션 차원을 요구한다. 필요한 차원 계산이 실패하면 통과시키지 않고 막는다
- 비밀키·키스토어 커밋 검사(#27)는 새 기능이라 v1.0 이후로 미뤘다(사용자 결정)
- 역할 제한이 리뷰·테스트 에이전트의 `git branch -r`, `git tag -l`, `git config --get`, `git stash list`, `git worktree list` 같은 읽기를 `.git` 쓰기로 보고 막던 오탐을 고쳤다
- 결과 기록 가드가 `bun …/lib/cli.ts review-axes … lib/regression.ts`처럼 파일 인자에 `lib/regression.ts`가 들어간 명령을 테스트 기록 쓰기로 보고 막던 오탐을 고쳤다. `bun -e`나 heredoc, `--preload`로 그 모듈을 불러오는 명령은 그대로 막는다
</details>

<details>
<summary><b>v0.36.17</b> — 2026-11-11 · 로컬 전용 파일이 있는 저장소의 push (#41), 작은 수정 셋</summary>

- push 검사는 테스트한 내용(작업 트리 전체)이 push하는 커밋과 똑같아야 통과한다. 그래서 로컬 설정·IDE 파일·메모처럼 일부러 커밋하지 않는 파일을 두는 저장소는, 테스트 기록의 트리가 커밋과 늘 달라 push할 때마다 사용자 승인 마커가 필요했다(#41)
- 이제 그 커밋을 깨끗한 linked worktree(`git worktree add --detach <dir> <commit>`, 테스트 에이전트는 `.git`을 쓸 수 없으니 메인 세션이 만든다)에 꺼내 테스트하고, 프로젝트 폴더에서 `test-write --worktree <dir>`와 `regression --worktree <dir>`로 기록하면 그 커밋의 트리가 기록된다. 프로젝트 저장소의 worktree가 아니거나, 커밋되지 않은 변경·추적되지 않은 파일이 있으면(무시된 파일은 괜찮다) 거부한다. 테스트한 파일과 테스트 파일은 모두 그 worktree 안에 있어야 한다. push할 때까지 worktree를 지우지 말 것(테스트 파일이 있어야 기록이 인정된다)
- push 거부 메시지가, 테스트한 트리와 커밋이 다를 때 일부러 두는 추적되지 않은 파일을 `.git/info/exclude`에 넣거나 위의 worktree 방법을 쓰라고 안내한다
- 뮤테이션 실행을 `suites`에 적으면 일부러 실패하는 결과가 실패한 테스트로 잡혀 Stop이 막혔다(#25). `test-write`가 이름이나 명령에 `mutant`/`mutation`이 든 실패 suite를 경고하고, record-tests 스킬이 뮤테이션 실행은 수용 기준의 `mutation`에 적으라고 안내한다
- 테스트 파일이 사라져(지운 worktree 등) 증거로 세지 않은 기록은 gate log에만 남아, 다른 이유로 막힐 때에야 보였다(#36). 이제 그 기록이 이번에 바꾼 파일을 다뤘다면 Stop이 세션당 한 번 경고한다
- 상태 가드: `tree -Inode_modules`, `tree -Pfoo`, `file -mC…`처럼 인자를 붙여 쓴 읽기를 파일 쓰기(`tree -o`, `file -C`)로 잘못 보고 막던 오탐을 고쳤다
</details>

<details>
<summary><b>v0.36.16</b> — 2026-11-05 · 작은 수정 넷 (push 검사의 문서 경로, 상태 가드 오탐, test-write의 notes, `.git` 이름 폴더)</summary>

- push 검사: 테스트한 트리에 README 같은 문서만 바꾼 커밋은 새 테스트 없이 push할 수 있다. 그런데 이 경로만 테스트 파일 전체를 훑어서, 전체 테스트 기록에 들어 있는 오래된 `test.todo` 하나 때문에 그 기록을 '통과 아님'으로 보고 push를 거부했다(v0.36.15 배포 때 실제로 겪음). 이제 정확히 같은 트리일 때처럼 이번 push가 더한 줄만 본다
- 상태 가드: 세션 폴더를 읽기만 하는 명령을 상태 변경으로 막던 오탐을 고쳤다. `rtk proxy grep …`처럼 rtk를 거친 명령은 그 뒤의 실제 프로그램을 보고, `cut`·`diff`·`cmp` 등 파일을 쓰지 않는 읽기 프로그램을 더했다. 검색 패턴 안의 `inGoodboySessionDir` 같은 식별자는 더 이상 세션 폴더 이름으로 보지 않는다(`goodboy` 뒤에 `-`나 `_`가 있어야 한다). 지우기·리다이렉트 같은 변경은 rtk를 거쳐도 그대로 막고, 읽기 프로그램이라도 파일을 쓰거나 명령을 실행하는 옵션(`find -fprint`·`-rm`·`-ok`, `rg --pre`·`--hostname-bin`, `tree -o`, `file -C`·`--compile`)은 변경으로 본다. 로그 파일을 쓸 수 있는 `less`는 읽기 목록에서 뺐다(`more`도 넣지 않았다)
- `test-write`가 기록에서 `notes`를 말없이 버렸다. 이제 4000자까지 남긴다(게이트는 읽지 않는다). 문자열이 아니면 거부한다
- 이름이 `.git`인 일반 폴더(그 안에 `HEAD`가 없는 폴더) 아래에 있는 저장소는, 그 폴더를 git 폴더로 잘못 보고 위쪽을 스윕해서 간접 쓰기가 기록되지 않았다. 이제 `HEAD`가 있는 진짜 git 폴더일 때만 그 작업 트리로 옮겨 스윕한다
- 알려진 한계: 셸이 하위 저장소 안에 머문 채 상대 경로로 바깥 프로젝트 파일을 쓰면, 스윕은 하위 저장소만 읽어 그 쓰기를 놓친다(이전부터 있던 한계)
</details>

<details>
<summary><b>v0.36.15</b> — 2026-11-05 · 훅의 git 호출을 시간 안에 묶고, 확인하지 못한 Bash 쓰기를 버리지 않음 (#40)</summary>

- 추적되지 않은 하위 폴더에 git이 읽을 수 없는 `.git`(HEAD가 FIFO인 것 등)이 있으면, 바깥 저장소의 `git status`와 `git ls-files --others`가 그것을 기다리며 멈춘다. 그래서 Bash 명령(`python3 -c …` 등)이 쓴 파일을 찾는 쓰기 스윕이 아무것도 못 찾고, 그 쓰기는 편집 기록에 남지 않아 리뷰·테스트 요구 없이 지나갔다. 이 문제는 v0.36.14 이전부터 있었다
- 훅이 부르는 git은 모두 그 훅의 시간 시계 안에서만 돈다. 시간이 다 되면 git을 실행하지 않고 "응답 없음"으로 처리한다. PreToolUse에도 시계(50초)를 달아, push 검사가 훅 시간 초과로 그냥 통과되지 않고 거부된다
- Bash 명령 뒤의 쓰기 스윕이 git 응답을 받지 못하면, 그 명령을 세션 기록(`unswept.jsonl`)에 남긴다. Stop은 게이트들이 판정하기 전에 그 명령들을 다시 스윕해 찾은 파일을 편집으로 기록한다. 그래도 git이 답하지 않으면 Stop을 막는다. 막는 이유에는 해당 명령, 응답하지 않은 폴더, 문제가 되는 `.git`을 찾는 `find` 명령이 들어간다. 같은 턴의 두 번째 Stop은 보통 막지 않고 경고만 한다(그 Stop이 방금 테스트 결과를 받아들였거나 고쳐진 문서를 확인해 전체 판정으로 넘어갈 때만 한 번 더 막을 수 있다). 사용자 승인 마커로 통과시키면 그때 통과시킨 기록만 지운다. Stop이 다시 스윕하는 동안 다른 훅(백그라운드 서브에이전트의 명령 등)이 새로 남긴 기록은 지우지 않고 다음 Stop에서 확인한다
- "저장소가 아님"과 "변경을 읽지 못함"을 구분한다. git이 응답하지 않을 때뿐 아니라 곧바로 실패할 때(깨진 index, 없는 폴더를 가리키는 `.git` 파일)도 변경을 읽지 못한 것으로 본다. 저장소가 아닌 폴더에서 실행한 명령이나 저장소 수 상한에 걸린 경우는 막지 않는다. 소유자가 달라 git이 거부하는 저장소는 이전처럼 저장소가 아닌 것으로 본다. `.git/` 안에서 실행한 명령은 그 `.git`을 가진 작업 트리를 스윕한다. 작업 트리가 없다고 git이 답하는 곳(`core.bare`가 true인 저장소, bare 저장소 폴더)은 변경을 읽지 못한 것으로 본다
- 훅 시간이 다 된 뒤 git이 응답하지 않으면, commit 별칭(`git ci`)은 이슈 번호 검사를 건너뛰고 push 별칭은 push 검사를 건너뛰어 통과됐다. `/ship` 같은 배포 스킬도 HEAD 조회가 멈추면 push 검사를 건너뛰었다. 이제 모두 거부한다
- 알려진 한계: Stop에서 다시 스윕할 때는 명령 시작부터 그 Stop까지 바뀐 파일을 모두 그 명령의 쓰기로 본다. 그 사이 편집기에서 직접 고친 파일이나 나중에 빌드·테스트가 만든 파일도 편집으로 기록된다(막는 쪽으로 틀림). `git status`가 후속 훅에서 12초, Stop에서 3초를 넘게 걸리는 아주 큰 저장소에서는 간접 쓰기 뒤 Stop이 막힐 수 있다. 소유자 문제로 git이 거부하는 저장소에서 한 쓰기는 이전처럼 기록되지 않는다. 옆에 worktree를 둔 bare 저장소 폴더(`.git`이 `.bare`를 가리키는 파일)를 프로젝트로 연 경우, 거기서 실행한 간접 쓰기는 매번 Stop을 막는다(사용자 마커로 통과). Stop이 기록을 다시 읽은 직후의 아주 짧은 순간에 다른 훅이 남긴 기록은 잃을 수 있다. 여러 명령에 걸쳐 `.git`을 치워 두고(`mv .git .git-off`) 그사이 간접 쓰기를 한 뒤 되돌리면 그 쓰기는 기록되지 않는다(이전부터 있던 한계). 이름이 `.git`인 일반 폴더 아래에 있는 저장소(`<base>/.git/proj`)의 간접 쓰기도 기록되지 않는다
</details>

<details>
<summary><b>v0.36.14</b> — 2026-11-04 · 저장소 여러 개를 담은 프로젝트 폴더의 Stop 판정 수정 (#39)</summary>

- 프로젝트 폴더 자체는 git 저장소가 아니고 그 안에 저장소가 여러 개(예: `be/`, `fe/`) 있으면, Stop이 그 저장소들의 파일을 프로젝트 폴더 기준으로 판정했다. 그래서 기준 커밋을 확인하는 git 호출이 실패해 모든 테스트 기록이 "커밋 없이 빈 트리(4b825dc642cb) 기준으로만 측정"으로 거부됐고, 테스트를 다시 돌려도 끝없이 막혔다(현장 리포트). 기록의 파일 이름(`src/x.ts`)과 Stop이 보는 이름(`be/src/x.ts`)도 달랐고, 중첩 저장소에는 세션 시작점이 없었다
- 이제 세션 시작 때 프로젝트 폴더 아래의 저장소를 찾아(깊이 4단계, 폴더 2000개, 저장소 64개까지) 저장소마다 시작점을 고정한다. 세션 도중 처음 본 저장소는 그때를 시작점으로 삼는다: 이력이 있는 클론은 시작을 알 수 없으므로 사용자 승인 마커나 새 세션이 필요하고, `git init`한 빈 저장소는 빈 상태가 시작점이다
- Stop은 편집한 파일을 저장소별로 묶어 저장소마다 그 저장소의 최상위·시작점·기록으로 판정한다(바뀐 줄, 기존 테스트, 테스트 종류, 리뷰). 테스트·리뷰 기록은 저장소별 작업 트리(`trees`)를 남기고, `coverage.changed`에는 저장소마다 하나씩 목록으로 적을 수 있다. 어느 저장소에도 없는 코드 파일은 전처럼 "측정되지 않음"으로 막는다
- 중첩 저장소 안에서 `diff-coverage`를 `--base` 없이 돌리면 그 저장소의 세션 시작 커밋을 기준으로 잰다(출력의 `base_source`)
- 셸 명령이 바꾼 파일 찾기(쓰기 스윕)도 저장소마다 돌고, 세션이 이미 아는 저장소를 폴더 탐색보다 먼저 본다
- git이 답하지 않는 `.git`(FIFO로 만든 HEAD, 느린 디스크, 깨진 저장소)으로 훅을 시간 초과시켜 아무 출력 없이 통과시키는 경로를 막았다. 저장소인지 확인하는 git 호출은 한 번에 2초, 한 훅에서 합쳐 4초까지다. Stop·SessionStart·PostToolUse·PostToolUseFailure·SubagentStop 훅마다 시간 시계가 있어 훅 제한 시간 전에 판정을 끝낸다. 확인하지 못한 저장소의 변경은 막고, 막는 이유에 답하지 않은 `.git`들을 적는다
- 프로젝트 폴더가 저장소인 경우의 판정은 그대로다
- 그 밖에: macOS에서 git 실행 파일 찾기를 작업 폴더가 바뀔 때마다 다시 하지 않는다(저장소가 많을 때 훅 시간이 크게 준다)
- 알려진 한계: 세션 도중 저장소 64개 뒤에 새로 만든 저장소는 쓰기 스윕에서 빠질 수 있다. 프로젝트 안의 심볼릭 링크 경로로 편집한 파일은 실제 경로로 편집할 때까지 막힌다
</details>

<details>
<summary><b>v0.36.13</b> — 2026-11-03 · Bash 경로의 `..`를 OS 방식으로 판정 (#31)</summary>

- Bash 명령의 쓰기 대상(리다이렉트, `cp`·`mv`·`rm`·`tar -C`·`curl -o` 등)을 경로 글자만 접어서 판정했기 때문에, `링크/../파일`처럼 심볼릭 링크 뒤에 `..`가 오면 셸이 실제로 쓰는 파일과 다른 파일로 판정됐다. 이제 OS가 여는 방식대로(링크를 먼저 따라간 뒤 상위로) 판정한다. 그래서 프로젝트 밖 경로처럼 보여도 링크를 거쳐 프로젝트 안에 쓰는 명령은 프로젝트 쓰기로 잡히고, 역할 제한도 실제 대상 파일 기준으로 판정한다
- `..`가 든 경로를 실제 경로 철자(macOS `/private/var`)로 기록하던 것을 작업 폴더의 철자(`/var`)로 되돌린다. 별칭 경로에서 `sub/../f`를 Bash로 읽으면 프로젝트 밖 파일로 보고 읽기 기록에서 빠지던 문제도 함께 고쳐졌다
- 편집 도구(Read·Edit·Write)의 경로는 Claude Code가 hook에 넘기기 전에 이미 `..`를 접는다는 것을 실측했다(2.1.316). 그래서 편집 도구 쪽 판정은 바꾸지 않았다
- 그 밖에: 기준 커밋의 파일 내용을 읽는 git 호출 세 번이 시간 한도 5초 하나를 나눠 쓴다(전에는 호출마다 5초). `package.json` 버전만 바뀌었는지 볼 때 숫자 리터럴을 쓰인 그대로 비교한다(double 정밀도를 넘는 숫자 변경을 놓치지 않음). 느린 환경에서 가끔 실패하던 테스트 두 곳의 시간 한도를 늘렸다
</details>

<details>
<summary><b>v0.36.12</b> — 2026-11-02 · 저장소 여러 개를 담은 프로젝트 폴더의 push 검사 수정 (#39)</summary>

- 프로젝트 폴더 자체는 git 저장소가 아니고 그 안에 저장소가 여러 개(예: 백엔드와 프런트엔드) 있으면, test-write가 프로젝트 폴더에서만 작업 트리를 구해서 테스트 기록의 트리가 항상 비어 있었다. push 검사는 push하는 저장소의 트리와 대조하므로 테스트를 다시 돌려도 통과할 수 없었고, 사용자의 1회 승인으로만 넘어갈 수 있었다(현장 리포트)
- 이제 test-write가 테스트한 파일이 속한 저장소마다 작업 트리를 따로 기록하고(`trees`, 에이전트가 아니라 CLI가 git에서 구함), push 검사는 그중 push하는 내용과 같은 트리가 있으면 통과시킨다. 기존 `tree`의 뜻은 그대로다
- `cli.ts regression`도 셸이 프로젝트 안의 저장소(중첩 저장소 포함)에 있으면 그 저장소에서 돈다. 셸이 프로젝트 저장소의 하위 폴더에 있으면 전처럼 프로젝트 최상위에서 돌고, 어느 저장소에도 없으면 "push할 저장소 안으로 cd 하라"고 알려 준다
- 테스트한 파일이 프로젝트 안의 어느 저장소에도 없거나 git이 트리를 구하지 못해 하나도 기록하지 못하면 test-write가 경고한다
- 한 번에 기록하는 저장소는 8개까지다. 그보다 많으면 test-write가 기록하지 못한 저장소 후보를 경고한다
</details>

<details>
<summary><b>v0.36.11</b> — 2026-11-02 · 체크아웃 후 high 지적이 다시 열리던 문제 수정 (#38)</summary>

- 리뷰 게이트는 high 지적을 "지적된 파일(또는 그 리뷰가 본 파일)이 바뀐 뒤, 그 지적을 낸 축의 리뷰가 다시 봤을 때" 해소로 본다. 이 "바뀐 뒤"를 파일 수정 시각(mtime)으로 판단해서, `git checkout` + fast-forward 병합처럼 같은 내용으로 파일을 다시 쓰는 작업만으로 재리뷰가 이미 푼 high가 다시 열렸다(v0.36.10 릴리스 중 실측)
- 이제 리뷰 기록에 남는 작업 트리(`tree`, review-write가 기록)로 내용을 비교한다. 리뷰 당시와 내용이 같으면 수정 시각과 상관없이 바뀌지 않은 것이고, 재리뷰는 그 파일의 지금 내용을 본 리뷰만 인정한다. 트리로 판단할 수 없는 경우(기록에 트리가 없음, 무시된 파일, 읽기 실패·한도 초과)에만 전처럼 시각으로 판단한다
- high 차단 문구가 "지금 내용으로 다시 리뷰"해야 함을 알려 준다
</details>

<details>
<summary><b>v0.36.10</b> — 2026-11-02 · 리뷰 게이트 재차단 수정, 중첩 worktree 지원 (#35)</summary>

- 리뷰 게이트는 리뷰가 통과해야만 기준점이 움직여서, 한 번 막히면 아무것도 바꾸지 않은 이후 턴(질문 답변 등)도 같은 이유로 계속 막았다. 이제 이번 턴에 바뀐 파일이 없으면 한 줄 안내만 남기고, 파일을 바꾸는 다음 턴에 남은 항목 전체로 다시 확인한다. 시작점을 알 수 없는 체크아웃의 차단(#33)은 그대로다
- 프로젝트 안(예: `.worktrees/`)에 세션 도중 만든 git worktree는 바깥 체크아웃의 시작점으로 판정돼 막혔다(#35). 이제 그 worktree는 처음 본 시점을 시작점으로 하는 독립 체크아웃이고, 테스트·리뷰 기록도 그 안의 `.claude/`에 남는다
- 대신 한 체크아웃으로 `cd`해서 다른 체크아웃의 검증 안 된 편집을 남겨 두는 일이 없도록, Stop마다 같은 프로젝트의 다른 체크아웃을 확인한다. 이번 턴에 파일이 바뀌었으면 "그 안으로 가서 마무리하라"고 막고, 아니면 한 줄로 알린다. 역할 제한과 스킬 규칙도 worktree 안에서 메인 체크아웃 파일을 프로젝트 밖으로 보지 않는다
- worktree 판정은 git이 남기는 파일(`.git`과 되돌아가는 `gitdir` 경로)만 읽고 git을 호출하지 않으며, 편집 범위와 프로젝트 판정이 같은 규칙을 쓴다
</details>

<details>
<summary><b>v0.36.9</b> — 2026-10-30 · push 검사 오차단과 커버리지 보고서 파싱 수정</summary>

- push 검사는 테스트 기록의 테스트 파일에서 항상 참인 패턴(`test.todo`, `test.skip` 등)을 파일 전체에서 찾았다. 그래서 원격에 이미 있던, 문서화된 `test.todo` 하나 때문에 그 파일을 나열한 기록이 모두 인정되지 않았다. 반면 Stop 게이트는 그 파일을 기록에 넣으라고 요구해 둘이 충돌했다(v0.36.8 배포 중 실측)
- 이제 push 검사도 이번 push가 추가한 줄만 본다. 기준은 push할 커밋의 이력이 원격 추적 ref와 만나는 커밋 하나다(git이 정하며, 모델이 적는 값이 아니다). 기준이 없거나 둘 이상이면(새 저장소, 원격 정보 없음) 전처럼 파일 전체를 본다
- JaCoCo XML에서 코드가 없는 파일(인터페이스)은 `<sourcefile name="…"/>`로 닫히는데, 파서가 이를 다음 파일과 합쳐 바뀐 줄 커버리지에서 클래스가 빠졌다(#25). Cobertura의 `<class …/>`도 같은 방식으로 고쳤다
</details>

<details>
<summary><b>v0.36.8</b> — 2026-10-30 · 테스트 게이트 오탐 수정 (#32, #34, #36, #37)</summary>

- 원인: 테스트 게이트는 마지막으로 통과한 지점 이후의 편집 전체를 보고, 그 지점은 게이트가 모두 통과해야만 앞으로 간다. 풀 수 없는 항목이 하나만 있어도(끝난 dev-cycle의 UI 기준, 이름만 보고 요구한 통합 테스트, git이 되돌린 파일) 앞 턴의 편집이 계속 남아 코드를 바꾸지 않은 턴(질문 답변, 읽기만 한 턴)도 매번 같은 내용으로 막혔다
- 이번 턴에 코드 변경이 없으면 테스트 게이트는 막지 않고 한 줄로 알린다. 앞서 바뀐 코드는 검증되지 않은 채 남고, 다음에 코드를 바꾸는 턴과 push 전 검사가 다시 확인한다
- dev-cycle의 UI·프로토타입 수용 기준은 사이클이 완료(`완료`/`done`)가 아니고 이 세션이 그 사이클의 문서(`docs/CYCLE.md`나 그 버전 폴더)를 고쳤을 때만 요구한다. 그 밖에는 세션당 한 번 알린다. 요구사항 행과 정책 기준은 전과 같다
- Bash 명령이 파일을 시작 때와 같은 내용으로 되돌리면(`git stash pop`, `rebase --autostash`) 편집으로 기록하지 않는다(명령 직전에 변경된 파일의 내용 해시를 남겨 비교, 500개·1MB까지). `.idea/`와 `*.iml`은 테스트 기록이 필요 없다
- Java·Kotlin·Scala·Groovy 파일은 경로에 `server`·`database` 같은 단어가 있어도 IO import나 호출(java.net, java.sql, Spring web/jdbc, MyBatis, `new ProcessBuilder` 등)이 없으면 통합 테스트를 요구하지 않는다. 읽을 수 없는 파일은 전처럼 요구한다
</details>

<details>
<summary><b>v0.36.7</b> — 2026-10-27 · 연결된 worktree 오판 수정 (#33)</summary>

- 원인: 세션 시작 기준(시작 HEAD)을 하나만 저장했고, 같은 저장소의 다른 worktree는 그 커밋을 객체 저장소에 갖고 있어서 그대로 이어받았다. 세션 도중 만든 worktree에서는 게이트가 그 worktree의 작업 트리를 첫 체크아웃의 시작 커밋과 비교했다. 그래서 첫 체크아웃에만 있는 테스트가 "삭제됨"으로 나오고, worktree에만 있는 테스트를 실제로 지워도 놓쳤으며, 시작 커밋의 내용을 그대로 복사한 편집이 테스트·리뷰 없이 통과했다. 바뀐 줄 커버리지는 worktree의 HEAD를 기준으로 거부하거나 세션이 쓰지 않은 줄을 셌다. worktree에서 세션을 이어받으면(resume) 저장된 기준을 덮어썼고, 수용 기준(criteria)도 첫 체크아웃 것 하나뿐이라 worktree의 정책 기준이 조용히 사라졌다
- 세션 처음 시작할 때(`SessionStart`) 모든 ref 끝점과 이미 있는 모든 worktree의 HEAD(분리된 HEAD 포함)의 전체 커밋 id를 얼려 두고(`start-tips.json`), 이미 있는 worktree마다 시작 기준을 따로 고정한다(`start-pin-<키>.json`). 키는 정규 경로와 git 디렉터리 정체성(경로·inode·생성 시각)이다. 같은 경로에 체크아웃을 다시 만들어도(worktree를 지우고 다시 추가, `.git` 복사·교체) 기준은 옮겨지지 않는다(아래). 일부만 읽혔거나 잘렸거나 실패하면 스냅샷을 쓰지 않는다(부분 스냅샷을 완전한 것으로 쓰지 않음). 세션 이어받기는 기준도 스냅샷도 바꾸지 않는다. 기준은 임시 파일을 하드 링크로 걸어 한 번만 쓰므로 훅이 동시에 돌아도 서로 덮어쓰지 않는다
- 세션 도중 처음 보이는 worktree는 어떤 훅이든 처음 마주칠 때(PostToolUse, 모든 Stop의 시작) 고정한다. HEAD가 얼린 끝점들에서 닿으면 HEAD가 시작이고, 새 커밋이 있고 시작 이전 경계가 정확히 하나면 그 경계가 시작이다. 경계가 여럿(두 줄기를 합친 경우), 관계 없는 이력, 이력이 있는 다른 저장소, 스냅샷 없음, git 오류는 "알 수 없음"이다. 커밋 시각은 보지 않고, 부모만 바꿔 만든 커밋도 그 부모에 있는 정직한 worktree와 같은 상태에 닿을 뿐이므로 이 규칙은 커밋 출처를 인증하는 것이 아니라 조상 관계로 범위를 정하는 것이다. 처음 본 시점에 이미 시작과 달라진 파일은 편집 기록이 없어도 세션의 변경으로 기록한다. 세 목록을 따로 모아 합친다(인덱스 대 시작, 작업 트리 대 인덱스, 추적되지 않는 파일). 그래서 스테이지한 편집을 작업 트리에서 되돌려도 지워지지 않고, 시작을 알 수 없는 체크아웃도 HEAD 기준으로 같은 기록을 남긴다. 20,000개를 넘거나 git이 실패하거나 이력이 있는 저장소에서 HEAD가 없으면 목록이 불완전하므로, 그 체크아웃에서는 검증을 수락할 수 없다. 완전한 Stop은 편집 기록과 상관없이 모두 막히고 사용자의 1회용 Stop 승인 마커로만 통과한다. `stop_hook_active` Stop은 아무것도 수락하지 않고, "세션의 시작 지점을 확인하지 못해 이 턴은 검증 없이 끝났다"는 경고(systemMessage)와 게이트 로그를 남기고 턴을 끝낸다. 대기 중인 편집·의무·커서는 그대로 남아 다음 완전한 Stop이 다시 막는다("턴을 끝낼 수 없다"가 아니라 "검증을 수락할 수 없다"이다). 일시적인 git 오류와 훅 마감 시간 초과는 고정하지 않는다
- 빈 트리 시작은 커밋이 하나도 없는 체크아웃에만 준다. 세션이 시작한 저장소에서는 얼린 끝점 집합(분리된 worktree HEAD 포함)이 비어 있고 지금 HEAD도 풀리지 않을 때만이며(ref를 모두 지우고 분리된 HEAD에 이력이 남은 경우는 빈 트리가 아니다), 다른 저장소에서는 객체 저장소에 커밋 객체가 하나도 없을 때만이다(실패는 알 수 없음). 체크아웃이 무엇인지는 `.git`을 읽어 알고, 읽지 못하면(`.git` 심볼릭 링크 등) git에게 묻는다. git이 `.git`이 없는 경로에서 "not a git repository"라고 답해야만 저장소가 아니다(빈 시작, 고정하지 않음). 시간 초과·손상·권한 오류·git과 파일의 불일치는 알 수 없음이다
- 시작을 알 수 없는 체크아웃에서는 테스트 게이트와 리뷰 게이트가 모두 막고 이유를 알린다. 막는 글은 그 체크아웃에서 새 세션을 시작하거나 사용자의 기존 1회용 Stop 승인 마커를 안내하고("blocked 결과를 기록하라"는 일반 안내는 싣지 않는다), 연속으로 막힌 횟수를 세어 마커 안내가 뜨게 한다. 알 수 없는 시작은 다른 체크아웃의 기준을 빌리지 않고, 빈 트리로 대신하지 않으며, 면제를 주지 않는다. 일시적인 git 오류는 고정하지 않고 다음에 다시 묻는다. SessionStart가 돌았다는 흔적(`start-tips.json` 또는 시작 기준 파일)이 있는데 `coverage-pin.json`이 없거나 읽을 수 없으면 알 수 없음이고, 이어받기도 이를 다시 만들지 않는다. 그런 흔적이 전혀 없는 세션(SessionStart가 한 번도 돌지 않은 경우)은 예전처럼 기준 비교를 건너뛴다(훅이 돌지 않은 채 기록을 직접 만드는 기존 테스트 고정 데이터를 지키기 위한 것이며, 훅이 끝난 뒤에도 사는 쓰기 프로세스는 어떤 기준 파일이든 위조할 수 있으므로 부재만으로 닫아도 그 부류는 막히지 않는다)
- 수용 기준: 첫 체크아웃은 `criteria-pin.json`·`criteria-seen.json`을 그대로 쓰고, 다른 체크아웃은 `criteria-pin-<키>.json`·`criteria-seen-<키>.json`을 따로 쓴다. 시작 때 있던 worktree는 그때의 작업 트리 문서에서, 나중에 생긴 worktree는 시작 커밋의 문서(`docs/CYCLE.md`, 버전의 `REQUIREMENTS.md`, `.goodboy/policy.md`)에서 기준을 읽는다(그 사이 고친 문서가 아니라). 읽지 못하거나 알 수 없는 기준은 정책 기준을 버리지 않고 막는다. 시작 단계도 체크아웃마다 따로다. 면제(`coverage-exempt`)는 첫 체크아웃 것만 쓰고, 처음 고정한 값에서 얼린다. 이어받기·압축은 면제를 줄이기만 하고(현재 정책 파일과의 교집합) 늘리지 않는다. 첫 체크아웃의 정체성(git 디렉터리)도 `coverage-pin.json`에 함께 저장한다. 정체성이 바뀐 경로(저장소를 다시 만듦)의 기준은 앞으로든 뒤로든 새 HEAD로 옮기지 않는다(아래 연속성 규칙). 이때 수용 기준 고정(`criteria-pin.json`·`criteria-seen.json`)과 대기 중인 의무는 그대로 남고, 면제는 주지 않는다
- 연속성 규칙: 세션이 고정한 경로에서 git 디렉터리가 바뀌면(`cp -a .git`·삭제·복사, worktree를 지우고 다시 추가) 새 HEAD를 읽지 않는다. 세션 중 커밋이 시작을 대신하게 하거나(앞으로), `git reset`으로 시작을 옛 커밋으로 옮기는(뒤로) 우회를 막기 위해서다. 같은 정규 git 공용 디렉터리(스냅샷의 것)에 있고 원래 시작 커밋을 읽을 수 있으면 원래 시작이 그대로 유지되어 그 기준으로 판정하고, 새 체크아웃의 커밋이 원래 시작과 달라진 파일(`diff --name-only <시작> HEAD`)은 세션의 변경으로 기록한다(목록을 만들지 못하면 불완전로 고정하지 않고 다시 묻고, 20,000개를 넘으면 불완전로 고정). 인덱스·작업 트리·추적되지 않는 파일은 기록하지 않는다. 세션 전에 사용자가 하던 작업(WIP)은 세션의 변경이 아니며, 세션이 쓴 것은 편집 기록에 있다. 그래서 정직한 `.git` 복사는 오차단되지 않는다. 그렇지 않으면(다른 저장소, 시작 커밋 없음, 스냅샷 없음, 등록 불일치) 시작을 알 수 없고 불완전하다. 이전 규칙("같은 경로에 다시 만든 저장소는 새 체크아웃")은 이 규칙으로 대체되었다
- 고정한 경로에서 git이 없는 것(`.git`을 옮기거나 지움)은 빈 시작이 아니라 알 수 없음·불완전이다. 등록이 없어지거나 깨져도(스냅샷에 있는데 고정 파일이 없음) 빈 시작을 주지 않는다. 고정한 적 없는 일반 폴더만 전처럼 빈 시작이다
- 다른 저장소를 지나가기만 하는 훅(예: 작업하지 않은 중첩 저장소에서 `ls`)은 그 저장소를 고정하거나 그 안의 이미 변경된 파일을 세션의 편집으로 기록하지 않는다. 첫 체크아웃과 cwd의 체크아웃의 공용 git 디렉터리를 파일에서 읽어 서로 다름이 증명되고 세션이 그 안에서 기록한 편집이 아직 없을 때만 건너뛰며(세션이 프로젝트 안에 새로 만든 저장소나 편집을 기록하는 훅 호출은 처음 보기를 그대로 한다. 파일 도구로 쓰면 편집한 파일의 폴더도 살피므로, 셸이 프로젝트 폴더에 있어도 절대 경로로 중첩 저장소에 쓴 그 훅이 처음 본다), 읽을 수 없는 메타데이터(`.git` 심볼릭 링크, 읽을 수 없는 `commondir`)는 증거가 아니므로 처음 보기를 진행한다. 그 저장소를 판정하는 Stop은 전처럼 시작을 정하고 알 수 없음이면 막는다
- "not a git repository" 판정은 `LC_ALL=C`·`LANGUAGE` 해제로 git을 돌린다(번역된 메시지를 읽지 않도록). 종료 코드 128만으로는 증거가 아니다. 불완전 시작 게이트(`incompleteStartProblem`)는 예외가 나면 막는다(`startProblem`처럼)
- 이전 버전(v0.36.6 이하)에서 시작한 세션은 기존 기준을 자기 체크아웃에만 쓰고, 이어받기에서 스냅샷을 새로 만들지 않으며, 다른 체크아웃은 시작을 알 수 없다
- 프로젝트 폴더 안에 `.claude/worktrees` 밖으로 세션 도중 만든 worktree는 전처럼 그 자체가 프로젝트로 취급되지 않는다. 대신 거기서 편집이 있고 그 worktree의 시작이 이 체크아웃의 시작과 다르면(또는 알 수 없으면), 조용히 이 체크아웃의 시작을 쓰지 않고 두 시작을 알리며 막는다
- 결정과 다르게 한 곳: 독립 끝점만 추리는 `merge-base --independent`는 쓰지 않았다(최적화일 뿐이라 전체 끝점 목록을 `rev-list`에 넘긴다). 시작·테스트·리뷰 커서는 원래부터 프로젝트 폴더마다 하나라 코드를 바꾸지 않았고 테스트로 고정했다
- 동작 변경(0.36.6 대비): 세션 도중 만들거나 복제한 이력 있는 다른 저장소는 0.36.6에서는 빈 트리와 비교되어 테스트를 요구했지만, 이제 시작을 알 수 없어 테스트·리뷰 게이트가 막는다. 풀려면 그 체크아웃에서 새 세션을 시작하거나 사용자의 1회용 Stop 승인 마커를 쓴다. 알려진 한계: 알 수 없는 체크아웃에서 처음 보기 전에 한 커밋은 작업 트리가 깨끗하면 어느 목록에도 없다. 아주 큰 저장소에서 처음 보기는 훅 마감 안에 끝나지 않아 알 수 없음·불완전으로 남는다(그 체크아웃의 완전한 Stop이 모두 막힘; 새 세션이나 사용자 마커로 푼다). 이번 릴리스에 넣지 않은 발견: `.goodboy/policy.md`가 FIFO이면 Stop 훅이 20초 넘게 멈춘다(0.36.6에서도 같은, 기존 문제)
- 비용: SessionStart의 시작 기준 git 호출은 한 번의 훅 마감 시간(약 8초, 호출마다 남은 시간·최대 5초) 안에서 돌고, 마감을 넘기면 스냅샷을 만들지 않는다. `git worktree list`는 한 번만 돌려 worktree 기록과 스냅샷이 나눠 쓴다. PostToolUse는 이미 고정된 체크아웃과 첫 체크아웃을 파일만으로 알아보므로 git을 호출하지 않는다. 0.36.6 대비 git 호출 수(같은 기록용 git, 이번 변경 후 다시 잰 값): SessionStart 4→5, 한 체크아웃의 일반 Stop 19→19, 첫 체크아웃의 PostToolUse 0→0, 고정된 worktree의 이후 PostToolUse 0→0, 새 체크아웃에서 처음 PostToolUse 0→8(체크아웃당 한 번), worktree의 Stop 9/6→8/5(`.claude/worktrees` 아래/밖). 세 훅의 마감 시간은 `lib/start-pins.ts` 한 곳(`START_PIN_BUDGET_MS`)에 있다
- 기존 테스트는 하나만 바꿨다: `tests/i1-changed-lines.test.ts`의 "이어받기가 면제를 현재 정책으로 새로 읽는다"는 단언이 이제 "이어받기는 면제를 줄이기만 한다"로 바뀌었다. 새 테스트는 `tests/i33-worktree-start.test.ts`
- 더 늦게 다룰 것: 사용자 결정 대기 상태(#32)는 v0.36.8로 옮긴다(v0.36.7이 #33에 쓰였다). 한 체크아웃 안에서 브랜치를 바꾼 뒤의 비교 기준(R1)은 얼린 끝점과 경계 규칙을 다시 쓸 수 있다
</details>

<details>
<summary><b>v0.36.6</b> — 2026-10-27 · 게이트 비용과 오차단 수정 (1부: git 비용, 2부: 게이트 판단)</summary>

1부 — 비용 (판단은 그대로)

- 훅이 git을 직접 부르던 14곳을 공용 실행기 하나(`lib/git-run.ts`)로 모았다. 모든 호출에 치환 ref 무시, 그래프트 없음, fsmonitor 없음, 서명 검사 없음, 전송 제한, 지연 가져오기 없음이 붙고, 필터를 실행할 수 있는 명령은 저장소 설정의 필터 드라이버를 비운 채 돈다(필터 목록을 못 읽으면 그 명령은 돌리지 않는다). Stop 한 번 안에서는 바뀔 수 없는 답(전체 id로 읽는 객체, 저장소 최상위, 필터 목록, 한 번 풀어 둔 HEAD)만 재사용한다
- macOS에서 `/usr/bin/git`은 호출마다 `xcode-select`에 실제 바이너리를 묻는 껍데기라 호출당 약 22~39ms가 든다(실제 바이너리는 약 6ms, `xcrun --find git`은 프로세스당 한 번 약 15ms). PATH의 첫 `git`이 정확히 `/usr/bin/git`일 때만 `xcrun --find git`을 한 번 돌려 얻은 실제 경로를 직접 실행한다. 이상하면 예전처럼 `git`을 쓴다
- 측정(2026-10-27, 한 대의 머신): `tests/i36-git-cost.test.ts`의 혼합 Stop 고정 데이터(수정한 소스 2개, 수정한 테스트·문서, git 무시된 빌드 복사본, 지금의 `test-write`·`review-write`가 저장하는 형태의 테스트·리뷰 기록)를 매번 새 임시 저장소에 만들어, 같은 훅을 v0.36.5(커밋 1ad8e58을 `git archive`로 푼 것)와 이 트리에서 돌렸다. git 호출 수는 `Bun.spawnSync` 가로채기와 PATH 앞의 기록용 `git` 두 방법으로 세어 서로 같았다. 모든 규칙을 켠 Stop은 28회에서 22회(바이트까지 같은 반복 호출 10 → 2), 테스트 스위트의 규칙 설정(테스트가 쓰는 값)에서는 24회에서 19회(반복 9 → 2). 새 임시 저장소의 첫 Stop 시간은 중앙값 843ms(825~1168)에서 345ms(321~399)로(양쪽 8번씩 번갈아). 줄어든 시간의 대부분은 호출 수가 아니라 껍데기 비용이다. 이전에 적었던 "28 → 18회"는 커밋·트리 없는 기록으로 잰 값이라 철회한다(그 기록은 이제 12회에서 "확인할 수 없음"으로 일찍 끝난다)
- 빌드 복사본 판정(`buildCopies`)은 크기가 같은 소스만 읽고, 읽는 바이트·보관 바이트·후보·소스 수에 상한을 두며, 시간 예산 하나를 모든 단계가 나눠 쓴다. 인수 기준 확인(`check-ignore`)은 경로 전체를 한 번에 묻는다
- 필터 목록은 호출자가 넘긴 `-C`, `--git-dir`, `--work-tree`, `-c filter.*`와 함께 읽어, 호출자가 직접 정의한 필터도 비운다. 비교하는 명령(`diff`, `show`, `log`, `blame`, `grep` 등)에는 실행기가 `--no-ext-diff --no-textconv`(`blame`·`grep`은 `--no-textconv`만)를 붙여, 저장소 설정의 외부 diff·textconv 프로그램이 훅 안에서 돌지 않는다
- 결정과 다르게 한 곳 세 군데: `commit-issue`는 사용자의 `git commit -C <ref>`처럼 치환 ref를 따른다, `push-test`의 작업 트리 해시(`add`)는 커밋이 저장할 트리와 같도록 clean 필터를 유지한다, `review-scope`의 `diff`에 `--no-ext-diff --no-textconv`를 붙였다

2부 — 게이트 판단

- 기록의 유효성을 내용으로 판단한다(R4). 트리가 있는 테스트·리뷰 기록은 파일의 현재 내용과 종류(권한 포함)가 그 트리의 것과 같을 때만 그 파일에 대한 증거다. `git checkout`은 편집 기록 없이 파일을 바꾸므로 "마지막 편집보다 나중에 만든 기록"이라는 시간 규칙은 더 이상 트리가 있는 기록에 쓰지 않는다. 읽을 수 없거나 잘못된 트리, 읽기 한도(트리 30개, 2초)를 넘은 경우도 시간으로 대신하지 않고 "확인할 수 없음"으로 본다. `tree` 항목이 아예 없는 옛 기록은 체크아웃이 바뀌지 않았다고 보일 때만(기록의 커밋이 HEAD이거나 그 조상) 시간을 쓴다. HEAD가 풀리지 않는 저장소(커밋 없음, `git checkout --orphan`)도 믿지 않는다. `tree: null`은 작업 트리 해시가 실패한 기록(읽을 수 없는 파일 등)이라 내용을 가리키지 못하므로 git 저장소에서는 항상 "확인할 수 없음"이고 시간으로 판단하지 않는다(메시지가 원인을 밝힌다). 트리 30개 한도는 파일마다 최신 기록부터 번갈아 쓰므로 오래된 기록이 많은 파일이 다른 파일의 최신 기록을 밀어내지 않는다. 메시지는 "테스트가 돌지 않음", "기록이 다른 내용을 테스트함", "확인할 수 없음"을 구분한다
- 기록의 `test_files`가 현재 작업 트리에 없으면 통과 기록이라도 증거로 세지 않고(R3), 어떤 기록이 어느 경로 때문에 빠졌는지 알린다. 남는 기록이 없으면 그 파일은 그대로 검증되지 않은 것이다. 실패·차단 기록은 남긴다
- 바뀐 줄 커버리지(R2): 시간으로 고른 기록만이 아니라 다른 검사를 모두 통과한 내용 일치 기록 전부를 본다. 세션 시작 HEAD가 아닌 기준 커밋은 그 파일의 항목(모드·블롭, 또는 둘 다 없음)이 시작 시점과 같을 때만 그 파일에 인정한다. 조상이라는 사실만으로는 인정하지 않고, 거부한 기준과 파일을 알린다
- 브랜치 안내: HEAD가 세션 시작 브랜치에서 갈라져 파일이 병합 기준 시점의 내용과 같아서만 의무가 된 경우, 차단 메시지에 그 사실과 "이 브랜치에서 시작한 새 세션에서는 세지 않는다"는 안내를 덧붙인다. 차단은 그대로다
- 테스트 실행이 만든 `coverage/lcov.info`(와 `coverage/.lcov.info.<조각>.tmp`)는 레이어 1에서 테스트 대상이 아니다. 저장소 최상위 경로만, 현재 추적되지 않고 시작 HEAD에도 없으며, 링크 없는 일반 파일이고 실행 권한·shebang이 없고, 크기·줄 수 제한 안에서 끝까지 올바른 LCOV 형식일 때만이다. 테스트 이름·경로·함수 이름·체크섬 값은 도구가 실제로 쓰는 문자만 허용해, LCOV로 완전하면서 동시에 스크립트로도 실행되는 파일은 만들 수 없다(허용 밖이면 그냥 테스트가 필요한 파일로 남는다). 잘리거나 위조된 보고서는 그대로 테스트가 필요하다. 리뷰 대상에는 남는다
- 빌드 복사본의 `onSkipped`가 판단하지 못한 후보를 정확히 한 번, 원인(후보 수 상한, 바이트 상한, 시간 예산, git 오류)별로 센다. 유니코드 NFC/NFD 경로는 git의 표기를 바꾸지 않고, 파일 시스템이 같은 파일이라고 확인할 때만 같은 경로로 맞춘다(Linux에서는 합치지 않는다)
- 이전 검토의 낮음 항목도 정리했다: 주석·문서 문구, `recordBase`·`isEnvName` 외부 노출 제거, `relIn` 중복 제거, `buildCopies` 분할, i32 테스트의 빌드 복사본 예산 단언을 주입한 시계로 교체(진짜로 멈춘 git 프로세스를 다루는 테스트의 실시간 한도는 넉넉한 여유로 남겼다)
- 더 늦게 다룰 것: 브랜치를 따라가는 비교 기준(R1), 사용자 승인 대기 상태(v0.36.8), 다른 도구 산출물 레지스트리, Stop 훅 시간 초과가 "검증 미완료"를 조용한 통과로 만들지 않게 하기
</details>

<details>
<summary><b>v0.36.5</b> — 2026-10-26 · 테스트 게이트 수정 (#32)</summary>

- 기록(테스트·리뷰)에 상대 경로로 적힌 파일을 Stop이 모델의 `cd`를 따라가는 프로세스 위치로 해석하던 문제를 고쳤다. 하위 폴더에서 Stop이 돌면 기록이 이름을 댄 파일이 "테스트되지 않은 변경 파일"로 나왔다. 이제 프로젝트 폴더 기준으로 해석하고, `test-write`·`review-write`는 절대 경로로 저장한다. 프로젝트 루트에서 쓴 이전 기록은 그대로 읽힌다. 하위 폴더에서 그 폴더 기준 상대 경로로 쓴 이전 기록은 이 방식으로는 찾지 못한다
- `target/`·`build/` 아래의 git 무시된 복사본(빨강/초록 확인 때 `cp`로 만든 것)이 테스트된 추적 소스와 바이트가 같으면 레이어 1 테스트 대상에서 뺀다(리뷰 대상에는 남는다). 복사본이 추적되지 않고 링크가 없으며, 무시 규칙이 세션 시작 커밋에 추적된 채 바뀌지 않은 저장소의 `.gitignore`에서 나왔고(`!` 규칙, 전역 `core.excludesFile`, `.git/info/exclude`, 새로 만들거나 고친 `.gitignore`는 제외), 소스가 세션의 변경 집합에 있고 `.env` 파일이 아닐 때만이다. git 확인은 후보 전체를 한 번에 묶어 실행하고(후보 수 상한 200개, 전체 시간 예산 3초), 상한·예산을 넘은 후보는 레이어 1 대상에 그대로 남기며 게이트 기록에 경고를 남긴다. 무시 규칙 확인은 `core.excludesFile`을 비운 채 돌려, 상대 경로로 설정한 파일이 판정하지 못한다. 매 Stop마다 다시 판단하고 게이트 기록에 복사본 -> 소스 쌍을 남긴다
- `docs/versions/<버전>/` 아래에 둔 브라우저 테스트처럼 제품 스크립트를 실제로 실행하는 테스트도, 그 수용 기준 항목에 유효한 red·green과 실존하는 제품 파일에 대한 뮤테이션 기록(`detected: true`, `mutation.file`)이 있으면 제품 증거로 인정한다. `detected`는 다른 UIUX·PT 기준과 마찬가지로 테스트 에이전트가 적은 값이며 게이트가 다시 돌려 확인하지는 않는다. 아니면 거부 메시지가 두 가지 해결책(테스트를 폴더 밖으로 옮기기, 그 항목에 제품 파일의 뮤테이션 기록 주기)을 알려 준다
- 사용자 결정을 기다리는 동안 같은 사유로 매 턴 막는 문제(`await-decision`)는 이번에 넣지 않았다. 모델이 스스로 Stop을 통과시키는 방식이라 보안 검토에서 높음으로 평가되어, 사용자가 직접 승인하는 방식으로 다음 버전(v0.36.8)에 다시 설계한다
</details>

<details>
<summary><b>v0.36.4</b> — 2026-10-26 · 테스트 게이트 수정 (#30, #29)</summary>

- `.gitignore`, `.mailmap`, `.editorconfig`, `LICENSE`/`COPYING`/`NOTICE`/`AUTHORS`, `.github/ISSUE_TEMPLATE/**`, PR 템플릿, `.github/FUNDING.yml`, 빈 `.gitkeep`/`.keep` 같은 저장소 관리 파일을 Stop 테스트 게이트가 "테스트 기록이 필요한 코드"로 보고 막던 문제를 고쳤다. 이 파일들은 테스트 기록을 요구하지 않는다
- 최상위 `package.json`과 `.claude-plugin/plugin.json`은 세션 시작 커밋의 내용과 비교해 최상위 `version` 문자열만 다르면(들여쓰기 같은 서식 차이는 무시, 키 순서는 비교) 테스트 기록을 요구하지 않는다. 그 밖의 변경, 중복 키, JSON 파싱 실패, 시작 시점 내용을 알 수 없는 경우는 이전처럼 테스트가 필요하다
- 심볼릭 링크는 가리키는 대상으로, 하드 링크 파일은 코드로 판단한다. 비어 있지 않은 `.gitkeep`과 삭제된 `.gitkeep`도 테스트가 필요하다. `.gitattributes`, `.npmignore`, CI 워크플로, 린터·`tsconfig.json` 같은 도구 설정은 이전처럼 테스트가 필요하다(#27)
- 테스트 이름이 붙었지만 실제 경로가 저장소 밖인 파일(밖을 가리키는 심볼릭 링크 등)을 테스트 파일로 믿던 문제도 고쳤다. 이제 일반 파일처럼 테스트가 필요하다. 가리키는 곳이 없는 테스트 이름 링크도 믿지 않는다
- 링크 뒤 `..` 경로로 테스트 판정을 피하던 문제 수정 (#29): `tests/self/../src/a.ts`처럼 심볼릭 링크 디렉터리 뒤에 `..`가 오면 경로를 먼저 정리해 실제와 다른 파일로 기록되던 것을, 운영체제가 여는 실제 경로로 기록하도록 고쳤다. 읽기 기록, 편집 기록, 읽기 전 편집 확인이 같은 경로를 쓴다
- 삭제된 파일은 이름이 같아도 예외가 없고(삭제된 `.gitignore`도 테스트 기록 필요), 버전 외 비교는 키 순서까지 본다(`exports` 조건 순서 변경은 테스트 필요). 세션 시작 시점의 `package.json`이 심볼릭 링크이거나 서브모듈이면 비교 기준이 없는 것으로 본다
</details>

<details>
<summary><b>v0.36.3</b> — 2026-10-26 · 테스트 게이트 수정 (#28)</summary>

- 프로젝트 맨 위의 `testkit/`(회귀 검증 샌드박스)와 그 실행 결과 폴더 `.testkit-run/`의 파일을 Stop 테스트 게이트가 "테스트 없는 변경 파일"로 막던 문제를 고쳤다. 이 파일들은 `tests/`처럼 테스트의 수단이라 레이어 1 테스트·바뀐 줄 커버리지·테스트 유형 요구에서 빠진다. 리뷰는 그대로 받는다
- `testkit/testkit.config.json`이 일반 파일로 있을 때만 적용된다. 설정 파일이 없는 `testkit/` 폴더(제품 코드 이름이 testkit인 경우), `src/testkit/`, 심볼릭 링크로 밖을 가리키는 파일, 하드 링크 파일은 이전처럼 코드로 본다
</details>

<details>
<summary><b>v0.36.2</b> — 2026-10-22 · 리뷰 게이트 수정 (#26)</summary>

- 세션 중에 편집했다가 세션 시작 커밋 내용으로 되돌린 파일을 Stop 리뷰 게이트가 여전히 리뷰하라고 막던 문제를 고쳤다(테스트 게이트는 v0.36.1에서 고쳤다). 문서 규칙도 그런 파일 때문에 문서 갱신을 요구하지 않는다
- 리뷰 기록도 편집 시각뿐 아니라 내용으로 판단한다: `review-write`가 리뷰한 작업 트리를 기록에 남기고, 리뷰 뒤에 고쳤다가 리뷰한 내용으로 되돌린 파일은 다시 리뷰하지 않아도 된다
</details>

<details>
<summary><b>v0.36.1</b> — 2026-10-22 · 테스트 게이트 수정 (#23)</summary>

- 여러 커밋과 브랜치를 오간 긴 세션에서, 이미 커밋·배포하고 전체 회귀까지 통과한 코드를 Stop 테스트 게이트가 규칙마다 하나씩 다시 요구하던 문제를 고쳤다
- 세션 중에 편집했어도 지금 내용이 세션 시작 커밋과 같은 파일(되돌린 편집, 브랜치 전환으로 돌아온 파일)은 테스트를 요구하지 않는다
- 테스트 기록은 편집 시각뿐 아니라 내용으로도 판단한다: 기록이 테스트한 트리에 그 파일의 지금 내용이 있으면 유효하다. 이전 기록의 red-green 증거도 그대로 쓰인다
- 막을 때 남은 빈틈을 규칙별로 한 번에 모두 알린다(이전에는 첫 번째 규칙만 알려서 고칠 때마다 다음 규칙이 나왔다)
- 가짜 테스트 패턴(skip·todo 등)은 이 세션에서 추가한 줄만 검사한다. 원래 있던 `test.todo`가 든 파일을 기존 테스트 규칙이 요구할 때 어떤 기록도 통과할 수 없던 모순을 없앴다
- 테스트가 하위 프로세스로 실행하는 파일(훅·CLI 진입점)은 커버리지 도구가 보지 못한다. 기록의 `coverage.subprocess`에 파일과 테스트를 적으면, 기록이 통과했고 통과한 통합·e2e 스위트가 있으며 그 테스트가 기록에 들어 있고 테스트 본문이 그 파일을 가리키며 프로세스를 띄우는 경우에 파일 단위로 인정하고 따로 알린다(어느 스위트가 그 테스트를 돌렸는지는 확인하지 않는다)
</details>

<details>
<summary><b>v0.36.0</b> — 2026-10-22 · 기존 코드 테스트 보강 (트랙 L) + 현장 리포트 수정</summary>

- `/backfill-tests`: 테스트가 부족한 기존 프로젝트에 지금 상태에서 테스트를 채운다. 사용자가 실행할 때만 동작하고 새 게이트는 없다
- 조사(`test-survey`, `--all`이면 등록된 프로젝트까지, `--dir`이면 그 폴더)는 읽기만 한다: 스택, 종류별 테스트 도구와 테스트 수, 테스트가 없는 코드(경계 → 화면 → 그 외)
- 없는 테스트 도구는 목록을 보여 주고 승인받은 것만 설치하고, 도구마다 테스트 하나로 동작을 확인한다. 테스트 실행기 설정 파일은 테스트가 필요 없고, Gradle Kotlin 빌드 스크립트는 바뀐 줄 실행 검사에서 빠진다
- 테스트는 현재 동작을 기대값으로 삼는다. 버그로 보이는 동작은 고치지 않고 `suspect`로 보고한다. 대상은 테스트가 통과한 기록과 대상을 망가뜨렸을 때 실패한 기록이 있어야 `done`이 된다. 진행 상태는 `.goodboy/test-backfill.json`
- Java·Kotlin 테스트 파일(테스트 소스 폴더 안)을 테스트 카탈로그와 기존 테스트 규칙(I5)이 인식한다
- 테스트 게이트가 꺼졌다는 안내에 `/goodboy:backfill-tests`를 함께 알린다
- 실사용 시험(Spring Boot 프로젝트 복사본, 약 18분·$4.30): 컨트롤러 5개에 테스트 176개를 쓰고 의심 동작 4건을 찾았다. 전체 라인 커버리지는 9.5%에서 38.1%가 됐다
- 시험에서 찾은 문제를 고쳤다: 경로를 알 수 없는 `git -C`에서 읽기 명령까지 막던 커밋 이슈 규칙, `chmod +x`의 `+x`를 경로로 읽던 역할 제한, 메인 세션에 smoke 테스트 기록을 맡기던 도구 구성 스킬
- 현장 리포트 수정:
  - (#20, #22) dev-cycle 검증 단계(6단계) 전에는 테스트되지 않은 UI 수용 기준을 "대기"로 보여 주기만 하고 막지 않는다. 진행 중인 요구사항은 그대로 막고, 세션 시작 때의 단계를 고정해서 중간에 단계를 되돌려도 풀리지 않는다
  - (#21) `.claude/worktrees` 밖에 만든 worktree도, 세션을 시작할 때 이미 있던 같은 저장소의 worktree면 그 자체를 프로젝트로 본다(세션 중에 새로 만든 worktree로는 검사 범위를 좁힐 수 없다)
  - (#21) 에이전트 호출 상한(요청당 8개)을 퓨즈로 바꿨다(요청당 30개, 세션당 150개). 폭주는 같은 에이전트에 거의 같은 지시를 반복하는 것으로 판단한다
  - (#21) `.goodboy/hosts`에 `호스트:포트`를 쓸 수 있다. 같은 호스트의 다른 DB를 구분하며, production이 allow보다 우선한다
  - 이 저장소에서 세션을 시작하면 아직 답하지 않은 현장 리포트 이슈 수도 알려 준다

</details>

<details>
<summary><b>v0.35.0</b> — 2026-10-21 · 업데이트 점검 (트랙 K) + 릴리스 전 수정</summary>

- K1 (#10): Claude Code CLI 업데이트 뒤 사용자가 직접 실행하는 `/cli-update-check` 스킬. 새 훅 등록이나 게이트 면제는 없다. 상태와 보고서는 `~/.claude/goodboy/checkups/`에 남고, 보고서는 정해진 CLI(`checkup-write`)로만 쓴다
- 점검 내용: 지난 점검 이후 CLI 변경 이력을 사용 중인 식별자(훅 이벤트·필드·키·플래그·환경변수)와 대조, 설정된 구성요소와 실제로 로드된 구성요소 비교(`claude plugin validate`, 디버그 로그, `/skill-doctor`, `claude doctor`), 모델 호출 없는 훅 스모크 테스트(goodboy 훅과 사용자가 `smoke.json`에 정의한 훅)
- 서브에이전트 정의도 점검: 고정된 모델 ID, 아무것도 가리키지 않는 `tools:`, CLI가 무시하는 frontmatter 키, 이름 중복·가림, 위임 정책 위반을 정적으로 검사
- 보고서는 지난 점검 이후 새로 생긴 문제(업데이트 회귀 후보)와 원래 있던 문제, 해결된 문제를 나눈다
- 통합 세션(실제 설정으로 도는 Haiku 세션 하나로 훅 실행·서브에이전트 호출·깊이 제한을 보고, 고정 모델마다 그 모델로 짧은 요청 두 번)은 비용 견적을 사용자가 승인한 뒤에만 돈다
- 다른 프로젝트는 사용자가 고른 것만 등록해 점검한다
- 유료 실행과 사용자 설정 수정은 모두 사용자 승인 뒤에만 한다
- 이후 단계(K2 조용한 감지, K3 모델 업데이트 점검, K4 goodboy 자체 평가)는 제안 상태이고 일정은 없다
- 릴리스 전 수정: 4차 실사용 검증에서 나온 I9·I10(v0.33.0 항목 참고)과, Codex 리뷰에서 나온 문제(`git push --repo`의 원격을 놓치던 push 확인, textconv 설정에서 틀어지던 바뀐 줄 번호, FIFO 지식 파일에서 멈추던 훅 등)

</details>

<details>
<summary><b>v0.34.0</b> — 2026-10-21 (v0.35.0과 함께 배포) · 현장 리포트 (트랙 J)</summary>

- J1 (#8): 다른 프로젝트에서 goodboy를 쓰다 겪은 문제를 정해진 양식으로 남기는 `/report-goodboy` 스킬과 로컬 inbox(`~/.claude/goodboy/inbox/`). 버전·게이트 판정 횟수·재시도 횟수 같은 세션 증거는 goodboy가 직접 붙인다(`cli.ts report-evidence`, `report-write`)
- 공개 요약은 경로·이메일·IP·다른 호스트·패키지명·비밀값과 이 컴퓨터·저장소의 이름(저장소 디렉터리, 리모트 소유자·이름, git 사용자, 로그인·호스트명)이 들어 있으면 거부되고, 사용자 확인을 거쳐서만 GitHub 이슈(`[field-report]`)로 올린다
- J2 (#9): goodboy 저장소에서 세션을 시작하면 inbox에 정리하지 않은 리포트가 있을 때 한 줄 알림(`GOODBOY_INBOX_NOTICE=off`로 끔). 저장소 전용 `/triage-reports` 스킬은 리포트와 `field-report` 이슈를 현재 코드로 재검증하고 계획·이슈에 배치를 제안한 뒤, 사용자 승인 후에만 계획을 고치고 공개 요약으로 이슈를 올린다. 정리한 리포트는 `cli.ts report-done`으로 `inbox/done/`에 옮긴다. 다른 사용자를 위한 GitHub 이슈 양식(공개 경고 포함)
- J3 (#11): goodboy 기록에 마찰 신호가 보이면 Stop에서 세션당 한 번 `/report-goodboy`를 권한다(차단하지 않음, 모델에는 전달하지 않음). 신호는 훅 오류(이제 게이트 로그에 남음), 정상 대기가 아닌 판단 불가 통과, Stop 게이트의 3회 연속 차단, 문서만 바꾼 변경의 검증 예산 초과(리뷰 10분 초과 또는 테스트 실행), Stop 승인 마커로 게이트를 넘김, 세션 중 `GOODBOY_*` 스위치 끄기다. goodboy 저장소에서는 기본으로 꺼져 있고, `GOODBOY_FRICTION_NOTICE=off|on`으로 끄고 켠다

</details>

<details>
<summary><b>v0.33.0</b> — 2026-10-17 (v0.35.0과 함께 배포) · 테스트 자동화 (트랙 I)</summary>

- I0 (#1): "테스트 100% 자동화"를 게이트로 강제하는 네 가지 보장으로 정의 — 바뀐 줄이 테스트에서 실행됨, 수용 기준마다 테스트, 변경에 필요한 테스트 유형, push 전 전체 회귀
- I1 (#2): 바뀐 코드 줄은 모두 통과한 테스트 실행에서 돌아야 한다. diff 커버리지가 경고에서 층1 Stop 규칙으로 바뀜 (`GOODBOY_DIFF_COVERAGE=on|warn|off`, 기본 on)
- 커버리지 예외는 사용자가 정한 `decide: human` 정책 항목의 `coverage-exempt:` 글롭뿐이며, 모델이 예외를 추가하는 편집은 막힌다
- I1b (#7): 바뀐 파일이 모두 문서이면 리뷰 1회(최대 10분), 테스트 실행 없이 끝나도록 검증 범위를 제한. 문서 작업에 몇 시간씩 테스트·리뷰가 돌던 현장 리포트 대응
- 열린 결정은 첫 편집 전에 질문 하나로 묶어 묻는다
- I2 (#3): `REQUIREMENTS.md`의 진행 중이거나 구현된 요구사항(`REQ-<순위>`)과, `test:` 줄이 새로 생기거나 바뀐 정책 항목(`POL-<id>`)에도 테스트가 있어야 한다
- 세션 시작 때 기준을 고정하고 한 번 요구한 기준은 기억하므로, 문서를 고쳐도 기준이 빠지지 않는다
- 제품 기준(`PT-*`·`UIUX-*`·`REQ-*`)은 문서나 dev-cycle 산출물로 채울 수 없다
- I3a (#4): 문서·정적 미리보기·코드를 하나의 분류기로 판정한다. 그동안 규칙마다 문서 판정이 달라 `docs/` 아래의 코드와 프로토타입은 테스트 없이 지나갔다. 이제 `docs/` 아래 코드도 테스트 대상이고, 정적 미리보기(`docs/versions/<버전>/preview/`의 HTML·CSS, 또는 사용자가 정책에 적은 `static-preview:` 글롭)는 스크립트·이벤트 핸들러·외부 리소스가 없을 때만 테스트를 면제받는다
- I3b (#4): 변경 종류별 테스트 유형. 경계 코드(파일·네트워크·DB·프로세스 IO, 서버·CLI 경로)는 통합 또는 E2E, UI 코드는 UI 또는 E2E 스위트가 있어야 한다. 오탐 예외는 사용자만 `test-type-exempt:` 글롭으로 정한다 (`GOODBOY_TEST_TYPES=on|warn|off`, 기본 on)
- I4 (#5): push 전 전체 회귀. goodboy가 프로젝트의 전체 테스트 명령을 직접 돌려 기록(`cli.ts regression`)하고, push 검사는 보내는 트리와 정확히 같은 트리의 통과 기록을 요구한다. 1시간이 넘는 스위트는 그 트리의 층1 통과 결과로 확인 (`GOODBOY_PUSH_REGRESSION=on|warn|off`, 기본 on)
- I5 (#6): 바뀐 코드를 불러오는 기존 테스트가 함께 돌아야 하고, 기존 테스트의 검사가 줄거나 지워지면(이름 변경 포함) 리뷰 finding이 필요하다 (`GOODBOY_EXISTING_TESTS=on|warn|off`, 기본 on)
- I6 (#13): 첫 실사용 검증(Java 프로젝트 복사본)에서 나온 문제 수정. 정책 파일이 없어도 작업을 먼저 하고 끝난 뒤 만들지 묻는다. 테스트한 트리 위에 문서만 바꾼 커밋은 새 테스트 결과 없이 push된다. push 거부 메시지가 기록이 인정되지 않은 이유와 사용자 승인 마커 경로를 알려 준다. 결과 JSON 읽기 거부 메시지가 Read·`cat`·`jq`를 쓰라고 알려 준다. goodboy가 쓰는 `.goodboy/` 파일은 테스트한 트리 비교에서 빠진다. 절대 경로로 적은 로컬 DB 소켓에 붙는 `psql`은 외부 접속으로 보지 않는다
- I7 (#14): 두 번째 실사용 검증에서 나온 문제 수정. Gradle·Maven 프로젝트(`build.gradle`·`pom.xml`·`src/test`)에서도 층1 테스트 게이트가 켜지고, push 전 전체 회귀가 `./gradlew test`·`./mvnw test`를 돌린다. goodboy 자신의 디렉터리에서 다른 프로젝트의 결과를 기록하려 하면 거부한다. 백그라운드 에이전트가 실행 중일 때 Stop은 그 에이전트의 명령을 정리한 뒤 그 시점부터 다시 지켜보고, 에이전트가 끝나면(SubagentStop) 닫는다. 그래서 나중에 끝난 명령은 Stop 이후의 변경만 편집으로 기록하고(전에는 최근 5분 안에 바뀐 파일을 모두 기록해 끝난 리뷰가 무효가 됐다), Stop 이후에 만든 승인 마커도 지운다
- I8 (#15): 세 번째 실사용 검증에서 나온 문제 수정. 실행 코드가 없는 Java 인터페이스·애너테이션 타입(MyBatis 매퍼 등)은 바뀐 줄 커버리지를 요구하지 않는다. 한 명령 안에서 push 앞에 커밋을 바꿀 수 있는 명령(`git commit`, `npm version`, 스크립트 등)이 있으면, push는 명령 실행 전에 검사하므로 나눠서 실행하라고 알려 준다
- I9 (#17): 네 번째 실사용 검증(릴리스 전, 트랙 J·K 포함)에서 나온 문제 수정. 인용 검증이 모델의 `cd`를 따라 바뀐 작업 경로가 아니라 저장소 루트 기준으로 경로를 확인한다(하위 디렉터리에서 맞게 고친 인용을 "없는 파일"로 판정하던 문제). 현재 디렉터리 기준으로만 있는 상대 경로도 인정한다
- I10: 훅이 프로젝트 기록·편집 범위·상태·승인 마커를 `CLAUDE_PROJECT_DIR`(세션을 시작한 프로젝트) 기준으로 읽는다. 모델이 하위 폴더로 `cd`한 뒤 턴을 끝내면 그 폴더 밖의 변경을 놓쳐 테스트·리뷰 없이 통과하던 문제 수정. Bash 명령의 상대 경로는 계속 셸의 현재 디렉터리 기준이다

</details>

<details>
<summary><b>v0.32.0</b> — 2026-10-16 (v0.35.0과 함께 배포) · 프로젝트 지식 (트랙 H)</summary>

- 프로젝트 모드 (H1): 그 디렉터리의 CLAUDE.md에 `goodboy: non-project` 줄이 있을 때만 비프로젝트. 비프로젝트에서는 테스트 게이트가 꺼지고 리뷰 게이트와 안전 규칙은 유지된다. 표시는 사용자만 할 수 있고 세션 시작 때 고정된다
- 프로젝트 지식 파일 (H2): `.goodboy/policy.md`(항목마다 `decide: ai|human`)와 문서 지도 `.goodboy/docs.json`, 생성·갱신용 `keep-project-knowledge` 스킬
- 읽기 게이트 (H2): 필수 파일을 끝까지 읽기 전에는 다른 도구를 막는다 (`GOODBOY_POLICY_GATE=off`)
- 결정 권한 (H3): 모든 점검은 ai(근거가 있으면 묻지 않고 통과) 아니면 human(작업을 멈추고 사용자에게 한 번 질문). `cli.ts decisions`로 목록 확인
- 문서 규칙 (H4): 문서 지도에 연결된 문서가 다루는 파일이 바뀌었는데 문서가 그대로면 Stop에서 막는다 (`GOODBOY_DOCS_GATE=off`)
- `cli.ts test-catalog`로 `.goodboy/test-catalog.md`(기능 → 테스트 유형) 생성, CLAUDE.md가 없으면 `/init` 안내, 300줄을 넘으면 경고 (H4)
- 전역 CLAUDE.md가 없어도 핵심 규칙이 훅으로 전달된다 (H5)
- 측정한 전체 테스트 시간이 10분을 넘으면 테스트 티어(커밋 때 / push 전 / 릴리스 때)를 조언 (H6)
- 가벼운 검증 (H7): diff가 200줄 이하이거나 축이 하나면 리뷰 1회로 모든 축을 보고, 리뷰 뒤 바뀐 파일은 델타 리뷰. 새 전체 라운드는 high가 나왔을 때만
- 이 버전에 계획됐지만 아직 안 된 것: B(비용 절감) 나머지, C(측정), F5(한/영 토큰 측정), F8(남은 훅 메시지 영어화)

</details>

<details>
<summary><b>v0.31.0</b> — 2026-10-15 (v0.35.0과 함께 배포) · 규칙·역할·도구로 재편 (트랙 G)</summary>

- 게이트는 근거가 있어야 통과하는 규칙이 됐다. 횟수·사유 기반 escape를 없애고 사용자의 1회용 마커만 통과시킨다(두 번째 차단부터 한국어 안내). 컨텍스트 compact는 차단 대신 안내
- push 테스트 확인: `git push`, MR/PR 생성, 샌드박스가 아닌 호스트 배포, `/ship`·`/land-and-deploy`는 넘기는 트리를 테스트한 통과 결과가 있어야 한다. 판단할 수 없는 push는 막는다
- 커밋 이슈 규칙: 모든 `git commit` 메시지에 이슈 번호(Jira 키 또는 `#123`)가 필요하다 (`.goodboy/commit-issue`, `GOODBOY_COMMIT_ISSUE=off`)
- 승인 마커는 사용자만 만들 수 있고, 테스트·리뷰 결과는 해당 역할 에이전트만 기록한다. 외부 호스트 구분은 `.goodboy/hosts`로
- 모든 Bash 판정이 공유하는 셸 해석기: 중첩 셸, `eval`, `xargs`, 명령 치환, heredoc까지 읽고, 너무 큰 명령은 훅 타임아웃으로 통과시키지 않고 막는다
- 24개 역할 에이전트(research-*, build-*, review-*, test-*)와 23개 도구 스킬. review-changes는 `review-all`, test-changes는 `test-unit`으로 이름이 바뀜(옛 이름도 인식)
- 테스트 결과에 유형(unit/integration/ui/e2e)·소요 시간·선택적 커버리지를 기록. Codex 2차 의견은 선택 (`GOODBOY_CODEX`, 기본 off)
- 워크플로 스킬 7종을 짧게 정리하고 각자 effort를 지정. 이름 변경: `/debug` → `/diagnose-failure`, `/refactor` → `/refactor-code`, `/migrate` → `/prepare-migration`
- `/prepare-migration`은 로컬 dry run(적용 → 롤백 → 적용)까지만 하고, 실제 적용·롤백 명령은 사용자에게 넘긴다

</details>

<details>
<summary><b>v0.30.0</b> — 2026-10-13 · 안정화 A단계 + dev-cycle 한/영 키 인식</summary>

- CI: ubuntu와 macOS에서 `bun test`와 typecheck 실행
- 게이트 상태(재시도 카운터, 리뷰·테스트 커서, 승인 마커, 검증 실패)를 세션별로 분리. 같은 저장소의 동시 세션이 서로의 게이트를 풀거나 막던 문제 해결
- 위험 키워드는 단어 경계로 매칭(`prod`가 `product`에 걸리지 않음), 읽기 전용 Bash(`git status` 등)는 위험 게이트 통과
- 자동 검증 타임아웃은 실패가 아니라 판정 불가로 처리해 막지 않는다
- 재-Read 게이트가 PDF `pages`를 부분 읽기로 보고, 인용 검증이 `file:10-20`·`file:14,51`과 고유한 파일 이름을 인식
- Bash 쓰기 판정: `cd <dir> &&`를 반영하고, `2>/dev/null`을 `./2` 쓰기로 오인하지 않으며, `git commit -m "$(cat <<'EOF' …)"` 본문을 명령으로 읽지 않는다
- dev-cycle 문서의 한국어·영어 키를 모두 인식(`현재 버전`/`Current version` 등)하고, 수용 기준이 하나도 안 나오면 경고 (F1, F2)
- 근거 섹션 `## Rationale`(영어)을 인식하고, 설명이 붙은 라벨(`### 사실 (검증됨)`)도 읽는다. 전에는 가정-리뷰 연동이 발동하지 않았다 (F3)
- 리뷰 finding은 같은 축을 다시 리뷰해야 풀린다. 한 축의 깨끗한 리뷰가 다른 축의 high finding을 지우던 문제 수정

</details>

<details>
<summary><b>v0.29.0</b> — 2026-09-14 · 서버 안전장치 오탐 완화</summary>

- Claude 서버 안전장치가 goodboy를 쓰는 세션을 `[reasoning_extraction]`으로 막던 오탐에 대응
- 편집 전 근거 게이트 기본값을 warn으로 (`GOODBOY_REASONING_GATE=warn|deny|off`). warn에서는 막지 않고 범위당 한 번만 안내
- 명칭 변경: "추론 가시화" → "결정 근거 기록", `## 추론` → `## 근거`, `### 추론` → `### 판단` (기존 헤딩도 계속 인식)
- H2-03 Bash 검색 게이트 완화: 뒤 파이프가 `head`/`tail`/`wc`이거나 grep `-l`/`-c`/`-q`이면 허용

</details>

<details>
<summary><b>v0.28.2</b> — 2026-09-09 · 컴포넌트 상태를 수용 기준으로</summary>

- UIUX.md `## 컴포넌트` 표의 신규·변경 행이 수용 기준 `UIUX-COMP-<n>`이 된다
- 상태 칸의 빈/에러/로딩은 각각 별도 기준 `UIUX-STATE-<n>`. 빈 상태 누락이 그대로 통과하지 않는다
- 테스트 에이전트에 상황 재현 방법을 명시(데이터 0건, 503 응답, 응답 지연)
- 비슷한 제목(`## 화면별 컴포넌트 배치`)이 앞에 있으면 진짜 표를 못 읽던 결함 수정: 정확히 같은 제목을 먼저 본다

</details>

<details>
<summary><b>v0.28.1</b> — 2026-09-04 · 층1 자기 저장소 오탐 3건 수정</summary>

- 금지 패턴 검사가 문자열·주석 안의 픽스처를 실행 코드로 오인하던 문제 수정
- 문서 파일(README.md 등)에 테스트를 요구하던 문제 수정: 문서는 층1 대상에서 제외
- 리뷰·테스트 파일 정리의 경계 테스트가 시각 경쟁으로 가끔 실패하던 문제 수정

</details>

<details>
<summary><b>v0.28.0</b> — 2026-09-04 · 검증 4층 재편</summary>

- 층0 인용 검증: 답변의 `파일:줄` 인용을 매 턴 검사(파일 존재, 줄 범위, 세션에서 읽은 기록). 편집 없이 설명만 하는 턴도 검증된다
- Bash로 읽은 기록(`cat`, `sed -n`)도 추적. 전에는 Read 도구만 기록했다
- 층1 테스트 게이트: red-green 증거, 뮤테이션 프로브, 가짜 테스트 패턴 검사로 "통과했다"는 주장만으로는 인정하지 않는다
- dev-cycle 산출물(UIUX.md, prototype/index.html)에서 수용 기준을 자동으로 뽑고, 프로토타입은 구조·클래스·상태로 대조
- 층1 기본값은 `auto`: 테스트를 돌릴 수단이 있을 때만 강제
- 층2 리뷰를 refactoring/security/performance/ui/hallucination 5축 병렬로 나누고, 커버리지는 합집합으로 판정
- 라이브 검증에서 찾은 결함 12건 수정(답변 기록보다 Stop이 먼저 실행, 훅 자신의 메시지가 면제되던 문제, 굵게 쓴 인용 누락 등)
- 개발 계획 문서 `docs/improvement-plan.md` 추가(게이트 설계 원칙, 판정 신호 등급, 로드맵)

</details>

<details>
<summary><b>v0.27.9</b> — 2026-07-30 · 토큰 습관 리포트 대응</summary>

- H2-04 재페치 경고를 같은 검색어의 WebSearch 반복까지 확장
- 압축 뒤 웹 기록도 비워 거짓 "앞선 결과 참조" 경고 제거
- Read-before-edit 창을 30턴으로 맞춤 (`GOODBOY_READ_BEFORE_EDIT_WINDOW`). goodboy가 스스로 불필요한 전체 재독을 강제하던 문제
- 창 안이라도 파일이 밖에서 바뀌었으면 다시 읽게 하고, 차단 메시지에 부분 읽기 안내 추가
- 벤치마킹 문서 `docs/benchmark-moai-adk.md` 추가

</details>

<details>
<summary><b>v0.27.8</b> — 2026-07-24 · 1M 세션 오인식과 컨텍스트 % 과대계산 수정</summary>

- settings.json의 모델 별칭(`opus[1m]`)을 인식. 1M 세션이 200K로 계산돼 11%가 53%로 보이던 문제
- 긴 세션 경고(H1-01)의 토큰 임계를 한도의 25%로. 1M 세션을 일찍 "긴 세션"으로 판단하던 문제 (`GOODBOY_TOKEN_WARN`을 지정하면 그 값 우선)
- README 정정: H1-03은 권고가 아니라 실제로 compact를 강제한다
- 압축 등으로 조건이 풀리면 경고 상태를 리셋해, 컨텍스트 성장 경고가 침묵하던 문제 해결

</details>

<details>
<summary><b>v0.27.7</b> — 2026-07-21 · 추론 게이트 재시도 플러시 대기</summary>

- 차단 직후 재시도에서 섹션이 아직 안 보이면 바로 거부하지 않고 transcript 기록을 기다린다 (`GOODBOY_REASONING_FLUSH_WAIT_MS`, 기본 20초, 상한 45초, 0이면 끔)
- 기다리는 동안 섹션이 나타나면 지연 확정으로 이어져 세션 내내 경고 모드로 전환
- 첫 호출은 기다리지 않고, 끝내 안 보이면 기존 차단 그대로

</details>

<details>
<summary><b>v0.27.6</b> — 2026-07-21 · /compact 직후 재차단 방지</summary>

- `/compact` 직후 압축 전 사용량을 최신 값으로 읽어 H1-03이 다시 막던 문제: 압축 경계 이전 사용량은 버린다
- 경계 뒤 사용량이 아직 기록되지 않았으면 측정 실패로 보고 강제를 보류
- 측정할 수 없을 때 강제 카운터를 리셋해 다음 초과에서 바로 escape로 넘어가지 않게 함

</details>

<details>
<summary><b>v0.27.5</b> — 2026-07-20 · 리뷰 파일 자동 정리</summary>

- 보존 기간이 지난 `.claude/reviews/*.json`을 Stop마다 삭제 (`GOODBOY_REVIEW_RETENTION_MIN`, 기본 3일)
- 유효창보다 짧게 설정해도 아직 유효한 리뷰는 지우지 않는다. 0 이하면 끔
- README에 정리 동작과 `.gitignore` 안내 추가

</details>

<details>
<summary><b>v0.27.4</b> — 2026-07-20 · 추론 게이트 지연 확정</summary>

- 재시도에서 인식된 텍스트가 직전 차단보다 먼저 쓰였다면 기록 지연 오탐으로 보고 바로 경고 모드로 전환
- 헛 차단이 편집당 1회에서 세션당 1회로 줄어듦
- 기록이 빠른 환경의 게이트 강도는 그대로. 끄기: `GOODBOY_REASONING_LAG_CONFIRM=off`

</details>

<details>
<summary><b>v0.27.3</b> — 2026-07-20 · macOS 승인 마커 이중 승인 수정</summary>

- macOS에서 동시 삭제가 둘 다 성공해, 병렬 Bash 쓰기 두 건이 승인 마커 하나로 승인되던 문제
- 마커 소비를 원자적 이동(`renameSync`)으로 바꾸고, 차단되면 되돌려 승인을 보존
- 병렬 테스트가 연속으로 결정적으로 통과함을 확인

</details>

<details>
<summary><b>v0.27.2</b> — 2026-07-20 · 승인 마커 원자 소비</summary>

- 병렬 Bash 쓰기 두 건이 승인 마커 하나로 모두 승인되던 경쟁 조건 해소
- 마커는 정확히 한 번만 소비되고, 위험 게이트가 막으면 마커를 복원해 승인을 보존
- 병렬 단일 승인 회귀 테스트 추가

</details>

<details>
<summary><b>v0.27.1</b> — 2026-07-20 · 승인 마커 지연 소비</summary>

- 위험 게이트가 Bash 명령을 막았는데 승인 마커만 소진되던 문제 수정
- 실행되지 않은 쓰기가 편집 기록에 남던 문제 수정
- 모든 차단 게이트를 통과한 뒤에 소비·기록하도록 변경(회귀 테스트 포함)

</details>

<details>
<summary><b>v0.27.0</b> — 2026-07-20 · 실사용 마찰 대응</summary>

- 추론 게이트 지연 모드를 세션 내내 유지: 한 번 기록 지연이 확인되면 경고만 한다 (이전 동작: `GOODBOY_REASONING_LAG_STICKY=rearm`)
- 문서 파일(.md/.markdown/.mdx/.txt/.rst/.adoc) 편집은 추론 게이트에서 기본 면제 (`GOODBOY_REASONING_DOC_EXEMPT=off`로 끔)
- Bash 쓰기 게이트에 1회용 승인 마커(`.claude/.goodboy-bash-write-approved.txt`) 추가: 대량 편집의 정식 우회로이며 편집 기록은 남는다
- 차단 메시지에 대량 편집 권장 절차 안내

</details>

<details>
<summary><b>v0.26.9</b> — 2026-07-16 · 회귀 테스트 추가</summary>

- 동작 변화 없음, 테스트만 추가
- 가정을 선언했는데 가정 검증이 없는 리뷰는 수락이 보류됨을 테스트로 고정
- 가정 검증을 한 리뷰는 수락됨을 테스트로 고정

</details>

<details>
<summary><b>v0.26.8</b> — 2026-07-16 · 리뷰 수락 조건 정합화</summary>

- 가정 검증이 없는 리뷰(F1.5)나 필수 차원이 빠진 리뷰(F2)가 차단 없이 수락되던 우회 차단
- 조건이 모자라면 수락을 보류하고 다음 Stop에서 정식으로 막는다
- 수락할 때 medium/low finding을 메시지로 보여 줘 조용히 사라지지 않게 함

</details>

<details>
<summary><b>v0.26.7</b> — 2026-07-16 · 리뷰 수락 데드락 해소</summary>

- "차단 → 리뷰 → 턴 종료" 흐름에서 리뷰가 수락되지 않던 데드락: 이 경로에서도 막지 않고 수락
- high finding이 있으면 수락하지 않고 다음 Stop의 정식 판정에 맡긴다
- 리뷰 유효창 30분 → 24시간 (`GOODBOY_REVIEW_WINDOW_MIN`)

</details>

<details>
<summary><b>v0.26.6</b> — 2026-07-16 · 리뷰 finding 소실 방지</summary>

- 변경 파일 밖만 다룬 최신 리뷰의 high finding이 경고 없이 사라지던 문제 수정
- finding은 그 파일을 다룬 더 새로운 리뷰가 있을 때만 대체된다
- escape로 수락한 finding이 턴마다 다시 나타나지 않음

</details>

<details>
<summary><b>v0.26.5</b> — 2026-07-16 · 파일별 누적 리뷰 커버리지</summary>

- 부분 리뷰 두 개가 서로를 무효화하던 반복 차단 제거. 전에는 최신 리뷰 하나만 읽었다
- 바뀐 파일마다 마지막 편집 뒤의 리뷰가 있으면 통과
- 편집하지 않은 파일의 유효한 리뷰까지 무효로 만들던 문제 수정

</details>

<details>
<summary><b>v0.26.4</b> — 2026-07-16 · 추론 게이트 상태 에이전트별 분리</summary>

- 지연 모드와 escape 카운터를 메인·서브에이전트별로 따로 둔다
- 서브에이전트의 지연 모드가 메인 게이트까지 풀던 교차 간섭 제거
- 교차 에이전트 회귀 테스트 추가

</details>

<details>
<summary><b>v0.26.3</b> — 2026-07-16 · 추론 게이트 반복 차단 제거</summary>

- 기록이 늦는 환경에서 편집마다 차단 2회 + escape 1회가 반복되던 문제 수정
- escape 뒤에는 지연 모드로 전환해, 섹션이 인식될 때까지 막지 않고 경고만
- 텍스트 없는 편집 차단도 같은 카운터를 쓰고, 차단 메시지의 사실과 다른 "재시도하면 인식" 문구 삭제

</details>

<details>
<summary><b>v0.26.2</b> — 2026-07-13 · Bash 쓰기 게이트 오탐 수정</summary>

- 커밋 메시지처럼 따옴표 안에 있는 명령 단어를 쓰기 명령으로 오인하던 문제 수정
- 따옴표를 인식하는 토큰 단위 판정으로 변경
- 파이프 쓰기 명령 뒤의 리다이렉션 대상을 인자로 잘못 모으던 결함 제거

</details>

<details>
<summary><b>v0.26.1</b> — 2026-07-13 · 추론 게이트 무한 차단 + Bash 쓰기 오탐 4종</summary>

- transcript 기록이 늦는 환경에서 섹션을 써도 계속 막히던 문제: 지연을 감지하면 통과, 3회 누적이면 경고와 함께 통과
- Bash 쓰기 게이트 오탐 4종 수정: 화살표 함수, 비교 연산자, 따옴표 안 꺾쇠(이메일), heredoc 종결자
- heredoc 본문은 판정에서 빼고 따옴표 상태를 추적

</details>

<details>
<summary><b>v0.26.0</b> — 2026-07-13 · Stop 리뷰 게이트 영구 데드락 수정</summary>

- 삭제된 파일, goodboy 산출물(`.claude/reviews` 등), 프로브 파일을 리뷰 대상에서 제외 (`GOODBOY_REVIEW_IGNORE`로 추가 가능)
- 리뷰 검증 실패에도 재시도 상한과 escape를 둬 세션이 영구히 막히지 않음
- 미래 timestamp로 리뷰 게이트를 우회하던 구멍 차단
- 라벨 뒤에 이모지 등이 붙은 근거 섹션도 인식

</details>

<details>
<summary><b>v0.25.0</b> — 2026-07-10 · 편집 게이트 우회 차단</summary>

- Bash 파일 쓰기(`>`, `>>`, `tee`, `sed -i`, `dd of=`)로 모든 편집 게이트를 피하던 문제: Bash 쓰기 게이트 신설 (`GOODBOY_BASH_WRITE_GATE=deny|warn|off`, `GOODBOY_BASH_WRITE_ALLOW`)
- 서브에이전트 편집을 메인의 글로 판정해 계속 막던 문제: 서브에이전트 자신의 기록으로 판정
- 리뷰 범위를 프로젝트(cwd) 안으로 한정해, 편집을 서브에이전트에 맡겨 리뷰를 건너뛰는 우회 차단
- 프로젝트가 임시 폴더 안에 있으면 Bash 쓰기 게이트가 꺼지던 결함 수정

</details>

<details>
<summary><b>v0.24.0</b> — 2026-07-10 · 리뷰 자기참조 루프 차단</summary>

- 리뷰 서브에이전트가 만든 프로브 파일이 다시 리뷰 대상이 돼 끝없이 반복되던 문제: 리뷰 범위를 메인 편집분으로 한정
- 리뷰 에이전트는 프로브 파일을 `mktemp -d` 안에만 만들어 프로젝트에 남기지 않는다
- (개발용) 검증 레시피 `.claude/skills/verify`가 저장소에 실제로 포함되도록 `.gitignore` 수정

</details>

<details>
<summary><b>v0.23.2</b> — 2026-07-10 · Windows 지원 정합화</summary>

- Windows에서 bun이 있어도 npm으로 넘어가던 버그 수정
- Git Bash의 `bun.exe` 탐색, 플랫폼별 설치 안내(Windows는 `irm install.ps1`)
- README: 마켓플레이스 설치를 먼저 안내하고 "Windows 지원" 절 신설(Git for Windows 필수, PowerShell 도구에는 Bash 게이트 미적용)

</details>

<details>
<summary><b>v0.23.1</b> — 2026-07-10 · 추론 게이트 재시도 안내</summary>

- 같은 메시지에서 추론 출력과 편집을 함께 하면 기록 지연으로 다시 막히던 상황을 안내
- 차단 메시지에 "같은 메시지의 텍스트는 아직 인식되지 않으니, 이미 썼다면 그대로 재시도"를 명시
- 라이브 검증 레시피에 주의점 추가

</details>

<details>
<summary><b>v0.23.0</b> — 2026-07-10 · Bun 부재 가드 + 자동 설치</summary>

- Bun이 없어도 훅이 항상 실행되는 가드(`bin/goodboy-run.sh`)
- Bun이 없으면 첫 프롬프트에서 안내하고, 다시 입력하면 `~/.claude/goodboy-runtime`에 자동 설치
- 설치 전에는 PreToolUse도 막아 게이트가 무력화되지 않게 함
- 스위치: `GOODBOY_AUTO_INSTALL=off`, `GOODBOY_BUN_GUARD=off`, `GOODBOY_RUNTIME_DIR`, `GOODBOY_INSTALL_CMD`

</details>

<details>
<summary><b>v0.22.0</b> — 2026-07-09 · 라이브 검증 결함 2건 수정</summary>

- 실제 Claude Code headless 세션으로 라이브 검증을 하고 레시피를 verify 스킬로 남김
- settings.json 기본 모델의 `[1m]` 표식이 다른 모델(`--model haiku`) 세션의 판별에 섞이던 문제 수정
- 텍스트 없이 편집하는 경우 추론 게이트를 그냥 통과하던 문제: 이제 막는다

</details>

<details>
<summary><b>v0.21.0</b> — 2026-07-09 · 재-Read 게이트 보강</summary>

- 압축을 감지하면(점유율 급락, v0.37.2부터 토큰 수 급감) 읽기 기록을 리셋
- 윈도우 기본 10턴 → 30턴
- 메인이 읽은 파일을 Agent 위임 프롬프트에 넣으면 "직접 처리하거나 내용을 넘길 수 있는지" 판단을 권하는 경고(막지 않음)

</details>

<details>
<summary><b>v0.20.0</b> — 2026-07-09 · 부족한 입력은 질문하도록 유도</summary>

- 일반 자연어 프롬프트에도 "핵심 정보가 부족하면 지어내지 말고 AskUserQuestion으로 묻기" 지시를 넣는다
- 답이 없는 항목은 근거 섹션의 가정에 기록
- `GOODBOY_ASK_UNCLEAR=on|off` (기본 on)

</details>

<details>
<summary><b>v0.19.0</b> — 2026-07-09 · 모델별 컨텍스트 창 자동 판별</summary>

- Fable/Mythos 모델은 1M 창으로 확정: 표식이나 env 없이도 강제 compact가 정상 작동
- `GOODBOY_CONTEXT_LIMIT`은 확정할 수 없는 경우(표식 없는 opus/sonnet 4.6+, 모르는 모델)의 대체 수단으로 유지
- Models API 실시간 조회는 훅 환경 제약(네트워크 타임아웃, API 키 부재) 때문에 쓰지 않음

</details>

<details>
<summary><b>v0.18.0</b> — 2026-07-08 · 동봉 상태바</summary>

- 상태바(`statusline/statusline.ts`): 게이트와 같은 계산으로 컨텍스트 %를 표시하고, 한도가 확정되지 않으면 `N%?`
- 카테고리·위험도, 리뷰 대기, 검증 실패, 게이트 차단 누계 표시
- `setup-statusline` 스킬: 기존 상태바가 있으면 덮어쓰지 않고 연동 방법을 안내
- README를 실제 구현에 맞게 정리(토큰 게이트 표, env, 상태바·계측 절, 트러블슈팅)

</details>

<details>
<summary><b>v0.17.0</b> — 2026-07-08 · 인자 없는 카테고리 커맨드 차단</summary>

- `/fix-bug`처럼 인자 없이(또는 옵션만으로) 실행하면 되돌리고 필요한 입력 목록을 안내
- 내용이 있으면 판정하지 않는다: 오탐이 없는 경우만 막는다
- 의미 판정은 모델에 맡기고 키워드 매칭은 쓰지 않는다

</details>

<details>
<summary><b>v0.16.0</b> — 2026-07-08 · 경고 3종</summary>

- 컨텍스트 성장 경고: 30%부터 10%p 늘 때마다 다시 경고
- 세션 중 모델이 바뀌면 캐시 무효화를 세션당 한 번 경고 (H4-03)
- 같은 URL을 다시 WebFetch하면 경고 (H2-04)

</details>

<details>
<summary><b>v0.15.0</b> — 2026-07-08 · 출력 홍수 게이트 확장</summary>

- 대량 출력 경고(H2-02)를 세션당 1회에서 유형별 1회로
- 실행 전 큰 파일 `cat`(기본 256KB 초과)을 막는다. 파이프·리다이렉트 등은 통과
- `GOODBOY_CAT_GATE=deny|warn|off`, `GOODBOY_CAT_DENY_BYTES`

</details>

<details>
<summary><b>v0.14.0</b> — 2026-07-08 · 재-Read 게이트 에이전트별 판정</summary>

- 읽기·편집 기록에 에이전트를 표시해, 서브에이전트도 자기 기록을 기준으로 재-Read 판정
- 식별할 수 없는 서브에이전트는 계속 면제(엉뚱한 차단 방지)
- 윈도우 기본 3턴 → 10턴

</details>

<details>
<summary><b>v0.13.0</b> — 2026-07-08 · 추론 게이트 실질화 + 가정-리뷰 연동</summary>

- 제목만 있고 4분류가 모두 빈 추론 섹션은 막는다
- 추측·가정을 선언했는데 리뷰가 가정 검증을 하지 않았으면 턴 종료를 막는다
- 파싱 실패는 계속 통과(fail-open)

</details>

<details>
<summary><b>v0.12.0</b> — 2026-07-08 · 게이트 로그 + 상태 스냅샷 + 측정 실패 감지</summary>

- 게이트의 deny/warn/fail-open을 세션별 `gate-log.jsonl`에 기록
- Stop마다 `status.json` 스냅샷(컨텍스트, 카테고리·위험도, 검증 실패·리뷰 대기, 차단 누계)을 남김: 상태바의 데이터 원천
- 컨텍스트 측정이 3회 연속 실패하면 "게이트가 무력화됐을 수 있다"고 세션당 한 번 경고

</details>

<details>
<summary><b>v0.11.0</b> — 2026-07-08 · 자동 검증 실패 시 턴 종료 차단</summary>

- 편집 뒤 자동 검증이 실패하면 표시를 남기고, 남아 있는 동안 턴 종료를 막는다
- 다시 검증해 통과하면 해제
- 3회 뒤에는 통과시키고 사용자에게 알림(전용 재시도 카운터)

</details>

<details>
<summary><b>v0.10.0</b> — 2026-07-08 · 컨텍스트 한도 판별 개정</summary>

- 새 모델 패밀리(예: claude-fable-5)를 200K로 확정해 1M 세션에서 compact를 잘못 강제하던 문제 수정
- 200K가 확실한 모델(haiku, claude-2/3 세대)만 확정하고 나머지는 미확정으로 강제 보류
- `GOODBOY_CONTEXT_LIMIT`을 지정하면 정상 동작 (README 안내)

</details>

<details>
<summary><b>v0.9.0</b> — 2026-07-03 · Good Boy 리브랜드 + 배포 준비</summary>

- 이름 변경: 'Vibe Coding Framework'(vcf) → 'Good Boy'. 식별자 `goodboy`, 환경변수 `VCF_` → `GOODBOY_`, 상태 파일 `.goodboy-`
- 태그라인 "세상에 나쁜 AI는 없다 / There Are No Bad Agents"
- 배포 준비: MIT 라이선스, 저장소 주소·작성자 정보 갱신, 설치 안내 경로 일반화, 버전 표기 정렬

</details>

<details>
<summary><b>v0.8.0</b> — 2026-07-03 · Bash 재귀 검색 위임 게이트</summary>

- 메인 세션의 Bash 재귀 탐색(`grep -r`, `rg`, `ag`, `ack`, `git grep`, `find -name`)을 막고 서브에이전트 위임을 유도 (H2-03). Grep/Glob 위임 게이트를 Bash로 피하던 구멍을 막음
- 오탐 최소화: 첫 명령만 보고, 재귀 플래그·탐색 조건이 있을 때만, `--version` 제외
- 서브에이전트는 면제, `VCF_BASH_SEARCH_GATE=deny|warn|off`

</details>

<details>
<summary><b>v0.7.0</b> — 2026-07-03 · 하드닝</summary>

- 세션 상태 디렉터리 권한을 0700으로: 같은 컴퓨터의 다른 사용자에게 노출되지 않게 함
- 아주 긴 명령의 정규식 검사 시간을 제한(앞 8KB)
- compact 강제 임계값을 0–100 범위로 제한
- 날짜·해시에 섞인 `1m`을 1M 표식으로 오인하지 않음

</details>

<details>
<summary><b>v0.6.0</b> — 2026-07-03 · 1M 오탐 강제 compact 정합화</summary>

- 한도를 확정할 수 있을 때만 compact를 강제: 표식 없는 1M 지원 모델은 보류
- 강제가 보류돼도 긴 세션 절대 토큰 경고가 안전망 역할
- 재귀 가드 기록을 추가 전용 + 원자적 정리로 바꿔, 동시에 몰릴 때 가드가 약해지던 문제 해결

</details>

<details>
<summary><b>v0.5.0</b> — 2026-07-03 · 자동 검증·위험 게이트·스킬 경로 하드닝</summary>

- 자동 검증 기본값을 typecheck만으로 (`VCF_AUTOVALIDATE=typecheck|all|off`), 전체 실행 예산 45초
- 위험 게이트는 변경 도구(Edit/Write/MultiEdit/Bash)에만 적용하고 세션에 묶음: 읽기 도구까지 막던 문제 제거
- 작업 디렉터리의 스킬 경로는 `VCF_ALLOW_CWD_SKILLS`로 켤 때만: 신뢰할 수 없는 저장소가 위험도를 낮추지 못하게

</details>

<details>
<summary><b>v0.4.0</b> — 2026-07-03 · 재-Read 게이트 서브에이전트 면제 + 경로 이스케이프 차단</summary>

- 재-Read 게이트에서 서브에이전트 면제: 서브에이전트가 처음 읽는 파일까지 막던 문제
- 리뷰 결과 파일명(timestamp)을 허용 문자로만 정리
- 리뷰 디렉터리 밖으로 쓰는 경로 이스케이프를 막아 임의 `.json` 덮어쓰기 방지

</details>

<details>
<summary><b>v0.3.2</b> — 2026-07-02 · 컨텍스트 창 런타임 동적 감지</summary>

- 1M 세션에서 토큰이 200K 미만일 때 200K 기준으로 오판(150K → 75%)하던 문제 수정
- 훅 입력, transcript의 모델 필드, settings.json 순으로 `[1m]` 표식을 감지
- 대화 본문에 우연히 있는 "[1m]"은 무시하고, 모든 감지는 실패해도 통과(fail-open)

</details>

<details>
<summary><b>v0.3.1</b> — 2026-07-02 · 컨텍스트 한도 감지 오류 수정</summary>

- 1M 세션이 200K로 오판돼 점유율이 약 5배로 부풀고(31% → 152%) compact 강제가 잘못 발동하던 문제
- `VCF_CONTEXT_LIMIT`으로 한도를 직접 지정 가능
- 관측 토큰이 200K를 넘으면 창을 최소 1M으로 보정

</details>

<details>
<summary><b>v0.3.0</b> — 2026-07-02 · 자동 compact 강제 + 재귀 기준 강화</summary>

- 컨텍스트 사용률이 `VCF_COMPACT_FORCE_PCT`(기본 50%) 이상이면 턴 종료를 막고 compact를 강제
- 재시도 상한을 둬 무한 차단 방지
- 재귀 폭주 기준 강화: 같은 프롬프트 12 → 5회, 전체 호출 60 → 30회(60초 기준)

</details>

<details>
<summary><b>v0.2.0</b> — 2026-07-02 · 재귀 폭주 방어 + 토큰 낭비 방지 게이트</summary>

- Agent/Task 재귀 폭주 방어(60초 안에 전체 60회 또는 같은 프롬프트 12회면 차단)
- 컨텍스트 사용률 단계별 경고(50/70/85%, H1-03)와 긴 세션 경고(H1-01)
- 같은 파일 재-Read 차단(H2-01), Bash 대량 출력 사후 경고(H2-02)
- 요약 우선 지시 주입(H5-04)과 토큰 습관 카탈로그
- plugin.json·marketplace.json 스키마 수정

</details>

<details>
<summary><b>v0.1.0 (초기 버전)</b> — 2026-06-24 · 첫 커밋: vcf (Vibe Coding Framework)</summary>

- LLM의 약점을 훅으로 강제하는 Claude Code 플러그인으로 시작
- 탐색 도구 4종(WebSearch/WebFetch/Grep/Glob)은 서브에이전트에 위임하도록 강제 (`VCF_DISABLE_DELEGATION=1`로 해제)
- 추론 4분류 게이트, read-before-edit, 자동 검증, 위험도 게이트
- review-changes 서브에이전트 리뷰를 Stop 훅에서 강제
- 컨텍스트 50% 초과 시 `/compact` 권고

</details>

## 개발 상태

배포됨. 현재 버전은 `.claude-plugin/plugin.json` / `package.json`을 기준으로 한다
(README에 버전을 하드코딩하지 않는다 — 갱신 누락으로 실제와 어긋나기 쉬움).

버전마다 무엇이 나아졌는지는 위 [버전별 개선 이력](#버전별-개선-이력)에 정리했다.

## 라이센스

MIT — [LICENSE](LICENSE) 참고.

## 기여

이슈/PR: https://github.com/yolol312/goodboy
