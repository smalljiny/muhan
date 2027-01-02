# 라이브 월드 foundation (라이브 캐릭터 상태원·방 배치·이동 연결)

> 세션과 인게임 캐릭터 상태를 잇는 연결 조직. 캐릭터를 진입 시점에 1회 로드해 인메모리 라이브 객체로 담고, 저장된 방에 배치하고, `world:move`를 실 `tryMove`에 연결하고, 방 채팅을 실제로 전파하고, 종료 시 마지막 위치를 영속화한다.

## 개요

E4 월드 엔진([`movement-rooms.md`](movement-rooms.md)·[`runtime-foundation.md`](runtime-foundation.md))과 E3 세션 계층([`session-lifecycle.md`](session-lifecycle.md)·[`freechat-permission-seam.md`](freechat-permission-seam.md))은 확장 지점(seam)-only 패턴으로 순수 핸들러와 포트만 제공하고 라이브 연결을 보류했다. 그 결과 `tryMove`·`occupants`·`createRoomChannelAdapter`는 완비돼 있으나 프로덕션 caller가 0건인 dormant 상태였고, `ActorContext`는 인증 신원만 실어 게임 상태를 읽을 곳이 없었다.

이 계층이 그 연결 조직을 세운다. **라이브 진실의 단일 출처**는 프로세스 메모리의 라이브 캐릭터 레지스트리이며(`architecture.md`의 "라이브 상태 = 프로세스 메모리 객체 그래프" 결정과 일치), 명령 핸들러는 `actor.characterId`로 레지스트리를 조회해 상태를 읽고 in-place 변이한다. 이 토픽이 동작 연결하는 라이브 필드는 `currentRoom` 하나이며, HP/MP/spells/인벤 등 나머지 필드는 로드되나 dormant다(후속 규칙 연결 토픽이 소비).

walking-skeleton 완결 조건은 **입장 → 저장된 방 배치 → 이동 → 점유 갱신 → 같은 방 채팅 전파 → 종료 시 위치 저장**이다.

## 구조 / 스키마

### 컴포넌트 배치

| 파일 | 레이어 | 역할 |
|---|---|---|
| `server/src/world/liveCharacterRegistry.ts` | world | `character._id → LiveCharacter` 인메모리 Map. 등록·조회·제거·목록. |
| `server/src/world/liveCharacterEntry.ts` | world | 진입 코어 — `hydrate`(로드) / `place`(방 배치) / `release`(퇴장) / `isFresh`(낡음 판정) / `captureRelease`(종결 엔트리 잡기). |
| `server/src/ws/liveEntryWiring.ts` | ws | 진입 코어 단일 인스턴스 조립(`assembleLiveEntry(bundle, parts)`). 원시 `(collection, id)` seam인 `peekPending`·`whenUnfenced`를 `characters`로 좁히는 단일 지점이다. 진입 코어의 `place`/`release`에 전투상태 등록·정리를 덧씌우는 `wrapLiveEntryWithCombat(entryCore, parts)`도 여기 있다. |
| `server/src/ws/handlers/move.ts` | ws | `world:move` → 레지스트리 조회 → `tryMove` → `currentRoom` 갱신 + `markDirty`. |
| `server/src/ws/liveWorldBinding.ts` | ws | FSM이 소비하는 `SessionLiveWorld`(hydrate/isFresh/captureRelease/place/roomSummary/now/combatState) 조립. |
| `server/src/ws/fsm/liveWorldEntry.ts` | ws | `SessionLiveWorld` 계약(FSM 담당)과 진입 뷰(`world:room`·`inventory:snapshot{entry}`·`character:spells`·`character:stats`·`combat:state`) 발생 `emitEntryView`. |
| `server/src/ws/liveSessionLifecycleAdapter.ts` | ws | 세션 종결 시 정산·재등록 → `markDirty` → `release` 순으로 정리하는 실 `SessionLifecyclePort`. |
| `server/src/ws/liveWorldWiring.ts` | ws | 부트 의존 묶음을 진입·이동·수명·방 채널 seam으로 파생하는 조립 팩토리. 조립 순서와 지연 바인딩을 관리하고 명령별 의존성 조립은 하위 모듈에 맡긴다. |
| `server/src/ws/liveWorldWiringBundle.ts` | ws | 부트 원재료 계약(`LiveWorldWiringBundle`·`LiveWorldLogger`) 타입 전용 모듈. `ws/` 모듈을 import하지 않는다. `liveWorldWiring.ts`가 다시 내보내고, `tickHandlerWiring.ts`는 팩토리를 거치지 않고 이 모듈을 직접 참조해 순환을 피한다. |
| `server/src/ws/combatCommandDeps.ts` | ws | 은신 조립(`assembleStealth`)과 공격·시전·도망 의존성 조립(`assembleCombatCommands`). 받은 인스턴스를 그대로 싣고 `liveWorldWiring.ts`를 참조하지 않는다. |
| `server/src/world/roomTargetResolvers.ts` | world | 방 스코프 몬스터·플레이어 이름 리졸버 + `find_crt` 가시성 게이트. 기준은 [`name-matching.md`](name-matching.md). |

레이어 방향은 ws → world 단방향이다. 세션 수명 어댑터는 도메인 상태를 변이하지만 **세션 종결이라는 transport 수명 이벤트에 반응하는 ws 관심사**이므로 포트·no-op 형제와 같은 `ws/`에 둔다. `world/`에 두면 도메인이 ws 포트를 역참조해 레이어링이 뒤집힌다.

### `LiveCharacter`

```ts
interface LiveCharacter {
  readonly character: Character              // 라이브 가변 문서
  readonly inventory: readonly ObjectInstance[]  // 소지품 인스턴스(#120)
}
```

`inventory`는 세션 진입 시 1회 로드되는 소지품 스냅샷이다(#120). 인스턴스는 **런타임 가변값만** 담고(`shotscur`·`slot`·`equipped`·`owner`) 불변 스탯·이름·별칭은 템플릿이 가지므로, 소비자는 `items/objectPairing.ts`로 두 참조를 결합해 쓴다([`items-equipment.md`](items-equipment.md)). 갱신은 배열 교체(`{ ...live, inventory }`)로만 하고 in-place 변형하지 않는다 — `character`의 carve-out은 `inventory`로 확장되지 않는다.

**방 위치의 단일 출처는 `character.currentRoom`이며, 별도 방 필드를 두지 않는다.** 같은 원칙을 소유 계정에도 적용해 `character.accountId`(필수 FK)로 역참조하고 복제 필드를 만들지 않는다 — 같은 값의 출처가 둘이 되어 분기하는 것을 구조적으로 막는다. `character` 자체는 immutability 규칙의 **승인된 라이브 carve-out**으로, 이 계층은 `currentRoom`만 in-place 갱신한다.

레지스트리는 `combatRegistry`와 **분리한다**. 이 계층은 장비·유효 스탯을 다루지 않아 `PlayerCombatState`(유효 스탯 컨텍스트·장비 해석 요구)를 파생할 수 없기 때문이다. `liveCharacterRegistry.ts`는 `combat/`에서 아무것도 import하지 않는다 — 이 규약은 지금도 유효하다.

**#121이 그 "후속 전투 연결 토픽"이다.** `combatRegistry`는 더 이상 dormant가 아니다. 분리를 유지한 채 진입 코어의 `place`/`release`를 감싸 두 레지스트리를 잇는다. 감싸는 함수는 `ws/liveEntryWiring.ts`의 `wrapLiveEntryWithCombat`이고, 호출과 결과 인스턴스 공유는 `ws/liveWorldWiring.ts`가 맡는다 — `place` 직후 `assemblePlayerCombatState`로 조립해 `combatRegistry.register`, `release`에서 `remove`. 래핑 방식이라 `liveCharacterEntry`와 `world/`의 import 방향은 그대로다. 예상대로 분리가 재설계를 강제하지 않았다.

### 프로토콜 인터페이스

이 계층이 도입한 variant 3종은 [`protocol-commands.md`](protocol-commands.md)(`world:move`)와 [`protocol-events.md`](protocol-events.md)(`world:room`·`chat:said`)가 기준이며(`PROTOCOL_VERSION` 현재값은 [`transport-protocol.md`](transport-protocol.md)가 단일 출처다 — 이 계층은 1 → 2 bump를 담당했다) 요약은 다음과 같다.

| 방향 | variant | 형태 |
|---|---|---|
| client → server | `world:move` | `{ direction: string(1~32), id?: string }` |
| server → client | `world:room` | 방 상태 스냅샷. 필드는 [protocol-events.md](protocol-events.md)의 `world:room`이 기준이다 |
| server → client | `chat:said` | `{ channel, speakerCharacterId, text, target? }` (이 시점의 형태다. 현행 계약은 [protocol-events.md](protocol-events.md), #259) |

`world:move.direction`은 방 그래프 출구 **이름**과 정확 일치할 문자열이다. 방향 별칭·단축키(numpad·자모·대각선) 해석은 **클라이언트 책임**이며, 서버는 해석된 최종 문자열만 받아 `resolveExit` mode를 `directional`로 고정한다 — flee/sneak/named mode를 와이어에 노출하지 않는다. 예외로 `world:go`(가·들어가)는 named 이동을 쓰는 별도 명령이다([`movement-rooms.md`](movement-rooms.md) §가·들어가). 상한 32는 입력 위생이다(방 그래프의 어떤 출구 이름도 이 안에 든다).

## 동작

### 진입 (hydrate → place)

`hydrate(characterId)`는 **부수효과 없는 비동기 로드**다. 레지스트리 등록도 occupants 변경도 하지 않고 `LiveCharacter`만 조립해 돌려주며, 등록·배치는 동기 caller인 `place`의 몫이다.

1. 이미 등록된 엔트리가 있으면 `findById` 없이 그대로 반환한다 — **재접속은 재로드하지 않는다.** 재로드하면 아직 영속되지 않은 라이브 `currentRoom`을 디스크 문서로 덮어쓴다.
2. `whenUnfenced(characterId)`로 그 캐릭터의 금화 fence 해제를 기다린 뒤, 대기 중 다른 경로로 등록된 엔트리가 있으면 그것을 반환한다(아래 금화 fence 대기).
3. `peekPendingCharacter(characterId)`로 미영속 스냅샷을 **동기로 먼저** 조회한다(아래 pending overlay).
4. 문서가 없으면 던진다.
5. 스냅샷이 있으면 DB 문서 위에 overlay한다.
6. `currentRoom`이 월드 그래프에서 미해석(orphan/삭제)이면 `DEFAULT_START_ROOM = 1`로 교정하고 경고를 남긴다. 캐릭터 생성 기본값(START_ROOM=1)을 미러하는 단일 안전 홈이며, 레벨·종족·소속별 완전한 스폰 정책은 이 계층 범위 밖이다. 방이 있어도 번호가 내 집 번호와 다른 사유지이면 같은 시작 방으로 옮기고 경고를 남긴다([`private-house.md`](private-house.md) §접속 배치).
7. `hydrateInventory(characterId)`로 소지품을 로드해 `LiveCharacter.inventory`에 싣는다(#120). 조기 반환 경로(1·2번)는 이미 인벤을 가진 엔트리를 돌려주므로 재조회하지 않는다.

#### 금화 fence 대기 (#43)

은행 입출금은 `BankGoldCoordinator`가 캐릭터·은행 키에 fence를 연 채 트랜잭션을 돌린다([`save-policy.md`](save-policy.md) §제약사항). fence 중 커밋될 금화는 아직 pending에도 저장소에도 없으므로, 그 사이 재진입 hydrate가 읽으면 커밋 전 금화로 엔트리를 만들고 다음 flush가 커밋을 되돌린다.

- **대기 위치가 계약이다** — `await whenUnfenced`는 선형화 구간(pending 동기 조회) **앞**에 둔다. 조정기는 해제 직전 같은 동기 블록에서 기준 문서를 재마킹하므로, 해제 뒤 동기로 읽는 pending에는 커밋 결과가 이미 들어 있다.
- **대기 뒤 레지스트리를 다시 본다** — 대기 중 겹친 hydrate의 `place`가 엔트리를 등록했을 수 있다. 재로드하면 그 엔트리의 미영속 라이브 변경을 디스크 문서로 덮는다.
- **`LiveCharacterEntryDeps.whenUnfenced`는 필수다** — 미주입이면 대기 없이 읽어 커밋된 금화가 조용히 되돌아가므로 연결 누락을 타입으로 막는다. 부트는 `SaveEngine.whenUnfenced`를 넘기고, `liveEntryWiring`이 `characters`로 좁힌다.

#### pending 스냅샷 overlay (#124)

1번의 재로드 금지는 **엔트리가 살아 있는 동안**만 유효하다. grace 만료로 엔트리가 완전히 release된 뒤 재접속하면 `findById`가 저장소를 다시 읽는데, write-behind에서 저장소는 flush 전까지 정의상 stale하다. 그 재읽기 결과가 같은 `characters:<id>` 키에서 LWW 승자가 되어 진행도가 되돌아갔다 — grace(30초)가 flush 주기(120초)보다 짧아 창이 상시 열려 있었다.

`hydrate`는 저장소 문서 위에 `SaveEngine.peekPending('characters', id)`의 반환값을 덮는다. `CharacterRepository.updateById`가 검증된 patch를 `$set`하므로, 같은 정규화·검증·합성을 하면 **재접속 직후 상태 = flush 직후 상태**가 정의상 성립한다.

- **조회 순서가 계약이다** — `peekPending`을 `findById`보다 **먼저** 동기로 끝낸다. 역순이면 TOCTOU가 열린다: `await` 중 in-flight write가 반영·ack되면 스냅샷이 사라지고, 이미 낡은 문서를 손에 쥔 채 "미영속 없음"으로 판정해 진행도가 되돌아간다. 이 순서는 최악이라도 이미 저장된 값을 다시 덮는 것뿐이다.
- **역방향 레이스는 낡음 판정이 막는다** — "peek 직후 새 `markDirty`가 생겨 `findById`가 그보다 앞선 값을 읽는다"는 경로다. 비-라이브 캐릭터에는 writer가 없어 peek 시점의 writer는 0개다(`train`·`move`·`study`는 라이브 actor를, `regen`은 라이브 플레이어 순회를, `onSessionEnd`는 레지스트리 엔트리를 각각 요구한다). 그러나 읽는 사이 다른 세션이 들어오면 writer가 생긴다. 그 세션이 나갔으면 `isFresh`가 거짓이라 다시 읽고, 아직 있으면 읽은 결과 대신 그 세션의 엔트리를 배치한다(아래 "낡음 판정과 종결 엔트리 잡기").
- **검증은 영속 경로와 같은 스키마 인스턴스로 한다** — `characterPatchSchema`는 의존 0 모듈 `repo/characterSchemas.ts`가 담당하고 저장소와 여기가 같은 인스턴스를 쓴다. 재파생하면 overlay가 받아들인 patch와 flush가 저장할 patch가 갈리는데, 그 불일치는 예외도 로그도 남기지 않는다.
- **검증 실패는 던지지 않는다** — `logger.error` 1건을 남기고 저장소 문서로 폴백한다. 검증을 통과하지 못하는 스냅샷은 flush에서도 `ZodError`로 폐기되므로 폴백값이 곧 최종 영속값이다. 진행도 일부를 잃는 쪽이 진입 자체를 막는 것보다 낫다.
- **값이 `undefined`인 키는 떨군다** — zod `.partial()`은 키가 존재하면 값이 `undefined`여도 출력에 남긴다. 그대로 spread하면 `{ gold: undefined }` 같은 patch가 `stored`의 필수 필드를 지워, 타입은 `number`인데 런타임 값이 `undefined`인 캐릭터가 레지스트리에 들어가고 다음 flush가 그 `undefined`를 `$set`한다.
- **`_id`는 항상 요청한 `characterId`로 고정한다** — `peekPending`이 이미 `_id`를 벗겨 주지만, 스냅샷이 엉뚱한 `_id`를 들고 있을 때 라이브 엔트리의 신원이 바뀌면 이후 모든 마킹·해석이 잘못된 키로 간다.
- **overlay는 orphan 폴백보다 앞에 온다** — pending의 새 `currentRoom`이 유효한데 저장소 문서의 것이 orphan이면, 순서가 뒤집힐 경우 멀쩡한 위치를 버리고 시작 방으로 되돌린다.
- **보장 범위** — "pending이 `DirtyTracker`에 살아 있는 동안 hydrate가 그것을 채택한다"이고, 그 수명은 [`save-policy.md`](save-policy.md) §스냅샷 수명 계약이 정의한다. write가 영구 실패해 `discard`된 스냅샷은 범위 밖이다.

#### 오프라인 타이머 보정

영속 타이머(`buffs`·`statusEffects`·`hidden`·`upDmg`의 `until`과 `upDmg.readyAt`)는 절대 월드 틱이다. 접속하지 않은 동안 이 타이머가 흘러가지 않게, hydrate가 저장소에서 새로 읽은 캐릭터에 오프라인 경과만큼 보정을 적용한다. 오라클 `init_ply`(player.c:121-126)가 오프라인 시간 `tdiff`만큼 `lasttime[].ltime`을 미는 동작에 대응한다. 틱 기준은 epoch 초라 재시작을 건너서도 같은 기준이 유지된다([runtime-foundation.md](runtime-foundation.md) §`WorldClock`).

- **계산** — hydrate가 `now()`를 1회 읽고 `delta = now - lastSeenTick`을 구한다. `delta > 0`이면 주입된 `shiftCharacterTimers(character, delta)`(`character/timerShift.ts`)를 호출한다. 이동 규칙을 연결 계층이 주입하는 것은 `combat/statusEffects.ts`가 `world/hexFlags.ts`를 import해 직접 import하면 `world → character → combat → world` 순환이 생기기 때문이다.
- **이동 대상** — `buffs`·`statusEffects`·`hidden`의 `until`과 `upDmg`·`selfBuffs` 엔트리의 `until`(null이 아닐 때)·`readyAt`. `upDmg`·`selfBuffs`는 키가 없으면 만들지 않고 `null`은 그대로 둔다([class-skills.md](class-skills.md)). 만료된 엔트리도 함께 민다(밀어도 만료 상태로 남는다). 보정 직후 `until >= hydrate 틱`이어도 활성 여부는 정하지 않는다 — 배치·스탯·플래그는 각자의 소비 시점 `now`로 `isUpDmgActive`를 다시 판정한다. `dailyUses.lastReset`과 `lastSeenTick`을 포함한 다른 필드는 바꾸지 않는다. `dailyUses.lastReset`은 별도 벽시계(epoch 초)이고 오라클에서도 `daily[]`는 `lasttime[]`과 따로이기 때문이다.
- **무기한 센티널** — `until === INDEFINITE_UNTIL`은 시각이 아니라 "만료 없음"이므로 밀지 않는다. 더하면 `MAX_SAFE_INTEGER`를 넘어 스키마 `z.int()` 검증과 `=== INDEFINITE_UNTIL` 판정이 깨진다. 센티널이 아닌 `until + delta`는 `INDEFINITE_UNTIL - 1`로 상한만 클램프한다.
- **순서** — pending overlay **뒤**(아직 flush되지 않은 스냅샷의 `lastSeenTick`이 기준), orphan `currentRoom` 폴백 **앞**.
- **`lastSeenTick` 맞춤** — 저장소에서 새로 읽은 캐릭터는 보정 여부와 관계없이 반환 전에 `lastSeenTick`을 같은 `now`로 맞춘다. 라이브 메모리의 `(until, lastSeenTick)` 짝이 진입 시점부터 서로 맞으므로 같은 오프라인 구간이 두 번 보정되지 않는다. 보정 결과는 즉시 저장하지 않는다(`markDirty` 호출 없음). 다음 스냅샷이 밀린 `until`과 새 `lastSeenTick`을 함께 싣는다([save-policy.md](save-policy.md) 스냅샷 계약). 그 전에 크래시해도 저장소는 옛 쌍을 유지해 다음 hydrate가 같은 보정을 다시 한다.
- **보정하지 않는 경우** — 레지스트리에 남은 재접속(오프라인이 아니므로 조기 반환 경로), `lastSeenTick`이 없는 문서(배포 전 데이터는 옮기지 않는다 — 옛 카운터 값을 epoch로 바꿀 기준이 없고 잃는 것은 진행 중이던 짧은 타이머뿐이다), `delta <= 0`(같은 틱 재진입·시계 역행). `lastSeenTick`이 없거나 `delta <= 0`이어도 저장소에서 새로 읽었다면 반환 캐릭터의 `lastSeenTick`은 `now`다.
- **알려진 차이** — 접속자 주기 저장(오라클 `LT_PSAVE`)이 없어, 크래시하면 마지막 스냅샷 이후 접속해 있던 시간도 오프라인으로 계산돼 타이머가 그만큼 더 길어진다. 시스템 시계가 뒤로 가면 오라클은 음수 `tdiff`로 타이머를 줄이지만 포트는 보정을 건너뛴다(줄이는 쪽이 효과를 잃게 하므로). 틱 시드는 부팅 순간의 시스템 시각을 그대로 믿으므로, 시계가 튄 채 부팅하면 그 기준으로 저장된 값이 미래가 되어 보정이 건너뛰어지고 타이머가 길어진다(오라클도 `time(0)`을 그대로 써 같은 차이가 생긴다). 오라클의 `MIN(t, ltime)` 클램프는 옮기지 않는다.

인벤 로드가 추가하는 DB 왕복은 **세션당 정확히 1회**이며(단위 테스트가 이 상한을 고정해 N+1 유입을 막는다) `owner` 복합 인덱스를 탄다. 조회 실패는 **fail-closed**다 — 예외가 FSM으로 올라가 `error{internal}`로 진입이 거부된다. 빈 인벤으로 degrade하지 않는 이유는 소지품을 조용히 감추는 쪽이 더 나쁘기 때문이다. 소유 object 수 p95 > 50건 또는 hydrate p95 > 200ms가 관측되면 진입 지연 측정 토픽을 연다(구현부 헤더가 이 임계를 담당한다).

`place(live)`는 동기이며 occupants Set을 in-place 변경하고 **유효 라이브 엔트리**(레지스트리 기준)를 반환한다.

배치 기준은 **라이브에 등록된 엔트리가 있으면 그것, 없으면 인자 `live`**다. 두 hydrate가 겹치면 뒤쪽 인자는 방까지 옛 값인 사본일 수 있다. 인자의 방으로 점유를 보면, 그사이 다른 방으로 옮겨 간 엔트리를 옛 사본으로 덮고 두 방을 점유한다. 아래 세 단계가 모두 이 기준을 쓴다.

1. 기준의 방이 미해석이면 던진다 — `hydrate`가 유효 방을 보장하지만 async hydrate와 sync place 사이에 그래프가 바뀔 수 있는 TOCTOU 가드다. 배치 계약 경계이므로 `tryMove`의 soft `NO_EXIT`과 달리 조용히 삼키지 않는다.
2. 기준이 이미 그 방의 점유자면 그대로 반환한다(**멱등** — 재접속의 중복 추가·중복 방송·중복 훅 호출 방지). 이때 가 본 방만 기록한다. 들어올 때 어두워 적지 못한 방을 여기서 적는다([`region-map.md`](region-map.md) §기록).
3. 아니면 레지스트리 등록 → `occupants.add` → 입장 방송 → `onRoomEntered` 훅을 거쳐 기준을 반환한다. 등록만 되고 점유가 없는 엔트리도 여기서 배치된다. 훅이 던져도 오류 로그만 남기고 접속 처리를 끝까지 마친다(아래 §조립의 방 훅 격리).

#### 낡음 판정과 종결 엔트리 잡기 (#421)

hydrate가 저장소를 읽는 사이 같은 캐릭터의 다른 세션이 들어왔다 나가면, 읽은 결과는 그 세션의 변경을 모른다. 진입 코어가 캐릭터별 **종결 횟수**를 기억해 이를 알아본다. `release`는 엔트리를 레지스트리에서 지우는 동기 구간에서 횟수를 올리고, hydrate는 pending을 읽는 동기 구간에서 그때의 횟수를 결과와 짝짓는다.

- **`isFresh(live)`** — 그 캐릭터가 라이브에 있으면 참이다(배치 기준이 라이브 엔트리다). 없으면 짝지은 횟수가 지금 횟수와 같을 때만 참이고, 짝이 없으면 거짓이다.
- **`captureRelease(characterId, run)`** — `run`을 동기로 실행하고, 그 안에서 그 캐릭터가 종결됐으면 지우기 직전의 엔트리를 `run`의 결과와 함께 돌려준다. 종결 어댑터가 정산한 엔트리를 등록하고 저장 표시를 한 뒤 `release`를 부르므로, 잡힌 엔트리는 접속 시각(`lastSeenTick`·`lastSeenAtMs`)과 `status`를 빼면 저장 대기열과 같은 값이다.

#### FSM의 진입 순서

FSM(`sessionFsm.ts`)은 레지스트리·월드 그래프를 직접 만지지 않고 주입된 `SessionLiveWorld`의 콜백(`hydrate`/`isFresh`/`captureRelease`/`place`/`roomSummary`/`now`/`combatState`)만 호출한다. 인터페이스는 소비자인 FSM이 담당하고(DIP), `liveWorldBinding.ts`가 실 진입 코어·그래프로 연결한다.

캐릭터 선택과 생성 완료는 `hydrateAndEnter` 하나를 함께 쓴다.

1. `hydrate`를 기다린다. 그사이 소켓이 닫혔으면 등록 없이 현재 단계에 머문다.
2. `isFresh`가 거짓이면 등록도 종결도 하지 않고 1로 돌아간다. 5번 읽어도 낡았으면 던지고, 셸의 방어 `catch`가 `error{internal}`을 보낸다.
3. `enterCommand`가 `captureRelease`로 `enterWorld`(세션 등록/재연결 rebind)를 부른다. 옛 세션이 종결됐으면 잡힌 엔트리를, 아니면 hydrate 결과를 `place`에 넘긴다.
4. `session:entered`/`session:resumed` → `world:room` → `inventory:snapshot{reason:'entry'}` → `character:spells` → `character:stats` → `combat:state` 순으로 보낸다(계약은 [`protocol-events.md`](protocol-events.md)).

2의 확인부터 3의 `place`까지는 **한 동기 구간**이다. 사이에 `await`를 넣으면 그 틈에 다른 세션이 끼어들어 확인이 무효가 된다. 등록과 배치의 순서도 함수 하나가 담당해야 한다. 순서가 어긋나면 옛 세션 종결(등록이 트리거)이 새 배치를 지운다.

| 확인 시점의 상태 | 배치되는 것 |
|---|---|
| 라이브 없음, 읽는 동안 종결 없음 | hydrate 결과 |
| 라이브 없음, 읽는 동안 종결 있음 | 다시 읽은 결과(pending을 겹침) |
| 접속 중인 옛 세션 있음 | 옛 세션이 정산한 엔트리 |
| 끊긴 세션 있음, 같은 계정 | 등록된 엔트리 그대로(`resumed`) |

종결 포트가 `release` 전에 던지면 잡힌 것이 없고 라이브 엔트리가 남으므로 `place`가 그 엔트리를 쓴다.

진입 뷰(`world:room`·`inventory:snapshot`·`character:spells`·`character:stats`)는 hydrate 결과가 아니라 `place`가 돌려준 유효 엔트리에서 변환한다(`ws/fsm/liveWorldEntry.ts`의 `emitEntryView`). 끝의 `combat:state`는 배치한 뒤의 방에서 싸움 상태 통지기가 만든다([`combat.md`](combat.md) §본인의 싸움 상태 알림). `place`가 멱등으로 끝난 재연결에서도 보낸다 — 재연결 클라도 command 상태에 진입해 자기 위치가 필요하기 때문이다.

라이브 월드 의존이 미주입이면 진입 seam 전체를 건너뛴다(기존 동작 보존).

### 이동 (`world:move`)

1. `liveRegistry.get(actor.characterId)` — 미등록이면 `error{internal}`(연결 격리). `currentRoom`은 **오직 레지스트리에서** 읽고 actor에서 읽지 않는다(actor에는 방 필드가 없다).
2. `MoveActor{characterId, currentRoomId}` 조립 → `tryMove(deps, actor, direction, 'directional')`.
3. 거부 → `error{rule_rejected, reason}`(`id`가 있으면 correlationId 반향). `tryMove`가 어떤 mutation·방송보다 먼저 bail하므로 거부 경로에서 라이브 상태와 markDirty는 불변이다.
4. 성공 → `live.character.currentRoom`을 도착 방으로 in-place 갱신하고 `markCharacterDirty(id, live.character)`로 **전체 문서 스냅샷**을 write-behind한 뒤 `world:room` 반환. 페이로드는 필드를 손으로 열거하지 않고 `projectRoomView(arrivedRoom, deps, observerId)` 스프레드로 조립한다(아래 §방 뷰 변환). `exits`는 출구 **이름** 목록이다(인덱스가 아니다). 부분 스냅샷 `{currentRoom}`을 넘기지 않는 이유는 [`save-policy.md`](save-policy.md)의 `characters` 전체 문서 계약을 참조한다.

점유자 재배치·leave/join 방송·leave/enter 훅은 전부 `tryMove`가 담당한다 — 핸들러는 occupants Set을 건드리지 않는다.

### 방 채널 전파

`liveWorldWiring`이 실 `ChannelPort`를 조립해 `chat:message`가 같은 방 점유자에게 실제로 전파된다(이전에는 로깅만 하는 no-op 어댑터였다).

fan-out 대상 결정은 `createRoomChannelAdapter`(발화자 현재 방의 occupants 전 멤버)에 위임하고, 조립 팩토리는 멤버 한 명에게 실제로 보내는 `sendTo` 클로저 하나만 담당한다 — **이것이 유일한 transport 결합 지점**이다. `sendTo`는 세션 색인에서 바인딩을 찾고 소켓을 역참조해 `ChannelDeliveryContext`를 `chat:said`로 평탄화한 뒤 `safeSend`로 내보낸다. 미등록 멤버·정리된 소켓은 조용히 스킵한다. Socket 타입이 제네릭이라 fake 소켓으로 단위 테스트된다.

발화자 방 리졸버는 `characterId → 레지스트리 엔트리 → currentRoom → 방` 경로로 단일 출처를 따른다.

### 종료 정리 (`SessionLifecyclePort`)

세션 종결 시 네 단계를 **이 순서로** 처리한다.

1. 정산 — 전투상태의 hp·mp를 문서에 되쓰고 남은 접속 시간을 더한다.
2. 정산한 문서를 라이브 레지스트리에 다시 등록한다. `release`보다 앞서야 나중 로그인이 정산 값을 이어받는다(`captureRelease`).
3. `markCharacterDirty(id, character)` — 정산한 캐릭터를 전체 문서로 스냅샷.
4. 진입 코어의 `release` — `occupants.delete` → `onRoomLeft` → 레지스트리 제거.

**dirty-before-release가 순서 계약이다.** release가 엔트리를 제거하면 `currentRoom`을 더 이상 읽을 수 없다. `release` 내부의 `occupants.delete` → `onRoomLeft` 순서도 계약이며(leave-hook은 빈 방을 전제로 비활성화한다) `tryMove`의 순서를 미러한다. `onRoomLeft`가 던져도 오류 로그만 남기고 레지스트리 제거까지 간다.

이 `markDirty`는 이동 핸들러의 write-through와 중복이 아니다. **한 번도 이동하지 않고 종료한 경로에서는 유일한 영속 경로**이며, 특히 hydrate가 orphan `currentRoom`을 폴백으로 교정한 경우 그 교정은 이 지점에서만 영속된다. 비-이동 `currentRoom` 변이(귀환·축지법·부활)는 스스로 markDirty하며, 앞으로 생길 변이가 자기-markDirty를 빠뜨려도 여기서 최종 값이 잡힌다.

종료 사유(`evictedByNewLogin`·`graceExpired`·`idleTimeout`·`shutdown`·`quit`·`restricted`)는 읽지 않는다 — 모든 경우가 "위치를 저장하고 점유를 푼다"는 동일 후처리를 요구한다. 미등록 characterId는 no-op으로 흡수해 중복 종료 통지를 안전하게 흘린다.

포트 계약대로 **동기**다. 인메모리 변이와 `markDirty`(동기 side registry 기록)만 하고 실 DB write는 저장 스케줄러의 비동기 flush가 담당한다 — 신규 영속 인프라는 0이다.

### 조립 (부트 → 팩토리)

부트(`index.ts`)는 원재료 묶음(월드 그래프·레지스트리·characterRepo·markDirty·peekPending·whenUnfenced·currentHour·방 진입/퇴장 훅·logger·`now`·꼬리 이동 마킹 `markDirtyRelocating`)만 조립해 넘기고, `createLiveWorldWiring`이 진입 바인딩·이동 의존(`moveDeps`)·연마 의존(`trainDeps`)·비법서 연마 의존(`studyDeps`)·수명 포트·방 리졸버(`resolveRoom`)·`markCharacterDirty`·`markObjectDeleted` seam을 파생한다. 부트는 커버리지 제외 연결 코드이므로 파생 로직을 테스트 가능한 순수 팩토리로 뽑고 부트에는 묶음 전달만 남긴다.

진입·이동 seam은 `liveWorldDeps` 와이어링 하나에서만 파생한다(`buildApp`·`registerWebsocket`에 별도 진입 바인딩 인자가 없다).

규칙 명령이 늘어도 원재료는 **거의** 늘지 않는다 — 팩토리가 기존 묶음에서 명령별 deps를 파생하기 때문이다. `train` 연결은 신규 원재료 0건이었고, `study` 연결은 `now`(실명 만료 판정 기준 틱)만 더했다 — 소지품이 자기기술 인스턴스라 템플릿 인덱스는 원재료에 없다. 두 번째 영속 seam인 `markObjectDeleted`는 꼬리 이동 마킹 원재료 `bundle.markDirtyRelocating`에서 파생한다(`createMarkObjectDeleted`) — 원시 마킹을 팩토리가 1회 감싸는 점은 `markCharacterDirty`와 같은 규약이다.

`markCharacterDirty`는 원시 `bundle.markDirty`를 1회 감싼 **단일 인스턴스**로, `moveDeps`·`lifecyclePort`·`trainDeps`가 같은 참조를 공유한다(`characters` 스냅샷 계약의 단일화 — [`save-policy.md`](save-policy.md)). 읽기 짝인 `peekPendingCharacter`도 같은 규약이다 — 팩토리가 원시 `bundle.peekPending`을 `CHARACTERS_COLLECTION`으로 **1회 좁혀** 진입 코어에 준다. 좁힘이 여러 곳에 흩어지면 컬렉션 리터럴 오타가 조용한 "pending 없음"이 되어 #124가 되살아난다. save 계층은 collection 무지라 반환이 `unknown`이고, 좁힘 지점이 아니라 **소비 지점**(hydrate)이 자기 스키마로 런타임 검증한다.

`LiveCharacterEntryDeps.peekPendingCharacter`는 **optional이 아니다**. 미주입이면 hydrate가 DB 문서만 읽어 진행도를 되돌리는데 그 실패는 예외도 로그도 남기지 않으므로, 연결 누락을 타입으로 차단한다. 같은 이유로 `EntryLogger`에 `error`가 추가됐다 — 검증 실패를 폴백으로 삼키되 흔적은 남긴다. `resolveRoom`은 `characterId → 레지스트리 엔트리 → currentRoom → 방` 경로의 by-character 리졸버이며, 소비자가 방 채널 조립에 더해 `trainDeps`까지 둘로 늘었다(방 그래프 직접 조회 `roomId → 방`은 별개 리졸버다).

진입 코어 조립 자체는 `ws/liveEntryWiring.ts`의 `assembleLiveEntry(bundle, parts)`가, 전투상태 래핑은 같은 모듈의 `wrapLiveEntryWithCombat(entryCore, parts)`가 맡는다 — 팩토리는 래핑된 인스턴스를 받아 소비자에게 나눠 준다.

**단일 공유 불변식**: 진입 코어와 레지스트리는 hydrate/place·이동·종료 release·발화자 방 해석이 **동일 인스턴스**를 배후에 둬야 상태가 분기하지 않는다. 팩토리가 진입 코어를 1회 생성해 네 소비자에 같은 참조를 전달한다.

`resolveCharacterName: (characterId) => string | undefined`도 같은 규약을 따른다 — 팩토리가 `bundle.liveRegistry.get(id)?.character.name`으로 클로저를 **1회 생성해** `liveWorldBinding`과 `moveDeps`에 같은 참조를 넘긴다(테스트가 참조 동일성으로 단정). 레지스트리를 통째로 넘기지 않고 리졸버 하나만 주입해 바인딩이 레지스트리 전 인터페이스에 의존하지 않게 한다.

**방 스코프 대상 리졸버 2종**(`resolveRoomCreature`·`resolveRoomPlayer`)이 `resolveCharacterName`의 역방향 형제로 함께 노출된다 — 저쪽이 id→이름이면 이쪽은 이름→대상이다. 규칙 본체는 [`name-matching.md`](name-matching.md)가 담당하고 여기서는 연결만 한다.

- `resolveRoomCreature`는 의존이 없어 모듈 함수를 그대로 싣는다(참조가 곧 단일 인스턴스). 관찰자 flags는 **호출 인자**이지 연결 원재료가 아니다 — 호출부가 `composeCharacterFlags(character, now)`로 합성해 넘기므로 `now` 의존성이 순수 리졸버 밖에 남는다.
- `resolveRoomPlayer`는 위 `resolveCharacterName` **인스턴스를 재사용해** 1회 생성한다(불변식 확장). 새로 만들면 지목 경로가 두 `world:room` 생산자와 다른 클로저를 배후에 두게 되어 "보이는 이름"과 "지목되는 이름"이 갈린다. 테스트가 행동 동등이 아닌 **객체 동일성**으로 이를 잡는다.

부트는 `onRoomEntered`/`onRoomLeft`를 월드 런타임 훅에 위임해 이동과 세션 진입/퇴장이 **동일 활성 집합**을 갱신하게 한다 — 이전까지 dormant였던 활성 집합 경계가 여기서 해소된다.

**방 훅 격리** — 팩토리가 두 훅을 `isolateRoomHooks`(`ws/isolatedRoomHooks.ts`)로 **1회** 감싸 진입 코어와 이동 의존(`tryMoveDeps`)에 같은 참조로 넣는다. `assembleLiveEntry`는 훅을 묶음이 아니라 `parts`로 받으므로 감싸지 않은 훅을 읽지 않는다. 던진 훅이 맡은 일은 빠질 수 있다([`movement-rooms.md`](movement-rooms.md) §제약사항). 감싼 `onRoomEntered`는 월드 훅 뒤에 가 본 방 기록기를 부르고, 한쪽이 실패해도 다른 쪽은 돈다. 사망 seam은 단계마다 스스로 격리하므로 묶음의 훅을 그대로 받는다. 이 훅은 기록하지 않아 사망 seam은 기록기를 따로 받고, 부활한 문서를 등록한 뒤에 부른다.

### 방 뷰 변환 (`world/roomView.ts`)

`projectRoomView(room, sources, observerId)`가 `RoomNode`를 `world:room` 표시 페이로드로 거르는 **순수 함수**다. 기준은 [`movement-rooms.md`](movement-rooms.md) §방 표시 가시성 필터.

진입(`sessionFsm.enterCommand`)과 이동(`handlers/move.ts`) 두 이벤트 발생 경로가 이 단일 변환을 공유해 같은 방에 대해 **동일한 페이로드**를 낸다. 두 생산자가 필드를 각자 열거하면 진입·이동 페이로드가 조용히 분기하므로, 양쪽 모두 `{ type: 'world:room', ...projectRoomView(...) }` 스프레드만 쓴다.

`buildRoomSummary(resolveRoom, resolveCharacterName)`는 이 변환에 위임하며 미해석 방은 계속 `undefined`를 돌려 이벤트 발생을 생략한다. FSM 쪽 `SessionLiveWorld.roomSummary`의 반환 타입은 server 셸 모듈이 아니라 shared 계약(`Omit<Extract<ServerEvent, {type:'world:room'}>, 'type'>`)으로 표현해 3층 경계를 유지한다.

명시 `lifecyclePort`·`channelPort`가 함께 주어지면 묶음 파생보다 우선한다(explicit > bundle). 묶음 미주입이면 라이브 상태 seam을 요구하는 게임 명령(`world:move`·`progress:train`)이 라우터에 등록되지 않아 `unknown_type`으로 남고, 진입 seam도 통째로 생략된다(조건부 등록 번들 `GameCommandDeps`는 [`transport-protocol.md`](transport-protocol.md)가 기준).

### 몬스터 전투 tick 조립

묶음의 선택 필드 `bindCombatTick?: (handler: OnCombatTick) => void`는 boot가 만든 전투 tick 지연 바인딩 슬롯의 `bind`다([`creature-spawn.md`](creature-spawn.md) §컴포지션 루트). `createLiveWorldWiring`은 공격 핸들러가 쓰는 인스턴스를 재사용해 몬스터 전투 tick을 **1회** 조립하고 `bindCombatTick`으로 꽂는다. 슬롯이 두 번째 `bind`에 throw하므로 같은 묶음으로 wiring을 두 번 만들지 않는다. 필드가 없으면(단위 테스트·부분 조립) 핸들러를 만들지만 꽂지 않아 몬스터가 반격하지 않는다.

조립 요소와 공유 인스턴스는 다음과 같다.

- **combatTick** — `createCombatTick`에 굴림 seam(`rng`)·전투 레지스트리·몬스터별 원장 라우터·사망 seam(`fireCreatureDeath`·`firePlayerDeath`)·`now`·`castSpell`(`crtSpell`, [`magic.md`](magic.md))·`onRoundResolved`(라운드 통지기)를 넣는다.
- **라운드 통지기**(`ws/combatRoundNotifier.ts`) — 라운드 보고를 당사자에게 전송한다. 몬스터가 죽은 라운드에는 당사자에게 그 방의 `world:room`을 보낸다([`world-view.md`](world-view.md)).
- **tick 범위 경험치 수집기**(`ws/tickAwardCollector.ts`) — 사망 seam의 `onCreatureDeathAwards` 관찰자로 꽂힌다. 핸들러 래퍼가 `begin()`~`end()`로 켠 동안만 수령자와 처치 임무 결과를 기록하므로, 같은 seam을 쓰는 오프너 처치는 기록을 남기지 않는다. 통지기가 수령자 목록(`awardedPlayerIds`)을 읽어 `character:stats`를, 처치 임무를 받은 사람에게는 이어서 임무 이벤트를 보낸다.
- **몬스터 단위 예외 격리** — 핸들러 래퍼가 예외를 잡아 `{ err, creatureInstanceId, roomId }`를 로그로 남기고 삼킨다. creatureTick이 `onCombatTick`을 try/catch 없이 부르므로, 격리하지 않으면 한 몬스터의 예외가 그 tick의 나머지 방·몬스터를 건너뛰게 한다. 사망 seam은 준비·확정 분리와 단계 격리로 사망 처리 도중의 실패를 스스로 가두므로([`combat.md`](combat.md) "사망 seam 원자성"), 이 래퍼까지 올라오는 것은 준비 단계 예외뿐이다.

공격 핸들러(`attackDeps`, 조립은 `ws/combatCommandDeps.ts`)와 combatTick이 **같은 인스턴스**를 공유한다: 전투 레지스트리, 원장 라우터, 사망 seam, rng, `now`, 전송 함수, presence 방송기, 이름 리졸버. 원장 라우터가 둘로 갈리면 사망 시점에 읽는 원장이 비어 보상이 조용히 0이 된다. 같은 원장 라우터를 비사망 소멸 핸들러(`bindCreatureRemoved` — wander-out된 몬스터의 원장 폐기)와 진입 래퍼의 `release`(세션 종결 시 모든 몬스터에서 그 캐릭터의 적 항목·원장 항목 정리)도 쓴다. `release` 래퍼의 순서는 적대 정리(격리) → 진입 코어 `release` → 남은 대기 기억(격리, #426) → 전투상태 제거이고, 정리나 기억이 실패해도 다음 단계는 실행된다. 두 조립 조각은 `ws/enmityLifecycleWiring.ts`에 있다. `sendToCharacter`는 `transport?.sendToCharacter ?? sendNothing`으로 **한 번** 계산하고, 그 위에 방 송신기 `sendToRoom`(`ws/roomBroadcast.ts`)을 **한 번** 만들어 presence 방송기·라운드 통지기·공격 핸들러가 같은 인스턴스를 쓴다. 송신기는 호출 시점의 점유자 스냅샷을 순회하고 수신자마다 예외를 격리하며 던지지 않는다. 전송 인자가 없으면 모두 아무것도 보내지 않는다.

## 제약사항

- **입·퇴장 통지는 `world:presence`로 연결됨** — `createLiveWorldWiring(bundle, transport?)`가 presence 방송기(`ws/presenceBroadcaster.ts`)를 **1회** 생성해 진입 코어(`entered`·`exited`)와 `tryMove` seam(`moved-out`·`moved-in`)의 `broadcastJoin`/`broadcastLeave`에 같은 참조로 넣는다. 전송은 `ws/plugin.ts`가 `createSendToCharacter`로 만든 `sendToCharacter`를 `transport`로 주입하며, 주지 않으면 방송기는 아무것도 보내지 않는다. 방송기는 방 송신기 `sendToRoom`(`ws/roomBroadcast.ts`)에 이동자를 `exclude`로 넘겨 방 점유자에게 보내고, 이름을 해석하지 못하면 이벤트를 생략하며, 예외를 밖으로 던지지 않아 점유 갱신 경로를 끊지 않는다. 이동자 플래그는 `resolveActorFlags`가 라이브 레지스트리 문서로 합성한다([`character-flags.md`](character-flags.md)). 방 채팅 전파는 여전히 채널 포트가 담당한다.
- **규칙 명령은 `train`·`study`·`attack`·`cast` 넷이 연결됨** — 이 foundation을 바탕으로 `progress:train`(디스패처 패턴 확립 + 레벨·경험치·gold·능력치 변이), `progress:study`(#120 — 소지품 이름 해석 + 주문 지식 변이 + 비법서 소멸), `combat:attack`(#121 — 방 스코프 대상 지목 + 전투 판정 + 몬스터 사망·경험치 분배), `progress:cast`(#122 — 공격 주문 20종 시전, 사전 게이트 ①~⑧, 영역 성장 저장, 재시전 대기시간)가 연결됐다. 남은 규칙 명령은 `teach`(#119)이고, 회복·치유(#228)·버프(#229)·디버프(#230) 주문 시전도 같은 `progress:cast`에 연결됐다. **장비 슬롯 스탯 파이프는 #121이 열었다** — `assemblePlayerCombatState`가 `pairObjects` → `projectEquipStats` → `toPlayerCombatState`로 착용 장비를 유효 전투 스탯에 반영한다.
- **인벤 서수는 오라클 이름 정렬을 따른다** — 오라클 `add_obj_crt`(`legacy/muhan/src/player.c:857-898`)의 EUC-KR `strcmp` 이름 사전순(동명 시 `adjustment` 순) 삽입을 `compareInventoryOrder`(이름 `compareEucKr` → `adjustment` → `_id` 바이트)로 재현한다. 진입 정렬(`overlayPendingObjects`)과 라이브 삽입이 같은 전순서를 써서 재접속 전후 서수가 같다. `findByOwner`의 `_id` 오름차순은 결정적 조회 순서일 뿐이다. 남는 차이와 근거는 [name-matching.md](name-matching.md) §서수 기준 순서와 `world/liveCharacterEntry.ts` 헤더가 담당한다.
- **인벤 변경의 영속 경로는 upsert와 삭제(툼스톤)** — 줍기(#222)·꺼내기(#224)는 `markObjectDirty`로 소유 문서 upsert를, 버리기·넣기(#224)와 `study`의 비법서 소멸은 `markObjectDeleted`로 툼스톤을 같은 `objects` 라우트에 싣는다. 소지·착용 컨테이너의 내용물 변경은 컨테이너 문서 upsert로 싣는다(마킹 순서는 [save-policy.md](save-policy.md)). 착용 토글 같은 나머지 인벤 변경은 라이브 메모리에만 남고 영속되지 않는다. 해당 명령들이 연결될 때 함께 온다.
- **pending overlay는 `characters`와 `objects`를 합성한다(#124, #222)** — hydrate가 캐릭터 pending(`peekPending`)과 같은 선형화 지점에서 objects pending(`peekPendingObjects`)을 읽어 저장소 인벤에 겹친다(툼스톤 제외·문서 추가/교체·타 소유 제외, `compareInventoryOrder` 정렬). 그래서 flush 전에 재접속해도 줍기가 사라지거나 삭제 대기 중인 비법서가 되살아나지 않는다. 집합에 없는 id인 남의 대기 문서는 `_id`와 `owner`만 보고 검증 없이 건너뛰므로, 진입의 검증 비용이 서버 전체의 저장 대기량을 따라 늘지 않는다. 그런 문서는 손상됐어도 진입 로그에 남지 않는다. 이전(#124)에는 objects pending을 합성하지 않아 삭제 마킹됐지만 아직 flush되지 않은 비법서가 인벤에 유령으로 남았고, 줍기·버리기·건네주기 경로가 0건이라 복제 경로가 없어 무해했다. 은행 보관 조회도 같은 공용 함수(`world/overlayPendingHoldings.ts`)로 겹친다([bank-items.md](bank-items.md)). 재적재 규칙의 기준은 save-policy.md §재적재 시 미영속 objects 반영이다.
- **`world:room`은 스냅샷이고 입·퇴장 델타는 `world:presence`가 담당한다** — `world:room`은 진입과 이동 성공, 몬스터 사망, 줍기, 버리기에서 온다. 내가 가만히 있는 동안 다른 사람이 들어오거나 나가는 변화는 `world:presence`가 점유자 목록에 반영하고 로그에 입퇴장 줄로 남기며(`announce`일 때), 다음 `world:room`에서 목록이 다시 수렴한다. 몬스터·아이템 변화는 여전히 델타가 없다.
- **재로그인이 지우는 상태** — 접속 중인 캐릭터로 다시 로그인하면 옛 세션이 종결된다. 내가 매혹한 목록(`charmList`·`charmedPlayers`)과 몬스터의 적 목록·원장 항목이 사라진다. 끊긴 세션의 재연결은 그대로 이어진다.
- **세션이 끝나도 이어지는 대기(#426)** — 공격·주문·차기·공유 기술 대기와 매혹된 상태는 `combat/combatTimerMemory.ts`가 만료 시각을 기억했다가 다음 `place`에서 잇는다. 숨어·두루마리·자물쇠 대기는 저장소를 비우지 않아 그대로 남는다. 종결 까닭은 가리지 않는다. 모두 메모리에만 두므로 원본과 두 가지가 다르다. 서버를 다시 시작하면 사라지고, 나가 있는 동안에도 대기와 매혹이 줄어든다(원본은 나가 있던 시간만큼 뒤로 민다).
- **세션이 끝나도 이어지는 회복·주기 피해의 일정(#429)** — `ws/healthPulseWiring.ts`는 나간 캐릭터의 다음 처리 시각을 지우지 않는다. 나가 있는 동안에는 처리하지 않고, 그사이 시각이 지났으면 들어온 뒤 첫 tick에 한 번만 처리한다. 위 대기와 같이 메모리에만 두어 서버를 다시 시작하면 처음부터 잡히고, 나가 있는 동안에도 시각이 흐른다([combat.md](combat.md) §health-pulse 라이브 연결).
- **낡음 판정은 세션 종결만 본다** — 접속하지 않은 캐릭터의 문서를 다른 기능이나 운영 명령이 바꾸는 일과 로그인이 겹치면 알아보지 못한다.
- **스폰 정책 미완결** — orphan `currentRoom`은 `DEFAULT_START_ROOM = 1` 단일 폴백으로만 방어한다. 레벨·종족·소속별 시작지 정책은 별도다.
- **채널 fan-out에 가시성 필터 없음** — 방 채널 fan-out은 occupants 전 멤버 대상이며 발화자 자신도 제외하지 않는다. PINVIS·어둠·투명 필터는 E5가 담당한다. (방 **표시**의 가시성 필터는 E11에서 별도로 들어왔다 — [`movement-rooms.md`](movement-rooms.md) §방 표시 가시성 필터. 두 필터는 다른 관심사다.)
- **방 채널은 방 단위, 외침만 인접 방 1홉** — 실 방 어댑터는 `say`·`yell`·`pose`를 방 단위로 전달하고, 외침(`yell`)은 방 fan-out 뒤 인접 방 1홉에 화자 없는 `chat:yellEchoed`를 더 보낸다(#37, `ws/roomChannelPortAssembly.ts`). 전역 채널(잡담·환호)은 이 어댑터가 아니라 `chat:global` 핸들러가 레벨·침묵·비용을 판정한 뒤 라이브 접속자 전원에게 보낸다([`freechat-permission-seam.md`](freechat-permission-seam.md)).
- **몬스터 측 live-ization은 전투 tick까지다** — 몬스터 전투 tick은 boot에 연결됐다(위 §몬스터 전투 tick 조립). 플레이어 HP·MP 재생 펄스·특수공격 상태·DoT는 #189가 boot에 연결했다(1Hz health-pulse 슬롯 `world/healthPulseBinding.ts`, 처리기 `ws/healthPulseWiring.ts`, 상태 부여 `ws/statusGrant.ts`. [combat.md](combat.md) §health-pulse).

## 관련 문서

- 선행: [`movement-rooms.md`](movement-rooms.md), [`runtime-foundation.md`](runtime-foundation.md), [`session-lifecycle.md`](session-lifecycle.md), [`freechat-permission-seam.md`](freechat-permission-seam.md), [`transport-protocol.md`](transport-protocol.md), [`persistence.md`](persistence.md), [`save-policy.md`](save-policy.md)
- 파생: [`name-matching.md`](name-matching.md)(방 스코프 이름 리졸버 — 본 팩토리가 연결)
- 후속: 규칙 명령 연결(#106), 소셜·채널 전역 fan-out(#37), 프론트엔드 월드뷰(#60)

## Decisions

| Decision | Rationale |
|---|---|
| `liveWorldWiring` 분할 단위: 묶음 계약(타입)과 진입 전투상태 래퍼 두 개만 뺀다. 전투 명령·사망 seam·tick 조립은 팩토리에 둔다 | 두 단위는 팩토리 지역 변수를 거의 읽지 않아 옮겨도 조립 순서를 건드리지 않는다. 묶음 분리는 `tickHandlerWiring.ts`와의 순환 경고도 없앤다. 사망 seam·전투 명령 근처는 인스턴스 공유(#3)가 촘촘해 옮길 이득보다 위험이 크다 |
| 래퍼 위치: 새 파일이 아니라 `ws/liveEntryWiring.ts`의 `wrapLiveEntryWithCombat`에 둔다 | 진입 코어 조립(`assembleLiveEntry`)과 같은 책임(진입 seam 조립)이다. |
| 세션을 넘기는 대기의 보관 위치: 서버 메모리(#426) | 가장 긴 기술 대기가 30초다. 재시작까지 이으려면 캐릭터 스키마를 바꿔야 하는데 얻는 것이 적다. 살펴보기·추적 대기와 같은 방식이다 |
| 나가 있던 시간은 대기에서 뺀다(#426) | 원본은 나가 있는 동안 대기가 멈춘다. 접속하지 않고 기다리는 것은 대기를 피하는 방법이 아니므로 만료 시각을 그대로 둔다 |
| 대기는 모든 종결에서 잇는다(#426) | 종결 까닭마다 규칙이 다르면 `끝`이나 끊고 기다리기가 우회로가 된다 |
| 매혹된 상태는 잇고 내가 매혹한 목록은 잇지 않는다(#426) | 매혹된 상태는 원본이 플래그와 시각으로 저장한다. 매혹한 목록은 원본에서도 접속 단위다 |
| 상점 잔여분: 묶음 필드 `objectTemplates?`는 묶음 타입과 함께 두고, 빈 인덱스 기본값과 산출 필드는 팩토리에 남긴다 | 남은 상점 코드는 약 20줄이고 `resolveRoomById`는 공용 리졸버라 상점 모듈이 가지면 책임이 어긋난다. 상점·상인 deps 조립은 이미 `shopDeps.ts`·`merchantDeps.ts`·`commandRegistryDeps.ts`에 있다 |
| `sessionFsm` 분할 기준: 3층 구조를 따라 모델(`sessionModel.ts`) / 1층 decider(`sessionDeciders.ts`) / 2·3층(`sessionFsm.ts`)으로 나눈다 | 1층은 포트·emit·소켓이 없는 순수 함수라 파일 경계로 그 규칙을 강제할 수 있다. 2층과 3층은 `stateHandlers`를 함께 써 더 나누지 않는다 |
| 모델을 맨 아래에: `ConnectionState`·상수·progress·context 타입을 `sessionModel.ts`에 모으고, 이 모듈은 다른 FSM 모듈을 import하지 않는다 | `tsPreCompilationDeps: true`라 타입 전용 import도 순환으로 잡힌다. 모델이 바닥에 있으면 그래프가 단방향이 된다 |
| 기존 import 경로: `sessionFsm.ts`·`liveWorldWiring.ts`가 옮긴 것을 다시 내보내고, 가져다 쓰는 곳은 그대로 둔다(`tickHandlerWiring.ts`만 순환을 끊으려고 새 모듈을 직접 참조) | `liveWorldEntry.ts`·`roomChannelPortAssembly.ts` 재내보내기 선례다. 테스트 파일을 바꾸지 않은 채 통과하는 것이 동작 불변의 증거가 된다 |
| 모듈 이름: `ws/liveWorldWiringBundle.ts`, `ws/fsm/sessionModel.ts`, `ws/fsm/sessionDeciders.ts` | 서버에 `*Types.ts` 관례가 없고, 내용(묶음 계약, 상태 모델, decider)을 그대로 적는 기존 이름 방식을 따른다 |
| 옛 세션을 내보낸 뒤의 출처: DB를 다시 읽지 않고 종결 직전의 라이브 엔트리를 쓴다(#421) | 원본은 끊은 뒤 다시 읽지만(`command1.c` `login` case 3), 여기서 다시 읽으면 등록과 배치 사이에 기다림이 생겨 그동안 캐릭터가 월드에 없고 다른 로그인이 또 끼어든다. 접속 시각과 `status`를 빼면 값은 저장 대기열과 같다 |
| 낡음 판정 위치: `hydrate` 안이 아니라 등록 직전 한 곳(#421) | `hydrate`가 끝난 뒤 FSM이 이어지기까지의 틈도 덮는다 |
| 낡음 판정 기준: 시각이나 문서 비교가 아니라 종결 횟수(#421) | 들어왔다가 바로 나간 세션도 잡는다. 문서는 저장 전까지 DB에 흔적이 없다 |
| 읽기 상한: 5회(#421) | 정상 상황에서는 한 번 더 읽으면 끝난다. 무한 반복을 막는 안전장치다 |
| 방 훅을 격리하는 자리: 조립부 한 곳(#415) | 이동 함수마다 로거를 넘기지 않아도 되고, `tryMoveDeps`를 쓰는 새 이동 경로도 저절로 보호된다 |
| 방 훅이 던졌을 때: 되돌리지 않고 이동을 끝까지 마친다(#415) | 방송이 이미 나갔고, 되돌리다 또 던질 수 있다. 사망 처리와 같은 방식이다 |
| 접속과 해제의 방 훅: 이동과 같은 격리한 훅을 넣는다(#415) | 원인이 같고, 나갈 때 남는 엔트리는 다음 접속을 방해할 수 있다 |
