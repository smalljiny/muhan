# Implementation Plan: server-module-size-split

## Overview

동작을 바꾸지 않는 서버 구조 정리 한 묶음을 구현한다. 이슈 #290의 세 항목(몬스터 상점 구입 실패 로그 문맥, `ws/liveWorldWiring.ts` 767줄 분할, `GameCommandDeps` 문서 예시)과 파일 상한을 넘은 `ws/fsm/sessionFsm.ts`(817줄) 분할이다. 순서는 스펙 §3.9 권장 단위를 따른다. 먼저 유일하게 로그 동작이 바뀌는 G1을 TDD로 넣고, 이어 `liveWorldWiring.ts`에서 묶음 계약(G2a)과 진입 전투상태 래퍼(G2b)를 차례로 빼고, `sessionFsm.ts`를 모델·1층 decider·2/3층으로 나눈다(G4). 마지막 Story는 기준 문서(`docs/specs/`)를 갱신하면서 G3(`GameCommandDeps` 예시)도 함께 고친다. 분할 Story 세 개는 기존 테스트 파일을 한 줄도 바꾸지 않은 채 전체 테스트를 통과하고, export 표면이 같고, `deps:check` 경고에 새 항목이 없고, `wc -l` 목표를 지키는 것으로 동작 불변을 보인다(스펙 D10). 와이어·`PROTOCOL_VERSION`·클라이언트·저장은 바뀌지 않는다. 상한에 가까운 다른 파일, 테스트 파일 분할, 50줄 넘는 함수 정리는 하지 않는다(스펙 §5).

## Spec Reference
> Based on: `docs/topics/server-module-size-split/spec.md`

## 공통 구현 지침

모든 Story에 적용한다.

- **Story 기준 커밋**: 각 Story의 첫 Task에서 `STORY_BASE=$(git rev-parse HEAD)`를 기록한다. 이 계획의 `"$STORY_BASE"`는 그 값이다. 토픽 전체 비교는 `"$(git merge-base origin/develop HEAD)"`를 쓴다.
- **기준선 산출물은 저장소 밖에 둔다**: export 표면 목록, `deps:check`·`knip` 출력, 런타임 키 목록, 일회성 스크립트는 세션 임시 디렉토리(이하 `$SCRATCH`, 예: `$TMPDIR/server-module-size-split`)에 저장한다. 저장소 안에 파일을 만들지 않고, 커밋하지 않는다(스펙 D10).
- **export 표면 비교 스크립트(일회성, 스펙 §3.9-2·D10)**: `$SCRATCH/export-surface.mjs`를 만든다.
  - TypeScript는 `createRequire('<저장소 절대경로>/packages/server/package.json')('typescript')`로 불러온다(저장소 밖 스크립트라 bare import가 풀리지 않는다).
  - 인자: tsconfig 경로, 대상 모듈 경로. `ts.createProgram`으로 만든 뒤 `checker.getExportsOfModule(checker.getSymbolAtLocation(sourceFile))`를 돈다. alias이면 `checker.getAliasedSymbol`로 풀고, `flags & ts.SymbolFlags.Value`이면 `value`, 아니면 `type`으로 분류한다(enum `ConnectionState`는 `value`).
  - 출력: `<이름> <value|type>` 줄을 이름순으로 정렬해 stdout에 쓴다.
  - 실행 예: `node "$SCRATCH/export-surface.mjs" packages/server/tsconfig.json packages/server/src/ws/fsm/sessionFsm.ts > "$SCRATCH/sessionFsm.before.txt"`.
- **런타임 값 export 보강(스펙 §3.9-2)**: 분할 전에 `pnpm build`를 돌리고 `node -e "import('<절대경로>/packages/server/dist/<모듈>.js').then(m => console.log(Object.keys(m).sort().join('\n')))"` 출력을 `$SCRATCH`에 저장한다. 분할 뒤 다시 빌드해 같은 명령의 출력과 `diff`한다.
- **기존 테스트 무변경(스펙 §3.7·D7)**: 분할 Story(2·3·4)는 `*.test.ts`·`*.testutil.ts`를 바꾸지 않는다. 테스트가 실패하면 테스트를 고치지 말고 구현(이동·재내보내기)을 고친다. 판정 명령: `git diff --stat "$STORY_BASE" -- '*.test.ts' '*.testutil.ts'`가 빈 출력.
- **포맷**: 기존 파일에 prettier를 파일 전체로 돌리지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 파일 전체를 포맷했다면 바꾸지 않은 줄의 변경을 되돌린다. 바꾼 줄만 저장소 스타일(세미콜론 없음, 작은따옴표, 2칸 들여쓰기)에 맞춘다. 신규 파일(`liveWorldWiringBundle.ts`·`sessionModel.ts`·`sessionDeciders.ts`)은 전체 포맷해도 되지만, 옮긴 JSDoc·코드 본문의 글자가 바뀌면 되돌린다. 커밋 전에 `git diff "$STORY_BASE"`에서 바꾸지 않은 줄의 포맷 변경이 섞였는지 확인한다.
- **옮기는 주석은 글자 그대로(스펙 §3.7)**: 위치를 가리키는 문장("아래 진입 래퍼", "이 파일" 등)만 고친다. 옮긴 블록 확인은 `git diff "$STORY_BASE" --color-moved=zebra --color-moved-ws=allow-indentation-change`로 하고, 이동으로 표시되지 않는 줄이 import·재내보내기·위치 문장뿐인지 본다.
- **순환·미사용 export 기준선**: 각 분할 Story 시작 시 `pnpm deps:check > "$SCRATCH/deps.<story>.before.txt" 2>&1`, `pnpm knip > "$SCRATCH/knip.<story>.before.txt" 2>&1`를 저장하고 끝에 같은 명령의 출력과 비교한다. 스펙 작성 시점 경고 수는 50이다. develop이 그 사이 바뀌었으면 기록한 기준선 수를 쓴다.
- **테스트 명령 형식**: 파일 단위는 `pnpm --filter server exec vitest run <경로>`, 패키지 전체는 `pnpm --filter server test`(커버리지 포함). 도구에 넘기는 glob은 작은따옴표로 감싼다. 0건 기대 grep은 "exit 1, 출력 없음"으로 판정한다.
- **병행 토픽 #310(pvp-spell-debuff-opening)**: 이 토픽이 바꾸는 코드 파일은 #310과 겹치지 않는다(스펙 §3.8). `ws/handlers/combatHandlerDeps.ts`·`castOffensive.ts`·`attack.ts`·`itemUse*.ts`·`ws/combatCommandDeps.ts`·`ws/assembleDeathSeams.ts`는 건드리지 않는다. `liveWorldWiring.ts` 안의 전투 명령 조립(`assembleCombatCommands` 호출)과 사망 seam 조립도 옮기지 않는다(D2). 겹치는 문서는 `docs/specs/transport-protocol.md` 하나이고, 이 파일에서는 `GameCommandDeps` 코드 블록(현재 :619-630, 바로 아래 단일 출처 문장 한 줄 포함)과 "현재 받는 명령 필드는 ..." 불릿(현재 :646, 스펙의 :644)만 고친다(Story 5). `docs/specs/combat.md`·`magic.md`는 고치지 않는다.
- **주석 언어**: 코드 주석·docstring은 한국어, 식별자는 영어.
- **건드리지 않는 경로**: `legacy/muhan/`, `data/world/`, `packages/port/`, `packages/client/`, `packages/shared/`.

## 확인한 사실 (develop `7b6722f3` 기준)

계획 단계에서 코드를 읽어 확인했다. 해당 Story의 Tasks·Completion Criteria에 반영했다.

1. **줄 번호는 스펙과 같다.** `liveWorldWiring.ts`는 `LiveWorldLogger` :109, `LiveWorldWiringBundle` :115, 래퍼 JSDoc·본문 :470-532, 방 채널 재내보내기 :763-767(767줄)이다. `sessionFsm.ts`는 마지막 export `handleSessionFrame`이 :810이고 경계(:32-204 모델, :206-395·:401-467 1층, :396-399 `createFieldPrompt`)가 스펙 표와 같다.
2. **`decideCreateInput`은 `createFieldPrompt`를 쓰지 않는다**(:409-467). `createFieldPrompt`를 `sessionFsm.ts`에 남겨도 `sessionDeciders.ts → sessionFsm.ts` 역참조가 생기지 않는다. `OwnershipError`·`LiveCharacter`·`emitEntryView`도 2·3층만 쓴다.
3. **래퍼가 쓰는 import 다섯 개는 래퍼에서만 쓴다.** `liveWorldWiring.ts`에서 `composeCharacterFlags`·`assemblePlayerCombatState`·`toCarry`·`reportInventoryIntegrity`·`LiveCharacter`는 래퍼 안(:493-514)에서만 쓰고, `CombatRegistry` 타입은 산출 계약(:322)에도 쓴다. 래퍼를 옮기면 앞의 다섯 개 import가 빠진다(`CombatRegistry`는 남는다).
4. **`LiveWorldLogger`도 외부에서 이 경로로 import한다**(`mongoSocketHarness.testutil.ts:20`). 재내보내기에 `LiveWorldLogger`·`LiveWorldWiringBundle` 둘 다 넣어야 testutil을 바꾸지 않는다.
5. **mock 영향 없음.** `liveEntryWiring.test.ts`는 `../world/liveCharacterEntry.js`만 `importOriginal`로 mock한다. 래퍼가 들어오면서 `liveEntryWiring.ts`가 새로 import하는 `combat/`·`character/`·`ws/inventoryIntegrityLog` 모듈은 mock 대상이 아니다. `liveWorldWiring*.test.ts`의 mock 대상(`combatRoundNotifier`·`healthPulseWiring`·`roomChangedNotifier`·`upDmgExpiryWiring`)은 옮기지 않는다.
6. **문서 줄 번호 이동.** `transport-protocol.md`의 "현재 받는 명령 필드는" 불릿은 develop에서 :646이다(스펙 :644). #310이 먼저 병합되면 다시 밀리므로 Story 5는 줄 번호가 아니라 내용으로 찾는다.
7. **스펙이 고치지 않는다고 정한 문서에 남는 옛 서술**(Story 5에서 고치지 않는다, 아래 "알려진 잔여"):
   - `transport-protocol.md:295`가 생성 이름 검증 `createNameSchema`를 "서버 `sessionFsm`"에 있다고 적는다. G4 뒤에는 `sessionDeciders.ts`에 있다. 사용자 지시(이 파일은 두 곳만 고친다)를 따라 고치지 않는다.
   - `combat.md:453`·`:676`은 "`ws/liveWorldWiring.ts`가 진입 코어의 place/release를 감싼다"고 적는다. G2b 뒤 감싸는 함수는 `liveEntryWiring.ts`에 있지만 호출은 여전히 `liveWorldWiring.ts`가 한다. 스펙 §3.8에 따라 `combat.md`는 고치지 않는다.

## PR 본문에 적을 것 (스펙 D4·OQ1)

- 이슈 #290의 "상점·상인 wiring 분리"는 #277·#287에서 `ws/shopDeps.ts`·`ws/merchantDeps.ts`·`ws/commandRegistryDeps.ts`로 이미 이뤄졌다. 이 PR은 수용 기준(상한 안 여유, 동작 불변)을 묶음 계약·진입 래퍼 분리로 채운다.
- 상한 근접 파일(`plugin.ts` 743, `assembleDeathSeams.ts` 737)은 후속 이슈 후보로 적는다(OQ2).

## Story List

### [x] Story 1: 몬스터 상점 구입 변환 실패 로그 문맥
- **Type**: tdd
- **Goal**: `applyBuy`가 옵션 객체 `{ transition?, source? }`를 받아 소유 문서 변환 실패 로그의 메시지와 구조화 필드 `source`로 방 상점과 몬스터 상점 경로를 구분하게 한다(G1, D1·D1a).
- **Tasks**:
  - [x] T1.1 — Record STORY_BASE and the shopTrade export surface baseline
    - `STORY_BASE=$(git rev-parse HEAD)`. `node "$SCRATCH/export-surface.mjs" packages/server/tsconfig.json packages/server/src/ws/handlers/shopTrade.ts > "$SCRATCH/shopTrade.before.txt"`(스크립트는 공통 지침대로 이 Task에서 만든다. 이후 Story가 재사용한다).
  - [x] T1.2 — Write failing applyBuy log-context tests in shopTrade.test.ts
    - `packages/server/src/ws/handlers/shopTrade.test.ts`에 새 `it`만 더한다(기존 `it`, 특히 :184-207 실패 테스트는 그대로 둔다). 변환 실패 입력은 기존과 같은 `stockItem({ type: 99 })`.
      - (a) 옵션 없음 → `logger.error`가 메시지 `사 소유 문서 변환 실패`와 필드 `{ err, actorId, itemInstanceId, source: 'shop' }`로 1회 호출된다.
      - (b) `{ source: 'merchant' }` → 메시지 `몬스터 상점 구입 소유 문서 변환 실패`, 필드 `source: 'merchant'`. (a)와 메시지가 다름을 단언한다.
      - (c) `{ transition: purchaseTransition }`만 주고 정상 템플릿으로 사면 소유 문서 플래그가 항등으로 남는다(옵션 객체로 바뀐 전이 경로 회귀). 옵션 없음은 기존처럼 `buyTransition`이 OPERM2·OPERMT·OTEMPP를 해제한다.
      - 실패 케이스 (a)(b)는 응답 `error{internal, '산 물건을 소지품으로 옮길 수 없습니다', correlationId}`·레지스트리 무변경·마킹 0회도 단언한다.
  - [x] T1.3 — Write a failing merchant buy test for source 'merchant'
    - `packages/server/src/ws/handlers/merchantCommand.buy.test.ts`에 새 `it` 하나: 소유 문서 변환이 실패하는 템플릿(type 99)으로 구입하면 `logger.error` 필드가 `source: 'merchant'`이고 메시지가 `몬스터 상점 구입 소유 문서 변환 실패`이며, 응답이 `error{internal}`이고 금화·인벤·마킹이 바뀌지 않는다. 기존 `it`는 바꾸지 않는다.
  - [x] T1.4 — Replace the positional transition with ApplyBuyOptions in applyBuy
    - `packages/server/src/ws/handlers/shopTrade.ts`: `export type BuySource = 'shop' | 'merchant'`, `export interface ApplyBuyOptions { readonly transition?: FlagTransition; readonly source?: BuySource }`(JSDoc은 스펙 §3.2 그대로), 6번째 인자를 `options: ApplyBuyOptions = {}`로 바꾸고 `const { transition = buyTransition, source = 'shop' } = options`.
    - 메시지 표 하나: `const BUY_CONVERT_FAILURE_MESSAGES: Readonly<Record<BuySource, string>> = { shop: '사 소유 문서 변환 실패', merchant: '몬스터 상점 구입 소유 문서 변환 실패' }`. 로그 필드에 `source`를 더한다.
    - `applyBuy` JSDoc의 "`transition`에 항등 `purchaseTransition`을 넘긴다" 문장을 옵션 객체 설명으로 고친다.
  - [x] T1.5 — Pass the options object from merchantCommand runBuy
    - `packages/server/src/ws/handlers/merchantCommand.ts:160-167`: 6번째 인자를 `{ transition: purchaseTransition, source: 'merchant' }`로. `shopCommand.ts:184` 5인자 호출은 그대로 둔다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/shopTrade.test.ts src/ws/handlers/merchantCommand.buy.test.ts` 통과, T1.2 (a)(b)(c)·T1.3 케이스 포함
  - [x] 기존 `it` 무변경: `git diff --numstat "$STORY_BASE" -- packages/server/src/ws/handlers/shopTrade.test.ts packages/server/src/ws/handlers/merchantCommand.buy.test.ts`의 두 번째 열(삭제 줄 수)이 두 파일 모두 0
  - [x] 방 상점·몬스터 상점 회귀 없음: `pnpm --filter server exec vitest run src/ws/handlers/shopCommand.buy.test.ts src/ws/shopLiveWorld.integration.test.ts src/ws/merchantLiveWorld.integration.test.ts` 기존 기댓값 수정 없이 통과
  - [x] `grep -n "'사 소유 문서 변환 실패'" packages/server/src/ws/handlers/shopTrade.ts`가 1줄(방 상점 문구 유지, D1a)
  - [x] `grep -n 'purchaseTransition,$' packages/server/src/ws/handlers/merchantCommand.ts`가 exit 1, 출력 없음(위치 인자 호출 제거)
  - [x] export 표면: 변경 뒤 `export-surface.mjs` 출력과 `$SCRATCH/shopTrade.before.txt`의 `diff`가 추가 두 줄 `ApplyBuyOptions type`·`BuySource type`뿐이다
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 593630beb8e9f57cc3b1bf8cb4109ab1e91e79c2
- **Commit**: `fix(server): 몬스터 상점 구입 변환 실패 로그를 방 상점과 구분한다`
  ```
  applyBuy의 위치 인자 transition을 옵션 객체 { transition, source }로
  바꾸고, 소유 문서 변환 실패 로그에 호출 경로(source)를 싣는다. 몬스터
  상점 구입은 별도 메시지와 source: 'merchant'를 남기고, 방 상점 문구는
  그대로 둔다. 클라이언트 응답과 상태·마킹 순서는 바뀌지 않는다.
  ```

### [x] Story 2: 라이브 월드 묶음 계약을 별도 모듈로 분리
- **Type**: refactor
- **Goal**: `LiveWorldLogger`·`LiveWorldWiringBundle`을 타입 전용 모듈 `ws/liveWorldWiringBundle.ts`로 옮기고 `liveWorldWiring.ts`가 다시 내보내며, `tickHandlerWiring.ts`의 타입 import를 새 모듈로 바꿔 순환 경고 1건을 없앤다(G2a, D2·D7·D8).
- **Tasks**:
  - [x] T2.1 — Record STORY_BASE and baselines for exports, deps:check, and knip
    - `STORY_BASE=$(git rev-parse HEAD)`. `liveWorldWiring.ts` export 표면(`$SCRATCH/liveWorldWiring.before.txt`), `pnpm build` 뒤 `dist/ws/liveWorldWiring.js` 런타임 키, `pnpm deps:check`·`pnpm knip` 출력을 저장한다.
  - [x] T2.2 — Create ws/liveWorldWiringBundle.ts with the moved bundle contract
    - `liveWorldWiring.ts:108-248`의 `LiveWorldLogger`·`LiveWorldWiringBundle`과 필드별 JSDoc(상점 전용 `objectTemplates?` 포함)을 글자 그대로 옮긴다.
    - import는 `shared`·`world/`·`items/`·`save/` 타입만 `import type`으로 둔다(스펙 §3.3(a) 목록). `ws/` 모듈(`./…`)을 import하지 않는다.
    - 파일 머리에 한 문단: 부트 원재료 계약이고, `liveWorldWiring.ts`가 다시 내보내며, 하위 조립 모듈(`tickHandlerWiring.ts`)이 팩토리를 거치지 않고 이 타입을 쓰게 해 순환을 끊는다는 이유.
  - [x] T2.3 — Re-export the bundle types from liveWorldWiring.ts and drop unused imports
    - `liveWorldWiring.ts`에서 옮긴 블록을 지우고 `import type { LiveWorldWiringBundle } from './liveWorldWiringBundle.js'`(팩토리 인자용)와 `export type { LiveWorldLogger, LiveWorldWiringBundle } from './liveWorldWiringBundle.js'`를 둔다. 재내보내기 위치는 파일 끝 방 채널 재내보내기 옆이고, 같은 형식의 이유 주석 한 줄을 단다.
    - 묶음에서만 쓰던 import(약 14줄)를 지운다. type-check·lint가 미사용으로 가리키는 것만 지운다.
    - `app.ts`·`index.ts`·`plugin.ts`·테스트·`*.testutil.ts`의 import는 바꾸지 않는다(D7).
  - [x] T2.4 — Point the tickHandlerWiring type import at the new module
    - `packages/server/src/ws/tickHandlerWiring.ts:17` 한 줄만 `import type { LiveWorldWiringBundle } from './liveWorldWiringBundle.js'`로.
  - [x] T2.5 — Verify unchanged behavior, export surface, and cycle removal
    - 전체 테스트, export 표면·런타임 키 비교, `deps:check`·`knip` 비교, `wc -l`을 Completion Criteria대로 실행하고 결과를 Story 보고에 남긴다.
- **Completion Criteria**:
  - [x] `git diff --stat "$STORY_BASE" -- '*.test.ts' '*.testutil.ts'`가 빈 출력
  - [x] `pnpm --filter server test` 통과(`liveWorldWiring*.test.ts` 13개, `combatWiring*.test.ts`, `*LiveWorld*.test.ts` 포함, 기존 기댓값 수정 없이)
  - [x] export 표면: `liveWorldWiring.ts`의 `export-surface.mjs` 출력이 `$SCRATCH/liveWorldWiring.before.txt`와 `diff` 결과 없음(`LiveWorldLogger type`·`LiveWorldWiringBundle type`·`LiveWorldTransport type`·`LiveWorldWiring type`·`createLiveWorldWiring value`·방 채널 재내보내기 3개)
  - [x] 런타임 키: `pnpm build` 뒤 `dist/ws/liveWorldWiring.js`의 `Object.keys` 목록이 기준선과 같다
  - [x] 순환: `pnpm deps:check` 경고 수가 기준선보다 정확히 1 적고, 기준선 출력에만 있는 항목이 `liveWorldWiring.ts → tickHandlerWiring.ts → liveWorldWiring.ts` 순환 하나이며, 새 출력에만 있는 항목이 0건
  - [x] 새 모듈이 `ws/`를 import하지 않는다: `grep -nE "from '\./" packages/server/src/ws/liveWorldWiringBundle.ts`가 exit 1, 출력 없음
  - [x] `tickHandlerWiring.ts` 변경은 한 줄: `git diff --numstat "$STORY_BASE" -- packages/server/src/ws/tickHandlerWiring.ts`가 추가 1·삭제 1
  - [x] `pnpm knip` 출력에 기준선에 없던 미사용 export가 0건
  - [x] 줄 수: `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 630 이하(예상 약 615, 600 이하는 Story 3에서 달성), `wc -l < packages/server/src/ws/liveWorldWiringBundle.ts` 출력이 400 이하(예상 약 165)
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: c6a16bccca3ca0778690e9b952f5bd09f521e80a
- **Commit**: `refactor(server): 라이브 월드 묶음 계약을 별도 모듈로 옮긴다`
  ```
  LiveWorldWiringBundle·LiveWorldLogger를 타입 전용 모듈
  liveWorldWiringBundle.ts로 옮기고 liveWorldWiring.ts가 다시 내보낸다.
  tickHandlerWiring.ts가 새 모듈에서 타입을 가져와 liveWorldWiring과의
  순환 경고 1건이 없어진다. 기존 import 경로와 동작은 그대로다.
  ```

### [x] Story 3: 진입 전투상태 래퍼를 진입 조립 모듈로 이동
- **Type**: refactor
- **Goal**: `liveWorldWiring.ts`의 진입 전투상태 래퍼를 `ws/liveEntryWiring.ts`의 `wrapLiveEntryWithCombat`로 옮겨 `liveWorldWiring.ts`를 600줄 이하로 만들고, `release` 정리 순서와 `entry` 단일 인스턴스 공유(#3)를 그대로 유지한다(G2b, D2·D3).
- **Tasks**:
  - [x] T3.1 — Record STORY_BASE and baselines for both wiring modules
    - `STORY_BASE=$(git rev-parse HEAD)`. `liveWorldWiring.ts`·`liveEntryWiring.ts` export 표면, `pnpm build` 뒤 두 모듈의 런타임 키, `pnpm deps:check`·`pnpm knip` 출력을 저장한다.
  - [x] T3.2 — Add wrapLiveEntryWithCombat to liveEntryWiring.ts with the moved body
    - 시그니처는 스펙 §3.3(b) 그대로(`entryCore`, `parts: { combatRegistry, now, logger, clearEnmity, releaseStores }`).
    - `liveWorldWiring.ts:470-532`의 JSDoc(world → combat 역참조 회피 이유, carry 이어받기, G3 무결성 경고 기준)과 `place`·`release` 본문을 글자 그대로 옮긴다. `bundle.logger`·`bundle.now`·`combatRegistry`·`clearEnmity` 참조만 `parts.*`로 바꾼다.
    - `release` 순서: `parts.clearEnmity(id)` → `entryCore.release(id)` → `parts.combatRegistry.remove(id)` → `for (const store of parts.releaseStores) store.clear(id)`. 배열 순서를 호출부가 정한다는 JSDoc을 둔다.
    - import를 더한다: `composeCharacterFlags`(`../character/flags.js`), `assemblePlayerCombatState`·`toCarry`(`../combat/assemblePlayerCombatState.js`), `CombatRegistry` 타입(`../combat/combatRegistry.js`), `reportInventoryIntegrity`(`./inventoryIntegrityLog.js`), `LiveCharacter` 타입, `EntryLogger` 타입. `liveWorldWiring.ts`·`liveWorldWiringBundle.ts`는 import하지 않는다(묶음 부분집합 타입 자체 정의 관례).
  - [x] T3.3 — Replace the inline wrapper in createLiveWorldWiring with a call
    - 팩토리의 `const entry: LiveCharacterEntry = { … }`를 `const entry = wrapLiveEntryWithCombat(entryCore, { combatRegistry, now: bundle.now, logger: bundle.logger, clearEnmity, releaseStores: [hide.hideCooldowns, readCooldowns, pickCooldowns] })`로 바꾼다. 생성 위치(대기 저장소 생성 뒤, `liveWorldBinding`·`lifecyclePort` 앞)는 그대로 둔다.
    - 래퍼에서만 쓰던 import 다섯 개(`composeCharacterFlags`·`assemblePlayerCombatState`·`toCarry`·`reportInventoryIntegrity`·`LiveCharacter`)를 지운다(확인한 사실 3).
    - 위치를 가리키는 주석만 고친다: 모듈 헤더 한 줄(래퍼가 `liveEntryWiring.ts`로 옮겨 갔다), :442 `clearEnmity` 주석과 :453 대기 저장소 주석의 "아래 진입 래퍼".
  - [x] T3.4 — Verify unchanged behavior, export surfaces, and line counts
    - 전체 테스트, 두 모듈 export 표면·런타임 키 비교, `deps:check`·`knip` 비교, `wc -l`을 Completion Criteria대로 실행하고 결과를 Story 보고에 남긴다.
- **Completion Criteria**:
  - [x] `git diff --stat "$STORY_BASE" -- '*.test.ts' '*.testutil.ts'`가 빈 출력
  - [x] 래퍼 동작을 덮는 기존 테스트가 기댓값 수정 없이 통과: `pnpm --filter server exec vitest run src/ws/liveEntryWiring.test.ts src/ws/liveWorldWiring.test.ts src/ws/liveWorldWiring.inventoryIntegrity.test.ts src/ws/liveWorldWiring.timerShift.test.ts src/ws/liveWorldWiring.readCooldowns.test.ts src/ws/liveWorldWiring.pickCooldowns.test.ts src/ws/liveWorldWiring.summonCarry.test.ts`
  - [x] `pnpm --filter server test` 통과
  - [x] `release` 순서 보존: `liveEntryWiring.ts`의 `release` 본문이 `clearEnmity` → `entryCore.release` → `combatRegistry.remove` → `releaseStores` 순회 순서이고, `grep -n 'releaseStores: \[hide.hideCooldowns, readCooldowns, pickCooldowns\]' packages/server/src/ws/liveWorldWiring.ts`가 1줄
  - [x] export 표면: `liveWorldWiring.ts` 출력이 기준선과 `diff` 결과 없음. `liveEntryWiring.ts` 출력과 기준선의 `diff`가 추가 한 줄 `wrapLiveEntryWithCombat value`뿐
  - [x] 런타임 키: `dist/ws/liveWorldWiring.js` 목록은 기준선과 같고, `dist/ws/liveEntryWiring.js` 목록은 `wrapLiveEntryWithCombat` 하나만 늘었다
  - [x] 역참조 없음: `grep -nE "from '\./liveWorldWiring(Bundle)?\.js'" packages/server/src/ws/liveEntryWiring.ts`가 exit 1, 출력 없음
  - [x] `pnpm deps:check` 출력에 기준선에 없던 항목이 0건, `pnpm knip` 출력에 기준선에 없던 미사용 export가 0건
  - [x] 줄 수: `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 600 이하(예상 약 560), `wc -l < packages/server/src/ws/liveEntryWiring.ts` 출력이 400 이하(예상 약 140)
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 0b27186f99a80a9f16ee77eb127d34af3ff1be7f
- **Commit**: `refactor(server): 진입 전투상태 래퍼를 진입 조립 모듈로 옮긴다`
  ```
  진입 코어에 전투상태 등록·정리를 덧씌우는 래퍼를 liveEntryWiring.ts의
  wrapLiveEntryWithCombat로 옮긴다. release의 정리 순서(적대 정리 → 점유
  해제 → 전투상태 제거 → 대기 저장소 정리)와 entry 단일 인스턴스 공유는
  그대로이고, liveWorldWiring.ts는 600줄 아래로 줄어든다.
  ```

### [x] Story 4: 세션 FSM을 모델·decider·핸들러 파일로 분할
- **Type**: refactor
- **Goal**: `sessionFsm.ts`의 상태 모델을 `ws/fsm/sessionModel.ts`로, 1층 decider와 생성 스키마를 `ws/fsm/sessionDeciders.ts`로 옮기고 `sessionFsm.ts`에는 2·3층과 재내보내기만 남겨 600줄 이하로 만들며, export 30개를 이름·종류 그대로 유지한다(G4, D5·D6·D7·D8).
- **Tasks**:
  - [x] T4.1 — Record STORY_BASE and baselines for the sessionFsm export surface
    - `STORY_BASE=$(git rev-parse HEAD)`. `sessionFsm.ts` export 표면(30줄: value 18, type 12), `pnpm build` 뒤 `dist/ws/fsm/sessionFsm.js` 런타임 키, `pnpm deps:check`·`pnpm knip` 출력을 저장한다.
  - [x] T4.2 — Create ws/fsm/sessionModel.ts with the state model and seam contracts
    - `sessionFsm.ts:32-204`를 글자 그대로 옮긴다: `ConnectionState`, 상수 8개, `CreateStep`·`CreateCollected`·`CreateProgress`, `SessionContext`, `FsmContext`, `DeleteProgress`, `StateHandler`.
    - import: `ServerEvent`(shared, 타입), `AccountIdentity`·`SessionAuthPort`(`../../auth/sessionAuthPort.js`, 타입), `SessionLiveWorld`(`./liveWorldEntry.js`, 타입). `./sessionFsm.js`·`./sessionDeciders.js`를 import하지 않는다(D6).
  - [x] T4.3 — Create ws/fsm/sessionDeciders.ts with layer-1 deciders and create schemas
    - `sessionFsm.ts:206-395`(선택·삭제 decider, 결정 타입 4개, 생성 스키마)와 `:401-467`(`decideCreateInput`)을 글자 그대로 옮긴다. 생성 스키마(`createNameSchema` 등)·상수(`STAT_MIN` 등)는 export하지 않는다.
    - import: `z`, `CHARACTER_NAME_MAX`·`clientCommandSchema`·`containsForbiddenNameChars`(shared), `CreateCharacterInput`(타입), `./sessionModel.js`의 `ConnectionState`·상수·타입. 포트 값·emit·소켓·`liveWorldEntry`·`liveCharacterRegistry`를 import하지 않는다.
    - 파일 머리에 1층 정의("포트·emit·소켓 없음, plain-data 입력→결정")를 한 문단으로 둔다.
  - [x] T4.4 — Keep layers 2 and 3 in sessionFsm.ts and re-export all 30 names
    - `sessionFsm.ts`에서 옮긴 블록을 지우고, 남는 코드(`createFieldPrompt`, `sessionStateError`·`enterCommand`·`advanceCreate`, 네 핸들러와 `stateHandlers`, 3층 함수 4개)가 쓰는 이름을 두 새 모듈에서 import한다.
    - 재내보내기 블록은 스펙 §3.5(c) 코드 그대로(기존 `export type { SessionLiveWorld }` 포함).
    - 헤더(:19-30)를 3층이 어느 파일에 있는지 적도록 고친다(1층 `sessionDeciders.ts`, 모델 `sessionModel.ts`, 2·3층 이 파일).
    - 가져다 쓰는 곳(`plugin.ts`·`connection.ts`·`sessionLifecycle.ts`·`liveWorldBinding.ts`, 테스트 6개, `wsTestClient.testutil.ts`)은 고치지 않는다(D7).
  - [x] T4.5 — Verify unchanged behavior, export surface, and topic-wide test diff
    - 전체 테스트, export 표면·런타임 키 비교, `deps:check`·`knip` 비교, `wc -l`, 토픽 전체 테스트 파일 diff를 Completion Criteria대로 실행하고 결과를 Story 보고에 남긴다.
- **Completion Criteria**:
  - [x] `git diff --stat "$STORY_BASE" -- '*.test.ts' '*.testutil.ts'`가 빈 출력
  - [x] FSM 테스트가 기댓값 수정 없이 통과: `pnpm --filter server exec vitest run src/ws/fsm/sessionFsm.test.ts src/ws/fsm/createNameRule.cross.test.ts src/ws/fsm/liveWorldEntry.test.ts src/ws/plugin.test.ts src/ws/connection.test.ts src/ws/sessionLifecycle.test.ts`
  - [x] `pnpm --filter server test` 통과(`plugin.e2e.test.ts` 포함)
  - [x] export 표면: `sessionFsm.ts`의 `export-surface.mjs` 출력이 기준선과 `diff` 결과 없음, 출력 줄 수가 30
  - [x] 런타임 키: `pnpm build` 뒤 `dist/ws/fsm/sessionFsm.js`의 `Object.keys` 목록이 기준선과 같다(18개)
  - [x] 단방향 의존: `grep -nE "from '\./session(Fsm|Deciders)\.js'" packages/server/src/ws/fsm/sessionModel.ts`가 exit 1, `grep -n "from './sessionFsm.js'" packages/server/src/ws/fsm/sessionDeciders.ts`가 exit 1, 둘 다 출력 없음
  - [x] 1층 경계: `grep -nE "liveWorldEntry|liveCharacterRegistry|OwnershipError|emit\(" packages/server/src/ws/fsm/sessionDeciders.ts`가 exit 1, 출력 없음
  - [x] `pnpm deps:check` 출력에 기준선에 없던 항목이 0건, `pnpm knip` 출력에 기준선에 없던 미사용 export가 0건
  - [x] 줄 수: `wc -l < packages/server/src/ws/fsm/sessionFsm.ts` 출력이 600 이하(예상 약 420), `sessionModel.ts`·`sessionDeciders.ts` 각각 400 이하(예상 약 190·280)
  - [x] 토픽 전체 테스트 diff: `git diff --name-only "$(git merge-base origin/develop HEAD)" -- '*.test.ts' '*.testutil.ts'` 출력이 `packages/server/src/ws/handlers/shopTrade.test.ts`·`packages/server/src/ws/handlers/merchantCommand.buy.test.ts` 두 줄뿐이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 9bc680f2aa73254b897840ce576ceefcfaf69717
- **Commit**: `refactor(server): 세션 FSM을 모델·decider·핸들러 파일로 나눈다`
  ```
  상태·상수·progress·context 타입을 sessionModel.ts로, 1층 순수
  decider와 생성 스키마를 sessionDeciders.ts로 옮긴다. sessionFsm.ts에는
  2층 핸들러와 3층 연결만 남기고 export 30개를 다시 내보내 기존 import
  경로를 유지한다. 파일이 800줄 상한 아래(600줄 이하)로 줄어든다.
  ```

### [ ] Story 5: 기준 문서 갱신과 GameCommandDeps 예시
- **Type**: config
- **Goal**: `docs/specs/`가 새 모듈 경계(`liveWorldWiringBundle.ts`·`wrapLiveEntryWithCombat`·`sessionModel.ts`·`sessionDeciders.ts`), `applyBuy` 옵션 객체와 구입 실패 로그 문맥, 코드와 같은 `GameCommandDeps` 20필드를 반영하게 한다(G3, D11, 스펙 §3.4·§3.8·§7).
- **Tasks**:
  - [ ] T5.1 — Record STORY_BASE before editing docs
    - `STORY_BASE=$(git rev-parse HEAD)`. develop에 #310이 병합돼 있으면 `transport-protocol.md`의 대상 두 곳을 줄 번호가 아니라 내용(`export interface GameCommandDeps` 코드 블록, "현재 받는 명령 필드는" 불릿)으로 찾는다.
  - [ ] T5.2 — Replace the GameCommandDeps block with the 20 router fields
    - `docs/specs/transport-protocol.md` 코드 블록을 `packages/server/src/ws/router.ts`의 `GameCommandDeps` 필드 20개(`chat`·`move`·`train`·`study`·`teach`·`attack`·`cast`·`get`·`item`·`itemUse`·`inventory`·`flee`·`hide`·`door`·`shop`·`bank`·`merchant`·`info`·`upDmg`·`options`)로 바꾼다. 순서·이름·옵셔널 표기는 코드와 같게, 주석은 한 줄 이내(`chat` — 화자 이름 출처, `itemUse` — `item:use`는 `item`과 함께 있을 때 등록, `bank` — 은행 입력이 있을 때만 실림). `createCommandRegistry(...)` 시그니처 줄은 유지한다.
    - 코드 블록 바로 아래에 한 문장: 필드와 명령의 대응은 `router.ts` `createCommandRegistry`의 `if` 블록이 유일한 출처다.
  - [ ] T5.3 — Shorten the registered-command-fields bullet to point at the single source
    - "현재 받는 명령 필드는 …" 불릿을 위 단일 출처 문장을 가리키는 짧은 문장으로 바꾼다(옛 열거 삭제). `deps.chat`이 등록 여부가 아니라 화자 이름 출처라는 문장과 "후속 규칙 명령도 같은 형태로 필드를 더한다"는 남긴다. 이 파일의 다른 문단(버전 문단, 이벤트 절, 버전 이력, :295 등)은 고치지 않는다.
  - [ ] T5.4 — Update live-world-foundation.md for the bundle module and wrapper location
    - `docs/specs/live-world-foundation.md`: 파일 표(:21 `liveEntryWiring.ts` 행에 `wrapLiveEntryWithCombat`, :26 `liveWorldWiring.ts` 행 옆에 `liveWorldWiringBundle.ts` 새 행 — 부트 원재료 계약, `ws/`를 import하지 않음, `tickHandlerWiring.ts`가 직접 참조), :47 래퍼 위치 문장(래핑 함수는 `liveEntryWiring.ts`, 호출과 인스턴스 공유는 `liveWorldWiring.ts`), :168 진입 조립 문장에 래퍼를 더한다.
  - [ ] T5.5 — Update auth-session, session-entry, and account-character FSM file paths
    - `docs/specs/auth-session.md:54` 절: 제목 경로와 3층 설명에 파일 경계(모델 `sessionModel.ts`, 1층 `sessionDeciders.ts`, 2·3층 `sessionFsm.ts`, 외부 import 경로는 `sessionFsm.ts` 재내보내기로 유지)를 적는다.
    - `docs/specs/session-entry.md:15`: seam 계약(`SessionContext`·`SessionLiveWorld`)의 정의 파일을 `sessionModel.ts`로 적고 `sessionFsm.ts`가 다시 내보낸다고 적는다.
    - `docs/specs/account-character.md:67`: create 인터뷰 decider·스키마는 `sessionDeciders.ts`, 핸들러는 `sessionFsm.ts`라고 적는다.
  - [ ] T5.6 — Update shop-commands.md for ApplyBuyOptions and the failure log table
    - `docs/specs/shop-commands.md` :224 부근: 선택 인자 `transition` 서술을 옵션 객체 `{ transition?, source? }`(기본 `buyTransition`·`'shop'`)로 고치고, 몬스터 상점 구입은 `{ transition: purchaseTransition, source: 'merchant' }`를 넘긴다고 적는다. 변환 실패 로그 표(source별 메시지·필드, 스펙 §3.2)를 더한다.
    - D15 행(:299)에 옵션 객체로 바뀌었다는 꼬리 한 구절과 새 결정 행 하나(로그 문맥: 옵션 객체 `source`, 방 상점 문구 유지 — 스펙 D1·D1a 근거)를 더한다.
- **Completion Criteria**:
  - [ ] 필드 일치: `diff <(sed -n '/^export interface GameCommandDeps/,/^}/p' packages/server/src/ws/router.ts | grep -oE 'readonly [A-Za-z]+\?:') <(sed -n '/^export interface GameCommandDeps/,/^}/p' docs/specs/transport-protocol.md | grep -oE 'readonly [A-Za-z]+\?:')`가 exit 0, 출력 없음
  - [ ] `grep -n '현재 받는 명령 필드는' docs/specs/transport-protocol.md`가 exit 1, 출력 없음
  - [ ] `transport-protocol.md` 변경 범위: `git diff -U0 "$STORY_BASE" -- docs/specs/transport-protocol.md`의 모든 hunk가 "**조건부 등록 deps 번들 (`GameCommandDeps`)**" 문단부터 "모든 필드가 optional" 불릿 바로 다음 불릿까지의 구간 안에 있다(버전 문단·이벤트 절·버전 이력·:295에 변경 없음)
  - [ ] `grep -c 'liveWorldWiringBundle.ts' docs/specs/live-world-foundation.md`·`grep -c 'wrapLiveEntryWithCombat' docs/specs/live-world-foundation.md`가 각각 1 이상
  - [ ] `grep -c 'sessionDeciders.ts' docs/specs/auth-session.md`·`grep -c 'sessionModel.ts' docs/specs/auth-session.md`·`grep -c 'sessionModel.ts' docs/specs/session-entry.md`·`grep -c 'sessionDeciders.ts' docs/specs/account-character.md`가 각각 1 이상
  - [ ] `grep -c '몬스터 상점 구입 소유 문서 변환 실패' docs/specs/shop-commands.md`·`grep -c 'ApplyBuyOptions' docs/specs/shop-commands.md`가 각각 1 이상
  - [ ] `git diff --name-only "$STORY_BASE" -- docs/specs/combat.md docs/specs/magic.md`가 빈 출력
  - [ ] 커밋 전 `git diff --name-only HEAD -- ':!docs/topics/'`의 모든 경로(진행 표시가 남는 추적 토픽 폴더 제외)가 `docs/specs/`로 시작한다(이 Story는 `docs/specs/`만 바꾼다)
- **Commit**: `docs(specs): 서버 모듈 분할과 GameCommandDeps 예시를 기준 문서에 반영한다`
  ```
  transport-protocol의 GameCommandDeps 예시를 라우터의 20필드와 같게
  고치고 필드-명령 대응의 단일 출처를 적는다. live-world-foundation·
  auth-session·session-entry·account-character에 새 모듈 경계를,
  shop-commands에 구입 옵션 객체와 변환 실패 로그 문맥을 적는다.
  ```

## 알려진 잔여 (이 계획에서 고치지 않음)

- `docs/specs/transport-protocol.md:295`의 "서버 `sessionFsm` 생성 이름 검증 `createNameSchema`" — G4 뒤 정의는 `sessionDeciders.ts`다. 이 파일은 #310과 겹쳐 두 곳만 고친다는 제약에 따라 남긴다. #310 병합 뒤 후속 문서 정리 대상이다.
- `docs/specs/combat.md:453`·`:676`의 래퍼 위치 서술 — 스펙 §3.8에 따라 `combat.md`를 고치지 않는다. 호출 지점은 여전히 `liveWorldWiring.ts`라 틀린 서술은 아니다.
