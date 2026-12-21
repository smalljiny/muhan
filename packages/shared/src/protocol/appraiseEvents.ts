import { z } from 'zod'

/**
 * 감정(appraise) 결과 이벤트(item-burn-appraise 스펙 §3.2). 원본 `info_obj`(command3.c:958-1045)의 감정 화면이다.
 *
 * - 스키마는 `info:result`의 action 판별 결과이며, 유니온 등록은 `infoEvents.ts`가 한다(`infoSheetEvents.ts` 선례).
 * - 행위자 본인에게만 1건 가는 상태 이벤트라 상관 키(correlationId)를 싣지 않는다. 거부만 error가 반향한다.
 * - 서버는 값만 싣는다. 종류 이름·방어력 두 자리 0 채움·특성 줄은 클라이언트가 원본 형식으로 그린다.
 * - category `none`은 원본이 종류 이름을 찍지 않는 MONEY·CONTAINER2다.
 */

/** 물건 특성 — 원본 strcat 순서(ONOMAG·OGOODO·OEVILO·OENCHA·ONOMAL·ONOFEM, command3.c:1029-1034) 그대로다. */
export const appraiseTraitSchema = z.enum([
  'noMage',
  'goodOnly',
  'evilOnly',
  'enchanted',
  'noMale',
  'noFemale',
])

type AppraiseFields = {
  category: string
  weaponClass: string | null
  dice: object | null
  armor: number | null
  traits: readonly z.infer<typeof appraiseTraitSchema>[]
}

// 무기 종류·주사위는 weapon일 때만, 방어력은 armor일 때만 값이 있다.
function hasFieldsMatchingCategory(event: AppraiseFields): boolean {
  const weapon = event.category === 'weapon'
  return (
    (event.weaponClass !== null) === weapon &&
    (event.dice !== null) === weapon &&
    (event.armor !== null) === (event.category === 'armor')
  )
}

// 특성은 중복 없이 enum 순서대로(엄격 오름차순) 싣는다.
function hasTraitsInOrder(event: AppraiseFields): boolean {
  const order = appraiseTraitSchema.options
  return event.traits.every(
    (trait, i) => i === 0 || order.indexOf(event.traits[i - 1]!) < order.indexOf(trait),
  )
}

export const appraiseResultSchema = z
  .strictObject({
    type: z.literal('info:result'),
    action: z.literal('appraise'),
    item: z.string().min(1),
    shotscur: z.int(),
    category: z.enum([
      'weapon',
      'armor',
      'potion',
      'scroll',
      'wand',
      'container',
      'key',
      'light',
      'misc',
      'none',
    ]),
    weaponClass: z.enum(['sharp', 'thrust', 'blunt', 'pole', 'missile']).nullable(),
    dice: z
      .strictObject({ sdice: z.int(), ndice: z.int(), pdice: z.int(), adjustment: z.int() })
      .nullable(),
    armor: z.int().nullable(),
    traits: z.array(appraiseTraitSchema).max(6),
  })
  .refine(hasFieldsMatchingCategory, {
    path: ['category'],
    message: 'weaponClass·dice는 weapon에만, armor는 armor에만 값이 있다',
  })
  .refine(hasTraitsInOrder, {
    path: ['traits'],
    message: 'traits는 중복 없이 원본 순서대로다',
  })

export type AppraiseTrait = z.infer<typeof appraiseTraitSchema>
export type AppraiseResult = z.infer<typeof appraiseResultSchema>
