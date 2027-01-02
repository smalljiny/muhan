// 입력줄에 따른 추천의 표(web-client-suggestions 스펙 §3.1). 기대값은 리터럴로 적는다.
import { MAIL_RECIPIENT_MAX } from 'shared/protocol'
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
  suggestionsFor,
  tellSuggestion,
  unknownCommandSuggestions,
  type Suggestion,
  type Suggestions,
} from './suggestions.js'

interface World {
  readonly creatures?: readonly CreatureSpec[]
  /** 본인 `나`는 늘 있다. */
  readonly people?: readonly string[]
  readonly carried?: readonly string[]
  readonly items?: readonly string[]
  readonly exits?: readonly string[]
  readonly services?: RoomState['services']
  readonly obscured?: RoomState['obscured']
}

function roomOf({
  creatures = [],
  people = [],
  items = [],
  exits = [],
  services = [],
  obscured,
}: World) {
  return makeEmptyRoom({
    exits: [...exits],
    services: [...services],
    creatures: makeCreatures(creatures),
    occupants: ['나', ...people].map((name) => ({ characterId: `c-${name}`, name })),
    items: items.map((name, i) => ({ instanceId: `i${String(i)}`, name })),
    ...(obscured === undefined ? {} : { obscured }),
  })
}

function inventoryOf({ carried = [] }: World): InventoryState {
  return carried.map((name, i) => makeItemView({ id: `o${String(i)}`, name }))
}

function suggest(text: string, world: World = {}): Suggestions {
  return suggestionsFor({
    text,
    room: roomOf(world),
    inventory: inventoryOf(world),
    selfCharacterId: 'c-나',
    knownSpells: null,
  })
}

function run(label: string, text: string): Suggestion {
  return { kind: 'run', label, text, chat: false }
}

/** 이야기 버튼. 입력하는 동안 이것만 골라 보일 수 있게 표시가 있다. */
function tell(name: string, text: string): Suggestion {
  return { kind: 'run', label: `${name}에게 이야기`, text, chat: false, tell: true }
}

/** 이름 버튼 — 입력줄에 넣을 글은 부름말과 공백 하나다. */
function fill(label: string, callWord: string): Suggestion {
  return { kind: 'fill', label, text: `${callWord} ` }
}

function plain(...items: readonly Suggestion[]): Suggestions {
  return { items, hint: null }
}

function speech(text: string): Suggestions {
  return {
    items: [
      { kind: 'run', label: '말', text: `${text} 말`, chat: true },
      { kind: 'run', label: '잡담', text: `${text} 잡담`, chat: true },
    ],
    hint: '이 문장을 어디에 말할까요?',
  }
}

/** 고른 대상의 버튼 뒤에 말과 잡담을 둔다. 받는 사람은 이야기 버튼의 이름이 알리므로 안내가 없다. */
function withSpeech(text: string, ...items: readonly Suggestion[]): Suggestions {
  return plain(...items, ...speech(text).items)
}

const LOOK = run('봐', '봐')
const INVENTORY = run('소지품', '소지품')
const HELP = run('도움말', '도움말')
const TELL_HINT = '할 말을 이어 쓰면 이야기로 보냅니다'

describe('빈 입력줄', () => {
  it.each(['', '   '])('%j: 봐, 소지품, 도움말, 방의 대상 셋까지 보인다', (text) => {
    const world = {
      creatures: ['늙은 해적'],
      people: ['타이'],
      carried: ['단검'],
      items: ['낡은 상자', '돌'],
    }
    expect(suggest(text, world)).toStrictEqual(
      plain(
        LOOK,
        INVENTORY,
        HELP,
        fill('늙은 해적', '늙은'),
        fill('타이', '타이'),
        fill('낡은 상자', '낡은'),
      ),
    )
  })

  // 몬스터와 이야기 상대가 섞인 경우를 만든 목록이다.
  it('이야기 상대의 이름도 몬스터와 함께 받은 차례대로 셋까지 보인다', () => {
    const suggestedNames = (creatures: readonly CreatureSpec[]) =>
      suggest('', { creatures, people: ['타이'] }).items.slice(3)

    expect(suggestedNames([talkPartner('계석치무'), '늙은 해적'])).toStrictEqual([
      fill('계석치무', '계석치무'),
      fill('늙은 해적', '늙은'),
      fill('타이', '타이'),
    ])
    expect(suggestedNames(['들쥐', '계석치무', talkPartner('계석치무'), '해적'])).toStrictEqual([
      fill('들쥐', '들쥐'),
      fill('계석치무', '계석치무'),
      fill('계석치무 2', '계석치무 2'),
    ])
  })

  it('소지품과 도망수치는 넣지 않는다', () => {
    expect(suggest('', { carried: ['단검'] })).toStrictEqual(plain(LOOK, INVENTORY, HELP))
  })

  it('방과 소지품을 아직 받지 않아도 봐, 소지품, 도움말이 있다', () => {
    const input = { text: '', room: null, inventory: null, selfCharacterId: null }
    expect(suggestionsFor({ ...input, knownSpells: null })).toStrictEqual(
      plain(LOOK, INVENTORY, HELP),
    )
  })
})

describe('시설의 명령', () => {
  const ALL = ['shop', 'bank', 'post', 'board', 'pawn', 'repair'] as const
  const GOODS = run('품목', '품목')
  const BALANCE = run('잔액', '잔액')
  const STORED = run('보관물', '보관물')
  const MAIL = run('편지받기', '편지받기')
  const POSTS = run('게시판', '게시판')
  const WRITE = run('써', '써')

  it.each<[string, RoomState['services'], readonly Suggestion[]]>([
    ['상점', ['shop'], [GOODS]],
    ['은행', ['bank'], [BALANCE, STORED]],
    ['우체국', ['post'], [MAIL]],
    ['게시판이 있는 방', ['board'], [POSTS, WRITE]],
    // 가치, 팔아, 수리는 모두 대상이 있어야 한다
    ['전당포', ['pawn'], []],
    ['수리점', ['repair'], []],
    ['모두 가진 방', [...ALL], [GOODS, BALANCE, STORED, MAIL, POSTS, WRITE]],
  ])('%s: 소지품 뒤, 도움말 앞에 둔다', (_name, services, commands) => {
    expect(suggest('', { services, creatures: ['해적'] })).toStrictEqual(
      plain(LOOK, INVENTORY, ...commands, HELP, fill('해적', '해적')),
    )
  })

  it('이름은 그대로 셋까지 보인다', () => {
    const world = {
      services: [...ALL],
      creatures: ['해적', '들쥐'],
      people: ['타이'],
      items: ['돌'],
    }
    expect(suggest('', world).items.filter(({ kind }) => kind === 'fill')).toStrictEqual([
      fill('해적', '해적'),
      fill('들쥐', '들쥐'),
      fill('타이', '타이'),
    ])
  })

  it('글이 있으면 없다', () => {
    const world = { services: [...ALL], creatures: ['해적'] }
    expect(suggest('해적', world)).toStrictEqual(
      plain(run('공격', '해적 공격'), run('봐', '해적 봐')),
    )
    expect(suggest('다들 안녕', world)).toStrictEqual(speech('다들 안녕'))
    expect(suggest('!', world)).toStrictEqual(plain())
  })

  // 서버는 가려진 방에 빈 배열을 보낸다. 값이 와도 다른 방 내용처럼 쓰지 않는다.
  it.each(['dark', 'blind'] as const)('%s: 가려진 방이면 없다', (obscured) => {
    expect(suggest('', { services: [...ALL], obscured })).toStrictEqual(
      plain(LOOK, INVENTORY, HELP),
    )
  })
})

describe('우체국에서 이름을 씀', () => {
  const MAX_NAME = '가'.repeat(MAIL_RECIPIENT_MAX)
  const post = (world: World = {}): World => ({ services: ['post'], ...world })
  const mail = (name: string) => run('편지보내기', `${name} 편지보내기`)

  it.each<[string, string, string, World]>([
    ['방에 없는 이름', '철수', '철수', {}],
    ['앞뒤에 공백이 있는 이름', ' 철수 ', '철수', {}],
    ['영문 이름', 'Narae', 'Narae', {}],
    ['받는 사람의 상한과 길이가 같은 이름', MAX_NAME, MAX_NAME, {}],
    ['출구 이름의 앞부분', '승강', '승강', { exits: ['승강기'] }],
  ])('%s이면 말, 잡담 앞에 편지보내기가 있다', (_name, text, name, world) => {
    expect(suggest(text, post(world))).toStrictEqual({
      items: [mail(name), ...speech(name).items],
      hint: '이 문장을 어디에 말할까요?',
    })
  })

  it('방에 있는 사람이면 봐, 따라 뒤에 있다', () => {
    expect(suggest('타이', post({ people: ['타이'] }))).toStrictEqual({
      items: [run('봐', '타이 봐'), run('따라', '타이 따라'), mail('타이')],
      hint: TELL_HINT,
    })
  })

  it('방에 있는 사람 뒤에 편지보내기를 치는 중이면 이야기, 말, 잡담 앞에 있다', () => {
    expect(suggest('타이 편', post({ people: ['타이'] }))).toStrictEqual(
      withSpeech('타이 편', mail('타이'), tell('타이', '타이 편 이야기')),
    )
  })

  it('방에 있는 사람 뒤에 편지보내기를 다 쳤으면 그것만 있다', () => {
    expect(suggest('타이 편지보내기', post({ people: ['타이'] }))).toStrictEqual(
      plain(mail('타이')),
    )
  })

  it.each<[string, World]>([
    ['시설이 없는 방', {}],
    ['다른 시설만 있는 방', { services: ['shop', 'bank', 'board', 'pawn', 'repair'] }],
    ['어두운 우체국', post({ obscured: 'dark' })],
    ['눈이 먼 우체국', post({ obscured: 'blind' })],
  ])('%s에서는 말, 잡담이다', (_name, world) => {
    expect(suggest('철수', world)).toStrictEqual(speech('철수'))
  })

  it('방이 없으면 말, 잡담이다', () => {
    const input = { text: '철수', room: null, inventory: null, selfCharacterId: null }
    expect(suggestionsFor({ ...input, knownSpells: null })).toStrictEqual(speech('철수'))
  })

  it.each([
    '철수 안녕',
    '철수\u00a0안녕',
    '철수\u3000안녕',
    '철수 2',
    '30',
    '철;수',
    `${MAX_NAME}가`,
  ])('받는 사람의 이름이 아닌 %j이면 말, 잡담이다', (text) => {
    expect(suggest(text, post())).toStrictEqual(speech(text))
  })

  it.each(['!철수', '봐', '지도'])('%s에는 추천이 없다', (text) => {
    expect(suggest(text, post())).toStrictEqual(plain())
  })

  it('대상의 이름을 치는 중이면 이름 버튼만 있다', () => {
    expect(suggest('타', post({ people: ['타이'] }))).toStrictEqual(plain(fill('타이', '타이')))
  })

  it('소지품, 사물, 출구의 이름이면 그것의 동작만 있다', () => {
    const world = post({ carried: ['단검'], items: ['상자'], exits: ['승강기'] })
    expect(suggest('단검', world)).toStrictEqual(
      plain(run('봐', '단검 봐'), run('버려', '단검 버려')),
    )
    expect(suggest('상자', world)).toStrictEqual(
      plain(run('봐', '상자 봐'), run('주워', '상자 주워')),
    )
    expect(suggest('승강기', world)).toStrictEqual(plain(run('가', '승강기 가')))
  })

  it('고른 대상에 보일 것이 없으면 말, 잡담이다', () => {
    expect(suggest('검 어디서 샀어요', post({ carried: ['검'] }))).toStrictEqual(
      speech('검 어디서 샀어요'),
    )
  })
})

describe('모르는 명령', () => {
  const corrected = (text: string): Suggestion => ({ kind: 'fill', label: text, text })

  it('고쳐 쓴 글을 공백 없이 그대로 채우는 버튼과 도움말을 보인다', () => {
    expect(unknownCommandSuggestions('공격 늑대')).toStrictEqual({
      items: [corrected('늑대 공격'), HELP],
      hint: '이 명령인가요?',
    })
  })

  it('고쳐 쓴 글이 여럿이면 모두 도움말 앞에 둔다', () => {
    expect(unknownCommandSuggestions('공격 소지푸').items).toStrictEqual([
      corrected('소지푸 공격'),
      corrected('공격 소지품'),
      HELP,
    ])
  })

  it('고쳐 쓴 글이 없으면 안내 없이 도움말만 보인다', () => {
    expect(unknownCommandSuggestions('아무말대잔치')).toStrictEqual(plain(HELP))
  })
})

describe('!로 시작하는 글', () => {
  it.each(['!', '!해적', '  !해적 봐'])('%j: 추천이 없다', (text) => {
    expect(suggest(text, { creatures: ['!해적', '해적'] })).toStrictEqual(plain())
  })
})

describe('명령표에 없는 명령 `지도`', () => {
  it('그대로 보내면 되는 명령이라 말하기를 권하지 않는다', () => {
    expect(suggest('지도', {})).toStrictEqual(plain())
  })
})

describe('대상을 고름', () => {
  it.each(['늙은', '늙은 ', ' 늙은 해적 '])(
    '%j: 부름말이나 이름이면 동작을 모두 보인다',
    (text) => {
      expect(suggest(text, { creatures: ['늙은 해적'] })).toStrictEqual(
        plain(run('공격', '늙은 공격'), run('봐', '늙은 봐')),
      )
    },
  )

  it('이야기 상대에게는 대화와 봐만 권한다', () => {
    const world = { creatures: [talkPartner('계석치무')] }
    expect(suggest('계석치무', world)).toStrictEqual(
      plain(run('대화', '계석치무 대화'), run('봐', '계석치무 봐')),
    )
    expect(suggest('계석치무 대', world)).toStrictEqual(plain(run('대화', '계석치무 대화')))
    expect(suggest('계석치무 공격', world)).toStrictEqual(speech('계석치무 공격'))
  })

  it.each(['해적 공', '해적 공격', '해적   공'])('%j: 나머지로 시작하는 동작만 보인다', (text) => {
    expect(suggest(text, { creatures: ['해적'] })).toStrictEqual(plain(run('공격', '해적 공격')))
  })

  it('가장 긴 부름말을 고른다', () => {
    const world = { creatures: ['해적', '해적'] }
    const second = plain(run('공격', '해적 2 공격'), run('봐', '해적 2 봐'))
    expect(suggest('해적 2', world)).toStrictEqual(second)
    expect(suggest('해적 2 공', world)).toStrictEqual(plain(run('공격', '해적 2 공격')))
    expect(suggest('해적 공', world)).toStrictEqual(plain(run('공격', '해적 공격')))
  })

  it('부름말과 같은 것이 이름과 같은 것보다 먼저다', () => {
    const world = { creatures: ['해적 왕', '해적'] }
    expect(suggest('해적', world)).toStrictEqual(
      plain(run('공격', '해적 공격'), run('봐', '해적 봐')),
    )
  })

  it('이름과 같은 것이 부름말로 시작하는 것보다 먼저다', () => {
    const world = { creatures: ['늙은 쥐', '늙은 해적'] }
    expect(suggest('늙은 해적', world)).toStrictEqual(
      plain(run('공격', '늙은 2 공격'), run('봐', '늙은 2 봐')),
    )
  })

  it('부름말이 같은 다른 종류는 동작을 합치고 같은 글은 한 번만 보인다', () => {
    const world = { creatures: ['검 귀신'], carried: ['검'], items: ['검'] }
    expect(suggest('검', world)).toStrictEqual(
      plain(
        run('공격', '검 공격'),
        run('봐', '검 봐'),
        run('버려', '검 버려'),
        run('주워', '검 주워'),
      ),
    )
  })

  it('이름이 같은 다른 종류도 동작을 합친다', () => {
    const world = { carried: ['낡은 책', '낡은 검'], items: ['낡은 검'] }
    expect(suggest('낡은 검', world)).toStrictEqual(
      plain(
        run('봐', '낡은 2 봐'),
        run('버려', '낡은 2 버려'),
        run('봐', '낡은 봐'),
        run('주워', '낡은 주워'),
      ),
    )
  })

  it('맞는 동작이 없으면 말, 잡담이다', () => {
    expect(suggest('검 어디서 샀어요', { carried: ['검'] })).toStrictEqual(
      speech('검 어디서 샀어요'),
    )
  })
})

// 줄임말이 `;`에서 명령을 나눈다.
describe('이름에 ;가 있음', () => {
  it('첫 단어에 있으면 대상의 동작도 출구의 가도 없다', () => {
    const name = '불;검 조각'
    const world = { creatures: [name], carried: [name], items: [name] }
    expect(suggest(name, world)).toStrictEqual(speech(name))
    expect(suggest(name, { exits: [name] })).toStrictEqual(speech(name))
  })

  it('사람 이름에 있으면 동작도 이야기도 없다', () => {
    const world = { people: ['타;이'] }
    for (const text of ['타;이', '타;이 안녕']) {
      expect(suggest(text, world)).toStrictEqual(speech(text))
    }
  })

  it('둘째 단어에만 있으면 동작과 가를 보인다', () => {
    const name = '검 불;꽃'
    expect(suggest(name, { creatures: [name] })).toStrictEqual(
      plain(run('공격', '검 공격'), run('봐', '검 봐')),
    )
    expect(suggest(name, { exits: [name] })).toStrictEqual(plain(run('가', '검 가')))
  })
})

describe('사람을 고름', () => {
  const world = { people: ['타이'] }

  it('나머지가 없으면 이야기를 안내한다', () => {
    expect(suggest('타이 ', world)).toStrictEqual({
      items: [run('봐', '타이 봐'), run('따라', '타이 따라')],
      hint: TELL_HINT,
    })
  })

  it('말을 이어 쓰면 이야기, 말, 잡담이고 말과 잡담은 이름까지 보낸다', () => {
    expect(suggest(' 타이 어디 계세요 ', world)).toStrictEqual({
      items: [
        tell('타이', '타이 어디 계세요 이야기'),
        { kind: 'run', label: '말', text: '타이 어디 계세요 말', chat: true },
        { kind: 'run', label: '잡담', text: '타이 어디 계세요 잡담', chat: true },
      ],
      hint: null,
    })
  })

  it('쓰던 상대가 나가 다른 사람이 골라지면 이야기 버튼에 그 사람의 이름이 보인다', () => {
    expect(suggest('타이 손 비밀', world)).toStrictEqual(
      withSpeech('타이 손 비밀', tell('타이', '타이 손 비밀 이야기')),
    )
  })

  it('이름에 공백이 있으면 이야기를 보이지 않는다', () => {
    // `타이 손 비밀 이야기`는 `타이`에게 간다.
    const world = { people: ['타이 손'] }
    expect(suggest('타이 손', world)).toStrictEqual(
      plain(run('봐', '타이 봐'), run('따라', '타이 따라')),
    )
    expect(suggest('타이 손 비밀', world)).toStrictEqual(speech('타이 손 비밀'))
    expect(suggest('타이 손 따', world)).toStrictEqual({
      items: [run('따라', '타이 따라'), ...speech('타이 손 따').items],
      hint: '이 문장을 어디에 말할까요?',
    })
  })

  it('나머지가 동작의 앞부분이면 동작 뒤에 이야기, 말, 잡담을 더한다', () => {
    expect(suggest('타이 따', world)).toStrictEqual(
      withSpeech('타이 따', run('따라', '타이 따라'), tell('타이', '타이 따 이야기')),
    )
  })

  it('나머지가 동작과 같으면 그 동작만 보인다', () => {
    expect(suggest('타이 따라', world)).toStrictEqual(plain(run('따라', '타이 따라')))
    expect(suggest('타이 손 따라', { people: ['타이 손'] })).toStrictEqual(
      plain(run('따라', '타이 따라')),
    )
  })

  it('이름이 같은 몬스터가 있어도 문장이면 이야기, 말, 잡담이다', () => {
    const both = { creatures: ['타이'], people: ['타이'] }
    expect(suggest('타이 안녕', both)).toStrictEqual(
      withSpeech('타이 안녕', tell('타이', '타이 안녕 이야기')),
    )
    expect(suggest('타이 공격', both)).toStrictEqual(plain(run('공격', '타이 공격')))
  })
})

describe('도망수치를 고름', () => {
  it('나머지가 없으면 네 동작을 보인다', () => {
    expect(suggest('도망수치')).toStrictEqual(
      plain(
        run('50 설정', '도망수치 50 설정'),
        run('100 설정', '도망수치 100 설정'),
        run('150 설정', '도망수치 150 설정'),
        run('해제', '도망수치 해제'),
      ),
    )
  })

  it.each([
    ['70', 70],
    ['5', 5],
    ['0', 0],
    ['-0', 0],
    ['007', 7],
    ['-30', -30],
    ['2147483647', 2147483647],
    ['-2147483648', -2147483648],
  ])('정수 %s이면 그 값의 설정 하나다', (rest, value) => {
    const label = `${String(value)} 설정`
    expect(suggest(`도망수치 ${rest}`)).toStrictEqual(plain(run(label, `도망수치 ${label}`)))
  })

  it.each(['2147483648', '-2147483649', '9'.repeat(30)])(
    '범위 밖 정수 %s이면 말, 잡담이다',
    (rest) => {
      expect(suggest(`도망수치 ${rest}`)).toStrictEqual(speech(`도망수치 ${rest}`))
    },
  )

  // 입력줄은 번호 1을 값이 없는 것으로 읽고, 서버는 그때 10으로 정한다.
  it('1은 그 값으로 보낼 수 없어 1로 시작하는 동작을 보인다', () => {
    expect(suggest('도망수치 1')).toStrictEqual(
      plain(run('100 설정', '도망수치 100 설정'), run('150 설정', '도망수치 150 설정')),
    )
  })

  it.each(['70 설', '70 설정'])('정수 뒤에 설정을 이어 친 %s도 그 값의 설정이다', (rest) => {
    expect(suggest(`도망수치 ${rest}`)).toStrictEqual(plain(run('70 설정', '도망수치 70 설정')))
  })

  it.each([
    ['해', run('해제', '도망수치 해제')],
    ['50 설', run('50 설정', '도망수치 50 설정')],
  ])('정수가 아닌 나머지 %s이면 그것으로 시작하는 동작이다', (rest, expected) => {
    expect(suggest(`도망수치 ${rest}`)).toStrictEqual(plain(expected))
  })

  it('정수도 동작의 앞부분도 아니면 말, 잡담이다', () => {
    expect(suggest('도망수치 얼마로 해요')).toStrictEqual(speech('도망수치 얼마로 해요'))
  })
})

describe('출구와 이름의 앞부분', () => {
  it('출구 이름이면 가가 먼저이고 이 글로 시작하는 이름이 이어진다', () => {
    const world = { exits: ['북', '동'], creatures: ['동굴쥐'] }
    expect(suggest('동', world)).toStrictEqual(plain(run('가', '동'), fill('동굴쥐', '동굴쥐')))
  })

  it('방향이 아닌 출구는 첫 단어와 번호로 간다', () => {
    const world = { exits: ['낡은 문', '낡은 다리'] }
    expect(suggest('낡은 다리', world)).toStrictEqual(plain(run('가', '낡은 2 가')))
  })

  it('부를 수 없는 출구이고 맞는 이름이 없으면 말, 잡담이다', () => {
    expect(suggest('30 계단', { exits: ['30 계단'] })).toStrictEqual(speech('30 계단'))
    expect(suggest('A', { exits: ['A'], items: ['Ax', '검'] })).toStrictEqual(speech('A'))
  })

  // `8`은 방향으로 가는 동사라 그대로 보내면 된다.
  it('부를 수 없는 출구의 이름이 한 단어 동사와 같으면 동사로 본다', () => {
    expect(suggest('8', { exits: ['8'] })).toStrictEqual(plain())
  })

  it('부를 수 없는 출구라도 맞는 이름이 있으면 이름 버튼만 보인다', () => {
    const world = { exits: ['30'], creatures: ['30년 묵은 쥐'] }
    expect(suggest('30', world)).toStrictEqual(plain(fill('30년 묵은 쥐', '30년')))
  })

  it('출구 이름의 앞부분만으로는 가를 보이지 않는다', () => {
    expect(suggest('승강', { exits: ['승강기'] })).toStrictEqual(speech('승강'))
  })

  it('몬스터, 사람, 소지품, 사물의 순서로 다섯까지 보인다', () => {
    const world = {
      creatures: ['가재', '가물치'],
      people: ['가람'],
      carried: ['가죽 신'],
      items: ['가위', '가지'],
    }
    expect(suggest('가', world)).toStrictEqual(
      plain(
        fill('가재', '가재'),
        fill('가물치', '가물치'),
        fill('가람', '가람'),
        fill('가죽 신', '가죽'),
        fill('가위', '가위'),
      ),
    )
  })

  it('도망수치는 동사 도망보다 먼저이고 맨 뒤에 온다', () => {
    expect(suggest('도망', { items: ['도망자의 신'] })).toStrictEqual(
      plain(fill('도망자의 신', '도망자의'), fill('도망수치', '도망수치')),
    )
  })

  it('이름과 부름말이 모두 같은 버튼은 한 번만 두고 그다음에 다섯을 센다', () => {
    const world = {
      carried: ['가위', '가지'],
      items: ['가위', '가지', '가면', '가발', '가방'],
    }
    expect(suggest('가', world)).toStrictEqual(
      plain(
        fill('가위', '가위'),
        fill('가지', '가지'),
        fill('가면', '가면'),
        fill('가발', '가발'),
        fill('가방', '가방'),
      ),
    )
  })

  it('이름이 같아도 부름말이 다르면 둘 다 보인다', () => {
    const world = { carried: ['낡은 책', '낡은 검'], items: ['낡은 검'] }
    expect(suggest('낡', world)).toStrictEqual(
      plain(fill('낡은 책', '낡은'), fill('낡은 검', '낡은 2'), fill('낡은 검', '낡은')),
    )
  })
})

describe('동사와 문장', () => {
  it.each(['먹어', '동', '도움말'])('동사 %s 한 단어면 추천이 없다', (text) => {
    expect(suggest(text)).toStrictEqual(plain())
  })

  it.each(['여러분', '안녕 여러분', '오늘 뭐 먹어', '먹'])('%s이면 말, 잡담이다', (text) => {
    expect(suggest(` ${text} `)).toStrictEqual(speech(text))
  })
})

describe('볼 수 없는 방', () => {
  const world: World = { exits: ['승강기'], creatures: ['승냥이'], carried: ['단검'] }

  it.each(['dark', 'blind'] as const)('%s: 출구와 방의 대상을 보지 않는다', (obscured) => {
    const hidden = { ...world, obscured }
    expect(suggest('', hidden)).toStrictEqual(plain(LOOK, INVENTORY, HELP))
    expect(suggest('승강기', hidden)).toStrictEqual(speech('승강기'))
    expect(suggest('승냥이', hidden)).toStrictEqual(speech('승냥이'))
    expect(suggest('단검', hidden).items).toHaveLength(2)
  })

  it('방이 없으면 출구를 보지 않는다', () => {
    const input = { text: '승강기', room: null, inventory: null, selfCharacterId: null }
    expect(suggestionsFor({ ...input, knownSpells: null })).toStrictEqual(speech('승강기'))
  })
})

describe('tellSuggestion', () => {
  it('추천에서 이야기를 고르고, 없으면 null이다', () => {
    const world = { people: ['타이'] }
    expect(tellSuggestion(suggest('타이 따', world))).toStrictEqual(tell('타이', '타이 따 이야기'))
    expect(tellSuggestion(suggest('타이 ', world))).toBeNull()
    expect(tellSuggestion(suggest('타이 안녕'))).toBeNull()
  })
})
