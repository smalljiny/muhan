# Implementation Plan: proficiency-loss

## Overview

사망, 무사의 도망, 사람이 맞은 백치술에서 무기 숙련 다섯과 마법 영역 넷을 원본 식대로 줄인다. 순수 함수 하나를 세 자리가 함께 쓴다. 와이어·클라이언트·스키마는 바꾸지 않는다.

Story는 넷이다. 골든과 순수 함수(1) → 사망(2) → 도망과 백치술(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다. 플레이어에게 보이는 변화는 Story 2부터다.

## Spec Reference

> Based on: `docs/topics/proficiency-loss/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #396 (일부만 다루므로 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호와 줄 수는 develop `b11764d9`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

- 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다.
- 로컬 기록은 `docs/_local/topics/proficiency-loss/`(git-ignored)에 둔다.

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다(골든 JSON은 제외). 기존 파일은 아래만큼만 늘린다.

| 파일 | 실측 | N |
|---|---|---|
| `server/src/progression/death.ts` | 124 | +25 |
| `server/src/ws/assembleDeathSeams.ts` | 737 | +15 |
| `server/src/ws/handlers/flee.ts` | 278 | +20 |
| `server/src/magic/debuffPlayerEffects.ts` | 현재 값 | +10 |
| `server/src/combat/playerState.ts` | 현재 값 | +5 |

`assembleDeathSeams.test.ts`(755)와 `flee.test.ts`(692)에는 새 사례를 넣지 않고 새 파일에 쓴다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 고쳐야 할 일이 생기면 P-X대로 멈춘다.

```bash
git diff --exit-code "$MB" -- packages/shared/src/protocol packages/shared/src/schema packages/client data "$S/repo" "$S/combat/specialAttack.ts" "$S/quest"
```

예외는 `specialAttack.ts` 머리 주석뿐이며 Story 4가 고친다(P-F에서 그 파일만 뺀다).

### P-T 기존 테스트

기존 단언은 고치지 않는다. 사망·도망·백치술의 기존 테스트는 경험치 같은 필드를 하나씩 보거나, 라이브 문서에서 다시 계산한 값과 비교하므로 그대로 통과해야 한다. 사망 문서 전체를 고정한 단언이 원본 규칙(가장 큰 무기 칸 1024) 때문에 깨지면 P-X대로 멈춘다.

### P-X 계획 밖 변경

- 테스트가 **컴파일만** 깨지고 한 줄로 풀리면 그 한 줄만 더하고 로컬 기록에 남긴다.
- 기존 단언이 깨지고 구현으로 풀리지 않거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 아래 다섯이 모두 exit 0이다.

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

### P-M 커밋

- `git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다.
- 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 하향 식과 골든

- **Type**: tdd
- **Goal**: 원본의 두 규칙을 정수 단위까지 같게 계산하는 순수 함수를 만든다(G1, 스펙 §1.1·§3.2·§3.4).
- **Tasks**:
  - [x] T1.1 — Add the golden generator and fixture
    - 새 `packages/shared/src/oracle/generators/proficiencyLossFixture.ts`와 `proficiencyLossFixture.test.ts`, `packages/shared/src/oracle/fixtures/proficiencyLoss.json`. `proficFixture.ts`의 형식과 재생성 주석을 따른다. server를 import하지 않고 원본(command10.c:324-372, creature.c:415-454)을 따로 옮겨 적는다.
    - 입력은 `{ rule: 'lower' | 'death', values: 아홉 칸, amount }`다. `amount`는 `lower`면 잃은 경험치, `death`면 손실 뒤 경험치다.
    - 사례: 스펙 §3.4 표의 모든 줄(테스트에 표의 기대값을 직접 적어 생성기 자체도 확인한다), 줄일 양 9·10, 한 칸만 있는 문서, 최대 칸 동률, 잃은 경험치가 합보다 큰 경우, 5억을 넘는 값.
  - [x] T1.2 — Write failing tests for the pure functions
    - 새 `packages/server/src/progression/proficiencyLoss.test.ts`: 골든 전 사례. `lostExp` 0이면 같은 참조. 아홉 칸이 그대로면 같은 참조이고 `weaponProficiency`가 생기지 않는다. 필드 없는 `weapon: 3` 문서는 셋째 칸 1024에서 줄인다. 입력을 바꾸지 않는다. property: 0 이상의 정수, 무기 최대 칸 1024 이상(`death` 전체와 `lostExp > 0`), 1024로 올린 칸을 빼면 늘지 않음.
  - [x] T1.3 — Implement lowerProficiency and lowerProficiencyOnDeath
    - 새 `packages/server/src/progression/proficiencyLoss.ts`. 나누기 반복은 함수 하나로 두고 두 규칙은 줄일 양만 다르게 넘긴다. 무기 값은 `weaponProficiencyOf`로 읽는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/progression/proficiencyLoss.test.ts` exit 0
  - [x] `pnpm --filter shared exec vitest run src/oracle/generators/proficiencyLossFixture.test.ts` exit 0
  - [x] P-L·P-F 통과
- **Done**: f2261328fe0ce96e40915dff6a36d703e484f395
- **Commit**: `feat(server): 원본의 숙련 하향 식을 순수 함수로 옮긴다`
  ```
  무기 숙련 다섯과 마법 영역 넷에서 잃은 양을 차례로 나눠 빼고 가장 큰 무기
  칸을 1024 이상으로 두는 원본 규칙을 골든으로 고정한다. 부르는 곳은 아직 없다.

  Refs #396
  ```

### [x] Story 2: 사망하면 숙련이 줄어든다

- **Type**: tdd
- **Goal**: 대련장이 아닌 곳에서 죽으면 원인과 관계없이 숙련 합이 손실 뒤 `경험치 + 1024`를 넘는 만큼 줄어든다(G2·G5, D2·D3·D5).
- **Tasks**:
  - [x] T2.1 — Write failing tests for applyPlayerDeath
    - 새 `packages/server/src/progression/death.proficiency.test.ts`: PvE는 손실 뒤 경험치 기준, 레벨 하한으로 되끌어올린 경험치 기준, PvP는 경험치가 그대로인 채 숙련만 감소, `survivalRoom: true`면 경험치만 줄고 숙련은 그대로, 입력 불변.
  - [x] T2.2 — Apply the loss inside applyPlayerDeath
    - `PlayerDeathOptions`에 선택 필드 `survivalRoom?: boolean`. 참이 아니면 경험치를 정한 문서에 `lowerProficiencyOnDeath`를 적용한다. 머리 주석의 오라클 대응에 이 단계를 더한다.
  - [x] T2.3 — Write failing tests for the death seams
    - 새 `packages/server/src/ws/assembleDeathSeams.proficiency.test.ts`: 몬스터 사망·처치자 없는 사망·PvP에서 라이브 문서와 저장 표시 문서, 새 전투상태의 환산값과 영역이 같은 값이다. RSUVIV 방에서는 숙련이 그대로다. 두 갈래를 모두 확인한다.
  - [x] T2.4 — Pass the arena flag from both branches
    - `preparePlayerRevival`이 사망한 방의 `hasFlag(room.flags, RSUVIV)`를 두 `applyPlayerDeath` 호출에 넘긴다.
  - [x] T2.5 — Prove the loss in the real wiring
    - 새 `packages/server/src/ws/proficiencyLossLiveWorld.integration.test.ts`(선례 `weaponProficiencyLiveWorld.integration.test.ts`): 숙련이 있는 캐릭터가 몬스터에게 죽은 뒤 `정보`의 무기사용능력과 주술 계열이 줄고 저장 스냅샷도 같은 값이다. 반격으로 숙련이 오른 같은 라운드에 죽으면 오른 값에서 줄인다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/progression/death.proficiency.test.ts src/ws/assembleDeathSeams.proficiency.test.ts src/ws/proficiencyLossLiveWorld.integration.test.ts` exit 0
  - [x] 두 갈래: `grep -c 'survivalRoom' "$S/ws/assembleDeathSeams.ts"` 출력이 2 이상
  - [x] 기존 단언 보존: `git diff --exit-code "$MB" -- "$S/progression/death.test.ts" "$S/ws/assembleDeathSeams.test.ts" "$S/ws/assembleDeathSeams.pvp.test.ts" "$S/ws/assembleDeathSeams.deathDrop.test.ts"` exit 0
  - [x] P-L·P-F 통과
- **Done**: 08c925c1aef2a3a7368ea4c48f26e31a1a9004c2
- **Commit**: `feat(server): 죽으면 무기 숙련과 마법 영역이 줄어든다`
  ```
  원본대로 숙련 합이 손실 뒤 경험치보다 1024 넘게 많으면 그만큼 줄인다. 사람에게
  죽어도 줄고 대련장에서는 줄지 않는다. 경험치를 직업 전환이나 향상에 쓴
  캐릭터는 첫 사망에 크게 줄 수 있으며, 원본 규칙이라 완화하지 않는다.

  Refs #396
  ```

### [x] Story 3: 무사의 도망과 백치술로 숙련이 줄어든다

- **Type**: tdd
- **Goal**: 잃은 경험치만큼 `lower_prof`를 적용하고, 도망 뒤 전투가 새 값을 쓴다(G3·G4·G5, D4).
- **Tasks**:
  - [x] T3.1 — Write failing tests for flee
    - 새 `packages/server/src/ws/handlers/flee.proficiency.test.ts`: 레벨 21 이상 무사의 통과와 되돌아옴에서 잃은 경험치만큼 줄고 등록·저장 표시는 지금처럼 한 번이다. 다른 직업, 레벨 20, 도망 실패, 경험치 0은 그대로다. 줄일 양은 재조회한 문서에서 실제로 뺀 경험치다. 등록된 전투상태는 **같은 객체**이고 든 무기 환산값·`bareHandProficiency`·`realm`이 새 문서와 같으며 `thaco`는 그대로다. 자동 도주가 쓰는 `runFlee`를 직접 불러도 같다.
  - [x] T3.2 — Lower proficiency in persistChange and sync the combat state
    - 새 `packages/server/src/combat/proficiencySync.ts`의 `syncProficiency(state, character)`가 같은 객체에 대입한다. 환산은 `proficiencyPercentOf`를 쓴다. `playerState.ts`의 `realm`은 속성 `readonly`만 풀고 배열 요소는 `readonly number[]`로 두며 까닭을 주석에 적는다.
    - 대입은 `register` 뒤, 문서가 바뀐 경우에만 한다.
    - `ws/handlers/flee.ts`와 `combat/flee.ts`의 "`lower_prof`는 생략한다(D5)" 주석을 고친다.
  - [x] T3.3 — Write failing tests for the experience drain spell
    - 새 `packages/server/src/magic/debuffPlayerEffects.proficiency.test.ts`: `expLoss`만큼 줄고 0이면 숙련이 그대로다. 레벨은 그대로이고 입력을 바꾸지 않는다.
    - 새 `packages/server/src/ws/handlers/castDebuff.proficiency.test.ts`(선례 `castDebuff.pvp.test.ts`): 맞은 사람의 문서·저장 표시·재조립한 전투상태가 같은 값이다. 저항하면 그대로이고 시전자의 숙련은 바뀌지 않는다.
  - [x] T3.4 — Apply lowerProficiency in the drainExp branch
    - 머리 주석 표의 "`lower_prof`는 보류"를 고친다. `debuffEffects.ts`의 같은 주석도 고친다. 몬스터 대상(`castDebuff.ts`)의 주석과 동작은 그대로 둔다(D9).
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/flee.proficiency.test.ts src/magic/debuffPlayerEffects.proficiency.test.ts src/ws/handlers/castDebuff.proficiency.test.ts` exit 0
  - [x] 기존 단언 보존: `git diff --exit-code "$MB" -- "$S/ws/handlers/flee.test.ts" "$S/ws/handlers/flee.runFlee.test.ts" "$S/magic/debuffPlayerEffects.test.ts" "$S/ws/handlers/castDebuff.pvp.test.ts" "$S/magic/castDebuff.ts"` exit 0
  - [x] P-L·P-F 통과
- **Done**: 3974c534f273cf68f8ff307b9b89d2ad7e734c84
- **Commit**: `feat(server): 무사의 도망과 백치술로 숙련이 줄어든다`
  ```
  잃은 경험치만큼 무기 숙련과 마법 영역을 함께 줄인다. 도망은 전투상태를 다시
  조립하지 않으므로 등록된 상태의 환산값을 같은 객체에 맞춘다.

  Refs #396
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 하향 규칙을 기준 문서에 적고 "옮기지 않았다"는 옛 문장을 고친다(스펙 §3.6).
- **Tasks**:
  - [ ] T4.1 — Rewrite the proficiency loss section in combat.md
    - "후속 — 숙련 하향(#396)" 절을 현재 동작(식, 세 자리, 대련장, 전투상태 반영, 스펙 §3.4 표, 경험치를 쓴 캐릭터의 큰 손실)으로 바꾼다. 결정 D7과 "숙련과 마법 영역은 지금 오르기만 한다"를 고치고 새 결정 D1~D9의 유효한 내용을 옮긴다. 도망 절(:342)도 고친다. 남은 후속은 몬스터의 경험치 흡수다.
  - [ ] T4.2 — Fix the lines that say the loss is missing
    - `progression.md`(사망 절에 숙련 손실 단계, 레벨 강등은 여전히 미이식), `magic-progression.md`(:242), `quests.md`(:150), `items-equipment.md`(:597), `magic.md`의 백치술 `lower_prof` 서술, `specialAttack.ts` 머리 주석(경험치 흡수의 `lower_prof`가 후속이라는 표시는 남기고, 다른 자리는 옮겼다는 사실과 맞게 표현만 고친다).
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -rn '지금 오르기만' docs/specs` 출력 0줄, exit 1
  - [ ] `grep -rnE 'lower_prof|숙련 손실|숙련 하향' docs/specs packages/server/src --include='*.md' --include='*.ts'` 출력을 하나씩 읽어 현재 동작과 다른 문장이 없음을 로컬 기록에 남긴다
  - [ ] 코드 변경은 `specialAttack.ts` 주석뿐이다: `git diff --name-only HEAD -- packages data` 출력이 그 파일 하나다
- **Commit**: `docs(specs): 숙련 하향 기준을 문서에 더한다`
  ```
  사망·도망·백치술에서 줄어드는 양과 경험치를 쓴 캐릭터의 큰 손실을 적는다.
  몬스터의 경험치 흡수는 후속으로 남긴다.

  Refs #396
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 식을 잘못 옮겨 숙련을 더 지운다. 줄어든 값은 되돌릴 수 없다 | 따로 옮겨 적은 골든, 스펙 표의 기대값 직접 기입, property |
| 사망 갈래 하나에서 대련장 조건이 빠진다 | 선택 옵션이라 타입이 잡지 못하므로 T2.3이 두 갈래를 모두 확인한다 |
| 도망 뒤 전투상태가 옛 숙련을 쓴다 | T3.1이 같은 객체와 새 값을 확인한다 |
| 성장과 사망이 같은 라운드에 겹쳐 한쪽이 사라진다 | T2.5가 오른 값에서 줄이는지 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: 골든 전 사례와 property가 통과한다
- [ ] G2: 몬스터·처치자 없는 사망·PvP에서 줄고 대련장에서는 그대로다
- [ ] G3: 통과·되돌아옴, 명령·자동 도주에서 잃은 경험치만큼 준다
- [ ] G4: 백치술에 맞은 사람이 잃은 경험치만큼 준다
- [ ] G5: 문서·스냅샷·전투상태·정보 화면이 같은 값이다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
