# 전수(teach) 명령 연결 Spec

**Status**: Draft
**Date**: 2026-12-19
**Author**: @smalljiny
**Issue**: #119

> **Scope**: 오라클 `가르쳐 <대상> <주문명>`(teach)을 라이브 명령으로 연결한다. 와이어 명령·결과 이벤트 추가, 서버 핸들러(대상·주문명 해석, 게이트 순서, 대상 spell store 갱신과 영속 마킹, 시전자·대상·관찰자 통지), 웹 클라이언트 명령 줄 해석과 이벤트 표시까지 다룬다.

## 1. Overview

### 1.1 Background

- 원본 `teach()`(`legacy/muhan/src/magic1.c:125-249`, 명령표 `global.c:352` `{ "가르쳐", 71, teach }`)는 같은 방 플레이어에게 자기가 아는 주문을 전수한다.
- 포트에는 규칙 판정 순수 함수 `teach(caster, target, spellNo)`(`packages/server/src/magic/learning.ts:171`)가 완성돼 있지만, 테스트 밖 호출처가 0건이고 `clientCommandSchema`에 대응 명령이 없다.
- 선행 결손이었던 `character.flags` 합성(#117)과 이름·주문명 매처(#118)는 모두 닫혔다. 대상 지목에는 `resolveRoomPlayer`(`world/roomTargetResolvers.ts`), 주문명 해석에는 `spellByName`(`shared/src/magic/catalog.ts`, 내부 `naming/matchSpellName`)이 있다. `matchSpellName` 헤더는 teach(`magic1.c:163`)를 소비자로 이미 명시한다.
- 클라이언트 오라클 동사표에는 `{ verb: '가르쳐', handler: 'teach' }`(`packages/client/src/commandLine/oracleVerbTable.ts:178`)가 있으나, 해석 핸들러 표(`interpretCommandLine.ts` `HANDLERS`)에 `teach`가 없어 passthrough(echo)로 떨어진다.
- 현재 `PROTOCOL_VERSION`은 32다.

### 1.2 Purpose

마법사·불제자·관리자(CARETAKER)가 원본처럼 같은 방 사람에게 주문을 전수할 수 있게 한다. 전수받은 주문은 대상의 spell store에 저장되고, 시전자·대상·같은 방 관찰자가 원본과 같은 순서·내용으로 결과를 본다.

### 1.3 Coupling Rationale

와이어 명령·이벤트(shared), 서버 핸들러(server), 클라이언트 해석·표시(client)는 하나의 의존 사슬이다. shared만 병합하면 서버가 새 명령을 처리하지 못하고, server만 병합하면 클라이언트가 명령을 보낼 수 없다. 한 PR로 묶는다.

## 2. Goals

1. `progress:teach` 명령이 와이어 계약에 있고, `PROTOCOL_VERSION`이 33으로 오른다.
2. 서버가 원본과 같은 게이트 순서로 판정한다: 실명 → 침묵 → 클래스 → 대상 해석 → 주문명 해석(없음·모호) → 시전자 지식 → 전수등급(spllv). 각 거부는 원본 문구의 `error{rule_rejected}` 하나로 끝나고 상태를 바꾸지 않는다.
3. 성공 시 대상의 라이브 `character.spells`에 그 주문 비트가 켜지고, 대상 캐릭터 문서가 write-behind로 영속 마킹된다. 시전자의 은신(PHIDDN)이 풀린다.
4. 성공 시 원본 `print`·`broadcast_rom2` 세 문구에 대응하는 통지가 대상·시전자·같은 방 관찰자(두 사람 제외)에게 간다.
5. 웹 클라이언트 명령 줄에서 `가르쳐 <대상> <주문명>`(대상 서수 포함)을 `progress:teach`로 보내고, 인자가 부족하면 원본 문구로 로컬 거부한다. 결과 이벤트 세 종을 원본 문구로 이벤트 로그에 표시한다.
6. 통합 테스트: 라이브 세션 둘(시전자·대상)에서 전수가 대상 spell store를 실제로 바꾸고, 관찰자 세션이 통지를 받는다.

## 3. Architecture

### 3.1 와이어 계약 (shared)

**명령** — `clientCommandSchema`에 strict variant를 더한다.

```ts
z.strictObject({
  type: z.literal('progress:teach'),
  ...targetOrdinalPayloadSchema.shape,   // target(대상 이름)·ordinal? — 형태·상한의 단일 출처 재사용
  spell: <주문명 문자열 — progress:cast의 주문명 필드와 같은 형태·상한을 재사용>,
  id: z.string().optional(),
})
```

주문명 필드는 `progress:cast`가 쓰는 주문명 필드 스키마를 그대로 가져온다(새 상한 상수를 만들지 않는다).

**이벤트** — 상태 이벤트라 상관 키(`correlationId`)를 싣지 않는다(`progress:studied` 선례). 세 variant를 더한다.

| type | 수신자 | 필드 | 원본 |
|---|---|---|---|
| `progress:taught` | 시전자 | `targetName`, `spellNo`, `spellName` | `magic1.c:241` `print(fd, …)` |
| `progress:learned` | 대상 | `teacherName`, `spellNo`, `spellName`, `spells`(전수 후 대상 store 전체) | `magic1.c:238` `print(crt_ptr->fd, …)` |
| `progress:teachObserved` | 같은 방 관찰자(시전자·대상 제외) | `teacherName`, `targetName`, `spellName` | `magic1.c:244` `broadcast_rom2` |

`PROTOCOL_VERSION`을 32 → 33으로 올린다.

### 3.2 서버 핸들러

`ws/handlers/teach.ts`에 `createTeachHandler(deps)`를 두고 명령 레지스트리에 `progress:teach`로 연결한다. 판정·마킹·송신 구성은 `study.ts`·지원 시전(`castSupport.ts`·`executeSupportSpell.ts`) 선례를 따른다.

**판정 순서** (원본 `magic1.c:135-235`):

| # | 판정 | 거부 문구(끝 마침표 제외 — 포트 관례) | 담당 |
|---|---|---|---|
| 1 | 시전자 실명(PBLIND) | `아무것도 보이지 않습니다!` | 시전자 게이트 |
| 2 | 시전자 침묵(PSILNC) | `당신은 한마디도 할수 없습니다!` | 시전자 게이트 |
| 3 | 클래스(CARETAKER·MAGE·CLERIC만) | `도술사와 불제자만이 전수시킬 수 있는 능력이 있습니다` | 시전자 게이트 |
| 4 | 대상 해석(방 플레이어, 서수) | `그런 사람은 존재하지 않습니다` | `resolveRoomPlayer` |
| 5 | 주문명 없음 | `그런 주문이 존재하지 않습니다` | `spellByName` notFound |
| 6 | 주문명 모호 | `주문이름이 이상합니다` | `spellByName` ambiguous |
| 7 | 시전자 지식 | `당신은 아직 그런 주문을 터득하지 못했습니다` | `teach()` `knowledge` |
| 8 | 전수등급(spllv) | `그 주문을 다른 사람에게 전수시킬 수 없습니다` | `teach()` `spllv` |

- 1~3이 대상·주문명 해석보다 앞서야 하므로, `learning.ts`에서 실명·침묵·클래스 판정을 `checkTeachCaster(caster)`로 분리해 내보낸다. `teach()`는 이 함수를 첫 단계로 호출해 기존 판정 순서와 반환 계약(`TeachFailure` 6종)을 그대로 유지한다. 핸들러는 `checkTeachCaster` → 대상 해석 → 주문명 해석 → `teach()` 순으로 부른다.
- 실패 사유 → 문구 사상은 `Record<…, string>`으로 두어 누락을 컴파일에서 막는다(`study.ts` `REJECT_MESSAGES` 선례). `teach()`의 `unknown-spell`은 주문명 해석이 `found`일 때만 `teach()`를 부르므로 도달하지 않지만, 사상 표에는 5번 문구로 둔다.
- 플래그는 `composeCharacterFlags(live.character, now)`로 명령당 1회 합성해 게이트와 리졸버 관찰자 flags에 같이 쓴다(`study.ts` 선례).
- 대상 지목은 원본 `find_crt(ply_ptr, rom_ptr->first_ply, …)`와 같은 의미의 기존 `resolveRoomPlayer`를 쓴다. 원본 `find_crt`는 자기 자신을 건너뛰지 않으므로 자기 이름으로 자기에게 전수할 수 있다(§4 D4).
- 대상의 라이브 엔트리가 레지스트리에 없으면(해석 직후 이탈 등) `그런 사람은 존재하지 않습니다`로 거부한다.
- 라이브 미등록 시전자는 `error{internal}`로 격리한다(`study.ts` 선례).

**성공 처리**:

1. 시전자 은신 해제 — `releaseStealth(casterId)`(원본 `F_CLR(ply_ptr, PHIDDN)`, `magic1.c:236`). 이후 시전자 엔트리는 해제 결과 기준이다.
2. 대상 라이브 엔트리 교체 — `{ ...target.character, spells: [...result.spells] }`로 새 Character를 만들어 `liveRegistry.register`한다. 대상이 시전자 자신이면 1의 해제 결과 엔트리에 spells를 실어 한 번만 교체한다.
3. 대상 영속 마킹 — `markCharacterDirty(targetId, character)` 1회. 시전자 문서는 spells가 바뀌지 않으므로 은신 해제 헬퍼가 하는 처리 외에 따로 마킹하지 않는다.
4. 통지 — 원본 출력 순서대로: 대상에게 `progress:learned`(`sendToCharacter`), 시전자에게 `progress:taught`(핸들러 반환값), 관찰자에게 `progress:teachObserved`(`sendToRoom`, 시전자·대상 exclude). 대상 = 시전자이면 핸들러 반환값으로 `[progress:learned, progress:taught]`를 같이 돌려준다.
5. 관찰자 통지의 수신자별 가시성은 기존 관찰자 통지(`magic:observed` 등)와 같은 `resolveActorFlags` 규칙을 따른다. 투명한 당사자를 볼 수 없는 관찰자에게는 이름을 가리지 않고 이벤트를 보내지 않는다(`observerBroadcast.ts` `invisibilityFilteredBuilder` 선례).

### 3.3 클라이언트

- `commandLine/interpretTeachCommand.ts`를 두고 `HANDLERS`에 `['teach', …]`를 더한다. 원본 인자 형태 `가르쳐 <대상>[ 서수] <주문명>`을 기존 토크나이저·서수 규칙(`argForms`)으로 해석한다. 기존 토크나이저(`tokenizeCommandLine.ts`)는 마지막 단어를 동사로 보는 한국어 어순이라 실제 입력은 `<대상>[ 서수] <주문명> 가르쳐`이다. 서수가 범위를 벗어날 때의 로컬 거부는 `interpretItemUseCommand` 선례를 따른다.
- 인자가 둘 미만(원본 `cmnd->num < 3`)이면 서버로 보내지 않고 `누구에게 비법을 전수시키실겁니까?`를 로컬 거부로 표시한다.
- `describeEvent`에 세 이벤트의 표시 문구를 더한다. 문구는 원본 세 `print`를 따른다(줄바꿈은 기존 표시 관례대로 한 항목으로 합친다). 조사는 기존 관례대로 병기한다.
- 클라이언트는 현재 주문 목록 상태를 두지 않는다(`progress:studied`도 `spells`를 싣지만 클라이언트는 읽지 않는다). `progress:learned.spells`는 이벤트 계약으로만 싣고, 이 스펙에서 클라이언트는 그 필드를 읽지 않는다(§5).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 명령 이름 | `progress:teach` | 학습 계열(`progress:train`·`progress:study`)과 같은 네임스페이스다. 시전(`progress:cast`)과 달리 마나·대기시간이 없는 지식 이전이다 |
| D2 결과 이벤트 | 수신자별 세 variant(`progress:taught`·`progress:learned`·`progress:teachObserved`) | 원본이 세 수신자에게 서로 다른 문장을 보낸다. 한 variant에 역할 필드를 두면 수신자마다 필요한 필드(대상의 `spells`)가 달라 strict 스키마가 느슨해진다 |
| D3 게이트 순서 | 시전자 게이트(실명·침묵·클래스)를 `checkTeachCaster`로 분리해 대상·주문명 해석보다 먼저 평가 | 원본은 대상을 찾기 전에 실명·침묵·클래스를 거부한다. `teach()`만 부르면 해석 실패가 시전자 게이트보다 먼저 보여 거부 문구가 원본과 달라진다 |
| D4 자기 전수 | 허용(원본 그대로) | 원본 `find_crt`는 시전자 자신을 건너뛰지 않는다(`creature.c:29-60`). 이미 아는 주문이라 비트 변화는 없지만 문구는 출력된다 |
| D5 거부 응답 | `error{rule_rejected, message}` 1개, 상태 불변 | `progress:study`·`progress:train` 선례. 원본도 거부 시 상태를 바꾸지 않는다 |
| D6 영속 | 대상 캐릭터만 write-behind 마킹(`markCharacterDirty`) | spells는 캐릭터 문서 필드다. gold·인벤을 바꾸지 않아 #43·#278의 다문서 순서 문제와 무관하다 |
| D7 대상 상태 통지 | `progress:learned`에 전수 후 `spells` 전체를 싣는다 | `progress:studied`가 `spells`를 싣는 선례와 같다. 클라이언트 주문 목록 상태가 생기면 별도 조회 없이 이 필드로 갱신할 수 있다. 현재 클라이언트는 이 필드를 소비하지 않는다(§5) |
| D8 은신 해제 | 성공 시에만 시전자 은신 해제 | 원본 `F_CLR(PHIDDN)`은 모든 게이트 뒤(`magic1.c:236`)에만 있다 |
| D9 인자 부족 | 클라이언트 로컬 거부 | 원본 `cmnd->num < 3` 검사는 서버 판정 전 입력 형태 검사다. 와이어 스키마가 `target`·`spell`을 필수로 두므로 서버는 형태 오류를 스키마 거부로 받는다 |

## 5. Non-goals

- `study`·`cast` 경로 변경(이미 연결됨).
- 몬스터를 대상으로 하는 전수(원본은 `first_ply`만 탐색).
- 서수 기준 순서 divergence 해소(#137) — 대상 지목은 기존 리졸버의 현재 순서를 그대로 쓴다.
- 원본 주석 처리된 옛 전수 제한 블록(`magic1.c:193-210` 주석 안)의 복원.
- 전수 대기시간·비용 도입(원본에 없다).
- 클라이언트 주문 목록 상태 도입과 `progress:learned.spells` 소비 — 클라이언트에 주문 목록 상태가 아직 없다. `progress:studied.spells`와 함께 그 상태를 도입하는 작업에서 다룬다.

## 6. Open Questions

- 없음. `resolveRoomPlayer`는 후보에서 시전자 자신을 빼지 않으므로(`world/roomTargetResolvers.ts` 헤더 경계 2) D4대로 자기 전수를 허용한다.

## 7. Related Documents

- 원본: `legacy/muhan/src/magic1.c:125-249`(teach), `legacy/muhan/src/creature.c:29-60`(find_crt), `legacy/muhan/src/global.c:352`
- `packages/server/src/magic/learning.ts`(teach·canTeachSpllv), `packages/server/src/ws/handlers/study.ts`, `packages/server/src/ws/handlers/castSupport.ts`·`executeSupportSpell.ts`
- `packages/shared/src/naming/matchSpellName.ts`, `packages/shared/src/magic/catalog.ts`
- `docs/specs/magic-progression.md`(teach 담당 #119 기록), `docs/notes/game-analysis-20260625/a2-command-catalog.md:167`
- 이슈 #119, 에픽 #206
