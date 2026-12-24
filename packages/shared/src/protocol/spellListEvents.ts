import { z } from 'zod'

/**
 * 배운 주문 목록 이벤트(`character:spells`, known-spells-event 스펙 §3.1, v87). 게임에 들어갈 때와 주문을 배웠을
 * 때 **본인에게만** 보내는 스냅샷이다. 배운 주문이 없으면 빈 목록이다.
 *
 * - 지금 걸 수 있는 종류의 주문만 싣는다. 효과가 없어 늘 거절되는 주문은 배웠어도 빠진다.
 * - name — 주문의 한글 이름. `progress:cast`의 spell에 그대로 넣을 수 있다.
 * - group — 주문 서랍의 묶음. 디버프는 attack이다.
 * - manaCost — 드는 도력. 서버의 시전 판정이 쓰는 값이다.
 * - targets — 걸 수 있는 대상. 하나 이상이고 겹치지 않는다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다(character:stats 선례).
 */

/** 주문 표(SPELL_CATALOG)의 종류 수. 둘이 같은지는 테스트가 본다. */
const SPELL_LIST_MAX = 56

const listedSpellSchema = z.strictObject({
  name: z.string().min(1),
  group: z.enum(['attack', 'heal', 'aid']),
  manaCost: z.int().min(0),
  targets: z
    .array(z.enum(['self', 'creature', 'player']))
    .min(1)
    .refine((targets) => new Set(targets).size === targets.length, {
      message: '대상이 겹칩니다.',
    }),
})

export const characterSpellsEventSchema = z.strictObject({
  type: z.literal('character:spells'),
  spells: z.array(listedSpellSchema).max(SPELL_LIST_MAX),
})

export type CharacterSpellsEvent = z.infer<typeof characterSpellsEventSchema>
