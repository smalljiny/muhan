# Implementation Plan: info-compare-status-time

## Overview
원본 정보 명령 `비교`(obj_compare)·`상태`(enemy_status)·`시간`(prt_time)을 웹 명령으로 연결한다. shared에 단일 명령 `info:query`와 단일 이벤트 `info:result`(둘 다 `action` 판별 유니온, 스펙 §3.3)를 더하고, `PROTOCOL_VERSION` bump는 다른 토픽과의 충돌을 줄이려고 Story 하나로 따로 둔다. 서버는 판정을 순수 함수(`packages/server/src/info/`)로 두고 핸들러는 라이브 조회·리졸버 호출·이벤트 조립만 한다. 의존 조립은 새 모듈 `ws/infoDeps.ts`에 두고 `commandRegistryDeps.ts`에 한 줄만 더해 `liveWorldWiring.ts`(797줄)는 건드리지 않는다. 클라이언트는 새 모듈 `describeInfoEvent.ts`가 문구·체력 막대를 그리고 `interpretInfoCommand.ts`가 명령 줄을 해석한다. 마지막 Story에서 기준 문서를 갱신한다.

## Spec Reference
> Based on: `docs/topics/info-compare-status-time/spec.md`

## 설계 메모 (Story 공통)

### 계획 결정

| ID | 결정 | 근거 |
|----|------|------|
| P1 비교 탐색 범위 | **미착용 소지품만** 찾는다(`resolveUnwornObject`). 착용품만 이름이 맞으면 "당신은 그런 것을 갖고 있지 않습니다."로 거부한다. 스펙 Goal 2의 "미착용·착용"과 다르다 | 원본 `obj_compare`(command12.c:35)는 `find_obj(ply_ptr, ply_ptr->first_obj, …)`로 미착용 목록(`first_obj`)만 본다. `spec-decisions.md`에 착용품을 넓힌다는 결정이 없어 원본을 따른다(스펙 리뷰 지적 반영). 가시성 게이트(OINVIS·PDINVI)도 `find_obj`와 같은 `resolveUnwornObject`의 것을 그대로 쓴다 |
| P2 `info:result` compare 형태 | compare는 strictObject **하나**에 `kind: 'armor'\|'weapon'`, `minLevel: int\|null`, `perClass?: {…}\|null`을 두고 refine으로 스펙 §3.3의 두 모양을 강제한다: armor면 `perClass` 키가 없다, weapon이면 `perClass` 키가 있다(객체 또는 null), `perClass`가 객체면 `minLevel`은 null이다 | 판별 유니온은 같은 `action` 값을 두 멤버에 둘 수 없다. compare를 `kind`로 한 번 더 중첩하면 3단 유니온이 되어 `errorLifetime.test.ts`의 type 리터럴 수집(2단까지 펼침)이 깨진다. refine 객체는 판별 유니온 멤버로 쓸 수 있다(`commands.ts` 머리 주석의 Zod 4 근거) |
| P3 체력 막대 산술 | 스펙 §3.3 식을 JS 배정밀도로 계산한다(`Math.fround`로 `(float)` 캐스트를 흉내 내지 않는다) | creature.c:906 `(float)` 캐스트의 결과는 원본 빌드의 FPU 평가 방식(x87 확장 정밀도·SSE)에 따라 달라져 재현 대상을 정할 수 없다. 스펙이 식을 확정했다 |
| P4 시간 행 | 게임 시각 줄과 실제 시간 줄을 `\n`으로 이어 한 행으로 그린다(`info:result`가 pre-wrap 행이라 두 줄로 보인다) | 원본이 두 줄로 출력한다(command8.c:319·327). 이벤트 한 건은 로그 한 행이다(스펙 §3.2) |
| P5 체력 막대 색 | `EventLog`가 status 행의 `<li>`에 클래스 `hp-bar-<tier>`를 걸고, 같은 tier로 고른 글자색을 같은 `<li>`에 인라인 `style.color`로 건다. 색 값은 `EventLog.tsx`의 상수 표 하나(`HP_BAR_TIER_COLOR`: cyan `darkcyan`, green `green`, yellow `darkgoldenrod`, magenta `darkmagenta`, red `red`)에 둔다 | 클라이언트에 스타일시트(`.css`)도 `className` 사용처도 없다(`packages/client/src`에서 `.css` 파일·`className` 0건 확인). 클래스만 걸면 색이 보이지 않는다. 클래스는 스펙 §3.2의 계약 훅으로 남긴다 |
| P6 명령 줄 서수 범위 밖 | 비교·상태의 서수가 와이어 범위(1~99) 밖이면 보내지 않고 로컬 거부한다 — 비교 "당신은 그런 것을 갖고 있지 않습니다.", 상태 "그런것은 여기에 없습니다." | 문 명령(`interpretDoorCommand`)·몬스터 상점 선례. 상태는 원본이 실명 검사를 먼저 하지만 로컬 거부는 그 단계를 건너뛴다(문 명령 R7과 같은 종류의 차이) |
| P7 상관 키 | `info:query` 세 variant 모두 `id?: string`을 싣는다. 거부 `error`가 이 id를 반향하고 `info:result`는 상관 키를 싣지 않는다 | 모든 기존 명령의 공통 관례(스펙 §3.3은 id를 따로 적지 않았다) |
| P8 벽시계 | `realTimeMs`는 새 seam `wallClockMs: () => number`(프로덕션 `systemWallClockMs = () => Date.now()`)로 읽는다. 게임 시각은 이동 deps의 `tryMoveDeps.currentHour`(도망 핸들러와 같은 참조)를 쓴다 | 시전 deps의 `now`는 월드 틱, `wallClockSec`는 초 단위 내림이라 epoch ms를 줄 수 없다(`castWiring.ts`). 두 원재료 모두 기존 묶음에 있어 `liveWorldWiring.ts`를 바꾸지 않는다 |

### 원본 문구

- 원본 C 소스는 EUC-KR이다. 문구는 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command12.c | sed -n '28,80p'`, `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command8.c | sed -n '316,328p;1349,1375p'`로 디코딩해 그대로 옮긴다. 스펙 §1.1 표와 디코딩 결과가 다르면 디코딩 결과를 따르고 Story 보고서에 적는다.
- `%I%j "0"`(은/는)은 기존 착용 문구 선례(`equipMessages.ts`의 `장검은(는)`)대로 `은(는)`으로 병기한다.
- INVINCIBLE 이상의 직업별 두 줄(command12.c:63·65)은 스펙 표에 문구가 없다. 디코딩한 원문을 그대로 쓰고, 첫 줄 끝 `\n`은 행 안 줄바꿈이다. 숫자 자리는 순서대로 `perClass.fighter`(=`(d−7)×3`), `perClass.assassinThief`(=`(d−3)×3`), `perClass.paladinRanger`(=`(d−2)×3`), 둘째 줄 `perClass.others`(=`d×3`)다(`d`는 직업 보정 없는 `ndice×sdice+pdice` — INVINCIBLE 이상은 보정 대상 직업이 아니다).

### 파일 줄 수 상한(800줄)

| 파일 | 현재 | 이 계획의 변경 |
|------|------|----------------|
| `packages/server/src/ws/liveWorldWiring.ts` | 797 | 변경 없음(조립은 `infoDeps.ts` + `commandRegistryDeps.ts` 한 줄) |
| `packages/server/src/ws/fsm/sessionFsm.ts` | 798 | 변경 없음(명령 type별 목록이 없다 — `item:merchant`도 이 파일에 없다) |
| `packages/client/src/components/describeEvent.ts` | 702 | 위임 2줄 + import 1줄 + 머리 주석 1줄(문구는 `describeInfoEvent.ts`) |
| `packages/shared/src/protocol/commands.ts` | 659 | info:query 유니온 약 30줄 |
| `packages/shared/src/protocol/events.ts` | 684 | import·유니온 멤버 약 4줄(스키마 본체는 새 `infoEvents.ts`) |

### 다층 guard 테스트

거부 테스트는 검증 대상 guard 앞의 모든 guard를 통과하는 입력으로 쓴다. 게이트 순서:
- 비교: 라이브·방 해석 → 인자 없음(`target === ''`) → 미착용 소지품 해석 → 종류(무기·방어구 밖 거부).
- 상태: 라이브·방 해석 → 실명(PBLIND) → 인자 없음 → 방 몬스터 해석(`resolveRoomCreature`).
- 시간: 라이브·방 해석뿐.

### 기준선 비교

Story 5의 무변경 확인은 토픽 브랜치의 분기점 `BASE=$(git merge-base develop HEAD)`와 비교한다.

## Story List

### [x] Story 1: info:query 명령·info:result 이벤트 와이어 계약
- **Type**: tdd
- **Goal**: shared에 `info:query`(compare·status·time)와 `info:result`(compare·status·time) 계약을 스펙 §3.3대로 더하고, 클라이언트의 이벤트 분류표가 새 type을 분류해 전체 type-check가 통과하게 한다.
- **Tasks**:
  - [x] T1.1 — Write failing schema tests for info:query variants
    - 파일: `packages/shared/src/protocol/commands.info.test.ts`(`commands.merchant.test.ts` 선례)
    - 통과: `{type:'info:query',action:'compare',target:'장검'}`, `target:''`(빈 인자 허용), `target:'장검',ordinal:2`, `action:'status',target:'오크',id:'q1'`, `{type:'info:query',action:'time'}`
    - 거부: time에 `target` 또는 `ordinal`이 있음(strict), compare·status에 `target` 없음, `ordinal: 0`·`100`, `target` 33자, 알 수 없는 `action:'look'`
  - [x] T1.2 — Add info:query action-discriminated union to clientCommandSchema
    - 파일: `packages/shared/src/protocol/commands.ts`
    - `z.discriminatedUnion('action', [...])`를 `clientCommandSchema` 멤버로 둔다. 세 멤버 모두 `type: z.literal('info:query')`, `id: z.string().optional()`(P7)
    - compare·status: `target: z.string().max(COMMAND_TARGET_MAX)`(빈 문자열 허용, `world:door`의 `exit` 선례), `ordinal: targetOrdinalPayloadSchema.shape.ordinal`
    - 주석: 빈 target은 서버가 원본 문구로 거부한다, 이후 하위 토픽이 action을 늘린다(D3)
  - [x] T1.3 — Write failing schema tests for info:result in infoEvents.test.ts
    - 파일: `packages/shared/src/protocol/infoEvents.test.ts`
    - 통과: armor `minLevel:30`·`null`, weapon `minLevel:51,perClass:null`, weapon `minLevel:null,perClass:{fighter:27,assassinThief:39,paladinRanger:42,others:48}`, status `cells:0,tier:'red'`·`cells:15,tier:'cyan'`, time `gameHour:0`·`23`, `realTimeMs:1766188800000`
    - 거부(P2): armor에 `perClass` 키 있음, weapon에 `perClass` 키 없음, weapon `perClass` 객체 + `minLevel:48`, status `cells:16`·`-1`, `tier:'blue'`, `name:''`, time `gameHour:24`, `realTimeMs:-1`, 알 수 없는 키
  - [x] T1.4 — Add infoResultEventSchema in new infoEvents.ts
    - 파일: `packages/shared/src/protocol/infoEvents.ts`(`merchantEvents.ts` 선례 머리 주석: 본인에게만 1건, correlationId 없음, 거부는 `error{rule_rejected}`)
    - `z.discriminatedUnion('action', [compare(refine, P2), status, time])`, `tier`는 `z.enum(['cyan','green','yellow','magenta','red'])`
  - [x] T1.5 — Register info:result in serverEventSchema and protocol barrel
    - `events.ts` 유니온 멤버 1개 + import, `protocol/index.ts`에 `infoResultEventSchema` 재노출
  - [x] T1.6 — Classify info:result in client errorLifetime and combatLogFilter tables
    - `packages/client/src/transport/errorLifetime.ts`: `'info:result': true`(본인 조회 결과, `shop:list` 선례) + `errorLifetime.test.ts`의 포함 목록에 추가
    - `packages/client/src/components/combatLogFilter.ts`: `'info:result': false` + 테스트 기대표 추가
- **Completion Criteria**:
  - [x] `pnpm --filter shared test -- commands.info infoEvents` 통과(T1.1·T1.3의 통과·거부 케이스 전부)
  - [x] `pnpm --filter client test -- errorLifetime combatLogFilter` 통과(`키 집합이 serverEventSchema의 type 리터럴 집합과 같다` 포함 — 중첩 유니온 type 수집이 깨지지 않음)
  - [x] `pnpm type-check` 통과(shared·server·client)
  - [x] `pnpm --filter shared lint`·`pnpm --filter client lint` 통과
  - [x] `test "$(wc -l < packages/shared/src/protocol/commands.ts)" -le 800`과 `test "$(wc -l < packages/shared/src/protocol/events.ts)" -le 800`이 exit 0
- **Done**: 27927df53eb9e8e1ceb740bda647d1859f4b86e9
- **Commit**: `feat(shared): 정보 명령 info:query와 결과 이벤트 info:result 계약을 더한다`
  ```
  명령과 응답 모두 action 판별 유니온이다. compare 결과는 kind로
  방어구·무기 모양을 가르고, 클라이언트 이벤트 분류표에 새 type을 넣는다.
  ```

### [x] Story 2: PROTOCOL_VERSION 34 → 35
- **Type**: tdd
- **Goal**: 판별 유니온에 `info:query`·`info:result`가 더해져 구버전과 호환되지 않으므로 프로토콜 버전을 35로 올린다(이 Story만 담아 다른 토픽과 충돌 시 develop 병합 뒤 다음 번호로 다시 올리기 쉽게 한다).
- **Tasks**:
  - [x] T2.1 — Update version expectations to 35 in shared protocol tests
    - `packages/shared/src/protocol/version.test.ts`(6행), `packages/shared/src/protocol/index.test.ts`(31행) — 실행해 실패 확인
  - [x] T2.2 — Bump PROTOCOL_VERSION to 35 in version.ts
  - [x] T2.3 — Update the version lines in docs/specs/transport-protocol.md
    - 31행 `PROTOCOL_VERSION = 35`, 33행 "직전 bump" 문장을 34 → 35(`info:query` 명령·`info:result` 이벤트 신설)로 교체, 676행 근처 이력 목록에 `34→35` 항목 추가
    - 병합 순서 메모: chat-speaker-spoofing-guard가 먼저 develop에 들어가 35를 쓰면, 이 브랜치에 develop을 병합한 뒤 이 Story의 세 파일만 36으로 다시 올린다
- **Completion Criteria**:
  - [x] `pnpm --filter shared test -- version index` 통과
  - [x] `grep -n 'PROTOCOL_VERSION = 35' packages/shared/src/protocol/version.ts`가 1건 출력(exit 0)
  - [x] `grep -n 'PROTOCOL_VERSION = 35' docs/specs/transport-protocol.md`가 1건 출력, `grep -n '34→35' docs/specs/transport-protocol.md`가 1건 이상 출력
  - [x] `pnpm test` 전체 통과(핸드셰이크 테스트가 상수를 참조해 함께 바뀜)
- **Done**: 6ea0cbb2ad73c185007aacde81ec9fe348b63321
- **Commit**: `feat(shared): 프로토콜 버전을 35로 올린다`
  ```
  info:query 명령과 info:result 이벤트가 판별 유니온에 더해져
  구버전 서버·클라이언트가 새 type을 거부한다.
  ```

### [x] Story 3: 비교·체력 막대 판정 순수 함수
- **Type**: tdd
- **Goal**: 원본 `obj_compare`의 방어구·무기 판정과 `display_status`의 칸 수·색 단계를 서버 순수 함수로 두고, 정보 명령 거부 문구를 한 모듈에 모은다.
- **Tasks**:
  - [x] T3.1 — Add info reject messages decoded from the legacy sources
    - 파일: `packages/server/src/info/messages.ts` — `INFO_MESSAGES = { compareNoArg, compareNotCarried, compareNotWeaponOrArmor, statusBlind, statusNoArg, statusNotFound }`
    - 값은 설계 메모 "원본 문구"의 iconv 디코딩 결과(끝 `\n` 제외). 줄 번호를 주석으로 단다(command12.c:31·38·78, command8.c:1353·1359·1368)
  - [x] T3.2 — Write failing table tests for judgeCompare
    - 파일: `packages/server/src/info/compare.test.ts`(`it.each` 표)
    - 방어구: BODY armor 15 → `{kind:'armor',minLevel:30}`, BODY armor 14 → `minLevel:null`, 비BODY armor 6 → `30`, 비BODY armor 5 → `null`
    - 무기(FIGHTER, 3d8+0=24−7=17) → `minLevel:51,perClass:null`, FIGHTER 2d8+6(22−7=15) → `null,null`, THIEF·ASSASSIN 2d8+3(19−3=16) → `48`, PALADIN·RANGER 2d8+2(18−2=16) → `48`, 그 밖 직업 2d8+0=16 → `48`, 2d7+1=15 → `null`
    - INVINCIBLE(9)·CARETAKER 2d8+0=16 → `minLevel:null,perClass:{fighter:27,assassinThief:39,paladinRanger:42,others:48}`, 15 → `minLevel:null,perClass:null`
    - type `ARMOR+1` 이상 → `{kind:'unsupported'}`
  - [x] T3.3 — Implement judgeCompare in packages/server/src/info/compare.ts
    - 입력: 아이템 `Pick<ObjectStats,'type'|'wearflag'|'armor'|'ndice'|'sdice'|'pdice'>`와 관찰자 class. `ARMOR`·`BODY`는 `items/taxonomy.ts`, 직업 상수는 `combat/constants.ts`
    - 직업 보정은 원본 순서대로 차감한다(command12.c:55-59). INVINCIBLE 이상 분기는 보정 뒤 값(보정 대상 직업이 아니라 원값과 같다)으로 계산
  - [x] T3.4 — Write failing table tests for computeHpBar
    - 파일: `packages/server/src/info/enemyStatus.test.ts` — `(hpcur, hpmax) → {cells, tier}`
    - `(100,100)`→15 cyan, `(81,100)`→13 cyan, `(80,100)`→12 green, `(67,100)`→11 green, `(47,100)`→8 yellow, `(50,100)`→8 yellow, `(27,100)`→5 magenta, `(1,3)`→5 magenta, `(26,100)`→4 red, `(1,100)`→1 red, `(0,100)`→0 red, `(-3,100)`→0 red, `(5,0)`→0 red, `(150,100)`→15 cyan
  - [x] T3.5 — Implement computeHpBar in packages/server/src/info/enemyStatus.ts
    - 스펙 §3.3 식(P3): `st = hpcur > 0 && hpmax > 0 ? hpcur / hpmax * 15 : 0`, `cells = clamp(ceil(st), 0, 15)`, tier는 `st` 기준 `>12` cyan, `>10` green, `>7` yellow, `>4` magenta, 그 밖 red(clamp 전 `st`로 판정하므로 `st > 15`도 cyan)
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- info/compare info/enemyStatus` 통과(T3.2·T3.4 표 전부)
  - [x] `INFO_MESSAGES` 여섯 값이 설계 메모의 iconv 디코딩 결과와 같다(Story 보고서에 디코딩 출력과 대조 결과 기록)
  - [x] `grep -rn 'Math.fround' packages/server/src/info`가 exit 1·출력 없음(P3)
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 86927fcc0f247c4b326d02e2eeea93b374ca7796
- **Commit**: `feat(server): 비교 판정과 체력 막대 계산 순수 함수를 더한다`

### [x] Story 4: info:query 핸들러와 의존 묶음
- **Type**: tdd
- **Goal**: `info:query`의 compare·status·time을 원본 게이트 순서로 처리하는 핸들러와 그 의존 묶음(`InfoHandlerDeps`)을 만든다(라우터 등록은 Story 5).
- **Tasks**:
  - [x] T4.1 — Add InfoHandlerDeps and assembleInfoDeps in ws/infoDeps.ts
    - 파일: `packages/server/src/ws/infoDeps.ts` — `Pick<CastHandlerDeps,'liveRegistry'|'resolveRoom'|'resolveRoomCreature'|'now'|'logger'> & { readonly currentHour: () => number; readonly wallClockMs: () => number }`
    - `systemWallClockMs = (): number => Date.now()`(P8), `assembleInfoDeps(castDeps, currentHour, wallClockMs = systemWallClockMs)`는 받은 참조를 그대로 싣는다. 라우터를 import하지 않는다(`merchantDeps.ts` 선례)
    - 테스트 `infoDeps.test.ts`: 조립 결과 필드가 입력과 같은 참조, 기본 벽시계가 호출 전후 `Date.now()` 사이 값
  - [x] T4.2 — Add infoCommand.testutil.ts harness on top of the item-use harness
    - 파일: `packages/server/src/ws/handlers/infoCommand.testutil.ts`(`merchantCommand.testutil.ts` 선례) — 방 몬스터·소지품·캐릭터 class·실명 flags·`currentHour`·`wallClockMs` 주입, 반환 이벤트마다 `serverEventSchema.safeParse` 성공 단언
  - [x] T4.3 — Write failing compare handler tests with full guard pass-through
    - 파일: `infoCommand.compare.test.ts`
    - `target:''` → `compareNoArg`(id `q1` 반향)
    - 인자 있음 + 소지품 없음 → `compareNotCarried`
    - 인자 있음 + 같은 이름이 **착용품에만** 있음 → `compareNotCarried`(P1)
    - 인자 있음 + 미착용 OINVIS 아이템 + 관찰자 PDINVI 없음 → `compareNotCarried`, PDINVI 있음 → 결과
    - 인자 있음 + 미착용 물약(type 6) → `compareNotWeaponOrArmor`
    - 미착용 BODY armor 15 → `{type:'info:result',action:'compare',item:<이름>,kind:'armor',minLevel:30}`, 서수 2로 두 번째 같은 이름 아이템 지목
    - INVINCIBLE 관찰자 + 2d8 무기 → `perClass` 객체·`minLevel:null`
  - [x] T4.4 — Implement createInfoHandler compare branch in handlers/infoCommand.ts
    - 순서: `deps.now()` 1회 → `resolveLiveScope`(없으면 `error{internal}`) → `target === ''` → `composeCharacterFlags(live.character, now)` → `resolveUnwornObject(live.inventory, target, flags, ordinal)` → `judgeCompare(pair.template, live.character.class)` → `item`은 `pair.template.name`
    - 거부는 `ruleRejected(message, command.id)`(`itemUseCommon.ts`)
  - [x] T4.5 — Write failing status handler tests with full guard pass-through
    - 파일: `infoCommand.status.test.ts`
    - 실명 + `target:''` → `statusBlind`(실명이 인자 검사보다 먼저)
    - 실명 아님 + `target:''` → `statusNoArg`
    - 실명 아님 + 없는 이름 `'고블린'` → `statusNotFound`
    - 실명 아님 + MINVIS 몬스터 + 관찰자 PDINVI 없음 → `statusNotFound`
    - 방에 사람만 있고 이름이 맞음 → `statusNotFound`(D2, 방 몬스터만)
    - 몬스터 hp 81/100 → `{type:'info:result',action:'status',name:'오크',cells:13,tier:'cyan'}`, 서수 2로 두 번째 오크 지목
  - [x] T4.6 — Implement status branch with blind, no-arg, and resolveRoomCreature
    - 실명은 `F_ISSET(flags, PBLIND)`(`inventory.ts` 선례), 해석은 `deps.resolveRoomCreature(room, target, flags, ordinal)`, 칸·색은 `computeHpBar(creature.hpcur, creature.hpmax)`
  - [x] T4.7 — Write failing time tests and implement the time branch
    - 파일: `infoCommand.time.test.ts` — `currentHour` 13, `wallClockMs` 1766188800000 → `{type:'info:result',action:'time',gameHour:13,realTimeMs:1766188800000}`, 라이브 해석 실패 → `error{internal}`
    - 구현: `deps.currentHour()`·`deps.wallClockMs()`를 그대로 싣는다(스펙 §3.3)
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- infoDeps infoCommand` 통과(T4.3·T4.5·T4.7 케이스 전부, 각 거부 테스트가 앞선 guard를 모두 통과하는 입력)
  - [x] 착용품만 이름이 맞는 compare가 `compareNotCarried`로 거부된다(P1 테스트 통과)
  - [x] 거부 이벤트는 모두 `{type:'error',code:'rule_rejected',message:<INFO_MESSAGES 값>,correlationId:'q1'}`
  - [x] `grep -n "from '../router.js'" packages/server/src/ws/infoDeps.ts packages/server/src/ws/handlers/infoCommand.ts`가 exit 1·출력 없음(순환 방지)
  - [x] `test "$(wc -l < packages/server/src/ws/handlers/infoCommand.ts)" -le 400`이 exit 0
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 2777e205e616c04c8c03d3ff73baf9adf895d588
- **Commit**: `feat(server): 비교·상태·시간 정보 명령 핸들러를 더한다`

### [x] Story 5: info:query 라우터 등록과 라이브 월드 연결
- **Type**: tdd
- **Goal**: 라우터가 `info:query`를 등록하고 실 서버 조립이 `infoDeps`를 넘겨 라이브 소켓에서 세 명령이 동작하게 한다. `liveWorldWiring.ts`는 바꾸지 않는다.
- **Tasks**:
  - [x] T5.1 — Write failing router tests for info:query registration
    - 파일: `packages/server/src/ws/router.info.test.ts`(`router.merchant.test.ts` 선례)
    - `info` 미주입 → `unknown_type`, 주입 → handled, time + `target` → `bad_payload`(correlationId 반향)
  - [x] T5.2 — Add info field to GameCommandDeps and register info:query
    - 파일: `packages/server/src/ws/router.ts` — `readonly info?: InfoHandlerDeps`(JSDoc 한 줄), `registry.set('info:query', createInfoHandler(deps.info))`
  - [x] T5.3 — Assemble info deps in buildGameCommandDeps from castDeps and moveDeps
    - 파일: `packages/server/src/ws/commandRegistryDeps.ts` — `info: assembleInfoDeps(wiring.castDeps, wiring.moveDeps.tryMoveDeps.currentHour)` 한 줄 + import 한 줄, 머리 주석 목록에 정보 명령 추가
    - `commandRegistryDeps.test.ts`: `info.resolveRoomCreature`·`info.currentHour`가 묶음의 같은 참조
  - [x] T5.4 — Add infoLiveWorld integration test through the real wiring
    - 파일: `packages/server/src/ws/infoLiveWorld.integration.test.ts`(`merchantLiveWorld.integration.test.ts` 선례) — 진입한 소켓에서 `info:query` compare·status·time 프레임을 보내 `info:result`를 받고, 빈 target compare는 `error{rule_rejected}`
  - [x] T5.5 — Verify liveWorldWiring.ts and sessionFsm.ts stay unchanged and under 800 lines
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- router.info commandRegistryDeps infoLiveWorld` 통과
  - [x] `pnpm --filter server test` 전체 통과
  - [x] `git diff --quiet "$(git merge-base develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts`가 exit 0(두 파일이 분기점 대비 무변경)
  - [x] `test "$(wc -l < packages/server/src/ws/liveWorldWiring.ts)" -le 800`과 `test "$(wc -l < packages/server/src/ws/fsm/sessionFsm.ts)" -le 800`이 exit 0
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 0549a624bdde39d2f8898719187fc73cbe0fb3b0
- **Commit**: `feat(server): 정보 명령을 명령 레지스트리와 라이브 월드에 연결한다`

### [x] Story 6: 정보 명령 결과 로그 문구와 체력 막대 표시
- **Type**: tdd
- **Goal**: `info:result`를 원본 문구·체력 막대로 그리는 새 모듈 `describeInfoEvent.ts`를 두고, 이벤트 로그가 그 행의 줄바꿈·정렬 공백을 보존하며 status 행에 색 단계를 건다.
- **Tasks**:
  - [x] T6.1 — Decode compare, status, and time texts from the legacy sources
    - 설계 메모 "원본 문구"의 iconv 명령 출력에서 command12.c:47·50·63·65·67·71·74, command8.c:319·327 문구를 확인해 Story 보고서에 기록
  - [x] T6.2 — Write failing tests for describeInfoEvent
    - 파일: `packages/client/src/components/describeInfoEvent.test.ts`
    - armor 30 → `장갑은(는) 30 레벨부터 입을 수 있습니다.`, armor null → `장갑은(는) 누구나 입을 수 있습니다.`
    - weapon 51 → `장검은(는) 51 레벨부터 무장할 수 있습니다.`, weapon null·perClass null → `장검은(는) 누구나 무장할 수 있습니다.`, perClass 객체 → 디코딩한 두 줄을 `\n`으로 이은 문자열(숫자 27·39·42·48)
    - status cells 13 → `오크 : [` + `=` 13개 + 공백 2개 + `]`, cells 0 → `=` 0개 + 공백 15개, cells 15 → `=` 15개 + 공백 0개
    - time: 시각 0 → `현재 시간: 오전 12시.`, 11 → `오전 11시.`, 12 → `오후 12시.`, 13 → `오후 1시.`, 23 → `오후 11시.`; 둘째 줄 `실제 시간: YYYY-MM-DD HH:mm:ss.`(P4) — 기대값은 `new Date(2026, 11, 20, 9, 5, 3).getTime()`처럼 로컬 구성 요소로 만든 ms로 단언해 실행 시간대와 무관하게 한다(`실제 시간: 2026-12-20 09:05:03.`)
    - `info:result`가 아닌 이벤트 → `undefined`
  - [x] T6.3 — Implement describeInfoEvent.ts for compare, status, and time rows
    - 파일: `packages/client/src/components/describeInfoEvent.ts`(`describeMerchantEvent.ts` 선례 머리 주석: 원문 줄 번호, `은(는)` 병기, 실제 시간은 사용자 시간대 24시간제)
    - 오전·오후·12시 표기는 원본 식(`hour > 11` 오후, `hour % 12 === 0`이면 12)
  - [x] T6.4 — Delegate info:result rendering from describeEvent to describeInfoEvent
    - `describeEvent.ts`: import 1줄 + 위임 2줄 + 머리 주석 1줄
  - [x] T6.5 — Preserve whitespace and set hp-bar tier class on info:result status rows
    - `EventLog.tsx`: `MULTILINE_EVENT_TYPES`에 `'info:result'` 추가. `info:result`·`action:'status'` 행의 `<li>`에 클래스 `hp-bar-<tier>`와 `HP_BAR_TIER_COLOR[tier]` 인라인 글자색(P5). 다른 행의 `<li>`에는 클래스·style을 두지 않는다. 머리 주석 갱신
  - [x] T6.6 — Write EventLog tests for pre-wrap rows and hp-bar classes
    - `EventLog.test.tsx`: status 행 `<li>`가 `hp-bar-cyan` 클래스·`color: darkcyan`, tier별 클래스 5종(`it.each`), compare·time 행 `<code>`가 `white-space: pre-wrap`이고 `<li>`에 클래스 없음, 기존 `shop:list` 등 행 동작 보존
- **Completion Criteria**:
  - [x] `pnpm --filter client test -- describeInfoEvent EventLog describeEvent` 통과(T6.2·T6.6 케이스 전부)
  - [x] T6.1 디코딩 결과와 `describeInfoEvent.ts` 문구가 같다(Story 보고서에 대조 기록)
  - [x] 기존 `EventLog.test.tsx`·`describeEvent.test.ts` 케이스가 수정 없이 통과(다른 행 표시 보존)
  - [x] `test "$(wc -l < packages/client/src/components/describeEvent.ts)" -le 800`이 exit 0
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint` 통과
- **Done**: 6192cdb9702313d77f0966a5d6d4d505dcc40b4b
- **Commit**: `feat(client): 정보 명령 결과를 원본 문구와 체력 막대로 그린다`

### [x] Story 7: 비교·상태·시간 명령 줄 해석
- **Type**: tdd
- **Goal**: 명령 입력란이 `<아이템> [n] 비교`·`<대상> [n] 상태`·`시간`을 `info:query`로 보내고, 인자 생략은 빈 target으로 서버에 맡긴다(스펙 §3.3).
- **Tasks**:
  - [x] T7.1 — Write failing tests for interpretInfoCommand
    - 파일: `packages/client/src/commandLine/interpretInfoCommand.test.ts`
    - `장검 비교` → `{type:'info:query',action:'compare',target:'장검'}`, `장검 2 비교` → `ordinal:2`, `비교` → `target:''`, 서수 0·100 → 로컬 거부 `당신은 그런 것을 갖고 있지 않습니다.`(P6)
    - `오크 상태` → status, `상태` → `target:''`, 서수 범위 밖 → `그런것은 여기에 없습니다.`
    - `시간`·`아무거나 시간` → `{type:'info:query',action:'time'}`(인자 무시, target·ordinal 없음)
    - 33자 이상 인자는 32자로 잘림(`truncateTarget`)
    - 모든 command 결과가 `clientCommandSchema.safeParse` 성공
  - [x] T7.2 — Implement interpretInfoCommand for obj_compare, enemy_status, prt_time
    - 파일: `packages/client/src/commandLine/interpretInfoCommand.ts` — `INFO_LOCAL_REJECT` 상수, `toArgNameForm` 재사용, 머리 주석에 P6 차이 기록(`interpretDoorCommand.ts` 선례)
  - [x] T7.3 — Register the three handlers in interpretCommandLine HANDLERS
    - `['obj_compare', …]`, `['enemy_status', …]`, `['prt_time', …]` — 동사 표(`oracleVerbTable.ts`)의 `비교`·`상태`·`시간` handler 값과 일치
  - [x] T7.4 — Add App.info.test.tsx covering input to log flow
    - `App.merchant.test.tsx` 선례: `장검 비교` 입력 → `info:query` 프레임 송신, `info:result` 수신 → 로그 행 문구, status 행 `hp-bar-<tier>` 클래스, `시간` 입력 → 두 줄 행, 빈 target 거부 `error{rule_rejected}` 표시
- **Completion Criteria**:
  - [x] `pnpm --filter client test -- interpretInfoCommand interpretCommandLine App.info` 통과(T7.1·T7.4 케이스 전부)
  - [x] 기존 `interpretCommandLine.test.ts` 케이스가 수정 없이 통과(다른 동사 해석 보존)
  - [x] `pnpm --filter client test` 전체 통과
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint` 통과
- **Done**: 67c60a290896f14a4815b84bff1c05920c25b335
- **Commit**: `feat(client): 비교·상태·시간 명령 줄 해석을 더한다`

### [ ] Story 8: 기준 문서 갱신
- **Type**: config
- **Goal**: `docs/specs/transport-protocol.md`에 `info:query`·`info:result` 계약을 적고, 정보 명령 기준 문서 `docs/specs/info-commands.md`를 새로 만든다.
- **Tasks**:
  - [ ] T8.1 — Document info:query and info:result in transport-protocol.md
    - 명령 목록(153행 `item:merchant` 항목 근처)에 `info:query` 세 variant(빈 target 허용, time strict, 서수 1~99, id 반향), 이벤트 목록(240행 근처)에 `info:result` 네 모양과 compare refine 규칙(P2), 수신 범위(본인만), `CLEARS_TRANSIENT_ERROR` true·전투 로그 대상 아님
    - 라우터 절(547행 근처)에 정보 명령 등록이 명령 목록과 맞게 들어가 있는지 확인하고 빠졌으면 한 줄 추가
  - [ ] T8.2 — Write docs/specs/info-commands.md for compare, status, and time
    - 절: 개요, 명령 표(원본 함수·게이트 순서·문구 위치), 판정 식(비교 직업 보정·INVINCIBLE 분기, 체력 막대 식·색 단계), 와이어 계약 요약(transport-protocol.md 참조), 클라이언트 표시(pre-wrap·`hp-bar-<tier>` 클래스·인라인 색·실제 시간 형식), 결정(스펙 D1~D4와 계획 P1~P8), 관련 파일
    - 이후 하위 토픽(봐·누구)이 같은 문서에 action을 더할 수 있게 명령별 절로 나눈다
- **Completion Criteria**:
  - [ ] `docs/specs/info-commands.md`에 P1(비교는 미착용 소지품만 찾음, 원본 command12.c:35) 결정이 적혀 있다
  - [ ] 기준 문서가 `time`의 불허 필드 거부를 라우터 실제 코드 `bad_payload`로 적는다(`invalid_message` 표기 없음)
  - [ ] `grep -n 'info:query' docs/specs/transport-protocol.md`와 `grep -n 'info:result' docs/specs/transport-protocol.md`가 각각 1건 이상 출력
  - [ ] `docs/specs/info-commands.md`가 존재하고 `grep -nE '^## ' docs/specs/info-commands.md`가 개요·명령·판정·표시·결정 절을 출력
  - [ ] `grep -n 'P1' docs/specs/info-commands.md`가 1건 이상 출력(비교 탐색 범위 결정이 기록됨)
  - [ ] 이 Story 커밋의 변경 파일(`git diff --name-only HEAD~1 HEAD`)이 `docs/specs/` 아래와 진행 표시가 실린 `docs/topics/info-compare-status-time/` 아래뿐
- **Commit**: `docs(specs): 정보 명령 비교·상태·시간 계약과 기준 문서를 더한다`
