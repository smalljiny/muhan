import type { RoomNode } from 'shared'
import { setHidden } from '../character/personalityFlags.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { PresenceBroadcaster } from './presenceBroadcaster.js'

/**
 * ws/stealthRelease — 은신 해제 공통 헬퍼(#247, 스펙 §3.2 "해제 지점").
 *
 * 오라클은 은신을 푸는 명령마다 `F_CLR(ply_ptr, PHIDDN)`을 남긴다(대화·줍기·학습·공격·시전·도망·이동 실패).
 * 이 헬퍼는 그 한 줄을 "`hidden`이 남아 있으면 null로 바꾼 새 문서를 라이브 레지스트리에 교체 등록하고
 * dirty로 표시한 뒤, 같은 방 관찰자에게 `revealed`를 방송한다"로 묶는다.
 *
 * - `hidden`이 남아 있으면 만료(`until < now`) 여부와 무관하게 정리한다. 만료는 PHIDDN을 끄지만 관찰자 목록
 *   델타를 보내지 않으므로(`world/presence.ts` 헤더), 해제 지점에서 `revealed`를 보내야 만료 은신이 관찰자
 *   목록에 복귀한다(클라이언트 reducer는 이미 목록에 있는 사람의 `revealed`에 멱등이다). 그래서 이 헬퍼는
 *   시계를 읽지 않는다. 은신 **활성** 판정(PHIDDN 비트·숨어 재시도·이동 은신 유지)은 계속 `isHiddenActive`다.
 * - `hidden`이 null이거나 키가 없으면 아무것도 쓰지 않고 기존 엔트리를 돌려준다 — 연속 호출의 두 번째는 무동작.
 * - 방송은 레지스트리 교체 **뒤**에 한다. 관찰자가 `revealed`를 받은 뒤 이어지는 방송(이동의
 *   `broadcastJoin`, 방 갱신 등)이 라이브 레지스트리에서 플래그를 다시 합성할 때 PHIDDN이 꺼져 있어야 한다.
 * - 방이 해석되지 않으면 해제·마킹은 하고 방송만 생략한다(보낼 관찰자가 없다).
 * - 미등록이면 undefined를 돌려주고 부작용이 없다.
 * - `markCharacterDirty`는 던지지 않는다고 가정한다(스냅샷 기록 seam 계약). 던지면 레지스트리는 이미 교체된
 *   뒤라 해제는 유지되고 방송만 빠진 채 예외가 호출자로 올라간다.
 *
 * ★ 반환 엔트리를 이후 단계에서 써야 한다 — 이전 `live`로 되쓰면(register·markCharacterDirty) hidden이
 * 되살아난다. undefined(미등록, 또는 미연결 조립의 `noReleaseStealth`)이면 호출자가 이미 가진 `live`로
 * 폴백한다: `releaseStealth(id) ?? live`. 입력 엔트리는 바꾸지 않는다(불변 갱신).
 */

export interface StealthReleaseDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
  /** by-character 방 리졸버 — revealed 방송 대상 방. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly presence: Pick<PresenceBroadcaster, 'broadcastVisibility'>
}

/**
 * 은신 해제 — 해제 뒤(또는 해제할 것이 없을 때) 라이브 엔트리를 돌려준다. 미등록이면 undefined.
 *
 * ★ 반환 엔트리를 이후 단계에서 써야 한다(이전 엔트리로 되쓰면 hidden이 되살아난다). undefined면 호출자가
 * 가진 엔트리로 폴백한다 — `releaseStealth(id) ?? live`.
 */
export type ReleaseStealth = (characterId: string) => LiveCharacter | undefined

/** 미연결 조립용 — 라이브 엔트리를 조회하지 않고 undefined를 돌려준다(호출자는 `?? live`로 폴백). */
export const noReleaseStealth: ReleaseStealth = () => undefined

export function createStealthRelease(deps: StealthReleaseDeps): ReleaseStealth {
  return (characterId) => {
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return undefined
    if (live.character.hidden == null) return live

    const released: LiveCharacter = { ...live, character: setHidden(live.character, null) }
    deps.liveRegistry.register(released)
    deps.markCharacterDirty(characterId, released.character)

    const room = deps.resolveRoom(characterId)
    if (room !== undefined) deps.presence.broadcastVisibility(room, { characterId }, 'revealed')
    return released
  }
}
