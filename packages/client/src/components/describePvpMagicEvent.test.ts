import { describe, expect, it } from 'vitest'
import type { DebuffEffectKind, ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describePvpMagicEvent } from './describePvpMagicEvent'

// 공격 주문·디버프 PvP 통지(magic:pvpReceived·magic:pvpObserved·magic:debuffReceived) 문구 테스트
// (pvp-spell-debuff-opening 스펙 §3.7, D18). 기대 문자열은 오라클(legacy/muhan/src magic1.c·magic3.c·magic7.c·
// magic8.c)의 피해자·관찰자 출력 원문에 기존 변환 규칙을 적용한 값이다 — `\n` 조각은 앞뒤 공백을 다듬어 공백
// 하나로 잇고, `%M`은 이름, 이름 바로 뒤 조사 `이`·`을`은 `이(가)`·`을(를)`로 병기한다. 그 밖 낱말·띄어쓰기·
// 마침표는 원문 그대로다. 시전자가 투명(actor: null)이면 주어를 `누군가가`로 쓴다(magic:received 선례).

type PvpReceived = Extract<ServerEvent, { type: 'magic:pvpReceived' }>
type PvpObserved = Extract<ServerEvent, { type: 'magic:pvpObserved' }>
type DebuffReceived = Extract<ServerEvent, { type: 'magic:debuffReceived' }>

const caster = { characterId: 'c1', name: '무한' }
const victim = { characterId: 'c2', name: '도깨비' }

function pvpReceived(overrides: Partial<PvpReceived> = {}): PvpReceived {
  return {
    type: 'magic:pvpReceived',
    actor: caster,
    spellName: '화염',
    damage: 12,
    died: false,
    ...overrides,
  }
}

function pvpObserved(died = false): PvpObserved {
  return { type: 'magic:pvpObserved', actor: caster, target: victim, spellName: '화염', died }
}

function debuffReceived(
  effect: DebuffEffectKind,
  overrides: Partial<DebuffReceived> = {},
): DebuffReceived {
  return {
    type: 'magic:debuffReceived',
    actor: caster,
    spellName: '주문',
    effect,
    resisted: false,
    ...(effect === 'drainExp' ? { expLoss: 120 } : {}),
    ...overrides,
  }
}

describe('magic:pvpReceived (magic1.c:1249-1250)', () => {
  it('시전자·주문·피해량을 원문으로 그린다', () => {
    expect(describePvpMagicEvent(pvpReceived())).toBe(
      '무한이(가) 화염 주술로 당신에게 12만큼의 피해를 주었습니다.',
    )
  })

  it('보이지 않는 시전자는 누군가로 그린다', () => {
    expect(describePvpMagicEvent(pvpReceived({ actor: null }))).toBe(
      '누군가가 화염 주술로 당신에게 12만큼의 피해를 주었습니다.',
    )
  })

  it('died여도 피해 문장 하나다(사망 안내는 뒤이은 이벤트가 맡는다)', () => {
    expect(describePvpMagicEvent(pvpReceived({ died: true, damage: 30 }))).toBe(
      '무한이(가) 화염 주술로 당신에게 30만큼의 피해를 주었습니다.',
    )
  })
})

describe('magic:pvpObserved (magic1.c:1138-1139·:1259-1260)', () => {
  it('생존이면 시전 문장만 그린다', () => {
    expect(describePvpMagicEvent(pvpObserved())).toBe('무한이(가) 화염 주문을 도깨비에게 외웁니다.')
  })

  it('died면 처치 문장을 잇는다', () => {
    expect(describePvpMagicEvent(pvpObserved(true))).toBe(
      '무한이(가) 화염 주문을 도깨비에게 외웁니다. 무한이(가) 도깨비을(를) 죽여버렸습니다.',
    )
  })
})

describe('magic:debuffReceived — 효과별 대상 문구', () => {
  it.each<[DebuffEffectKind, string]>([
    [
      'befuddle', // magic3.c:799
      '무한이(가) 흑기를 땅에 꼿으며 혼동술의 일종인 흑안법을 당신에게 걸었습니다. 주술을 걸자 갑자기 흑기에서 검은기류가 피어올라 당신의 정신을 혼수상태에 빠뜨립니다.',
    ],
    [
      'blind', // magic8.c:280
      '무한이(가) 손가락을 당신의 눈을 향하고서 실명 주문를 외웁니다. 검은안개같은 기운이 손가락에서 나와 당신의 눈을 찌르자 괴성을 지릅니다. 악~~ 내눈.. 당신의 앞이 눈이 감겨서 보이질 않습니다.',
    ],
    [
      'fear', // magic8.c:412
      '무한이(가) 당신에게 지옥구슬을 던졌습니다. 갑자기 당신이 무서워하던 것들이 나타나 당신을 둘러쌉니다. "악~~~ 저리가~~" 당신은 괴성을 지르며 공포에 떨기 시작합니다.',
    ],
    [
      'silence', // magic8.c:545
      '무한이(가) 잽싸게 쫓아와 당신의 목을 치면서 봉합구 주문을 외웁니다. 당신은 입을 벌려 말을 하려 하지만 목소리가 들이지 않습니다.',
    ],
    [
      'charm', // magic8.c:764
      '무한이(가) 당신에게 거울을 비추며 이혼대법을 겁니다. 괜히 기분이 좋아지면서 맞아도 황홀한 기분이 듭니다. 나 좀 때려줘..',
    ],
    [
      'drainExp', // magic7.c:514 + :516
      '무한이(가) 당신에게 백치술의 주문을 외웁니다. 당신은 갑자기 멍청해지면서 지금까지 싸워왔던 경험들이 생각나지 않습니다. !!악~~~ 경험치가 얼마인지도 모르겠다.!! 당신은 120만큼의 경험들이 생각나지 않습니다.',
    ],
  ])('%s', (effect, expected) => {
    expect(describePvpMagicEvent(debuffReceived(effect))).toBe(expected)
  })

  it('이혼대법 반탄은 반탄 문구를 그린다 (magic8.c:754)', () => {
    expect(describePvpMagicEvent(debuffReceived('charm', { resisted: true }))).toBe(
      '무한이(가) 당신에게 이혼대법을 걸으려 합니다.',
    )
  })

  it('백치술 손실량 0도 숫자로 그린다', () => {
    expect(describePvpMagicEvent(debuffReceived('drainExp', { expLoss: 0 }))).toMatch(
      /당신은 0만큼의 경험들이 생각나지 않습니다\.$/,
    )
  })

  it('보이지 않는 시전자는 누군가로 그린다', () => {
    expect(describePvpMagicEvent(debuffReceived('charm', { actor: null }))).toMatch(
      /^누군가가 당신에게 거울을 비추며 이혼대법을 겁니다\./,
    )
    expect(describePvpMagicEvent(debuffReceived('charm', { actor: null, resisted: true }))).toBe(
      '누군가가 당신에게 이혼대법을 걸으려 합니다.',
    )
  })

  it('반탄 원문이 없는 효과의 resisted:true(스키마가 막는다)는 원시 JSON으로 둔다', () => {
    const event = debuffReceived('fear', { resisted: true })
    expect(describePvpMagicEvent(event)).toBe(JSON.stringify(event))
  })
})

describe('describePvpMagicEvent 범위', () => {
  it('다른 이벤트는 undefined다', () => {
    expect(
      describePvpMagicEvent({ type: 'magic:cast', outcome: 'failed', spellName: '화염' }),
    ).toBe(undefined)
  })

  it('describeEvent가 세 이벤트를 위임한다', () => {
    expect(describeEvent(pvpReceived(), null)).toBe(
      '무한이(가) 화염 주술로 당신에게 12만큼의 피해를 주었습니다.',
    )
    expect(describeEvent(pvpObserved(), null)).toBe('무한이(가) 화염 주문을 도깨비에게 외웁니다.')
    expect(describeEvent(debuffReceived('charm', { resisted: true }), null)).toBe(
      '무한이(가) 당신에게 이혼대법을 걸으려 합니다.',
    )
  })
})
