// 추천할 대상의 표(web-client-suggestions 스펙 §3.1 「대상」). 기대값은 리터럴로 적는다.
import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil.js'
import {
  makeCreatures,
  makeEmptyRoom,
  talkPartner,
  type CreatureSpec,
} from '../test/roomFixtures.testutil.js'
import type { InventoryState } from '../transport/inventoryState.js'
import type { RoomState } from '../transport/roomState.js'
import {
  suggestionTargets,
  type SuggestionTarget,
  type SuggestionTargetKind,
  type SuggestionTargetSources,
} from './suggestionTargets.js'

const SELF = 'self'

type Carried = InventoryState[number]

function creatures(...specs: readonly CreatureSpec[]): RoomState['creatures'] {
  return makeCreatures(specs)
}

function items(...names: readonly string[]): RoomState['items'] {
  return names.map((name, i) => ({ instanceId: `i${String(i)}`, name }))
}

/** `나`가 본인이다. */
function occupants(...names: readonly string[]): RoomState['occupants'] {
  return names.map((name) => ({ characterId: name === '나' ? SELF : `c-${name}`, name }))
}

function carried(name: string, overrides: Partial<Carried> = {}): Carried {
  return makeItemView({ id: `o-${name}`, name, ...overrides })
}

function targetsOf(sources: Partial<SuggestionTargetSources>): readonly SuggestionTarget[] {
  return suggestionTargets({ room: null, inventory: null, selfCharacterId: SELF, ...sources })
}

function ofKind(
  kind: SuggestionTargetKind,
  sources: Partial<SuggestionTargetSources>,
): readonly SuggestionTarget[] {
  return targetsOf(sources).filter((target) => target.kind === kind)
}

function labelsAndCallWords(targets: readonly SuggestionTarget[]): readonly (readonly string[])[] {
  return targets.map(({ label, callWord }) => [label, callWord])
}

const WIMPY: SuggestionTarget = {
  kind: 'wimpy',
  label: '도망수치',
  callWord: '도망수치',
  actions: [
    { label: '50 설정', text: '도망수치 50 설정' },
    { label: '100 설정', text: '도망수치 100 설정' },
    { label: '150 설정', text: '도망수치 150 설정' },
    { label: '해제', text: '도망수치 해제' },
  ],
}

describe('종류마다의 동작', () => {
  it('몬스터는 공격, 봐', () => {
    expect(
      ofKind('creature', { room: makeEmptyRoom({ creatures: creatures('늙은 해적') }) }),
    ).toStrictEqual([
      {
        kind: 'creature',
        label: '늙은 해적',
        callWord: '늙은',
        actions: [
          { label: '공격', text: '늙은 공격' },
          { label: '봐', text: '늙은 봐' },
        ],
      },
    ])
  })

  it('이야기 상대는 대화, 봐', () => {
    expect(
      ofKind('creature', {
        room: makeEmptyRoom({ creatures: creatures(talkPartner('계석치무')) }),
      }),
    ).toStrictEqual([
      {
        kind: 'creature',
        label: '계석치무',
        callWord: '계석치무',
        actions: [
          { label: '대화', text: '계석치무 대화' },
          { label: '봐', text: '계석치무 봐' },
        ],
      },
    ])
  })

  it('사람은 봐, 따라', () => {
    expect(
      ofKind('person', { room: makeEmptyRoom({ occupants: occupants('타이') }) }),
    ).toStrictEqual([
      {
        kind: 'person',
        label: '타이',
        callWord: '타이',
        actions: [
          { label: '봐', text: '타이 봐' },
          { label: '따라', text: '타이 따라' },
        ],
      },
    ])
  })

  it('착용 동사와 사용 동사가 없는 소지품은 봐, 버려', () => {
    expect(ofKind('carried', { inventory: [carried('녹슨 검')] })).toStrictEqual([
      {
        kind: 'carried',
        label: '녹슨 검',
        callWord: '녹슨',
        actions: [
          { label: '봐', text: '녹슨 봐' },
          { label: '버려', text: '녹슨 버려' },
        ],
      },
    ])
  })

  it.each([
    ['drink', '마셔'],
    ['read', '읽어'],
    ['zap', '사용'],
  ] as const)('사용 동사가 %s인 소지품은 봐와 버려 사이에 %s', (useVerb, verb) => {
    const [target] = ofKind('carried', { inventory: [carried('붉은 것', { useVerb })] })
    expect(target?.actions).toStrictEqual([
      { label: '봐', text: '붉은 봐' },
      { label: verb, text: `붉은 ${verb}` },
      { label: '버려', text: '붉은 버려' },
    ])
  })

  it.each([
    ['wear', '입어'],
    ['wield', '무장'],
    ['hold', '쥐어'],
  ] as const)('착용 동사가 %s인 소지품은 봐와 버려 사이에 %s', (equipVerb, verb) => {
    const [target] = ofKind('carried', { inventory: [carried('붉은 것', { equipVerb })] })
    expect(target?.actions).toStrictEqual([
      { label: '봐', text: '붉은 봐' },
      { label: verb, text: `붉은 ${verb}` },
      { label: '버려', text: '붉은 버려' },
    ])
  })

  it('착용 동사와 사용 동사가 모두 있으면 착용 동사가 먼저다', () => {
    const inventory = [carried('붉은 것', { equipVerb: 'wield', useVerb: 'drink' })]
    expect(ofKind('carried', { inventory })[0]?.actions).toStrictEqual([
      { label: '봐', text: '붉은 봐' },
      { label: '무장', text: '붉은 무장' },
      { label: '마셔', text: '붉은 마셔' },
      { label: '버려', text: '붉은 버려' },
    ])
  })

  it('방의 사물은 봐, 주워', () => {
    expect(
      ofKind('roomItem', { room: makeEmptyRoom({ items: items('낡은 상자') }) }),
    ).toStrictEqual([
      {
        kind: 'roomItem',
        label: '낡은 상자',
        callWord: '낡은',
        actions: [
          { label: '봐', text: '낡은 봐' },
          { label: '주워', text: '낡은 주워' },
        ],
      },
    ])
  })

  it('도망수치는 방과 소지품이 없어도 하나 있다', () => {
    expect(targetsOf({})).toStrictEqual([WIMPY])
  })
})

it('몬스터, 사람, 소지품, 사물, 도망수치의 순서다', () => {
  const targets = targetsOf({
    room: makeEmptyRoom({
      items: items('상자'),
      occupants: occupants('타이'),
      creatures: creatures('들쥐', '해적'),
    }),
    inventory: [carried('단검')],
  })
  expect(targets.map(({ label }) => label)).toStrictEqual([
    '들쥐',
    '해적',
    '타이',
    '단검',
    '상자',
    '도망수치',
  ])
})

describe('이름과 부름말', () => {
  it('같은 이름의 몬스터는 둘째부터 이름과 부름말에 번호를 붙인다', () => {
    const targets = ofKind('creature', {
      room: makeEmptyRoom({ creatures: creatures('늙은 해적', '늙은 해적') }),
    })
    expect(labelsAndCallWords(targets)).toStrictEqual([
      ['늙은 해적', '늙은'],
      ['늙은 해적 2', '늙은 2'],
    ])
    expect(targets[1]?.actions).toStrictEqual([
      { label: '공격', text: '늙은 2 공격' },
      { label: '봐', text: '늙은 2 봐' },
    ])
  })

  // 이름이 같은 몬스터와 이야기 상대가 한 방에 섞인 경우를 만든 목록이다.
  it('이야기 상대와 몬스터를 받은 차례대로 두고 번호를 함께 센다', () => {
    const targets = ofKind('creature', {
      room: makeEmptyRoom({
        creatures: creatures(talkPartner('계석치무'), '계석치무', talkPartner('계석치무')),
      }),
    })
    expect(targets.map(({ label, actions }) => [label, actions])).toStrictEqual([
      [
        '계석치무',
        [
          { label: '대화', text: '계석치무 대화' },
          { label: '봐', text: '계석치무 봐' },
        ],
      ],
      [
        '계석치무 2',
        [
          { label: '공격', text: '계석치무 2 공격' },
          { label: '봐', text: '계석치무 2 봐' },
        ],
      ],
      [
        '계석치무 3',
        [
          { label: '대화', text: '계석치무 3 대화' },
          { label: '봐', text: '계석치무 3 봐' },
        ],
      ],
    ])
  })

  it('이름의 번호는 전체 이름으로, 부름말의 번호는 단어로 시작하는 이름으로 센다', () => {
    const targets = ofKind('creature', {
      room: makeEmptyRoom({ creatures: creatures('해적선장', '해적', '늙은 해적', '해적') }),
    })
    expect(labelsAndCallWords(targets)).toStrictEqual([
      ['해적선장', '해적선장'],
      ['해적', '해적 2'],
      ['늙은 해적', '늙은'],
      ['해적 2', '해적 3'],
    ])
  })

  it('사람의 부름말은 번호 없는 이름이고, 봐와 따라의 번호는 본인도 센다', () => {
    const room = makeEmptyRoom({
      occupants: [
        { characterId: SELF, name: '타이거' },
        { characterId: 'c1', name: '타이' },
      ],
    })
    expect(ofKind('person', { room })).toStrictEqual([
      {
        kind: 'person',
        label: '타이',
        callWord: '타이',
        actions: [
          { label: '봐', text: '타이 2 봐' },
          { label: '따라', text: '타이 2 따라' },
        ],
      },
    ])
  })

  it('착용한 장비는 넣지 않고 번호에도 세지 않는다', () => {
    const inventory = [carried('녹슨 투구', { equipped: true, slot: 1 }), carried('녹슨 검')]
    expect(labelsAndCallWords(ofKind('carried', { inventory }))).toStrictEqual([
      ['녹슨 검', '녹슨'],
    ])
  })

  it('같은 이름의 소지품은 첫 하나만 있고, 뺀 것도 번호에 센다', () => {
    const inventory = [
      carried('녹슨 검', { id: 'o1' }),
      carried('녹슨 검', { id: 'o2' }),
      carried('녹슨 창'),
    ]
    expect(labelsAndCallWords(ofKind('carried', { inventory }))).toStrictEqual([
      ['녹슨 검', '녹슨'],
      ['녹슨 창', '녹슨 3'],
    ])
  })

  it('같은 이름의 사물은 첫 하나만 있고, 뺀 것도 번호에 센다', () => {
    const room = makeEmptyRoom({ items: items('낡은 상자', '낡은 상자', '낡은 책') })
    expect(labelsAndCallWords(ofKind('roomItem', { room }))).toStrictEqual([
      ['낡은 상자', '낡은'],
      ['낡은 책', '낡은 3'],
    ])
  })

  it('소지품과 사물의 이름이 같으면 둘 다 있고 번호는 따로 센다', () => {
    const targets = targetsOf({
      room: makeEmptyRoom({ items: items('단검') }),
      inventory: [carried('단검')],
    })
    expect(targets.map(({ kind, callWord }) => [kind, callWord])).toStrictEqual([
      ['carried', '단검'],
      ['roomItem', '단검'],
      ['wimpy', '도망수치'],
    ])
  })
})

describe('우체국에 있는 사람', () => {
  const LOOK = { label: '봐', text: '타이 봐' }
  const FOLLOW = { label: '따라', text: '타이 따라' }
  const postOffice = (overrides: Partial<RoomState>) =>
    makeEmptyRoom({ services: ['post'], ...overrides })

  it('봐, 따라 뒤에 편지보내기가 있다', () => {
    const room = postOffice({ occupants: occupants('나', '타이') })
    expect(ofKind('person', { room })).toStrictEqual([
      {
        kind: 'person',
        label: '타이',
        callWord: '타이',
        actions: [LOOK, FOLLOW, { label: '편지보내기', text: '타이 편지보내기' }],
      },
    ])
  })

  // 받는 사람은 이름 전체로 찾는다.
  it('봐와 따라에 번호가 붙는 사람도 편지의 글에는 번호가 없다', () => {
    const room = postOffice({
      occupants: [
        { characterId: SELF, name: '타이거' },
        { characterId: 'c1', name: '타이' },
      ],
    })
    expect(ofKind('person', { room }).map(({ actions }) => actions)).toStrictEqual([
      [
        { label: '봐', text: '타이 2 봐' },
        { label: '따라', text: '타이 2 따라' },
        { label: '편지보내기', text: '타이 편지보내기' },
      ],
    ])
  })

  it('영문 대문자가 든 이름은 봐와 따라로 부를 수 없어 편지보내기만 있다', () => {
    const room = postOffice({ occupants: occupants('Narae') })
    expect(ofKind('person', { room })).toStrictEqual([
      {
        kind: 'person',
        label: 'Narae',
        callWord: 'Narae',
        actions: [{ label: '편지보내기', text: 'Narae 편지보내기' }],
      },
    ])
  })

  it.each<[string, RoomState['services']]>([
    ['시설이 없는 방', []],
    ['다른 시설만 있는 방', ['shop', 'bank', 'board', 'pawn', 'repair']],
  ])('%s에는 편지보내기가 없고 영문 대문자가 든 이름은 대상이 아니다', (_name, services) => {
    const room = makeEmptyRoom({ services, occupants: occupants('타이', 'Narae') })
    expect(ofKind('person', { room }).map(({ label, actions }) => [label, actions])).toStrictEqual([
      ['타이', [LOOK, FOLLOW]],
    ])
  })

  it.each<[string, RoomState['services'], readonly string[]]>([
    ['우체국이면 봐, 따라, 편지보내기다', ['post'], ['봐', '따라', '편지보내기']],
    ['우체국이 아니면 봐, 따라다', [], ['봐', '따라']],
  ])('영문 소문자만 쓴 이름은 %s', (_name, services, verbs) => {
    const room = makeEmptyRoom({ services, occupants: occupants('narae') })
    expect(ofKind('person', { room }).map(({ actions }) => actions)).toStrictEqual([
      verbs.map((verb) => ({ label: verb, text: `narae ${verb}` })),
    ])
  })

  it('이름에 공백이 있으면 봐, 따라뿐이다', () => {
    const room = postOffice({ occupants: occupants('타이 손') })
    expect(ofKind('person', { room }).map(({ actions }) => actions)).toStrictEqual([[LOOK, FOLLOW]])
  })

  it.each(['타;이', '30'])('글로 부를 수 없는 이름(%s)과 본인은 대상이 아니다', (name) => {
    expect(ofKind('person', { room: postOffice({ occupants: occupants('나', name) }) })).toEqual([])
  })

  it.each(['dark', 'blind'] as const)('%s: 가려진 우체국에는 사람이 없다', (obscured) => {
    const room = postOffice({ occupants: occupants('타이', 'Narae'), obscured })
    expect(ofKind('person', { room })).toEqual([])
  })
})

describe('부를 수 없는 이름', () => {
  it.each(['30 백금 조각들', ' '])('부를 수 있는 동작이 없는 대상(%j)은 뺀다', (name) => {
    const room = makeEmptyRoom({
      creatures: creatures(name),
      occupants: occupants(name),
      items: items(name),
    })
    expect(targetsOf({ room, inventory: [carried(name)] })).toStrictEqual([WIMPY])
  })

  it('뺀 대상 뒤의 대상은 그대로 있다', () => {
    const room = makeEmptyRoom({ items: items('30 백금 조각들', '상자') })
    expect(labelsAndCallWords(ofKind('roomItem', { room }))).toStrictEqual([['상자', '상자']])
  })

  it('부를 수 없는 동작만 뺀다', () => {
    const room = makeEmptyRoom({ items: items('모두 검') })
    const targets = targetsOf({ room, inventory: [carried('백냥 주머니')] })
    expect(targets.map(({ label, actions }) => [label, actions])).toStrictEqual([
      ['백냥 주머니', [{ label: '봐', text: '백냥 봐' }]],
      ['모두 검', [{ label: '봐', text: '모두 봐' }]],
      ['도망수치', WIMPY.actions],
    ])
  })

  it('모두로 시작하는 이름에는 입어가 없다. 전체를 입는 명령이 된다', () => {
    const inventory = [carried('모두 갑옷', { equipVerb: 'wear' })]
    expect(ofKind('carried', { inventory })[0]?.actions).toStrictEqual([
      { label: '봐', text: '모두 봐' },
    ])
  })

  it('모두의 검은 부를 수 있어 남는다', () => {
    const room = makeEmptyRoom({ items: items('모두의 검') })
    expect(ofKind('roomItem', { room }).map(({ actions }) => actions)).toStrictEqual([
      [
        { label: '봐', text: '모두의 봐' },
        { label: '주워', text: '모두의 주워' },
      ],
    ])
  })
})

describe('볼 수 없는 방', () => {
  const inventory = [carried('단검')]
  const contents = {
    creatures: creatures('들쥐'),
    occupants: occupants('나', '타이'),
    items: items('상자'),
  }

  it.each<[string, RoomState | null]>([
    ['방이 없으면', null],
    ['어두우면', makeEmptyRoom({ ...contents, obscured: 'dark' })],
    ['눈이 멀었으면', makeEmptyRoom({ ...contents, obscured: 'blind' })],
  ])('%s 방의 대상은 없고 소지품과 도망수치는 남는다', (_title, room) => {
    expect(targetsOf({ room, inventory }).map(({ kind }) => kind)).toStrictEqual([
      'carried',
      'wimpy',
    ])
  })
})
