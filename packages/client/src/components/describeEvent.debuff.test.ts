import { describe, expect, it } from 'vitest'
import type { DebuffEffectKind, ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'

// describeEvent의 디버프 시전 결과·관찰 통지(#230) 테스트. describeEvent.test.ts가 이미 커서 이 파일에 둔다.
// 기대 문자열은 오라클(legacy/muhan/src magic3.c·magic7.c·magic8.c) CAST 출력 원문에 기존 변환 규칙을
// 적용한 값이다 — `\n` 조각은 앞뒤 공백을 다듬어 공백 하나로 잇고, `%M`/`%s`는 이름, 이름 바로 뒤 조사
// `이`는 `이(가)`로 병기한다. 그 밖 낱말·띄어쓰기·마침표(누락 포함)는 원문 그대로다.

type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>
type DebuffedEvent = Extract<MagicCastEvent, { outcome: 'debuffed' }>
type DebuffObservedEvent = Extract<ServerEvent, { type: 'magic:debuffObserved' }>

const SPELL_NAME: Record<DebuffEffectKind, string> = {
  befuddle: '혼동',
  blind: '실명',
  charm: '이혼대법',
  drainExp: '백치술',
  fear: '공포',
  silence: '봉합구',
}

function debuffed(effect: DebuffEffectKind, resisted = false): DebuffedEvent {
  return {
    type: 'magic:cast',
    outcome: 'debuffed',
    spellName: SPELL_NAME[effect],
    targetName: '도깨비',
    effect,
    resisted,
  }
}

function observed(effect: DebuffEffectKind, resisted = false): DebuffObservedEvent {
  return {
    type: 'magic:debuffObserved',
    actor: { characterId: 'c1', name: '무한' },
    spellName: SPELL_NAME[effect],
    effect,
    targetName: '도깨비',
    resisted,
  }
}

describe('describeEvent — magic:cast debuffed 본인 적용 (주문별 원문)', () => {
  it.each<[DebuffEffectKind, string, string]>([
    [
      'befuddle',
      'magic3.c:794',
      '당신은 흑기를 땅에 꼿으며 도깨비에게 일종인 흑안법을 걸었습니다. 주술을 걸자 갑자기 흑기에서 검은기류가 피어올라 그의 정신을 혼수상태에 빠뜨립니다.',
    ],
    [
      'blind',
      'magic8.c:275',
      '당신의 손가락을 도깨비의 눈을 향하고서 실명 주문를 외웁니다. 검은안개같은 기운이 손가락에서 나와 그의 눈을 찌르자 괴성을 지릅니다. 악~~ 내눈..',
    ],
    [
      'fear',
      'magic8.c:407',
      '당신은 지옥구술을 도깨비에게 던졌습니다. 구슬이 펑하고 터지면서 공포의 기운이 그를 둘러쌉니다. 악~~~ 저리가~~ 갑자기 그가 괴성을 지르면서 공포에 떨기 시작합니다.',
    ],
    [
      'silence',
      'magic8.c:540',
      '당신은 잽싸게 쫓아가 도깨비의 목을 치면서 봉합구 주문을 외웁니다. 그는 입을 벌려 말을 하려 하지만 목소리가 들이지 않습니다.',
    ],
    [
      'charm',
      'magic8.c:760',
      '당신은 도깨비에게 거울을 비추며 이혼대법을 겁니다. 거울을 보고나자 당신을 보면서 괜히 히죽히죽 거립니다. 드디어 맛 갔군.',
    ],
    [
      'drainExp',
      'magic7.c:509 + :517',
      '당신은 도깨비에게 백치술의 주문을 외웁니다. 그는 갑자기 멍청해진듯 주위를 두리번 거립니다. 도깨비이(가) 싸웠던 얼마간의 경험들을 잊어버린것 같습니다.',
    ],
  ])('%s (%s)', (effect, _source, expected) => {
    expect(describeEvent(debuffed(effect))).toBe(expected)
  })

  it('백치술 본인 문구에는 손실량 숫자가 없다 (magic7.c:516은 대상에게만 출력)', () => {
    expect(describeEvent(debuffed('drainExp'))).not.toMatch(/\d/)
  })
})

describe('describeEvent — magic:cast debuffed 본인 반탄', () => {
  it('공포 면역 (magic8.c:391)', () => {
    expect(describeEvent(debuffed('fear', true))).toBe(
      '도깨비의 주위에 공포의 기운이 둘러쌉니다. 하지만, 그가 기합을 지르자 금새 그 기운이 사라졌습니다.',
    )
  })

  it('이혼대법 반탄 (magic8.c:749)', () => {
    expect(describeEvent(debuffed('charm', true))).toBe('상대의 기가 당신의 주문을 반탄시킵니다.')
  })

  it('반탄 원문이 없는 주문의 resisted(스키마 refine이 막는 값)는 원시 JSON으로 둔다', () => {
    const event = debuffed('blind', true)
    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })
})

describe('describeEvent — magic:cast failed (디버프 spell_fail)', () => {
  it('기존 실패 문구를 그대로 쓴다', () => {
    expect(describeEvent({ type: 'magic:cast', outcome: 'failed', spellName: '공포' })).toBe(
      '당신의 주문이 실패했습니다.',
    )
  })
})

describe('describeEvent — magic:debuffObserved 관찰자 적용 (주문별 원문)', () => {
  it.each<[DebuffEffectKind, string, string]>([
    [
      'befuddle',
      'magic3.c:796',
      '무한이(가) 흑기를 땅에 꼿으며 혼동술의 일종인 흑안법을 도깨비에게 걸었습니다. 주술을 걸자 갑자기 흑기에서 검은기류가 피어올라 그의 정신을 혼수상태에 빠뜨립니다.',
    ],
    [
      'blind',
      'magic8.c:277',
      '무한이(가) 손가락을 도깨비의 눈을 향하고서 실명 주문를 외웠습니다. 검은안개같은 기운이 손가락에서 나와 그의 눈을 찌르자 괴성을 지릅니다. 악~~ 내눈..',
    ],
    [
      'fear',
      'magic8.c:409',
      '무한이(가) 도깨비에게 지옥구술을 던졌습니다. 구슬이 펑하고 터지자 갑자기 그가 괴성을 지릅니다. 악~~~ 저리가~~ 그는 공포에 떨지만 당신의 눈에는 아무것도 보이지 않습니다.',
    ],
    [
      'silence',
      'magic8.c:542',
      '무한이(가) 잽싸게 쫓아가 도깨비의 목을 치면서 봉합구 주문을 외웁니다. 그는 입을 벌려 말을 하려 하지만 목소리가 들이지 않습니다.',
    ],
    [
      'charm',
      'magic8.c:762',
      '무한이(가) 도깨비에게 거울을 비추며 이혼대법을 겁니다. 거울을 보고나자 당신을 보면서 괜히 히죽히죽 거립니다. 저 자식이 미쳤나?',
    ],
    [
      'drainExp',
      'magic7.c:511',
      '무한이(가) 도깨비에게 백치술의 주문을 외웁니다. 그는 갑자기 멍청해진듯 주위를 두리번 거립니다.',
    ],
  ])('%s (%s)', (effect, _source, expected) => {
    expect(describeEvent(observed(effect))).toBe(expected)
  })
})

describe('describeEvent — magic:debuffObserved 관찰자 반탄', () => {
  it('이혼대법 반탄 (magic8.c:751)', () => {
    expect(describeEvent(observed('charm', true))).toBe(
      '무한이(가) 이혼대법을 도깨비에게 걸려고 합니다.',
    )
  })

  it('반탄 원문이 없는 주문의 resisted(스키마 refine이 막는 값)는 원시 JSON으로 둔다', () => {
    const event = observed('fear', true)
    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })
})
