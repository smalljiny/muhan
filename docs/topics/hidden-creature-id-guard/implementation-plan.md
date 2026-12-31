# Implementation Plan: hidden-creature-id-guard

## Overview

방 목록에 없는 숨은 몬스터(`MHIDDN`)를 추측한 `instanceId`로 지목하면 없는 id와 같은 거부를 준다. `resolveRoomCreatureById`의 후보 조건 하나를 더하면 공격, 대화, 공격 주문, 디버프 주문이 함께 막힌다. 이름 지목은 원본대로 둔다. 코드, 테스트, 주석이 한 동작을 이루고 규모가 작아 Story 하나, 커밋 하나로 끝낸다.

## Spec Reference
> Based on: `docs/topics/hidden-creature-id-guard/spec.md`

## Story List

### [ ] Story 1: 숨은 몬스터의 id 지목 차단
- **Type**: tdd
- **Goal**: `MHIDDN` 몬스터의 `instanceId`로 공격, 대화, 몬스터 대상 주문을 하면 없는 id를 보냈을 때와 결과가 같게 한다 (G1~G5의 코드 몫).
- **Tasks**:
  - [ ] T1.1 — 리졸버 테스트에 숨은 몬스터의 id 지목 거부를 적는다
    - 파일: `packages/server/src/world/roomTargetResolvers.test.ts`, `describe('resolveRoomCreatureById')`
    - "MHIDDN(숨은) 몬스터도 id로 찾힌다" 사례를 바꾼다. 관찰자 flags가 `NO_FLAGS`일 때와 `flagsHex(PDINVI)`일 때 모두 id로는 `undefined`이고, 이름(`resolveRoomCreature`)으로는 그 몬스터가 나온다 (G2, G3)
    - 같은 이름의 숨은 몬스터가 앞, 보이는 몬스터가 뒤에 있는 방을 더한다. 보이는 쪽은 id로 찾히고(G4), 이름의 서수 1은 숨은 쪽, 서수 2는 보이는 쪽이다(G3)
    - `describe` 위의 "id 리졸버 3종" 주석도 새 동작에 맞춘다
  - [ ] T1.2 — 공격과 대화 테스트에 숨은 id와 없는 id의 대조를 적는다
    - `packages/server/src/ws/handlers/attack.test.ts`, `describe('createAttackHandler — id 지목')`
      - 공격자가 투명체 감지가 없을 때와 있을 때(`buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } }`)를 `it.each`로 돈다
      - 방은 기존 `hiddenThenVisible()`을 쓴다. 공격자는 은신 중(`hidden: { until: NOW + 100 }`)이고, 관찰자 `char-2`가 있고, `carry.nextAttackAt`은 `NOW`다. 앞의 쿨다운 게이트를 통과해야 대상 해석을 확인할 수 있다
      - 같은 조건으로 `setup`을 두 번 만들어 하나는 `1:c0`(숨은 몬스터), 하나는 `1:c9`(없는 id)를 같은 명령 id로 보낸다. 두 이벤트 배열이 `toEqual`로 같고, `rule_rejected`와 `그런 것이 여기에 없습니다`다
      - 두 경우 모두 뒤따르는 변화가 없다: `initiateAttack`, `releaseStealth`, `releaseInvisibility`, `broadcastVisibility`, `markCharacterDirty`, `sendToCharacter`를 부르지 않고, 라이브 문서의 `hidden`과 전투상태의 `nextAttackAt`이 그대로다
      - "보이는 개체의 instanceId로 공격"과 "대조: 이름 지목은 숨은 개체를 친다"는 고치지 않는다
    - `packages/server/src/ws/handlers/talk.test.ts`, `describe('createTalkHandler — instanceId 지목')`
      - "숨은 몬스터(MHIDDN)도 이름 지목처럼 답한다"를 이름 지목(`ask()`)이 답을 받는 것만 확인하도록 바꾼다
      - 숨은 몬스터의 id(`mon-1`)와 없는 id(`mon-9`)의 이벤트가 같고 `rejected(TALK_TEXT.notHere)`인 사례를 더한다. 행위자는 `HIDDEN`일 때와 `{ ...HIDDEN, ...DETECT }`일 때를 본다. 라이브 엔트리가 그대로이고 `releaseStealth`와 `sendToRoom`을 부르지 않는다
  - [ ] T1.3 — 공격 주문과 디버프 주문 테스트에 숨은 id의 거부를 적는다
    - 두 파일 모두 관찰자 flags를 `''`와 `F_SET('', PDINVI)`로 돌고, 숨은 id의 결과가 같은 방의 없는 id 결과와 같은지도 본다
    - `packages/server/src/ws/castTarget.test.ts`, `describe('creature(instanceId)')`: 실제 리졸버를 쓰는 `realDeps()`로 숨은 몬스터의 id가 `그런 것은 여기에 존재하지 않습니다.`로 끝난다. `spyDeps()`는 쓰지 않는다
    - `packages/server/src/ws/debuffCastGates.test.ts`, `describe('resolveDebuffTarget — creature(id)')`: 표 `ALL`로 여섯 주문을 돌아 몬스터 먼저와 사람 먼저를 모두 덮고, 주문마다 표의 없음 문구로 끝나는지 본다
      - deps는 `{ ...fakeDeps({ player: OTHER_ID }), resolveRoomCreatureById }`처럼 실제 함수를 넘긴다. 지금 이 모듈은 타입만 import하므로 값 import를 더한다
      - 파일 공용 `room`에 몬스터를 넣지 말고 사례 안에서 `makeRoom()`으로 새 방을 만든다. 공용 상수 `FLAGS`는 hex가 아니므로 쓰지 않는다
      - 같은 구성에서 `MHIDDN`만 뺀 몬스터는 `creature`로 해석되는지 함께 확인해, 거부의 원인이 은신임을 고정한다
  - [ ] T1.4 — 고치기 전 코드에서 새 테스트가 실패하는지 확인한다
    - 구현을 고치지 않은 상태로 아래 Completion Criteria의 다섯 파일 명령을 돌린다
    - 다섯 파일 모두에서 숨은 몬스터의 id를 지목하는 사례가 실패해야 한다. 이유는 거부 대신 대상이 해석된 것이어야 하고, import나 타입 오류면 테스트를 고친다
    - 이름 지목, 서수, 보이는 몬스터의 사례는 이때도 통과하는 것이 맞다 (지금 동작의 보존 확인)
    - 실패한 사례 이름을 Story 보고에 적는다
  - [ ] T1.5 — resolveRoomCreatureById의 후보 조건에 MHIDDN 제외를 더한다
    - 파일: `packages/server/src/world/roomTargetResolvers.ts`. `./hexFlags.js`에서 `MHIDDN`을 더 import한다
    - id 일치, `!F_ISSET(creature.flags, MHIDDN)`, `isCreatureTargetable(creature, observerFlags)`를 모두 만족해야 후보다. `PDINVI` 예외를 두지 않는다
    - `resolveRoomCreature`, `isCreatureTargetable`과 부르는 네 곳의 코드는 바꾸지 않는다
  - [ ] T1.6 — id 지목과 이름 지목의 차이를 주석에 사실대로 적는다
    - `roomTargetResolvers.ts` 머리의 `id 리졸버` 절: 몬스터 id 지목은 이름 지목의 게이트에 `MHIDDN` 제외가 더 있다. 이유는 id가 `<방 번호>:c<순번>`이라 추측할 수 있고, 방 목록이 `PDINVI` 관찰자에게도 숨은 몬스터를 보내지 않기 때문이다. 은신한 사람(`PHIDDN`)과 숨은 물건(`OHIDDN`)은 id 지목에서도 거르지 않는다는 것을 함께 적는다
    - 같은 파일의 `resolveRoomCreatureById` 주석과 `RoomCreatureByIdResolver` 타입 주석. 바로 아래 `RoomItemByIdResolver`의 "`RoomCreatureByIdResolver`와 대칭"도 새 차이와 어긋나지 않게 고친다
    - `packages/server/src/ws/handlers/combatHandlerDeps.ts`의 `resolveRoomCreatureById` 설명, `packages/server/src/ws/handlers/talk.ts`의 `resolveTalkTarget` 주석. 두 파일은 주석만 바꾼다
    - 고친 줄만 정리하고 기존 파일 전체에 포맷터를 돌리지 않는다
  - [ ] T1.7 — 다섯 테스트 파일과 전체 검사를 돌린다
- **Completion Criteria**:
  - [ ] 구현 전 실행에서 다섯 테스트 파일 모두 숨은 몬스터의 id 지목 사례가 실패했고, 그 사례 이름이 Story 보고에 있다
  - [ ] 구현 뒤 다음 명령이 exit 0으로 끝난다: `pnpm --filter server exec vitest run src/world/roomTargetResolvers.test.ts src/ws/handlers/talk.test.ts src/ws/handlers/attack.test.ts src/ws/castTarget.test.ts src/ws/debuffCastGates.test.ts`
  - [ ] 공격, 대화, 공격 주문, 디버프 주문(두 해석 순서) 각각에 숨은 몬스터의 id와 없는 id의 결과를 비교하는 사례가 있고 통과한다 (G1)
  - [ ] 공격 사례가 이벤트 일치에 더해 은신 유지, `nextAttackAt` 불변, 관찰자 통지 없음, `initiateAttack` 미호출을 확인한다 (G1)
  - [ ] 리졸버와 네 명령 경로 모두 `PDINVI`가 있는 경우의 거부를 확인한다 (G2)
  - [ ] 숨은 몬스터가 이름으로 찾히고, 숨은 몬스터가 앞에 있을 때 서수 1과 2가 가리키는 대상이 그대로임을 확인한다 (G3)
  - [ ] 이름이 같은 숨은 몬스터가 앞에 있어도 보이는 몬스터가 id로 찾힘을 확인한다 (G4)
  - [ ] `attack.test.ts`의 "보이는 개체의 instanceId로 공격하면 그 개체를 친다 (숨은 동명 개체가 앞에 있어도)"와 "대조: 같은 방에서 이름 지목은 숨은 개체를 친다 (오라클 find_crt에 은신 게이트 없음)"가 수정 없이 통과한다
  - [ ] 저장소 루트에서 다음 명령이 출력 없이 exit 1로 끝난다 (옛 주석 제거, G5): `grep -nF -e 'id 해석도 숨은 몬스터를 찾는다' -e '은 거르지 않는다(헤더 참조)' -e '가시성 게이트는 이름 경로와 동일' -e '이름 리졸버와 같은 가시성 게이트를 탄다' -e '가시성 게이트는 두 경로가 같다' packages/server/src/world/roomTargetResolvers.ts packages/server/src/ws/handlers/combatHandlerDeps.ts packages/server/src/ws/handlers/talk.ts`
  - [ ] `roomTargetResolvers.ts`의 `id 리졸버` 절에 `MHIDDN`은 거르고 `PHIDDN`과 `OHIDDN`은 거르지 않는다는 설명이 있다 (G5)
  - [ ] `git diff HEAD -- packages/server/src/ws/handlers/combatHandlerDeps.ts packages/server/src/ws/handlers/talk.ts`에 주석 줄의 변경만 있다
  - [ ] `git diff HEAD --name-only -- packages`에 T1.1~T1.6이 적은 여덟 파일만 나온다. `castGates.ts`, `debuffCastGates.ts`, `attack.ts`, `packages/shared`, `packages/client`는 없다
  - [ ] `pnpm type-check`, `pnpm lint`, `pnpm --filter server test`가 각각 exit 0으로 끝난다
- **Commit**: `fix(server): 숨은 몬스터를 id로 지목하지 못하게 한다`
  ```
  몬스터의 id가 추측할 수 있는 순번이라, 방 목록에 없는 숨은 몬스터도
  id를 차례로 보내면 이름이 드러났다. id 지목에서 MHIDDN 몬스터를 걸러
  공격, 대화, 주문이 모두 없는 id와 같은 거부를 준다. 투명체를 감지해도
  같다. 이름 지목은 원본 find_crt대로 숨은 몬스터를 찾는다.

  관련 이슈: #564
  ```

## Reference Document Handoff

기준 문서 갱신은 구현 뒤의 문서 단계가 맡는다. 이 계획의 Story에서는 `docs/specs/`를 고치지 않는다.

| 문서 | 갱신할 것 |
|---|---|
| `docs/specs/name-matching.md` | `id 지목` 절의 후보 자격 설명에 `MHIDDN` 제외를 더하고, 가려진 방에서 추측한 id로 보통 몬스터의 이름을 알 수 있는 한계(D4)를 적는다. "생존·은신 게이트" 항목에서 id로도 찾힌다는 설명과 리졸버가 막지 않는다는 설명을 고친다 |
| `docs/specs/world-view.md` | 표시 경로와 지목 경로의 게이트 표에서 `MHIDDN` 행을 이름 지목과 id 지목으로 나눠 적고, 표 아래 설명을 맞춘다 |
| `docs/specs/monster-talk.md` | 단계 1의 대상 해석 설명을 새 동작과 대조하고, 어긋나면 고친다 |
| `docs/specs/magic.md` | 스펙 §3.4에 없는 대상이다. 공격 주문의 대상 해석 절에 "id 리졸버는 이름 리졸버와 같은 가시성 게이트·후보 자격을 쓴다"는 문장이 있어 새 동작과 어긋난다 (G5) |

바닥의 숨은 물건(`OHIDDN`)을 id로 지목하는 문제는 스펙의 Non-goals이며 후속 이슈로 남긴다.
