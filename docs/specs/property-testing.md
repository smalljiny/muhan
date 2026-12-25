# property 테스트 프레임워크

> RNG 시드를 고정한 전제로 게임 규칙의 입력 범위 불변식을 검증하는 fast-check 기반 property 테스트 인프라. 순수 심볼은 `packages/shared`의 public API로, fast-check arbitrary는 test-only로 분리한다.

## 개요

골든 fixture 하네스(`docs/specs/golden-fixture-harness.md`)가 **특정 입력의 정확값**을 C 오라클과 대조하는 반면, property 테스트는 다른 축이다 — **입력 범위 전체의 불변식**(값 범위·단조성·전이 totality 등)을 검증한다. 이를 결정적으로 재현하려면 RNG 시드 고정이 전제다.

이 프레임워크는 세 조각으로 이뤄진다:
1. **시드 결정적 PRNG** — 같은 시드가 항상 같은 굴림 시퀀스를 내는 의존 0 순수 PRNG.
2. **불변식 헬퍼 + 범위 생성기** — property 공통 assert(순수, fast-check 무의존)와 fast-check arbitrary 범위 생성기(test-only).
3. **시연 property 테스트** — 지금 존재하는 결정적 규칙(E4 스폰 확장 지점(seam)·문 FSM·`checkExits` + 오라클 `compute_ac`)에 프레임워크를 적용해 실제 회귀를 잡음을 증명한다(vacuous 아님).

실 전투·마법·exp 공식의 불변식(E6)은 본 프레임워크 범위 밖이며, 그 규칙이 구현되는 E6에서 이 위에 얹는다.

## 구조

패키지 경계를 지킨다 — `packages/server`가 `packages/shared`를 import하는 **단방향** 의존만 존재한다(shared는 server를 절대 import하지 않는다). 순수 심볼은 dist public API로, fast-check를 import하는 arbitrary는 test-only 파일로 분리한다.

```
packages/shared/src/property/
├── seededRng.ts              순수 seedable PRNG (mulberry32). 의존 0. dist public API.
├── seededRng.test.ts         결정성·범위·골든 벡터 단위 테스트.
├── invariants.ts             불변식 assert (assertInRange·assertMonotonic). 순수, fast-check 무의존. dist public API.
├── invariants.test.ts        위반·충족 양 경로 단위 테스트.
└── arbitraries.testutil.ts   fast-check arbitrary 범위 생성기. test-only(build·coverage 제외).

packages/shared/src/oracle/
└── computeAc.property.test.ts   compute_ac 범위·단조성 시연.

packages/server/src/world/
├── seededRngSeams.testutil.ts   server 소유 SpawnRng·CreatureRng를 shared seededRng로 구현하는 어댑터. test-only.
├── seededRngSeams.test.ts       어댑터 계약 테스트.
├── randomSpawn.property.test.ts 스폰 seam 범위 시연.
├── door.property.test.ts        문 FSM totality + 사후 불변식 시연.
└── checkExits.property.test.ts  checkExits 불변식 시연.

packages/server/src/bank/
├── bankGoldCoordinator.property.test.ts  금화 보존 property(real replset). 비-vacuity 카운터 단언.
├── bankVault.property.test.ts            물품 보존 property(real replset). 비-vacuity 카운터 단언.
└── bankGoldCoordinator.testutil.ts       두 property가 쓰는 하네스 헬퍼. test-only.

packages/server/src/vote/
└── agendaText.property.test.ts  안건 텍스트 왕복·해석 property. 비-vacuity 카운터 단언.

packages/server/src/property/
├── expectAllSeen.testutil.ts        관측 카운터가 모두 1 이상인지 보는 단언 expectAllSeen. test-only.
├── expectAllSeen.test.ts            빈 카운터 이름과 seed를 모두 알리는지 보는 단위 테스트.
├── resolvePropertySeed.testutil.ts  서버 property들이 함께 쓰는 seed 해석 resolvePropertySeed. test-only.
└── resolvePropertySeed.test.ts      resolvePropertySeed 단위 테스트.
```

### 공개 API 경계

`packages/shared/src/index.ts`가 순수 심볼 넷을 배럴에서 노출한다:

| 심볼 | 시그니처 | 책임 |
|------|---------|------|
| `makeSeededRng` | `(seed: number) => () => number` | mulberry32 생성기. 호출마다 `[0, 1)`. |
| `nextIntInRange` | `(rng: () => number, lo: number, hi: number) => number` | `[lo, hi]` 정수(양끝 포함). `hi < lo`면 `RangeError`. |
| `assertInRange` | `(x, lo, hi, label) => void` | 닫힌 구간 `[lo, hi]` 위반 시 반례 값 포함 `RangeError`. |
| `assertMonotonic` | `(values, 'non-increasing' \| 'non-decreasing', label) => void` | 방향 위반 시 위반 인덱스·인접쌍 포함 `Error`. 빈 배열·단일 원소는 무동작. |

fast-check arbitrary(`intInRangeArb`·`seedArb`·`computeAcInputArb`)는 `arbitraries.testutil.ts`에만 있고 배럴에 노출하지 않는다.

## 동작

### seededRng — mulberry32

단일 uint32 상태로 32비트 결정성을 갖는다. 곱셈은 `Math.imul`로 32비트 정수 곱을 강제하고 최종 변환은 `>>> 0`로 부호 없는 32비트로 맞춰, 플랫폼 무관 결정성을 보장한다(plain `*`는 저비트를 잃어 결정성이 깨진다). 같은 시드는 항상 같은 시퀀스를 재현하며, 음수 시드도 `seed >>> 0`으로 uint32 강제돼 결정적이다.

> ⚠️ **암호학적으로 안전하지 않다.** mulberry32는 상태 전이가 예측 가능해 시드나 이전 출력으로 향후 출력을 복원할 수 있다. 토큰·세션 ID·비밀번호·인증 코드 등 보안 컨텍스트에는 사용하지 않는다 — 그 용도는 `crypto`를 쓴다. 유일한 목적은 테스트·게임 굴림의 재현이다.

### 불변식 assert

`assertInRange`·`assertMonotonic`은 순수 함수이며 fast-check를 import하지 않는다. `fc.property` 콜백 안에서 호출되면 위반 시 반례 메시지가 fast-check의 shrink된 최소 반례와 함께 리포트에 노출된다.

### fast-check arbitrary (test-only)

`arbitraries.testutil.ts`가 세 생성기를 export한다: `intInRangeArb(lo, hi)`(정수 범위), `seedArb`(uint32 시드), `computeAcInputArb`(`ComputeAcInput` 구조체). `*.testutil.ts` glob으로 build·coverage 양쪽에서 제외돼 fast-check가 dist 산출물·커버리지 리포트에 노출되지 않는다.

### 크로스패키지 재사용 (shared·server 단일 위치)

shared·server 양쪽 테스트가 arbitrary를 **단일 shared 위치**에서 소비한다:
- **순수 심볼**(PRNG·invariants)은 server가 bare `'shared'`(dist 경유)로 import한다.
- **arbitrary**는 fast-check를 import해 dist에 미포함이므로, server 테스트가 **소스**에서 subpath로 해석해 import한다(`shared/property/arbitraries.testutil`). 이를 위해 `packages/server/vitest.config.ts`에 `resolve.alias`(`/^shared\/(.*)$/` → `../shared/src/$1`)를, `tsconfig.json` `paths`에 `"shared/*": ["../shared/src/*"]`를 둔다. bare `shared`(슬래시 없음)는 정규식에 안 걸려 dist 경로를 유지한다.

### RNG seam 어댑터

`seededRngSeams.testutil.ts`가 shared `makeSeededRng`를 import해 **server 소유** seam(`randomSpawn.ts`의 `SpawnRng`, `creatureFactory.ts`의 `CreatureRng`)을 구현한다(server→shared 정방향, seam 신설 없음). `seededSpawnRng(seed)`는 `roll100`∈[1,100]·`pickIndex(len)`∈[0,len-1]·`groupSize(max)`∈[1,max]를, `seededCreatureRng(seed)`는 `(baseGold)`∈[0,baseGold]를 낸다. 세 메서드가 단일 rng 클로저를 공유해 호출마다 상태가 전진하는 결정적 시퀀스를 이룬다. 미주입 시 기본 stub은 seam 정의부의 `defaultSpawnRng`·`defaultCreatureRng`다(어댑터가 기본이 아니다).

### 시연 범위와 비-vacuity 증명

시연 대상은 스폰(그룹 크기·`pickIndex`) + 문 FSM totality + `checkExits` 불변식 + `compute_ac` 범위·단조성이다. `tryMove`는 방 그래프·게이트·flee seam 등 무거운 DI 조립이 필요해 제외한다.

각 시연은 tautology가 아닌 실제 SUT를 실행한다. 성공 경로 사후조건은 성공-적격 fixture에서 `result === true`를 무조건 단정해 성공 분기를 구조적으로 관측한다(vacuous 방지). 비-vacuity는 각 시연에서 불변식 경계를 일부러 뒤집어 fast-check가 shrink된 반례 + `seed`/`path`를 보고함을 확인하는 개발 시점 수동 단계로 증명한다(CI 재실행 게이트 아님). 재현은 `fc.assert(prop, { seed, path })`로 고정한다.

### CI 비-vacuity 카운터

property 실행 중 경로별 관측 카운터를 세어 CI에서 `≥ 1`을 단언할 때는 다음 규약을 따른다. 은행 property 두 개(`bankGoldCoordinator.property.test.ts`·`bankVault.property.test.ts`)와 투표 안건 property(`vote/agendaText.property.test.ts`), 결혼 순서 property(`ws/handlers/marriageSequence.property.test.ts`)가 이 규약과 아래 단언 도우미를 쓴다.

- **경로는 지정 시나리오로 보장한다.** 카운터마다 그 경로를 확실히 밟는 시나리오를 fast-check `examples`로 넣는다. 무작위 표본에서 경로가 나올 확률에 기대지 않는다. 이슈 #323에서 30회 1배치 기준 카운터가 0이 될 확률이 coordinator 2.25%, vault 0.5%로 측정되어 CI가 간헐 실패했다.
- **`fc.commands`에는 명령 배열을 예시로 넘긴다.** 예시의 그 자리에 명령 객체의 배열을 그대로 두면 `fc.asyncModelRun`이 순서대로 실행한다. `check`가 거른 명령은 조용히 빠지므로, 아래 "examples 변경 시 수동 확인"으로 경로를 실제로 밟는지 본다.
- **무작위 횟수를 유지한다.** fast-check는 `examples`를 `numRuns` 안에서 먼저 소비하므로 `numRuns: <무작위 횟수> + examples.length`로 넘긴다. 같은 seed에서 무작위 부분은 examples 유무와 무관하게 같다.
- **빈 카운터를 모두 알린다.** 서버 테스트의 단언은 `expectAllSeen(stats, seed)`(`packages/server/src/property/expectAllSeen.testutil.ts`)를 쓴다(`ws/playTimeWiring`처럼 아직 카운터를 따로 단언하는 property도 있다). 1 이상이 아닌 카운터(`NaN` 포함)의 이름을 모두 모아 한 번에 실패시킨다. 인자 타입이 `Readonly<Record<string, number>>`라 숫자가 아닌 필드는 컴파일되지 않는다. `interface`에는 색인 서명이 없어 넘길 수 없으므로 카운터 타입은 `type`으로 선언한다.
- **seed를 남긴다.** seed는 `resolvePropertySeed()`(`packages/server/src/property/resolvePropertySeed.testutil.ts`)로 정해 `fc.assert`에 넘기고, 비-vacuity 메시지에 `<빠진 카운터, …> seed=<n>`을 넣는다. `FC_SEED`가 안전 정수 범위의 정수 문자열이면 그 값을, 아니면 부호 있는 32비트 범위의 무작위 seed를 쓴다. 클라이언트 테스트의 `resolveSeed`는 따로 둔다.
- **재현**: `FC_SEED=<n> pnpm --filter server exec vitest run <file>`. 로컬 재현 전에 `pnpm --filter shared build`를 먼저 한다(dist가 소스보다 낡으면 `ZodError`로 실패한다). tick interleaving이 비결정적이라 불변식 실패 재현은 fast-check 출력의 `seed`와 `path`를 쓴다. `FC_SEED`는 로컬 재현용이며 CI에서 고정하지 않는다.
- **examples 변경 시 수동 확인.** 카운터는 examples와 무작위 표본을 합쳐 세므로, 제품 코드나 생성기가 바뀌어 example이 경로를 놓치면 결정적으로 실패하지 않고 무작위 표본 확률의 간헐 실패로 되돌아간다. examples나 그 경로의 코드를 바꿀 때는 무작위 0회(`numRuns: examples.length`)로 examples만 실행해 카운터가 모두 1 이상인지 개발 시점에 확인한다. 이 확인은 CI 테스트로 두지 않는다.

## 제약사항

- **fast-check는 테스트 범위에만.** devDependency(pnpm catalog `^3.23.0`)로 도입하며 `*.test.ts`·`*.testutil.ts`에서만 import한다. shared 런타임 public API·dist 산출물에 노출하지 않는다.
- **seededRng는 비암호 PRNG.** dist public API로 노출되나 보안 컨텍스트 사용은 JSDoc 경고로 금지한다. 하드 런타임/API 경계 강제는 후속 과제로 남는다.
- **RNG seam 신설·이동 없음.** e4-2 server 소유 `SpawnRng`·`CreatureRng`를 재사용한다. 이 어댑터는 테스트 전용이다. 프로덕션 연결은 boot가 `createWorldRngs(defaultCombatRng)`로 한다([`creature-spawn.md`](creature-spawn.md)). RPLWAN 그룹 굴림은 활성(점유) 방에서만 돌고, `occupants.size`가 0이어도 `mrand(1, 0)`이 오라클과 같이 1을 돌려준다(오라클 `a > b`이면 `a`, `defaultCombatRng`는 `width <= 1`이면 `min`).
- **커스텀 shrinking 엔진 없음.** fast-check 내장 shrinking을 사용한다.
- **실 게임 공식 불변식은 범위 밖.** 전투 데미지·명중률·exp 곡선 등은 E6에서 이 프레임워크 위에 얹는다.

## Decisions

| Decision | Rationale |
|---|---|
| CI 비-vacuity 보장 방식: 카운터마다 경로를 확실히 밟는 지정 시나리오를 fast-check `examples`로 넣고, 무작위 횟수와 카운터 단언은 유지한다. `numRuns: <무작위 횟수> + examples.length`로 넘긴다 | 카운터 단언은 생성기 회귀(경로 누락)를 잡는 안전망이다. `numRuns`를 늘리면 실패 확률이 줄 뿐 0이 아니고 real replset 테스트 시간이 비례해 는다. seed 고정은 결정적이지만 탐색이 사라진다. `examples`는 결정적 보장과 무작위 탐색을 함께 준다 |
| seed 고정·출력: 테스트가 seed를 직접 정해 `fc.assert`에 넘긴다. `FC_SEED`가 정수 문자열이면 그 값, 아니면 무작위. 비-vacuity 메시지에 seed를 넣는다 | `fc.assert`는 통과하면 seed를 출력하지 않아 카운터 실패를 재현할 수 없다. 같은 seed면 카운터가 결정적이다 |
| seed 헬퍼 위치: `packages/server/src/property/resolvePropertySeed.testutil.ts`에 둔다. 클라이언트의 `resolveSeed`와 합치지 않는다 | 은행 도우미 파일에 두면 은행과 무관한 테스트가 은행 모듈에 기댄다. 패키지를 넘어 쓰려면 shared에 테스트 전용 진입점을 만들어야 하는데, 함수 하나를 위해 경계를 늘리지 않는다 |
| 카운터 단언 도우미 위치: `packages/server/src/property/`에 둔다 | 은행 도우미 파일에 두면 투표 테스트의 카운터 단언이 은행 모듈에 기댄다 |
| 캐릭터 스키마 테스트의 바탕 문서: `packages/shared/src/schema/character.testutil.ts`의 `validCharacter(overrides)` 하나를 쓰고 바탕은 `schemaVersion: 8`이다. 다른 버전이나 직업이 필요한 테스트는 overrides로 준다 | 아홉 테스트 중 일곱이 8을 썼다 |
| 서버 테스트의 캐릭터: shared의 `validCharacter`로 바꾸지 않는다 | 서버에는 `makeCharacter`가 이미 있다 |
| 소켓 앱 도우미 `buildMongoSocketApp`의 앞 네 인자(`repos`·`rooms`·`accounts`·`logger`): 자리로 받는다 | 부르는 곳이 모두 넷을 다 준다. 이름을 붙이면 고칠 곳만 는다 |
| `buildMongoSocketApp`의 선택 입력: 다섯째 인자 `options`의 필드로 받고, 필드 이름은 배선 묶음의 이름을 쓴다 | `{ store }`로 감쌌다가 푸는 단계가 없어진다 |
| examples 경로 확인: examples나 그 경로 코드를 바꿀 때 examples만 실행하는 개발 시점 확인으로 하고, 별도 CI 테스트는 두지 않는다 | 카운터는 examples와 무작위 표본을 합쳐 세므로 example이 경로를 놓치면 결정적 실패가 아니라 원래 확률의 간헐 실패로 되돌아간다. 이를 CI에서 잡으려면 examples 구간 단언이 따로 필요하며, 지금은 개발 시점 확인으로 충분하다 |
| 제품 코드: 이슈 #323 대응에서 은행 제품 코드는 바꾸지 않는다 | 두 실패 모두 `fc.assert` 통과 뒤 카운터 단언에서 났고, 측정 18,000 시나리오(coordinator 12,000 + vault 6,000)에서 불변식 실패가 0이다 |
