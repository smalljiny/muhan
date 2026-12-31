import { act, configure, getConfig, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { makeSpell, spellsEvent } from './test/spellFixtures.testutil'
import { invincibleStats, statsEvent } from './test/statsFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// App 명령 입력란의 핵심 동사 배선(command-line-core-verbs D10·D14) — 입력란 줄이 버튼 경로와 같은 와이어
// 프레임을 보내고, 줄임말 대기열을 탄 조각은 100ms 간격으로 나가는지 본다.

function renderWithAliases(entries: AliasEntry[]) {
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, { type: 'alias:table', reason: 'sync', entries })
  send.mockClear()
  return { user, send, socket }
}

function sentFrames(send: Mock<(data: string) => void>): unknown[] {
  return send.mock.calls.map((call) => JSON.parse(call[0]) as unknown)
}

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

// RTL 기본 asyncWrapper는 끝에 실제 setTimeout(0)을 기다리는데, 가짜 시계에서는 그 타이머가 돌지 않아
// user-event 대기가 멈춘다. 이 파일 동안만 그 대기를 빼고(act 감싸기는 그대로) 끝나면 되돌린다.
const defaultAsyncWrapper = getConfig().asyncWrapper

beforeEach(() => {
  vi.useFakeTimers()
  configure({ asyncWrapper: async (cb: () => Promise<unknown>) => cb() })
})

afterEach(() => {
  configure({ asyncWrapper: defaultAsyncWrapper })
  vi.useRealTimers()
})

describe('App 명령 입력란 이동', () => {
  it('`북` 입력란 송신 프레임은 방 패널 `북` 출구 버튼 클릭 프레임과 같다', async () => {
    const { user, send, socket } = renderWithAliases([])
    emit(socket, roomEvent(makeRoom({ exits: ['북', '동'] })))
    send.mockClear()

    await user.type(screen.getByLabelText('명령'), '북{Enter}')
    const typed = sentFrames(send)
    send.mockClear()

    await user.click(within(screen.getByLabelText('방')).getByRole('button', { name: /^북,/ }))
    const clicked = sentFrames(send)

    expect(typed).toEqual([{ type: 'world:move', direction: '북' }])
    expect(clicked).toEqual(typed)
  })

  it('줄임말 `북;북;동`은 즉시 북, 100ms 뒤 북, 200ms 뒤 동을 보낸다', async () => {
    const { user, send } = renderWithAliases([{ name: 'ㄱ', body: '북;북;동' }])

    await user.type(screen.getByLabelText('명령'), 'ㄱ{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'world:move', direction: '북' }])

    advance(100)
    expect(sentFrames(send)).toEqual([
      { type: 'world:move', direction: '북' },
      { type: 'world:move', direction: '북' },
    ])

    advance(100)
    expect(sentFrames(send)).toEqual([
      { type: 'world:move', direction: '북' },
      { type: 'world:move', direction: '북' },
      { type: 'world:move', direction: '동' },
    ])
  })

  it('이름이 동사와 같은 줄임말 `북`이 이동보다 이긴다(command1.c:469)', async () => {
    const { user, send } = renderWithAliases([{ name: '북', body: '남' }])

    await user.type(screen.getByLabelText('명령'), '북{Enter}')
    advance(1000)

    expect(sentFrames(send)).toEqual([{ type: 'world:move', direction: '남' }])
  })
})

describe('App 명령 입력란 공격·주문', () => {
  it('`화염 주문` 입력란 송신 프레임은 `나에게 주문` 추천 버튼 송신 프레임과 같다', async () => {
    const { user, send, socket } = renderWithAliases([])
    const rat = { instanceId: '1:c0', name: '쥐', level: 1, unkillable: false }
    emit(socket, roomEvent(makeRoom({ creatures: [rat] })))
    send.mockClear()

    await user.type(screen.getByLabelText('명령'), '화염 주문{Enter}')
    const typed = sentFrames(send)
    send.mockClear()

    emit(socket, spellsEvent(makeSpell({ name: '화염', targets: ['self'] })))
    await user.type(screen.getByLabelText('명령'), '화염')
    await user.click(screen.getByRole('button', { name: '나에게 주문' }))
    const clicked = sentFrames(send)

    expect(typed).toEqual([{ type: 'progress:cast', spell: '화염' }])
    expect(clicked).toEqual(typed)
  })

  it('`공격` 입력란은 프레임 없이 로그에 원본 문구를 보인다', async () => {
    const { user, send } = renderWithAliases([])

    await user.type(screen.getByLabelText('명령'), '공격{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(noticeTexts()).toEqual(['누구를 공격하시려구요?'])
  })
})

describe('App 명령 입력란 인자 없는 동사', () => {
  // 버튼 활성 조건은 App.test.tsx의 버튼 케이스와 같다 — 입장(driveToEntered) 뒤 무적이 수련장에 있는 상태.
  it.each<[string, string]>([
    ['소지품', 'inventory:list'],
    ['수련', 'progress:train'],
    ['도망', 'combat:flee'],
    ['숨어', 'world:hide'],
    ['잠력격발', 'combat:upDmg'],
  ])('`%s` 입력란 송신 프레임은 버튼 줄 클릭 프레임과 같다', async (verb, type) => {
    const { user, send, socket } = renderWithAliases([])
    emit(socket, statsEvent(invincibleStats()))
    emit(socket, roomEvent(makeRoom({ trainingClass: 1 })))
    send.mockClear()

    await user.type(screen.getByLabelText('명령'), `${verb}{Enter}`)
    const typed = sentFrames(send)
    send.mockClear()

    const button = within(screen.getByRole('group', { name: '이어 쓸 말' })).getByRole('button', {
      name: verb,
    })
    expect(button).toBeEnabled()
    await user.click(button)
    const clicked = sentFrames(send)

    expect(typed).toEqual([{ type }])
    expect(clicked).toEqual(typed)
  })
})

describe('App 명령 입력란 물건 숨기기', () => {
  it('`사과 숨겨`는 world:hideItem 프레임 하나를 보낸다', async () => {
    const { user, send } = renderWithAliases([])

    await user.type(screen.getByLabelText('명령'), '사과 숨겨{Enter}')

    expect(sentFrames(send)).toEqual([{ type: 'world:hideItem', target: '사과' }])
  })

  it('`사과 100 숨겨`는 프레임 없이 로그에 원본 문구를 보인다', async () => {
    const { user, send } = renderWithAliases([])

    await user.type(screen.getByLabelText('명령'), '사과 100 숨겨{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(noticeTexts()).toEqual(['그런것은 여기 없어요.'])
  })
})
