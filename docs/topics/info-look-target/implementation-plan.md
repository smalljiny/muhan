# Implementation Plan: info-look-target

## Overview
원본 `look`(command2.c:34-273)을 웹 명령 `봐`로 연결한다. 몬스터 라이브 인스턴스에 원본 묘사(`description`)를 싣고(Story 1), 아이템·생물 판정을 순수 함수로 옮긴 뒤(Story 2), `info:query{action:'look'}`·`info:result{action:'look'}`·`info:observed` 와이어 계약과 `PROTOCOL_VERSION`을 올리고(Story 3), 서버 핸들러가 원본 판정 순서(인자 없음 → 실명 → 출구 → 소지품·착용품·방 바닥 → `나`·방 몬스터 → 방 사람 → 거부)를 따르게 하며 관찰 통지를 보낸다(Story 4). 웹 명령 줄이 `봐`·`<대상> [n] 봐`를 해석하고 결과를 원본 문구로 그리며(Story 5), 기준 문서를 갱신한다(Story 6). 병렬 토픽(info-who-list)이 같은 info 유니온을 늘리므로 모든 변경은 추가만 하고, 새 판정·조립 코드는 새 모듈에 둔다. `liveWorldWiring.ts`는 바꾸지 않는다.

## Spec Reference
> Based on: `docs/topics/info-look-target/spec.md`

## Planning Decisions

스펙 리뷰(`spec-review-261220111930.md` Notes)가 계획 단계로 넘긴 세 항목(P1·P2, P3, P4)과 구현 중 갈릴 수 있는 지점을 여기서 정한다. Story 본문은 이 결정을 따른다.

| # | 항목 | 결정 | 근거 |
|---|---|---|---|
| P1 | `info:result` look 스키마 모양 | `infoResultEventSchema`(`discriminatedUnion('action')`)의 멤버로 **중첩 `z.discriminatedUnion('kind', [room, item, creature])`**를 둔다. 세 멤버 모두 `type: literal('info:result')`·`action: literal('look')`·`kind: literal(...)`를 가진 `strictObject`다. creature 멤버에만 `.refine` 1개 — `consider === null` ⇔ `subject === 'player'` | 세 kind의 필드 집합이 서로 겹치지 않는다. compare의 `strictObject`+`refine` 방식은 두 모양이 필드 하나만 다를 때의 선택이었고, 여기서 쓰면 선택 필드 십여 개와 refine 다수가 필요하다. Zod 4는 판별 유니온을 다른 판별 유니온의 멤버로 둘 수 있다(`commands.ts:412` 주석의 magic:cast 중첩 유니온 선례). subject별 나머지 조합(self의 `angry=false` 등)은 서버 순수 함수·핸들러 테스트가 보장한다 |
| P2 | `info:observed` 위치·표시 | 스키마는 `protocol/infoEvents.ts`의 새 export `infoObservedEventSchema`(`{type:'info:observed', actor: string(min 1), target: string(min 1) \| null}`)이고 `events.ts` 유니온의 `infoResultEventSchema` 다음 줄에 등록한다. 클라이언트 문구는 `describeInfoEvent`가 맡되, look 결과와 관찰 통지 문구는 새 모듈 `components/describeLookEvent.ts`에 두고 `describeInfoEvent`는 위임만 한다. `combatLogFilter.ts`는 `'info:observed': false`, `errorLifetime.ts`는 `'info:observed': false`(다른 사람의 행동 통지, `item:observed` 선례)다 | 스펙 Goal 7은 `describeInfoEvent`가 그린다고 정한다. 병렬 토픽도 `describeInfoEvent.ts`를 고치므로 look 문구를 별도 파일에 두어 충돌 면을 위임 분기 몇 줄로 줄인다 |
| P3 | `kind:'room'` 빈 값 렌더링 | 줄 순서는 `display_rom`(room.c:551-710)대로 ① `== {name} ==` ② 빈 줄 ③ `longDesc` ④ `[ 출구 : a, b ]` ⑤ `{a, b}님이 서 있습니다.` ⑥ 몬스터 이름 한 줄씩 ⑦ `{a, b}이(가) 놓여져 있습니다.`. 빈 값 처리: `name === ''` → ①을 `== 이름 없는 곳 ==`로 쓴다(방 패널 `RoomPanel.tsx`·`world-view.md` 대체 문구와 같은 라벨). `longDesc === ''` → ③ 줄을 생략한다. 출구 없음 → `[ 출구 : 없음  ]`(room.c:579 원문 그대로 `없음` 뒤 공백 둘). 관찰자 본인을 뺀 점유자가 0명 → ⑤ 생략, 몬스터 0개 → ⑥ 없음, 아이템 0개 → ⑦ 생략 | 원본은 이름 줄을 늘 찍고(`cut_space(name)`) 설명·사람·아이템 줄은 조건부다(`if(long_desc)`, `if(n)`). 빈 이름에 `==  ==`를 내는 대신 같은 클라이언트의 방 패널 라벨을 써 한 방이 두 이름으로 보이지 않게 한다. 설명은 원본에서 조건부 줄이라 대체 문구를 넣지 않는다 |
| P4 | self·player 부상 판정의 `hpmax` | `resolveEffectiveHpMax(character, scene.now)`(shared `progression/maxResolvers.ts`)를 쓰고 `hp`는 `character.hpCurrent`다 | `Character`에 저장 hpmax가 없다. 잠력격발 가산을 반영한 유효 최대치는 `character:stats`(`characterStatsEvent.ts:44`)·재생·치유가 같은 시계(`deps.now`)로 쓰는 값이라, 화면의 체력 표시와 부상 문구가 어긋나지 않는다 |
| P5 | `assembleInfoDeps` 시그니처 | `assembleInfoDeps(castDeps, currentHour, resolveRoomById, wallClockMs = systemWallClockMs)`. 호출부는 `commandRegistryDeps.ts:77` 하나(`wiring.resolveRoomById` 전달)와 `infoDeps.test.ts`다 | 기본값 인자를 마지막에 둔다. 병렬 토픽은 deps·`assembleInfoDeps`를 바꾸지 않는다(info-who-list 스펙 §3.1) |
| P6 | 거부 원문 위치 | 서버는 새 모듈 `info/lookMessages.ts`의 `LOOK_MESSAGES`, 클라이언트는 `interpretInfoCommand.ts`의 `INFO_LOCAL_REJECT`에 `lookNotFound` 키 하나를 더한다 | `info/messages.ts`는 병렬 토픽이 같은 객체를 늘리는 충돌 지점이다. 새 파일로 두면 충돌이 없다 |
| P7 | `PROTOCOL_VERSION` | develop의 현재 값보다 하나 올린다(지금 develop은 36이라 37). 병렬 토픽이 먼저 병합되면 develop을 병합한 뒤 그 다음 값으로 올리고 `version.test.ts` 기대값과 Story 6 문서 값을 함께 고친다 | 스펙 D6 |
| P8 | 원문 문자열 확보 | 판정 문구는 EUC-KR 원본에서 직접 옮긴다 — `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command2.c \| sed -n '34,273p'`, 같은 형식으로 `creature.c`의 `668,712p`, `room.c`의 `551,710p`. 원문 끝 `\n`과 앞 `\n`은 뺀다. 각 상수에 원문 파일·줄 번호 주석을 단다 | `info/messages.ts` 선례 |
| P9 | Story 사이 중간 상태 | Story 3 커밋 시점에는 서버가 `look`을 받으면 핸들러가 응답하지 않는다(switch에 분기가 없어 `undefined` = 응답 없음). 클라이언트는 Story 5 전까지 `look`을 보내지 않으므로 사용자 경로에서 도달하지 않는다 | 계약·핸들러·클라이언트를 한 커밋에 묶으면 리뷰 단위가 지나치게 커진다 |

## Story List

### [x] Story 1: 몬스터 라이브 인스턴스에 원본 묘사를 싣는다
- **Type**: tdd
- **Goal**: `CreatureInstance`에 선택 필드 `description`을 더하고 템플릿 스폰·방에 박힌 몬스터 두 출처 모두에서 인스턴스로 옮긴다(스펙 Goal 5, D5).
- **Tasks**:
  - [x] T1.1 — Add optional description field to CreatureInstance in shared worldGraph
    - `packages/shared/src/worldGraph.ts`의 `CreatureInstance`에 `description?: string`(선택 필드, `keys`·`carry` 선례 주석)을 더한다.
  - [x] T1.2 — Carry description through creatureFactory materialize for both sources
    - `packages/server/src/world/creatureFactory.ts`의 `CreatureSource` Pick 목록에 `'description'`을 더하고, `materialize`가 `description: src.description ?? ''`를 싣는다(팩토리가 항상 채운다, D5).
  - [x] T1.3 — Copy description in buildSpawnTemplateIndex
    - `packages/server/src/world/spawn.ts`의 `buildSpawnTemplateIndex`가 `description: c.description`을 복사한다(명시 매핑이라 누락하면 템플릿 스폰 몬스터가 빈 묘사가 된다).
  - [x] T1.4 — Write regression tests for description on embedded and template spawns
    - `creatureFactory.test.ts`: `fromEmbedded`·`fromTemplate` 모두 소스 `description`을 옮기고, 소스에 없으면 `''`다.
    - `spawn` 테스트: `buildSpawnTemplateIndex` 결과에 `description`이 있다.
    - 기준 월드 데이터(`creatures.json`의 `노동자` 템플릿 → `"억세보이는 노동자가 서있습니다."`)를 `loadSpawnTemplates`·`fromTemplate`로 읽어 인스턴스 `description`을 단언하는 테스트 1건.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/creatureFactory.test.ts` 통과(두 출처 + 소스 누락 시 `''` 케이스 포함)
  - [x] 템플릿 인덱스·기준 데이터 테스트가 `노동자` 묘사 `억세보이는 노동자가 서있습니다.`를 단언하고 통과한다
  - [x] 인라인 `CreatureInstance` 리터럴 픽스처를 고치지 않아도 `pnpm type-check` 통과(선택 필드 보존)
  - [x] `pnpm lint`·`pnpm test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port` 출력이 비어 있다
- **Done**: afe4795886df97f3a307d8b521d923a46f5705e5
- **Commit**: `feat(server): 몬스터 인스턴스에 원본 묘사를 싣는다`

### [x] Story 2: 봐 아이템·생물 판정 순수 함수와 방 플래그를 더한다
- **Type**: tdd
- **Goal**: 아이템 묘사·광채·내용물·무기 종류·내구도와 생물 부상·광채·`consider`·거울 판정을 부수효과 없는 순수 함수로 옮기고, 출구 엿보기에 쓰는 방 플래그와 거부 원문을 둔다(스펙 Goal 4, §3.1·§3.3).
- **Tasks**:
  - [x] T2.1 — Add RONFML and RONMAR room flag constants
    - `packages/server/src/world/roomFlags.ts`에 `RONFML = 38`·`RONMAR = 40`(mtype.h:339·341 주석)을 더한다.
  - [x] T2.2 — Add LOOK_MESSAGES rejection originals in info/lookMessages.ts
    - 새 파일 `packages/server/src/info/lookMessages.ts`: `blind`("당신은 눈이 멀어 있습니다!", c2:57), `exitClosed`("그 출구는 닫혀 있습니다.", c2:67), `noMap`("지도가 없습니다.", c2:72·77), `roomUnseeable`("그 방은 볼 수가 없습니다.", c2:81), `notFound`("그런 건 보이지 않습니다.", c2:270). 원문은 P8의 iconv로 대조한다.
  - [x] T2.3 — Implement judgeLookItem pure function in info/lookItem.ts
    - 입력: `ObjectProperties & { contains: readonly { name, flags }[] }`(소지품 `ObjectInstance`·바닥 `ItemInstance` 공통 형태)와 관찰자 P-flag hex.
    - 출력: `{ description, goodGlow, evilGlow, contents, weaponClass, condition }`. 규칙은 스펙 §3.3 아이템 항목 그대로 — `description`은 원문 문자열(빈 문자열 대체 문구는 클라이언트), 광채는 PKNOWA일 때만 OGOODO·OEVILO, `contents`는 OCONTN일 때만 배열(OINVIS는 PDINVI 없으면 제외, OHIDDN·OSCENE 제외, 묶음 없음 D1), `weaponClass`는 `type ≤ MISSILE`일 때 SHARP→`sharp`·THRUST→`thrust`·BLUNT→`blunt`·POLE→`pole`·MISSILE→`missile`, `condition`은 무기·ARMOR·LIGHTSOURCE·WAND·KEY에서 `shotscur < 1` → `broken`, `shotscur ≤ Math.trunc(shotsmax/10)` → `worn`.
    - 타입 상수는 `items/taxonomy.ts`, 플래그는 `world/hexFlags.ts`를 쓴다.
  - [x] T2.4 — Implement creature look judgments in info/lookCreature.ts
    - `computeMonsterWound(hp, hpmax)`: C 정수 나눗셈(`Math.trunc`) 경계로 `light`·`several`·`many`·`serious`·`dying`, 경계값은 `null`(c2:201-215).
    - `computePlayerWound(hp, hpmax)`: `hp < trunc(hpmax*3/10)`이면 `light`, 아니면 `null`(c2:262).
    - `computeConsider(observerLevel, targetLevel)`: `clamp(trunc(o/4) − trunc(t/4), −4, 4)`(creature.c:676-678).
    - `isMirrorName(creatureName, observerName)`: `observerName.startsWith(creatureName)`(c2:168 `strncmp(crt, ply, strlen(crt))`).
    - `monsterGlow(alignment, knowsAura)`·`playerGlow(alignment, knowsAura)`: 스펙 §3.3(몬스터·self는 `≠0`일 때 음수 red·양수 blue, player는 `−100 ≤ a < 101`이면 blue, D7 쿼크 보존).
  - [x] T2.5 — Write boundary-table and property tests for the pure functions
    - `lookItem.test.ts`: 빈 묘사, PKNOWA 유무 × OGOODO·OEVILO 4조합, OCONTN 내용물 가시성(PDINVI 유무), 빈 컨테이너 → `[]`, 비컨테이너 → `null`, 무기 5종·비무기 → `null`, 내구도 경계(`shotscur` 0·1·`trunc(max/10)`·그 +1, 비대상 type → `null`).
    - `lookCreature.test.ts`: `hpmax=100`과 `hpmax=7`(나눗셈 절사 확인)에서 각 경계값 표, player 부상 경계, `consider` 표(−4..4 포화 포함), fast-check로 `computeConsider` 결과가 늘 −4..4 정수임, 거울 판정(접두·완전 일치·불일치·빈 몬스터 이름), 광채 표(player 1·2 성향 → blue, `−101` → null).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/info/lookItem.test.ts src/info/lookCreature.test.ts` 통과
  - [x] `hpmax=7` 부상 경계 케이스가 C 정수 나눗셈 결과(예: `trunc(7*9/10)=6`, `trunc(7*8/10)=5`)로 단언된다
  - [x] `grep -n 'RONFML = 38' packages/server/src/world/roomFlags.ts`와 `grep -n 'RONMAR = 40' packages/server/src/world/roomFlags.ts`가 각각 1줄을 출력한다
  - [x] `git diff --name-only -- packages/server/src/info/messages.ts` 출력이 비어 있다 — 기존 정보 거부 원문 파일 보존(P6)
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port` 출력이 비어 있다
- **Done**: ef580bf93b6b616e01bd0ac6e8e7b808ebbb3098
- **Commit**: `feat(server): 봐 명령의 아이템·생물 판정 순수 함수를 더한다`

### [x] Story 3: 봐 명령 와이어 계약과 프로토콜 버전을 올린다
- **Type**: tdd
- **Goal**: `info:query{action:'look'}`, `info:result{action:'look', kind}` 세 모양, `info:observed`를 shared 계약에 추가하고 `world:room` 필드 묶음을 공용 `RoomView` shape로 뽑으며 `PROTOCOL_VERSION`을 올린다(스펙 Goal 1·3·8, §3.3, P1·P2·P7).
- **Tasks**:
  - [x] T3.1 — Extract shared roomViewShape and reuse it in world:room
    - 새 파일 `packages/shared/src/protocol/roomView.ts`: `roomViewShape`(`roomId`·`name`·`longDesc`·`exits`·`occupants`·`items`·`creatures`, 현재 `events.ts:213-226`의 제약 그대로)와 `roomViewSchema = z.strictObject(roomViewShape)`를 export한다.
    - `events.ts`의 `world:room` 멤버는 `z.strictObject({ type: literal('world:room'), ...roomViewShape, refresh })`로 바꾼다(와이어 불변). `events.ts`는 상한 근처라 줄 수를 늘리지 않는다.
  - [x] T3.2 — Add look variant to info:query command union
    - `commands.ts`의 info `discriminatedUnion('action')`에 `z.strictObject({ action: z.literal('look'), ...infoTargetShape })`를 더한다(빈 `target` 허용 = 인자 없는 봐, 상한 32·서수 1..99는 기존 shape).
  - [x] T3.3 — Add nested look result union and info:observed schema in infoEvents.ts
    - look room: `{type, action:'look', kind:'room', view: roomViewSchema}`.
    - look item: `{type, action:'look', kind:'item', name: string(min 1), description: string, goodGlow: bool, evilGlow: bool, contents: string[] | null, weaponClass: enum(sharp|thrust|blunt|pole|missile) | null, condition: enum(broken|worn) | null}`.
    - look creature: `{type, action:'look', kind:'creature', subject: enum(monster|self|player), name: string(min 1), mirror: bool, male: bool, description: string, glow: enum(red|blue) | null, wound: enum(light|several|many|serious|dying) | null, angry: bool, fighting: strictObject{you: literal(true)} | strictObject{name: string(min 1)} | null, consider: int(−4..4) | null, equipment: strictObject{slot: int(0..19), name: string}[]}` + refine(`consider === null` ⇔ `subject === 'player'`).
    - 세 멤버를 `z.discriminatedUnion('kind', …)`로 묶어 `infoResultEventSchema` 멤버 목록 끝에 더한다(P1). 기존 compare·status·time 멤버는 건드리지 않는다.
    - `infoObservedEventSchema`를 export하고 `events.ts` 유니온의 `infoResultEventSchema` 다음 줄에 등록, `protocol/index.ts`에서 export한다(P2).
  - [x] T3.4 — Bump PROTOCOL_VERSION to the next value after develop
    - `version.ts`를 develop 현재 값 + 1(지금은 37)로, `version.test.ts` 기대값을 같은 값으로 고친다(P7).
  - [x] T3.5 — Update contract tests that asserted look was rejected
    - `commands.info.test.ts:62`(`action:'look'` 거부 단언)를 수용 케이스로 바꾸고, look 수용(빈 target·서수·id)·거부(target 33자·ordinal 0/100·알 수 없는 키) 케이스를 더한다.
    - `infoEvents.test.ts:104`(`action:'look'` 거부 단언)를 "kind 없는 look 거부"로 바꾸고, 세 kind 수용 케이스와 거부 케이스(다른 kind의 필드, `consider` 5, player인데 consider 정수, monster인데 consider null, `fighting:{you:false}`, equipment slot 20, item `weaponClass:'axe'`)를 더한다.
    - `info:observed` 수용(`target` 문자열·null)·거부(빈 actor) 케이스를 더한다.
  - [x] T3.6 — Keep client exhaustive maps and describeInfoEvent compiling
    - `combatLogFilter.ts`·`errorLifetime.ts`에 `'info:observed': false`를 더하고 각 테스트의 전체 키 목록·샘플 이벤트에 반영한다(P2).
    - `describeInfoEvent.ts`의 마지막 분기를 `if (event.action === 'time') return describeTime(event)`로 바꾸고 그 밖(look)은 `undefined`를 돌려준다(Story 5에서 채운다, P9).
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/commands.info.test.ts src/protocol/infoEvents.test.ts src/protocol/version.test.ts` 통과
  - [x] `infoEvents.test.ts`에 look 세 kind(`room`·`item`·`creature`) 수용 케이스가 각각 1건 이상 있다
  - [x] `PROTOCOL_VERSION`이 develop의 현재 값보다 정확히 1 크다(`git show develop:packages/shared/src/protocol/version.ts`와 비교)
  - [x] 기존 `world:room` 계약·생산자 테스트(서버 `roomView.test.ts` 포함)가 수정 없이 통과한다 — `world:room` 와이어 불변 보존
  - [x] 기존 compare·status·time 계약 테스트가 수정 없이 통과한다 — 기존 info 멤버 보존
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과(client 포함)
  - [x] `git diff --name-only -- legacy/muhan packages/port` 출력이 비어 있다
- **Done**: 44257a9a9dccd7af51a7be4beded2edaeaead0a2
- **Commit**: `feat(shared): 봐 명령 info:query·info:result·info:observed 계약을 더한다`

### [x] Story 4: 봐 명령 서버 핸들러와 관찰 통지를 연결한다
- **Type**: tdd
- **Goal**: `info:query{action:'look'}`가 원본 판정 순서대로 방·아이템·생물 결과 또는 원문 거부를 돌려주고, 생물을 보면 같은 방 다른 점유자에게 `info:observed`를 보낸다(스펙 Goal 2·3·6, §1.1·§3.1·§3.3).
- **Tasks**:
  - [x] T4.1 — Extend InfoHandlerDeps and assembleInfoDeps with look dependencies
    - `ws/infoDeps.ts`: `Pick` 목록에 `resolveRoomPlayer`·`resolveCharacterName`·`resolveActorFlags`·`sendToRoom`을 더하고 `resolveRoomById: (roomId: number) => RoomNode | undefined`를 더한다. `assembleInfoDeps(castDeps, currentHour, resolveRoomById, wallClockMs = systemWallClockMs)`(P5), 받은 인스턴스를 참조 그대로 싣는다.
    - `ws/commandRegistryDeps.ts:77`: `assembleInfoDeps(wiring.castDeps, wiring.moveDeps.tryMoveDeps.currentHour, wiring.resolveRoomById)`. `liveWorldWiring.ts`는 바꾸지 않는다.
  - [x] T4.2 — Implement runLook in new ws/handlers/infoLook.ts following oracle order
    - 순서(첫 일치에서 멈춘다): ① `target === ''` → 현재 방 `projectRoomView(room, deps.resolveCharacterName, {observerId, resolveActorFlags})`를 `kind:'room'`으로(실명 검사 없음) ② `composeCharacterFlags(character, now)` 1회 → PBLIND면 `LOOK_MESSAGES.blind` ③ `findExit(room, target, ordinal ?? 1, flags)` → `hasFlag(exit.flags, XCLOSD)`면 `exitClosed`, `deps.resolveRoomById(exit.targetRoomId)`가 `undefined`이거나 `roomId`가 현재 방과 같으면 `noMap`, 대상 방 `hasFlag(flags, RONMAR) || hasFlag(flags, RONFML)`면 `roomUnseeable`, 아니면 대상 방 뷰 ④ `resolveCarriedObject(live.inventory, target, flags, ordinal)` → 없으면 `resolveRoomItem(room, target, flags, ordinal)`(순수 함수 직접 호출) → `judgeLookItem` ⑤ `target === '나'`면 self, 아니면 `deps.resolveRoomCreature(room, target, flags, ordinal)` → monster ⑥ `deps.resolveRoomPlayer(room, target, {characterId, flags}, ordinal)` → `liveRegistry.get` → player ⑦ `notFound`.
    - monster 결과: `name`, `mirror = isMirrorName(creature.name, 관찰자 이름)`, `male = F_ISSET(creature.flags, MMALES)`, `description = creature.description ?? ''`, `glow = monsterGlow(alignment ?? 0, PKNOWA)`, `wound = computeMonsterWound(hpcur, hpmax)`, `angry = enemies.includes(observerId)`, `fighting`: `enemies[0] === observerId` → `{you:true}`, `deps.resolveCharacterName(enemies[0])`가 비어 있지 않으면 `{name}`, 아니면 `null`, `consider = computeConsider(관찰자 level, creature.level)`, `equipment = []`.
    - self 결과: `subject:'self'`, `mirror:true`, `male = gender === 1`, `description:''`(D4), 광채는 monster 규칙에 본인 `alignment`, `wound = computeMonsterWound(hpCurrent, resolveEffectiveHpMax(character, now))`(P4), `angry:false`·`fighting:null`·`consider:0`, `equipment = wornInSlotOrder(live.inventory).map(({slot, name}) => ({slot, name}))`.
    - player 결과: `subject:'player'`, `mirror:false`, `male = gender === 1`, `description:''`, `glow = playerGlow(alignment, PKNOWA)`, `wound = computePlayerWound(hpCurrent, resolveEffectiveHpMax(대상 character, now))`, `angry:false`·`fighting:null`·`consider:null`, 장비는 대상의 `wornInSlotOrder`.
    - 거부는 `ruleRejected(LOOK_MESSAGES.*, command.id)`(기존 `itemUseCommon.ts`).
    - 파일은 400줄 이하로 유지하고 각 함수는 50줄 이하로 나눈다.
  - [x] T4.3 — Send info:observed to other occupants after creature results
    - `infoLook.ts`(또는 같은 폴더 새 모듈) 안의 전송 함수: 행위자 이름 `deps.resolveCharacterName(actorId)`가 비면 생략, 이벤트 `{type:'info:observed', actor, target: mirror ? null : 대상 이름}`, `deps.sendToRoom(room, actorObservedFor(deps.resolveActorFlags, event, actorId), new Set([actorId]))`(#259 투명 행위자 필터), `isolateCall`로 격리해 전송 실패가 본인 결과를 막지 않게 한다.
    - 방·아이템 결과와 거부에는 보내지 않는다.
  - [x] T4.4 — Delegate look action from createInfoHandler
    - `ws/handlers/infoCommand.ts` switch에 `case 'look': return runLook(scene, command)` 한 분기만 더한다(머리 주석 단계 목록에 한 줄 추가).
  - [x] T4.5 — Extend info harness and write handler tests for every branch
    - `infoCommand.testutil.ts`: 새 deps 필드를 실 하네스 인스턴스로 채우고, 현재 방 출구·`resolveRoomById`용 추가 방 주입 옵션을 더한다. 기존 옵션은 그대로 둔다.
    - `infoLook.test.ts`(새 파일): 판정 순서 표의 각 갈래, 순서 우선순위(실명이 출구보다 먼저, 인자 없음은 실명이어도 방 결과, 출구 이름과 아이템 이름이 겹치면 출구, 소지품이 바닥보다 먼저, 미착용이 착용보다 먼저, `나`가 같은 이름 몬스터보다 먼저, 몬스터가 사람보다 먼저), 출구 4갈래(닫힘·대상 방 없음·현재 방과 같음·RONMAR/RONFML), 서수 지목, OINVIS 소지품과 PDINVI, self 부상이 잠력격발 유효 hpmax로 판정됨, 몬스터 `fighting` 3갈래, 관찰 통지(수신자·거울 `target:null`·투명 행위자와 은둔감지 없는 관찰자 생략·방/아이템/거부에는 없음).
    - `infoDeps.test.ts`·`commandRegistryDeps.test.ts`: `deps.info.resolveRoomById`가 `wiring.resolveRoomById`와 같은 참조이고 새 필드가 시전 deps 참조와 같음을 단언한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/infoLook.test.ts src/ws/infoDeps.test.ts src/ws/commandRegistryDeps.test.ts` 통과
  - [x] 하네스가 반환 이벤트마다 `serverEventSchema.safeParse` 성공을 단언한다(look 세 kind 포함)
  - [x] 기존 `infoCommand` compare·status·time 테스트가 수정 없이 통과한다 — 기존 정보 명령 동작 보존
  - [x] `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts` 출력이 비어 있다 — 조립은 `assembleInfoDeps`·`commandRegistryDeps.ts`에서만
  - [x] `wc -l packages/server/src/ws/handlers/infoLook.ts` 결과가 400 이하다
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port` 출력이 비어 있다
- **Done**: f22a997304e6468964e2896dbdc54206cea7ab95
- **Commit**: `feat(server): 봐 명령 핸들러와 관찰 통지를 연결한다`

### [x] Story 5: 웹 명령 줄 봐 해석과 결과 문구를 더한다
- **Type**: tdd
- **Goal**: `봐`·`보다`·`조사`가 `info:query{action:'look'}`를 보내고, look 결과와 관찰 통지를 원본 문구로 그린다(스펙 Goal 7, §3.2·§3.3, P2·P3·P8).
- **Tasks**:
  - [x] T5.1 — Interpret look verb in interpretInfoCommand and register handler
    - `interpretInfoCommand.ts`: `InfoHandler`에 `'look'`, `TARGETED_SPECS`에 `look: { action: 'look', notFound: INFO_LOCAL_REJECT.lookNotFound }`(`'그런 건 보이지 않습니다.'`, P6). 인자 없음 → `target: ''`, 첫 인자만 대상, 서수 범위 밖 → 로컬 거부.
    - `interpretCommandLine.ts` HANDLERS에 `['look', (parsed) => interpretInfoCommand('look', parsed)]` 한 줄을 더한다.
  - [x] T5.2 — Render look results and info:observed in new describeLookEvent.ts
    - room(P3 줄 순서·빈 값 규칙): 점유자는 `selfCharacterId`와 같은 `characterId`를 빼고 `, `로 잇는다. 몬스터는 개체마다 `name` 한 줄(D1·D2). 아이템은 `{a, b}이(가) 놓여져 있습니다.`.
    - item: 묘사(빈 문자열 → `특별한 점이 없습니다.`), 광채 줄(c2:126-131), `내용물: a, b.`(빈 배열이면 생략, c2:133-138), `{name}은(는) {무기 문구}`(c2:141-147), 내구도 줄(c2:154-157).
    - creature: 첫 줄 거울(c2:169) / `당신은 {name}을(를) 봅니다.`(c2:174·238), 묘사(monster 빈 문자열 → c2:187 원문, self·player → `{그|그녀}는 {description}서 있습니다.`), 광채(c2:193-199), 부상(c2:201-215·262-264), 적의(c2:216-218), 교전(`{you}` → c2:221, `{name}` → c2:224의 `%S%j "2"`를 `와(과)`로 병기), `consider`(creature.c:683-710, null이면 생략), 장비 `[{label}] {name}`(`WEAR_SLOT_ORDER` 순서, slot→label 매핑).
    - info:observed: `target === null` → c2:171 원문(`{actor}이(가) …`), 아니면 c2:176·239 원문(`{actor}이(가) {target}을(를) 봅니다.`).
    - 모든 원문은 P8의 iconv로 옮기고 상수마다 원문 줄 번호 주석을 단다. 조사는 스펙 §3.2 병기 규칙.
  - [x] T5.3 — Delegate look and observed rendering from describeInfoEvent
    - `describeInfoEvent(event, selfCharacterId: string | null = null)`: `info:observed`와 `info:result` look을 `describeLookEvent`에 위임한다. `describeEvent.ts:232`는 `describeInfoEvent(event, selfCharacterId)`로 넘긴다. 기존 compare·status·time 분기는 그대로 둔다.
  - [x] T5.4 — Write interpreter, renderer and App flow tests
    - `interpretInfoCommand.test.ts`: `봐` → `target:''`, `오크 봐`, `오크 2 봐`, `나 봐`, 서수 0·100 → 로컬 거부, `보다`·`조사`도 같은 action.
    - `describeLookEvent.test.ts`: P3 빈 값 표(빈 이름·빈 설명·출구 없음·본인만 있는 방·몬스터/아이템 없음), 본인 제외, item·creature 각 줄 유무 조합, consider −4..4 문구, 장비 순서가 `WEAR_SLOT_ORDER`를 따름, 관찰 통지 두 문구.
    - `App.info.test.tsx`: `봐` 입력 → `info:query{action:'look', target:''}` 프레임 → room 결과 로그 행.
    - `App.test.tsx:861` 부근 비활성 송신 차단 단언에 `"type":"info:query"` 미송신도 더한다(봐가 이제 echo가 아니라 info:query로 풀리므로 기존 단언만으로는 차단을 검증하지 못한다).
    - `EventLog.test.tsx`: look 결과 행이 기존 `MULTILINE_EVENT_TYPES`(`info:result`)로 줄바꿈이 보존됨을 1건 단언한다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretInfoCommand.test.ts src/components/describeLookEvent.test.ts src/components/describeInfoEvent.test.ts src/components/EventLog.test.tsx src/App.info.test.tsx src/App.test.tsx` 통과
  - [x] 기존 `describeInfoEvent` compare·status·time 테스트가 수정 없이 통과한다 — 기존 문구 보존
  - [x] P3 빈 값 표의 각 행이 테스트 케이스로 하나씩 존재한다(빈 이름 → `== 이름 없는 곳 ==`, 출구 없음 → `[ 출구 : 없음  ]` 등)
  - [x] `App.test.tsx`의 비활성 송신 단언이 `debug:echo`와 `info:query` 둘 다 검사한다
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port` 출력이 비어 있다
- **Done**: 0ab4e93564fba70e7c4104a2b4cc6c9a8acfb458
- **Commit**: `feat(client): 봐 명령 입력 해석과 결과 문구를 더한다`

### [ ] Story 6: 기준 문서에 봐 명령 계약과 몬스터 묘사를 반영한다
- **Type**: config
- **Goal**: `transport-protocol.md`·`info-commands.md`·`world-view.md`를 이 토픽의 계약·결정과 맞춘다(스펙 Goal 8, D1·D2).
- **Tasks**:
  - [ ] T6.1 — Document look command, result, observed event and version in transport-protocol.md
    - `docs/specs/transport-protocol.md`: 새 프로토콜 버전 항목, `info:query` look variant, `info:result` look 세 kind(P1 스키마 모양), `info:observed`(수신자·투명 행위자 필터), 공용 `roomViewShape`.
  - [ ] T6.2 — Add look sub-topic section to info-commands.md
    - `docs/specs/info-commands.md`: 판정 순서 표(스펙 §1.1), deps 조립(`assembleInfoDeps`의 `resolveRoomById`), 계획 결정 P3·P4·P6, 비범위(스펙 §5).
  - [ ] T6.3 — Replace approximation note in world-view.md with intended differences
    - `docs/specs/world-view.md:133`의 "몬스터 표시 문구가 근사" 항목을 D1(`(xN)` 묶음 없음)·D2(방 목록은 이름, 묘사는 `봐`) 의도된 차이로 고치고, `CreatureInstance.description` 선택 필드와 봐 방 결과가 같은 `RoomView`를 쓴다는 점을 적는다.
- **Completion Criteria**:
  - [ ] `grep -n 'info:observed' docs/specs/transport-protocol.md`가 1줄 이상 출력한다
  - [ ] `grep -n "'look'" docs/specs/info-commands.md`가 1줄 이상 출력한다
  - [ ] `grep -n '몬스터 표시 문구가 근사' docs/specs/world-view.md`가 exit 1로 끝나고 출력이 없다
  - [ ] 문서에 적은 `PROTOCOL_VERSION` 값이 `packages/shared/src/protocol/version.ts`의 값과 같다
  - [ ] `git diff --name-only -- legacy/muhan packages/port` 출력이 비어 있고, `git diff --name-only develop...HEAD -- legacy/muhan packages/port`도 비어 있다
- **Commit**: `docs(specs): 봐 명령 계약과 몬스터 묘사를 기준 문서에 반영한다`
