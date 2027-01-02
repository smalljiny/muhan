import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { makeRoom } from '../test/roomFixtures.testutil'
import { describeLookEvent } from './describeLookEvent'

// 봐(look) 결과·관찰 통지 문구 표(info-look-target 스펙 §3.2·§3.3, 계획 P2·P3). 원문 줄 번호는
// legacy/muhan/src/command2.c(c2)·creature.c(consider)·room.c(display_rom)다.

type LookEvent = Extract<ServerEvent, { type: 'info:result'; action: 'look' }>
type RoomLook = Extract<LookEvent, { kind: 'room' }>
type ItemLook = Extract<LookEvent, { kind: 'item' }>
type CreatureLook = Extract<LookEvent, { kind: 'creature' }>

const SELF_ID = 'c1'

function roomLook(view: Partial<RoomLook['view']> = {}): RoomLook {
  return {
    type: 'info:result',
    action: 'look',
    kind: 'room',
    view: makeRoom({
      name: '광장',
      longDesc: '넓은 광장입니다.',
      exits: ['북', '남'],
      occupants: [
        { characterId: SELF_ID, name: '용사' },
        { characterId: 'c2', name: '무한도사' },
        { characterId: 'c3', name: '나그네' },
      ],
      creatures: [
        { instanceId: 'm1', name: '노동자', level: 3, unkillable: false },
        { instanceId: 'm2', name: '노동자', level: 3, unkillable: false },
      ],
      items: [
        { instanceId: 'i1', name: '단검' },
        { instanceId: 'i2', name: '횃불' },
      ],
      ...view,
    }),
  }
}

function itemLook(fields: Partial<ItemLook> = {}): ItemLook {
  return {
    type: 'info:result',
    action: 'look',
    kind: 'item',
    name: '장검',
    description: '잘 벼려진 장검입니다.',
    goodGlow: false,
    evilGlow: false,
    contents: null,
    weaponClass: null,
    condition: null,
    ...fields,
  }
}

function creatureLook(fields: Partial<CreatureLook> = {}): CreatureLook {
  return {
    type: 'info:result',
    action: 'look',
    kind: 'creature',
    subject: 'monster',
    name: '노동자',
    mirror: false,
    male: true,
    description: '억세보이는 노동자가 서있습니다.',
    glow: null,
    wound: null,
    angry: false,
    fighting: null,
    consider: 0,
    equipment: [],
    ...fields,
  }
}

function lines(event: ServerEvent, self: string | null = SELF_ID): string[] {
  const text = describeLookEvent(event, self)
  expect(text).toBeDefined()
  return (text as string).split('\n')
}

describe('describeLookEvent 방(room) — display_rom 줄 순서(P3)', () => {
  it('모든 값이 있으면 이름·빈 줄·설명·출구·사람·몬스터·아이템 순서로 그린다', () => {
    expect(lines(roomLook())).toEqual([
      '== 광장 ==',
      '',
      '넓은 광장입니다.',
      '[ 출구 : 북, 남 ]',
      '무한도사, 나그네님이 서 있습니다.',
      '노동자',
      '노동자',
      '단검, 횃불이 놓여져 있습니다.',
    ])
  })

  it('빈 이름은 `== 이름 없는 곳 ==`으로 쓴다', () => {
    expect(lines(roomLook({ name: '' }))[0]).toBe('== 이름 없는 곳 ==')
  })

  it('빈 설명은 설명 줄을 생략한다', () => {
    expect(lines(roomLook({ longDesc: '' })).slice(0, 3)).toEqual([
      '== 광장 ==',
      '',
      '[ 출구 : 북, 남 ]',
    ])
  })

  it('출구가 없으면 `[ 출구 : 없음  ]`(없음 뒤 공백 둘, room.c:579)이다', () => {
    expect(lines(roomLook({ exits: [] }))[3]).toBe('[ 출구 : 없음  ]')
  })

  it('본인만 있는 방은 사람 줄을 생략한다', () => {
    const text = lines(roomLook({ occupants: [{ characterId: SELF_ID, name: '용사' }] }))
    expect(text.some((line) => line.endsWith('님이 서 있습니다.'))).toBe(false)
    expect(text[4]).toBe('노동자')
  })

  it('점유자가 없는 방도 사람 줄을 생략한다', () => {
    const text = lines(roomLook({ occupants: [] }))
    expect(text.some((line) => line.endsWith('님이 서 있습니다.'))).toBe(false)
  })

  it('몬스터가 없으면 몬스터 줄이 없다', () => {
    expect(lines(roomLook({ creatures: [] })).slice(5)).toEqual(['단검, 횃불이 놓여져 있습니다.'])
  })

  it('아이템이 없으면 아이템 줄을 생략한다', () => {
    const text = lines(roomLook({ items: [] }))
    expect(text.at(-1)).toBe('노동자')
    expect(text).toHaveLength(7)
  })

  it('관찰자 본인(selfCharacterId)만 사람 줄에서 뺀다', () => {
    expect(lines(roomLook())[4]).toBe('무한도사, 나그네님이 서 있습니다.')
  })

  it('selfCharacterId가 null이면 점유자를 모두 쓴다', () => {
    expect(lines(roomLook(), null)[4]).toBe('용사, 무한도사, 나그네님이 서 있습니다.')
  })

  it('빈 방(설명·출구·사람·몬스터·아이템 모두 없음)은 이름·빈 줄·출구 없음만 남는다', () => {
    const event = roomLook({ longDesc: '', exits: [], occupants: [], creatures: [], items: [] })
    expect(lines(event)).toEqual(['== 광장 ==', '', '[ 출구 : 없음  ]'])
  })
})

describe('describeLookEvent 방(room) — 가려진 방(room.c:542,544, D10)', () => {
  const hidden = { name: '', longDesc: '', exits: [], occupants: [], items: [], creatures: [] }

  it('blind면 실명 줄과 어둠 줄 두 줄을 \\n으로 잇는다', () => {
    expect(describeLookEvent(roomLook({ ...hidden, obscured: 'blind' }), SELF_ID)).toBe(
      '당신은 눈이 멀어 아무것도 볼 수 없습니다.\n너무 어두워서 볼 수가 없습니다.',
    )
  })

  it('dark면 어둠 줄 한 줄이다', () => {
    expect(describeLookEvent(roomLook({ ...hidden, obscured: 'dark' }), SELF_ID)).toBe(
      '너무 어두워서 볼 수가 없습니다.',
    )
  })
})

describe('describeLookEvent 아이템(item) — command2.c:121-157', () => {
  it('묘사만 있으면 한 줄이다(c2:122)', () => {
    expect(lines(itemLook())).toEqual(['잘 벼려진 장검입니다.'])
  })

  it('빈 묘사는 `특별한 점이 없습니다.`(c2:124)', () => {
    expect(lines(itemLook({ description: '' }))).toEqual(['특별한 점이 없습니다.'])
  })

  it('푸른 광채(c2:128)와 붉은 광채(c2:130)를 순서대로 쓴다', () => {
    expect(lines(itemLook({ goodGlow: true, evilGlow: true }))).toEqual([
      '잘 벼려진 장검입니다.',
      '푸른 광채가 뻗어 나오고 있습니다.',
      '붉은 광채가 뻗어 나오고 있습니다.',
    ])
    expect(lines(itemLook({ evilGlow: true }))[1]).toBe('붉은 광채가 뻗어 나오고 있습니다.')
  })

  it('내용물은 `내용물: a, b.`(c2:134-137), 빈 배열·null이면 생략한다', () => {
    expect(lines(itemLook({ contents: ['사과', '열쇠'] }))[1]).toBe('내용물: 사과, 열쇠.')
    expect(lines(itemLook({ contents: [] }))).toHaveLength(1)
    expect(lines(itemLook({ contents: null }))).toHaveLength(1)
  })

  it.each([
    ['sharp', "장검은 매우 날카로운 '도'입니다."],
    ['thrust', "장검은 매우 공격적인 '검'입니다."],
    ['pole', "장검은 날이 바짝 선 '창'입니다."],
    ['blunt', "장검은 매우 위력적인 '봉'입니다."],
    ['missile', "장검은 매우 강력하게 보이는 '궁'입니다."],
  ] as const)('무기 종류 %s → %s(c2:141-147)', (weaponClass, expected) => {
    expect(lines(itemLook({ weaponClass }))[1]).toBe(expected)
  })

  it('내구도 broken(c2:155)·worn(c2:157)', () => {
    expect(lines(itemLook({ condition: 'broken' }))[1]).toBe(
      '그것은 부서져 버렸거나 다 써버렸습니다.',
    )
    expect(lines(itemLook({ condition: 'worn' }))[1]).toBe('그것은 곧 부서질것 같습니다.')
  })

  it('모든 줄이 있으면 묘사·광채·내용물·무기·내구도 순서다', () => {
    const event = itemLook({
      description: '',
      goodGlow: true,
      evilGlow: false,
      contents: ['사과'],
      weaponClass: 'sharp',
      condition: 'worn',
    })
    expect(lines(event)).toEqual([
      '특별한 점이 없습니다.',
      '푸른 광채가 뻗어 나오고 있습니다.',
      '내용물: 사과.',
      "장검은 매우 날카로운 '도'입니다.",
      '그것은 곧 부서질것 같습니다.',
    ])
  })
})

describe('describeLookEvent 생물(creature) — command2.c:162-266', () => {
  it('몬스터 기본: 첫 줄(c2:174)·묘사(c2:185)·consider 0(creature.c:685)', () => {
    expect(lines(creatureLook())).toEqual([
      '당신은 노동자를 봅니다.',
      '억세보이는 노동자가 서있습니다.',
      '그는 당신과 꼭 맞는 상대입니다!',
    ])
  })

  it('거울이면 `당신은 거울을 들고 자신을 봅니다.`(c2:169)', () => {
    expect(lines(creatureLook({ mirror: true }))[0]).toBe('당신은 거울을 들고 자신을 봅니다.')
  })

  it('몬스터 빈 묘사는 `특별한 것은 보이지 않습니다.`(c2:187)', () => {
    expect(lines(creatureLook({ description: '' }))[1]).toBe('특별한 것은 보이지 않습니다.')
  })

  it('self·player 묘사는 `{그|그녀}는 {description}서 있습니다.`(c2:190·251)', () => {
    const self = creatureLook({ subject: 'self', name: '용사', mirror: true, description: '' })
    expect(lines(self)[1]).toBe('그는 서 있습니다.')
    const player = creatureLook({
      subject: 'player',
      name: '무한도사',
      male: false,
      description: '',
      consider: null,
    })
    expect(lines(player)).toEqual(['당신은 무한도사를 봅니다.', '그녀는 서 있습니다.'])
  })

  it('광채 red·blue(c2:194-199)', () => {
    expect(lines(creatureLook({ glow: 'red' }))[2]).toBe(
      '그에게서 붉은 광채가 뻗어 나오고 있습니다.',
    )
    expect(lines(creatureLook({ glow: 'blue', male: false }))[2]).toBe(
      '그녀에게서 푸른 광채가 뻗어 나오고 있습니다.',
    )
  })

  it.each([
    ['light', '그는 가벼운 상처를 입었습니다.'],
    ['several', '그는 여러군데 상처를 입었습니다.'],
    ['many', '그는 많은 상처를 입었습니다.'],
    ['serious', '그는 심각한 상처를 입었습니다.'],
    ['dying', '그는 죽기 직전입니다.'],
  ] as const)('부상 %s → %s(c2:201-215)', (wound, expected) => {
    expect(lines(creatureLook({ wound }))[2]).toBe(expected)
  })

  it('적의(c2:217)', () => {
    expect(lines(creatureLook({ angry: true }))[2]).toBe('그는 당신에게 매우 화가 난것 같습니다.')
  })

  it('교전 you(c2:221)·name(c2:224, 이름에 맞는 `과/와`)', () => {
    expect(lines(creatureLook({ fighting: { you: true } }))[2]).toBe('그는 당신과 싸우고 있습니다.')
    expect(lines(creatureLook({ fighting: { name: '무한도사' } }))[2]).toBe(
      '그는 무한도사와 싸우고 있습니다.',
    )
  })

  it.each([
    [-4, '그는 보자마자 도망가는것이 좋을겁니다.'],
    [-3, '당신은 그에게 쨉도 안됩니다.'],
    [-2, '그는 상대하기 힘들겠는데요?'],
    [-1, '그는 운이 좋으면 이길 수 있습니다..'],
    [0, '그는 당신과 꼭 맞는 상대입니다!'],
    [1, '그는 별 무리없이 이길 수 있습니다.'],
    [2, '그는 별로 힘 안들이고 이길수 있습니다.'],
    [3, '그는 손쉽게 상대할수 있습니다.'],
    [4, '그는 한방에 보낼수 있습니다.'],
  ])('consider %i → %s(creature.c:683-710)', (consider, expected) => {
    expect(lines(creatureLook({ consider })).at(-1)).toBe(expected)
  })

  it('consider 문구도 성별을 따른다', () => {
    expect(lines(creatureLook({ consider: -3, male: false })).at(-1)).toBe(
      '당신은 그녀에게 쨉도 안됩니다.',
    )
  })

  it('consider가 null(player)이면 줄을 생략한다', () => {
    const player = creatureLook({ subject: 'player', consider: null, description: '' })
    expect(lines(player)).toHaveLength(2)
  })

  it('장비는 WEAR_SLOT_ORDER 순서의 `[{label}] {name}`이다(command3.c:637-682)', () => {
    const event = creatureLook({
      subject: 'player',
      consider: null,
      equipment: [
        { slot: 19, name: '장검' },
        { slot: 0, name: '갑옷' },
        { slot: 6, name: '투구' },
        { slot: 9, name: '은반지' },
        { slot: 8, name: '금반지' },
      ],
    })
    expect(lines(event).slice(2)).toEqual([
      '[머리] 투구',
      '[몸] 갑옷',
      '[손가락] 금반지',
      '[손가락] 은반지',
      '[무기] 장검',
    ])
  })

  it('모든 줄이 있으면 첫 줄·묘사·광채·부상·적의·교전·consider·장비 순서다', () => {
    const event = creatureLook({
      glow: 'red',
      wound: 'dying',
      angry: true,
      fighting: { you: true },
      consider: 1,
      equipment: [{ slot: 17, name: '방패' }],
    })
    expect(lines(event)).toEqual([
      '당신은 노동자를 봅니다.',
      '억세보이는 노동자가 서있습니다.',
      '그에게서 붉은 광채가 뻗어 나오고 있습니다.',
      '그는 죽기 직전입니다.',
      '그는 당신에게 매우 화가 난것 같습니다.',
      '그는 당신과 싸우고 있습니다.',
      '그는 별 무리없이 이길 수 있습니다.',
      '[방패] 방패',
    ])
  })
})

describe('describeLookEvent 관찰 통지(info:observed)', () => {
  it('mirror면 거울 문구(c2:171)', () => {
    expect(
      describeLookEvent({ type: 'info:observed', actor: '용사', mirror: true, target: null }),
    ).toBe('용사가 거울을 들고 자신을 바라 봅니다.')
  })

  it('target이 있으면 `{actor}이/가 {target}을/를 봅니다.`(c2:176·239)', () => {
    expect(
      describeLookEvent({ type: 'info:observed', actor: '용사', mirror: false, target: '노동자' }),
    ).toBe('용사가 노동자를 봅니다.')
  })

  it('거울이 아닌데 target이 null이면 가려진 대상을 "누군가"로 쓴다(crt_str, misc.c:138-140)', () => {
    expect(
      describeLookEvent({ type: 'info:observed', actor: '용사', mirror: false, target: null }),
    ).toBe('용사가 누군가를 봅니다.')
  })
})

describe('describeLookEvent 위임 대상 아님', () => {
  it('look이 아닌 info:result와 다른 이벤트는 undefined다', () => {
    expect(
      describeLookEvent({ type: 'info:result', action: 'time', gameHour: 1, realTimeMs: 0 }),
    ).toBeUndefined()
    expect(describeLookEvent({ type: 'debug:echo:result', text: '퐁' })).toBeUndefined()
  })
})
