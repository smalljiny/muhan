import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import { F_ISSET, PSILNC } from '../world/hexFlags.js'

/**
 * 채팅 침묵 판정 — 화자의 합성 플래그에 PSILNC가 있는가. 방 채팅(`handlers/chat.ts`)과 전역 채널
 * (`handlers/globalChat.ts`)이 함께 쓴다. 클래스 예외(전역 채널의 SUB_DM 면제)는 호출자가 판정한다.
 */
export function isSilenced(resolveActorFlags: ResolveActorFlags, characterId: string): boolean {
  return F_ISSET(resolveActorFlags(characterId), PSILNC)
}
