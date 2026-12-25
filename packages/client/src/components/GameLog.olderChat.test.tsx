import { fireEvent, render, screen } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES as S } from '../test/serverEventSamples.testutil'
import { appendBounded } from '../transport/appendBounded'
import { nextOlderChat, OLDER_CHAT_LIMIT } from '../transport/olderChat'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'

// 줄이 로그의 상한에 밀려나 olderChat으로 옮겨 갈 때의 화면(chat-log-retention 스펙 §3.2·§3.3). 거르는 규칙은
// gameLogRows.olderChat.test.ts가 본다. jsdom에는 레이아웃이 없어 흉내 낸다.

/** 이 테스트의 로그의 상한. 내용의 높이가 칸의 두 배다. */
const LIMIT = 40
const LINE_HEIGHT = 20
const CLIENT_HEIGHT = 400
const TITLE = '무한'
const COMBAT = S['combat:attacked']
const SAID = S['chat:said']
const TOLD = S['chat:told']

let position = 0
let visibility: DocumentVisibilityState = 'visible'
let titleBefore = ''

const gameLog = () => screen.getByRole('log', { name: '기록' })
const rows = () => [...gameLog().querySelectorAll('li')]
const contentHeight = () => document.querySelectorAll('[role="log"] li').length * LINE_HEIGHT
const bottom = () => Math.max(0, contentHeight() - CLIENT_HEIGHT)
const openTab = (label: string) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }))
const chatTabName = (count: number) => (count === 0 ? '대화' : `대화, 안 본 이야기 ${count}개`)
const expectUnseen = (count: number) =>
  expect(screen.getByRole('button', { name: /^대화/ })).toHaveAccessibleName(chatTabName(count))
/** 새 글 버튼의 글. 없으면 null이다. */
const newLines = () => screen.queryByRole('button', { name: /맨 아래로/ })?.textContent ?? null

beforeEach(() => {
  position = 0
  visibility = 'visible'
  titleBefore = document.title
  document.title = TITLE
  vi.spyOn(Document.prototype, 'visibilityState', 'get').mockImplementation(() => visibility)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(contentHeight)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(CLIENT_HEIGHT)
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() =>
    Math.min(position, bottom()),
  )
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value) => {
    position = Math.min(value, bottom())
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  document.title = titleBefore
})

/** count번 되풀이한 이벤트. */
const times = (count: number, event: ServerEvent) => Array.from({ length: count }, () => event)

/** WsClient처럼 상한을 두고 밀려난 사람의 말을 따로 두는 로그. */
function renderLog(...initial: readonly ServerEvent[]) {
  let seq = 0
  let events: readonly LoggedEvent[] = []
  let olderChat: readonly LoggedEvent[] = []
  const add = (added: readonly ServerEvent[]) => {
    for (const event of added) {
      olderChat = nextOlderChat(olderChat, events.length === LIMIT ? events[0] : undefined)
      events = appendBounded(events, { seq, event }, LIMIT)
      seq += 1
    }
  }
  add(initial)
  const view = render(<GameLog events={events} olderChat={olderChat} />)
  return {
    arrive: (...added: readonly ServerEvent[]) => {
      add(added)
      view.rerender(<GameLog events={events} olderChat={olderChat} />)
    },
  }
}

describe('밀려난 대화의 줄', () => {
  it('`대화` 탭을 보는 동안 옮겨 가도 DOM 노드가 그대로다', () => {
    const log = renderLog(SAID, TOLD, SAID)
    openTab('대화')
    const before = rows()
    expect(before).toHaveLength(3)

    log.arrive(...times(LIMIT - 2, COMBAT))
    expect(rows()).toHaveLength(3)
    rows().forEach((row, index) => expect(row).toBe(before[index]))

    log.arrive(...times(LIMIT, COMBAT))
    expect(rows()).toHaveLength(3)
    rows().forEach((row, index) => expect(row).toBe(before[index]))
  })

  it('`전체` 탭에는 보이지 않는다', () => {
    const log = renderLog(SAID, TOLD)
    log.arrive(...times(LIMIT, COMBAT))

    expect(rows()).toHaveLength(LIMIT)
    expect(gameLog().querySelector('[data-event-type^="chat:"]')).toBeNull()
  })
})

describe('밀려난 대화와 안 본 이야기', () => {
  it('로그에서 빠져도 점과 제목의 수가 남고, 밀려난 대화에서도 빠지면 줄어든다', () => {
    const log = renderLog()
    openTab('전투')
    visibility = 'hidden'
    fireEvent(document, new Event('visibilitychange'))
    log.arrive(TOLD, TOLD)
    expectUnseen(2)

    log.arrive(...times(LIMIT, COMBAT))
    expectUnseen(2)
    expect(document.title).toBe(`(2) ${TITLE}`)

    // 말 100건이 로그를 지나 밀려나야 두 이야기가 모두 빠진다. 먼저 하나만 빠지게 한다.
    log.arrive(...times(OLDER_CHAT_LIMIT - 1, SAID), ...times(LIMIT, COMBAT))
    expectUnseen(1)
    expect(document.title).toBe(`(1) ${TITLE}`)

    log.arrive(SAID, ...times(LIMIT, COMBAT))
    expectUnseen(0)
    expect(document.title).toBe(TITLE)
  })

  it('밀려난 이야기도 `대화` 탭에서 보면 본 것이 된다', () => {
    const log = renderLog()
    openTab('전투')
    log.arrive(TOLD)
    log.arrive(...times(LIMIT, COMBAT))
    expectUnseen(1)

    openTab('대화')
    expect(gameLog().querySelectorAll('[data-event-type="chat:told"]')).toHaveLength(1)
    expectUnseen(0)
  })
})

describe('밀려난 대화와 새 글의 수', () => {
  it('올려 읽는 동안 말이 밀려나도 늘거나 줄지 않는다', () => {
    const log = renderLog(...times(LIMIT, SAID))
    openTab('대화')
    position = bottom() - 200
    fireEvent.scroll(gameLog())

    log.arrive(...times(5, COMBAT))
    expect(rows()).toHaveLength(LIMIT)
    expect(newLines()).toBeNull()

    log.arrive(TOLD, SAID)
    expect(newLines()).toBe('새 글 2개 · 맨 아래로')

    log.arrive(...times(LIMIT, COMBAT))
    expect(newLines()).toBe('새 글 2개 · 맨 아래로')
  })
})
