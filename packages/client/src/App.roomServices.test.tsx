import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { commandTexts, input, renderWith, suggestionLabels } from './test/optionsTable.testutil'
import { button, PHONE, queryButton } from './test/phoneKeyboard.testutil'
import { makeCreatures, makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { RoomState } from './transport/roomState'

// 상점, 은행, 우체국의 추천 버튼(docs/specs/transport-shell.md 「시설의 명령」)을 누르면 나가는 프레임과 로그에 남는 글. 추천의 차례와
// 이름의 수는 suggestions.test.ts가, 좁은 화면에서 보이는 자리는 e2e/roomServices.spec.ts가 본다.

type Service = RoomState['services'][number]

const DESKTOP = 1440

const BUTTONS: readonly [string, Service, object][] = [
  ['품목', 'shop', { type: 'item:shop', action: 'list' }],
  ['잔액', 'bank', { type: 'item:bank', action: 'balance' }],
  ['보관물', 'bank', { type: 'item:bank', action: 'list' }],
  ['편지받기', 'post', { type: 'mail:read' }],
]

const roomWith = (...services: readonly Service[]) =>
  roomEvent(makeRoom({ services: [...services] }))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe.each([
  ['넓은 화면', DESKTOP, false],
  ['터치 배치', PHONE, true],
] as const)('App 시설의 명령 버튼 — %s', (_name, width, coarse) => {
  it.each(BUTTONS)(
    '%s: 누르면 그 명령이 나가고 로그에 글이 남는다',
    async (label, service, frame) => {
      stubViewport(width, { coarse })
      const { user, frames } = renderWith(roomWith(service))

      await user.click(button(label))

      expect(frames()).toEqual([frame])
      expect(commandTexts()).toEqual([label])
    },
  )

  it('시설이 없는 방으로 옮기면 사라진다', () => {
    stubViewport(width, { coarse })
    const { socket } = renderWith(roomWith('shop'))
    expect(button('품목')).toBeInTheDocument()

    emit(socket, roomWith())

    expect(queryButton('품목')).toBeNull()
  })
})

describe('App 시설의 명령 버튼', () => {
  it.each(BUTTONS)(
    '%s: 넓은 화면에서 글을 친 것과 프레임과 명령 줄이 같다',
    async (label, service) => {
      stubViewport(DESKTOP)
      const traceOf = async (
        act: (user: ReturnType<typeof renderWith>['user']) => Promise<void>,
      ) => {
        const { user, frames } = renderWith(roomWith(service))
        await act(user)
        const trace = { frames: frames(), commands: commandTexts() }
        cleanup()
        return trace
      }

      const typed = await traceOf((user) => user.type(input(), `${label}{Enter}`))
      expect(typed.frames).toHaveLength(1)
      const pressed = await traceOf((user) => user.click(button(label)))

      expect(pressed).toEqual(typed)
    },
  )

  it('터치 배치의 상점에서 대상이 넷이면 이름 셋 뒤에 더 보기가 있다', () => {
    stubViewport(PHONE, { coarse: true })
    const creatures = makeCreatures(['들쥐', '늑대', '토끼', '여우'])
    renderWith(roomEvent(makeRoom({ creatures, occupants: [], items: [], services: ['shop'] })))

    expect(suggestionLabels()).toEqual([
      ...['도망', '봐', '소지품', '품목', '도움말'],
      ...['들쥐›', '늑대›', '토끼›', '더 보기›', '숨어'],
    ])
  })
})
