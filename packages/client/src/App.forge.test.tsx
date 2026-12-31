import { act, configure, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import type { SocketLike } from './transport/wsClient'

// App 대장간 대화 배선(smithy-forge-commands 계획 Story 6 T6.5, 스펙 §3.4·§3.5) — 쓰기 허락(forge:composing) 뒤
// 입력란 줄은 명령 해석·줄임말 펼치기·명령 대기열을 거치지 않고 composer 대장간 갈래로 가며, 확인 줄에서
// forge:make 하나로 나간다. 단계 질문은 입력란 hint, 재질문·취소는 로그의 `알림` 줄이다.

// command7.c:714·:929 — 종류 질문은 로그에만 나온다.
const KIND_PROMPT = '어떤 종류의 무기를 원하십니까? 1. 도 2. 검 3. 봉 4. 창 5. 궁 ?'
// command7.c:734-735
const MATERIAL_HINT =
  '타격치에 영향을 주는 재료를 선택하십시요. 1.강 철 오만냥 2.귀금속 이십만냥 3.금강석 삼십만냥'
// command7.c:771-772
const TEMPER_HINT =
  '훌륭한  무기는  담금질로 내구력이  향상됩니다. 몇번의  담금질을 원합니까? ' +
  '1. 100번 오만냥 2. 200번 이십만냥  3. 300번 오십만냥 4. 400번 백만냥 5. 500번 이백만냥'
// command7.c:811-812
const NAME_HINT =
  '당신의 무기의 이름을 지으십시요. 나중에 이름을 고칠수 없으니 조심해서 지으셔야 합니다'
// command7.c:833
const CONFIRM_HINT = '모든것에 만족하십니까? (예/아니오)'
// command7.c:728
const CHOOSE_ONE = '하나를 선택하시오:'
// command7.c:752-753
const CLASS_BARRED_RETRY = '당신은 이런 무기를 사용할 능력이 없습니다. 다른재료를 선택하십시요'
// command7.c:853
const CANCELLED = '무기 제련을 취소하였습니다.'

function renderEntered(entries: AliasEntry[] = []) {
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

const input = () => screen.getByLabelText('명령')
// 원문의 겹친 공백을 그대로 비교한다 — 기본 matcher의 공백 접기를 끈다.
const exact = { normalizer: (text: string) => text }

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

// App.mail.test.tsx와 같은 이유로 가짜 시계 동안 RTL asyncWrapper의 실제 setTimeout(0) 대기를 뺀다.
const defaultAsyncWrapper = getConfig().asyncWrapper

beforeEach(() => {
  vi.useFakeTimers()
  configure({ asyncWrapper: async (cb: () => Promise<unknown>) => cb() })
})

afterEach(() => {
  configure({ asyncWrapper: defaultAsyncWrapper })
  vi.useRealTimers()
})

describe('App 대장간 대화', () => {
  it('제련 → 다섯 줄을 단계마다 hint를 바꾸며 모아 확인 줄에서 forge:make 하나로 보낸다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(input(), '제련{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'forge:open', variant: 'forge' }])
    send.mockClear()

    emit(socket, { type: 'forge:composing', variant: 'forge', classBarred: false })
    expect(screen.getByText(KIND_PROMPT)).toBeInTheDocument()
    expect(input()).toHaveAttribute('placeholder', ': ')

    await user.type(input(), '2{Enter}')
    expect(screen.getByText(MATERIAL_HINT, exact)).toBeInTheDocument()
    await user.type(input(), '3{Enter}')
    expect(screen.getByText(TEMPER_HINT, exact)).toBeInTheDocument()
    expect(screen.queryByText(MATERIAL_HINT, exact)).not.toBeInTheDocument()
    await user.type(input(), '5{Enter}')
    expect(screen.getByText(NAME_HINT, exact)).toBeInTheDocument()
    await user.type(input(), '용검{Enter}')
    expect(screen.getByText(CONFIRM_HINT, exact)).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()

    await user.type(input(), '예{Enter}')
    expect(sentFrames(send)).toEqual([
      { type: 'forge:make', variant: 'forge', kind: 2, material: 3, temper: 5, name: '용검' },
    ])
    expect(screen.queryByText(CONFIRM_HINT, exact)).not.toBeInTheDocument()
    expect(input()).not.toHaveAttribute('placeholder', ': ')
    send.mockClear()

    await user.type(input(), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it('무기만들기 → forge:open{newforge}, 대화 중 줄은 명령·줄임말로 해석되지 않는다', async () => {
    const { user, send, socket } = renderEntered([{ name: 'ㅁ', body: '사과 버려;배 버려' }])

    await user.type(input(), '아무거나 무기만들기{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'forge:open', variant: 'newforge' }])
    send.mockClear()

    emit(socket, { type: 'forge:composing', variant: 'newforge', classBarred: false })
    await user.type(input(), 'ㅁ{Enter}')
    advance(1000)
    expect(send).not.toHaveBeenCalled()
    expect(noticeTexts()).toEqual([CHOOSE_ONE])

    for (const line of ['1', '3', '2', '아무 이름', '예스'])
      await user.type(input(), `${line}{Enter}`)
    expect(sentFrames(send)).toEqual([
      {
        type: 'forge:make',
        variant: 'newforge',
        kind: 1,
        material: 3,
        temper: 2,
        name: '아무 이름',
      },
    ])
  })

  it('재질문 줄은 로그에 보이고 보내지 않으며 hint는 그 단계에 남는다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, { type: 'forge:composing', variant: 'forge', classBarred: true })

    await user.type(input(), '1{Enter}')
    await user.type(input(), '3{Enter}')
    expect(noticeTexts()).toEqual([CLASS_BARRED_RETRY])
    expect(screen.getByText(MATERIAL_HINT, exact)).toBeInTheDocument()

    await user.type(input(), '1{Enter}')
    await user.type(input(), '1{Enter}')
    await user.type(input(), '(검){Enter}')
    expect(noticeTexts()).toEqual([
      CLASS_BARRED_RETRY,
      '이름에는 괄호가 들어갈수 없습니다. 이름을 다시 넣으십시요:',
    ])
    expect(screen.getByText(NAME_HINT, exact)).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()
  })

  it('확인 줄이 `예`가 아니면 취소 줄을 남기고 명령 해석으로 돌아온다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, { type: 'forge:composing', variant: 'forge', classBarred: false })

    for (const line of ['1', '1', '1', '도검', '아니오']) await user.type(input(), `${line}{Enter}`)
    expect(noticeTexts()).toEqual([CANCELLED])
    expect(send).not.toHaveBeenCalled()

    await user.type(input(), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })
})
