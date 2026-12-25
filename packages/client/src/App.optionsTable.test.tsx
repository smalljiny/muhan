import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import {
  cleared,
  commandTexts,
  gameLog,
  input,
  lineTexts,
  type Name,
  NAMES,
  OPTIONS,
  type OptionsEvent,
  RECALL_SET,
  renderWith,
  row,
  rowsOf,
  tableAt,
  tables,
  type User,
  valueCell,
  valuesOf,
} from './test/optionsTable.testutil'
import { stubViewport } from './test/viewport.testutil'
import { EVENT_LOG_LIMIT } from './transport/wsClient'

// 설정 표(web-client-options-table 스펙 §3.1~§3.3) — 지금 값을 보이고, 누르면 친 것과 같이 바뀌며, 바뀐 것이 한 줄로
// 남는지 본다. 표의 글은 logTable.options.test.ts가, 그리는 방법을 정하는 규칙은 optionsState.test.ts가, 도망수치
// 줄과 못 쓰는 때는 App.optionsTableRows.test.tsx가 본다.

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** 줄과 표 하나를 100px로 친다. 내용의 높이를 읽는 함수를 돌려준다. */
function installScrollModel(log: HTMLElement): () => number {
  const height = () => log.querySelectorAll('[data-event-type], [data-command]').length * 100
  Object.defineProperty(log, 'scrollHeight', { configurable: true, get: height })
  Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 50 })
  return height
}

describe('App 설정 표', () => {
  it('제목, 덧붙이는 말, 다섯 줄을 보인다', () => {
    renderWith(OPTIONS)

    expect(tables()).toHaveLength(1)
    expect(tableAt(0)).toHaveTextContent('눌러서 바꿉니다')
    expect(rowsOf(0).map((it) => it.textContent)).toEqual([
      '이야기듣기 다른 사람의 이야기를 받습니다 설정',
      '잡담듣기 모두에게 하는 말을 봅니다 설정',
      '환호듣기 환호를 봅니다 설정',
      '도망수치 체력이 이보다 낮아지면 도망칩니다 50',
      '패거리귀환 귀환할 때 패거리 존으로 갑니다 미설정',
    ])
    expect(within(tableAt(0)).getAllByRole('button')).toHaveLength(NAMES.length)
  })

  it('켜진 값과 꺼진 값의 모양이 다르고, 값의 자리는 바뀌어도 읽지 않는다', () => {
    renderWith(OPTIONS)

    expect(valueCell('이야기듣기').className).toBe(valueCell('도망수치').className)
    expect(valueCell('이야기듣기').className).not.toBe(valueCell('패거리귀환').className)
    for (const name of NAMES) expect(valueCell(name)).toHaveAttribute('aria-live', 'off')
  })

  it('표와 바뀐 줄은 전체 탭에만 있다', async () => {
    const { user } = renderWith(OPTIONS, { ...OPTIONS, tells: false })
    expect(lineTexts()).toEqual(['이야기듣기: 미설정'])

    for (const tab of ['전투', '대화']) {
      await user.click(screen.getByRole('button', { name: tab }))
      expect(tables()).toEqual([])
      expect(lineTexts()).toEqual([])
    }
  })

  it('앞의 표가 로그의 상한으로 빠져도 바뀐 줄이 표로 바뀌지 않는다', () => {
    const { socket } = renderWith(OPTIONS, { ...OPTIONS, tells: false })
    expect(tables()).toHaveLength(1)

    // 앞의 표까지만 빠지고 바뀐 줄은 남는다. 하나마다 다시 그리면 느린 CI에서 시간을 넘기므로 묶어서 한 번 그린다.
    act(() => {
      for (let i = 0; i < EVENT_LOG_LIMIT - 1; i++) emit(socket, { type: 'mail:waiting' })
    })

    expect(tables()).toEqual([])
    expect(lineTexts()).toHaveLength(EVENT_LOG_LIMIT)
    expect(lineTexts()[0]).toBe('이야기듣기: 미설정')
  })
})

describe('App 설정 표 누르기', () => {
  const set = (option: string) => ({ type: 'character:setOption', option })
  it.each<
    [string, Name, Partial<OptionsEvent>, string, object, readonly unknown[], string, string]
  >([
    [
      '끄기',
      '이야기듣기',
      {},
      '이야기듣기 설정',
      set('tells'),
      [{ ...OPTIONS, tells: false }],
      '미설정',
      '이야기듣기: 미설정',
    ],
    [
      '켜기',
      '이야기듣기',
      { tells: false },
      '이야기듣기 설정',
      set('tells'),
      [OPTIONS],
      '설정',
      '이야기듣기: 설정',
    ],
    [
      '끄기',
      '잡담듣기',
      {},
      '잡담듣기 설정',
      set('broadcast'),
      [{ ...OPTIONS, broadcast: false }],
      '미설정',
      '잡담듣기: 미설정',
    ],
    [
      '끄기',
      '환호듣기',
      {},
      '환호듣기 설정',
      set('cheer'),
      [{ ...OPTIONS, cheer: false }],
      '미설정',
      '환호듣기: 미설정',
    ],
    [
      '켜기',
      '패거리귀환',
      {},
      '패거리귀환 설정',
      set('familyRecall'),
      [RECALL_SET, { ...OPTIONS, familyRecall: true }],
      '설정',
      '패거리 존으로 귀환을 합니다.',
    ],
    [
      '끄기',
      '패거리귀환',
      { familyRecall: true },
      '패거리귀환 해제',
      { type: 'character:clearOption', option: 'familyRecall' },
      [cleared('familyRecall')],
      '미설정',
      '광장으로 귀환합니다.',
    ],
  ])(
    '%s %s: 친 것과 같고, 결과가 표의 값과 한 줄로 보인다',
    async (_what, name, patch, text, frame, replies, value, line) => {
      const start = { ...OPTIONS, ...patch }
      const traceOf = async (run: (user: User) => Promise<void>) => {
        const { user, frames } = renderWith(start)
        await run(user)
        const trace = { frames: frames(), commands: commandTexts() }
        cleanup()
        return trace
      }
      const typed = await traceOf((user) => user.type(input(), `${text}{Enter}`))
      expect(typed).toEqual({ frames: [frame], commands: [text] })
      expect(await traceOf((user) => user.click(row(name)))).toEqual(typed)

      const { user, socket } = renderWith(start)
      fireEvent.change(input(), { target: { value: '쓰던 글' } })
      const pressed = row(name)
      await user.click(pressed)
      for (const reply of replies) emit(socket, reply)

      expect(tables()).toHaveLength(1)
      expect(row(name)).toBe(pressed)
      expect(valueCell(name)).toHaveTextContent(new RegExp(`^${value}$`))
      expect(lineTexts()).toEqual([line])
      expect(input()).toHaveValue('쓰던 글')
    },
  )

  it('패거리에 들지 않았으면 거절의 줄만 남고 표를 더하지 않는다', () => {
    renderWith(OPTIONS, { ...RECALL_SET, outcome: 'notInFamily' }, OPTIONS)

    expect(tables()).toHaveLength(1)
    expect(lineTexts()).toEqual(['당신은 패거리에 가입되어 있지 않습니다.'])
    expect(valueCell('패거리귀환')).toHaveTextContent('미설정')
  })

  it('이어진 두 번째 누름은 보내지 않는다', async () => {
    const { user, frames } = renderWith(OPTIONS)

    await user.dblClick(row('이야기듣기'))

    expect(frames()).toHaveLength(1)
    expect(commandTexts()).toEqual(['이야기듣기 설정'])
  })

  it('Enter를 누르고 있어도 한 번만 보낸다', async () => {
    const { user, frames } = renderWith(OPTIONS)
    act(() => row('이야기듣기').focus())

    await user.keyboard('{Enter>3/}')

    expect(frames()).toHaveLength(1)
    expect(commandTexts()).toEqual(['이야기듣기 설정'])
  })

  it.each([
    ['이야기듣기', [{ ...OPTIONS, tells: false }]],
    ['잡담듣기', [{ ...OPTIONS, broadcast: false }]],
    ['환호듣기', [{ ...OPTIONS, cheer: false }]],
    ['패거리귀환', [RECALL_SET, { ...OPTIONS, familyRecall: true }]],
  ] as const)('%s: 위를 보던 중에 눌러도 로그를 내리지 않는다', (name, reply) => {
    const { socket, frames } = renderWith(OPTIONS)
    const log = gameLog()
    installScrollModel(log)
    log.scrollTop = 20

    fireEvent.click(row(name))
    expect(frames()).toHaveLength(1)
    expect(commandTexts()).toHaveLength(1)
    expect(log.scrollTop).toBe(20)

    for (const event of reply) emit(socket, event)
    expect(lineTexts()).toHaveLength(1)
    expect(log.scrollTop).toBe(20)
  })

  it('바닥에서 누르면 붙는 명령 줄과 결과를 따라간다', () => {
    const { socket } = renderWith(OPTIONS)
    const log = gameLog()
    const height = installScrollModel(log)
    log.scrollTop = height() - 50

    fireEvent.click(row('이야기듣기'))
    expect(commandTexts()).toHaveLength(1)
    expect(log.scrollTop).toBe(height())

    const before = height()
    emit(socket, { ...OPTIONS, tells: false })
    expect(height()).toBeGreaterThan(before)
    expect(log.scrollTop).toBe(height())
  })
})

describe('App 설정의 지금 값', () => {
  it('`설정`을 다시 치면 표를 더하고, 해제로 바뀐 값이 모든 표에 보인다', () => {
    const { socket } = renderWith({ ...OPTIONS, tells: false, broadcast: false })
    emit(socket, { ...OPTIONS, tells: false, broadcast: false })
    expect(tables()).toHaveLength(2)

    const steps: readonly [string, readonly string[]][] = [
      ['wimpy', ['미설정', '미설정', '설정', '미설정', '미설정']],
      ['tells', ['설정', '미설정', '설정', '미설정', '미설정']],
      ['broadcast', ['설정', '설정', '설정', '미설정', '미설정']],
    ]
    for (const [option, values] of steps) {
      emit(socket, cleared(option))
      expect([valuesOf(0), valuesOf(1)]).toEqual([values, values])
    }
    expect(tables()).toHaveLength(2)
  })

  it('앞의 표가 받은 값이 아니라 지금 값으로 누른다', async () => {
    const { user, socket, frames } = renderWith(OPTIONS)
    emit(socket, RECALL_SET)
    emit(socket, { ...OPTIONS, familyRecall: true })

    await user.click(row('패거리귀환', 0))

    expect(frames()).toEqual([{ type: 'character:clearOption', option: 'familyRecall' }])
  })

  it('다른 캐릭터로 들어오면 앞의 표는 받을 때의 값을 보이고 듣지 않으며, 새로 받으면 다시 듣는다', async () => {
    const { user, socket, frames } = renderWith(OPTIONS, { ...OPTIONS, wimpy: null, tells: false })
    fireEvent.change(input(), { target: { value: '쓰던 글' } })
    expect(valuesOf(0)).toEqual(['미설정', '설정', '설정', '미설정', '미설정'])

    emit(socket, { type: 'session:entered', characterId: 'c2' })
    const commandsOnly = () =>
      frames().filter((it) => (it as { type: string }).type !== 'alias:list')

    expect(valuesOf(0)).toEqual(['설정', '설정', '설정', '50', '미설정'])
    for (const each of rowsOf(0)) {
      expect(each).toBeEnabled()
      expect(each).toHaveAttribute('aria-disabled', 'true')
      await user.click(each)
      act(() => each.focus())
      await user.keyboard('{Enter}')
      await user.keyboard(' ')
    }
    expect(commandsOnly()).toEqual([])
    expect(commandTexts()).toEqual([])
    expect(input()).toHaveValue('쓰던 글')

    emit(socket, { ...OPTIONS, cheer: false })
    expect(tables()).toHaveLength(2)
    expect(valuesOf(0)).toEqual(['설정', '설정', '미설정', '50', '미설정'])
    for (const each of rowsOf(0)) expect(each).not.toHaveAttribute('aria-disabled')
  })
})
