// 주문 이벤트 문구와 대화한 몬스터의 주문 문구(describeTalkCast.ts)가 함께 쓰는 효과 문장.
// 문구 규칙과 원문 위치는 describeEvent.ts 머리 주석이 맡는다.
import { withJosa } from 'shared/naming'
import type { DebuffEffectKind, SupportEffect } from 'shared/protocol'
import { joinNonNull } from './combatSegments'

// 디버프 효과 하나의 적용·반탄 문구. resisted가 null이면 그 주문에는 반탄 원문이 없다(스키마 refine이 막아
// 와이어로는 오지 않는다). 효과별 Record라 효과 종류가 늘면 키 누락이 컴파일 오류로 드러난다.
export type DebuffWording<Text> = Record<
  DebuffEffectKind,
  { readonly applied: Text; readonly resisted: Text | null }
>

// 관찰자 문구(magic:debuffObserved) — 첫 %M은 시전자, 둘째 %M은 대상 이름이다.
export const DEBUFF_OBSERVED_TEXT: DebuffWording<(actor: string, target: string) => string> = {
  befuddle: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} 흑기를 땅에 꼿으며 혼동술의 일종인 흑안법을 ${target}에게 걸었습니다.`,
        '주술을 걸자 갑자기 흑기에서 검은기류가 피어올라 그의 정신을 혼수상태에 빠뜨립니다.',
      ]),
    resisted: null,
  },
  blind: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} 손가락을 ${target}의 눈을 향하고서 실명 주문를 외웠습니다.`,
        '검은안개같은 기운이 손가락에서 나와 그의 눈을 찌르자 괴성을 지릅니다. 악~~ 내눈..',
      ]),
    resisted: null,
  },
  fear: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} ${target}에게 지옥구술을 던졌습니다.`,
        '구슬이 펑하고 터지자 갑자기 그가 괴성을 지릅니다. 악~~~ 저리가~~',
        '그는 공포에 떨지만 당신의 눈에는 아무것도 보이지 않습니다.',
      ]),
    resisted: null,
  },
  silence: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} 잽싸게 쫓아가 ${target}의 목을 치면서 봉합구 주문을 외웁니다.`,
        '그는 입을 벌려 말을 하려 하지만 목소리가 들이지 않습니다.',
      ]),
    resisted: null,
  },
  charm: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} ${target}에게 거울을 비추며 이혼대법을 겁니다.`,
        '거울을 보고나자 당신을 보면서 괜히 히죽히죽 거립니다. 저 자식이 미쳤나?',
      ]),
    resisted: (actor, target) =>
      `${withJosa(actor, '이/가')} 이혼대법을 ${target}에게 걸려고 합니다.`,
  },
  drainExp: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} ${target}에게 백치술의 주문을 외웁니다.`,
        '그는 갑자기 멍청해진듯 주위를 두리번 거립니다.',
      ]),
    resisted: null,
  },
}

// 지원 주문 효과 문장 — kind별로 빠짐없이 분기한다(새 kind가 생기면 반환 누락이 컴파일 오류로 드러난다).
export function describeSupportEffect(effect: SupportEffect): string {
  switch (effect.kind) {
    case 'heal':
      return hpRestoredText(effect.amount)
    case 'fullHeal':
      return '체력이 모두 회복되었습니다.'
    case 'restore':
      return joinSentences([
        hpRestoredText(effect.amount),
        effect.manaRestored ? '도력이 모두 회복되었습니다.' : null,
      ])
    case 'cure':
      return CURE_TEXT[effect.status]
    case 'teleport':
      return '몸이 안개에 휩싸이며 어디론가로 이동됩니다.' // magic4.c:354
    case 'uncurse':
      return '몸에서 저주가 물러가는 것이 느껴집니다.' // magic6.c:290
  }
}

function hpRestoredText(amount: number): string {
  return `체력이 ${amount}만큼 회복되었습니다.`
}

// 해제 효과 문장 — Record라 상태 값이 늘면 키 누락이 컴파일 오류로 드러난다.
const CURE_TEXT: Record<Extract<SupportEffect, { kind: 'cure' }>['status'], string> = {
  poison: '독이 해독되었습니다.',
  disease: '병이 치료되었습니다.',
  blind: '눈이 다시 보입니다.',
}

// 여러 문장을 공백 하나로 이어 한 줄로 만든다.
export function joinSentences(sentences: readonly (string | null)[]): string {
  return joinNonNull(sentences, ' ')
}
