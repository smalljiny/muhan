import type { CreatureInstance, RoomNode } from 'shared'
import type { WorldTickSlot } from './worldClock.js'
import {
  fromTemplate,
  defaultCarryRoller,
  defaultCreatureRng,
  type CarryRoller,
  type CarrySpawn,
  type CreatureRng,
} from './creatureFactory.js'
import { scheduleNextAction } from './nextAction.js'
import { hasFlag } from './door.js'
import type { SpawnTemplate, SpawnTemplateIndex, InstanceIdAllocator } from './spawn.js'
import type { OnRoomChanged } from './roomChangedBinding.js'
import type { OnCreatureWandered } from './wanderNoticeBinding.js'
import { insertCreature } from './nameOrder.js'

/**
 * random 배회 진입 슬롯 — 20초 폴링으로 플레이어 점유 방에 확률적으로 몬스터를 진입시킨다
 * (플랜 T4.2, A9 §2.2 update_random update.c:114).
 *
 * 원본 update_random 충실:
 *   1. 플레이어 점유 방을 중복 제거하며 순회(`rooms()` seam = activeSet.activeRooms — 점유 방만
 *      보유하고 방당 1회).
 *   2. `mrand(1,100) > traffic`이면 스킵(traffic이 곧 진입 확률%).
 *   3. `random[mrand(0,9)]` 단일 슬롯을 뽑아 0(빈 슬롯)이면 스킵(재시도 없음). 팩토리 (b) 조회.
 *   4. 그룹 크기: RPLWAN(방 flag 23)이면 mrand(1, 방 플레이어수), 아니면 numwander>1이면
 *      mrand(1, numwander), 아니면 1.
 *   5. 각 마리: 팩토리 (b) 인스턴스 생성(소지품 굴림은 값 ±10% 변동 `'jitter'`, 이어서 금화 —
 *      오라클 update.c:160-187) + 타이머 초기화(nextActionAt=now+cadence, scavenge/wander 게이트 = now)
 *      + monotonic idx(D7) → room.creatures 이름 순서 삽입(`insertCreature`, 원본 add_crt_rom).
 *   6. 그 방에 1마리 이상 실제로 넣었으면 `onCreatureWandered`(배회 등장)와 `onRoomChanged(room)`을 이 순서로
 *      1회씩 부른다(그룹 스폰도 1회). 스폰이 없으면 둘 다 부르지 않는다. 등장 통지에는 처음 넣은 개체와 실제로
 *      넣은 마릿수를 넘긴다. 플레이어 이동 없이 몬스터가 들어오는 경로라, 같은 방 점유자가 무엇이 왔는지 알
 *      계기는 앞의 통지뿐이고 새 방 뷰를 받을 계기는 뒤의 통지뿐이다(각각 `wanderNoticeBinding.ts`와
 *      `roomChangedBinding.ts`에 지연 바인딩된다). 통지가 던진 예외는 여기서 잡지 않는다 — 삼키는 책임은
 *      주입하는 쪽에 있다.
 *
 * clock seam은 WorldClock이 담당한다(creatureTick·gameTime 선례). 확률·그룹 크기 mrand 굴림은 주입
 * `SpawnRng` seam이며 기본 stub은 결정적으로 실행되지 않음(traffic 게이트 항상 실패)이라 미연결 부팅이 조용하다.
 * 소지품 굴림은 주입 `CarryRoller` seam이며 미주입이면 빈손이다.
 */

/** random 폴링 주기(실초). 원본 Random_update_interval 20초 미러. */
export const RANDOM_SPAWN_INTERVAL_SEC = 20

/** 방 flag 비트: player-dependent monster wanders(원본 mtype.h RPLWAN=23). */
export const RPLWAN = 23

/** random 스폰 확률·후보·그룹 크기 굴림 seam(mrand 대체). */
export interface SpawnRng {
  /** mrand(1,100) — traffic 게이트(`roll100() > traffic`이면 스킵). */
  roll100(): number
  /** mrand(0, len-1) — random[] 후보 슬롯 인덱스 선택. */
  pickIndex(len: number): number
  /** mrand(1, max) — 그룹 크기. */
  groupSize(max: number): number
}

/**
 * 결정적 기본 rng — traffic 게이트를 항상 실패시킨다(roll100=101 > 최대 traffic 100). 조립 지점이
 * 실 확률 굴림으로 대체할 때까지 미연결 부팅을 조용하게 유지한다(neverFireRng 철학과 일치).
 */
export const defaultSpawnRng: SpawnRng = {
  roll100: () => 101,
  pickIndex: () => 0,
  groupSize: () => 1,
}

/** random 스폰 슬롯 의존성(전역 금지 — 인자 주입). */
export interface RandomSpawnDeps {
  /** 플레이어 점유 방(중복 제거) 조회 seam — activeSet.activeRooms 주입. */
  rooms(): RoomNode[]
  /** 몬스터 번호 → 템플릿 인덱스(팩토리 (b) 조회 + numwander 그룹 크기). */
  readonly templates: SpawnTemplateIndex
  /** 방별 monotonic idx 발급기(D7). */
  readonly alloc: InstanceIdAllocator
  /** 확률·후보·그룹 크기 굴림 seam(기본 결정적으로 실행되지 않음). */
  readonly rng?: SpawnRng
  /** 금화 랜덤화 seam(기본 결정적 identity). */
  readonly creatureRng?: CreatureRng
  /** 소지품 굴림 seam(기본 빈손). random 배회는 값 ±10% 변동(`'jitter'`)으로 굴린다(오라클 update.c). */
  readonly carryRoller?: CarryRoller
  /** 배회 등장 통지 — 스폰한 방마다 1회, `onRoomChanged`보다 먼저(기본 no-op). 예외를 삼키는 책임은 주입하는 쪽에 있다. */
  readonly onCreatureWandered?: OnCreatureWandered
  /** 방 표시 변화 통지 — 스폰한 방마다 1회(기본 no-op). 예외를 삼키는 책임은 주입하는 쪽에 있다. */
  readonly onRoomChanged?: OnRoomChanged
}

/** 기본 배회 통지 — 아무 것도 하지 않는다. */
const defaultOnCreatureWandered: OnCreatureWandered = () => undefined

/** 기본 방 표시 변화 통지 — 아무 것도 하지 않는다. */
const defaultOnRoomChanged: OnRoomChanged = () => undefined

/** 그룹 크기 산정(A9 §2.2 4단계). RPLWAN→플레이어수, else numwander>1, else 1. */
function groupSize(room: RoomNode, template: SpawnTemplate, rng: SpawnRng): number {
  if (hasFlag(room.flags, RPLWAN)) return rng.groupSize(room.occupants.size)
  if (template.numwander > 1) return rng.groupSize(template.numwander)
  return 1
}

export function createRandomSpawn(deps: RandomSpawnDeps): WorldTickSlot {
  const rng = deps.rng ?? defaultSpawnRng
  const creatureRng = deps.creatureRng ?? defaultCreatureRng
  const carry: CarrySpawn = { roller: deps.carryRoller ?? defaultCarryRoller, valueMode: 'jitter' }
  const onCreatureWandered = deps.onCreatureWandered ?? defaultOnCreatureWandered
  const onRoomChanged = deps.onRoomChanged ?? defaultOnRoomChanged

  return {
    name: 'randomSpawn',
    intervalSec: RANDOM_SPAWN_INTERVAL_SEC,
    run(now: number): void {
      for (const room of deps.rooms()) {
        // (2) traffic 게이트 — mrand(1,100) > traffic이면 진입 없음.
        if (rng.roll100() > room.traffic) continue
        // (3) 단일 후보 슬롯 선택 — 빈 슬롯(0)이면 이번 주기 스폰 없음(재시도 없음).
        const misc = room.random[rng.pickIndex(10)] ?? 0
        if (misc === 0) continue
        const template = deps.templates.get(misc)
        if (template === undefined) continue
        // (4) 그룹 크기.
        const num = groupSize(room, template, rng)
        let spawned = 0
        // 이름 순서로 끼워 넣으므로 배열의 첫 원소가 아니라 처음 넣은 개체를 기억한다.
        let first: CreatureInstance | undefined
        // (5) 각 마리 인스턴스 생성 + 타이머 초기화 + monotonic idx.
        for (let l = 0; l < num; l += 1) {
          const idx = deps.alloc.next(room)
          const creature = fromTemplate(misc, room.roomId, idx, creatureRng, deps.templates, carry)
          if (creature === undefined) continue
          // 스폰 시각 기준 타이머 초기화(원본 update.c:154 — LT_ATTCK/MSCAV/MWAND.ltime = t).
          scheduleNextAction(creature, now) // nextActionAt = now + cadence(dex)
          creature.lastScavengeAt = now
          creature.lastWanderAt = now
          insertCreature(room, creature)
          spawned += 1
          first ??= creature
        }
        // (6) 방당 1회 통지 — 실제로 들어온 몬스터가 있을 때만. 등장이 방 표시 변화보다 먼저다.
        if (first === undefined) continue
        onCreatureWandered(room, first, { change: 'arrived', count: spawned })
        onRoomChanged(room)
      }
    },
  }
}
