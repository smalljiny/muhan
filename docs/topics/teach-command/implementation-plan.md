# Implementation Plan: teach-command

## Overview
오라클 `가르쳐 <대상> <주문명>`(teach, `legacy/muhan/src/magic1.c:125-249`)을 라이브 명령으로 연결한다. 먼저 shared 와이어 계약(`progress:teach` 명령, 결과 이벤트 `progress:taught`·`progress:learned`·`progress:teachObserved`, `PROTOCOL_VERSION` 32 → 33)을 확정한다. 그 위에서 서버 핸들러(게이트 8단계, 대상 spell store 갱신, 영속 마킹, 통지 세 종)와 웹 클라이언트(명령 줄 해석, 이벤트 문구)를 서로 겹치지 않는 파일로 나눠 병렬로 구현한다. 마지막으로 라이브 세션 셋(시전자·대상·관찰자)을 쓰는 서버 통합 테스트로 전 경로를 검증한다. 규칙 판정 순수 함수 `teach()`(`packages/server/src/magic/learning.ts`)는 이미 있으므로, 시전자 게이트를 `checkTeachCaster`로 분리하는 리팩터만 더한다.

### 의존 관계와 병렬 실행

```
Story 1 (shared 와이어 계약)
  ├─> Story 2 (server 핸들러·연결)  ──> Story 4 (server 라이브 통합 테스트)
  └─> Story 3 (client 해석·표시)
```

- Story 2와 Story 3은 Story 1에만 의존한다. 두 Story가 고치는 파일은 겹치지 않는다(Story 2는 `packages/server/**`만, Story 3은 `packages/client/src/commandLine/**`과 `packages/client/src/components/describe*.ts`만).
- Story 1은 새 이벤트 타입 때문에 컴파일이 깨지는 client 전수 분류표(`Record<ServerEvent['type'], boolean>` 두 개)까지 함께 고친다. 그래서 Story 1 커밋만으로 세 패키지의 type-check·test가 통과하고, Story 3은 그 두 파일을 건드리지 않는다.
- Story 4는 Story 2의 프로덕션 조립(`buildGameCommandDeps` → 레지스트리 `progress:teach`)을 쓰므로 Story 2 뒤에 온다. client 파일은 건드리지 않는다.

## Spec Reference
> Based on: `docs/topics/teach-command/spec.md`

## Story List

### [ ] Story 1: 전수 와이어 계약(명령·이벤트 세 종·버전 33) 추가
- **Type**: tdd
- **Depends on**: 없음
- **Goal**: `clientCommandSchema`에 `progress:teach`를, `serverEventSchema`에 `progress:taught`·`progress:learned`·`progress:teachObserved`를 더하고 `PROTOCOL_VERSION`을 33으로 올린다. 이 커밋만으로 shared·server·client의 type-check와 test가 통과한다.
- **Tasks**:
  - [ ] T1.1 — Write failing contract tests for progress:teach and the three events
    - `packages/shared/src/protocol/commands.test.ts`: `{type:'progress:teach', target, spell}` 통과, `ordinal`·`id` 선택 필드 통과, `target`·`spell` 누락 거부, 빈 문자열 거부, `COMMAND_TARGET_MAX` 초과 거부(`target`·`spell` 각각), 알 수 없는 키 거부(strict), `ordinal` 0·`COMMAND_ORDINAL_MAX` 초과 거부.
    - `packages/shared/src/protocol/events.test.ts`: 세 이벤트 각각 정상 통과, 필수 필드 누락·빈 이름 거부, `correlationId` 같은 추가 키 거부(strict). `progress:learned.spells`는 길이 16·원소 0~255, `spellNo`는 0~127(`progress:studied`와 같은 상한).
    - `progress:learned.spells`가 `characterSchema.shape.spells`와 같은 형태인지 대조하는 드리프트 차단 테스트(`progress:studied` 기존 관용구, `events.test.ts:543` 선례).
    - `packages/shared/src/protocol/version.test.ts`·`packages/shared/src/protocol/index.test.ts`의 기대값 32 → 33.
  - [ ] T1.2 — Extract the cast spell-name field schema and add the progress:teach variant
    - `packages/shared/src/protocol/commands.ts`의 `progress:cast` 인라인 필드 `spell: z.string().min(1).max(COMMAND_TARGET_MAX)`를 모듈 상수(예: `spellNameFieldSchema`)로 뽑고 `progress:cast`와 `progress:teach`가 같은 상수를 쓴다. 새 상한 상수는 만들지 않는다(스펙 §3.1).
    - `progress:teach` variant: `z.strictObject({ type: z.literal('progress:teach'), ...targetOrdinalPayloadSchema.shape, spell: spellNameFieldSchema, id: z.string().optional() })`. 위치는 `progress:study` variant 바로 뒤. 주석에 상관 키 규칙(결과는 상태 이벤트, 거부만 error가 id를 반향)과 학습 계열 네임스페이스 근거(D1)를 적는다.
  - [ ] T1.3 — Add the three teach result events to serverEventSchema
    - `packages/shared/src/protocol/events.ts`의 `progress:studied` variant 뒤에 인라인으로 둔다. `SPELL_MASK_BYTES`가 이 파일의 비공개 상수라 별도 모듈로 빼면 `events.ts` ↔ 새 모듈 순환이 생긴다.
    - `progress:taught`: `targetName: z.string().min(1)`, `spellNo`(0~`SPELL_MASK_BYTES*8-1`), `spellName: z.string().min(1)`.
    - `progress:learned`: `teacherName`, `spellNo`, `spellName`, `spells: z.array(z.int().min(0).max(255)).length(SPELL_MASK_BYTES)`.
    - `progress:teachObserved`: `teacherName`, `targetName`, `spellName`.
    - 셋 다 `correlationId`를 싣지 않는다(`progress:studied` 선례). 주석에 수신자(시전자·대상·관찰자)와 원본 위치(`magic1.c:241`·`:238`·`:244`), D2·D7 근거를 적는다.
  - [ ] T1.4 — Bump PROTOCOL_VERSION from 32 to 33
    - `packages/shared/src/protocol/version.ts`.
  - [ ] T1.5 — Classify the three new events in the client exhaustive tables
    - `packages/client/src/transport/errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `progress:taught: true`(요청 소켓에만 가는 본인 조작 결과, `progress:studied` 선례), `progress:learned: false`(타인 조작의 대상 통지, `magic:received` 선례), `progress:teachObserved: false`(관찰 통지, `magic:observed` 선례). 각 항목에 근거 주석을 단다.
    - `packages/client/src/components/combatLogFilter.ts` `COMBAT_LOG_TYPES`: 세 키 모두 `false`(전투가 아닌 학습 통지라 이벤트 로그에 남는다).
    - 두 표의 기대표 테스트(`packages/client/src/transport/errorLifetime.test.ts`·`packages/client/src/components/combatLogFilter.test.ts`)에 같은 값을 더한다.
  - [ ] T1.6 — Verify shared, server, and client still type-check and pass tests
    - server에는 아직 `progress:teach` 핸들러가 없다. 레지스트리 미등록 명령은 `unknown_type`으로 거부되며 기존 동작이다.
- **Completion Criteria**:
  - [ ] `pnpm --filter shared test`가 exit 0이고, T1.1의 새 테스트가 모두 실행돼 통과한다.
  - [ ] `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`가 모두 exit 0이다.
  - [ ] `pnpm --filter server test`·`pnpm --filter client test`가 exit 0이다(기존 동작이 깨지지 않음).
  - [ ] `grep -n 'PROTOCOL_VERSION = 33' packages/shared/src/protocol/version.ts`가 한 줄을 출력한다.
  - [ ] `progress:cast`와 `progress:teach`의 `spell` 필드가 같은 상수를 참조한다. `grep -n 'z.string().min(1).max(COMMAND_TARGET_MAX)' packages/shared/src/protocol/commands.ts`의 출력에서 `spell:` 인라인 선언은 0건이고 상수 정의만 1건 있다.
  - [ ] `progress:learned.spells`와 `characterSchema.spells`의 형태 대조 테스트가 있고 통과한다.
  - [ ] `errorLifetime.ts`·`combatLogFilter.ts`에 세 키가 T1.5의 값으로 있고, 대응 테스트 기대표도 같은 값이다.
- **Commit**: `feat(shared): 전수 명령과 결과 이벤트 세 종을 와이어 계약에 더한다`
  ```
  progress:teach 명령(target·ordinal·spell)과 수신자별 결과 이벤트
  progress:taught·progress:learned·progress:teachObserved를 추가하고
  PROTOCOL_VERSION을 33으로 올린다. 주문명 필드는 progress:cast와
  같은 스키마를 공유한다. 클라이언트 전수 분류표에 새 이벤트를 분류한다.
  ```

### [ ] Story 2: 서버 전수 핸들러와 명령 레지스트리 연결
- **Type**: tdd
- **Depends on**: Story 1
- **Goal**: `progress:teach`를 원본과 같은 게이트 순서로 판정하고, 성공하면 대상 spell store 갱신·영속 마킹·시전자 은신 해제·통지 세 종을 수행하는 핸들러를 실 서버 레지스트리에 연결한다.
- **Tasks**:
  - [ ] T2.1 — Write failing tests for checkTeachCaster and unchanged teach() order
    - `packages/server/src/magic/learning.test.ts`(기존 파일에 추가): `checkTeachCaster`가 PBLIND → `'blind'`, PSILNC → `'silence'`, 클래스(CARETAKER·MAGE·CLERIC 밖) → `'class'`, 통과 → `null`. 실명과 침묵이 같이 켜지면 `'blind'`.
    - 기존 `teach()` 테스트는 고치지 않고 그대로 통과해야 한다(반환 계약 `TeachFailure` 6종과 판정 순서 보존).
  - [ ] T2.2 — Extract checkTeachCaster from teach() in learning.ts
    - `packages/server/src/magic/learning.ts`: `export type TeachCasterFailure = 'blind' | 'silence' | 'class'`, `export function checkTeachCaster(caster: Pick<TeachCaster, 'class' | 'flags'>): TeachCasterFailure | null`. `teach()`는 첫 단계로 이 함수를 부르고 실패면 그 사유로 `unchanged`를 돌려준다. 나머지 판정(주문 존재 → 지식 → spllv)은 그대로 둔다.
  - [ ] T2.3 — Write failing handler tests for gates, success, and notifications
    - 새 파일 `packages/server/src/ws/handlers/teach.test.ts`(필요하면 `teach.testutil.ts`). fake deps로 다음을 검증한다:
    - 게이트 8단계가 순서대로 각 원문 문구의 `error{rule_rejected}` **1개**를 돌려준다: 실명 `아무것도 보이지 않습니다!`, 침묵 `당신은 한마디도 할수 없습니다!`, 클래스 `도술사와 불제자만이 전수시킬 수 있는 능력이 있습니다`, 대상 없음 `그런 사람은 존재하지 않습니다`, 주문 없음 `그런 주문이 존재하지 않습니다`, 주문 모호 `주문이름이 이상합니다`, 지식 `당신은 아직 그런 주문을 터득하지 못했습니다`, spllv `그 주문을 다른 사람에게 전수시킬 수 없습니다`.
    - 순서 검증: 실명인 시전자가 없는 대상·없는 주문을 지목해도 실명 문구가 나온다. 클래스 밖 시전자가 없는 대상을 지목해도 클래스 문구가 나온다(D3).
    - 모든 거부에서 `liveRegistry.register`·`markCharacterDirty`·`releaseStealth`·`sendToCharacter`·`sendToRoom` 호출 0회. `id`가 있으면 `correlationId`로 반향한다.
    - 대상이 해석됐지만 라이브 엔트리가 레지스트리에 없으면 `그런 사람은 존재하지 않습니다`로 거부한다.
    - 라이브 미등록 시전자는 `error{internal}`을 돌려준다.
    - 성공(타인 대상): 대상 엔트리가 주문 비트가 켜진 `spells`로 교체 등록된다. `markCharacterDirty(targetId, character)` 정확히 1회. `releaseStealth(casterId)` 1회. `sendToCharacter(targetId, progress:learned{teacherName, spellNo, spellName, spells})`. 반환값은 `progress:taught{targetName, spellNo, spellName}` 하나. `sendToRoom`은 시전자·대상을 exclude하고 `progress:teachObserved{teacherName, targetName, spellName}`를 보낸다.
    - 성공(자기 전수, D4): 레지스트리 교체 1회(은신 해제 결과 엔트리에 spells를 실음), 마킹 1회, `sendToCharacter` 0회, 반환값 `[progress:learned, progress:taught]` 순서, 관찰자 exclude는 시전자 하나.
    - 관찰자 가시성: 시전자 또는 대상이 PINVIS이고 관찰자에게 PDINVI가 없으면 그 관찰자에게는 `progress:teachObserved`가 가지 않는다(이름을 가린 이벤트도 보내지 않는다).
    - 은신 해제 뒤 교체: `releaseStealth`가 돌려준 엔트리(hidden 해제)를 기준으로 교체해, 자기 전수에서 hidden이 되살아나지 않는다.
    - 플래그 합성은 명령당 1회: `now()` 호출 1회, 같은 flags가 게이트와 리졸버 관찰자 flags에 쓰인다.
  - [ ] T2.4 — Implement createTeachHandler in ws/handlers/teach.ts
    - `packages/server/src/ws/handlers/teach.ts`. 순서: `command.type` narrow → 라이브 시전자 조회(없으면 internal) → `composeCharacterFlags(live.character, now)` 1회 → `checkTeachCaster` → `resolveRoom(casterId)`·`resolveRoomPlayer(room, command.target, {characterId: casterId, flags}, command.ordinal)` → 대상 라이브 엔트리 조회 → `spellByName(command.spell)`(notFound·ambiguous 거부) → `teach({class, spells, flags}, {spells: target.character.spells}, spellNo)` → 성공 처리.
    - 거부 문구 표는 `Record<TeachFailure | 'no-target' | 'ambiguous-spell', string>`로 두어 누락을 컴파일이 막는다(`study.ts` `REJECT_MESSAGES` 선례). `unknown-spell`은 5번 문구로 사상한다(도달하지 않지만 표에 둔다, 스펙 §3.2).
    - 성공 처리 순서(스펙 §3.2): ① `releaseStealth(casterId) ?? live` ② 대상 엔트리를 `{ ...target.character, spells: [...result.spells] }`로 교체 등록(대상이 시전자면 ①의 엔트리에 실어 한 번만) ③ `markCharacterDirty(targetId, character)` 1회 ④ 대상에게 `progress:learned`(자기 전수면 반환 배열에 싣는다) ⑤ 관찰자 통지 ⑥ 시전자 `progress:taught` 반환.
    - 관찰자 통지는 `broadcastToObservers`(`packages/server/src/ws/observerBroadcast.ts`)에 `killed: false`, `alsoExclude: [targetId]`, `subjectIds: [targetId]`로 넘긴다(자기 전수면 둘 다 비운다). `executeSupportSpell.ts`의 `magic:observed` 송신 선례를 따른다.
    - 이름은 방 뷰와 같은 인스턴스인 `resolveCharacterName`으로 해석한다. `spellName`은 `spellByNo(spellNo).koreanName`이다.
    - 파일 머리 주석에 게이트 순서·원본 줄번호·D3·D4·D6·D8 근거를 적는다. 함수는 50줄 이하로 나눈다(게이트·성공 처리·통지 헬퍼).
  - [ ] T2.5 — Assemble TeachHandlerDeps from castDeps and register progress:teach
    - 새 파일 `packages/server/src/ws/teachDeps.ts`: `TeachHandlerDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'resolveRoom' | 'resolveRoomPlayer' | 'resolveCharacterName' | 'resolveActorFlags' | 'now' | 'releaseStealth' | 'markCharacterDirty' | 'sendToCharacter' | 'sendToRoom' | 'logger'>`와 참조를 그대로 싣는 `assembleTeachDeps(castDeps)`(`shopDeps.ts`·`doorDeps.ts` 선례, 라우터를 import하지 않는다).
    - `packages/server/src/ws/router.ts`: `GameCommandDeps.teach?: TeachHandlerDeps`와 `registry.set('progress:teach', createTeachHandler(deps.teach))`.
    - `packages/server/src/ws/commandRegistryDeps.ts`: `teach: assembleTeachDeps(wiring.castDeps)`. 머리 주석의 명령 목록에 teach를 더한다.
  - [ ] T2.6 — Assert progress:teach registration in the wiring tests
    - `packages/server/src/ws/liveWorldWiring.test.ts`의 등록 검증(`registry.has('progress:study')` 근처)에 `progress:teach` 등록·미등록 단언을 같은 형식으로 더한다.
- **Completion Criteria**:
  - [ ] `pnpm --filter server test -- learning teach liveWorldWiring`이 exit 0이고 T2.1·T2.3·T2.6의 새 테스트가 모두 통과한다.
  - [ ] 기존 `teach()` 테스트를 고치지 않고 통과한다(`TeachFailure` 6종과 판정 순서 보존). `git diff --stat`에서 기존 `teach()` 단언 줄은 삭제 0건이다.
  - [ ] 게이트 8단계 각각이 원문 문구의 `error{rule_rejected}` 1개를 돌려주고, 모든 거부에서 레지스트리·마킹·은신 해제·송신 호출이 0회임을 테스트가 단언한다.
  - [ ] 실명·클래스 게이트가 대상·주문명 해석보다 먼저 평가됨을 테스트가 단언한다.
  - [ ] 성공 시 대상 `markCharacterDirty` 정확히 1회, 시전자 문서에 대한 추가 마킹 0회(은신 해제 헬퍼 내부 처리는 제외)를 테스트가 단언한다.
  - [ ] 자기 전수에서 반환값이 `[progress:learned, progress:taught]`이고 레지스트리 교체가 1회임을 테스트가 단언한다.
  - [ ] 투명 당사자를 볼 수 없는 관찰자에게 `progress:teachObserved`가 가지 않음을 테스트가 단언한다.
  - [ ] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다.
  - [ ] `grep -rn "'progress:teach'" packages/server/src/ws/router.ts`가 등록 줄 1건을 출력한다.
  - [ ] 이 Story의 변경 파일이 모두 `packages/server/` 아래다(`git diff --name-only HEAD~1` 확인).
- **Commit**: `feat(server): 같은 방 사람에게 주문을 전수하는 명령을 연결한다`
  ```
  progress:teach 핸들러가 실명·침묵·클래스 → 대상 → 주문명 → 지식 →
  전수등급 순서로 판정하고, 성공 시 대상 spell store를 갱신해
  write-behind로 마킹한 뒤 대상·시전자·관찰자에게 결과를 알린다.
  시전자 게이트를 checkTeachCaster로 분리해 해석보다 먼저 평가한다.
  ```

### [ ] Story 3: 클라이언트 가르쳐 명령 줄 해석과 전수 이벤트 문구
- **Type**: tdd
- **Depends on**: Story 1
- **Goal**: 명령 줄 `<대상>[ 서수] <주문명> 가르쳐`를 `progress:teach`로 보내고, 인자 부족·서수 범위 밖은 원문 문구로 로컬 거부하며, 결과 이벤트 세 종을 원문 문구로 이벤트 로그에 표시한다.
- **Tasks**:
  - [ ] T3.1 — Decode the original teach messages from magic1.c
    - `iconv -f EUC-KR -t UTF-8 legacy/muhan/src/magic1.c | sed -n '136,139p;162,165p;237,246p'`로 원문을 읽는다. 대상 문구(:239), 시전자 문구(:241), 관찰자 문구(:244-245), 인자 부족 문구(:137), 대상 없음 문구(:163)를 확인한다.
    - 표시 규칙(`describeEvent.ts` 머리 주석 관례): 원문 `\n` 조각은 앞뒤 공백을 다듬어 공백 하나로 잇는다. `%M`·`%s`는 이름·주문명으로 바꾼다. 이름 바로 뒤 조사는 병기(`이(가)`·`을(를)` 등)한다. 그 밖의 낱말·띄어쓰기·마침표는 원문 그대로다.
  - [ ] T3.2 — Write failing tests for interpretTeachCommand
    - 새 파일 `packages/client/src/commandLine/interpretTeachCommand.test.ts`:
    - `철수 회복 가르쳐` → `{type:'progress:teach', target:'철수', spell:'회복'}`.
    - `철수 2 회복 가르쳐` → `ordinal: 2`가 실린다. 서수 1은 싣지 않는다.
    - 인자 0개(`가르쳐`)·1개(`철수 가르쳐`) → `reject('누구에게 비법을 전수시키실겁니까?')`(원문 :137 확인값), 명령을 보내지 않는다.
    - 대상 서수 범위 밖(0·음수·`COMMAND_ORDINAL_MAX` 초과) → 대상 없음 원문(:163, 앞뒤 `\n`만 뺀 값)으로 로컬 거부(`interpretItemUseCommand`의 서수 거부 선례).
    - 주문명 뒤 숫자(주문 인자의 서수)와 셋째 이후 인자는 무시한다(원본은 `str[2]`만 `strcmp`한다).
    - 대상·주문명이 `COMMAND_TARGET_MAX`보다 길면 `truncateTarget`으로 잘라 보낸다.
    - 만든 명령이 모두 `clientCommandSchema.safeParse`를 통과한다.
    - `packages/client/src/commandLine/interpretCommandLine.test.ts`에 `가르쳐`가 더 이상 passthrough가 아니라 `command`로 해석된다는 케이스를 더한다.
  - [ ] T3.3 — Implement interpretTeachCommand and register it in HANDLERS
    - 새 파일 `packages/client/src/commandLine/interpretTeachCommand.ts`: `TEACH_LOCAL_REJECT`(인자 부족·대상 없음 원문) 상수, `interpretTeachCommand(parsed)`. 대상은 `toArgNameForm`, 주문명은 `truncateTarget(second.word)`로 만든다.
    - `packages/client/src/commandLine/interpretCommandLine.ts` `HANDLERS`에 `['teach', interpretTeachCommand]`를 더한다.
  - [ ] T3.4 — Write failing tests for the three teach event texts
    - 새 파일 `packages/client/src/components/describeTeachEvent.test.ts`: `progress:taught`·`progress:learned`·`progress:teachObserved` 각각이 T3.1에서 정한 한 줄 문구가 된다(이름·주문명 치환, 조사 병기 포함). 다른 이벤트에는 `undefined`.
    - `packages/client/src/components/describeEvent.test.ts`(기존 파일)에 `describeEvent`가 세 이벤트를 원시 JSON이 아닌 문구로 돌려주는 케이스를 더한다.
    - `progress:learned.spells`는 읽지 않는다(스펙 §5) — 같은 이벤트에서 `spells` 값만 바꿔도 문구가 같음을 단언한다.
  - [ ] T3.5 — Implement describeTeachEvent and hook it into describeEvent
    - 새 파일 `packages/client/src/components/describeTeachEvent.ts`(`describeShopEvent.ts`·`describeDoorEvent.ts` 선례). 머리 주석에 원문 위치와 변환 규칙을 적는다.
    - `packages/client/src/components/describeEvent.ts`: import와 위임 한 줄(`describeShopEvent` 뒤)을 더하고, 머리 주석의 위임 목록에 한 줄을 더한다.
- **Completion Criteria**:
  - [ ] `pnpm --filter client test -- interpretTeachCommand interpretCommandLine describeTeachEvent describeEvent`가 exit 0이고 T3.2·T3.4의 새 테스트가 모두 통과한다.
  - [ ] 인자 0·1개 입력이 `kind: 'reject'`이고 메시지가 원문 :137 디코드 값과 같음을 테스트가 단언한다.
  - [ ] 대상 서수 범위 밖 입력이 대상 없음 원문으로 로컬 거부됨을 테스트가 단언한다.
  - [ ] 해석기가 만든 모든 명령이 `clientCommandSchema.safeParse`를 통과함을 테스트가 단언한다.
  - [ ] 세 이벤트의 표시 문구가 T3.1의 원문 디코드 값(조사 병기 적용)과 일치하고, `progress:learned.spells`를 읽지 않음을 테스트가 단언한다.
  - [ ] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다.
  - [ ] 이 Story의 변경 파일이 모두 `packages/client/src/commandLine/`·`packages/client/src/components/` 아래이고, `errorLifetime.ts`·`combatLogFilter.ts`는 바뀌지 않는다(`git diff --name-only HEAD~1` 확인).
- **Commit**: `feat(client): 가르쳐 명령 줄 해석과 전수 결과 문구를 더한다`
  ```
  `<대상>[ 서수] <주문명> 가르쳐`를 progress:teach로 보내고, 인자가
  부족하거나 대상 서수가 범위를 벗어나면 원문 문구로 로컬 거부한다.
  전수 결과 이벤트 세 종을 원문 문구로 이벤트 로그에 표시한다.
  ```

### [ ] Story 4: 라이브 세션 간 전수 통합 테스트
- **Type**: tdd
- **Depends on**: Story 2
- **Goal**: 프로덕션 조립으로 만든 레지스트리의 `progress:teach`가 같은 방 라이브 세션 셋(시전자·대상·관찰자)에서 대상 spell store를 실제로 바꾸고 영속 마킹하며, 관찰자 세션이 통지를 받음을 검증한다(스펙 Goal 6).
- **Tasks**:
  - [ ] T4.1 — Write the teach live-world integration test with three sessions
    - 새 파일 `packages/server/src/ws/teachLiveWorld.integration.test.ts`. `castSupportLiveWorld.integration.test.ts`의 하네스(`creatureTickLiveWorld.testutil.js`의 `useTrackedHarness`·`player`)와 `createCommandRegistry`·`dispatch` 관용구를 따른다. 굴림이 없으므로 rng mock은 두지 않는다.
    - 같은 방에 A(MAGE, 전수할 주문 비트 보유), B(대상, 그 주문 미보유), C(관찰자)를 둔다.
    - 성공 시나리오: A가 `{type:'progress:teach', target:<B 이름>, spell:<주문명>}`을 dispatch → B의 라이브 엔트리 `character.spells`에 비트가 켜진다. B 전송 함수가 `progress:learned`, C가 `progress:teachObserved`를 받고, A의 반환 이벤트는 `progress:taught`다. 하네스의 마킹 seam(write-behind)에 B 문서가 기록된다.
    - 거부 시나리오: A가 모르는 주문을 지목하면 `error{rule_rejected}` 1개, B의 `spells` 불변, B·C 수신 0건.
    - 은신 해제: A가 은신 상태에서 성공하면 A의 hidden이 풀린다.
  - [ ] T4.2 — Verify the full server suite still passes
- **Completion Criteria**:
  - [ ] `pnpm --filter server test -- teachLiveWorld`가 exit 0이고 성공·거부·은신 해제 시나리오가 모두 실행돼 통과한다.
  - [ ] 성공 시나리오에서 B의 라이브 `spells`가 바뀌고 B 문서 마킹이 관측됨을 테스트가 단언한다.
  - [ ] 관찰자 C가 `progress:teachObserved`를 정확히 1건 받고, A·B는 그 이벤트를 받지 않음을 테스트가 단언한다.
  - [ ] 거부 시나리오에서 B의 `spells` 불변과 B·C 수신 0건을 테스트가 단언한다.
  - [ ] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다.
- **Commit**: `test(server): 라이브 세션 셋으로 주문 전수 경로를 검증한다`
