# Implementation Plan: info-who-list

## Overview
원본 정보 명령 `누구`(who, command5.c:367)와 `사용자검색`(whois, command5.c:503)을 기존 `info:query`·`info:result` action 판별 계약에 `who`·`whois` action으로 더해 라이브 세션에 잇는다. 판정(가시성·배치·이름 찾기)은 서버 순수 함수 `info/whoList.ts`에, 핸들러는 새 모듈 `ws/handlers/infoWhoCommand.ts`에 두고 `infoCommand.ts`의 action 분기는 위임만 한다. 서버는 정수 코드(class·race·level·familyId)만 싣고, 클라이언트가 shared 카탈로그 `naming/characterLabels.ts`와 EUC-KR 바이트 폭 채우기·자르기(`padLegacy`·`truncLegacy`)로 원본 `printf` 열 배치를 그린다. 병렬 토픽 `info-look-target`이 같은 유니온을 늘리므로 모든 변경은 추가만 하고 새 코드는 새 모듈(`whoList.ts`·`infoWhoCommand.ts`·`describeWhoEvent.ts`·`interpretWhoCommand.ts`·`characterLabels.ts`)에 둔다. `liveWorldWiring.ts`·`infoDeps.ts`·`commandRegistryDeps.ts`는 바꾸지 않는다(`InfoHandlerDeps`가 이미 `liveRegistry`·`now`를 싣는다). `PROTOCOL_VERSION`은 develop의 현재 값(36)보다 하나 올린 37로 한다.

순서는 의존 사슬을 따른다: (1) shared 표시 표 → (2) 서버 순수 판정 → (3) 와이어 계약 + 서버 핸들러 + 버전 → (4) 클라이언트 결과 문구 → (5) 클라이언트 입력 해석 → (6) 기준 문서. 각 Story는 커밋 하나이고 그 Story의 테스트·type-check·lint로 따로 확인할 수 있다.

## Spec Reference
> Based on: `docs/topics/info-who-list/spec.md`

## 계획 결정

| ID | 결정 | 근거 |
|---|---|---|
| P1 표시 표 노출 경로 | `packages/shared/src/naming/characterLabels.ts`를 `shared/src/protocol/index.ts` 배럴에서 재노출한다. 루트 `shared`는 `export * from './protocol/index.js'`로 함께 노출된다 | 클라이언트의 값 import는 브라우저 안전한 `shared/protocol` 경로만 쓴다(루트 `shared`는 `worldLoader.ts`·`stats/tables.ts`의 `node:fs`를 끌어온다). 새 subpath를 만들면 `package.json` exports·클라이언트 `tsconfig.json`·`vite.config.ts`·`vitest.config.ts` 넷을 바꿔야 한다. 프로토콜 배럴은 이미 `normalizeChatText`·`ITEM_DELIVERIES` 같은 비스키마 값을 노출한다 |
| P2 라이브 해석 게이트 | who·whois도 기존 `resolveLiveScope`(라이브·방 해석)를 거친다. 실패하면 `error{internal}` | 스펙 §3.3 "라이브 상태를 해석하지 못하면 `error{internal}`". time과 같은 공통 경로를 써서 `createInfoHandler`의 단계 1을 바꾸지 않는다 |
| P3 사용자검색 거부 판정 | `isFoundByWhois(observerFlags, targetFlags)`가 대상 PDMINV·관찰자 PBLIND·(대상 PINVIS이고 관찰자 PDINVI 없음)을 함께 본다. 빈 target 검사는 그보다 먼저 한다 | 원본 c5:512가 인자 검사를 먼저 하고, c5:520-521의 네 조건은 같은 문구 하나로 거부해 순서가 결과에 영향이 없다. 실명 상태에서 빈 인자를 보내면 "누구를 검색하시려구요?"다 |
| P4 이름 비교 | ASCII A-Z만 소문자로 접은 뒤 완전 일치(`String.prototype.toLowerCase` 쓰지 않음) | 스펙 §3.3 "ASCII 대소문자를 무시한 완전 일치". 토크나이저 `lowercizeAscii`와 같은 범위다 |
| P5 사용자검색 이름 상한(클라이언트) | `interpretWhoCommand.ts`에 `WHOIS_TARGET_MAX = 40`을 두고 `clientCommandSchema`로 40자 수락·41자 거부를 교차 단언한다 | `CHARACTER_NAME_MAX`는 TS2308 충돌 때문에 protocol 배럴에 없다. 루트 `shared` 값 import는 P1의 `node:fs` 문제가 있다 |
| P6 바이트 자르기의 반쪽 글자 | `truncLegacy`는 폭을 넘기는 글자를 통째로 버린다(반쪽 바이트를 만들지 않는다). 뒤이은 `padLegacy`가 모자란 폭을 공백으로 채운다 | 원본 `%-4.4s`는 EUC-KR 2바이트 글자 중간을 자를 수 있다. 깨진 바이트는 웹에서 그릴 수 없고, 열 폭은 패딩으로 그대로 맞는다 |
| P7 행 조립 | 결과 한 건을 줄 배열을 `\n`으로 이은 문자열 한 행으로 만든다. 상세·압축 모두 `[머리줄, 구분선, ...행, '', 꼬리말]`, 사용자검색은 `[머리줄, 구분선, 행]`. 원본 줄 끝 공백(`]  `·`%-32s` 채움)은 지우지 않는다 | 원본은 각 행을 `\n`으로 끝내고 꼬리말을 `"\n총 …"`으로 시작해 빈 줄 하나가 생긴다(c5:486). 이벤트 한 건은 로그 한 행이다(info-commands 계획 P4) |

## Story List

### [x] Story 1: 직업·종족·칭호 표시 표를 shared 카탈로그로 옮긴다
- **Type**: tdd
- **Goal**: 원본 `class_str`·`race_str`·`lev_title`과 `title_ply`의 칭호 단계 식을 shared 순수 모듈로 옮기고 클라이언트가 `shared/protocol`에서 import할 수 있게 한다.
- **Tasks**:
  - [x] T1.1 — Decode class_str, race_str, lev_title from legacy global.c
    - `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/global.c | sed -n '60,200p'`로 `class_str`(:63, 13개)·`race_str`(:67, 10개)·`lev_title`(:172, 직업×8단계) 원문을 읽는다. 원본 파일은 읽기만 한다
  - [x] T1.2 — Write failing tests for label tables and levelTitle
    - 새 파일 `packages/shared/src/naming/characterLabels.test.ts`
    - 표 길이: `CLASS_LABELS.length === 13`, `RACE_LABELS.length === 10`, `LEVEL_TITLES`의 각 행 길이 8, 행 수는 원본 표와 같다
    - 원문 대조 표본: 직업·종족·칭호 각각 처음·끝 항목과 index 9 종족("개구리족")을 문자열 그대로 단언한다
    - 칭호 단계: `levelTitle(c, 1)`·`(c, 12)` → 0단계, `(c, 13)` → 1단계, `(c, 84)` → 6단계, `(c, 85)`·`(c, 200)` → 7단계(식 `min(7, trunc((trunc((level+3)/4)-1)/3))`)
    - 범위 밖: `classLabel(-1)`·`classLabel(13)`·`classLabel(1.5)` → `'?'`, `raceLabel(10)` → `'?'`, `levelTitle(99, 5)` → `''`
    - 이 단계에서 `pnpm --filter shared test`가 새 테스트에서 실패하는 것(RED)을 확인한다
  - [x] T1.3 — Implement characterLabels.ts with readonly tables and lookup functions
    - `CLASS_LABELS`·`RACE_LABELS`(`readonly string[]`)·`LEVEL_TITLES`(`readonly (readonly string[])[]`)를 원문 그대로, `as const` 또는 `Object.freeze`로 둔다
    - `classLabel(code)`·`raceLabel(code)`는 `Number.isInteger`와 범위 검사 뒤 표 값을, 아니면 `'?'`를 돌려준다
    - `levelTitle(classCode, level)`은 직업 행이 없으면 `''`, 있으면 위 식의 단계 칭호를 돌려준다
    - 머리 주석에 원본 위치(global.c:63·67·172, player.c:947)를 단다
  - [x] T1.4 — Re-export the label module from the protocol barrel
    - `packages/shared/src/protocol/index.ts` 끝에 `export { CLASS_LABELS, RACE_LABELS, LEVEL_TITLES, classLabel, raceLabel, levelTitle } from '../naming/characterLabels.js'`를 더한다(P1). 루트 `shared/src/index.ts`는 바꾸지 않는다
  - [x] T1.5 — Verify the oracle, port, and generated data stay unchanged
- **Completion Criteria**:
  - [x] T1.2의 새 테스트가 구현 전에 실패하는 것을 확인했다(RED)
  - [x] `pnpm --filter shared test`가 exit 0으로 통과하고 `characterLabels.test.ts`의 길이·표본·칭호 단계·범위 밖 단언을 모두 포함한다
  - [x] `pnpm --filter shared type-check`와 `pnpm --filter shared lint`가 exit 0이다
  - [x] `grep -n "characterLabels" packages/shared/src/protocol/index.ts`가 한 줄을 출력한다
  - [x] `git diff --name-only -- packages/shared/src/index.ts`가 비어 있다(루트 배럴 불변)
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world`가 비어 있다
- **Done**: 3e703b469e2b53ae875fa9b26b8c3d170a3bba17
- **Commit**: `feat(shared): 직업·종족·칭호 표시 표를 원본 그대로 옮긴다`
  ```
  원본 class_str·race_str·lev_title 표와 title_ply의 칭호 단계 식을
  naming/characterLabels.ts로 옮긴다. 범위 밖 코드는 직업·종족 '?',
  칭호 빈 문자열이다. 브라우저 클라이언트가 쓰도록 protocol 배럴에서
  재노출한다. (#202)
  ```

### [x] Story 2: 누구·사용자검색 순수 판정과 거부 원문을 더한다
- **Type**: tdd
- **Goal**: 원본 가시성 규칙(스펙 §3.2)·배치 판정·이름 찾기를 서버 순수 함수로 두고 거부 원문 셋을 `INFO_MESSAGES`에 더한다.
- **Tasks**:
  - [x] T2.1 — Write failing tests for visibility, layout, and name lookup
    - 새 파일 `packages/server/src/info/whoList.test.ts`. P-flag는 `world/hexFlags.js`의 `F_SET`으로 만든 hex 문자열을 직접 넘긴다
    - `isListedInWho`(관찰자 `{id, class, flags}`, 대상 `{id, flags}`):
      - 대상 PDMINV + 관찰자 class 10 → false, 관찰자 class `SUB_DM`(11)·`DM`(12) → true
      - 관찰자 본인이 PDMINV이고 class < SUB_DM → false(PDMINV에는 본인 예외가 없다, c5:433)
      - 대상 PINVIS + 관찰자 PDINVI 없음 + class < SUB_DM + 타인 → false; 관찰자 PDINVI 있음 → true; class ≥ SUB_DM → true; 대상이 관찰자 본인 → true
      - 대상 PHIDDN만 → true(은신은 보지 않는다)
    - `isFoundByWhois(observerFlags, targetFlags)`: 대상 PDMINV → false(관찰자 class·본인 무관), 관찰자 PBLIND → false, 대상 PINVIS + 관찰자 PDINVI 없음 → false, PDINVI 있음 → true, 대상 PHIDDN만 → true
    - `isMarkedInWho(targetFlags)`: PDMINV 또는 PINVIS → true, PHIDDN만·없음 → false
    - `whoLayout(total, long)`: `(30, false)` → `'wide'`, `(31, false)` → `'compact'`, `(31, true)` → `'wide'`, `(0, false)` → `'wide'`
    - `findWhoTarget(entries, name, nameOf)`: `'Alice'`로 `'alice'`·`'ALICE'` 찾음, 접두(`'Ali'`) 못 찾음, 같은 이름 둘이면 배열 앞쪽, 한글 이름 완전 일치, 빈 배열 → undefined
    - 이 단계에서 `pnpm --filter server test`가 새 테스트에서 실패하는 것(RED)을 확인한다
  - [x] T2.2 — Implement whoList.ts pure functions
    - 새 파일 `packages/server/src/info/whoList.ts`. `combat/constants.ts`의 `SUB_DM`, `world/hexFlags.js`의 `F_ISSET`·`PDMINV`·`PINVIS`·`PDINVI`·`PBLIND`를 쓴다
    - `findWhoTarget`은 ASCII A-Z만 소문자로 접어 비교한다(P4). 입력 배열을 바꾸지 않는다
    - 머리 주석에 원본 위치(c5:385-388·390·430-437·441-442·512-522, player.c:1291)를 단다
  - [x] T2.3 — Add whoBlind, whoisMissingTarget, whoisNotFound to INFO_MESSAGES
    - `packages/server/src/info/messages.ts` 끝에 `// ── 누구 who(command5.c:367) ──` `whoBlind: '당신은 눈이 멀어 있습니다!'`(c5:380), `// ── 사용자검색 whois(command5.c:503) ──` `whoisMissingTarget: '누구를 검색하시려구요?'`(c5:513), `whoisNotFound: '현재 이용중이 아닙니다.'`(c5:522)을 더한다. 기존 여섯 키와 원문 대조 주석은 그대로 둔다
    - 세 문구는 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command5.c | sed -n '378,523p'`로 대조한다
  - [x] T2.4 — Verify the oracle, port, and generated data stay unchanged
- **Completion Criteria**:
  - [x] T2.1의 새 테스트가 구현 전에 실패하는 것을 확인했다(RED)
  - [x] `pnpm --filter server test`가 exit 0으로 통과하고 `whoList.test.ts`가 T2.1의 다섯 함수 단언(본인 PDMINV 숨김, SUB_DM 예외, 본인 PINVIS 예외, 은신 무시, 30/31 경계, 대소문자 무시·첫 일치)을 모두 포함한다
  - [x] `INFO_MESSAGES`의 기존 여섯 키 값이 바뀌지 않았다: `git diff -U0 -- packages/server/src/info/messages.ts`에 `-`로 시작하는 문구 줄이 없다
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint`가 exit 0이다
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world`가 비어 있다
- **Done**: d517dc9c51c9a65c461edc79d8f25814ebd5d671
- **Commit**: `feat(server): 누구·사용자검색 가시성·배치·이름 찾기 판정을 더한다`
  ```
  원본 who·whois의 비대칭 가시성(누구의 운영자 예외·본인 예외, 사용자검색의
  예외 없음, 은신 무시), 거르기 전 전체 수로 정하는 2열 압축 판정, ASCII
  대소문자를 무시한 첫 일치 이름 찾기를 info/whoList.ts 순수 함수로 둔다.
  거부 원문 셋을 INFO_MESSAGES에 더한다. (#202)
  ```

### [x] Story 3: who·whois 와이어 계약과 서버 핸들러를 잇고 프로토콜 버전을 올린다
- **Type**: tdd
- **Goal**: `info:query`·`info:result`에 who·whois variant를 더하고, 서버가 라이브 레지스트리 전체를 원본 규칙으로 걸러 `info:result` 또는 `error{rule_rejected}`로 답하게 하며 `PROTOCOL_VERSION`을 올린다.
- **Tasks**:
  - [x] T3.1 — Write failing schema tests for who and whois commands and results
    - `packages/shared/src/protocol/commands.info.test.ts`·`infoEvents.test.ts`에 케이스를 더한다(기존 케이스는 바꾸지 않는다)
    - 명령: `{type:'info:query', action:'who', long:false}` 수락, `long` 누락·`target` 추가 거부(strict), `{action:'whois', target:''}` 수락, 40자 수락·41자 거부, `ordinal` 추가 거부, 두 variant 모두 `id` 선택
    - 결과: who `{layout:'wide'|'compact', players:[{name, marked, level, class, race, familyId}]}` 수락, `players: []` 수락, `level: 0`·`familyId: 0`·`layout:'other'` 거부, `familyId: null` 수락. whois `{name, gender:'male'|'female', level, class, race}` 수락, `gender:'other'`·추가 키 거부
    - `version.test.ts`·`index.test.ts`의 기대값을 37로 바꾼다
    - 이 단계에서 `pnpm --filter shared test`가 실패하는 것(RED)을 확인한다
  - [x] T3.2 — Add who and whois variants to the info:query union
    - `packages/shared/src/protocol/commands.ts`의 info `z.discriminatedUnion('action', [...])` 끝에 두 멤버를 더한다
      - `z.strictObject({ type: z.literal('info:query'), action: z.literal('who'), long: z.boolean(), id: z.string().optional() })`
      - `z.strictObject({ type: z.literal('info:query'), action: z.literal('whois'), target: z.string().max(CHARACTER_NAME_MAX), id: z.string().optional() })` — `CHARACTER_NAME_MAX`는 `./payloads.js`에서 상대 import한다
    - 기존 compare·status·time 멤버와 `infoTargetShape`는 바꾸지 않는다. 유니온 위 주석에 who·whois 한 줄을 더한다
  - [x] T3.3 — Add who and whois result schemas to infoResultEventSchema
    - `packages/shared/src/protocol/infoEvents.ts`에 `whoPlayerSchema`(strict: `name: z.string().min(1)`, `marked: z.boolean()`, `level: z.int().min(1)`, `class: z.int()`, `race: z.int()`, `familyId: z.int().min(1).nullable()`), `whoResultSchema`(`layout: z.enum(['wide','compact'])`, `players: z.array(whoPlayerSchema)`), `whoisResultSchema`(`name`, `gender: z.enum(['male','female'])`, `level`, `class`, `race`)를 더하고 판별 유니온 끝에 넣는다
    - 기존 compare·status·time 스키마와 `hpBarTierSchema`는 바꾸지 않는다
  - [x] T3.4 — Bump PROTOCOL_VERSION to the next value
    - `packages/shared/src/protocol/version.ts`를 develop의 현재 값보다 하나 올린다(지금 36 → 37). 병렬 토픽이 먼저 병합되면 develop을 병합한 뒤 그 다음 값으로 올리고 두 버전 테스트도 같이 고친다
  - [x] T3.5 — Write failing handler tests for who and whois
    - 새 파일 `packages/server/src/ws/handlers/infoCommand.who.test.ts`. `infoCommand.testutil.ts`의 `setupInfo`(`others`로 라이브 등록)와 기존 compare·status 테스트의 `../../character/flags.js` 부분 mock 관례를 따른다. testutil은 필요한 옵션만 추가한다
    - who:
      - 관찰자 PBLIND → `ruleError(INFO_MESSAGES.whoBlind)`(다른 검사보다 먼저)
      - 관찰자 + 타인 2명 → `layout:'wide'`, `players` 순서가 레지스트리 삽입 순, 각 항목의 `level`·`class`·`race`·`familyId`(`family: {id: 3}` → 3, 없음 → null)
      - 타인 PDMINV(관찰자 class < SUB_DM) → 목록에서 빠짐, 관찰자 class SUB_DM → 포함되고 `marked: true`
      - 타인 PINVIS(관찰자 PDINVI 없음) → 빠짐; 관찰자 본인 PINVIS → 본인 포함, `marked: true`
      - 타인 은신(`hidden`) → 포함, `marked: false`
      - 라이브 31명(숨은 1명 포함)·`long:false` → `layout:'compact'`, `players.length`는 30; 같은 입력 `long:true` → `'wide'`
      - `roomless: true` → `error{internal}`
    - whois:
      - `target:''` → `whoisMissingTarget`(관찰자 실명이어도 같은 문구)
      - 없는 이름 → `whoisNotFound`; 대상 PDMINV(관찰자 class DM이어도) → `whoisNotFound`; 관찰자 PBLIND → `whoisNotFound`; 대상 PINVIS + 관찰자 PDINVI 없음 → `whoisNotFound`, PDINVI 있음 → 결과
      - 대소문자 다른 ASCII 이름으로 찾음, 결과 `name`은 저장 이름, `gender` 1 → `'male'`, 2·없음 → `'female'`
    - 모든 거부는 `correlationId: 'q1'`을 반향한다(`ruleError` 헬퍼)
    - 이 단계에서 `pnpm --filter server test`가 새 테스트에서 실패하는 것(RED)을 확인한다
  - [x] T3.6 — Implement runWho and runWhois in infoWhoCommand.ts
    - 새 파일 `packages/server/src/ws/handlers/infoWhoCommand.ts`. `runWho(deps, live, now, command)`·`runWhois(deps, live, now, command)`는 `HandlerResult`를 돌려준다. 명령 타입은 `Extract<ClientCommand, {type:'info:query'; action:'who'}>`처럼 shared에서 직접 뽑는다(`infoCommand.ts`를 import하지 않아 순환을 만들지 않는다)
    - who: 관찰자 P-flag 합성 → PBLIND면 `whoBlind` → `const entries = deps.liveRegistry.list()` → `whoLayout(entries.length, command.long)` → 각 엔트리 P-flag를 같은 `now`로 합성해 `isListedInWho`로 거르고 `{name, marked: isMarkedInWho(...), level, class, race, familyId: character.family?.id ?? null}`로 만든다
    - whois: `target === ''`면 `whoisMissingTarget` → `findWhoTarget(deps.liveRegistry.list(), target, (e) => e.character.name)` → 없거나 `!isFoundByWhois(관찰자 flags, 대상 flags)`면 `whoisNotFound` → `{name, gender: character.gender === 1 ? 'male' : 'female', level, class, race}`
    - 거부는 `itemUseCommon.js`의 `ruleRejected(message, command.id)`를 쓴다
  - [x] T3.7 — Delegate who and whois from the infoCommand action switch
    - `packages/server/src/ws/handlers/infoCommand.ts`의 `switch (command.action)`에 `case 'who': return runWho(deps, scope.live, now, command)`·`case 'whois': return runWhois(...)`를 더한다. 게이트 단계 1(시각 1회·`resolveLiveScope`)과 기존 세 case는 바꾸지 않는다(P2). 머리 주석 단계 목록에 5·6을 더한다
  - [x] T3.8 — Keep describeInfoEvent type-safe with explicit action branches
    - `packages/client/src/components/describeInfoEvent.ts`의 마지막 `return describeTime(event)`를 `if (event.action === 'time') return describeTime(event)` 뒤 `return undefined`로 바꿔 새 variant가 시간 문구로 그려지지 않게 한다. 기존 세 문구는 바꾸지 않는다
  - [x] T3.9 — Add a live-world integration test for who and whois
    - 새 파일 `packages/server/src/ws/infoWhoLiveWorld.integration.test.ts`(`infoLiveWorld.integration.test.ts` 선례: 임시 `rooms.json` → `loadWorldGraph` → `createWorldRuntime` → `createLiveWorldWiring` → `buildGameCommandDeps` → `dispatch`)
    - 캐릭터 둘이 진입한 뒤 A의 `who`가 `players` 두 명(진입 순)·`layout:'wide'`를, A의 `whois` B 이름이 B 결과를, 빈 target이 `error{rule_rejected, whoisMissingTarget}`를 돌려준다. 모든 이벤트가 `serverEventSchema.safeParse`를 통과한다
  - [x] T3.10 — Verify wiring modules, oracle, port, and data stay unchanged
- **Completion Criteria**:
  - [x] T3.1·T3.5의 새 테스트가 구현 전에 실패하는 것을 확인했다(RED)
  - [x] `pnpm --filter shared test`가 exit 0이고 who·whois 명령·결과 스키마 케이스와 `PROTOCOL_VERSION` 37 단언을 포함한다
  - [x] `pnpm --filter server test`가 exit 0이고 `infoCommand.who.test.ts`(T3.5의 who·whois 케이스 전부)와 `infoWhoLiveWorld.integration.test.ts`를 포함한다
  - [x] 기존 정보 명령 테스트(`infoCommand.compare.test.ts`·`infoCommand.status.test.ts`·`infoCommand.time.test.ts`·`infoLiveWorld.integration.test.ts`·`router.info.test.ts`·`commands.info.test.ts`·`infoEvents.test.ts`)의 기존 케이스가 기대값 변경 없이 통과한다
  - [x] `pnpm --filter client test`가 exit 0이다(`describeInfoEvent.test.ts`의 기존 compare·status·time 케이스 불변)
  - [x] `pnpm type-check`와 `pnpm lint`가 exit 0이다
  - [x] `grep -n "PROTOCOL_VERSION = " packages/shared/src/protocol/version.ts`가 develop 현재 값 + 1(지금 `37`)을 출력한다
  - [x] `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/infoDeps.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/router.ts`가 비어 있다(조립 모듈 불변)
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world`가 비어 있다
- **Done**: 1a2312725d2a2300518ca4fd81b626f832e0526f
- **Commit**: `feat(server): 누구·사용자검색 정보 명령 계약과 서버 응답을 잇는다`
  ```
  info:query에 who(long)·whois(target, 상한 40) action을, info:result에
  접속자 목록(layout·players)과 한 명 상세(name·gender·level·class·race)를
  더한다. 서버는 라이브 레지스트리 전체를 진입 순으로 원본 가시성 규칙에
  따라 거르고, 거부는 원문으로 돌려준다. 프로토콜 버전을 37로 올린다. (#202)
  ```

### [x] Story 4: 누구·사용자검색 결과를 원본 열 배치로 그린다
- **Type**: tdd
- **Goal**: 클라이언트가 who·whois `info:result`를 원본 `printf` 형식(EUC-KR 바이트 폭, `%-4.4s` 자르기)의 머리줄·구분선·행·꼬리말 한 행으로 그린다.
- **Tasks**:
  - [x] T4.1 — Write failing tests for truncLegacy
    - 새 파일 `packages/client/src/components/legacyPad.test.ts`에 `truncLegacy('권법가', 4) === '권법'`, `truncLegacy('운영자', 4) === '운영'`, `truncLegacy('abc', 4) === 'abc'`, `truncLegacy('a권법', 4) === 'a권'`(반쪽 글자는 버린다, P6), `padLegacy(truncLegacy('a권법', 4), 4) === 'a권 '`, `truncLegacy('', 4) === ''`
  - [x] T4.2 — Write failing tests for describeWhoEvent
    - 새 파일 `packages/client/src/components/describeWhoEvent.test.ts`. 기대 문자열은 `padLegacy`·`truncLegacy`·`CLASS_LABELS`·`RACE_LABELS`·`levelTitle`로 조립하지 않고 리터럴로 적어 형식을 고정한다(표 값은 Story 1 원문)
    - 상세(wide): 머리줄 `%-13s     레벨  %-4s %-8s %-6s %-32s`(사용자·직업·종족·패거리·칭호), 구분선 `-`×70, 행 `{이름 %-13s}{(*)|공백3} [{레벨}] {직업 %-4.4s} {종족 %-8s} {패거리} {칭호}`
      - 레벨 5 → `[ 05 ]`, 레벨 100 → `[100 ]`
      - `familyId: null` → `[중립]`, `3` → `[3   ]`, `12345` → `[1234]`
      - `marked: true` → 이름 칸 뒤 `(*)`, false → 공백 3
      - 직업 "권법가"·"운영자" 코드는 `권법`·`운영`으로 잘린다
    - 압축(compact): 머리줄 `%-14s    [레벨 직업]  %-14s    [레벨 직업]`(두 자리 모두 `사용자`), 구분선 `-`×60, 칸 `{이름 %-14s}{(*)|공백3} [{ %02d|%02d}  {직업 %-4.4s}]  `을 두 칸마다 한 줄로, 3명이면 둘째 줄에 한 칸
    - 꼬리말: 행 뒤 빈 줄 하나, 보이는 수 2 → `총 2명의 사용자가 무한대전을 이용하고 있습니다.`, 1 → `당신 혼자서 외로이 무한대전을 이용하고 있습니다.`, 0 → `총 0명의 …`(빈 목록은 머리줄·구분선·빈 줄·꼬리말)
    - 사용자검색: 머리줄 `%-18s  %-4s [레벨] %-4s %-20s  %-10s`(사용자·성별·직업·칭호·종족), 구분선 `-`×76, 행 `{이름 %-18s}  {' 남'|' 여' %-4s} [ {레벨 %02d} ] {직업 %-4.4s} {칭호 %-20s}  {종족 %-10s}`. 나이 열이 없다(D4)
    - 범위 밖 코드: 직업·종족 `?`, 칭호 빈 문자열로 그린다
  - [x] T4.3 — Add truncLegacy to legacyPad.ts
    - `packages/client/src/components/legacyPad.ts`에 `truncLegacy(text, width)`를 더한다(`legacyWidth`와 같은 폭 규칙, 넘치는 글자는 통째로 버림). 기존 `legacyWidth`·`padLegacy`는 바꾸지 않는다
  - [x] T4.4 — Implement describeWhoEvent.ts for who and whois results
    - 새 파일 `packages/client/src/components/describeWhoEvent.ts`. `describeWho(event)`·`describeWhois(event)`를 export한다. 라벨은 `shared/protocol`에서 import한다(P1). 줄 배열을 `\n`으로 잇는다(P7)
    - 머리 주석에 원문 위치(c5:390-414·422-487·527-536)와 ANSI 색·전쟁 줄·나이 열을 재현하지 않는다는 점을 단다
  - [x] T4.5 — Delegate who and whois from describeInfoEvent
    - `describeInfoEvent.ts`의 Story 3 `return undefined` 앞에 `if (event.action === 'who') return describeWho(event)`·`if (event.action === 'whois') return describeWhois(event)`를 더한다. 기존 compare·status·time 문구는 바꾸지 않는다
    - `describeInfoEvent.test.ts`에 who·whois 이벤트가 `describeWhoEvent` 결과와 같은 문자열을 돌려주는 위임 케이스 2건을 더한다
  - [x] T4.6 — Verify the oracle, port, and generated data stay unchanged
- **Completion Criteria**:
  - [x] T4.1·T4.2의 새 테스트가 구현 전에 실패하는 것을 확인했다(RED)
  - [x] `pnpm --filter client test`가 exit 0이고 `truncLegacy` 단언 6건, `describeWhoEvent.test.ts`의 상세·압축(홀수 칸 포함)·꼬리말 세 경우·사용자검색·범위 밖 코드 케이스, `describeInfoEvent.test.ts` 위임 2건을 포함한다
  - [x] 기존 `padLegacy`를 쓰는 상점·몬스터 상점 문구 테스트(`describeShopEvent.test.ts`·`describeMerchantEvent.test.ts`)와 `describeInfoEvent.test.ts`의 compare·status·time 케이스가 기대값 변경 없이 통과한다
  - [x] `pnpm --filter client type-check`와 `pnpm --filter client lint`가 exit 0이다
  - [x] `grep -n "from 'shared'" packages/client/src/components/describeWhoEvent.ts`가 exit 1로 아무것도 출력하지 않는다(루트 `shared` 값 import 없음)
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world`가 비어 있다
- **Done**: f8273809e83febce9c6530163dcec1cd3509c650
- **Commit**: `feat(client): 누구·사용자검색 결과를 원본 열 배치로 그린다`
  ```
  누구 상세·2열 압축 목록과 사용자검색 한 줄을 원본 printf 형식대로 그린다.
  열 폭은 EUC-KR 바이트로 세고, 직업 %-4.4s 자르기를 위해 legacyPad에
  truncLegacy를 더한다. 패거리는 id 숫자 또는 [중립]으로, 나이 열과 ANSI
  색은 빼고 그린다. (#202)
  ```

### [x] Story 5: 입력란에서 누구·사용자검색을 해석한다
- **Type**: tdd
- **Goal**: 웹 명령 줄 `[l] 누구`·`<이름> 사용자검색`을 `info:query` who·whois로 풀고, 40자를 넘는 이름은 로컬에서 원문으로 거부한다.
- **Tasks**:
  - [x] T5.1 — Write failing tests for interpretWhoCommand
    - 새 파일 `packages/client/src/commandLine/interpretWhoCommand.test.ts`(`tokenizeCommandLine`으로 만든 입력을 넘긴다)
    - who: `누구` → `long:false`, `l 누구`·`L 누구` → `long:true`, `l 3 누구`(서수가 붙은 인자 하나) → `long:true`, `l x 누구`·`ll 누구`·`x 누구` → `long:false`. 명령에 `target`·`ordinal`이 없다
    - whois: `사용자검색` → `target:''`, `철수 사용자검색` → `target:'철수'`, `Alice 사용자검색` → 토크나이저가 소문자로 바꾼 `'alice'`, `철수 2 사용자검색` → `target:'철수'`(서수를 싣지 않음), `철수 영희 사용자검색` → 첫 인자만
    - 40자 이름 → 명령, 41자 이름 → `reject('현재 이용중이 아닙니다.')`
    - `WHOIS_TARGET_MAX`와 와이어 계약 일치: `clientCommandSchema`가 40자 whois를 수락하고 41자를 거부한다(P5)
    - `interpretCommandLine.test.ts`에 `누구`·`l 누구`·`철수 사용자검색`이 각각 who·whois 명령으로 풀리는 진입점 케이스 3건을 더한다
  - [x] T5.2 — Implement interpretWhoCommand.ts
    - 새 파일 `packages/client/src/commandLine/interpretWhoCommand.ts`. `WHO_LOCAL_REJECT = { whoisNotFound: '현재 이용중이 아닙니다.' }`, `WHOIS_TARGET_MAX = 40`, `interpretWhoCommand(handler: 'who' | 'whois', parsed)`
    - who의 `long`은 `parsed.args.length === 1 && parsed.args[0].word === 'l'`(토크나이저가 ASCII를 이미 소문자로 바꾼다, 원본 command1.c:461)
    - whois는 첫 인자의 `word`를 서수 해석 없이 보낸다. `word.length > WHOIS_TARGET_MAX`면 로컬 거부
    - 머리 주석에 원본 위치(c5:390·512·517-518)와 로컬 거부가 서버의 실명 검사를 건너뛰는 차이를 단다
  - [x] T5.3 — Extend InfoHandler and delegate from interpretInfoCommand
    - `interpretInfoCommand.ts`의 `InfoHandler`에 `'who' | 'whois'`를 더하고 함수 첫머리에서 `interpretWhoCommand`로 위임한다. `TARGETED_SPECS`의 키 타입을 `Exclude<InfoHandler, 'prt_time' | 'who' | 'whois'>`로 좁힌다. compare·status·time 해석과 `INFO_LOCAL_REJECT`는 바꾸지 않는다
  - [x] T5.4 — Register who and whois in the command-line HANDLERS map
    - `interpretCommandLine.ts`의 `HANDLERS`에 `['who', (parsed) => interpretInfoCommand('who', parsed)]`·`['whois', (parsed) => interpretInfoCommand('whois', parsed)]`를 더한다. `oracleVerbTable.ts`의 `누구`·`사용자검색` 항목(handler `who`·`whois`)은 이미 있어 바꾸지 않는다
  - [x] T5.5 — Add an App-level test from typed line to rendered result
    - 새 파일 `packages/client/src/App.infoWho.test.tsx`(`App.info.test.tsx` 선례): `l 누구` 입력이 `{type:'info:query', action:'who', long:true}`를 보내고, 서버가 보낸 who `info:result`가 이벤트 로그에 머리줄·꼬리말이 든 pre-wrap 행으로 보이며, 41자 사용자검색은 명령을 보내지 않고 "현재 이용중이 아닙니다."를 보인다
  - [x] T5.6 — Verify the oracle, port, and generated data stay unchanged
- **Completion Criteria**:
  - [x] T5.1의 새 테스트가 구현 전에 실패하는 것을 확인했다(RED)
  - [x] `pnpm --filter client test`가 exit 0이고 `interpretWhoCommand.test.ts`의 who 여섯 입력·whois 다섯 입력·40/41자 경계·스키마 교차 단언, `interpretCommandLine.test.ts` 진입점 3건, `App.infoWho.test.tsx`를 포함한다
  - [x] 기존 `interpretInfoCommand.test.ts`·`interpretCommandLine.test.ts`·`App.info.test.tsx` 케이스가 기대값 변경 없이 통과한다
  - [x] `git diff --name-only -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts`가 비어 있다
  - [x] `pnpm --filter client type-check`와 `pnpm --filter client lint`가 exit 0이다
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world`가 비어 있다
- **Done**: 013f6bb1962b8ec337e5ef7f09342deeb7191571
- **Commit**: `feat(client): 입력란에서 누구·사용자검색 명령을 해석한다`
  ```
  [l] 누구는 인자가 정확히 l 하나일 때 상세 목록(long)을 요청하고,
  <이름> 사용자검색은 첫 인자를 서수 해석 없이 보낸다. 40자를 넘는 이름은
  보내지 않고 "현재 이용중이 아닙니다."로 로컬 거부한다. (#202)
  ```

### [ ] Story 6: 기준 문서에 누구·사용자검색과 프로토콜 37을 더한다
- **Type**: config
- **Goal**: `docs/specs/info-commands.md`에 누구·사용자검색 절을, `docs/specs/transport-protocol.md`에 who·whois 계약과 버전 이력을 더해 구현과 맞춘다.
- **Tasks**:
  - [ ] T6.1 — Add who and whois sections to info-commands.md
    - 제목·도입 문단에 누구·사용자검색을 더하고, 모듈 표에 `info/whoList.ts`·`ws/handlers/infoWhoCommand.ts`·`naming/characterLabels.ts`·`commandLine/interpretWhoCommand.ts`·`components/describeWhoEvent.ts`·`legacyPad.ts`(`truncLegacy`) 행을 더한다. `INFO_MESSAGES` 개수를 아홉으로 고친다
    - 와이어 계약 요약에 who·whois 명령·결과 네 줄을 더한다
    - `### 누구 (who, command5.c:367)`·`### 사용자검색 (whois, command5.c:503)` 게이트 표(스펙 §1.1·§3.2 순서, 원문 위치 포함), 가시성 표, 배치 판정(거르기 전 전체 수), 이름 찾기 규칙을 쓴다
    - 표시 절에 입력 해석(`[l] 누구`·`<이름> 사용자검색`, 40자 로컬 거부)과 로그 문구 형식(상세·압축·꼬리말·사용자검색, `%-4.4s` 자르기, 패거리 `[중립]`/id)을 더한다
    - 결정 표에 스펙 D1~D6과 이 계획의 P1~P7 가운데 구현에 남은 결정을 더한다. 기존 행(D1~D4·P1~P8)과 ID가 겹치지 않게 새 행은 `W1`부터 번호를 매기고, 근거 칸에 원래 ID(스펙 D2, 계획 P3 등)를 적는다. 기존 행은 바꾸지 않는다
    - 관련 문서의 `PROTOCOL_VERSION` 표기를 새 값으로 고친다
  - [ ] T6.2 — Update transport-protocol.md for who, whois, and the version bump
    - `version.ts` 문단의 현재 값과 "직전 bump" 줄을 새 값(develop 현재 값 + 1, 지금 37)으로 고치고, 이전 직전 bump 줄을 "그 전 bump"로 내린다
    - `info:query` 명령 항목과 `info:result` 이벤트 항목에 who·whois 모양을 더한다(결과 모양 수를 여섯으로)
    - bump 이력 목록과 프로토콜 표에 `36→37: #202 info:query who·whois, info:result who·whois`를 더한다
  - [ ] T6.3 — Verify that no code or oracle file changes in this Story
- **Completion Criteria**:
  - [ ] `grep -n "### 누구" docs/specs/info-commands.md`와 `grep -n "### 사용자검색" docs/specs/info-commands.md`가 각각 한 줄을 출력한다
  - [ ] `grep -c "whois" docs/specs/transport-protocol.md` 출력이 1 이상이고, `grep -n "PROTOCOL_VERSION = " docs/specs/transport-protocol.md`가 `packages/shared/src/protocol/version.ts`의 값과 같은 숫자를 출력한다
  - [ ] info-commands.md의 기존 결정 행이 남아 있다: `grep -c "^| P[1-8] " docs/specs/info-commands.md` 출력이 8, `grep -c "^| D[1-4] " docs/specs/info-commands.md` 출력이 4이고, `grep -c "^| W[0-9]" docs/specs/info-commands.md` 출력이 1 이상이다
  - [ ] `git diff --name-only HEAD -- packages`가 비어 있다(이 Story는 문서만 바꾼다)
  - [ ] `git diff --name-only -- legacy/muhan packages/port data/world`가 비어 있다
- **Commit**: `docs(specs): 누구·사용자검색 계약과 프로토콜 37을 기준 문서에 더한다`
  ```
  info-commands.md에 누구·사용자검색의 게이트·가시성·배치·표시 형식과
  결정을, transport-protocol.md에 info:query·info:result의 who·whois
  모양과 프로토콜 36→37 이력을 더한다. (#202)
  ```
