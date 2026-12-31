import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import type { SocketLike } from './transport/wsClient'

// 명령 입력란 누구·사용자검색 → info:query 프레임 → info:result 로그 행 흐름(info-who-list 스펙 §3.4·T5.5).
// App.info.test.tsx 선례를 따른다. 열 배치·문구 전체는 describeWhoEvent.test.ts가 단정한다.

function renderEntered() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  send.mockClear()
  return { user, send, socket }
}

function commandInput(): HTMLElement {
  return screen.getByLabelText('명령')
}

function logRowCode(text: string): HTMLElement {
  const code = screen
    .getAllByRole('listitem')
    .map((item) => item.querySelector('code'))
    .find((node) => node?.textContent === text)
  if (!code) throw new Error(`로그 행을 찾지 못했다: ${text}`)
  return code
}

const WIDE_HEADER = '사용자            레벨  직업 종족     패거리 칭호                            '
const WIDE_RULE = '----------------------------------------------------------------------'

describe('App 누구·사용자검색', () => {
  it('l 누구 입력은 info:query{who, long:true}를 보내고, 결과를 머리줄·꼬리말이 든 pre-wrap 행으로 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), 'l 누구{Enter}')
    expect(sentFramesOfType(send, 'info:query')).toEqual([
      { type: 'info:query', action: 'who', long: true },
    ])

    emit(socket, {
      type: 'info:result',
      action: 'who',
      layout: 'wide',
      players: [{ name: '홍길동', marked: false, level: 5, class: 2, race: 5, familyId: null, familyName: null }],
    })

    const code = logRowCode(
      [
        WIDE_HEADER,
        WIDE_RULE,
        '홍길동           [ 05 ] 권법 인간족   [중립] 초보',
        '',
        '당신 혼자서 외로이 무한대전을 이용하고 있습니다.',
      ].join('\n'),
    )
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
  })

  it('41자 이름의 사용자검색은 보내지 않고 원문으로 로컬 거부한다', async () => {
    const { user, send } = renderEntered()

    await user.type(commandInput(), `${'ㄱ'.repeat(41)} 사용자검색{Enter}`)

    expect(sentFramesOfType(send, 'info:query')).toEqual([])
    expect(noticeTexts()).toEqual(['현재 이용중이 아닙니다.'])
  })
})
