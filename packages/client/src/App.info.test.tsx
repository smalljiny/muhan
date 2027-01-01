import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import type { SocketLike } from './transport/wsClient'

// 명령 입력란 정보 명령(비교·상태·시간·봐) → info:query 프레임 → info:result 로그 행 흐름
// (info-compare-status-time 스펙 §3.3·T7.4). App.merchant.test.tsx 선례를 따른다. 문구 표 전체는
// describeInfoEvent.test.ts가, 색 단계 표 전체는 GameLog.multiline.test.tsx가 단정한다.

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

describe('App 정보 명령', () => {
  it('비교 입력은 info:query{compare}를 보내고, 결과를 받으면 원문 문구가 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '장검 2 비교{Enter}')
    expect(sentFramesOfType(send, 'info:query')).toEqual([
      { type: 'info:query', action: 'compare', target: '장검', ordinal: 2 },
    ])

    emit(socket, {
      type: 'info:result',
      action: 'compare',
      item: '장검',
      kind: 'weapon',
      minLevel: 12,
      perClass: null,
    })

    expect(logRowCode('장검은 12 레벨부터 무장할 수 있습니다.')).toBeInTheDocument()
  })

  it('상태 입력은 info:query{status}를 보내고, 결과 행에 hp-bar-<tier> 클래스와 막대가 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '오크 상태{Enter}')
    expect(sentFramesOfType(send, 'info:query')).toEqual([
      { type: 'info:query', action: 'status', target: '오크' },
    ])

    emit(socket, { type: 'info:result', action: 'status', name: '오크', cells: 6, tier: 'magenta' })

    const code = logRowCode(`오크 : [${'='.repeat(6)}${' '.repeat(9)}]`)
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code.closest('li')).toHaveClass('hp-bar-magenta')
  })

  it('시간 입력은 인자 없는 info:query{time}을 보내고, 결과를 두 줄 행으로 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '아무거나 시간{Enter}')
    expect(sentFramesOfType(send, 'info:query')).toEqual([{ type: 'info:query', action: 'time' }])

    // 사용자 시간대 형식이라 같은 Date로 기대값을 만든다.
    const realTimeMs = new Date(2026, 11, 20, 9, 5, 3).getTime()
    emit(socket, { type: 'info:result', action: 'time', gameHour: 13, realTimeMs })

    const code = logRowCode('현재 시간: 오후 1시.\n실제 시간: 2026-12-20 09:05:03.')
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
  })

  it('인자 없는 비교는 빈 target을 보내고, 서버 거부 error{rule_rejected}를 원문으로 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '비교{Enter}')
    expect(sentFramesOfType(send, 'info:query')).toEqual([
      { type: 'info:query', action: 'compare', target: '' },
    ])

    emit(socket, { type: 'error', code: 'rule_rejected', message: '무엇을 비교하시려고요?' })

    expect(noticeTexts()).toEqual(['무엇을 비교하시려고요?'])
  })

  it('서수가 범위 밖인 상태는 보내지 않고 원문으로 로컬 거부한다', async () => {
    const { user, send } = renderEntered()

    await user.type(commandInput(), '오크 0 상태{Enter}')

    expect(sentFramesOfType(send, 'info:query')).toEqual([])
    expect(noticeTexts()).toEqual(['그런것은 여기에 없습니다.'])
  })

  it('봐 입력은 빈 target의 info:query{look}을 보내고, 방 결과를 여러 줄 한 행으로 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '봐{Enter}')
    expect(sentFramesOfType(send, 'info:query')).toEqual([
      { type: 'info:query', action: 'look', target: '' },
    ])

    emit(socket, {
      type: 'info:result',
      action: 'look',
      kind: 'room',
      view: {
        roomId: 7,
        name: '광장',
        longDesc: '넓은 광장입니다.',
        exits: ['북'],
        exitPlaces: [null],
        occupants: [
          { characterId: 'c1', name: '용사' },
          { characterId: 'c2', name: '무한도사' },
        ],
        items: [{ instanceId: 'i1', name: '단검' }],
        creatures: [{ instanceId: 'm1', name: '노동자', level: 3, unkillable: false }],
        trainingClass: null,
        services: [],
      },
    })

    // 관찰자 본인(c1, 용사)은 점유자 줄에서 빠진다.
    const code = logRowCode(
      [
        '== 광장 ==',
        '',
        '넓은 광장입니다.',
        '[ 출구 : 북 ]',
        '무한도사님이 서 있습니다.',
        '노동자',
        '단검이 놓여져 있습니다.',
      ].join('\n'),
    )
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
  })

  it('서수가 범위 밖인 봐는 보내지 않고 원문으로 로컬 거부한다', async () => {
    const { user, send } = renderEntered()

    await user.type(commandInput(), '오크 0 봐{Enter}')

    expect(sentFramesOfType(send, 'info:query')).toEqual([])
    expect(noticeTexts()).toEqual(['그런 건 보이지 않습니다.'])
  })
})
