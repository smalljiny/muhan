import type { LiveWorldBinding } from './liveWorldBinding.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import type { GameCommandDeps } from './router.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'

/** 이름 출처 없는 조립의 화자 리졸버 — 항상 미해석이라 발화는 전달되지 않는다(라우터 기본값과 같은 규칙). */
const resolveNoSpeakerName: ResolveCharacterName = () => undefined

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
  | 'fleeDeps'
  | 'hideDeps'
  | 'releaseStealth'
>

/**
 * 명령 레지스트리 deps를 조립한다.
 *
 * 채팅 화자 이름은 호출자가 넘기는 리졸버를 쓴다. 규칙 명령(move·train·study·attack·cast·get·inventory·flee·hide)
 * deps는 묶음에서만 온다 — 묶음이 없으면 미등록(unknown_type)이다. 둘 다 없으면 undefined(채팅은 이름 출처가 없어 미전달).
 * 채팅 은신 해제 헬퍼(#247)도 묶음에서만 온다.
 */
export function buildGameCommandDeps(
  wiring: CommandDepsWiring | undefined,
  liveWorld: Pick<LiveWorldBinding, 'resolveCharacterName'> | undefined,
): GameCommandDeps | undefined {
  if (wiring === undefined) {
    return liveWorld === undefined
      ? undefined
      : { chat: { resolveSpeakerName: liveWorld.resolveCharacterName } }
  }
  // 채팅 은신 해제(#247)는 다른 해제 지점과 같은 헬퍼 참조다(#3). 이름 출처가 없어 발화가 미전달이어도
  // say·yell·소셜의 해제는 일어나야 하므로 이름 리졸버 유무와 무관하게 싣는다.
  return {
    chat: {
      resolveSpeakerName: liveWorld?.resolveCharacterName ?? resolveNoSpeakerName,
      releaseStealth: wiring.releaseStealth,
    },
    move: wiring.moveDeps,
    train: wiring.trainDeps,
    study: wiring.studyDeps,
    attack: wiring.attackDeps,
    cast: wiring.castDeps,
    get: wiring.getDeps,
    inventory: wiring.inventoryDeps,
    flee: wiring.fleeDeps,
    hide: wiring.hideDeps,
  }
}
