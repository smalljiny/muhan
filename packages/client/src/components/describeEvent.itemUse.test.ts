import { describe, expect, it } from 'vitest'
import type { BuffEffectKind, ServerEvent } from 'shared'

import { describeEquipEvent } from './describeEquipEvent'
import { describeEvent } from './describeEvent'

// 아이템 사용 결과 와이어(v28, #205 OQ1)의 로그 문구(T12.3). 원문은 print 인자에서 앞뒤 `\n`만 빼고, 안쪽 `\n` 조각은
// 앞뒤 공백을 다듬어 공백 하나로 잇는다. `%M`·`%I`·`%1i`는 이름, 이름 뒤 조사는 받침에 맞춰 `이/가`·`을/를`에서 고른다.
// - magic:cast: delivery·notice가 원본 문구를 가르는 칸만 아이템 문구로 그리고, 나머지(서버 키 cast = 필드 생략)는
//   CAST 문구를 그대로 쓴다 — 원본이 `how == CAST || SCROLL || WAND`로 같은 출력을 내는 칸이다.
// - 비효과 결과(item:consumed·item:bounced 사용 action·item:observed drink)는 원본 소비·튕김 문구다.

type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>
/** delivery를 실을 수 있는 outcome — mage-only는 아이템 경로에서 나오지 않아 필드가 없다. */
type DeliverableCast = Exclude<MagicCastEvent, { outcome: 'mage-only' }>
type RestoredCast = Extract<MagicCastEvent, { outcome: 'restored' }>
type BuffedCast = Extract<MagicCastEvent, { outcome: 'buffed' }>

const RESTORED: RestoredCast = {
  type: 'magic:cast',
  outcome: 'restored',
  spellName: '회복',
  target: { kind: 'self' },
  effect: { kind: 'heal', amount: 5 },
}
const BUFFED: BuffedCast = {
  type: 'magic:cast',
  outcome: 'buffed',
  spellName: '축복',
  target: { kind: 'self' },
  effect: 'bless',
  extended: false,
}
const SELF_HIT: Extract<MagicCastEvent, { outcome: 'self' }> = {
  type: 'magic:cast',
  outcome: 'self',
  spellName: '화염',
  damage: 7,
  clampedToOne: false,
}

const CAST_EVENTS: ReadonlyArray<readonly [string, DeliverableCast]> = [
  [
    'hit',
    {
      type: 'magic:cast',
      outcome: 'hit',
      spellName: '화염',
      targetName: '고블린',
      damage: 12,
      killed: false,
      targetHealth: { cells: 8, tier: 'yellow' },
    },
  ],
  ['self', SELF_HIT],
  ['failed', { type: 'magic:cast', outcome: 'failed', spellName: '화염' }],
  ['restored', RESTORED],
  [
    'debuffed',
    {
      type: 'magic:cast',
      outcome: 'debuffed',
      spellName: '실명',
      targetName: '고블린',
      effect: 'blind',
      resisted: false,
    },
  ],
  ['buffed', BUFFED],
]

describe('describeEvent 아이템 경로 magic:cast — notice 생략은 CAST 문구', () => {
  it.each(CAST_EVENTS)('%s는 두루마리·막대 delivery에서 CAST 문구와 같다', (_label, event) => {
    const castText = describeEvent(event)
    expect(describeEvent({ ...event, delivery: 'scroll' })).toBe(castText)
    expect(describeEvent({ ...event, delivery: 'wand' })).toBe(castText)
  })

  it('물약 실패(failed)도 CAST 실패 문구와 같다', () => {
    expect(
      describeEvent({
        type: 'magic:cast',
        outcome: 'failed',
        spellName: '회복',
        delivery: 'potion',
      }),
    ).toBe('당신의 주문이 실패했습니다.')
  })
})

describe('describeEvent 물약 공격 주문 자기 대상(magic1.c:1004-1005)', () => {
  it('독을 먹은 문구와 피해량을 잇는다', () => {
    expect(describeEvent({ ...SELF_HIT, delivery: 'potion' })).toBe(
      '윽.. 당신은 독을 먹었습니다. 몸에 힘이 빠져나가는 것이 느껴집니다. 으~~~ 이러면 안되는데.... ' +
        '7만큼의 체력이 떨어졌습니다.',
    )
  })

  it('HP가 1에서 멈췄으면 원본 클램프 문구(:1011)를 붙인다', () => {
    expect(describeEvent({ ...SELF_HIT, clampedToOne: true, delivery: 'potion' })).toBe(
      '윽.. 당신은 독을 먹었습니다. 몸에 힘이 빠져나가는 것이 느껴집니다. 으~~~ 이러면 안되는데.... ' +
        '7만큼의 체력이 떨어졌습니다. !! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!',
    )
  })
})

describe('describeEvent 지원 주문 아이템 문구(notice item·itemAfflicted·silent)', () => {
  const restored = (
    spellName: string,
    effect: RestoredCast['effect'],
    notice: NonNullable<RestoredCast['notice']>,
  ): RestoredCast => ({ ...RESTORED, spellName, effect, delivery: 'potion', notice })

  it.each<readonly [string, RestoredCast, string]>([
    [
      '회복 (magic2.c:96)',
      restored('회복', { kind: 'heal', amount: 4 }, 'item'),
      '당신의 체력이 향상되었습니다.',
    ],
    [
      '원기회복 (magic2.c:538)',
      restored('원기회복', { kind: 'heal', amount: 9 }, 'item'),
      '몸의 체력이 많이 회복되었습니다.',
    ],
    [
      '완치 (magic5.c:302)',
      restored('완치', { kind: 'fullHeal' }, 'item'),
      '갑자기 몸이 펴지면서 몸의 체력이 최고의 상태로 올라갑니다. "이야~~얍.. 힘이 넘친다."',
    ],
    [
      '해독 중독 아님 (magic2.c:226)',
      restored('해독', { kind: 'cure', status: 'poison' }, 'item'),
      '해독에 실패하셨습니다.',
    ],
    [
      '해독 중독 (magic2.c:224)',
      restored('해독', { kind: 'cure', status: 'poison' }, 'itemAfflicted'),
      '독기운이 중화되는 것을 느낄 수 있습니다.',
    ],
    [
      '치료 (magic7.c:580)',
      restored('치료', { kind: 'cure', status: 'disease' }, 'item'),
      '당신의 병이 해소되어 몸이 거뜬해집니다.',
    ],
    [
      '개안술 (magic8.c:127)',
      restored('개안술', { kind: 'cure', status: 'blind' }, 'item'),
      '약을 먹자 당신 눈에 걸린 주술이 스르르 풀리는 것을 느낍니다.',
    ],
    [
      '도력반 도력 회복 (magic3.c:588)',
      restored('도력반', { kind: 'restore', amount: 3, manaRestored: true }, 'item'),
      '온몸에 진동이 일어나면서 도력이 충만합니다.',
    ],
    [
      '도력반 도력 실패 (magic3.c:601)',
      restored('도력반', { kind: 'restore', amount: 3, manaRestored: false }, 'item'),
      '도력 회복에 실패했습니다!!',
    ],
  ])('%s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it('막대 회복 자기 대상도 아이템 문구다(magic2.c:94-97 else 갈래)', () => {
    expect(
      describeEvent({ ...restored('회복', { kind: 'heal', amount: 2 }, 'item'), delivery: 'wand' }),
    ).toBe('당신의 체력이 향상되었습니다.')
  })

  it('silent(도력반 두루마리)는 로그 줄을 쓰지 않는다', () => {
    expect(
      describeEvent({
        ...restored('도력반', { kind: 'restore', amount: 3, manaRestored: true }, 'silent'),
        delivery: 'scroll',
      }),
    ).toBeNull()
  })

  it('heal 효과인데 아이템 문구가 없는 주문(전회복)은 CAST 문구로 둔다', () => {
    const event = restored('전회복', { kind: 'heal', amount: 6 }, 'item')
    expect(describeEvent(event)).toBe(
      describeEvent({ ...RESTORED, spellName: '전회복', effect: { kind: 'heal', amount: 6 } }),
    )
  })
})

describe('describeEvent 버프 아이템 문구', () => {
  const buffed = (
    effect: BuffEffectKind,
    notice: NonNullable<BuffedCast['notice']>,
    target: BuffedCast['target'] = { kind: 'self' },
  ): BuffedCast => ({ ...BUFFED, effect, target, delivery: 'potion', notice })

  // A군 물약 자기 대상 — `else if(how == POTION)` 갈래 문구.
  it.each<readonly [BuffEffectKind, string]>([
    ['protection', '빛의 수호령들이 당신 주위를 둘러싸며 방어의 진을 형성했습니다.'],
    ['bless', '하늘에서 천수광이 내려와 성스런 기운들로 몸을 휘감습니다.'],
    ['invisibility', '당신의 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.'],
    ['detectInvisible', '.갑자기 두눈에 푸른광안이 떠오르며 숨어있는 자들을 볼수 있게 되었습니다.'],
    ['detectMagic', '갑자기 두눈에 은빛광안이 떠오르며 주술에 관한 안목이 넓어졌습니다.'],
  ])('A군 %s 물약(notice item)', (effect, expected) => {
    expect(describeEvent(buffed(effect, 'item'))).toBe(expected)
  })

  // B군 비CAST 시전자 문구 — 자기 대상과 타인 대상(%M = 대상 이름).
  it.each<readonly [BuffEffectKind, string, string]>([
    ['levitate', '당신의 몸이 공중으로 살짝 떠오릅니다.', '가람이 떠다니기 시작합니다.'],
    [
      'resistFire',
      '갑자기 오행중 수의 수호령들이 나타나 당신주위에 진을 형성합니다.',
      '오행중 수의 수호령들이 나타나 가람의 주위에 진을 형성합니다.',
    ],
    [
      'fly',
      '당신의 몸이 하늘로 떠오르며 날수 있습니다!',
      '가람의 몸이 하늘로 떠오르며 날기 시작합니다.',
    ],
    [
      'resistMagic',
      '갑자기 땅속에서 오행중 금의 수호령들이 올라와 보마진을 형성합니다.',
      '땅속에서 금의 수호령들이 올라와 가람의 주위에 보마진을 형성합니다.',
    ],
    [
      'knowAlignment',
      '당신은 선악을 감지할 수 있는 식별력이 높아졌습니다.',
      '가람이 선악을 감지할 수 있는 식별력이 높아졌습니다.',
    ],
    [
      'resistCold',
      '당신의 주위에 오행중 화의 수호령들이 진을 형성하며 주위를 둘러쌉니다.',
      '가람의 주위에 화의 수호령들이 진을 형성하며 주위를 둘러쌉니다.',
    ],
    [
      'breatheWater',
      '당신의 가슴이 평소보다 두배나 커져 물속에서 오랫동안 견딜수 있을 것 같습니다.',
      '가람의 가슴이 평소보다 두배 커져 물속에서 오랫동안 견딜수 있을 것 같습니다.',
    ],
    [
      'earthShield',
      '땅에서 오행중 토의 수호령들이 올라와 당신주위에 진을 형성합니다.',
      '땅에서 오행중 토의 수호령들이 올라와 가람의 주위에 진을 형성합니다.',
    ],
  ])('B군 %s(notice itemAnnounced) 자기·타인', (effect, self, other) => {
    expect(describeEvent(buffed(effect, 'itemAnnounced'))).toBe(self)
    expect(
      describeEvent({
        ...buffed(effect, 'itemAnnounced', { kind: 'player', name: '가람' }),
        delivery: 'scroll',
      }),
    ).toBe(other)
  })

  it('물약 문구가 없는 조합(타인 대상 notice item)은 CAST 문구로 둔다', () => {
    const target = { kind: 'player', name: '가람' } as const
    expect(describeEvent(buffed('protection', 'item', target))).toBe(
      describeEvent({ ...BUFFED, effect: 'protection', target }),
    )
  })
})

describe('describeEvent 디버프 아이템 문구', () => {
  it('silent(백치술 두루마리)는 로그 줄을 쓰지 않는다', () => {
    expect(
      describeEvent({
        type: 'magic:cast',
        outcome: 'debuffed',
        spellName: '백치술',
        targetName: '고블린',
        effect: 'drainExp',
        resisted: false,
        delivery: 'scroll',
        notice: 'silent',
      }),
    ).toBeNull()
  })
})

describe('describeEvent 아이템 사용 비효과 결과', () => {
  it.each<readonly [ServerEvent, string]>([
    [
      { type: 'item:consumed', action: 'drink', itemName: '회복약' },
      // magic1.c:589·651
      '당신은 회복약을 먹었습니다.',
    ],
    [
      { type: 'item:consumed', action: 'read', itemName: '화염서' },
      // magic1.c:457·480
      '모든 것을 읽고 나자 화염서의 형체가 먼지로 변하면서 바람과 함께 사라져 버렸습니다.',
    ],
    [
      { type: 'item:bounced', action: 'drink', itemName: '회복약' },
      // magic1.c:618
      '회복약이 당신의 손안에서 타버립니다.',
    ],
    [
      { type: 'item:bounced', action: 'read', itemName: '화염서' },
      // magic1.c:423 — 소비 문구와 같은 원문이다.
      '모든 것을 읽고 나자 화염서의 형체가 먼지로 변하면서 바람과 함께 사라져 버렸습니다.',
    ],
    [
      { type: 'item:bounced', action: 'zap', itemName: '지팡이' },
      // magic1.c:727
      '지팡이의 수명이 다한 듯 수증기처럼 증발해 버렸습니다.',
    ],
  ])('%j', (event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it.each(['drink', 'read', 'zap'] as const)(
    'item:bounced %s는 착용 튕김과 같은 표 한 곳에서 그려 describeEquipEvent도 같은 문구를 낸다',
    (action) => {
      const event: ServerEvent = { type: 'item:bounced', action, itemName: '회복약' }
      expect(describeEquipEvent(event)).toBe(describeEvent(event))
    },
  )

  it('item:observed drink는 방 소비 문구다(magic1.c:590·652)', () => {
    const event: ServerEvent = {
      type: 'item:observed',
      actor: { characterId: 'c2', name: '무한도사' },
      action: 'drink',
      itemNames: ['회복약'],
      containerName: null,
      amount: null,
      wearflag: null,
    }
    expect(describeEvent(event)).toBe('무한도사가 회복약을 먹었습니다.')
  })
})
