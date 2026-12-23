import { CHARACTER_NAME_MAX, familyNameSchema, stripForbiddenNameChars } from 'shared'
import { toSenderName } from '../mail/senderName.js'

/**
 * 저장된 패거리 이름과 두목 이름을 이벤트에 싣는 값으로 바꾼다(stored-family-names 스펙 §3.2).
 *
 * 이름 금지 규칙보다 먼저 저장된 이름이 남아 있을 수 있고, 클라이언트는 스키마에 어긋난 이벤트를 통째로
 * 버린다. 바꾼 이름은 보낼 때만 쓴다 — 패거리를 찾거나 두목의 접속을 볼 때는 저장된 이름을 쓴다.
 */

/** 금지 문자를 지우면 패거리 이름으로 쓸 수 없는 이름의 대체. */
const UNNAMED_FAMILY = '이름없음'

/** 보내는 패거리 이름. 저장될 수 있는 어떤 이름을 넣어도 `familyNameSchema`를 통과한다. */
export function toShownFamilyName(stored: string): string {
  const name = stripForbiddenNameChars(stored)
  return familyNameSchema.safeParse(name).success ? name : UNNAMED_FAMILY
}

/** 보내는 두목 이름. 목록 이벤트의 상한이 우편보다 짧아 코드 포인트로 한 번 더 자른다. */
export function toShownBossName(stored: string): string {
  return [...toSenderName(stored)].slice(0, CHARACTER_NAME_MAX).join('')
}
