// 처음 생긴 일의 안내 판정 테스트(web-client-first-time-tips 스펙 §3.1).
import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { unknownVerbOf } from '../commandLine/commandCorrections'
import { interpretCommandLine } from '../commandLine/interpretCommandLine'
import { SERVER_EVENT_SAMPLES as S, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil'
import { makeStats, statsEvent } from '../test/statsFixtures.testutil'
import type { LoggedEvent, TipKind } from '../transport/wsClient'
import { TIPS, newTipKinds } from './firstTimeTips'
import type { ChatStreamChannel } from './streamChannel'

type RoundEvent = Extract<ServerEvent, { type: 'combat:round' }>

const ROUND = S['combat:round']
const ATTACKED = S['combat:attacked']
const CAST: RoundEvent['received'] = { kind: 'cast', damage: 3 }
const MISSED: RoundEvent['received'] = {
  kind: 'melee',
  hit: false,
  damage: 0,
  critical: false,
  fumble: false,
  expDrained: null,
}
const round = (overrides: Partial<RoundEvent>): RoundEvent => ({ ...ROUND, ...overrides })
const stats = (level: number, experience: number) => statsEvent(makeStats({ level, experience }))

const logged = (events: readonly ServerEvent[]): LoggedEvent[] =>
  events.map((event, seq) => ({ seq, event }))

interface Known {
  readonly seen?: readonly TipKind[]
  readonly hidden?: readonly ChatStreamChannel[]
}

const kindsOf = (events: readonly ServerEvent[], { seen = [], hidden = [] }: Known = {}) =>
  newTipKinds(logged(events), new Set(seen), new Set(hidden))

describe('newTipKinds — 이벤트의 종류', () => {
  it.each<[string, ServerEvent, TipKind]>([
    ['때린 몬스터가 살아 있다', ATTACKED, 'fight'],
    ['몬스터의 주문을 맞았다', round({ received: CAST }), 'fight'],
    ['몬스터의 공격이 빗나갔다', round({ received: MISSED }), 'fight'],
    ['이야기를 받았다', S['chat:told'], 'tell'],
    ['편지가 와 있다', S['mail:waiting'], 'mail'],
    ['물건을 주웠다', S['item:got'], 'item'],
    ['경험치가 딱 찼다', stats(1, 128), 'train'],
    ['경험치가 넘게 찼다', stats(2, 300), 'train'],
    ['레벨 99에서 찼다', stats(99, 999_999_999), 'train'],
  ])('%s', (_name, event, kind) => {
    expect(kindsOf([event])).toEqual([kind])
  })

  it.each<[string, ServerEvent]>([
    ['때린 몬스터가 죽었다', { ...ATTACKED, died: true }],
    ['반격만 한 라운드', round({ received: null })],
    ['맞은 라운드에 몬스터가 죽었다', round({ received: CAST, monsterDied: true })],
    ['맞은 라운드에 내가 죽었다', round({ received: CAST, youDied: true })],
    ['경험치가 1 모자란다', stats(1, 127)],
    ['레벨 100', stats(100, 999_999_999)],
    ['내가 보낸 이야기', S['chat:tellSent']],
  ])('안내가 없다: %s', (_name, event) => {
    expect(kindsOf([event])).toEqual([])
  })

  it('그 밖의 이벤트에는 안내가 없다. 사람과의 싸움도 없다', () => {
    const withTips = ['combat:attacked', 'combat:round', 'chat:told', 'mail:waiting', 'item:got']
    const others = SERVER_EVENT_TYPES.filter(
      (type) => !withTips.includes(type) && type !== 'character:stats',
    )

    expect(others).toContain('combat:pvpReceived')
    expect(kindsOf(others.map((type) => S[type]))).toEqual([])
  })
})

describe('newTipKinds — 처음인지', () => {
  it('한 번에 온 여러 이벤트에서 종류마다 처음 생긴 순서로 하나씩 돌려준다', () => {
    const events = [S['item:got'], ATTACKED, S['item:got'], S['mail:waiting'], ATTACKED]

    expect(kindsOf(events)).toEqual(['item', 'fight', 'mail'])
  })

  it('이미 보인 종류는 뺀다', () => {
    expect(kindsOf([ATTACKED, S['item:got']], { seen: ['fight'] })).toEqual(['item'])
  })

  it('이야기 채널을 끄면 이야기만 뺀다', () => {
    const events = [S['chat:told'], ATTACKED]

    expect(kindsOf(events, { hidden: ['tell'] })).toEqual(['fight'])
    expect(kindsOf(events, { hidden: ['say', 'notice'] })).toEqual(['tell', 'fight'])
  })

  it('이벤트가 없으면 비어 있다', () => {
    expect(kindsOf([])).toEqual([])
  })
})

describe('TIPS', () => {
  it('종류마다 글, 터치 배치의 글, 함께 보일 탭이 있다', () => {
    expect(TIPS).toEqual({
      fight: {
        text: "위험하면 '도망'을 치거나 '도망' 버튼을 누르세요",
        touchText: "위험하면 '도망' 버튼을 누르세요",
        tab: 'combat',
      },
      tell: {
        text: "'고마워요 대답'처럼 할 말 뒤에 '대답'을 쓰면 답장이 갑니다",
        touchText: "'입력'을 누르고 '고마워요 대답'처럼 할 말 뒤에 '대답'을 쓰면 답장이 갑니다",
        tab: 'chat',
      },
      mail: {
        text: "우체국에 가서 '편지받기'를 치면 읽을 수 있습니다",
        touchText: "우체국에 가서 '입력'을 누르고 '편지받기'를 쓰면 읽을 수 있습니다",
        tab: 'all',
      },
      item: {
        text: "가진 물건은 '소지품'으로 봅니다. 옷은 '입어', 무기는 '무장'을 물건 이름 뒤에 쓰세요",
        touchText:
          "가진 물건은 '메뉴'의 '소지품'에 있습니다. '입력'을 누르고 물건 이름 뒤에 옷은 '입어', 무기는 '무장'을 쓰세요",
        tab: 'all',
      },
      train: {
        text: "경험치가 찼습니다. 직업에 맞는 수련장에서 '수련'을 치면 레벨이 오릅니다. 돈이 듭니다",
        touchText:
          "경험치가 찼습니다. 직업에 맞는 수련장에서 '수련' 버튼을 누르면 레벨이 오릅니다. 돈이 듭니다",
        tab: 'all',
      },
    })
  })

  /** 글에 작은따옴표로 적은 말. 거듭 적은 말은 한 번만 센다. */
  const quotedWords = (text: string) => [
    ...new Set(Array.from(text.matchAll(/'([^']+)'/g), ([, word]) => word)),
  ]

  /** 글에 따옴표로 적은 말마다, 그대로 따라 친 줄과 풀리는 명령. */
  const COMMANDS: readonly [TipKind, string, string, string][] = [
    ['fight', '도망', '도망', 'combat:flee'],
    ['tell', '고마워요 대답', '고마워요 대답', 'chat:reply'],
    ['tell', '대답', '반가워요 대답', 'chat:reply'],
    ['mail', '편지받기', '편지받기', 'mail:read'],
    ['item', '소지품', '소지품', 'inventory:list'],
    ['item', '입어', '가죽갑옷 입어', 'item:wear'],
    ['item', '무장', '단검 무장', 'item:wield'],
    ['train', '수련', '수련', 'progress:train'],
  ]

  it.each(COMMANDS)('%s의 %j은 아는 명령이다: %s', (_kind, _quoted, line, type) => {
    expect(unknownVerbOf(line)).toBeNull()
    expect(interpretCommandLine(line)).toMatchObject({ kind: 'command', command: { type } })
  })

  it('글에 따옴표로 적은 말이 위의 명령과 같다', () => {
    const quoted = Object.entries(TIPS).flatMap(([kind, { text }]) =>
      quotedWords(text).map((word) => `${kind} ${word}`),
    )

    expect(quoted).toEqual(COMMANDS.map(([kind, word]) => `${kind} ${word}`))
  })

  /** 터치 배치의 글에 따옴표로 적은 말 가운데 버튼의 이름. */
  const TOUCH_BUTTONS: Readonly<Record<TipKind, readonly string[]>> = {
    fight: ['도망'],
    tell: ['입력'],
    mail: ['입력'],
    item: ['메뉴', '소지품', '입력'],
    train: ['수련'],
  }
  /** 나머지는 입력줄에 쓰는 명령이다. 차례는 COMMANDS와 같다. */
  const TOUCH_COMMANDS: typeof COMMANDS = [
    ['tell', '고마워요 대답', '고마워요 대답', 'chat:reply'],
    ['tell', '대답', '반가워요 대답', 'chat:reply'],
    ['mail', '편지받기', '편지받기', 'mail:read'],
    ['item', '입어', '가죽갑옷 입어', 'item:wear'],
    ['item', '무장', '단검 무장', 'item:wield'],
  ]

  it.each(TOUCH_COMMANDS)(
    '터치 배치의 글: %s의 %j은 아는 명령이다: %s',
    (_kind, _quoted, line, type) => {
      expect(unknownVerbOf(line)).toBeNull()
      expect(interpretCommandLine(line)).toMatchObject({ kind: 'command', command: { type } })
    },
  )

  it.each(Object.keys(TOUCH_BUTTONS) as TipKind[])(
    '터치 배치의 글: %s에 따옴표로 적은 말이 버튼의 이름과 명령을 합친 것과 같다',
    (kind) => {
      const commands = TOUCH_COMMANDS.filter(([of]) => of === kind).map(([, word]) => word)

      expect(quotedWords(TIPS[kind].touchText).sort()).toEqual(
        [...TOUCH_BUTTONS[kind], ...commands].sort(),
      )
    },
  )
})
