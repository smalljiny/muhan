import type { LiveWorldBinding } from './liveWorldBinding.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import type { GameCommandDeps } from './router.js'

/** 명령 deps 조립이 읽는 라이브 월드 묶음 필드. */
export type CommandDepsWiring = Pick<
  LiveWorldWiring,
  | 'liveWorldBinding'
  | 'moveDeps'
  | 'trainDeps'
  | 'studyDeps'
  | 'attackDeps'
  | 'castDeps'
  | 'getDeps'
  | 'inventoryDeps'
>

/**
 * 명령 레지스트리 deps를 조립한다.
 *
 * 채팅 화자 이름 출처는 `liveWorld` — registerWebsocket이 진입 seam과 같은 우선순위(explicit binding >
 * 묶음 파생 binding)로 정한 라이브 월드다. 그래서 world:room 점유자 이름과 chat:said 화자 이름이 같은
 * 리졸버에서 나온다(불변식 #3). 규칙 명령(move·train·study·attack·cast·get·inventory) deps는 묶음에서만
 * 온다 — 묶음이 없으면 미등록(unknown_type)이다. 둘 다 없으면 undefined(채팅은 이름 출처가 없어 미전달).
 */
export function buildGameCommandDeps(
  wiring: CommandDepsWiring | undefined,
  liveWorld: Pick<LiveWorldBinding, 'resolveCharacterName'> | undefined,
): GameCommandDeps | undefined {
  if (wiring === undefined && liveWorld === undefined) return undefined
  const chat =
    liveWorld === undefined ? {} : { chat: { resolveSpeakerName: liveWorld.resolveCharacterName } }
  if (wiring === undefined) return chat
  return {
    ...chat,
    move: wiring.moveDeps,
    train: wiring.trainDeps,
    study: wiring.studyDeps,
    attack: wiring.attackDeps,
    cast: wiring.castDeps,
    get: wiring.getDeps,
    inventory: wiring.inventoryDeps,
  }
}
