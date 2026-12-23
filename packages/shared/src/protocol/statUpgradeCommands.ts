import { z } from 'zod'
import { correlationIdFieldSchema } from './payloads.js'

/**
 * 향상 명령 와이어(stat-upgrade-purchase 스펙 §3.3·D8). 원본 위치: `buy_states`, `command11.c:942-1105`.
 *
 * - `progress:statUpgrade` — 초인이 경험치와 금화로 최대 체력·도력이나 능력치 하나를 올린다.
 *
 * 판정 분담: 클라이언트는 첫 인자 단어를 열거로 바꾸기만 한다. 원본은 직업(U1)을 인자 유무(U2)보다,
 * 경험치·금화(U3·U4)를 모르는 단어(U12)보다 먼저 보므로 target 부재와 `unknown`도 스키마를 통과하고
 * 서버가 순서대로 판정한다. 거부는 `error{rule_rejected, 원문}` 1건이다.
 */

/** 원문 문구(`command11.c`, iconv -f euc-kr). 앞 줄바꿈은 버리고 띄어쓰기는 원문대로 둔다. */
export const STAT_UPGRADE_TEXT = {
  // command11.c:951-954 (U1)
  notCaretaker: '초인만이 가능합니다.',
  // command11.c:956-959 (U2)
  missingTarget: '"체력" 과 "도력" 중 어느 것을 올리시려고요?',
  // command11.c:961-966 (U3)
  insufficientExp: '당신의 경험치로는 능력치 향상을 할 수 없습니다.',
  // command11.c:968-971 (U4)
  insufficientGold: '당신이 가진 돈으로는 능력치 향상을 할 수 없습니다.',
  // command11.c:973-977 (U5)
  hpCapped: '더이상은 체력을 올릴수 없습니다.',
  // command11.c:993-997 (U7)
  mpCapped: '더이상은 도력을 올릴수 없습니다.',
  // command11.c:1012-1015 외 4갈래 (U9)
  statInsufficientExp: '당신의 경험치로는 능력치를 올릴수 없습니다.',
  // command11.c:1016-1019 외 4갈래 (U10)
  statCapped: '더이상 올릴수 없는 능력치입니다.',
  // command11.c:1096-1099 (U12)
  unknownTarget: '어떤 능력치를 올리시려고요?',
  // command11.c:1103 (U14) — {name}은 올린 사람 이름 자리
  notice: '### {name}님의 능력치가 향상이 되었습니다!',
  // command11.c:1104 (U15)
  congrats: '축하합니다! 당신의 능력치가 올랐습니다!',
} as const

/** 올릴 대상 — 원본 일곱 단어와, 그 밖의 단어를 뜻하는 `unknown`(U12). */
export const statUpgradeTargetSchema = z.enum([
  'hp',
  'mp',
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'piety',
  'unknown',
])
export type StatUpgradeTarget = z.infer<typeof statUpgradeTargetSchema>

/** 입력 단어 → 대상(원본 `strcmp` 정확 일치). 사용자 입력으로 찾으므로 객체 대신 Map을 쓴다. */
export const STAT_UPGRADE_WORDS: ReadonlyMap<string, StatUpgradeTarget> = new Map<
  string,
  StatUpgradeTarget
>([
  ['체력', 'hp'],
  ['도력', 'mp'],
  ['힘', 'strength'],
  ['민첩', 'dexterity'],
  ['맷집', 'constitution'],
  ['지식', 'intelligence'],
  ['신앙심', 'piety'],
])

/** target 부재 = 인자 없음(U2). id는 상관 키(선택) — 거부 error만 correlationId로 반향한다. */
export const statUpgradeCommandSchema = z.strictObject({
  type: z.literal('progress:statUpgrade'),
  target: statUpgradeTargetSchema.optional(),
  id: correlationIdFieldSchema,
})
export type StatUpgradeCommand = z.infer<typeof statUpgradeCommandSchema>
