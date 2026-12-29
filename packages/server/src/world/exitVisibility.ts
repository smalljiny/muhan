import { hasFlag, XINVIS, XNOSEE, XSECRT } from './door.js'

/**
 * 방 표시에서 감추는 출구인지 본다 — XSECRT 비밀·XNOSEE 불가시는 늘, XINVIS 투명은 관찰자가 투명체 감지(PDINVI)를
 * 갖지 않을 때만 감춘다(room.c:568-571). 방 뷰의 출구 목록과 출구 너머의 가림 규칙(`exploration/revealExit.ts`)이
 * 함께 쓴다.
 */
export function isExitHidden(flags: number[], seesInvisible: boolean): boolean {
  return (
    hasFlag(flags, XSECRT) || hasFlag(flags, XNOSEE) || (!seesInvisible && hasFlag(flags, XINVIS))
  )
}
