import type { CreatureInstance, RoomNode } from 'shared'
import { createLateBinding } from './lateBinding.js'

/** 배회 변화. 등장의 `count`는 굴린 그룹 크기가 아니라 방에 실제로 넣은 마릿수다. */
type WanderChange =
  { readonly change: 'arrived'; readonly count: number } | { readonly change: 'left' }

/**
 * 배회 통지 seam — 배회 몬스터가 방에 나타나거나(randomSpawn) 방을 떠난(creatureTick의 wander-out) 직후
 * 호출된다. 등장은 방마다 1회이고 `creature`는 처음 넣은 개체다. 퇴장은 떠난 몬스터마다 1회이고, 호출 시점에
 * 그 몬스터는 이미 방 배열에 없다. 둘 다 그 변화의 `onRoomChanged`보다 먼저다.
 */
export type OnCreatureWandered = (
  room: RoomNode,
  creature: CreatureInstance,
  change: WanderChange,
) => void

/**
 * 배회 통지 지연 바인딩 슬롯 — creatureTick·randomSpawn이 부르는 `onCreatureWandered`의 방, 몬스터, 변화를
 * 나중에 꽂는 핸들러에 그대로 넘긴다. `onRoomChanged`는 방이 바뀌었다는 것만 알리고, 퇴장 때 함께 불리는
 * `onCreatureRemoved`는 전투 원장을 폐기하는 훅이다. 무엇이 왔고 떠났는지를 점유자에게 알리는 일은 이 통지가
 * 맡는다. 공통 계약(1회 바인딩·참조 안정성 등)은 `lateBinding.ts`에 있다.
 *
 * ## 바인딩 전에 버려도 되는 까닭
 * 플레이어 세션이 없어 활성 방이 없고(creatureTick·randomSpawn은 활성 방만 돈다) 받을 점유자도 없다.
 *
 * 슬롯은 예외를 막지 않는다. 꽂는 핸들러는 던지지 않아야 한다 — 던지면 같은 틱의 나머지 방과 몬스터 처리가
 * 멈춘다.
 */
interface CreatureWanderedBinding {
  /** creatureTick·randomSpawn deps에 넘길 통지. 바인딩 전 no-op, 바인딩 후 핸들러에 그대로 위임한다. */
  readonly onCreatureWandered: OnCreatureWandered
  /** 실 핸들러를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: OnCreatureWandered): void
}

export function createCreatureWanderedBinding(): CreatureWanderedBinding {
  const { dispatch, bind } = createLateBinding<Parameters<OnCreatureWandered>>('배회 통지')
  return { onCreatureWandered: dispatch, bind }
}
