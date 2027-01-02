import { act, cleanup, createEvent, fireEvent, screen, within } from '@testing-library/react'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { driveToResumed, emit } from './test/appHarness.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import {
  commandTexts,
  disconnect,
  gameLog,
  input,
  renderWith,
  suggestionLabels as labels,
} from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { HEAL, makeSpell, spellsEvent } from './test/spellFixtures.testutil'
import { invincibleStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'

// 모르는 명령 뒤의 버튼(web-client-unknown-command 스펙 §3.3) — 언제 나오고 언제 보통의 추천으로 돌아가는지 본다.
// 어떤 글로 고치는지는 commandCorrections.test.ts가, 버튼의 내용은 suggestions.test.ts가 본다.

const ROOM = makeRoom({
  creatures: [{ instanceId: 'm1', name: '늑대', level: 3, unkillable: false }],
  occupants: [{ characterId: 'c1', name: '용사' }],
  items: [],
  trainingClass: 1,
})
const IDLE = ['숨어', '수련', '잠력격발']
const USUAL = ['도망', '주문', '봐', '소지품', '도움말', '늑대', ...IDLE]
const WOLF = ['도망', '주문', '늑대 공격', '도움말', ...IDLE]
const RAT = ['도망', '주문', '쥐 공격', '도움말', ...IDLE]
const HINT = '이 명령인가요?'

const echo = (text: string) => ({ type: 'debug:echo', text })
const HELP = { type: 'info:query', action: 'help', topic: '', handler: null }

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function renderInRoom(entries: AliasEntry[] = []) {
  return renderWith(
    { type: 'alias:table', reason: 'sync', entries },
    inventorySnapshotEvent('entry', [makeItemView({ id: 'o1', name: '단검' })]),
    spellsEvent(HEAL),
    statsEvent(invincibleStats()),
    roomEvent(ROOM),
  )
}

type World = ReturnType<typeof renderInRoom>

const bar = () => screen.getByRole('group', { name: '이어 쓸 말' })
const button = (name: string) => within(bar()).getByRole('button', { name })
const write = (text: string) => fireEvent.change(input(), { target: { value: text } })
const submit = (text: string) => {
  write(text)
  fireEvent.submit(input())
}

/** 모르는 명령을 보내 버튼이 보이는 화면. */
function renderAfterUnknown() {
  const world = renderInRoom()
  submit('공격 늑대')
  expect(labels()).toEqual(WOLF)
  return world
}

function expectUsual(): void {
  expect(labels()).toEqual(USUAL)
  expect(bar()).not.toHaveTextContent(HINT)
}

describe('App 모르는 명령을 보낸 뒤', () => {
  it('고쳐 쓴 글, 도움말, 안내를 보인다', () => {
    const { frames } = renderAfterUnknown()

    expect(bar()).toHaveTextContent(HINT)
    expect(frames()).toEqual([echo('공격 늑대')])
  })

  it('고쳐 쓴 글이 없으면 안내 없이 도움말만 보인다', () => {
    renderInRoom()

    submit('아무말대잔치')

    expect(labels()).toEqual(['도망', '주문', '도움말', ...IDLE])
    expect(bar()).not.toHaveTextContent(HINT)
  })

  it('고쳐 쓴 글은 채우고 초점을 두기만 하고, 그대로 Enter로 나간다', async () => {
    const { user, frames } = renderInRoom()
    submit('쥐 공겨')

    await user.click(button('쥐 공격'))

    expect(input()).toHaveValue('쥐 공격')
    expect(input()).toHaveFocus()
    expect(frames()).toEqual([echo('쥐 공겨')])
    expect(commandTexts()).toEqual(['쥐 공겨'])

    await user.keyboard('{Enter}')

    expect(frames()).toEqual([echo('쥐 공겨'), { type: 'combat:attack', target: '쥐' }])
    expect(commandTexts()).toEqual(['쥐 공겨', '쥐 공격'])
    expect(input()).toHaveValue('')
    expectUsual()
  })

  // 휴대폰의 연속 탭은 탭마다 detail이 1이다. 채운 뒤 셋째 자리에는 그 글의 동작이나 `말`이 온다.
  it.each([
    ['공격 늑대', '늑대 공격', '공격'],
    ['쥐 공겨', '쥐 공격', '말'],
  ])('%s: 고쳐 쓴 글을 이어서 두드려도 그 자리에 온 버튼이 나가지 않는다', (line, fixed, next) => {
    vi.useFakeTimers()
    const { frames } = renderInRoom()
    submit(line)
    const tap = (name: string) => {
      expect(labels()[2]).toBe(name)
      fireEvent.click(button(name), { detail: 1 })
    }

    tap(fixed)
    vi.advanceTimersByTime(400)
    tap(next)
    vi.advanceTimersByTime(400)
    tap(next)

    expect(frames()).toEqual([echo(line)])
    expect(input()).toHaveValue(fixed)

    vi.advanceTimersByTime(700)
    tap(next)

    expect(frames()).toHaveLength(2)
  })

  it('고쳐 쓴 글이 배운 주문이어도 이어서 두드려 걸리지 않는다', () => {
    vi.useFakeTimers()
    const { socket, frames } = renderInRoom()
    emit(socket, spellsEvent(makeSpell({ name: '귀환', targets: ['self'] })))
    submit('귀한')

    fireEvent.click(button('귀환'), { detail: 1 })
    vi.advanceTimersByTime(200)
    fireEvent.click(button('나에게 주문'), { detail: 1 })

    expect(frames()).toEqual([echo('귀한')])
  })

  describe.each([
    ['동작', '공격 늑대', '늑대 공격', '공격'],
    ['주문', '귀한', '귀환', '나에게 주문'],
  ])('화면이 밀려 늦게 처리된 누름: %s', (_name, line, fixed, next) => {
    /** 지금 누르고 delay 뒤에 처리한다. jsdom의 timeStamp는 이벤트를 만든 때다. */
    const tapHandledAfter = (name: string, delay: number) => {
      const target = button(name)
      const click = createEvent.click(target, { detail: 1 })
      vi.advanceTimersByTime(delay)
      fireEvent(target, click)
    }

    const renderCorrected = () => {
      vi.useFakeTimers()
      const { socket, frames } = renderInRoom()
      emit(socket, spellsEvent(makeSpell({ name: '귀환', targets: ['self'] })))
      submit(line)
      return frames
    }

    it('채운 뒤 200ms에 누른 것은 1000ms에 처리되어도 나가지 않는다', () => {
      const frames = renderCorrected()

      tapHandledAfter(fixed, 0)
      vi.advanceTimersByTime(200)
      tapHandledAfter(next, 800)

      expect(frames()).toEqual([echo(line)])
    })

    it('채운 누름이 늦게 처리되었어도 700ms를 쉬고 누른 것은 나간다', () => {
      const frames = renderCorrected()

      tapHandledAfter(fixed, 600)
      vi.advanceTimersByTime(100)
      tapHandledAfter(next, 0)

      expect(frames()).toHaveLength(2)
    })
  })

  it('채운 글을 보낸 뒤에는 바로 누른 추천도 나간다', () => {
    vi.useFakeTimers()
    const { frames } = renderInRoom()
    submit('쥐 공겨')
    fireEvent.click(button('쥐 공격'), { detail: 1 })
    fireEvent.submit(input())
    expect(frames()).toHaveLength(2)

    fireEvent.click(button('봐'), { detail: 1 })

    expect(frames()).toHaveLength(3)
  })

  it('공백으로 끝나는 채운 글은 여전히 보내지 않는다', async () => {
    const { user, frames } = renderInRoom()

    await user.click(button('늑대'))
    await user.keyboard('{Enter}')

    expect(input()).toHaveValue('늑대 ')
    expect(frames()).toEqual([])
  })

  it('같은 모르는 명령을 다시 보내면 다시 보인다', () => {
    renderAfterUnknown()
    write('글')
    write('')
    expectUsual()

    submit('공격 늑대')

    expect(labels()).toEqual(WOLF)
  })
})

describe('App 도움말 버튼', () => {
  async function traceOf(act: (world: World) => Promise<void>) {
    const world = renderInRoom()
    await act(world)
    const trace = { frames: world.frames(), log: gameLog().textContent, commands: commandTexts() }
    cleanup()
    return trace
  }

  it.each([
    ['모르는 명령 뒤', ['공겨'], [echo('공겨'), HELP]],
    ['빈 입력줄', [], [HELP]],
  ])('%s: 도움말을 친 것과 프레임과 로그가 같다', async (_name, before, frames) => {
    const typed = await traceOf(async ({ user }) => {
      before.forEach(submit)
      await user.type(input(), '도움말{Enter}')
    })
    expect(typed.frames).toEqual(frames)
    expect(typed.commands).toEqual([...before, '도움말'])

    const pressed = await traceOf(async ({ user }) => {
      before.forEach(submit)
      await user.click(button('도움말'))
      expectUsual()
    })

    expect(pressed).toEqual(typed)
  })
})

describe('App 보통의 추천으로 돌아감', () => {
  it.each<[string, (world: World) => unknown]>([
    ['다음 명령을 보냄', () => submit('봐')],
    ['거부될 명령을 보냄', () => submit('버려')],
    ['옮기지 않은 명령을 보냄', () => submit('*활성')],
    ['!로 시작하는 줄을 보냄', () => submit('!공겨')],
    [
      '글을 쳤다 지움',
      () => {
        write('ㄱ')
        write('')
      },
    ],
    ['이전 명령을 불렀다 지움', ({ user }) => user.type(input(), '{ArrowUp}{Escape}')],
    [
      '고쳐 쓴 글을 채웠다 지움',
      async ({ user }) => {
        await user.click(button('늑대 공격'))
        await user.clear(input())
      },
    ],
    ['도망을 누름', ({ user }) => user.click(button('도망'))],
    ['숨어를 누름', ({ user }) => user.click(button('숨어'))],
    ['수련을 누름', ({ user }) => user.click(button('수련'))],
    ['잠력격발을 누름', ({ user }) => user.click(button('잠력격발'))],
  ])('%s', async (_name, leave) => {
    const world = renderAfterUnknown()

    await leave(world)

    expect(input()).toHaveValue('')
    expectUsual()
  })

  it('글을 치는 동안에는 그 글의 추천을 보인다', () => {
    renderAfterUnknown()

    write('늑대')

    expect(labels()).toEqual(['도망', '주문', '공격', '봐'])
  })

  it('끊기면 돌아가고 재접속해도 다시 나오지 않는다', async () => {
    const { user, socket } = renderAfterUnknown()

    disconnect(socket)
    expectUsual()

    await user.click(screen.getByRole('button', { name: '재연결' }))
    driveToResumed(socket)
    emit(socket, roomEvent(ROOM))
    expectUsual()
  })

  it('글쓰기가 열렸다 닫혀도 다시 나오지 않는다', async () => {
    const { user, socket } = renderAfterUnknown()

    emit(socket, { type: 'mail:composing', recipient: '철수' })
    expect(labels()).toEqual(['도망'])
    await user.click(screen.getByRole('button', { name: '그만두기' }))

    expectUsual()
  })

  it('한 줄로 받는 대화가 열렸다 닫혀도 다시 나오지 않는다', () => {
    const { socket } = renderAfterUnknown()

    emit(socket, { type: 'progress:classChangeComposing' })
    expect(labels()).toEqual(['도망'])
    // 글을 쳐서 돌아간 것이 아니게 빈 줄로 그만둔다.
    fireEvent.submit(input())

    expectUsual()
  })

  it.each(['*활성', '늑대 *활성', '!', '!공격 늑대'])('%s 뒤에는 보통의 추천이다', (text) => {
    const { frames } = renderInRoom()

    submit(text)

    expect(frames()).toEqual([echo(text)])
    expectUsual()
  })
})

describe('App 모르는 명령의 버튼이 남음', () => {
  it('방 패널의 버튼을 눌러도 남는다', async () => {
    const { user, frames } = renderAfterUnknown()
    const room = within(screen.getByRole('region', { name: '방' }))

    await user.click(room.getByRole('button', { name: '공격' }))
    await user.click(room.getByRole('button', { name: /^동,/ }))

    expect(frames()).toHaveLength(3)
    expect(labels()).toEqual(WOLF)
  })

  it('방 정보가 다시 오거나 주문 서랍을 여닫아도 남는다', async () => {
    const { user, socket } = renderAfterUnknown()

    emit(socket, roomEvent({ ...ROOM, creatures: [] }))
    expect(labels()).toEqual(WOLF)

    await user.click(button('주문'))
    expect(button('주문')).toHaveAttribute('aria-expanded', 'true')
    expect(labels()).toEqual(WOLF)
  })
})

describe('App 줄임말의 조각', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  const nextSegment = () =>
    act(() => {
      vi.advanceTimersByTime(100)
    })

  it('앞 조각이 모르는 명령이고 뒤 조각이 아니면 돌아간다', () => {
    const { frames } = renderInRoom([{ name: 'ㅂ', body: '공격 늑대;봐' }])

    submit('ㅂ')
    expect(labels()).toEqual(WOLF)
    nextSegment()

    expect(frames()).toHaveLength(2)
    expectUsual()
  })

  it('마지막 조각이 모르는 명령이면 그 조각으로 보인다', () => {
    const { frames } = renderInRoom([{ name: 'ㅂ', body: '공격 늑대;봐;$1 공겨' }])

    submit('쥐 ㅂ')
    nextSegment()
    expectUsual()
    nextSegment()

    expect(frames()).toHaveLength(3)
    expect(labels()).toEqual(RAT)
  })

  // 글을 쳐도 돌아가므로, 치지 않고 보내는 도움말 버튼의 글을 줄임말로 둔다.
  it('조각이 없는 줄임말을 보내도 돌아간다', () => {
    const { frames } = renderInRoom([{ name: '도움말', body: ';' }])
    submit('공격 늑대')
    expect(labels()).toEqual(WOLF)

    fireEvent.click(button('도움말'))

    expect(frames()).toHaveLength(1)
    expectUsual()
  })

  it('글을 치는 동안 늦은 조각이 모르는 명령이면 지워도 나오지 않는다', () => {
    const { frames } = renderInRoom([{ name: 'ㅂ', body: '봐;공격 늑대' }])
    submit('ㅂ')
    write('쓰던 글')

    nextSegment()
    expect(frames()).toEqual([expect.anything(), echo('공격 늑대')])
    write('')

    expectUsual()
  })

  it('글을 치지 않는 동안 늦은 조각이 모르는 명령이면 보인다', () => {
    renderInRoom([{ name: 'ㅂ', body: '봐;공격 늑대' }])

    submit('ㅂ')
    expectUsual()
    nextSegment()

    expect(labels()).toEqual(WOLF)
  })
})

// 역할은 서버만 안다. 권한이 없으면 모르는 명령과 같은 답이 오고, 화면에서도 명령이 있다는 것이 드러나지 않아야 한다.
describe('App 권한 없이 친 관리 명령', () => {
  const HIDDEN = '*활성'

  /** 글을 쓰는 동안, 보낸 뒤, 답이 온 뒤, 이전 명령을 부른 뒤의 화면. 동사는 `<동사>`로 적는다. */
  function traceOf(verb: string, lineOf: (verb: string) => string, entries: AliasEntry[] = []) {
    const masked = (text: string | null) => text?.replaceAll(verb, '<동사>')
    const { socket, frames } = renderInRoom(entries)
    const typed = lineOf(verb)
    const view = () => ({
      line: masked(input().value),
      log: masked(gameLog().textContent),
      bar: masked(bar().textContent),
      alerts: screen.queryAllByRole('alert').map((it) => masked(it.textContent)),
    })

    write(typed)
    const writing = view()
    fireEvent.submit(input())
    const sent = view()
    const sentFrames = frames()
    emit(socket, { type: 'debug:echo:result', text: typed })
    const answered = view()
    fireEvent.keyDown(input(), { key: 'ArrowUp' })
    const recalled = view()
    cleanup()
    return { screens: { writing, sent, answered, recalled }, sentFrames }
  }

  it.each([
    ['*방송', (verb: string) => verb],
    ['*방송', (verb: string) => `안녕  여러분 ${verb}`],
    ['*누구', (verb: string) => verb],
    ['*누', (verb: string) => verb],
    ['*제한', (verb: string) => verb],
    ['*제한', (verb: string) => `늑대 해제 ${verb}`],
  ])('%s: 로그, 입력줄, 이전 명령, 추천이 옮기지 않은 명령과 같다', (verb, lineOf) => {
    const hidden = traceOf(HIDDEN, lineOf)
    const admin = traceOf(verb, lineOf)

    expect(admin.sentFrames).toEqual([
      expect.objectContaining({ type: 'admin:run', line: lineOf(verb) }),
    ])
    expect(hidden.sentFrames).toEqual([echo(lineOf(HIDDEN))])
    expect(admin.screens).toEqual(hidden.screens)
    expect(admin.screens.answered.log).toContain('해석하지 못한 명령: ')
    expect(admin.screens.recalled.line).toBe(lineOf('<동사>'))
  })

  it.each(['*방송', '*활성'])('모르는 명령의 추천이 보이던 화면도 같게 돌아간다: %s', (verb) => {
    renderAfterUnknown()

    submit(`안녕 ${verb}`)

    expectUsual()
  })
})
