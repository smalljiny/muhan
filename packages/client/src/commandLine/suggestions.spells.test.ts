// 배운 주문의 추천(web-client-spell-drawer 스펙 §3.2). 기대값은 리터럴로 적는다.
import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil.js'
import {
  makeCreatures,
  makeEmptyRoom,
  talkPartner,
  type CreatureSpec,
} from '../test/roomFixtures.testutil.js'
import { BOLT, HEAL, makeSpell } from '../test/spellFixtures.testutil.js'
import type { KnownSpells } from '../transport/knownSpellsState.js'
import type { RoomState } from '../transport/roomState.js'
import type { CastTarget } from '../transport/wsClient.js'
import { suggestionsFor, type Suggestion, type Suggestions } from './suggestions.js'

interface World {
  readonly spells?: KnownSpells | null
  readonly creatures?: readonly CreatureSpec[]
  /** 본인 `나래`는 늘 맨 앞에 있다. */
  readonly people?: readonly string[]
  readonly carried?: readonly string[]
  readonly services?: RoomState['services']
  readonly obscured?: RoomState['obscured']
}

function suggest(text: string, world: World = {}): Suggestions {
  const {
    spells = [HEAL, BOLT],
    creatures = [],
    people = [],
    carried = [],
    services = [],
    obscured,
  } = world
  return suggestionsFor({
    text,
    room: makeEmptyRoom({
      creatures: makeCreatures(creatures),
      occupants: ['나래', ...people].map((name) => ({ characterId: `c-${name}`, name })),
      services: [...services],
      ...(obscured === undefined ? {} : { obscured }),
    }),
    inventory: carried.map((name, i) => makeItemView({ id: `o${String(i)}`, name })),
    selfCharacterId: 'c-나래',
    knownSpells: spells,
  })
}

function run(label: string, text: string): Suggestion {
  return { kind: 'run', label, text, chat: false }
}

function fill(label: string): Suggestion {
  return { kind: 'fill', label, text: `${label} ` }
}

function cast(name: string, spell: string, target: CastTarget): Suggestion {
  return { kind: 'cast', label: `${name}에게 주문`, spell, target }
}

const creature = (index: number): CastTarget => ({
  kind: 'creature',
  instanceId: `m${String(index)}`,
})
const player = (name: string): CastTarget => ({ kind: 'player', characterId: `c-${name}` })
const SELF: CastTarget = { kind: 'self' }

const NO_TARGET_HINT = '걸 수 있는 상대가 없습니다'
const SPEECH_HINT = '이 문장을 어디에 말할까요?'

function speechItems(text: string): readonly Suggestion[] {
  return ['말', '잡담'].map((label) => ({
    kind: 'run',
    label,
    text: `${text} ${label}`,
    chat: true,
  }))
}

const speech = (text: string): Suggestions => ({ items: speechItems(text), hint: SPEECH_HINT })
const labelsOf = ({ items }: Suggestions) => items.map(({ label }) => label)

describe('§3.2 1줄: 입력줄이 비어 있음', () => {
  it('주문의 이름은 넣지 않는다', () => {
    expect(suggest('', { creatures: ['해적'] })).toStrictEqual({
      items: [run('봐', '봐'), run('소지품', '소지품'), run('도움말', '도움말'), fill('해적')],
      hint: null,
    })
  })
})

describe('§3.2 2줄: 주문 이름을 치는 중', () => {
  it('앞 글자가 맞는 주문을 다른 대상보다 뒤에 둔다', () => {
    const world = { creatures: ['회색 쥐'], people: ['회나무'] }
    expect(suggest('회', world)).toStrictEqual({
      items: [{ kind: 'fill', label: '회색 쥐', text: '회색 ' }, fill('회나무'), fill('회복')],
      hint: null,
    })
  })

  it('다른 대상과 합쳐 다섯까지다', () => {
    const spells = ['가호', '가속', '가시'].map((name) => makeSpell({ name }))
    const world = { spells, creatures: ['가재', '가물치'], people: ['가람'] }
    expect(labelsOf(suggest('가', world))).toEqual(['가재', '가물치', '가람', '가호', '가속'])
  })
})

describe('§3.2 3줄: 주문 이름', () => {
  it.each(['삭풍', ' 삭풍 '])('%j: 걸 수 있는 대상과 드는 도력을 보인다', (text) => {
    const spells = [{ ...BOLT, manaCost: 7 }]
    expect(suggest(text, { spells, creatures: ['해적'], people: ['타이'] })).toStrictEqual({
      items: [cast('해적', '삭풍', creature(0))],
      hint: '도력 7',
    })
  })

  it.each<[string, KnownSpells[number]['targets'], readonly Suggestion[]]>([
    ['자신만', ['self'], [cast('나', '회복', SELF)]],
    [
      '사람만',
      ['player'],
      [cast('타이', '회복', player('타이')), cast('철수', '회복', player('철수'))],
    ],
    [
      '몬스터와 사람',
      ['player', 'creature'],
      [
        cast('해적', '회복', creature(0)),
        cast('거미', '회복', creature(1)),
        cast('타이(사람)', '회복', player('타이')),
        cast('철수(사람)', '회복', player('철수')),
      ],
    ],
    [
      '자신과 사람',
      ['player', 'self'],
      [
        cast('나', '회복', SELF),
        cast('타이', '회복', player('타이')),
        cast('철수', '회복', player('철수')),
      ],
    ],
    [
      '모두',
      ['player', 'self', 'creature'],
      [
        cast('해적', '회복', creature(0)),
        cast('거미', '회복', creature(1)),
        cast('나', '회복', SELF),
        cast('타이(사람)', '회복', player('타이')),
        cast('철수(사람)', '회복', player('철수')),
      ],
    ],
  ])('대상이 %s인 주문은 몬스터, 자신, 사람의 차례다', (_name, targets, items) => {
    const world = {
      spells: [makeSpell({ targets })],
      creatures: ['해적', '거미'],
      people: ['타이', '철수'],
    }
    expect(suggest('회복', world)).toStrictEqual({ items, hint: '도력 2' })
  })

  it('같은 이름의 몬스터는 둘째부터 번호를 붙인다', () => {
    const world = { creatures: ['늙은 해적', '늙은 쥐', '늙은 해적'] }
    expect(suggest('삭풍', world).items).toStrictEqual([
      cast('늙은 해적', '삭풍', creature(0)),
      cast('늙은 쥐', '삭풍', creature(1)),
      cast('늙은 해적 2', '삭풍', creature(2)),
    ])
  })

  // 이름이 같은 몬스터와 이야기 상대가 한 방에 섞인 경우를 만든 목록이다.
  it('이야기 상대는 빼고, 남은 몬스터의 번호는 빼기 전의 목록에서 센다', () => {
    const world = {
      spells: [makeSpell({ targets: ['self', 'creature', 'player'] })],
      creatures: [talkPartner('계석치무'), '계석치무', talkPartner('대장장이'), '해적'],
      people: ['타이'],
    }
    expect(suggest('회복', world).items).toStrictEqual([
      cast('계석치무 2', '회복', creature(1)),
      cast('해적', '회복', creature(3)),
      cast('나', '회복', SELF),
      cast('타이(사람)', '회복', player('타이')),
    ])
  })

  // 글로는 부를 수 없는 이름이다. 주문은 id로 건다.
  it('이름에 ;가 있어도 걸 수 있다', () => {
    expect(suggest('삭풍', { creatures: ['불;검 조각'] }).items).toStrictEqual([
      cast('불;검 조각', '삭풍', creature(0)),
    ])
  })

  it('이름에 공백이 있는 주문도 고른다', () => {
    const spells = [makeSpell({ name: '빛', targets: ['self'] }), makeSpell({ name: '빛 구슬' })]
    expect(suggest('빛 구슬', { spells }).items).toStrictEqual([cast('나', '빛 구슬', SELF)])
  })
})

describe('§3.2 4줄: 주문 이름 뒤에 글', () => {
  const world = {
    spells: [makeSpell({ targets: ['self', 'creature', 'player'] })],
    creatures: ['해적', '해적', '거미'],
    people: ['나비'],
  }

  it.each([
    ['회복 해', ['해적에게 주문', '해적 2에게 주문']],
    ['회복 해적 2', ['해적 2에게 주문']],
    ['회복  나', ['나에게 주문', '나비(사람)에게 주문']],
    ['회복 나비(사람)에게 주문', ['나비(사람)에게 주문']],
  ])('%j: 그 글로 시작하는 버튼만 보이고 안내는 같다', (text, labels) => {
    const suggested = suggest(text, world)
    expect(labelsOf(suggested)).toEqual(labels)
    expect(suggested.hint).toBe('도력 2')
  })

  it.each(['회복 부탁드려요', '회복 주문'])('%j: 하나도 맞지 않으면 말, 잡담이다', (text) => {
    expect(suggest(text, world)).toStrictEqual(speech(text))
  })

  it('걸 대상이 없을 때 글을 이어 써도 말, 잡담이다', () => {
    expect(suggest('삭풍 해적')).toStrictEqual(speech('삭풍 해적'))
  })
})

describe('§3.2 5줄: 걸 대상이 없음', () => {
  const none: Suggestions = { items: [], hint: NO_TARGET_HINT }

  it('버튼 없이 안내만 보인다. 본인은 사람으로 세지 않는다', () => {
    expect(suggest('삭풍', { people: ['타이'] })).toStrictEqual(none)
    expect(suggest('회복', { spells: [makeSpell({ targets: ['player'] })] })).toStrictEqual(none)
  })

  it('이야기 상대만 있으면 몬스터에게만 거는 주문은 걸 상대가 없다', () => {
    expect(suggest('삭풍', { creatures: [talkPartner('계석치무')] })).toStrictEqual(none)
  })

  it('가려진 방의 대상에게는 걸 수 없고 자신에게는 걸 수 있다', () => {
    const world = { creatures: ['해적'], people: ['타이'], obscured: 'dark' as const }
    expect(suggest('삭풍', world)).toStrictEqual(none)
    expect(suggest('회복', world).items).toStrictEqual([cast('나', '회복', SELF)])
  })

  it('방을 아직 받지 않았으면 자신에게만 걸 수 있다', () => {
    const input = { room: null, inventory: null, selfCharacterId: null, knownSpells: [HEAL, BOLT] }
    expect(suggestionsFor({ text: '삭풍', ...input })).toStrictEqual(none)
    expect(suggestionsFor({ text: '회복', ...input })).toStrictEqual({
      items: [cast('나', '회복', SELF)],
      hint: '도력 2',
    })
  })
})

describe('이름이 주문과 같은 다른 대상', () => {
  const LOOK = run('봐', '회복 봐')
  const FOLLOW = run('따라', '회복 따라')

  it('사람이면 두 동작이 함께 나오고 안내는 주문의 것이다', () => {
    expect(suggest('회복', { people: ['회복'] })).toStrictEqual({
      items: [LOOK, FOLLOW, cast('나', '회복', SELF), cast('회복', '회복', player('회복'))],
      hint: '도력 2',
    })
  })

  it('우체국이면 편지보내기가 따라 뒤, 주문 앞에 있다', () => {
    expect(suggest('회복', { people: ['회복'], services: ['post'] })).toStrictEqual({
      items: [
        LOOK,
        FOLLOW,
        run('편지보내기', '회복 편지보내기'),
        cast('나', '회복', SELF),
        cast('회복', '회복', player('회복')),
      ],
      hint: '도력 2',
    })
  })

  it('걸 대상이 없어도 안내는 주문의 것이다', () => {
    const spells = [makeSpell({ targets: ['creature'] })]
    expect(suggest('회복', { spells, people: ['회복'] })).toStrictEqual({
      items: [LOOK, FOLLOW],
      hint: NO_TARGET_HINT,
    })
  })

  it('부름말이 주문의 이름과 같은 몬스터도 함께 나온다', () => {
    expect(suggest('삭풍', { creatures: ['삭풍 귀신'] })).toStrictEqual({
      items: [
        run('공격', '삭풍 공격'),
        run('봐', '삭풍 봐'),
        cast('삭풍 귀신', '삭풍', creature(0)),
      ],
      hint: '도력 3',
    })
  })

  it('사람 이름 뒤의 글이 대상과 맞으면 대상, 이야기, 말, 잡담이고 안내는 주문의 것이다', () => {
    expect(suggest('회복 나', { people: ['회복'] })).toStrictEqual({
      items: [
        cast('나', '회복', SELF),
        { ...run('회복에게 이야기', '회복 나 이야기'), tell: true },
        ...speechItems('회복 나'),
      ],
      hint: '도력 2',
    })
  })

  it('사람 이름 뒤의 글이 대상과 맞지 않으면 주문이 없을 때와 같다', () => {
    const people = ['회복']
    expect(suggest('회복 안녕', { people })).toStrictEqual(
      suggest('회복 안녕', { people, spells: null }),
    )
  })

  it('치는 중에는 이름 버튼을 하나로 센다', () => {
    expect(suggest('회', { people: ['회복'] }).items).toStrictEqual([fill('회복')])
  })
})

describe('배운 주문이 없거나 모름', () => {
  it.each([
    ['없음', []],
    ['모름', null],
  ])('%s: 추천이 지금과 같다', (_name, spells) => {
    const world = { spells, creatures: ['해적'], people: ['타이'], carried: ['단검'] }
    expect(suggest('', world)).toStrictEqual({
      items: [
        run('봐', '봐'),
        run('소지품', '소지품'),
        run('도움말', '도움말'),
        fill('해적'),
        fill('타이'),
      ],
      hint: null,
    })
    expect(suggest('해', world)).toStrictEqual({ items: [fill('해적')], hint: null })
    expect(suggest('타이', world)).toStrictEqual({
      items: [run('봐', '타이 봐'), run('따라', '타이 따라')],
      hint: '할 말을 이어 쓰면 이야기로 보냅니다',
    })
    for (const text of ['회', '회복', '회복 해적']) {
      expect(suggest(text, world)).toStrictEqual(speech(text))
    }
  })
})

describe('몬스터에게도 걸 수 있는 주문의 사람', () => {
  const WAVE = makeSpell({ name: '파동', targets: ['creature', 'self', 'player'] })

  it('이름이 무엇이든 버튼에 사람이라고 적는다', () => {
    const world = { spells: [WAVE], creatures: ['고블린'], people: ['나', '고블린', '해적왕'] }

    expect(suggest('파동', world).items).toStrictEqual([
      cast('고블린', '파동', creature(0)),
      cast('나', '파동', SELF),
      cast('나(사람)', '파동', player('나')),
      cast('고블린(사람)', '파동', player('고블린')),
      cast('해적왕(사람)', '파동', player('해적왕')),
    ])
  })

  it('몬스터가 없는 방에서도 적는다', () => {
    expect(suggest('파동', { spells: [WAVE], people: ['고블린'] }).items).toStrictEqual([
      cast('나', '파동', SELF),
      cast('고블린(사람)', '파동', player('고블린')),
    ])
  })

  it('고블린이 한 마리일 때 이름이 고블린 2인 사람에게도 적는다', () => {
    const world = { spells: [WAVE], creatures: ['고블린'], people: ['고블린 2'] }

    expect(suggest('파동', world).items).toStrictEqual([
      cast('고블린', '파동', creature(0)),
      cast('나', '파동', SELF),
      cast('고블린 2(사람)', '파동', player('고블린 2')),
    ])
  })

  it('이름의 앞부분을 이어 쓰면 몬스터와 사람이 함께 남는다', () => {
    const world = { spells: [WAVE], creatures: ['고블린', '해적'], people: ['고블린', '타이'] }

    expect(suggest('파동 고블린', world).items).toStrictEqual([
      cast('고블린', '파동', creature(0)),
      cast('고블린(사람)', '파동', player('고블린')),
    ])
  })
})

describe('몬스터에게 걸 수 없는 주문의 사람', () => {
  it('이름이 나인 사람에게만 적고 몬스터의 이름과는 견주지 않는다', () => {
    const world = { creatures: ['고블린'], people: ['나', '고블린', '해적왕'] }

    expect(suggest('회복', world).items).toStrictEqual([
      cast('나', '회복', SELF),
      cast('나(사람)', '회복', player('나')),
      cast('고블린', '회복', player('고블린')),
      cast('해적왕', '회복', player('해적왕')),
    ])
  })

  it.each([
    ['자모를 풀어 쓴', '나'.normalize('NFD')],
    ['공백을 두른', '\u00a0나 '],
  ])('%s 나도 나로 본다', (_name, name) => {
    expect(suggest('회복', { people: [name] }).items).toStrictEqual([
      cast('나', '회복', SELF),
      cast(`${name}(사람)`, '회복', player(name)),
    ])
  })

  it('자신에게 걸 수 없는 주문에서도 이름이 나인 사람은 자신처럼 보이지 않는다', () => {
    const gift = makeSpell({ name: '전도', targets: ['player'] })

    expect(suggest('전도', { spells: [gift], people: ['나'] }).items).toStrictEqual([
      cast('나(사람)', '전도', player('나')),
    ])
  })
})
