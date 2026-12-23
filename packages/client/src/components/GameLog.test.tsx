import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { makeEmptyRoom, makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import { appendBounded } from '../transport/appendBounded'
import { EVENT_LOG_LIMIT } from '../transport/wsClient'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'
import type { ChatStreamChannel } from './streamChannel'

const S = SERVER_EVENT_SAMPLES
const PLAZA = roomEvent(makeRoom())
const PLAZA_REFRESHED = roomEvent(makeRoom({ creatures: [] }))
const ALLEY = roomEvent(makeEmptyRoom())
const DARK = roomEvent(makeRoom({ name: '', obscured: 'dark' }))

function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

const gameLog = () => screen.getByRole('log', { name: '기록' })
const rows = () => within(gameLog()).queryAllByRole('listitem')
const types = () => rows().map((row) => row.getAttribute('data-event-type'))
const bands = () => rows().filter((row) => row.querySelector('code') === null)
const currentNames = () =>
  rows()
    .filter((row) => row.getAttribute('aria-current') === 'location')
    .map((row) => row.querySelector('strong')?.textContent)

describe('GameLog 방 띠', () => {
  it('방 이름과 출구와 설명을 그린다', () => {
    render(<GameLog events={logged([PLAZA])} />)

    const band = within(rows()[0] as HTMLElement)
    expect(band.getByText('무한의 광장')).toBeInTheDocument()
    expect(band.getByText('북 · 동')).toBeInTheDocument()
    expect(band.getByText('넓은 광장이 펼쳐져 있다.')).toBeInTheDocument()
    expect(gameLog()).not.toHaveTextContent('#1')
    expect(gameLog()).not.toHaveTextContent('world:room')
  })

  it('방 이름은 제목 역할이 아니다', () => {
    render(<GameLog events={logged([PLAZA])} />)

    expect(bands()).toHaveLength(1)
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  })

  it('이름과 출구와 설명이 비면 대체 문구를 쓴다', () => {
    const empty = roomEvent(makeRoom({ name: '', exits: [], longDesc: '' }))
    render(<GameLog events={logged([empty])} />)

    const band = within(rows()[0] as HTMLElement)
    expect(band.getByText('이름 없는 곳')).toBeInTheDocument()
    expect(band.getByText('나갈 곳이 없다.')).toBeInTheDocument()
    expect(band.getByText('설명이 없다.')).toBeInTheDocument()
  })

  it('서버 문자열을 마크업으로 풀지 않는다', () => {
    const room = roomEvent(
      makeRoom({ name: '<i>이름</i>', exits: ['<i>문</i>'], longDesc: '<i>설명</i>' }),
    )
    render(<GameLog events={logged([room])} />)

    expect(gameLog().querySelector('i')).toBeNull()
    for (const text of ['<i>이름</i>', '<i>문</i>', '<i>설명</i>']) {
      expect(within(gameLog()).getByText(text)).toBeInTheDocument()
    }
  })

  it('방을 옮기면 지난 띠는 남고 새 띠만 지금 있는 곳이다', () => {
    const events = logged([PLAZA])
    const { rerender } = render(<GameLog events={events} />)
    expect(currentNames()).toEqual(['무한의 광장'])

    rerender(<GameLog events={[...events, { seq: 1, event: ALLEY }]} />)

    expect(bands()).toHaveLength(2)
    expect(currentNames()).toEqual(['좁은 골목'])
  })

  it('같은 방의 갱신은 그리지 않는다', () => {
    render(<GameLog events={logged([PLAZA, S['mail:waiting'], PLAZA_REFRESHED])} />)

    expect(types()).toEqual(['world:room', 'mail:waiting'])
  })

  it('가려진 방은 번호가 같아도 원문 줄이고, 다시 보이면 띠를 그린다', () => {
    render(<GameLog events={logged([PLAZA, DARK, DARK, PLAZA])} />)

    expect(types()).toEqual(Array(4).fill('world:room'))
    expect(rows().map((row) => row.querySelector('code')?.textContent)).toEqual([
      undefined,
      '너무 어두워서 볼 수가 없습니다.',
      '너무 어두워서 볼 수가 없습니다.',
      undefined,
    ])
    expect(rows()[3]).toHaveAttribute('aria-current', 'location')
    expect(rows()[0]).not.toHaveAttribute('aria-current')
  })

  it('버퍼 앞의 방이 잘려도 남은 같은 방의 갱신을 띠로 그리지 않는다', () => {
    const filler = Array.from({ length: EVENT_LOG_LIMIT - 2 }, () => S['mail:waiting'])
    const [plaza, refreshed, ...rest] = logged([PLAZA, PLAZA_REFRESHED, ...filler])
    if (plaza === undefined || refreshed === undefined) throw new Error('표본이 모자란다')
    const events = [plaza, { ...refreshed, previousRoom: { roomId: PLAZA.roomId } }, ...rest]
    const { rerender } = render(<GameLog events={events} />)
    expect(currentNames()).toEqual(['무한의 광장'])

    const added = { seq: EVENT_LOG_LIMIT, event: S['mail:waiting'] }
    rerender(<GameLog events={appendBounded(events, added, EVENT_LOG_LIMIT)} />)

    expect(bands()).toHaveLength(0)
  })

  it('방을 옮겨도 앞 방의 입퇴장 줄이 남는다', () => {
    render(<GameLog events={logged([PLAZA, S['world:presence'], ALLEY])} />)

    expect(rows()[1]).toHaveTextContent('개발전사님이 도착하였습니다.')
    expect(bands()).toHaveLength(2)
  })
})

describe('GameLog 탭', () => {
  const EVENTS = logged([
    PLAZA,
    S['combat:attacked'],
    S['chat:told'],
    S['chat:tellSent'],
    S['chat:notice'],
    S['mail:waiting'],
    ALLEY,
  ])
  const ALL = EVENTS.map(({ event }) => event.type)
  const hide = (...ids: ChatStreamChannel[]) => new Set(ids)
  const tabs = () => within(screen.getByRole('group', { name: '보기' })).getAllByRole('button')
  const pressed = () =>
    tabs()
      .filter((tab) => tab.getAttribute('aria-pressed') === 'true')
      .map((tab) => tab.textContent)

  async function pick(name: string) {
    await userEvent.setup().click(screen.getByRole('button', { name }))
  }

  it('전체, 전투, 대화 순서이고 처음에는 전체를 고른다', () => {
    render(<GameLog events={EVENTS} />)

    expect(tabs().map((tab) => tab.textContent)).toEqual(['전체', '전투', '대화'])
    expect(pressed()).toEqual(['전체'])
    expect(types()).toEqual(ALL)
  })

  it.each([
    ['전투', ['combat:attacked']],
    ['대화', ['chat:told', 'chat:tellSent', 'chat:notice']],
  ])('%s 탭은 그 분류의 줄만 보인다', async (name, expected) => {
    render(<GameLog events={EVENTS} />)

    await pick(name)

    expect(pressed()).toEqual([name])
    expect(types()).toEqual(expected)
  })

  it('전체로 돌아오면 띠가 그대로다', async () => {
    render(<GameLog events={EVENTS} />)
    await pick('대화')
    await pick('전체')

    expect(types()).toEqual(ALL)
    expect(currentNames()).toEqual(['좁은 골목'])
  })

  it('끈 채널은 모든 탭에서 빠지고 본인이 보낸 줄은 남는다', async () => {
    render(<GameLog events={EVENTS} hidden={hide('tell', 'notice')} />)
    expect(types()).toEqual(ALL.filter((type) => type !== 'chat:told' && type !== 'chat:notice'))

    await pick('대화')
    expect(types()).toEqual(['chat:tellSent'])

    await pick('전투')
    expect(types()).toEqual(['combat:attacked'])
  })

  it('본인 id로 본인이 한 말을 가린다', async () => {
    const mine: ServerEvent = { ...S['chat:said'], channel: 'say', speakerCharacterId: 'c1' }
    const theirs: ServerEvent = { ...mine, speakerCharacterId: 'c2' }
    render(<GameLog events={logged([mine, theirs])} hidden={hide('say')} selfCharacterId="c1" />)
    expect(types()).toEqual(['chat:said'])

    await pick('대화')
    expect(types()).toEqual(['chat:said'])
  })

  it('고른 탭은 새 줄이 와도 유지되고 다시 마운트하면 전체다', async () => {
    const { rerender, unmount } = render(<GameLog events={EVENTS} />)
    await pick('전투')

    rerender(<GameLog events={[...EVENTS, { seq: 99, event: S['combat:flee'] }]} />)
    expect(types()).toEqual(['combat:attacked', 'combat:flee'])

    unmount()
    render(<GameLog events={EVENTS} />)
    expect(pressed()).toEqual(['전체'])
    expect(localStorage).toHaveLength(0)
  })
})
