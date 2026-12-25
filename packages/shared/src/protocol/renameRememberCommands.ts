import { z } from 'zod'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { containsForbiddenNameChars } from './chatText.js'
import { correlationIdFieldSchema, targetOrdinalPayloadSchema } from './payloads.js'

/**
 * 명명·기억 명령(`item:rename`·`item:remember`, item-rename-stone-memory 스펙 §3.2). commands.ts가 상한에
 * 가까워 forgeCommands.ts 선례대로 따로 두고 clientCommandSchema에는 union 등록만 더한다. 원본은
 * command8.c chg_name(:1021-1103)·moon_set(:1105-1147)이다.
 *
 * 응답 경계
 * - 판정 거부는 원문 `error{rule_rejected}` 1건이고 id를 correlationId로 반향한다. 결과는 상관 키 없는
 *   상태 이벤트(renameRememberEvents.ts)다.
 * - 서수·이름은 입력란이 원문 줄을 원본(:1043-1083)대로 다시 읽어 정한다(D4). 서버는 와이어 값만 판정한다.
 * - 바뀌는 필드는 소유 물건 문서에 이미 있어 저장 스키마를 바꾸지 않는다(D2). 이름 금지 문자는
 *   이 와이어 단계에서만 막고(D5), 넘친 결합 문자는 서버가 저장하기 전에 지운다.
 */

/** 이름 최대 폭 — 원본 `strncpy(name, …, 80)` + `name[79]=0`의 EUC-KR 바이트(D7). */
export const ITEM_RENAME_MAX_BYTES = 79

/**
 * 원문 문구 표(스펙 §3.7, D12). 앞뒤 줄바꿈을 버리고 한 이벤트의 두 줄은 공백 하나로 잇는다. 관찰
 * 문구는 `%M` 뒤 고정 부분만 둔다 — 클라이언트가 `<이름>님` 뒤에 잇는다. 기억 관찰 둘째 줄은 원문대로
 * 조사·공백 없이 붙는다. 사용법의 `<이름>`도 원문 그대로다.
 */
export const RENAME_REMEMBER_TEXT = {
  renameUsage: '어떤 물건을 무슨 이름으로 바꾸고 싶으세요? <물건> [#] <이름> 명명',
  rememberUsage: '무엇에 이곳의 위치를 기억시키실껀가요? <물건> [#] <이름> 기억',
  noSuchObject: '그런 물건은 없어요.',
  notRenamable: '명명 할수 있는 물건이 아닙니다.',
  plazaBarred: '광장에선 기억을 시킬 수 없습니다.',
  alreadyRemembered: '그것은 이미 어떤 장소를 기억하고 있습니다.',
  renamed: '이름 명명 되었습니다.',
  remembered:
    '당신은 초인의 돌에 이곳의 장소를 기억시킵니다. 초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.',
  renameObservedTail: '이 자신의 물건에 이름을 명명합니다.',
  rememberObservedTail: '이 초인의 돌에 이곳의 장소를 기억시킵니다.',
  rememberObservedGlowTail: '초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.',
} as const

/** 명명 — 미착용 소지품 하나의 이름을 바꾼다. 빈 이름은 받고(D6, 서버가 판정 뒤 응답 없이 끝낸다) 공백만 있는 이름은 받지 않는다. */
export const itemRenameCommandSchema = z.strictObject({
  type: z.literal('item:rename'),
  ...targetOrdinalPayloadSchema.shape,
  // 코드 포인트 수 ≤ 바이트 폭이라 max가 먼저 거대 입력을 끊는다. 입력란이 금지 문자를 지우고 폭으로
  // 자른 뒤 보내므로 이 거부는 조작된 프레임에서만 난다.
  name: z
    .string()
    .max(ITEM_RENAME_MAX_BYTES, { abort: true })
    .refine((n) => legacyByteWidth(n) <= ITEM_RENAME_MAX_BYTES && !containsForbiddenNameChars(n))
    .refine((n) => n === '' || n.trim() !== ''),
  id: correlationIdFieldSchema,
})

/** 기억 — 빈 초인의 돌에 지금 방을 새긴다. 원본은 사용법의 `<이름>`을 읽지 않아 이름 필드가 없다. */
export const itemRememberCommandSchema = z.strictObject({
  type: z.literal('item:remember'),
  ...targetOrdinalPayloadSchema.shape,
  id: correlationIdFieldSchema,
})

export type ItemRenameCommand = z.infer<typeof itemRenameCommandSchema>
export type ItemRememberCommand = z.infer<typeof itemRememberCommandSchema>
