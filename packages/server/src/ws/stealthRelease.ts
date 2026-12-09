import type { RoomNode } from 'shared'
import { isHiddenActive, setHidden } from '../character/personalityFlags.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { PresenceBroadcaster } from './presenceBroadcaster.js'

/**
 * ws/stealthRelease — 은신 해제 공통 헬퍼(#247, 스펙 §3.2 "해제 지점").
 *
 * 오라클은 은신을 푸는 명령마다 `F_CLR(ply_ptr, PHIDDN)`을 남긴다(대화·줍기·학습·공격·시전·도망·이동 실패).
 * 이 헬퍼는 그 한 줄을 "활성 은신이면 hidden을 null로 바꾼 새 문서를 라이브 레지스트리에 교체 등록하고
 * dirty로 표시한 뒤, 같은 방 관찰자에게 `revealed`를 방송한다"로 묶는다.
 *
 * - 이미 `hidden`이 null이거나 키가 없거나 만료(`until < now`)면 아무것도 쓰지 않고 기존 엔트리를 돌려준다.
 *   활성 판정은 비트 변환과 같은 `isHiddenActive`를 쓴다(PHIDDN이 켜진 경우에만 해제가 관측 변화다).
 * - 방송은 레지스트리 교체 **뒤**에 한다. 방송기는 플래그를 라이브 레지스트리에서 다시 합성하므로
 *   교체 전이면 PHIDDN이 남아 전이가 걸러진다.
 * - 방이 해석되지 않으면 해제·마킹은 하고 방송만 생략한다(보낼 관찰자가 없다).
 * - 미등록이면 undefined를 돌려주고 부작용이 없다.
 *
 * ★ 반환 엔트리를 이후 단계에서 써야 한다 — 이전 `live`로 되쓰면(register·markCharacterDirty) hidden이
 * 되살아난다. 입력 엔트리는 바꾸지 않는다(불변 갱신).
 */

export interface StealthReleaseDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
  /** 현재 절대 틱 — 은신 활성 판정 기준(묶음 단일 `now`). */
  readonly now: () => number
  /** by-character 방 리졸버 — revealed 방송 대상 방. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly presence: Pick<PresenceBroadcaster, 'broadcastVisibility'>
}

/** 은신 해제 — 해제 뒤(또는 해제할 것이 없을 때) 라이브 엔트리를 돌려준다. 미등록이면 undefined. */
export type ReleaseStealth = (characterId: string) => LiveCharacter | undefined

/** 미연결 조립용 — 라이브 엔트리를 조회하지 않고 undefined를 돌려준다. */
export const noReleaseStealth: ReleaseStealth = () => undefined

export function createStealthRelease(deps: StealthReleaseDeps): ReleaseStealth {
  return (characterId) => {
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return undefined
    if (!isHiddenActive(live.character, deps.now())) return live

    const released: LiveCharacter = { ...live, character: setHidden(live.character, null) }
    deps.liveRegistry.register(released)
    deps.markCharacterDirty(characterId, released.character)

    const room = deps.resolveRoom(characterId)
    if (room !== undefined) deps.presence.broadcastVisibility(room, { characterId }, 'revealed')
    return released
  }
}
