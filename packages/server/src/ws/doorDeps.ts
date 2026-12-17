import type { CombatRng } from '../combat/dice.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { ItemUseDeps } from './itemUseDeps.js'
import type { PickCooldowns } from './pickCooldowns.js'

/**
 * 문 명령(열어·닫아·풀어·잠궈·따, #272) 의존 묶음 — 아이템 사용 묶음(`ItemUseDeps`)의 부분집합이다(플랜 P3).
 *
 * 풀어 실행기(`runUnlock`)가 받는 `DoorUnlockDeps`는 `ItemUseDeps`의 Pick이라 `사용 <열쇠>` 핸들러가 자기 묶음을
 * 그대로 넘길 수 있다. 은신 해제·시계·rng·방 송신기·이름·flags 리졸버·아이템 마킹은 모두 기존 인스턴스(#3)다.
 *
 * - `now`: 묶음 단일 시계(boot의 `worldClock.currentTick()`, epoch 초). 입장 훅(`worldRuntime.onRoomEntered`)의
 *   재닫힘 판정과 같은 도메인이라 열어·풀어가 남긴 `ltime`을 그 훅이 같은 기준으로 비교한다(스펙 §3.3).
 * - 방 저장 seam(`markDirty`·worldRepository)은 싣지 않는다 — 문 상태는 라이브 메모리에만 둔다(D3 비영속).
 *
 * 라우터 모듈을 import하지 않는다(플랜 P2 — 순환 방지).
 */
export type DoorUnlockDeps = Pick<
  ItemUseDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'now'
  | 'markObjectDirty'
  | 'releaseStealth'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'logger'
>

/** 문 명령 핸들러 묶음 — 풀어 묶음에 따기 굴림 seam(`mrand(1,100)`)과 따기 대기 저장소를 더한다. */
export type DoorHandlerDeps = DoorUnlockDeps & {
  /** 굴림 seam — 시전 deps와 같은 인스턴스(프로덕션 `defaultCombatRng`). */
  readonly rng: CombatRng
  /** 따기 대기(LT_PICKL, D5 비영속) — 라이브 월드 묶음이 1회 만들고 `entry.release`가 지운다. */
  readonly pickCooldowns: PickCooldowns
}

/**
 * 문 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음, `assembleItemUseDeps` 선례). 아이템 명령
 * 묶음에서는 열쇠 소모 마킹 하나만 고르고, 따기 대기는 라이브 월드 묶음의 단일 인스턴스를 받는다.
 */
export function assembleDoorDeps(
  castDeps: CastHandlerDeps,
  itemParts: Pick<ItemUseDeps, 'markObjectDirty'>,
  pickCooldowns: PickCooldowns,
): DoorHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    now: castDeps.now,
    rng: castDeps.rng,
    releaseStealth: castDeps.releaseStealth,
    sendToRoom: castDeps.sendToRoom,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    logger: castDeps.logger,
    markObjectDirty: itemParts.markObjectDirty,
    pickCooldowns,
  }
}
