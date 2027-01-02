# 세이브 정책 엔진 (E2-2)

> 인메모리 기준 상태(authoritative)를 MongoDB에 영속화하는 행위 계층이다. 세 가지를 제공한다: dirty-flag 주기 flush와 비동기 배치 write-behind, 이벤트 즉시 저장(`saveNow`), 은행 gold 이동의 원자적 트랜잭션.

## 개요

이 문서는 **세이브가 언제, 어떻게 일어나는가**를 다룬다. [`persistence.md`](persistence.md)(E2-1)가 만든 연결, 문서 스키마, repository를 그대로 쓴다. ADR([`architecture.md`](architecture.md) §3.4 D2)의 "DB-네이티브 세이브 신규 설계" 결정을 구현한다. 원작 오라클의 이벤트 기반 세이브 타이밍(주기 자동세이브 없음)은 유지하고, 크래시에 대비해 짧은 주기 flush를 더한다.

저장 경로는 두 가지로 명확히 나뉜다.

| 경로 | 대상 | 메커니즘 | 손실 모델 |
|------|------|----------|----------|
| **write-behind(주기)** | 자주 바뀌는 연속 상태: 캐릭터 진행·재생·위치, 방 문·리스폰 타임스탬프 | `markDirty` → 주기 flush → 비동기 upsert | 크래시 시 최대 flush 간격만큼 손실(수용). DB에 닿지 못하는 동안이면 그동안의 변경도 함께 잃는다 |
| **동기 즉시** | 중요 이벤트(레벨업, 로그아웃), **돈(은행·금화)** | `saveNow`(await) / `BankTransactionService`(트랜잭션) | 손실 없음 |
| **우편 — 즉시 단일 문서 쓰기(SaveEngine 밖)** | 편지(`mails` 컬렉션, 받는 사람이 접속 중이 아니어도 쌓임) | `MailRepository.insertLetter`·`deleteAllForRecipient`·`deleteLetters`를 await로 직접 호출. `markDirty`·`saveNow`를 거치지 않고 Character 문서도 바꾸지 않는다([`mail.md`](mail.md)) | 풀린 뒤에는 손실 없음 |
| **게시판 — 즉시 단일 문서 쓰기(SaveEngine 밖)** | 게시판 글(`boardPosts`)·번호 카운터(`boardCounters`) | `BoardRepository`의 `insertPost`·`allocateNumber`·`readAndCount`·`deletePost`를 await로 직접 호출. `markDirty`·`saveNow`를 거치지 않고 Character 문서도 바꾸지 않는다([`bulletin-boards.md`](bulletin-boards.md)) | 풀린 뒤에는 손실 없음 |
| **메모 — 즉시 단일 문서 쓰기(SaveEngine 밖)** | 메모(`memos` 컬렉션, 받는 사람이 접속 중이 아니어도 쌓임) | `MemoRepository.insertMemo`·`deleteDelivered`를 await로 직접 호출. `markDirty`·`saveNow`를 거치지 않고 Character 문서도 바꾸지 않는다([`growth-personal-commands.md`](growth-personal-commands.md) §메모) | 풀린 뒤에는 손실 없음 |

이 엔진은 **메커니즘만** 제공한다. 게임플레이 호출처(레벨업, 거래, 로그아웃에서 `markDirty`/`saveNow`를 부르는 곳)는 후속 에픽의 범위다. 각 컴포넌트는 테스트에서 따로 실행한다(§제약사항).

## 구조 / 스키마

세이브 엔진은 `packages/server/src/save/`(신규)에, 은행 트랜잭션 서비스는 `packages/server/src/bank/`에 있다. E2-1 repository를 생성자로 주입받아 쓰며, 부팅 시 `index.ts`가 이들을 `SaveEngine` 객체 하나로 조립한다.

```
SaveEngine (부팅 조립, index.ts)
├── DirtyTracker         2단 소유: registry(미착수) + inProgress(write 진행 중), 마킹 순번 seq, peek·peekCollection 조회 seam
├── SaveScheduler        주입 clock, 주기 flush(기본 120s) → tracker checkout → queue enqueue
├── AsyncWriteQueue      bounded, coalescing, seq 기반 낡은 엔트리 대체(superseded), 슬롯 승계, 재시도 분류, DB 단절 동안의 기다림과 포기 시한, 시한 뒤의 쓰기 상한, in-flight evict seam, 종결 통지(onSettled), 비동기 워커
├── dispatch adapter     collection별 write 매핑(characters·bankAccounts→updateById, roomStates→upsert, objects→문서면 upsert·툼스톤이면 deleteIfExists)
├── KeyFence             키 단위 fence(openFence·whenUnfenced) — fence 키는 checkout에서 건너뛰고 큐 seq floor로 옛 엔트리 차단
└── shutdown()           scheduler 정지 → fence 해제 대기(5초까지) → 포기 시한 30초 → 강제 flush → queue drain(수락 대기 소진 포함)

BankTransactionService (bank/, index.ts와 독립 조립)
                        withTransaction 2-문서 입출금: 은행 쪽 CAS + 캐릭터 쪽 공급 값 $set
BankGoldCoordinator (bank/, 프로덕션 인스턴스는 ws/bankDeps.ts)
                        라이브 판정 → openFence → 예약 → 트랜잭션 → 재마킹·release
```

| 파일 | 역할 |
|------|------|
| `save/dirtyTracker.ts` | 변경된 엔티티를 담는 side registry(coalescing, 마킹 순번 `seq`, checkout/ack/discard/peek/peekCollection/evict, `markDirtyRelocating`)와 공용 `dirtyKey` |
| `save/saveScheduler.ts` | 주입받은 clock으로 주기 flush, re-entrancy 방어 |
| `save/asyncWriteQueue.ts` | bounded 비동기 write 큐(재시도 분류, DB 단절 동안의 기다림, 포기 시한, backpressure, evict, `superseded` 종결, 슬롯 승계, 수락 대기 소진 drain) |
| `save/writeLimit.ts` | 포기 시한 뒤의 쓰기 하나를 기다리는 상한(10초). 시도와 타이머 중 먼저 끝나는 것을 기다리고, 손을 놓은 시도의 늦은 결과를 삼킨다 |
| `save/dbOutage.ts` | DB에 닿지 못하는 동안의 쉬는 간격, 깨우기, 멈춤과 재개 로그 |
| `db/isDbUnreachable.ts` | 오류가 DB에 닿지 못한 것인지 판별하는 순수 함수 |
| `save/saveEngine.ts` | 위 셋을 조립하고 `markDirty`·`markDirtyRelocating`·`peekPending`·`peekPendingObjects`·`waitingCount`·`saveNow`·`openFence`·`whenUnfenced`·`start`·`shutdown` 확장 지점(seam)을 제공. `waitingCount`는 큐에 든 저장과 큐의 자리를 기다리는 저장을 더한 수이고, 다음 주기를 기다리는 변경과 지금 쓰는 하나는 세지 않는다 |
| `save/keyFence.ts` | 키 단위 fence 집합(`FenceKey`·`FenceHandle`, 해제 대기자, 열린 키의 목록, `FenceAlreadyOpenError`·`SaveEngineShuttingDownError`) |
| `save/markObjectDirty.ts` | objects 문서(upsert) 마킹의 단일 계약 지점. 스키마 검증 출력(새 스냅샷)을 `markDirty('objects', _id, doc)`로 넘긴다 |
| `save/markObjectDeleted.ts` | objects 툼스톤 마킹의 단일 계약 지점과 라우트 키 `OBJECTS_COLLECTION`. `markDirtyRelocating('objects', id, {_id, deleted: true})`로 넘긴다 |
| `save/logger.ts` | 공용 `SaveLogger` seam(console 금지)과 `NOOP_LOGGER` |
| `bank/bankTransactionService.ts` | 은행 gold 이동 원자적 트랜잭션(은행 쪽 CAS, 캐릭터 쪽은 공급 값 `$set`) |
| `bank/bankGoldCoordinator.ts` | 은행 트랜잭션과 캐릭터 write-behind를 묶는 조정기(라이브 판정·키 fence·예약·재마킹·해제). 은행 명령이 트랜잭션을 호출하는 유일한 경로 |
| `repo/mongoTestDb.testutil.ts` | 통합 테스트 하네스(단일 노드 replica set) |
| `repo/characterSchemas.ts` | `characterPatchSchema`의 단일 출처(의존 0). 영속 경로와 hydrate overlay가 함께 쓴다 |

## 동작

### DirtyTracker

`markDirty(collection, id, snapshot)`는 side registry `Map<"collection:id", {collection, id, snapshot, seq}>`에 최신 스냅샷을 기록한다. 엔트리마다 tracker 안에서 단조 증가하는 **마킹 순번 `seq`**(첫 마킹이 1)를 붙이므로 재마킹된 엔트리는 이전 엔트리보다 큰 `seq`를 갖는다. 큐가 이 값으로 같은 키의 낡은 엔트리를 판별한다(§AsyncWriteQueue). 서로 다른 tracker 인스턴스의 `seq`끼리는 비교 의미가 없다. 같은 키로 다시 호출하면 이전 스냅샷을 덮어써서 **coalescing(last-write-wins)**이 된다. 예를 들어 한 flush 주기 안에 HP가 10번 바뀌어도 upsert는 1회다. 도메인 객체에 `.dirty` 필드를 넣지 않고 외부 레지스트리로 분리해 불변성 규칙(coding-style.md)을 지킨다.

- `checkout(isFenced?)`: registry의 엔트리를 배열로 반환하고, **같은 엔트리를 `inProgress`로 옮긴 뒤** registry에서 뺀다. `isFenced`(`dirtyKey` 형식 키를 받는 술어)가 참인 키는 건너뛰어 registry에 그대로 남긴다(seq 불변). 옮긴 키마다 그 엔트리 seq를 `checkedOutSeq`로 기록하므로 언제나 "registry 엔트리 seq > checkedOutSeq ≥ 큐 경로의 같은 키 엔트리 seq"가 성립한다(키 fence의 floor 기준). 인자가 없으면 registry를 모두 비운다. registry에 대해 파괴적이고 원자적이다(Node 단일 스레드). 그래서 flush가 동시에 겹쳐도 서로 겹치지 않는 집합을 가져간다. 스케줄러와 shutdown이 쓴다.
- `ack(entry)` / `discard(entry)`: write가 끝났음을 알려 `inProgress`에서 소유권을 반납한다. 전자는 write 성공, 후자는 폐기(permanent 실패, 재시도 소진, 어댑터 없음, 시도 중 `evict`된 뒤의 실패, 종료 시한 뒤의 포기, 시한 뒤의 쓰기 상한을 넘긴 것)다.
- `peek(collection, id)`: 아직 영속되지 않은 스냅샷을 비파괴적으로 조회한다. `registry`를 먼저 보고, 없을 때만 `inProgress`를 본다.
- `peekCollection(collection)`: 한 컬렉션의 미영속 엔트리를 **id당 1건씩** 비파괴적으로 조회한다. 같은 id가 registry와 inProgress에 모두 있으면 registry(checkout 뒤 재마킹된 최신)가 이긴다(단건 `peek`와 같은 우선순위). 순서는 계약이 아니다. 재적재 hydrate의 objects 겹치기가 쓴다(§미영속 objects 조회).
- `markDirtyRelocating(collection, id, snapshot)`: `markDirty`와 같되 같은 키가 **registry에 대기 중이면 꼬리로 옮긴다**(registry에서 지운 뒤 다시 마킹). 일반 `markDirty`의 코얼레싱은 최초 삽입 위치를 유지하므로 먼저 대기하던 키는 나중에 마킹한 다른 키보다 먼저 write된다 — 이 메서드는 그 키를 호출 시점 순서로 옮긴다(objects 툼스톤이 같은 flush의 캐릭터 write 뒤에 오게 하는 용도). `inProgress`는 건드리지 않는다. 이미 checkout된 엔트리는 큐가 순서를 정하므로 옮길 수 없고, 지우면 진행 중 write가 끝나기 전 `peek`이 그 스냅샷을 잃기 때문이다(`evict`를 쓰지 않는 이유).
- `evict(collection, id)`: 키 하나를 **두 맵 모두에서** 지운다(없으면 no-op). `saveNow`가 즉시 write 직전에 호출한다.
- `evictInProgress(collection, id)`: inProgress만 지우고 registry는 남긴다. `openFence`가 큐 evict 뒤에 호출한다(보류할 registry 엔트리는 해제 뒤 평소대로 영속).
- `dirtyKey(collection, id)`: `collection:id` 키 포맷의 단일 출처(export)다. `AsyncWriteQueue`도 같은 함수를 쓴다. 두 키가 어긋나면 `saveNow`의 2계층 evict가 절반만 동작한다.
- 스냅샷 타입은 컬렉션마다 문서 형태가 달라 `unknown`으로 받고, **참조 그대로 보관**한다(복제하지 않음). 호출 계약: 라이브 도메인 객체 참조가 아니라 **그 시점의 스냅샷**을 넘긴다(라이브 참조를 넘기면 coalescing이 의미가 없어진다).

#### 스냅샷 수명 계약 (2단 소유, #124)

**키별 최신 미영속 스냅샷은 `markDirty`부터 그 스냅샷의 write가 성공(`ack`)하거나 폐기(`discard`)될 때까지 `registry`·`inProgress` 중 정확히 한 곳에 있다.** 예외는 명시적 evict다 — `saveNow`와 `openFence`는 큐 pending을 통지 없이 취소하고 inProgress를 지운다(`openFence`는 registry를 남기므로 그 키의 더 새로운 마킹은 보류됐다가 해제 뒤 영속된다). 재접속 hydrate의 pending overlay는 이 연속성에 기대어 동작한다([live-world-foundation.md](live-world-foundation.md) §진입).

이전의 파괴적 `drain()`은 스냅샷을 내보내자마자 tracker에서 지웠다. 그 결과 아래 세 구간에서 스냅샷이 **어느 조회 위치에도 없었다**. 조회 지점을 늘려 구간마다 막는 방식으로는 네 번째 빈틈이 없다는 것을 증명할 수 없다. 그래서 소유자를 하나로 만드는 쪽을 택했다.

| 구간 | 이전(drain) | 현재(checkout) |
|---|---|---|
| `markDirty` 이후 | `registry` ✅ | `registry` ✅ |
| 반출 이후 ~ `enqueue` 수락 전 | 없음 ❌ (스케줄러 지역 배열) | `inProgress` ✅ |
| `enqueue` 수락 후 대기 | 큐 `pending`(접근자 없음) ❌ | `inProgress` ✅ |
| write 진행 중 | 없음 ❌ (`pending.delete` 후 in-flight) | `inProgress` ✅ |
| write 성공 이후 | DB ✅ | DB ✅ (`ack`로 반납) |

- **`ack`·`discard`는 키가 아니라 entry를 받는다.** 키와 엔트리가 어긋난 채로 호출하면 참조 동일성 검사에서 조용히 no-op이 되어, 반납이 빠져도 아무도 모른다. entry에서 키를 끌어내면 그런 조합 자체를 만들 수 없다.
- **반납은 참조 동일성으로 판정한다.** 키 K가 S1으로 in-flight인 동안 K가 S2로 다시 mark되고, 다음 `checkout`이 S2를 옮겼다고 하자. 그러면 늦게 도착한 S1의 종결 통지는 no-op이 되고, 아직 write되지 않은 S2는 그대로 남는다.
- **세대별로 보관하지 않는다.** 불변식의 대상은 "모든 스냅샷"이 아니라 **키별 최신**이다. S1이 S2로 대체되면 S1의 수명은 그때 끝난다. 어차피 coalescing으로 버려질 값이고, `peek`이 `registry`를 먼저 보므로 조회 결과는 항상 S2다. S1의 write가 늦게 반영돼 DB에 옛 값이 들어가도 뒤이은 S2 write가 바로잡는다.
- **`size`와 `inProgressSize`를 더해도 미영속 키 수가 되지 않는다.** checkout 후 다시 mark된 키는 두 맵에 동시에 있어 두 번 세어지기 때문이다. 키 단위 판정은 `peek`으로 한다.
- `inProgress` 크기는 큐 capacity가 아니라 **flush 시점의 dirty 키 수**로 정해진다. 활성 캐릭터, 방, 계좌 수가 자연스러운 상한이 된다(키당 1건).

#### `characters` 전체 문서 스냅샷 계약

**`characters` 컬렉션의 모든 `markDirty` 호출은 전체 문서 스냅샷을 넘긴다.** LWW는 병합이 아니라 **교체**다. 그래서 호출처마다 서로 다른 부분 스냅샷을 넣으면 나중 mark가 앞선 mark의 필드를 통째로 밀어낸다. 예를 들어 연마로 오른 레벨·경험치·차감된 gold가 뒤이은 `{currentRoom}` mark 하나 때문에 flush 주기(기본 120초) 동안 모두 사라진다. 모든 호출처가 같은 전체 문서 형태를 넣으면 coalescing을 해도 잃는 것이 없다.

이 계약은 관례가 아니라 **구조로 강제한다**. `markCharacterDirty(id: string, character: Character)`(`world/markCharacterDirty.ts`)가 유일한 라이브 진입점이다. `{currentRoom: …}` 같은 부분 리터럴은 `Character`가 아니므로 컴파일 단계에서 거부된다. 현재 이 헬퍼를 쓰는 라이브 경로는 세 곳(move 핸들러, 세션 lifecycle 어댑터, `TrainDeps`)이다.

- **강제 범위(과대 주장 금지)**: 아래 단계의 원시 seam `SaveEngine.markDirty(collection, id, snapshot: unknown)`은 여전히 열려 있다. `progression/regen.ts`가 이것을 직접 쓰지만 라이브 호출부가 0건이라 동작하지 않는다(dormant). 따라서 계약은 "이 헬퍼를 거치는 코드"에서만 타입으로 강제된다. `characters` 쓰기를 추가할 때는 이 헬퍼를 거친다.
- **복사 깊이**: 스냅샷은 참조 그대로 보관되므로, 별칭이 남아 있으면 flush가 mark 시점이 아니라 소비 시점의 상태를 쓴다. 스냅샷은 flush 주기가 아니라 **변이할 때마다**(이동, 연마, 세션 종료 때 각 1회) 만들어지므로 재귀 복제는 비용이 너무 크다. 그래서 **변이 가능한 컨테이너까지만** 참조를 끊는다.
  - top-level 얕은 spread
  - 배열 필드 `stats`·`spells`·`realm`(원소가 number라 1단으로 충분)
  - 객체 필드 `buffs`·`statusEffects`는 컨테이너와 **각 엔트리 객체까지** 복사한다. 엔트리가 만료 타이머라 in-place로 갱신될 수 있기 때문이다.
  - 자기 강화 기술 객체 필드 `selfBuffs`(기술 → `{ until, readyAt }`)는 컨테이너와 **각 엔트리 객체까지** 복사한다(2단 스냅샷 복사). `upDmg`의 1단 복사보다 한 단 깊다 — 엔트리가 만료 타이머라 정리 루틴이 갱신할 수 있기 때문이다. 키가 없으면 스냅샷에도 키가 없고, 엔트리 값이 `undefined`인 키는 만들지 않으며, `until: null` 엔트리는 그대로 실어 꺼짐을 저장한다([class-skills.md](class-skills.md)).
  - 줄임말 배열 필드 `aliases`(`{ name, body }[]`)는 값이 있으면 배열과 **각 엔트리 객체까지** 새 참조로 복사한다(2단 스냅샷 복사). 핸들러는 늘 새 배열로 바꾸지만 복사 계약은 쓰기 방식과 무관하게 지킨다. 키가 없으면 스냅샷에도 키가 없다([command-aliases.md](command-aliases.md)).
  - 성격 플래그 객체 필드 `hidden`·`wimpy`·`family`는 값이 `!= null`이면 `{ ...value }` 새 참조로 복사한다. `null`(꺼짐)은 rest spread가 그대로 실어 끄기를 저장한다. boolean `dmInvisible`·`chaos`는 원시값이라 별도 복사가 없다([character-flags.md](character-flags.md)).
  - `deletedAt`(Date)은 참조 그대로 둔다(라이브가 in-place로 바꾸지 않는다).

  `statusEffects`는 효과마다 값 형태가 다르다(poison/disease에는 `interval`이 있고, blind/silence/fear에는 없다). 그래서 인덱스로 순회하면 타입이 좁혀지지 않으므로 **키별 복사기 목록**(`STATUS_EFFECT_COPIERS`)으로 나눈다. 이 리터럴은 `satisfies Record<StatusEffectName, …>`로 **빠짐없이 다뤘는지 컴파일 단계에서 강제**한다. 스키마에 효과가 추가되면 여기서 누락 프로퍼티 에러가 나므로, 스냅샷에서 조용히 빠지는 일(=stale write)이 다시 생기지 않는다. `silence`·`fear`를 추가할 때 이 강제가 실제로 누락을 잡았다([character-flags.md](character-flags.md)).
- **`lastSeenTick`은 스냅샷 시점이 담당한다**: `createMarkCharacterDirty(markDirty, now)`가 반환한 함수는 `now`가 주입되면 스냅샷마다 `snapshot.lastSeenTick = now()`를 싣는다. 값은 갓 만든 스냅샷에만 대입하고 라이브 캐릭터는 바꾸지 않으며, 라이브 값을 기준으로 쓰지 않는다. 그래서 저장되는 `(until들, lastSeenTick)`(`upDmg`·`selfBuffs` 엔트리의 `until`·`readyAt` 포함)은 항상 같은 스냅샷에서 나온 짝이고, 다음 hydrate가 계산하는 오프라인 구간이 스냅샷 시각 기준으로 정확하다. `now`를 주입하지 않으면(`now` 없는 팩토리) 라이브 값을 그대로 싣는다. 운영 연결(`ws/liveWorldWiring.ts`)은 묶음의 단일 `now`(월드 틱)를 넘기며 별도 시계를 만들지 않는다. 이 짝을 읽는 보정은 [live-world-foundation.md](live-world-foundation.md) §오프라인 타이머 보정이 담당한다.
  - 셋째 인자 `wallNowMs`를 주입하면 같은 규칙으로 `snapshot.lastSeenAtMs`(벽시계 epoch ms)도 싣는다. 운영 연결은 `systemWallClockMs`를 넘긴다. 표시 전용이라 타이머 보정은 읽지 않는다([user-finger.md](user-finger.md)).
  - 누적 접속 시간 `playedSeconds`는 스냅샷 스탬프가 아니다. 라이브 캐릭터에 20초마다 누적하고 세션 종료에서 정산한다([play-time-age.md](play-time-age.md)).
- **`status`는 싣지 않는다**: 스냅샷 형태는 `Omit<Character, 'status'>`다. `status`는 soft-delete 경로(`characterRepository.softDelete`)만 쓰는 권한 필드다. 라이브 스냅샷이 이 필드를 실으면 스키마 default `'active'`가 LWW로 **삭제된 캐릭터를 되살린다**. 즉 형제 세션이 삭제한 캐릭터를 뒤이은 이동·종료 flush가 `$set {status:'active'}`로 복구하고, 그 캐릭터가 `findByAccount`의 `status:{$ne:'deleted'}` 필터를 다시 통과한다. 이 계약이 막으려는 write-loss와 정확히 반대 방향의 문제라서 이 키를 뺀다. `characterRepository`의 `status.removeDefault()` 방어와 같은 목적이다. 짝인 `deletedAt`은 빼지 않는다. 라이브 객체에 없으면 키가 `$set`에 실리지 않아 저장된 값이 보존되므로 되돌릴 수 없기 때문이다. 제외 규칙의 대상은 "라이브가 소유하지 않으면서, **실리면 권한 경로의 write를 되돌리는** 필드"이며, 현재 해당하는 것은 `status` 하나다.
- **optional 키 형태 보존**: 스냅샷은 `updateById` patch로 `$set`에 실린다. 그래서 원본에 없는 키를 `undefined`로 만들면 문서 형태가 바뀐다. `buffs`·`statusEffects`는 값이 있을 때만 대입하고, 엔트리 값이 `undefined`인 키도 만들지 않는다. `hidden`·`wimpy`·`family`도 같아서 원본에 키가 없으면 스냅샷에도 키가 없고, `null`이면 `null`을, 객체면 새 참조를 싣는다. 끄기 값 `null`/`false`를 지우지 않고 싣는 것은 `$set`만 쓰는 flush가 꺼짐을 저장하는 유일한 경로이기 때문이다.
- **함께 실리는 필드 주의**: 부분 스냅샷과 달리 `schemaVersion`도 flush마다 `$set`된다. 라이브 캐릭터는 load할 때 backfill로 최신 버전이 돼 있다. 따라서 첫 flush가 구버전으로 저장된 문서를 영구히 최신 버전으로 올린다(migration-on-save).

`SaveEngine`은 이미 전체 문서 스냅샷을 전제로 한다. `stripImmutableId`가 `_id`를 벗겨 `$set` immutable-`_id` 에러를 막는다. `roomStates`는 원래 전체 스냅샷 계약이라 영향이 없다.

### SaveScheduler

주입된 `SchedulerClock`(`setInterval`/`clearInterval` seam)으로 주기 flush를 실행한다(기본 `DEFAULT_INTERVAL_MS`=120초). `SchedulerClock`·`IntervalHandle`·`defaultClock`의 정의는 `util/clock.ts`가 단일 출처이고, saveScheduler는 이를 import한다(heartbeat, WorldClock과 같은 seam을 공유). 테스트는 이 clock seam에 FakeClock을 주입해 tick을 수동으로 실행한다.

- `flush()`: `DirtyTracker.checkout()`(주입 구조 계약 `DirtyCheckoutSource`)으로 이미 coalesce된 배열을 얻는다. 그리고 각 항목을 AsyncWriteQueue에 **동기 burst**로 enqueue한다. 각 enqueue 사이에 await로 양보하지 않고 `Promise.all`로 완료를 기다린다. 큐의 "coalescing은 동기 burst에서만 성립한다"는 계약을 지키기 위해서다. 빈 배치는 no-op이다.
- `start()`/`stop()`: interval을 걸고 해제한다. 이미 실행 중이면 다시 걸지 않는다.
- **re-entrancy**: `flushing` 플래그가 interval(`onTick`) 경로에서 flush가 겹치는 것을 막는다. 직접 `flush()`를 호출하는 경우(shutdown이 사용)는 플래그를 확인하거나 설정하지 않고 항상 허용한다. 정합성은 `checkout()`이 registry에 대해 원자적·파괴적으로 동작한다는 점이 보장한다(동시 flush는 서로 겹치지 않는 집합을 가져간다).
- `onTick`은 flush rejection을 catch해 logger로 기록한다. logger 자체가 throw해도 `.catch(() => {})`가 백그라운드 tick의 unhandled rejection을 막는다(오래 떠 있는 서버 보호).

### AsyncWriteQueue

bounded 큐와 비동기 워커가 Mongo write를 게임 틱과 분리해 처리한다. 기본값은 `DEFAULT_CAPACITY`=1024, `MAX_RETRIES`=3, base backoff 50ms다.

- **coalescing**: pending을 `Map<"collection:id", DirtyEntry>`로 관리해 같은 키가 다시 enqueue되면 최신 값 하나로 합친다(크기 증가 억제, FIFO 보존). 워커 시작을 microtask로 미뤄 동기 burst가 pending에 먼저 쌓이게 한다.
- **capacity backpressure(pending 기준)**: coalescing 후에도 pending이 capacity 이상이고 새 키라면 `enqueue`가 공간이 생길 때까지 await(block)한다. 워커가 항목을 in-flight로 가져갈 때(take) 슬롯 1개를 비우고, 빈자리가 있으면 대기자 하나를 깨운다.
- **같은 키의 최신 스냅샷 보존: `seq`와 `superseded` 종결(#222 D17)**: `SaveScheduler.flush`는 enqueue 수락을 기다리지 않고 동기로 발사하고, 큐는 backpressure 대기에서 깨어난 뒤 같은 키를 덮어쓸 수 있었다. 그래서 수락이 늦은 **이전** 스냅샷이 그 사이 수락된 더 최신 스냅샷을 덮고, 최신 엔트리는 완료 통지를 받지 못해 tracker `inProgress`에 남았다(툼스톤이 이전 upsert에 덮여 삭제한 아이템이 되살아나는 결과로 드러났다. 캐릭터 키에도 있던 결함이다). 지금은 다음과 같다.
  - 큐는 키마다 **지금까지 수락한 최대 `seq`**를 기록한다. 수락 시점(대기에서 깨어난 뒤 포함)에 자기 `seq`가 그 키의 기록보다 작으면 pending에 넣지 않고 `onSettled(entry, 'superseded')`로 종결한다. 대기 진입 시 이미 낡은 엔트리면 슬롯을 기다리지 않고 바로 빠져나온다. 잠든 동안 낡은 엔트리가 되면 낡음을 깨어날 때만 다시 확인하므로, 다음 깨어남에서 빠져나온다(진입 시 또는 다음 깨어남에서).
  - tracker는 `superseded`를 `discard`와 같은 반납으로 처리한다. 참조가 다르면 기존 규칙대로 no-op이라 **최신 엔트리의 `inProgress`는 남는다**(최신 엔트리의 소유권은 자기 write 종결까지 유지된다).
  - 키별 기록은 그 키에 pending·in-flight·수락 대기 작업이 하나도 없을 때 지운다(키별 활동 카운터로 판정). 대기 중인 이전 엔트리가 있는 동안에는 지우지 않으므로, 최신 엔트리가 먼저 써진 뒤 깨어난 이전 엔트리도 버려진다.
  - 결과: 같은 키의 최종 영속 상태는 항상 가장 높은 `seq`(마지막 마킹)다. 이 결론은 그 쓰기가 성공한 경우에 적용되며, 재시도 소진 등 기존 폐기 계약은 그대로다. **다른 키 사이의 시도 순서(D16)는 바뀌지 않는다.**
- **슬롯 승계**: 대기에서 깨어난 작업이 수락하지 않고 끝나면(`superseded`) 자기가 받은 깨움을 소비하지 않은 것으로 보고 **다음 대기자를 깨운다**. 그래서 빈 슬롯이 남아 있는 동안 대기자가 잠든 채로 남지 않는다(승계가 없으면 남은 대기자를 깨울 경로가 없다). 깨어났지만 다른 수락이 슬롯을 먼저 채워 다시 잠드는 경우는 기존처럼 대기열에 다시 들어간다.
- **재시도 분류**:
  - `DocumentNotFoundError`(matched=0)와 `ZodError`(스키마 위반)는 permanent다. 재시도해도 성공할 수 없으므로 재시도 없이 logger에 기록하고 폐기한다.
  - DB에 닿지 못한 실패(`isDbUnreachable`: 서버 선택 실패, 네트워크 오류, `RetryableWriteError` 라벨)는 횟수를 세지 않고 DB가 돌아올 때까지 기다린다(아래 항목).
  - 그 외(DB에 닿았는데 난 일시 실패)는 transient다. `MAX_RETRIES`회까지 지수 backoff로 재시도하고, 성공하지 못하면 폐기하고 기록한다.
  - 워커는 어떤 경로에서도 throw하지 않으므로 job 하나가 실패해도 루프가 죽지 않는다(per-job try/catch와 주입 sleep seam).
- **DB 단절 동안의 기다림(#209)**: DB에 닿지 못한 엔트리는 버리지 않고 pending **맨 앞**에 돌려놓은 뒤 쉬었다가 맨 앞부터 다시 시도한다. 서버가 살아 있는 동안 상한은 없다.
  - **간격**: 1초에서 두 배씩 늘어 최대 10초다. 쓰기가 성공하거나 DB가 답한 오류(`DocumentNotFoundError`, 위 판별에 들지 않는 `MongoServerError`)가 나면 기다림이 끝난 것으로 보고 처음으로 되돌린다. 쉬는 동안 다른 키를 먼저 시도하지 않으므로 키 사이의 시도 순서가 유지된다.
  - **같은 키의 더 새 엔트리**: 시도하는 동안 pending에 들어와 있었으면 맨 앞 자리에 더 새 것을 두고 옛 것은 통지 없이 밀려난다(coalescing과 같다).
  - **돌려놓지 않는 경우**: 시도하는 동안 그 키가 `evict`됐으면 `discarded`, `seq`가 floor 이하이면 `superseded`로 끝낸다. 둘 다면 `superseded`다. 돌려놓으면 `saveNow`나 은행 트랜잭션이 쓴 값을 낡은 값이 덮는다.
  - **들고 있는 양**: 돌려놓는 순간 대기자 하나가 이미 들어와 있을 수 있어 pending은 `capacity + 1`까지 된다. 그때는 하나를 꺼내도 빈자리가 없으므로 대기자를 깨우지 않는다.
  - **통지**: 돌려놓은 엔트리는 끝나지 않았으므로 통지하지 않는다. tracker의 `inProgress`에 남아 재접속한 사람이 `peekPending`으로 그 내용을 본다.
  - **로그**: 기다림이 시작될 때 error 한 번, 이어지는 동안 60초 이상 지날 때마다 다음 실패에서 error 한 번, 끝날 때 info 한 번을 남긴다. 포기할 때는 엔트리마다 error 한 줄(`collection`, `id`)을 남긴다. 스냅샷은 넣지 않는다.
- **포기 시한(`startGiveUpDeadline`)**: 서버를 끌 때만 건다. 시한이 지난 뒤 끝난 시도가 DB에 닿지 못했으면 그 엔트리와 pending, 수락 대기 중인 것을 더 시도하지 않고 모두 `discarded`로 끝낸다. 쉬는 중에 시한이 지나면 곧바로 깨어 맨 앞을 한 번만 더 시도하므로, 쉬는 동안 DB가 돌아왔으면 모두 쓴다. DB에 닿는 동안은 시한이 지나도 쓰기가 저마다 아래 상한 안에 끝나면 끝까지 쓴다. 시한은 `drain()`이 끝날 때 지워진다.
- **시한 뒤의 쓰기 상한(`WriteLimit`, 10초)**: 포기 시한이 지난 뒤에만 쓰기 하나를 10초까지 기다린다. 시한이 지나는 순간 쓰고 있던 엔트리는 그때부터, 그 뒤에 꺼낸 엔트리는 꺼낸 때부터 재고, 재시도와 그 사이의 쉬기를 모두 더한다. 넘으면 그 엔트리를 `discarded`로 끝내고 pending과 수락 대기 중인 것도 버린다. 그 엔트리의 로그는 저장됐는지 알 수 없다고 적는다. 손을 놓은 시도가 나중에 끝나도 통지, 로그, 재시도, 단절 판정에 닿지 않는다. 시한 전에는 쓰기에 상한이 없다.
- **collection dispatch**: `Object.hasOwn` 가드로 어댑터를 찾는다(prototype 키를 어댑터로 착각하는 것을 막음). 어댑터가 없는 collection은 폐기하고 기록한다.
- **`evict(collection, id)`**: 지정한 키를 write 경로에서 뺀다. pending에 있으면 지우고, 빈자리가 있으면 capacity 대기자 하나를 깨운다(그대로 두면 deadlock이 생길 수 있다). 이미 in-flight면 그 write가 끝날 때까지 await한다. 시한 뒤의 쓰기 상한을 넘긴 시도만 예외라, 끝나지 않았어도 풀린다. DB를 기다리며 쉬는 동안에는 in-flight가 없으므로 pending 취소로 곧바로 끝나고, 길어야 시도 한 번(보통 서버 선택 5초)만 기다린다. `SaveEngine.saveNow`가 즉시 write 직전에, `SaveEngine.openFence`가 fence 등록 직후 호출한다. 그래서 큐에 남은 stale write가 최신 저장을 덮어쓰는 일을 pending과 in-flight 양쪽에서 막는다.
- **종결 통지(`onSettled`)**: **워커가 dispatch한** job은 성공(`acked`)이든 폐기(`discarded`)든 끝나면 정확히 1회 통지된다. DB에 닿지 못해 pending으로 돌아온 job은 아직 끝난 것이 아니다. 수락 시점에 더 높은 `seq`에 밀려 pending에 들어가지 못한 job은 write 없이 `superseded`로 1회 통지된다(위 항목). "write가 언제 끝났는가"는 큐만 알기 때문에, 이 통지가 없으면 tracker의 스냅샷 수명 계약이 성립하지 않는다. `SaveEngine`이 이 seam을 `tracker.ack`/`discard`에 연결한다.
  - 결과를 확정하지 못한 경로(주입한 `logger`·`sleep`이 throw)는 보수적으로 `discarded`로 처리한다. 성공을 확인하지 못했는데 `acked`로 통지하면, 아직 영속되지 않은 스냅샷이 소유자에게서 사라지기 때문이다.
  - 포기 시한으로 버린 job은 dispatch 여부와 상관없이 `discarded`로 1회 통지된다(낡은 수락 대기 엔트리는 `superseded`).
  - pending에서 사라지는 두 경로는 통지가 **없다**(의도한 설계). DB에 닿지 못해 pending으로 돌아온 job도 같다. 하나는 `evict`가 pending에서 취소한 job이다. 호출자가 `tracker.evict`를 먼저 부르므로 소비자 상태는 이미 정리돼 있다. 다른 하나는 같은 키의 더 새 엔트리에 밀려난 이전 스냅샷이다(coalescing, 또는 돌려놓을 때). 다음 `checkout`이 그 키를 새 엔트리로 덮으므로 참조 동일성 규칙상 문제가 없다. 따라서 통지 수를 세어 끝나지 않은 job을 추적하는 refcount 용도로는 쓸 수 없다.
  - 통지 처리기가 throw하면 워커 루프를 지키기 위해 삼키지만, **logger에는 남긴다**(흔적 없이 버리지 않음). 통지가 실패한 엔트리는 반납되지 않고 `inProgress`에 남는다. 이것은 안전한 실패다. 남은 스냅샷이 방금 write된 값과 같아 hydrate 결과가 DB와 일치하고, 같은 키의 다음 `checkout`이 덮어쓰면서 해소되기 때문이다.
- `drain()`: pending, in-flight, 활성 워커에 더해 **수락 대기 중인 enqueue가 0이 될 때까지** await한다(shutdown이 사용). 수락 대기 수는 대기열(waiters) 길이가 아니라 **별도 카운터**(`awaitingAcceptanceCount`)로 센다 — 깨우기 신호를 받고 아직 실행되지 않은 enqueue는 대기열에서 이미 빠졌지만 수락 전이라, 대기열 길이로 판정하면 그 창을 빈 큐로 오판해 반환하고 종료 뒤에 수락된 write가 유실된다. 워커가 놀고 슬롯이 비었는데 잠든 대기자가 남아 있으면 하나를 깨워 무한 대기를 막는다(방어 — 정상 경로에서는 take·evict·슬롯 승계가 이미 깨운다). 새 enqueue 발사가 멈춘 상태(종료)를 전제한다. DB에 닿지 못하거나 DB가 답하지 않으면 포기 시한이 걸려 있어야 끝난다.

### 이벤트 즉시 저장 (SaveEngine.saveNow)

`saveNow(collection, id, snapshot, reason)`는 주기 버퍼를 거치지 않고 바로 repository write를 하고 **await**한다(fire-and-forget 금지: 반환 시점에 문서가 실제로 갱신돼 있다). 레벨업이나 로그아웃처럼 다시 만들 수 없는 중요한 이벤트에 쓴다.

- **id 가드**: `id`가 비어 있지 않은 문자열인지 검증한다(`assertSaveId`). id가 Mongo `_id` 필터에 들어가므로, 객체가 들어와 연산자가 주입되는 것(`{$ne:...}`)을 진입점에서 막는다.
- **evict-before-write(2계층)**: write 직전에 두 evict를 모두 수행한다.
  - `DirtyTracker.evict`: 아직 flush되지 않은 stale mark를 registry와 inProgress 양쪽에서 지운다.
  - `AsyncWriteQueue.evict`: 이미 flush돼 pending/in-flight 상태인 stale write를 취소하거나 끝나기를 기다린다.

  이 두 계층의 evict로, stale 스냅샷이 즉시 저장을 나중에 덮어쓰는 write-loss를 막는다.
- ⚠ **막지 못하는 세 번째 상태**: `SaveScheduler.flush()`가 `checkout()`한 뒤 `enqueue`에서 capacity backpressure로 막혀 있는 동안의 엔트리가 문제다. 이 엔트리는 tracker의 `inProgress`에는 있지만 큐의 `pending`에는 아직 없어서 **어느 evict에도 보이지 않는다**. 막힘이 풀리면 stale 엔트리가 늦게 enqueue되어 `saveNow`의 최신 write를 덮을 수 있다. `saveNow`의 프로덕션 호출자가 0건이라 지금은 이 문제가 드러나는 경로가 없고, 현상은 `asyncWriteQueue.ts`·`saveEngine.ts` 주석에 적어 두었다. 첫 호출자를 붙이는 토픽이 구조적으로 해결한다. 방법은 스케줄러가 checkout은 끝났지만 enqueue가 수락되지 않은 집합을 노출하거나, flush가 evict를 인식하게 만드는 것이다.
- **fail-loud**: write가 실패하면 다시 markDirty하지 않고 rethrow하며, `reason`을 실패 로그에 담는다. 알 수 없는 collection은 `hasOwn` 가드로 걸러 logger에 기록하고 no-op으로 끝낸다.

### 미영속 스냅샷 조회 (SaveEngine.peekPending)

`peekPending(collection, id): unknown`은 아직 영속되지 않은 스냅샷을 **비파괴적으로** 돌려준다(#124). 재접속 hydrate는 이 함수 하나만 거치며, 판정은 `tracker.peek` 한 곳에서 한다. 미착수(`registry`)든 write 진행 중(`inProgress`)이든 같은 값이 나온다.

- **`undefined`의 의미**: "그 키의 미영속 스냅샷이 없다"는 뜻이고, 수명 계약에 따라 **저장소 문서가 최신**이라는 뜻이다. 조회하는 쪽은 DB에서 읽은 값을 그대로 쓰면 된다. 다만 `discard`로 폐기된 스냅샷도 여기에 해당하므로(§제약사항의 write 영구 실패), 이 등식은 보장 범위 안에서만 성립한다.
- **정규화는 seam이 담당한다**: 반환하기 전에 영속 경로와 **같은 비공개 `stripImmutableId`**를 적용한다. 그래서 반환값이 "flush가 `$set`할 값"과 글자 그대로 같고, 함수를 export할 필요도 없다(둘 다 `saveEngine.ts` 안에 있다).
- **이 등식은 patch 컬렉션에만 해당한다**: 영속 경로에서 같은 정규화를 거치는 것은 `characters`·`bankAccounts`뿐이다. `roomStates`는 어댑터가 스냅샷을 벗기지 않고 통째로 upsert하고, `objects`는 `_id`를 포함한 문서(upsert)나 툼스톤을 그대로 쓴다. 그러므로 이 둘은 반환값을 그대로 쓰면 안 된다. objects의 미영속 스냅샷은 아래 `peekPendingObjects`로 읽는다.
- **반환값은 라이브 참조일 수 있다**: `_id`가 없는 스냅샷은 그대로 돌려준다. 이를 mutate하면 앞으로 영속될 스냅샷이 오염된다. tracker의 "참조 그대로 보관하고 복제하지 않는다" 계약과 짝을 이룬다.
- **반환 타입은 `unknown`이다**: save 계층은 collection을 모르고(agnostic), 소비자가 어차피 자기 스키마로 런타임 검증을 한다. 그래서 검증되지 않은 컴파일 타임 단언을 seam에 붙이지 않는다.
- **`onSettled`는 호출자에게 열지 않는다**: `SaveEngineOptions.queueOptions`는 `Omit<AsyncWriteQueueOptions, 'onSettled'>`다. 엔진이 그 seam으로 tracker 반납을 연결한다. 호출자 값이 들어오면 반납이 실행되지 않아 스냅샷이 `inProgress`에 영원히 남는데, 이 고장은 예외도 로그도 남기지 않는다. 연결 코드를 스프레드 뒤에 둬서 순서로도 한 번 더 막는다.

### 미영속 objects 조회 (SaveEngine.peekPendingObjects, #222 D15)

`peekPendingObjects(): ReadonlyArray<unknown>`은 objects 라우트의 미영속 스냅샷을 **id당 1건씩** 비파괴적으로 돌려준다(재적재 겹치기의 입구). 내부는 `tracker.peekCollection('objects')`다.

- **우선순위**: 단건 `peekPending`과 같다. registry(checkout 뒤 재마킹된 최신)가 inProgress(큐 대기·진행 중)보다 우선한다. 예: 진행 중 upsert + tracker 툼스톤이면 툼스톤 1건, 진행 중 툼스톤 + tracker upsert면 문서 1건이다. 순서는 계약이 아니다.
- **원소**: `_id`를 포함한 문서(upsert 대기) 또는 툼스톤 `{_id, deleted: true}`(삭제 대기)다.
- **반환 타입은 `unknown`의 배열이고 save 계층은 검증하지 않는다**: tracker가 보관한 **라이브 참조**이므로 mutate하면 안 된다. 여기서 검증·throw하면 원시 `markDirty`로 objects 키에 들어온 손상 스냅샷 한 건 때문에 이 조회 전체가 던져 그 캐릭터의 재진입(hydrate)이 막힌다. 검증은 소비 지점인 `world/overlayPendingHoldings.ts`(접속과 은행 보관 조회가 함께 쓴다)가 자기 스키마로 한다(아래 §재적재 시 미영속 objects 반영).

### 재적재 시 미영속 objects 반영 (hydrate, #222 D15)

재접속 hydrate(`world/liveCharacterEntry.ts`)는 캐릭터 pending(`peekPending('characters', id)`)을 읽는 **같은 동기 선형화 지점**에서 `peekPendingObjects()`를 읽어, 저장소 인벤(`hydrateInventory` 결과) 위에 `overlayPendingObjects`로 겹친다. 종료 경로가 캐릭터를 마킹한 뒤 엔트리를 해제하므로, flush 전에 재로그인하면 저장소만 읽어서는 저장 대기 중인 줍기가 사라지고 삭제 대기 중인 비법서가 되살아난다. 규칙은 다음과 같다.

- 지금까지 겹친 집합에 없는 id이고 owner가 **다른 주체**인 문서 → 검증하지 않고 건너뛴다(아래)
- pending **툼스톤**의 id → 인벤에서 제외
- pending **문서**의 owner가 이 캐릭터 → 추가 또는 같은 id 교체
- 집합에 있는 id인데 owner가 **다른 주체** → 제외(소유가 옮겨 간 것이다)
- 결과를 `compareInventoryOrder`(이름 → `adjustment` → `_id` 바이트)로 정렬한다(라이브 삽입과 같은 기준이라 겹친 뒤에도 서수가 flush 전후·재접속 전후로 바뀌지 않는다)

규칙은 공용 함수 `world/overlayPendingHoldings.ts`에 있다. `overlayPendingObjects`와 은행의 `overlayPendingBankHoldings`는 읽는 주체와 로그 문구만 정한다.

**남의 대기 문서는 검증하지 않는다.** pending은 서버 전체의 대기 문서라 대부분이 다른 주체의 것이다. 검증하기 전에 원시 값에서 `_id`와 `owner`만 본다. `_id`가 문자열이고 집합에 없으며, `owner.type`과 `owner.id`가 문자열이고 읽는 주체가 아니면 건너뛴다. 검증해도 "집합에 없는 id를 뺀다"가 되어 결과가 같다. 그래서 전체 스키마 검증 횟수는 남의 대기 문서 수를 따라 늘지 않는다. 집합에 있는 id는 owner가 누구든 검증한다.

나머지는 여기서 **툼스톤 스키마를 먼저, 그다음 `objectSchema`로** 직접 검증한다. 둘 다 아니면 `logger.error` 1건을 남기고 **그 건만 건너뛴다**. 로그가 남는 것은 읽는 주체의 손상 문서, 집합에 있는 id의 손상 문서, `_id`나 owner를 알 수 없는 손상 값이다. 건너뛴 남의 손상 문서는 여기서 로그를 남기지 않고, 그 주인이 읽을 때와 저장할 때 남는다(스키마에 없는 종류의 주인이면 저장할 때만). hydrate는 던지지 않는다(손상 스냅샷 하나 때문에 진입 전체가 막히는 것보다 그 한 건을 저장소 값으로 두는 편이 낫고, 캐릭터 overlay와 같은 판단이다). 입력을 변경하지 않으며 겹친 문서는 `safeParse`가 새로 만든 값이라 앞으로 영속될 pending 스냅샷과 참조를 공유하지 않는다. 은행 보관 조회(`findByOwner({type:'bank'})`)의 pending 반영도 같은 함수가 같은 규칙으로 한다([`bank-items.md`](bank-items.md) §보관 집합 읽기).

### collection dispatch 어댑터

즉시 경로와 주기 경로가 함께 쓰는 dispatch 맵 하나가 collection별 write 방식을 정한다.

- `characters`·`bankAccounts` → `repo.updateById(id, patch)`. patch는 스냅샷에서 불변 `_id`를 벗겨 넘긴다(`stripImmutableId`). 호출자가 전체 문서 스냅샷을 넘겨도 `$set`에 `_id`가 실려 Mongo immutable 에러가 나는 것을 막는다.
- `roomStates` → `WorldRepository.upsert(snapshot)`. upsert가 `snapshot.roomId`로 키를 정하므로 id 인자는 무시한다. 전체 `RoomState`가 필요하므로 `_id`를 벗기지 않는다.
- `objects` → **통합 라우트**(#222 D13). 아이템 문서의 갱신(upsert)과 삭제(툼스톤)가 라우트 키 하나 `objects:<id>`를 공유하고, 스냅샷 형태로 분기한다.
  - 스냅샷이 툼스톤 `{_id, deleted: true}`(`objectTombstoneSchema`)면 `ObjectRepository.deleteIfExists(id)` — **문서가 없어도 성공하는 멱등 삭제**다. 줍고 flush 전에 소비한 아이템처럼 한 번도 영속되지 않은 문서의 삭제도 오류 없이 끝나야 하므로, `IRepository`의 `deleteById`(0건이면 `DocumentNotFoundError`) 대신 이 메서드를 쓴다(`deleteById`는 인터페이스 계약대로 남아 있고 저장 라우트만 쓰지 않는다).
  - 아니면 `ObjectRepository.upsert(doc)`(replaceOne `{_id}`, upsert). 문서 검증은 저장소 upsert의 v2 경계가 담당한다([`persistence.md`](persistence.md)).
  - 이전의 `objectDeletions`(삭제 전용, `deleteById`, 없는 문서는 permanent 실패로 폐기) 라우트는 **없어졌다**. 갱신과 삭제가 서로 다른 키면 코얼레싱이 최초 삽입 위치를 유지하므로 같은 id의 upsert → delete → upsert에서 삭제가 마지막에 쓰이는 식으로 마지막 상태가 보장되지 않았다. 한 키로 합치면 같은 id의 갱신·삭제가 tracker에서 코얼레싱돼 **마지막 마킹이 이긴다**.
  - 마킹 seam은 셋이다. `markObjectDirty(doc)`는 `objectSchema.parse` 출력(중첩 `contains`까지 새로 만든 값)을 스냅샷으로 넘긴다 — 라이브 인벤 객체를 그대로 넘기면 write 시점 상태가 영속되고 같은 키 재마킹이 같은 객체를 별칭하기 때문이다. `markObjectDeleted(id)`는 툼스톤을 `markDirtyRelocating`으로 마킹한다. `markObjectDirtyRelocating(doc)`(아이템 명령 묶음 전용)은 `markObjectDirty`와 같은 검증·새 스냅샷을 `markDirtyRelocating`으로 마킹한다(내용물이 빠지는 컨테이너, 아래 #224 D8). 셋 다 `_id` 형태 가드(비어 있지 않은 문자열)를 먼저 걸지만, 원시 `SaveEngine.markDirty('objects', …)` 직접 호출은 여전히 열려 있다. 캐릭터 쪽에는 꼬리 이동 seam `markCharacterDirtyRelocating`이 있다. 아이템 명령 묶음(`assembleItemCommandDeps`)이 `createMarkCharacterDirty(markDirtyRelocating, now)`로 조립하고, 상점·몬스터 상점 deps가 참조 그대로 받는다(금화가 빠지는 캐릭터, #278).

**아이템 명령의 objects 마킹(#224 D8)**: 버리기·넣기·꺼내기(`모두` 포함)도 같은 통합 라우트를 쓴다. 한 명령 안 호출 순서는 **더하는 쪽 먼저, 지우는 쪽 나중**이다. 중단되면 아이템이 사라지기보다 남는 쪽(복제 위험)을 택한 순서다. seam은 쪽에 따라 고른다.
- **더하는 쪽**(아이템이 새로 생기는 곳) — 꺼내 새로 생긴 문서와 아이템이 들어간 소지·착용 컨테이너는 `markObjectDirty`(upsert, 일반 `markDirty`), 금화·경험치 보상은 `markCharacterDirty`(임무 완료 보상은 예외로 꼬리 이동이다, #396). 상점 팔아·제물의 금화 가산도 더하는 쪽이라 일반 `markCharacterDirty`다.
- **빠지는 쪽**(아이템이 없어지는 곳) — 소지품에서 빠지는 문서는 `markObjectDeleted`(툼스톤), 내용물이 빠지는 소지·착용 컨테이너는 `markObjectDirtyRelocating`(upsert), 상점 사·수리 성공의 금화 차감 캐릭터는 `markCharacterDirtyRelocating`. 셋 다 꼬리 이동 seam(`markDirtyRelocating`)이다.

빠지는 쪽까지 일반 seam이면 순서가 깨진다. 일반 `markDirty`의 코얼레싱은 같은 flush에 이미 대기 중인 키의 **최초 삽입 자리**를 유지하므로, 내용물이 든 바닥 컨테이너를 주워(컨테이너 upsert 대기) 같은 flush 안에 꺼내면 "빈 컨테이너 → 새 문서(금화면 캐릭터)" 순으로 쓰이고 그 사이 중단 시 꺼낸 아이템이 어느 문서에도 없다. 꼬리 이동은 빠지는 쪽을 호출 시점, 곧 같은 명령의 더하는 쪽 뒤로 옮긴다(`ws/itemCommandDeps.ts`, 회귀 테스트 `ws/itemCommandMarkOrder.test.ts`).

**보장 범위** — 아래 D16과 같다. 보장은 **tracker 대기 단계**에 한하고 큐로 넘어간 엔트리의 자리는 옮기지 못한다. 그 안에서도 보장 단위는 **명령 하나**다.
- **명령 하나 안**: 더하는 쪽 write가 빠지는 쪽 write보다 먼저 시도된다. 더하는 쪽·빠지는 쪽 키가 앞 명령에서 이미 대기 중이어도 성립한다(더하는 쪽은 앞자리 유지, 빠지는 쪽은 꼬리로 이동).
- **같은 flush의 여러 명령에 걸친 경우(잔여 위험)**: 키 하나는 registry에서 한 자리만 갖고 같은 키의 중간 상태는 코얼레싱으로 사라진다. 그래서 앞 명령의 순서가 뒤 명령의 마킹으로 깨질 수 있다.
  - 줍기 → 넣기(아이템 X) → 꺼내기(X가 새 `_id` X′로 돌아옴): 시도 순서는 `X 툼스톤 → X′ → 컨테이너`다. 넣기가 남긴 "X가 든 컨테이너" 상태는 꺼내기의 빈 컨테이너로 코얼레싱돼 사라지므로 `X 툼스톤`과 `X′` 사이에 중단되면 X는 어느 문서에도 없다. 꼬리 이동 전(`컨테이너(빈) → X 툼스톤 → X′`)과 위험 창이 같다 — 꼬리 이동이 이 경우를 고치지는 않는다.
  - 넣기(X) → 같은 컨테이너에서 다른 아이템 Y 꺼내기: 컨테이너 키가 넣기의 더하는 쪽이면서 꺼내기의 빠지는 쪽이라 꼬리로 옮겨져 `X 툼스톤 → Y′ → 컨테이너`가 된다. `X 툼스톤` 뒤 중단 시 X가 없다(꼬리 이동 전에는 `컨테이너 → X 툼스톤 → Y′`로 Y가 없다 — 잃는 아이템만 바뀐다).
  - 꺼내기(Y, 컨테이너 A) → 꺼낸 Y′를 컨테이너 B에 넣기: Y′ upsert가 툼스톤으로 코얼레싱돼 `A → B → Y′ 툼스톤`이 되고 `A` 뒤 중단 시 Y가 없다.
  - 상점 팔아(X) → 사(Y): 캐릭터 키가 팔아의 더하는 쪽이면서 사의 빠지는 쪽이라 꼬리로 옮겨져 `X 툼스톤 → Y → 캐릭터`가 된다. `X 툼스톤` 뒤 중단 시 X와 팔아의 금화 가산이 없다(고치기 전에는 `캐릭터 → X 툼스톤 → Y`로 Y가 없다 — 잃는 것만 바뀐다). 회귀 테스트 `ws/handlers/shopMarkOrder.test.ts`가 이 경계를 고정한다.
  - 큐 단계 적체: 캐릭터 키가 앞 flush에서 이미 checkout돼 큐에 남아 있으면 꼬리 이동이 그 자리를 옮기지 못해, 금화가 빠진 캐릭터 write가 같은 명령의 아이템 write보다 먼저 시도될 수 있다. 아래 후속 과제(쓰기 간 의존 순서)에 묶는다.

  위험 창은 "한 저장 주기(기본 120초) 안에 같은 아이템·컨테이너를 두 번 이상 옮기고, 그 flush 도중 해당 write 사이에 중단"이다. DB 단절이 한 주기를 넘으면 여러 flush가 큐에 쌓이므로, 복구된 뒤 그 write들 사이에 중단되는 경우도 든다. 완전히 막으려면 저장 엔진에 쓰기 간 의존 순서(또는 중간 상태를 버리지 않는 마킹)가 필요해 큐·스케줄러 설계가 바뀐다(후속 과제).
- **두 write 사이 중단의 복제 창(수용 위험)**: 명령 하나 안의 순서가 지켜져도 두 write 사이에 프로세스가 죽으면 같은 아이템이 양쪽에 남을 수 있다(꺼낸 새 문서와 옛 내용물 그대로인 컨테이너, 보상을 받은 캐릭터와 지워지지 않은 아이템). 사라지는 쪽보다 덜 해로워 받아들인 D8의 대가이고 원자성·보상 트랜잭션은 없다.

| 명령 | 마킹 순서 |
|------|-----------|
| 버리기 | `markObjectDeleted(아이템)`. 바닥 아이템은 비영속이라 더하는 마킹이 없다. 제물 방은 `markCharacterDirty` → `markObjectDeleted` |
| `냥` 버리기 | `markCharacterDirty`(금화 아이템은 바닥에만 생긴다) |
| 소지·착용 컨테이너에 넣기 | `markObjectDirty(컨테이너)` → `markObjectDeleted(아이템)` |
| 바닥 컨테이너에 넣기·OCNDES 소멸 | `markObjectDeleted(아이템)`(바닥 컨테이너는 비영속, OCNDES 컨테이너는 그대로다) |
| 컨테이너에서 꺼내기 | `markObjectDirty(새 문서)` → (소유 컨테이너면) `markObjectDirtyRelocating(컨테이너)`. 금화는 `markCharacterDirty`가 새 문서 자리다 |
| `모두` 줍기·`모두` 꺼내기 | 새 문서마다 `markObjectDirty`(삽입 순서) → (금화) `markCharacterDirty` → (꺼내기의 소유 컨테이너) `markObjectDirtyRelocating(컨테이너)` 1회. 임무 아이템을 줍는 회차는 아래 #396 행 |
| `모두` 버리기·`모두` 넣기 | `모두` 버리기는 `markObjectDeleted`×N(제물 방은 `markCharacterDirty` 먼저). `모두` 넣기는 (들어간 것이 있으면) `markObjectDirty(컨테이너)` 1회 → `markObjectDeleted`×(넣음+소멸) |
| 착용·무장·쥐기(`모두` 착용 포함) | 착용 상태가 바뀐 문서마다 `markObjectDirty`(`모두` 착용은 소지품 순서) |
| 벗기(`모두` 포함) | 벗은 문서마다 `markObjectDirty`(`모두` 벗기는 슬롯 순서) |
| 무기 떨굼(#554) | 착용이 풀린 무기 문서 `markObjectDirty` 1회. 캐릭터 마킹·툼스톤 없음(소지품의 같은 자리에 남는다, [combat.md](combat.md) §무기 떨굼) |
| 소각(착용·무장) | `markObjectDeleted(아이템)` 1회 |
| 튕김(무장·쥐기) | `markObjectDeleted(아이템)` 1회(아이템은 비영속 바닥으로 간다). 튕김(착용)은 상태가 그대로라 마킹이 없다 |
| 착용 장비 조회 | 마킹 없음 |
| 상점 사·몬스터 상점 구입(#278) | `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`(금화 차감, 꼬리 이동) |
| 대장간 제련·무기만들기(#345) | `markObjectDirty(새 무기 문서)` → `markCharacterDirtyRelocating`(금화 차감, 꼬리 이동). 상점 구입과 같은 `applyBuy` 경로([smithy-forge.md](smithy-forge.md) §마킹 순서) |
| 명명·기억(#346) | `markObjectDirty(바뀐 문서)` 1회. 캐릭터 마킹·툼스톤 없음(제자리 교체, 문서 한 건 write라 중간 상태가 없다, [growth-personal-commands.md](growth-personal-commands.md) §마킹 순서) |
| 상점 팔아 | `markCharacterDirty`(금화 가산) → `markObjectDeleted(물건)` |
| 태워·소각(#343) | `markCharacterDirty`(보상) → `markObjectDeleted`(물건, 내장 내용물 포함 1건) |
| 상점 수리 성공·파손(#278) | 성공은 `markObjectDirty(물건)` → `markCharacterDirtyRelocating`(금화 차감, 꼬리 이동). 파손은 `markObjectDeleted(물건)`만(금화 불변) |
| 줘 — 아이템(#343) | `markObjectDirty(owner 교체 문서)` 1회. 캐릭터 마킹·툼스톤 없음(문서 한 건 write라 중간 상태가 없다, [item-give.md](item-give.md) D7) |
| 줘 — 금화(#343) | 사람: `markCharacterDirty(받는 쪽)` → `markCharacterDirtyRelocating(주는 쪽, 꼬리 이동)`. 몬스터: 주는 쪽 `markCharacterDirtyRelocating`만(몬스터 금화는 비영속). 받는 쪽 은행 fence 보류는 잔여 위험([item-give.md](item-give.md) §마킹 순서) |
| 교환(#343) | `markObjectDirty(보상)` → `markObjectDeleted(내놓은 아이템)`. 보상이 없으면 툼스톤만. 캐릭터 마킹 없음(소지품은 `object.owner`에서 파생). 임무 보상이면(#396) `markObjectDirty(보상)` → `markCharacterDirtyRelocating`(완료 기록, 꼬리 이동) → `markObjectDeleted(내놓은 아이템)`이다([quests.md](quests.md) D5). 같은 flush의 연쇄 교환은 위 보장 범위의 잔여 위험([item-trade.md](item-trade.md) §마킹 순서) |
| 대화 — 주기(#347) | `markObjectDirty(새 문서)` 1회. 캐릭터 마킹·툼스톤 없음(더하는 아이템 한 건뿐이라 중간 상태가 없다, [monster-talk.md](monster-talk.md) §서버 흐름) |
| 대화 — 임무 아이템 주기(#396) | `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`(완료 기록, 꼬리 이동). 캐릭터만 저장된 채 중단되면 아이템을 다시 얻을 수 없어 아이템이 먼저다([quests.md](quests.md) D5) |
| 임무 아이템 줍기 — 단일·`모두`(#396) | `markObjectDirty(새 문서마다)` → `markCharacterDirtyRelocating` 1회(완료 기록과 금화 가산, 꼬리 이동). 임무 금화 하나만 주우면 캐릭터 마킹만 있다([quests.md](quests.md) D5) |
| 플레이어 사망 장비 처리(#226) | `markCharacterDirty`(부활 문서) → 소지품으로 내린 문서마다 `markObjectDirty` → (바닥 투입이 성공했을 때만) 바닥으로 간 문서마다 `markObjectDeleted`. 지우는 쪽이 나중이고, 문서 단위로 격리한다. 투입이 던졌는데 툼스톤을 쓰면 아이템이 바닥에도 저장소에도 없어지므로 건너뛴다(다음 로그인에 소지품으로 돌아온다). 바닥 아이템은 비영속이다 |

**착용 계열 마킹(#201, 입어·벗어·무장·쥐어)** — 아이템이 소지품 안에서 같은 문서의 `equipped`·`slot`만 바꾸므로 더하는 쪽·지우는 쪽 쌍이 없어 위 D8의 순서 제약이 걸리지 않는다. 바뀐 문서마다 `markObjectDirty`(일반 seam, upsert)만 부르고 한 명령이 문서를 옮기지 않는다. 캐릭터 문서는 바뀌지 않아 장비 처리는 `markCharacterDirty`를 부르지 않는다(은신 해제 헬퍼가 같은 명령에서 남기는 캐릭터 마킹은 장비 처리와 별개다). 소각·무장·쥐기 튕김은 소지품에서 문서가 빠지므로 `markObjectDeleted`(툼스톤, 꼬리 이동)다. 저장 전에 문서마다 `objectSchema`·유효 슬롯을 검사해 하나라도 실패하면 마킹 없이 `error{internal}`로 끝난다. 착용 상태(`equipped`·`slot`)는 objects 문서에 영속되고 저장 뒤 새 앱으로 재접속하면 그대로 유지된다. 마킹·순서 기준은 [`items-equipment.md`](items-equipment.md) §착용·벗기·무장·쥐기·장비 명령이다.

버린 아이템의 objects 문서는 툼스톤으로 삭제되고(`markObjectDeleted`의 꼬리 이동이 같은 flush에서 먼저 마킹된 upsert 뒤로 툼스톤을 옮긴다) 다시 주우면 새 `_id`의 문서가 생긴다. **방 바닥과 바닥 컨테이너 내용물은 영속하지 않는다**(#196 D9). 바닥에 버린 아이템·바닥 컨테이너에 넣은 아이템은 서버를 재시작하면 사라지고 `roomStates`에는 아이템이 없다. 바닥 컨테이너에 넣는 순간 아이템의 objects 문서가 삭제되므로 그 뒤에는 어떤 저장 경로에도 남지 않는다.

**두 write의 순서 계약(#120, #222 D16)**: 비법서 연마는 `characters`(주문 학습)와 `objects`(책 소멸의 툼스톤) 두 write를 만든다. 호출부는 `markCharacterDirty`를 **먼저**, `markObjectDeleted`를 **나중에** 호출한다(중단 시 주문을 배웠는데 책이 남는 쪽이 덜 해롭다). `DirtyTracker`가 삽입 순서를 지키고 `AsyncWriteQueue`가 단일 워커 FIFO이므로, 두 키가 같은 flush에서 처음 마킹되고 큐가 포화되지 않을 때 이 호출 순서가 곧 write 시도 순서다. 원자성은 없다.

**툼스톤 꼬리 이동(`markDirtyRelocating`)**: 줍기가 같은 비법서의 upsert를 먼저 마킹해 두면, 일반 `markDirty`의 코얼레싱은 툼스톤이 그 upsert 자리(캐릭터 마킹보다 앞)를 이어받게 한다. `markObjectDeleted`가 `markDirtyRelocating`을 쓰므로 같은 키가 registry에 있으면 evict하고 다시 마킹해 위치가 **호출 시점(캐릭터 마킹 뒤)**으로 옮겨진다. "줍고 같은 flush 주기 안에 학습"하는 흔한 경우가 이것으로 보장 범위에 들어온다. flush의 어댑터 호출 순서는 `character → delete`이고 미영속 upsert는 호출되지 않는다.

**D16 보장 범위** — 보장은 **tracker 대기(registry) 단계**에 한한다. 이미 checkout돼 큐에 들어간 엔트리의 자리는 옮기지 못한다.

| 기존 비법서 upsert의 상태 | 보장 | 잔여 위험 |
|---|---|---|
| 없음(이미 저장된 비법서) | 기존 계약 그대로 | 기존과 같다(큐 포화·캐릭터 키가 앞 flush부터 pending) |
| **tracker 대기(registry)** | evict 후 재마킹 → character → delete (**보장**) | 없음(큐 포화 제외) |
| 큐 대기(pending) | **보장 밖** | 툼스톤이 기존 upsert 자리를 이어받아 캐릭터 write보다 먼저 시도될 수 있다 |
| 큐 수락 대기(awaiting-acceptance)·write 진행 중(in-flight) | **보장 밖** | 위와 같다 |

보장 밖 단계에서 중단되면 비법서가 사라지고 학습 결과가 저장되지 않을 수 있다(알려진 위험). 위험 창은 "줍고 저장 주기(기본 120초) 안에 학습하고, 그 flush 도중 두 write 사이에 중단"이다. DB 단절이 한 주기를 넘은 경우에는 복구된 뒤 두 write 사이에 중단될 때도 든다. 완전한 보장은 저장 엔진에 쓰기 간 의존 순서를 넣어야 해서 큐·스케줄러 설계가 바뀐다. 전역 꼬리 이동은 로그아웃 재마킹에서 캐릭터를 툼스톤 뒤로 보내 오히려 순서를 뒤집는다. **같은 키의 최종 상태는 이와 별개로 `seq` 규칙(§AsyncWriteQueue)이 항상 보장한다** — 보장 밖인 것은 서로 다른 키(`characters` 대 `objects`) 사이의 시도 순서뿐이다.

재시도가 소진돼 한쪽만 영속된 경우에도 **보상 트랜잭션을 만들지 않는다**. 손실 방향이 비대칭이기 때문이다.
- 삭제만 실패한 경우(책은 남고 주문은 학습됨): `setKnown`이 멱등이라 다시 연마해도 결과가 같고, 그 연마가 삭제를 다시 마킹하므로 저절로 맞춰진다.
- `characters`만 실패한 경우(책은 사라지고 주문은 학습 안 됨): 이것이 유일한 실제 손실이다. 그래서 순서를 고정해 이 방향이 드러나는 시간을 줄인다.
- Mongo 장애로 두 write가 함께 막히는 흔한 경우에는 서버가 살아 있는 동안 기다렸다가 둘 다 쓴다. 단절이 한 저장 주기를 넘으면 큐 적체와 같아 키 사이의 순서는 보장하지 않는다. 그 사이 서버가 꺼져 둘 다 버려져도 그 자체로 일관된 상태다.

이 결정을 #43(은행 트랜잭션)과 묶지 않는다. 실패 모델이 다르기 때문이다. 은행은 금전 이중 지불 문제라 스스로 회복할 수단이 없지만, 여기는 재연마의 멱등성이 회복을 제공한다. 여러 컬렉션에 걸친 원자성을 일반적으로 해결해야 할 때(Mongo 트랜잭션 세션 도입)는 #43이 담당한다. 다만 **순서 고정이 막는 것은 두 write 사이에 프로세스가 죽는 경우뿐**이다. `characters` write가 영구 실패해도 큐는 job별로 격리돼 계속 진행하므로 삭제는 그대로 실행된다.

### 은행/금화 트랜잭션 (BankTransactionService)

캐릭터↔은행 gold 이동을 2-문서 원자적 트랜잭션으로 수행한다. 생성자로 `MongoClient`·`Db`를 주입받는다. 입출금은 `session.withTransaction`(Convenient API, 일시적 에러 재시도 내장)으로 감싸 일부만 커밋되는 일을 막는다.

- **입력 가드**: 트랜잭션을 시작하기 전에 `amount`가 양의 정수인지(`assertPositiveIntAmount`), `characterId`·`bankAccountId`가 비어 있지 않은 문자열인지(`assertDocumentId`) 검증한다. 이 서비스는 repo 계층의 Zod 경계를 거치지 않으므로, 돈이 움직이는 진입점에서 id 형태를 직접 강제한다(NoSQL 연산자 주입 차단).
- **공급 함수**: `deposit/withdraw(characterId, bankAccountId, amount, resolveCharacterGold)`의 넷째 인자는 "트랜잭션 뒤 캐릭터 `gold` 최종값"을 돌려준다. 캐릭터 금화의 기준 상태는 라이브라 캐릭터 쪽 잔액 판정은 호출자(`BankGoldCoordinator`)가 라이브에서 한다. 공급 함수는 콜백이 실행될 때마다(재시도 포함) 다시 불리고, 값이 비음수 정수가 아니거나 공급 함수가 throw하면 트랜잭션이 abort된다.
- **입금**: 두 단계로 진행한다. 어느 단계든 실패하면 콜백이 throw하고 트랜잭션이 abort된다.
  1. `bankAccounts.findOneAndUpdate({_id, gold:{$lte: MAX_BANK_GOLD-amt}}, {$inc:{gold:amt}})`. 상한을 넘거나 문서가 없으면 매칭0 → `BankCapExceededError`.
  2. `characters.updateOne({_id}, {$set:{gold: resolveCharacterGold()}})`. 문서가 없으면 매칭0 → `DocumentNotFoundError`.
- **출금**: 은행 차감 `bankAccounts.findOneAndUpdate({_id, gold:{$gte: amt}}, {$inc:{gold:-amt}})`(매칭0 → `InsufficientFundsError`) 뒤 같은 캐릭터 `$set` 단계다. 캐릭터 `gold`에는 상한을 두지 않는다(§제약사항 Open Q).
- **은행 쪽 잔액·상한 가드는 조건부 필터로 하는 원자적 CAS다**: read-modify-write race 없이 은행 잔액이 음수가 되지 않게 하고 3억 상한(불변식 6, `MAX_BANK_GOLD`가 단일 출처)을 지킨다. 두 문서는 함께 커밋되거나 아무것도 커밋되지 않는다.

### 부팅 조립·graceful shutdown (index.ts)

부팅 시 `SaveEngine(characters, bank, world, saveLogger)`를 조립하고 `start()`한다. `saveLogger`는 fastify `app.log.error`와 `app.log.info`에 위임하는 어댑터다(console 금지). `SIGTERM`/`SIGINT` 핸들러는 세션과 소켓을 닫고 직렬 레인의 명령을 최대 5초 기다린 뒤 `saveEngine.shutdown()` → `conn.close()`(3초까지) 순으로 실행하며([`runtime-foundation.md`](runtime-foundation.md)), Promise를 캐시해 두므로 시그널이 중복돼도 결과가 같다(idempotent). `shutdown()`은 다음 순서로 종료 전 유실을 막는다: (0) shutdown 시작 표시(이후 `openFence`는 `SaveEngineShuttingDownError`), (1) scheduler 정지, (2) 열린 키 fence가 모두 해제될 때까지 5초까지 대기(넘으면 열린 키마다 error 한 줄(`collection`, `id`)을 남기고 다음으로 간다. 이어지는 flush는 그 키를 건너뛴다), (3) 큐에 포기 시한 30초(flush도 수락을 기다리므로 그보다 먼저 건다), (4) 남은 dirty 강제 flush, (5) queue drain. drain은 pending·in-flight뿐 아니라 **수락 대기 중인 enqueue**까지 소진하므로, 반환 시점에 큐 pending·enqueue 대기자·tracker `inProgress`가 모두 비어 있다(수락됐다가 영구 실패로 폐기된 항목은 기존 규칙대로 discard된다). 진행 중이던 tick flush가 backpressure로 아직 수락받지 못한 엔트리도 이 소진 대상이다. DB가 답하는 동안 drain 전체에는 시간 제한이 없다. bounded 큐라 언젠가 끝나고, 일부를 잃는 것보다 끝까지 처리하는 것이 우선이기 때문이다. DB에 닿지 못하면 30초까지만 기다리고, 남은 저장을 로그에 남기고 버린다(§AsyncWriteQueue 포기 시한). DB가 답하지 않으면 시한 뒤에 쓰기 하나를 10초까지 기다린 뒤 버린다. 강제 종료(60초)에 걸리면 무엇을 잃었는지도 남지 않기 때문이다.

## 제약사항

- **세이브 호출처는 일부만 연결됐다**: 라이브 이동, 연마, 세션 종료는 `markCharacterDirty`를 거쳐 실제로 dirty를 마킹한다. 나머지(거래, 전투 등 E6의 남은 부분)에서 `markDirty`/`saveNow`를 부르는 일은 각 연결 토픽이 담당한다.
- **은행 명령은 `BankGoldCoordinator`를 통해서만 트랜잭션을 호출한다(#43 해소)**:
  - `BankTransactionService`는 `gold`를 트랜잭션으로 직접 쓰고, `SaveEngine`은 같은 `characters` 문서를 write-behind로 쓴다. 조정기가 두 경로를 키 단위로 조정하므로, 은행 명령은 서비스를 직접 부르지 않고 조정기를 거친다. 조정기의 프로덕션 인스턴스는 `ws/bankDeps.ts`의 `assembleBankDeps`가 만들고, 은행 명령(`item:bank`)은 캐릭터별 직렬 레인(`bank/bankLane.ts`)을 거쳐 조정기를 부른다.
  - **키 fence**: `SaveEngine.openFence([characters:<id>, bankAccounts:<bid>])`가 트랜잭션 동안 두 키의 write-behind write를 막는다. registry에 대기 중인 마킹은 checkout에서 건너뛰어 보류하고(해제 뒤 평소대로 flush), 큐 pending은 취소하고, in-flight는 완료를 기다리고, checkout 뒤 수락 대기 중인 옛 엔트리는 open 시점의 `checkedOutSeq`를 floor로 삼아 `superseded`로 끝낸다. `release()`는 동기·멱등이다. `saveNow`는 같은 키의 fence 해제를, `shutdown`은 모든 fence의 해제를 5초까지 기다린다.
  - **캐릭터 금화는 라이브가 기준이다**: 입금 잔액 판정은 라이브 금화로 하고(DB는 최대 한 저장 주기 늦다), 입금은 fence 등록 직후 라이브 금화를 예약 차감한다. 트랜잭션은 캐릭터 쪽에 공급 함수 값으로 `$set {gold}`만 하고, 은행 쪽은 DB CAS(출금 `$gte amt`, 입금 `$lte MAX_BANK_GOLD−amt`)를 유지한다.
  - **해제 직전 재마킹**: 커밋·abort 반영(입금 커밋 재마킹, 입금 abort 환불, 출금 커밋 크레딧, 출금 abort 라이브 재마킹)과 `release()`를 같은 동기 블록에서 한다. fence 중 세션이 종료돼 라이브가 없으면 기준 문서는 보류 스냅샷이다. 입금 abort 환불과 출금 커밋 크레딧은 그 스냅샷의 `gold`만 바꿔 다시 마킹하고(`rebaseCharacterSnapshotGold`), 입금 커밋은 보류 스냅샷을 그대로 둔다(예약이 이미 반영돼 있다). 보류 스냅샷의 `gold`를 읽지 못했거나 rebase 검증이 실패하면 스냅샷은 그대로 두고 조정기 logger에 error(characterId·방향·amt)를 남긴다. 출금 abort 재마킹은 금화를 바꾸지 않고, `openFence`가 통지 없이 취소한 큐 pending 스냅샷의 내용을 라이브로 다시 저장 경로에 올린다.
  - **재진입 대기**: hydrate는 저장소 조회 선형화 지점 전에 `whenUnfenced('characters', id)`를 기다린다. 그래서 트랜잭션 도중 release 뒤 재진입해도 커밋 결과를 읽는다.
  - **`bankAccounts`는 이 트랜잭션이 유일한 writer다**: write-behind로 마킹하지 않는다.
  - **커밋 결과 불확실 판정**: 조정기는 fence 안에서 트랜잭션 전에 `readBankGold`(majority)로 은행 잔고 `before`를 읽어 둔다. `withTransaction`이 `UnknownTransactionCommitResult` 오류를 던지면 fence를 연 채로 잔고를 최대 3회(50·100·200ms) 다시 읽어, `before ± amt`이면 커밋으로 반영한다. `before`를 읽으면 커밋이 아직 majority에 보이지 않을 수 있어 남은 재조회를 계속하고, 마지막 재조회가 `before`이면 abort로 반영한다(중간 읽기 실패는 건너뛴다). `bankAccounts`의 writer가 이 트랜잭션 하나이고 레인·fence가 같은 계좌의 다른 작업을 막으므로 비교가 결정적이다. `before` 읽기가 실패하면 트랜잭션을 시작하지 않고 abort로 반영한다. 재조회 값이 둘 다 아니거나 마지막 재조회가 실패하면(앞에서 `before`를 읽었더라도) abort로 반영하고 logger에 error(characterId·bankAccountId·방향·amt·before·관측값)를 남기며 `BankCommitUnknownError`를 던진다. abort로 판정된 경우는 원래 드라이버 오류를 다시 던진다. 두 경우 모두 사용자에게는 `error{internal}`이 간다. 판정 동안 그 캐릭터의 write-behind는 보류되고, 상한은 재조회 횟수가 정한다. `saveNow` 일반 경로(fence 밖)의 수락 대기 틈은 호출자가 없어 범위 밖이다.
  - **은행 소유 아이템의 writer**: 은행 소유 아이템(`owner.type='bank'`)은 그 계좌 주인의 은행 명령만 쓰고, 캐릭터별 직렬 레인이 그 명령을 하나씩 실행한다. 보관·인출은 `markObjectDirty`(owner 교체)로 소유를 옮기며 objects 키 fence를 쓰지 않는다. 옛 pending 스냅샷은 키별 LWW 교체와 seq 대체가 밀어낸다([`bank-items.md`](bank-items.md)).
- **재접속 pending revert는 `characters`와 `objects`에서 해결됐다(#124, #222)**: hydrate가 `peekPending('characters', id)`를 DB 문서 위에 덮어쓰고(overlay), 같은 선형화 지점에서 `peekPendingObjects()`를 저장소 인벤 위에 겹친다(§재적재 시 미영속 objects 반영). 보장 문장은 "pending이 `DirtyTracker`에 살아 있는 동안 hydrate가 그것을 채택한다"이고, 수명 계약이 그 "살아 있는 동안"을 정의한다. 이전에는 objects pending을 합성하지 않아 삭제 마킹된 비법서가 재접속 인벤에 유령처럼 남았다. 은행 보관 조회(`bank` owner)도 명령마다 `peekPendingObjects()`를 겹쳐 읽는다(`overlayPendingBankHoldings`). `bankAccounts`·`roomStates` pending의 반영은 여전히 없다.
- **키 간 write 시도 순서는 tracker 대기 단계에서만 보장한다(#222 D16)**: 학습의 "캐릭터 먼저, 비법서 삭제 나중"은 최선 노력이다. 기존 비법서 upsert가 큐에 들어간 뒤(큐 대기·수락 대기·진행 중)에는 보장하지 않으며, 그 사이 중단되면 비법서가 사라지고 학습 결과가 저장되지 않을 수 있다(§collection dispatch 어댑터의 D16 표). 같은 키의 최종 상태(`seq` 규칙)와는 별개다.
- **write가 영구 실패한 스냅샷은 복구하지 않는다**: permanent 실패나 재시도 소진(DB에 닿았는데 계속 실패한 것), 종료 시한이 지나 포기한 저장과 시한 뒤의 쓰기 상한을 넘긴 저장은 `discard`로 버린다. 그 뒤 그 키의 `peekPending`은 `undefined`가 되어 hydrate가 저장소 값을 쓴다(진행도 손실). 복구하려면 WAL 수준의 영속 큐가 필요하므로, write-behind 손실 모델(아래 Durable WAL 없음)이 이미 받아들인 범위다. 실패는 logger로 확인할 수 있다.
- **문서 하나가 늘 연결을 끊으면 모든 저장이 막힌다**: DB에 닿지 못한 것과 구별할 수 없어 맨 앞에서 끝없이 기다린다. 큐는 늘 맨 앞 키만 다시 시도하므로 보통의 단절에서도 멈춤 로그의 `collection`과 `id`는 거의 같다. DB가 정상이고 로그인 같은 다른 DB 작업은 되는데 같은 `collection`과 `id`로 멈춤 로그가 이어지면 이 경우를 의심한다.
- **종료 시한 뒤에는 연결 오류 한 번에 남은 저장을 모두 버린다**: 시도마다 서버 선택 5초가 걸려 하나씩 더 시도하면 강제 종료를 넘긴다.
- **서버가 도는 동안 응답하지 않는 쓰기에는 시간 제한이 없다**: mongod가 연결은 받고 답하지 않으면 드라이버의 감시가 연결을 끊을 때까지(잰 값으로 약 45초) 그 시도가 이어진다. 그 뒤에는 DB 단절의 기다림을 따른다.
- **느린 DB에서는 종료가 60초를 넘을 수 있다**: 시한 뒤의 상한은 쓰기마다 10초다. 쓰기가 저마다 10초 안에 끝나면 버리지 않고 계속 쓰므로, 저장이 많이 남았으면 합이 60초를 넘어 강제로 꺼질 수 있다. 그때는 무엇을 잃었는지 로그에 남지 않는다.
- **fence 대기가 5초를 넘긴 키는 한쪽만 저장될 수 있다**: 그 캐릭터와 은행 계좌의 저장하지 않은 변경은 쓰지 않지만, 다른 캐릭터와 물건은 쓴다. 은행 작업이 멈춘 동안 그 캐릭터가 금화나 물건을 주고받거나 사고팔았고 트랜잭션이 커밋되지 않으면, 상대 쪽이나 물건만 저장돼 복제되거나 사라질 수 있다. 로그에 나온 캐릭터를 확인한다.
- **손을 놓은 쓰기는 늦게 반영될 수 있다**: 상한을 넘기면 그 쓰기를 기다리던 `evict`가 풀려, 막 시작한 은행 작업이 종료 막바지에 이어질 수 있다. 그 커밋보다 옛 쓰기가 늦게 반영되면 금화가 어긋난다. 곧 DB 연결을 닫고 프로세스가 끝나고, 은행 작업은 옛 쓰기보다 여러 번 더 왕복하므로 일어나기 어렵다.
- **종료의 강제 flush 뒤에 마킹된 변경은 저장되지 않고 로그도 없다**: flush가 마지막 checkout이다. 명령 대기(5초) 안에 끝나지 않은 명령이 flush 뒤에 마킹하면 여기에 든다.
- **`character.gold`에는 상한이 없다**: 은행 gold는 3억 상한(불변식 6)이 있지만 출금으로 늘어나는 `character.gold`에는 상한을 두지 않는다. 원작 오라클에 소지 gold 상한이 있는지 다시 확인해 확정되면 이 seam에 같은 가드를 추가한다(persistence.md §제약사항의 미결 항목과 연동).
- **flush 트리거는 interval만 쓴다**: 시간 간격만 쓰고, dirty 건수 임계값으로 함께 트리거하는 방식은 두지 않는다. 기본 120초로 시작하며 정확한 값은 후속 부하 테스트로 정한다.
- **Durable WAL 없음**: write-behind 경로는 받아들인 손실 구간이 있다(돈은 트랜잭션이라 손실 없음). 동기 write-ahead log는 만들지 않는다.
- **repository 필터 인자 미검증은 E2-1부터 남은 문제다**: `BankTransactionService`·`saveNow`는 돈과 세이브 진입점에서 id 가드를 직접 추가했다. 하지만 E2-1 repository 계층 자체의 `{_id:id}` 필터는 여전히 런타임에 검증하지 않는다(persistence.md §제약사항). route 경계를 연결할 때(E5) 통합 검증이 필요하다.
- **테스트 하네스는 단일 노드 replica set이다**: `withTransaction`은 replica set에서만 동작하므로 `mongoTestDb.testutil.ts`가 `MongoMemoryReplSet.create({ replSet: { count: 1 } })`를 쓴다(프로덕션 Atlas는 이미 replica set). 각 컴포넌트는 주입 seam(FakeClock, 즉시 sleep, mock 어댑터)으로 unit 테스트를 하고, 트랜잭션·큐 통합은 in-memory replset으로 실행한다.

## Decisions

| Decision | Rationale |
|---|---|
| 조정 방식(#43): 키 fence + 라이브 기준 트랜잭션 + 해제 직전 재마킹 | 스냅샷이 커밋된 금화를 되돌리는 문제를 구조적으로 닫으면서 은행·캐릭터 2-문서 원자성을 유지한다. 원작은 거래마다 은행 파일과 플레이어 세이브를 함께 저장했다 |
| 금화 write-behind 배제: 채택하지 않는다 | 금화 writer가 연마·상점·줍기·금화 버리기 등 여러 동기 핸들러라, 모두 직접 트랜잭션 write로 바꾸면 동기 `CommandHandler` 계약과 "금화만 direct write 기각" 결정을 뒤집고 스냅샷 계약도 바뀐다 |
| 라이브 은행 계좌 + write-behind: 채택하지 않는다 | 동기 계약은 지키지만 2-문서 원자성이 사라지고 두 write 사이 중단 시 금화 복제 창이 생긴다. 은행은 같은 금화를 두 문서로 옮기는 것이라 상점의 아이템·금화 교환과 손실 모델이 다르다 |
| field-ownership 부분 스냅샷 병합: 채택하지 않는다 | 저장 엔진의 LWW 교체 계약과 전체 스냅샷 헬퍼를 다시 설계해야 한다. 은행 하나를 위해 모든 writer 계약을 바꾸는 것은 과하다 |
| 캐릭터 쪽 판정: 라이브 메모리가 판정하고 트랜잭션은 `$set {gold}`로 공급 값만 쓴다. 은행 쪽은 DB CAS를 유지한다 | 캐릭터의 기준 상태는 메모리고 DB는 최대 한 주기 늦다. 은행 계좌는 이 경로가 유일한 writer라 DB가 기준이다 |
| 입금 예약: `openFence` 동기 등록 직후 라이브 금화를 먼저 줄이고 abort면 환불한다. 출금은 커밋 뒤에만 더한다 | 트랜잭션 await 중 같은 캐릭터의 다른 핸들러가 같은 금화를 쓰지 못하게 한다. 커밋 전 출금 크레딧을 쓰게 두면 abort 시 음수 금화가 된다 |
| open 시 registry 처리: 지우지 않고 seq도 그대로 보류하며 해제 뒤 평소대로 flush한다 | floor는 이미 checkout된 엔트리만 걸므로 보류 엔트리는 버려지지 않는다. 세션 종료처럼 조정기가 라이브 객체로 재마킹할 수 없는 경로에서도 스냅샷이 남고, 재마킹은 같은 키 코얼레싱으로 보류 스냅샷을 대체한다 |
| 큐 floor: open 시점 그 키의 `checkedOutSeq`. seq ≤ floor 엔트리는 수락할 때와 DB에 닿지 못해 돌려놓을 때 `superseded`. 큐 활동이 0이면 만들지 않고 0이 될 때 지운다 | 보류 엔트리 seq는 항상 floor보다 크므로 큐 경로의 옛 엔트리만 걸린다. 기존 seq 대체 장치와 같은 판정 자리·정리 시점을 써 변경 면이 작다 |
| 재마킹·해제 원자성: 재마킹과 `release()`를 같은 동기 블록에서 하고 `FenceHandle.release()`는 동기다 | 해제와 재마킹 사이에 flush tick이 끼면 보류된 커밋 전 스냅샷이 먼저 나갈 수 있다. 마이크로태스크 순서에 기대지 않는다 |
| 트랜잭션 중 캐릭터 write: `gold` 필드만 `$set`한다 | 트랜잭션이 스냅샷 형태에 묶이지 않고 나머지 필드는 해제 직전 재마킹이 영속한다. 값은 조정기가 비음수 정수로 보장한다 |
| 동시 은행 작업: 같은 캐릭터에 fence가 열려 있으면 `BankOperationInProgressError`로 거부하고 다른 캐릭터는 독립이다 | fence 중첩과 대기열을 만들지 않고 진행 중 여부의 출처를 fence 집합 하나로 둔다. 1인 1계좌라 키가 겹치지 않는다 |
| fence 대상 키: `characters:<id>`와 `bankAccounts:<bid>` 둘 다 | `bankAccounts`에는 write-behind writer가 없지만 dispatch 경로는 열려 있어 비용이 작은 방어다 |
| fence 시간 상한: 서버가 도는 동안에는 두지 않는다 | 길이는 `withTransaction` 재시도 상한이 정한다. 그동안 보류되는 것은 그 캐릭터 한 명의 write뿐이다 |
| 종료 때의 fence 대기: 5초 | 은행 명령은 앞 단계의 명령 대기에서 이미 5초를 받았다 |
| 종료 때 fence가 풀리지 않은 키: 쓰지 않고 로그만 남긴다 | 입금은 트랜잭션 전에 라이브 금화를 먼저 줄인다. 결과를 모르는 금화를 덮어쓰는 것보다 마지막 저장 뒤의 진행을 잃는 편이 안전하다 |
| 최소 호출자: #43은 은행 명령·핸들러를 만들지 않는다 | seam은 실제 MongoDB 통합 테스트로 단독 증명된다. 동기 핸들러에서 async 결과를 내보내는 방식은 은행 명령 연결이 정했다(동기 거부는 반환값, 비동기 결과는 정착 시점 `sendToCharacter`) |
| 프로토콜: 변경하지 않는다 | 서버 내부 영속 경로만 바뀐다 |
| `openFence` 형태: `async`가 아닌 함수, 키는 `FenceKey {collection, id}` 배열, 전부 검증 후 전부 등록, 실패는 동기 throw | 뒤쪽 키 실패 때 앞쪽 키가 남으면 그 키의 write가 영구 보류된다. 동기 throw라야 호출자가 같은 동기 블록에서 등록 성공을 확인하고 입금 예약으로 갈 수 있다 |
| 입금 단계 순서: 라이브 판정 → `openFence` 동기 구간 → 예약을 한 동기 블록에서 하고, 이후는 `try/finally`로 abort 처리와 `release()`를 보장한다 | fence 등록이 실패하면 예약 전이라 되돌릴 것이 없다. 예약을 먼저 하면 실패 경로마다 환불을 빠뜨리지 않아야 한다 |
| DB 단절 동안 기다리는 기간(#209): 서버가 살아 있는 동안 상한을 두지 않는다 | 버려서 얻는 것이 없다. 들고 있는 양이 바뀐 문서 수로 묶여 있어 메모리가 끝없이 늘지 않는다 |
| DB에 닿지 못한 엔트리의 자리: in-flight로 붙들지 않고 pending 맨 앞으로 돌려놓는다 | in-flight로 붙들면 `evict`가 DB의 복구까지 기다려, 은행 금화 명령이 멈추고 그 사람의 뒤 명령도 밀린다 |
| 단절 중 다른 키의 시도: 맨 앞 키로만 확인한다 | DB에 닿지 못하면 어느 키도 써지지 않는다. 키를 돌려 가며 시도하면 시도 순서 계약이 깨진다 |
| 단절 판별: 드라이버의 오류 종류와 라벨로 한다 | `/health`의 ping이나 연결 플래그를 따로 보면 쓰기의 실패와 시점이 어긋난다 |
| 단절 중 쉬는 간격: 1초에서 두 배씩, 최대 10초 | 시도 하나가 이미 서버 선택 5초를 기다린다. 복구된 뒤 늦어도 10초 안팎에 저장이 이어진다 |
| 종료 시한: 30초이고 환경 변수로 빼지 않는다 | 강제 종료(60초)보다 짧아야 무엇을 버렸는지 로그에 남는다. 바꿀 때는 `compose.prod.yml`의 `stop_grace_period`와 함께 바꾼다 |
| 종료 시한 뒤의 처리: 쉬던 중이면 맨 앞을 한 번만 더 시도하고, 닿지 못하면 한꺼번에 버린다 | 시도마다 5초라 문서가 열 개만 남아도 강제 종료를 넘긴다. 한 번은 시도해야 쉬는 동안 돌아온 DB를 두고 버리지 않는다 |
| 평소의 쓰기: 시간 제한을 두지 않는다 | 끊은 쓰기가 DB에 늦게 반영되면 그 사이 쓴 새 값을 덮을 수 있다. 종료 때는 뒤따르는 쓰기가 없다 |
| 시한 뒤의 쓰기 상한: 10초 | 서버 선택 5초와 재시도를 담고, 종료의 합이 60초 안에 든다 |
| 상한을 거는 단위: 시한 뒤의 쓰기마다 | 전체에 걸면 느리지만 답하는 DB에 쓰던 저장까지 버린다 |
| 종료의 상한들: 상수로 둔다 | `stop_grace_period`와 함께 바꿔야 하므로 환경 변수로 빼지 않는다 |
