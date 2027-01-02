import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { alignClocks } from './test/alignedClock.testutil'
import { driveToEntered, emit, hello, makeFakeSocket } from './test/appHarness.testutil'
import { makeCreatures, makeRoom, roomEvent, talkPartner } from './test/roomFixtures.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// 직업과 방에 따라 `수련`과 `잠력격발`이 보이는지 본다(#560). 자격의 규칙은 shared의 eligibility.test.ts가, 막 옮겨 온
// 버튼의 누름은 SuggestionBar.fixedArrival.test.tsx가 본다.

const FIGHTER = 4
const INVINCIBLE = 9
const TRANSCENDENT = 10

const trainingRoom = (trainingClass: number | null) => roomEvent(makeRoom({ trainingClass }))
const statsOf = (cls: number) => statsEvent(makeStats({ class: cls }))

function renderEntered(...events: readonly unknown[]) {
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  for (const event of events) emit(socket, event)
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as unknown)
  return { socket, frames }
}

const bar = () => within(screen.getByRole('group', { name: '이어 쓸 말' }))
/** 줄 끝의 고정 버튼. `숨어`부터 끝까지다. */
const fixedLabels = () => {
  const labels = bar()
    .getAllByRole('button')
    .map((it) => it.textContent)
  return labels.slice(labels.indexOf('숨어'))
}
const submit = (text: string) => {
  const input = screen.getByRole('textbox', { name: '명령' })
  fireEvent.change(input, { target: { value: text } })
  fireEvent.submit(input)
}

describe('App 직업과 방에 따른 고정 버튼', () => {
  it.each<[string, number, number | null, readonly string[]]>([
    ['직업에 맞는 수련장', FIGHTER, FIGHTER, ['숨어', '수련']],
    ['다른 직업의 수련장', FIGHTER, 1, ['숨어']],
    ['수련장이 아닌 방', FIGHTER, null, ['숨어']],
    ['무적과 아무 수련장', INVINCIBLE, 1, ['숨어', '수련', '잠력격발']],
    ['무적과 수련장이 아닌 방', INVINCIBLE, null, ['숨어', '잠력격발']],
    ['초인과 수련장', TRANSCENDENT, 1, ['숨어', '잠력격발']],
  ])('%s: 직업 %i, 수련장 %s', (_name, cls, trainingClass, expected) => {
    renderEntered(trainingRoom(trainingClass), statsOf(cls))

    expect(fixedLabels()).toEqual(expected)
  })

  it('스탯이 오기 전에는 수련장이어도 둘 다 없다', () => {
    const { socket } = renderEntered(trainingRoom(FIGHTER))
    expect(fixedLabels()).toEqual(['숨어'])

    emit(socket, statsOf(FIGHTER))
    expect(fixedLabels()).toEqual(['숨어', '수련'])
  })

  it('방 정보가 오기 전에는 수련이 없다', () => {
    renderEntered(statsOf(INVINCIBLE))

    expect(fixedLabels()).toEqual(['숨어', '잠력격발'])
  })

  it('경험치와 돈이 모자라도 수련이 보인다', () => {
    renderEntered(
      trainingRoom(FIGHTER),
      statsEvent(makeStats({ class: FIGHTER, level: 50, experience: 0, gold: 0 })),
    )

    expect(fixedLabels()).toEqual(['숨어', '수련'])
  })
})

describe('App 접속 중의 변화', () => {
  it('방을 다시 받지 않고 스탯만 와도 두 버튼이 바뀐다', () => {
    const { socket } = renderEntered(trainingRoom(1), statsOf(FIGHTER))
    expect(fixedLabels()).toEqual(['숨어'])

    emit(socket, statsOf(1))
    expect(fixedLabels()).toEqual(['숨어', '수련'])

    emit(socket, statsOf(INVINCIBLE))
    expect(fixedLabels()).toEqual(['숨어', '수련', '잠력격발'])

    emit(socket, statsOf(TRANSCENDENT))
    expect(fixedLabels()).toEqual(['숨어', '잠력격발'])
  })

  it('방을 옮기면 스탯을 다시 받지 않아도 수련이 바뀐다', () => {
    const { socket } = renderEntered(trainingRoom(null), statsOf(FIGHTER))

    emit(socket, trainingRoom(FIGHTER))
    expect(fixedLabels()).toEqual(['숨어', '수련'])

    emit(socket, trainingRoom(1))
    expect(fixedLabels()).toEqual(['숨어'])
  })

  it.each(['session:entered', 'session:resumed'])(
    '%s로 다른 캐릭터가 들어오면 그 스탯이 올 때까지 앞 캐릭터의 직업을 쓰지 않는다',
    (type) => {
      const { socket } = renderEntered(trainingRoom(1), statsOf(INVINCIBLE))
      expect(fixedLabels()).toEqual(['숨어', '수련', '잠력격발'])

      hello(socket)
      emit(socket, { type, characterId: 'c2' })
      expect(fixedLabels()).toEqual(['숨어'])
      emit(socket, trainingRoom(1))
      expect(fixedLabels()).toEqual(['숨어'])

      emit(socket, statsOf(1))
      expect(fixedLabels()).toEqual(['숨어', '수련'])
    },
  )
})

describe('App 나타난 버튼의 누름', () => {
  alignClocks()

  it.each([
    ['수련', 'progress:train'],
    ['잠력격발', 'combat:upDmg'],
  ])('스탯이 와서 나타난 %s은 700ms 뒤에 눌러야 나간다', (label, type) => {
    const { socket, frames } = renderEntered(trainingRoom(1))
    emit(socket, statsOf(INVINCIBLE))
    const press = () => fireEvent.click(bar().getByRole('button', { name: label }))

    press()
    expect(frames()).toEqual([])

    vi.setSystemTime(Date.now() + 700)
    press()
    expect(frames()).toEqual([{ type }])
  })
})

describe('App 버튼이 없을 때 직접 친 명령', () => {
  it.each<[string, readonly unknown[]]>([
    ['스탯을 모름', []],
    ['자격이 없음', [statsOf(FIGHTER)]],
  ])('%s: 세 명령이 그대로 나간다', (_name, stats) => {
    const { frames } = renderEntered(
      roomEvent(makeRoom({ creatures: makeCreatures([talkPartner('계석치무')]) })),
      ...stats,
    )
    expect(fixedLabels()).toEqual(['숨어'])
    expect(screen.queryByRole('button', { name: '공격' })).not.toBeInTheDocument()

    for (const line of ['계석치무 공격', '수련', '잠력격발']) submit(line)

    expect(frames()).toEqual([
      { type: 'combat:attack', target: '계석치무' },
      { type: 'progress:train' },
      { type: 'combat:upDmg' },
    ])
  })
})
