# Implementation Plan: item-trade-command

## Overview
원본 `교환`(`trade`, `legacy/muhan/src/command10.c:664-790`)을 이식한다. 같은 방 교역 몬스터(MTRADE)에게 미착용 소지 아이템 하나를 내고, 몬스터 `carry` 원하는 칸 i와 짝인 보상 칸 i+5 템플릿으로 새 아이템을 받는다. 와이어 명령 `item:trade`·이벤트 `item:traded`·`item:tradeObserved`, 원문 문구 표 `TRADE_TEXT`, 프로토콜 번호 증가와 클라이언트 전수 분류 행(Story 1), 순수 판정 `judgeTrade`·`findTradeSlot`·`isWornOut`(Story 2), 핸들러·deps·라우터 등록과 실소켓 통합(Story 3), 입력란·표시(Story 4), 기준 문서 `docs/specs/item-trade.md`와 관련 문서 정정(Story 5) 순서로 쌓는다. 각 Story는 그 시점까지 type-check·lint·test가 통과하는 단독 커밋이다. 임무 보상 교환은 포트 전용 문구로 거부하고(D3) 임무 체계는 후속 이슈로 넘긴다. 이 PR이 #343의 마지막 갈래라 마지막 Story 커밋이 `Closes #343`을 싣는다.

## Spec Reference
> Based on: `docs/topics/item-trade-command/spec.md` (커밋 a05cac18, 결정 기록 `spec-decisions.md`. 리뷰 노트 반영본 — `judgeTrade`는 관찰자 플래그를 받지 않음, 동결 해석기 시그니처 §3.5 상단 인용, `TRADE_LOCAL_REJECT`는 `TRADE_TEXT` 참조)

## Prerequisites (모든 Story 공통)

모든 셸 명령은 저장소 루트에서 zsh로 실행한다. 도구에 넘기는 glob·pathspec은 작은따옴표로 감싼다.

- **P-0 기준점**: Story 시작마다 다음을 실행한다.
  ```bash
  MB=$(git merge-base origin/develop HEAD)
  added() { git diff "$MB" -- "$@" | grep -E '^\+' | grep -vE '^\+\+\+ '; }
  ```
  새 파일은 검사 전에 `git add -N <새 파일 경로들>`로 의도 추가해 `git diff "$MB"`에 나타나게 한다.
- **P-L 줄 수**: Story 1 시작 때 스펙 §3.8 줄 수 표의 모든 기존 파일에 대해 B를 MB에서 잰다 — `git show "$MB:<path>" | wc -l` — 결과를 `docs/_local/topics/item-trade-command/line-baseline.txt`(`<path> <B>` 한 줄씩)에 기록한다. 각 Story 끝에 그 Story가 바꾼 기존 파일마다 `wc -l < <path>` ≤ B + N(스펙 §3.8 표 그대로)을 확인한다. N은 토픽 전체 누적치다. 새 파일(테스트 포함)은 모두 400줄 미만, 코드 파일은 800줄 이하. 스펙 §3.1의 새 파일별 상한(`tradeCommands.ts` < 90, `tradeEvents.ts` < 60, `items/trade.ts` < 160, `handlers/trade.ts` < 200, `tradeDeps.ts` < 60, `interpretTradeCommand.ts` < 60, `describeTradeEvent.ts` < 50, `item-trade.md` < 220)을 함께 지킨다.
- **P-A 추가 전용**: 기존 파일은 줄 추가만 한다. 각 Story 끝에 `git diff --numstat "$MB" -- <바꾼 기존 파일>`의 삭제 열이 아래 기대 삭제 수와 같아야 한다(표에 없는 기존 파일은 0). 기대 수는 develop 0abe8435 파일을 읽어 산정했다.

  | 파일 | 기대 삭제(누적) | 사유 |
  |---|---|---|
  | `packages/shared/src/protocol/version.ts` | 1 | `PROTOCOL_VERSION = 68` 줄 |
  | `packages/shared/src/protocol/version.test.ts` | 2 | 테스트 이름 줄(:5) + 단언 줄(:6) |
  | `packages/shared/src/protocol/index.test.ts` | 1 | :97 번호 단언 |
  | `docs/specs/transport-protocol.md` | 2 | 기존 "직전 bump" 행(:33)의 맨 앞 단어 → "그 전 bump", :31 `PROTOCOL_VERSION = 68` 숫자(계획 정정: 번호를 올리면 틀린 문장이 된다) |
  | `docs/specs/shop-commands.md` | 2 | :273·:275 "교환 명령은 없다"·범위 밖 서술(계획 정정: 구현으로 틀린 문장이 된다) |
  | `docs/specs/growth-personal-commands.md` | 1 | :766 "교환은 아직 포트에 없다"(계획 정정) |
  | `docs/specs/economy.md` | 1 | :129 "trade 물물교환 미이식"(계획 정정) |
  | `docs/specs/command-line-verbs.md` | 1 | 남는 passthrough 표 #343 행(:147) 삭제 |
  | `docs/specs/items-equipment.md` | 1 | :605 "거래(trade 물물교환)는 보류." → `item-trade.md` 링크 |
  | `docs/specs/item-give.md` | 2 | 머리글 :3 "`교환`·…은 범위 밖" 문장, §범위 밖 :151 "`교환`(캐릭터 임무 비트가 … 선행 결정 필요)" 구. :158 D1 결정 행은 당시 결정 기록이라 바꾸지 않는다 |
  | `docs/specs/item-burn-appraise.md` | 2 | 머리글 :3 "`교환`은 범위 밖이다", §범위 밖 :180 "`교환`(trade)은 후속 토픽이다(…)" |
- **P-F 동결**: 스펙 §3.8 동결 파일은 MB 대비 diff 0이다. 먼저 경로 존재를 확인한다(없는 경로는 diff가 조용히 통과하므로).
  ```bash
  for p in packages/shared/src/schema packages/shared/src/worldGraph.ts \
    packages/server/src/world/markCharacterDirty.ts packages/server/src/world/markCharacterDirty.test.ts \
    packages/server/src/world/hexFlags.ts packages/server/src/world/roomTargetResolvers.ts \
    packages/server/src/world/creatureFactory.ts packages/server/src/repo packages/server/src/save \
    packages/server/src/items/drop.ts packages/server/src/items/objectTemplate.ts \
    packages/server/src/items/toOwnedObject.ts packages/server/src/items/inventoryOrder.ts \
    packages/server/src/items/flagTransitions.ts packages/server/src/items/renameRemember.ts \
    packages/server/src/items/taxonomy.ts packages/server/src/items/give.ts packages/server/src/items/incinerate.ts \
    packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts \
    packages/server/src/ws/itemCommandDeps.ts packages/server/src/ws/merchantDeps.ts \
    packages/server/src/ws/merchantGates.ts packages/server/src/ws/giveDeps.ts \
    packages/server/src/ws/incinerateDeps.ts packages/server/src/ws/observerBroadcast.ts \
    packages/server/src/ws/mongoSocketHarness.testutil.ts packages/server/src/ws/wsTestClient.testutil.ts \
    packages/server/src/ws/handlers/itemHandlerCommon.ts packages/server/src/ws/handlers/shopTrade.ts \
    packages/server/src/ws/handlers/merchantCommand.ts packages/server/src/ws/handlers/give.ts \
    packages/server/src/ws/handlers/incinerate.ts packages/server/src/ws/handlers/get.ts \
    packages/server/src/combat packages/port data/world \
    packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts \
    packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/argForms.ts \
    packages/client/src/commandLine/interpretGiveCommand.ts packages/client/src/components/streamChannel.ts \
    packages/client/src/components/describeStatusSheet.ts packages/client/src/components/EventLog.tsx \
    packages/client/src/transport/wsClient.ts docs/specs/persistence.md; do
    git ls-tree -r --name-only "$MB" -- "$p" | grep -q . || echo "MISSING $p"; done
  git ls-tree -r --name-only "$MB" -- ':(glob)packages/server/src/items/get*.ts' | grep -q . || echo "MISSING items/get*.ts"
  ```
  `MISSING` 줄이 나오면 그 경로를 스펙과 대조해 실제 경로로 고친 뒤 보고한다(이름이 바뀐 파일을 조용히 빼지 않는다). 이어서 위 경로 전부 + `':(glob)packages/server/src/items/get*.ts'`로 `git diff --exit-code "$MB" -- <경로 나열>`이 출력 없이 exit 0이어야 한다.
- **P-G 금지 패턴**: 추가 줄 한정 `-E` grep. 일치가 없어야 하는 검사는 "출력 0, exit 1"로 판정한다.
  - `added -- packages | grep -nE 'console\.log|: any\b|as any\b|@ts-ignore|\.only\('` → 출력 0, exit 1
  - `added -- packages | grep -nE 'Math\.random|Date\.now'` → 출력 0, exit 1(교환은 굴림이 없고 시각은 deps `now`만)
  - `added -- packages/server | grep -nE 'markCharacterDirty|releaseStealth'` → 출력 0, exit 1(캐릭터 마킹·은신 해제 없음, D6·D10)
- **P-T 기존 테스트 수정 허용 목록**(스펙 §3.8 그대로 + 실제 파일 대조): `packages/shared/src/protocol/version.test.ts`(이름·단언 2줄), `packages/shared/src/protocol/index.test.ts`(:97 1줄), `packages/client/src/components/combatLogFilter.test.ts` `EXPECTED`(`'item:incinerateObserved': false,` :119 뒤 2행)·`FIXTURES`(`'item:incinerateObserved'` 객체 :569 시작 블록 닫는 줄 뒤 두 객체), `packages/client/src/components/streamChannel.test.ts` `EXPECTED`(`'item:incinerateObserved': 'game',` :81 뒤 2행 `'game'`), `packages/client/src/transport/errorLifetime.test.ts` 갱신 목록(`'item:incinerated',` :57 뒤 `'item:traded',` 1행)·비갱신 목록(`'item:incinerateObserved',` :166 뒤 `'item:tradeObserved',` 1행). 실제 파일 grep(`'item:incinerateObserved'`·`'progress:statUpgraded'` 출현 위치) 결과 이 밖에 고쳐야 할 기존 전수 표는 없다(계획 추가 0건). 서버에는 명령 타입 전수 표가 없다.
- **P-X 목록 밖 기존 테스트**: P-T 밖의 기존 테스트가 깨지면 그 테스트를 고치지 않는다. 커밋하지 않고 멈춰 깨진 테스트·원인을 보고한다.
- **P-V 재번호**: 병행 토픽 `user-finger-lookup`(#347 사용자정보)도 PROTOCOL 69를 쓴다. 나중에 병합하는 쪽이 develop 병합 뒤 70으로 다시 매긴다 — `version.ts` 이력 문단(두 문단 모두 보존)과 상수, `version.test.ts` 이름·단언 2줄(기대 삭제 2 유지), `index.test.ts` 번호 단언, `transport-protocol.md` 상단 bump 행(먼저 병합된 쪽의 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 "직전 bump" 행을 그 위에 둔다), 아래 변경 이력 목록은 기존 줄을 모두 보존하고 새 줄을 더한다. 재번호 뒤 문구의 "병합 직전 develop(N) + 1"도 실제 값으로 고친다.
- **P-B bump 행 세 줄 검사**(Story 5 끝, P-V 재번호 뒤):
  1. `grep -cE '^- (직전|그 전) bump' docs/specs/transport-protocol.md` = `git show "$MB:docs/specs/transport-protocol.md" | grep -cE '^- (직전|그 전) bump'` + 1
  2. `grep -cE '^- 직전 bump' docs/specs/transport-protocol.md` = 1
  3. 파일의 둘째 bump 행이 MB의 "직전 bump" 행에서 맨 앞 `직전`만 `그 전`으로 바꾼 원문과 바이트 단위로 같다: `diff <(grep -E '^- (직전|그 전) bump' docs/specs/transport-protocol.md | sed -n 2p) <(git show "$MB:docs/specs/transport-protocol.md" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')` 출력 0, exit 0
- **P-M develop 병합**: develop이 앞서면 Story 경계(작업 트리 깨끗)에서만 `git merge --no-commit origin/develop`로 병합하고, 충돌은 두 쪽 내용을 모두 남긴 뒤 병합 커밋을 만든다. 병합 뒤 P-0으로 MB를 다시 구하고 P-L의 B를 다시 재서 `line-baseline.txt`를 덮어쓴다. 스펙 §3.8의 삽입 자리 행 번호도 다시 잰다(자리 기준은 "태워·소각 항목 바로 뒤", D14). 번호가 겹치면 P-V를 따른다.
- **공통 검증**: 각 Story 끝에 루트 `pnpm type-check`·`pnpm lint`·`pnpm test`가 통과한다. 기존 파일은 바꾼 줄만 포맷한다(파일 전체 prettier 금지).

## Story List

### [x] Story 1: 교환 와이어 명령·이벤트·문구 표와 프로토콜 번호
- **Type**: tdd
- **Goal**: `item:trade`·`item:traded`·`item:tradeObserved`와 원문 문구 표 `TRADE_TEXT`를 공유 프로토콜에 더하고 `PROTOCOL_VERSION`을 69로 올리며, 공유 union 확장으로 깨지는 클라이언트 전수 분류 행을 함께 더한다(G1·G3 와이어, D4·D8·D11·D14).
- **Tasks**:
  - [x] T1.1 — Write failing schema and text tests for the trade wire
    - 새 `packages/shared/src/protocol/tradeCommands.test.ts`: `item:trade{target, trader}` 통과, `ordinal`·`traderOrdinal` 1·99 통과·0·100 거부, 이름 0자·33자 거부·32자 통과, `id` 통과, 여분 키(`objectId` 등) 거부(strict), `target`·`trader` 누락 거부
    - 새 `packages/shared/src/protocol/tradeEvents.test.ts`: `item:traded{traderName, itemName, rewardName}` — `rewardName` null·문자열 통과, 빈 이름 거부, 여분 키 거부. `item:tradeObserved{actor, traderName, itemName}` — `actor` occupantRef 형태, 여분 키 거부
    - 새 `packages/shared/src/protocol/tradeWire.test.ts`: `clientCommandSchema`·`serverEventSchema`(또는 해당 union) 경유 파싱, `TRADE_TEXT` 원문 대조 — 스펙 §3.3 표의 모든 키(`noArgs`·`usage`·`notHere`·`notTrader(m)`·`notCarried`·`named`·`noStock(m)`·`notWanted(m)`·`questReward`·`thanksNoReward(m,i)`·`nothingToGive`·`thanks(m,i)`·`repay(r)`·`gives(m,r)`·`observed(a,m,i)`)를 원문 문자열로 단언(조사 병기 `과(와)`·`은(는)`·`이(가)`, 고정 조사 `가`·`를`·`로`, `"갖고있지"`·`"하고싶습니다"`·`"줄게"` 띄어쓰기, 큰따옴표 포함)
  - [x] T1.2 — Create tradeCommands.ts with itemTradeCommandSchema and TRADE_TEXT
    - `packages/shared/src/protocol/tradeCommands.ts`(< 90줄). 명령 형태는 `item:give`와 같은 두 지목 형태(이름 1..32자, 서수 1..99, `id?`). `TRADE_TEXT`는 앞뒤 `\n`만 뺀 원문, 인자 있는 키는 함수
  - [x] T1.3 — Create tradeEvents.ts with the traded and tradeObserved schemas
    - `packages/shared/src/protocol/tradeEvents.ts`(< 60줄). 이름 필드는 `z.string().min(1)`(이름 금지 문자 refine 없음), `rewardName: z.string().min(1).nullable()`, `actor`는 `incinerateEvents.ts` 선례대로 occupantRef 형태. correlationId 없음
  - [x] T1.4 — Register the schemas after the incinerate entries in commands, events, index
    - 스펙 §3.8 자리: `commands.ts` import(:23 뒤) 1줄·union(:567 뒤) 주석 1 + 1줄, `events.ts` import(:40 뒤) 1줄·union(:634 뒤) 주석 1 + 2줄, `index.ts` `} from './incinerateEvents.js'`(:222) 뒤 export 블록 둘
  - [x] T1.5 — Bump PROTOCOL_VERSION to 69 with a history paragraph
    - `version.ts` 이력 주석 69 문단(`item:trade`·`item:traded`·`item:tradeObserved`, 판별 union variant 셋) + 상수. `version.test.ts` 테스트 이름·단언 2줄, `index.test.ts` :97 단언 1줄
  - [x] T1.6 — Add client classification rows for the two new events
    - `packages/client/src/transport/errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `'item:incinerateObserved': false,`(:80) 뒤 주석 1 + `'item:traded': true`·`'item:tradeObserved': false`
    - `packages/client/src/components/combatLogFilter.ts` `COMBAT_LOG_TYPES`: `'item:incinerateObserved': false,`(:152) 뒤 주석 1 + 두 키 `false`
    - P-T의 클라이언트 전수 표 테스트 4곳(`combatLogFilter.test.ts` EXPECTED·FIXTURES, `streamChannel.test.ts` EXPECTED, `errorLifetime.test.ts` 두 목록)에 P-T 자리대로 행 추가. `streamChannel.ts`는 바꾸지 않는다(희소 표 기본값 `game`)
- **Completion Criteria**:
  - [x] T1.1 새 테스트가 T1.2~T1.4 전에 실패하고 후에 통과한다: `pnpm --filter shared exec vitest run src/protocol/tradeCommands.test.ts src/protocol/tradeEvents.test.ts src/protocol/tradeWire.test.ts` exit 0
  - [x] `pnpm --filter shared exec vitest run src/protocol/version.test.ts src/protocol/index.test.ts` exit 0, `grep -n '69' packages/shared/src/protocol/version.test.ts`가 이름 줄과 단언 줄 2줄을 출력한다
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts src/components/streamChannel.test.ts` exit 0
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과(클라이언트 전수 `Record` 누락 없음), P-T 밖 기존 테스트 수정 0(P-X)
  - [x] 삭제 수: `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, 그 밖에 이 Story가 바꾼 기존 파일 0(P-A)
  - [x] 줄 수: `commands.ts` ≤ B+3, `events.ts` ≤ B+4, `index.ts` ≤ B+16, `version.ts` ≤ B+4, `version.test.ts`·`index.test.ts` = B, `combatLogFilter.ts`·`errorLifetime.ts` ≤ B+3, `combatLogFilter.test.ts` ≤ B+16, `streamChannel.test.ts`·`errorLifetime.test.ts` ≤ B+2, 새 파일 상한(P-L)
  - [x] `streamChannel.ts`·`wsClient.ts` 포함 P-F 동결 diff 0, P-G 출력 0
- **Done**: e3ad04d8358eaf3e2543f3c8ce441b1fd95eb49b
- **Commit**: `feat(shared): 교환 명령·이벤트와 원문 문구 표를 와이어에 더한다`
  ```
  item:trade(아이템·몬스터 두 지목), item:traded(보상 이름 null이면
  줄 것 없음), item:tradeObserved와 원문 문구 표 TRADE_TEXT를 더한다.
  판별 union variant로 구버전이 거부해 PROTOCOL_VERSION을 올린다.
  클라이언트 오류 해제·전투 로그 분류 행을 함께 더한다.

  Refs #343
  Refs #206
  ```

### [x] Story 2: 교환 순수 판정 — 일치 칸·닳음·임무 보상
- **Type**: tdd
- **Goal**: `judgeTrade`·`isTrader`·`findTradeSlot`·`isWornOut`이 T4·T6~T12 판정 순서와 의도된 일치 칸 정의(칸 i → 보상 칸 i+5)를 입력 불변·굴림 없이 재현한다(G1, D3·D5·D7).
- **Tasks**:
  - [x] T2.1 — Write the origin-line table tests for judgeTrade
    - 새 `packages/server/src/items/trade.test.ts`: 스펙 §3.10 대조 표의 판정 행(T4·T6·T7·T8·T9·T10·T11·T12 자리·T13·중복 칸)을 `it.each`로, 행 이름에 `// command10.c:<줄>`. T7은 `carry` 전부 0·음수만·키 부재, T8 네 경우, T9 다섯 경우(10/100·11/100·0/0 비MISC·0/0 MISC·불일치), T12는 보상 `questnum` 5 → `quest-reward`, T11은 `{kind:'reward-missing', rewardObjnum}`
    - 경계: `carry` 길이 10 미만(누락 칸 0 취급), 원하는 칸 5개 모두 사용, 판정 순서(ONAMED이면서 `carry` 전부 0 → `named`가 먼저)
  - [x] T2.2 — Write property tests for findTradeSlot and input immutability
    - 새 `packages/server/src/items/trade.property.test.ts`: 중복·빈칸 없는 임의 `carry`에서 원본 알고리즘 직역(테스트 안 참조 구현, §1.1.2 코드)과 `findTradeSlot` 결과가 같다. 임의 입력에서 `judgeTrade`가 입력 객체를 바꾸지 않는다(깊은 동등 + 참조 비교)
  - [x] T2.3 — Implement items/trade.ts with judgeTrade and helpers
    - 새 `packages/server/src/items/trade.ts`(< 160줄), 스펙 §3.2. 입력 `{ creature, object, templates }`만 받는다(관찰자 플래그 없음). `isTrader(creature)`를 따로 내보낸다(§3.5 2단계). MTRADE는 `world/hexFlags.ts`, ONAMED는 `items/renameRemember.ts`, MISC는 `items/taxonomy.ts`에서 import만 한다(동결). `isWornOut`은 `Math.trunc(shotsmax / 10)`, 임무 판정 `questnum > 0`. rng·시계 없음
- **Completion Criteria**:
  - [x] T2.1·T2.2 새 테스트가 T2.3 전에 실패하고 후에 통과한다: `pnpm --filter server exec vitest run src/items/trade.test.ts src/items/trade.property.test.ts` exit 0
  - [x] 대조 표 행 이름에 원본 줄 번호가 모두 있다: `:695`·`:709`·`:714`·`:733`·`:743`·`:746`·`:756`·`:758`·`:762` 각각 `grep -c '<번호>' packages/server/src/items/trade.test.ts` ≥ 1
  - [x] `added -- packages/server/src/items/trade.ts | grep -nE 'observerFlags|mrand|now\('` 출력 0, exit 1(관찰자 플래그·굴림·시계 없음)
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과, 새 파일 커버리지 80% 이상, P-T 밖 기존 테스트 수정 0(P-X)
  - [x] `items/trade.ts` < 160줄, 테스트 파일 각 < 400줄(P-L), 기존 파일 변경 0(P-A)
  - [x] `hexFlags.ts`·`renameRemember.ts`·`taxonomy.ts`·`worldGraph.ts` 포함 P-F 동결 diff 0, P-G 출력 0
- **Done**: f2fff558db822a60b21c401026dfda45aa926366
- **Commit**: `feat(server): 교환 일치 칸·닳음·임무 보상 판정 순수 규칙을 더한다`
  ```
  judgeTrade가 원본 trade의 교역 몬스터·명명 아이템·판매 목록·일치 칸·
  닳음·짝 칸·보상 템플릿·임무 보상 판정을 원본 순서대로 낸다. 일치 칸은
  이름과 첫 별칭이 같은 첫 원하는 칸 i이고 보상은 칸 i+5다. 임무 보상은
  임무 체계가 없어 거부 갈래로 둔다.

  Refs #343
  Refs #206
  ```

### [x] Story 3: 교환 핸들러·deps와 라우터 등록
- **Type**: tdd
- **Goal**: `createTradeHandler`가 §3.5 단계 0~8을 따라 거부·내놓기만·보상 교환을 처리하고 "더하는 쪽 먼저" 마킹 순서로 소지품을 바꾸며, 라이브 서버에 등록된다(G1·G2·G3 서버, D6·D7·D9·D10·D13).
- **Tasks**:
  - [x] T3.1 — Write handler tests for rejection order, responses, and marking
    - 새 `packages/server/src/ws/handlers/trade.test.ts`: §3.10 대조 표 T3~T13 행을 응답·마킹으로 단언. T3(몬스터 없음 / 같은 이름 사람만 / MINVIS + PDINVI 없음) → `notHere`, T4는 아이템이 없어도 `notTrader`(T5보다 먼저, 디버그 줄 없음), T5(착용 중만 일치 / OINVIS + PDINVI 없음) → `notCarried`, 거부 → `error{rule_rejected, 원문, correlationId: id}` 1건·register 0·마킹 0, 라이브 미등록 → `error{internal}`, T11 → `error{internal}`·로그 1건·상태 0, `toOwnedObject` 실패 → `error{internal}`·상태 불변. T10 → `[inventory:removed, item:traded{rewardName:null}]` + 관찰 1건, T13 → `[inventory:removed, inventory:added{item,index}, item:traded{rewardName}]` + 관찰 `item:tradeObserved{itemName: 내놓은}`. 투명 행위자를 못 보는 관찰자 건너뜀, `world:room` 미전송
    - 경계: 서수 1·99, 같은 아이템 두 개 중 서수 2 지목, 보상 삽입 위치(`insertByInventoryOrder`), 내용물 있는 컨테이너를 내놓으면 툼스톤 1건
    - 새 `packages/server/src/ws/handlers/trade.property.test.ts`: 거부면 소지품 참조 동일·register 0·마킹 0, 성공이면 새 소지품 = 이전 − 내놓은 1건 + (보상 0|1건), 다른 항목 참조 동일, `_id` 중복 없음, 보상 `_id` = `newObjectId` 값, `markObjectDirty(보상)` 최대 1회가 `markObjectDeleted(내놓은)` 1회보다 앞, 캐릭터 마킹 0회, `markObjectDirty` 문서 = register된 소지품의 보상 문서
    - 새 `packages/server/src/ws/handlers/tradeMarkOrder.test.ts`(실 `DirtyTracker`): 앞 명령이 같은 키를 대기시켜도 보상 upsert → 내놓은 툼스톤 순서(꼬리 이동), T10은 툼스톤 1건
  - [x] T3.2 — Implement createTradeHandler and TradeHandlerDeps
    - 새 `packages/server/src/ws/handlers/trade.ts`(< 200줄), 스펙 §3.4 타입·§3.5 단계. 동결 해석기는 실제 시그니처대로 호출한다 — `resolveRoomCreature(room, trader, flags, traderOrdinal)`(`observerFlags` 셋째, `ordinal` 넷째), `resolveUnwornTarget(inventory, { kind: 'name', query: target, ordinal }, flags)`. 2단계는 `isTrader`를 먼저 부른다. 거부 사유 → `TRADE_TEXT` 문구는 `Record`로 전수 강제. 보상 생성은 `instantiateObjectTemplate` → `toOwnedObject({...item, contains: []}, 행위자, newObjectId(), purchaseTransition)`, 소지품 갱신은 `insertByInventoryOrder(withoutObject(inv, 내놓은), 보상)`를 한 동기 블록에서 register → `markObjectDirty` → `markObjectDeleted`. 관찰은 `actorObservedFor`로 거른다. 은신 해제·대기·무게·개수 판정 없음
  - [x] T3.3 — Add assembleTradeDeps and register the handler in the router
    - 새 `packages/server/src/ws/tradeDeps.ts`(< 60줄): `assembleTradeDeps(castDeps, itemDeps, objectTemplates)`가 인스턴스를 참조 그대로 싣는다(`assembleMerchantDeps` 선례). 새 `packages/server/src/ws/tradeDeps.test.ts`(참조 동일 단언)
    - `router.ts`: import `IncinerateHandlerDeps`(:51) 뒤 2줄, 필드 `incinerate?`(:181-182) 뒤 주석 1 + `trade?` 1줄, 등록 `incinerate` 블록(:351-353) 뒤 3줄. `commandRegistryDeps.ts`: import(:9 뒤) 1줄, `incinerate:`(:113) 뒤 `trade:` 1줄(`wiring.objectTemplates` 사용)
    - 새 `packages/server/src/ws/router.trade.test.ts`: 묶음이 있을 때만 `item:trade` 등록
  - [x] T3.4 — Add the live-world integration test over a real socket
    - 새 `packages/server/src/ws/tradeLiveWorld.integration.test.ts`(`buildMongoSocketApp`의 `rooms`·`objectTemplates` 인자, 하네스 testutil 동결, `forgeLiveWorld.integration.test.ts` 선례): 스펙 §3.10 ①~⑤ 순서 그대로 — '허준'(원하는 A·B, 보상 R·0), '선녀'(원하는 C → 보상 Q, `questnum` 5), MTRADE 없는 '문지기'. ① A가 아이템 A 교환 → 세 이벤트, B가 `item:tradeObserved` 1건 ② 아이템 B → `rewardName: null` ③ C를 '선녀'에게 → `questReward`, 소지품 불변 ④ '문지기' → `notTrader` ⑤ 연결 종료 뒤 objects 컬렉션: 내놓은 A·B 문서 없음, R 문서 owner = A, C 문서 그대로, 재접속 소지품 동일
- **Completion Criteria**:
  - [x] T3.1 새 테스트가 T3.2 전에 실패하고 후에 통과한다: `pnpm --filter server exec vitest run src/ws/handlers/trade.test.ts src/ws/handlers/trade.property.test.ts src/ws/handlers/tradeMarkOrder.test.ts src/ws/tradeDeps.test.ts src/ws/router.trade.test.ts` exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/tradeLiveWorld.integration.test.ts` exit 0
  - [x] `added -- packages/server/src/ws/handlers/trade.ts | grep -nE "type: 'world:room'"` 출력 0, exit 1
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과, 새 파일 커버리지 80% 이상, P-T 밖 기존 테스트 수정 0(P-X)
  - [x] 줄 수: `router.ts` ≤ B+7, `commandRegistryDeps.ts` ≤ B+2, 두 파일 삭제 0(P-A), 새 파일 상한(P-L)
  - [x] `liveWorldWiring.ts`·`itemCommandDeps.ts`·`merchantDeps.ts`·`roomTargetResolvers.ts`·`drop.ts`·`objectTemplate.ts`·`toOwnedObject.ts`·`inventoryOrder.ts`·`itemHandlerCommon.ts`·`observerBroadcast.ts`·`mongoSocketHarness.testutil.ts`·`repo/`·`save/` 포함 P-F 동결 diff 0, P-G 출력 0
- **Done**: 4cd32a2d090f99a671ef88662e50fce909fe6a78
- **Commit**: `feat(server): 교환 핸들러와 deps를 더해 라우터에 등록한다`
  ```
  교환 핸들러가 몬스터 지목·교역 몬스터·아이템 지목을 원본 순서로 해석하고
  판정 결과에 따라 거부하거나 내놓은 아이템을 없애고 보상 새 인스턴스를
  소지품에 넣는다. 한 동기 블록에서 보상 upsert를 내놓은 아이템 툼스톤보다
  먼저 마킹해 중단 시 아이템이 사라지지 않는다. 관찰자에게 교환을 알린다.

  Refs #343
  Refs #206
  ```

### [x] Story 4: 입력란 `교환`과 결과 문구 표시
- **Type**: tdd
- **Goal**: 입력란 `<아이템> <몬스터> 교환`이 로컬 거부(T1·T2·서수 범위 밖) 또는 `item:trade`가 되고, `item:traded`·`item:tradeObserved`가 원문 문구로 보인다(G3, D12).
- **Tasks**:
  - [x] T4.1 — Write failing input-line tests for interpretTradeCommand
    - 새 `packages/client/src/commandLine/interpretTradeCommand.test.ts`: 인자 0개 → `noArgs`, 1개 → `usage`, 2개 → `item:trade{target, trader}`, 3개 이상은 셋째 이후 무시, 서수 1 생략·99 전달, 몬스터 서수 범위 밖 → `notHere`, 아이템 서수 범위 밖 → `notCarried`, 둘 다 범위 밖이면 `notHere`가 먼저, 32자 절단, `모두`·냥 형식은 이름, `교` 한 글자는 `교란`(circle)으로 풀림. 로컬 거부 문구가 `TRADE_TEXT` 값과 같다
    - 새 `packages/client/src/commandLine/interpretTradeCommand.property.test.ts`: 동사가 `교환`인 임의 줄(유니코드·공백·서수 섞음) → 로컬 거부이거나 `clientCommandSchema` 통과 `item:trade`(`bad_payload` 없음)
  - [x] T4.2 — Implement interpretTradeCommand and add the trade HANDLERS row
    - 새 `interpretTradeCommand.ts`(< 60줄): `TRADE_LOCAL_REJECT`는 `TRADE_TEXT`를 참조한다(문자열 리터럴 재작성 금지), 두 인자를 `toArgNameForm`으로 접는다
    - `interpretCommandLine.ts`: import(:25 뒤) 1줄, `HANDLERS` `['burn', …]`(:59) 뒤 `['trade', interpretTradeCommand]` 1행
  - [x] T4.3 — Add describeTradeEvent and wire it into describeEvent
    - 새 `packages/client/src/components/describeTradeEvent.ts`(< 50줄)·`describeTradeEvent.test.ts`: §3.7 세 갈래 문구가 `TRADE_TEXT` 함수 결과(줄 단위)와 같다, 다른 이벤트 → `undefined`
    - `describeEvent.ts`: import(:162 뒤) 1줄, `incinerateText` 분기(:264-265) 뒤 2줄
- **Completion Criteria**:
  - [x] T4.1·T4.3 새 테스트가 구현 전 실패, 후 통과: `pnpm --filter client exec vitest run src/commandLine/interpretTradeCommand.test.ts src/commandLine/interpretTradeCommand.property.test.ts src/components/describeTradeEvent.test.ts` exit 0
  - [x] `added -- packages/client/src/commandLine/interpretTradeCommand.ts | grep -nE '교환하시려구요|사용법:|여기 없습니다|갖고 있지 않습니다'` 출력 0, exit 1(문구 리터럴 없음, `TRADE_TEXT` 참조)
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과, P-T 밖 기존 테스트 수정 0(P-X)
  - [x] 줄 수: `interpretCommandLine.ts` ≤ B+2, `describeEvent.ts` ≤ B+3, 두 파일 삭제 0(P-A, P-M 재측정 B 기준)
  - [x] `oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`·`interpretGiveCommand.ts`·`streamChannel.ts`·`EventLog.tsx`·`wsClient.ts` 포함 P-F 동결 diff 0, P-G 출력 0
- **Done**: 47b362064dec5ad0f6bd443c7749fbd0663f9bb3
- **Commit**: `feat(client): 입력란 교환을 와이어 명령으로 보내고 결과 문구를 표시한다`
  ```
  trade 동사가 아이템·몬스터 두 인자를 item:trade로 보낸다. 인자 부족과
  서수 범위 밖(몬스터 먼저)은 원문 문구로 로컬 거부한다. 교환 결과와
  관찰 이벤트는 원문 문구 표의 줄 단위 문구로 보인다.

  Refs #343
  Refs #206
  ```

### [ ] Story 5: 교환 기준 문서와 #343 완료 기록
- **Type**: config
- **Goal**: 기준 문서 `docs/specs/item-trade.md`를 새로 쓰고 관련 스펙·프로토콜 이력·용어집을 고쳐 #343 네 동사 이식 완료를 반영한다(D15·D17).
- **Tasks**:
  - [ ] T5.1 — Write docs/specs/item-trade.md as the trade reference document
    - < 220줄. 개요, 원본 판정 표(T1~T14), 순수 판정·일치 칸 정의, 서버 흐름(§3.5), 마킹 순서(D6), 와이어(§3.3 + `TRADE_TEXT` 표), 입력란, 표시, 알려진 차이(§3.9 표), 범위 밖(§5, 임무 체계 후속 이슈 링크 자리), 유효한 결정(D1~D17 중 구현에 남는 것), 테스트 위치
  - [ ] T5.2 — Record the 69 bump in transport-protocol.md
    - 기존 "직전 bump" 행(:33) 맨 앞 단어만 "그 전 bump", 그 위에 새 "직전 bump(68 → 69, 프로토콜 v69)" 행(병합 직전 develop(68) + 1, 상세는 `item-trade.md`), 아래 변경 이력 목록에 1줄(기존 줄 보존)
  - [ ] T5.3 — Update related specs and glossary for completed trade command
    - `command-line-verbs.md` 남는 passthrough 표 #343 행(:147) 삭제. :148 #347 행과 :154 문장은 바꾸지 않는다(병행 토픽 몫)
    - `save-policy.md` 마킹 순서 표 `줘 — 금화(#343)` 행(:242) 뒤 `교환(#343)` 1행: `markObjectDirty(보상)` → `markObjectDeleted(내놓은 아이템)`, 캐릭터 마킹 없음
    - `items-equipment.md:605`·`item-give.md:3·:151`·`item-burn-appraise.md:3·:180`의 교환 범위 밖 서술을 `item-trade.md` 링크로(문장 정정, 줄 수 불변)
    - `docs/glossary.md`에 `교환` 1행
- **Completion Criteria**:
  - [ ] `test -f docs/specs/item-trade.md` exit 0, `wc -l < docs/specs/item-trade.md` < 220, `grep -c 'command10.c' docs/specs/item-trade.md` ≥ 1
  - [ ] 남는 passthrough 표의 `#343` 행이 없다: `grep -nE '^\| #343' docs/specs/command-line-verbs.md` 출력 0, exit 1
  - [ ] `grep -n '보류' docs/specs/items-equipment.md | grep -n 'trade'` 출력 0, exit 1, `grep -c 'item-trade.md' docs/specs/items-equipment.md docs/specs/item-give.md docs/specs/item-burn-appraise.md`가 세 파일 모두 ≥ 1
  - [ ] `grep -c '교환(#343)' docs/specs/save-policy.md` = 1, `grep -c '교환' docs/glossary.md` ≥ 1
  - [ ] P-B 세 줄 검사 통과
  - [ ] 삭제 수(계획 정정 반영): `transport-protocol.md` 2, `shop-commands.md` 2, `growth-personal-commands.md` 1, `economy.md` 1, `command-line-verbs.md` 1, `items-equipment.md` 1, `item-give.md` 2, `item-burn-appraise.md` 2, `save-policy.md`·`glossary.md` 0(P-A)
  - [ ] 줄 수: `transport-protocol.md` ≤ B+2, `command-line-verbs.md` ≤ B+0, `save-policy.md`·`glossary.md` ≤ B+1, `items-equipment.md`·`item-give.md`·`item-burn-appraise.md` ≤ B+0(P-L)
  - [ ] `docs/specs/persistence.md` diff 0(P-F), `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Commit**: `docs(specs): 교환 기준 문서를 더하고 #343 네 동사 이식 완료를 기록한다`
  ```
  교환(trade) 기준 문서를 새로 쓰고 프로토콜 이력, 남는 passthrough 표,
  마킹 순서 표, 아이템·줘·태워 문서의 범위 밖 서술, 용어집을 함께 맞춘다.
  임무 보상 교환은 임무 체계 후속 이슈로 넘긴다.

  Closes #343
  Refs #206
  ```

## Follow-up Candidates
- **임무 체계 이식(새 이슈, PR 때 생성 — D3·D17·§6 Q1)**: 캐릭터 임무 비트 선택 필드(`quests`, 스키마 v8 유지 선택 필드 선례), `quest_exp` 표, `add_prof`(무기 숙련·마법 영역 저장 필드), 줍기 임무 갈래(#222 D5 `not-yet` 해제), 교환 T12~T14(이 토픽의 `quest-reward` 거부 해제), 대화 행동 4(#347 `talk`와 연계), 정보 화면 임무 줄(`info-commands.md` H-D5). 이슈 생성 뒤 `item-trade.md` 범위 밖 절에 링크한다.
- **#343 진행 표 정리(PR 때)**: 3행(item-trade-command)을 완료로 고치고 "임무 비트 선행 조건" 서술을 §1.1 정정대로 바꾼다.
- **데이터 결함**: 템플릿 410 `해골 병사`(보상 749 없음, 미배치)·494(보상 384 없음, 미배치)의 누락 템플릿은 변환기·월드 데이터 범위라 이 토픽에서 고치지 않는다(§5).
