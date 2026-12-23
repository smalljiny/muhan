import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'
import type { ChatStreamChannel } from './streamChannel'

// seq마다 몬스터 이름이 다른 선공 통지 — 행 문자열이 seq별로 구별된다.
function aggro(seq: number, targetCharacterId = 'c9'): LoggedEvent {
  return {
    seq,
    event: {
      type: 'combat:aggro',
      creature: { instanceId: `m${seq}`, name: `몬스터${seq}` },
      target: { characterId: targetCharacterId, name: '개발전사' },
    },
  }
}

function rows(seqs: readonly number[]): LoggedEvent[] {
  return seqs.map((seq) => aggro(seq))
}

function gameLog(): HTMLElement {
  return screen.getByRole('log', { name: '기록' })
}

// jsdom은 레이아웃이 없어 스크롤 측정값이 0이다. 스크롤 컨테이너 인스턴스에 측정 getter와 scrollTop
// setter spy를 심어 테스트가 위치를 제어한다. readScrollTop이 있으면 scrollTop getter는 그 값을 돌려준다
// (사용자 스크롤·앵커링 보정 같은 외부 위치 변화 흉내). setter가 호출되면 그 값이 새 위치가 된다.
interface ScrollModel {
  scrollHeight: number
  clientHeight: number
  scrollTop: number
  readScrollTop?: () => number
}

function installScrollModel(el: HTMLElement, model: ScrollModel) {
  const setScrollTop = vi.fn((value: number) => {
    model.scrollTop = value
    model.readScrollTop = undefined
  })
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => model.scrollHeight })
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => model.clientHeight })
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => (model.readScrollTop ? model.readScrollTop() : model.scrollTop),
    set: setScrollTop,
  })
  return setScrollTop
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('GameLog auto scroll', () => {
  it('scrolls to the bottom on first mount', () => {
    // 마운트 전에는 엘리먼트가 없어 인스턴스에 측정값을 심을 수 없다 — 이 테스트만 프로토타입을 spy한다.
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300)
    const setScrollTop = vi.spyOn(Element.prototype, 'scrollTop', 'set')

    render(<GameLog events={rows([1, 2])} />)

    expect(setScrollTop).toHaveBeenCalledWith(300)
  })

  it('follows the first row arriving after mounting with an empty list', () => {
    const { rerender } = render(<GameLog events={[]} />)
    // 빈 목록은 넘치지 않는다 — 거리 = 50 - 0 - 50 = 0 (lastSeq null → 1)
    const model: ScrollModel = { scrollHeight: 50, clientHeight: 50, scrollTop: 0 }
    const setScrollTop = installScrollModel(gameLog(), model)

    rerender(<GameLog events={rows([1])} />)

    expect(setScrollTop).toHaveBeenCalledWith(50)
  })

  it('(a) follows a new row when within 40px of the bottom just before the update', () => {
    const { rerender } = render(<GameLog events={rows([1, 2, 3])} />)
    // 거리 = 100 - 10 - 50 = 40
    const model: ScrollModel = { scrollHeight: 100, clientHeight: 50, scrollTop: 10 }
    const setScrollTop = installScrollModel(gameLog(), model)

    rerender(<GameLog events={rows([1, 2, 3, 4])} />)

    expect(setScrollTop).toHaveBeenCalled()
    expect(gameLog().scrollTop).toBe(gameLog().scrollHeight)
  })

  it('(b) keeps the position when 41px or more above the bottom', () => {
    const { rerender } = render(<GameLog events={rows([1, 2, 3])} />)
    // 거리 = 100 - 9 - 50 = 41 — (a)의 40px과 함께 임계 경계를 양쪽에서 고정한다.
    const model: ScrollModel = { scrollHeight: 100, clientHeight: 50, scrollTop: 9 }
    const setScrollTop = installScrollModel(gameLog(), model)

    rerender(<GameLog events={rows([1, 2, 3, 4])} />)

    expect(setScrollTop).not.toHaveBeenCalled()
    expect(gameLog().scrollTop).toBe(9)
  })

  it('(c) does not scroll on a removal-only commit, then follows the next new row', () => {
    const { rerender } = render(<GameLog events={rows([1, 2, 3])} />)
    // 거리 = 65 - 0 - 50 = 15
    const model: ScrollModel = { scrollHeight: 65, clientHeight: 50, scrollTop: 0 }
    const setScrollTop = installScrollModel(gameLog(), model)

    // 공유 버퍼 축소 — 앞 행만 빠지고 마지막 seq는 그대로다.
    rerender(<GameLog events={rows([2, 3])} />)

    expect(setScrollTop).not.toHaveBeenCalled()
    expect(gameLog().scrollTop).toBe(0)

    // 갱신된 위치에서도 갱신 직전 거리는 15다.
    rerender(<GameLog events={rows([2, 3, 4])} />)

    expect(gameLog().scrollTop).toBe(gameLog().scrollHeight)
  })

  it('(d) keeps the position for a new array of the same rows, then follows a new seq', () => {
    const initial = rows([1, 2, 3])
    const { rerender } = render(<GameLog events={initial} />)
    // 거리 = 65 - 0 - 50 = 15
    const model: ScrollModel = { scrollHeight: 65, clientHeight: 50, scrollTop: 0 }
    const setScrollTop = installScrollModel(gameLog(), model)

    rerender(<GameLog events={[...initial]} />)

    expect(setScrollTop).not.toHaveBeenCalled()
    expect(gameLog().scrollTop).toBe(0)

    rerender(<GameLog events={[...initial, aggro(4)]} />)

    expect(gameLog().scrollTop).toBe(gameLog().scrollHeight)
  })

  it('(e) judges by the distance just before the update even if scrollTop shifts after it', () => {
    const { rerender } = render(<GameLog events={rows([1, 2, 3])} />)
    const el = gameLog()
    const lastRowBefore = screen.getAllByRole('listitem').at(-1)
    // 갱신 직전 거리 = 1000 - 885 - 100 = 15. DOM이 바뀐 뒤(마지막 행 교체)에는 앵커링 보정을 흉내 내
    // 845(거리 55)를 돌려준다.
    const model: ScrollModel = {
      scrollHeight: 1000,
      clientHeight: 100,
      scrollTop: 885,
      readScrollTop: () => (screen.getAllByRole('listitem').at(-1) === lastRowBefore ? 885 : 845),
    }
    installScrollModel(el, model)

    // 상한 — 앞 행 제거와 새 행 추가가 한 커밋에 일어나 행 개수는 같다.
    rerender(<GameLog events={rows([2, 3, 4])} />)

    expect(el.scrollTop).toBe(el.scrollHeight)
  })

  it('(f) disables scroll anchoring on the container', () => {
    render(<GameLog events={rows([1])} />)

    expect(gameLog().style.getPropertyValue('overflow-anchor')).toBe('none')
  })

  it('(g) measures just before commit, not at render time', () => {
    // Probe는 GameLog 뒤의 형제라 GameLog 렌더 뒤·커밋 앞에 렌더된다. armed일 때 렌더 본문이
    // moved를 켜 "렌더와 커밋 사이 위치 변화"를 흉내 낸다.
    const probe = { armed: false, moved: false }
    function Probe() {
      if (probe.armed) probe.moved = true
      return null
    }

    const initial = rows([1, 2, 3])
    const { rerender } = render(
      <>
        <GameLog events={initial} />
        <Probe />
      </>,
    )
    // moved 전: 거리 = 100 - 35 - 50 = 15, moved 뒤: 거리 = 100 - 0 - 50 = 50
    const model: ScrollModel = {
      scrollHeight: 100,
      clientHeight: 50,
      scrollTop: 0,
      readScrollTop: () => (probe.moved ? 0 : 35),
    }
    const setScrollTop = installScrollModel(gameLog(), model)
    probe.armed = true

    rerender(
      <>
        <GameLog events={[...initial, aggro(4)]} />
        <Probe />
      </>,
    )

    expect(probe.moved).toBe(true)
    expect(setScrollTop).not.toHaveBeenCalled()
    expect(gameLog().scrollTop).toBe(0)
  })

  it('그리지 않는 같은 방 갱신에는 스크롤하지 않는다', () => {
    const plaza: LoggedEvent = { seq: 1, event: roomEvent(makeRoom()) }
    const { rerender } = render(<GameLog events={[plaza]} />)
    const model: ScrollModel = { scrollHeight: 65, clientHeight: 50, scrollTop: 0 }
    const setScrollTop = installScrollModel(gameLog(), model)

    const refreshed: LoggedEvent = { seq: 2, event: roomEvent(makeRoom({ creatures: [] })) }
    rerender(<GameLog events={[plaza, refreshed]} />)

    expect(setScrollTop).not.toHaveBeenCalled()
  })
})

describe('GameLog 채널 표시와 스크롤', () => {
  const said: LoggedEvent = {
    seq: 1,
    event: {
      type: 'chat:said',
      channel: 'say',
      speakerCharacterId: 'c2',
      speakerName: '가람',
      text: '안녕',
    },
  }
  const events = [said, aggro(2)]
  const say: ReadonlySet<ChatStreamChannel> = new Set(['say'])

  // 숨은 줄이 중간에 돌아와 마지막 줄은 그대로인 채 높이만 늘어난다.
  it.each([
    ['바닥에 있으면 끈 채널을 켜도 바닥에 남는다', 50, 200],
    ['위로 올려 읽는 중이면 자리를 지킨다', 9, 9],
  ])('%s', (_name, scrollTop, expected) => {
    const { rerender } = render(<GameLog events={events} hidden={say} />)
    const model: ScrollModel = {
      get scrollHeight() {
        return screen.queryByText(/안녕/) === null ? 100 : 200
      },
      clientHeight: 50,
      scrollTop,
    }
    installScrollModel(gameLog(), model)

    rerender(<GameLog events={events} hidden={new Set()} />)

    expect(gameLog().scrollTop).toBe(expected)
  })
})

describe('GameLog 보이지 않는 이벤트', () => {
  const stats = (seq: number): LoggedEvent => ({
    seq,
    event: SERVER_EVENT_SAMPLES['character:stats'],
  })

  it('줄이 없는 이벤트에는 자리를 지키고, 그 뒤 보이는 줄이 오면 바닥으로 간다', () => {
    const initial = rows([1, 2, 3])
    const { rerender } = render(<GameLog events={initial} />)
    // 거리 = 100 - 30 - 50 = 20
    const model: ScrollModel = { scrollHeight: 100, clientHeight: 50, scrollTop: 30 }
    const setScrollTop = installScrollModel(gameLog(), model)

    rerender(<GameLog events={[...initial, stats(4)]} />)

    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(setScrollTop).not.toHaveBeenCalled()
    expect(gameLog().scrollTop).toBe(30)

    rerender(<GameLog events={[...initial, stats(4), aggro(5)]} />)

    expect(gameLog().scrollTop).toBe(gameLog().scrollHeight)
  })

  it('상한에서 앞의 보이는 줄이 빠지고 뒤에 줄이 없는 이벤트가 붙으면 자리를 지킨다', () => {
    const { rerender } = render(<GameLog events={rows([1, 2, 3])} />)
    // 거리 = 100 - 30 - 50 = 20
    const model: ScrollModel = { scrollHeight: 100, clientHeight: 50, scrollTop: 30 }
    const setScrollTop = installScrollModel(gameLog(), model)

    rerender(<GameLog events={[...rows([2, 3]), stats(4)]} />)

    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(setScrollTop).not.toHaveBeenCalled()
    expect(gameLog().scrollTop).toBe(30)
  })
})

describe('GameLog 명령 줄과 스크롤', () => {
  // 거리 = 100 - scrollTop - 50. 40px까지 따라간다.
  it.each([
    ['바닥이면 따라간다', 50, 100],
    ['40px 위여도 따라간다', 10, 100],
    ['40px보다 위로 올려 읽는 중이면 자리를 지킨다', 9, 9],
  ])('%s', (_name, scrollTop, expected) => {
    const events = rows([1, 2, 3])
    const { rerender } = render(<GameLog events={events} commands={[]} />)
    installScrollModel(gameLog(), { scrollHeight: 100, clientHeight: 50, scrollTop })

    rerender(<GameLog events={events} commands={[{ seq: 4, text: '동' }]} />)

    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(gameLog().scrollTop).toBe(expected)
  })
})

describe('GameLog 탭 전환 스크롤', () => {
  // 탭을 바꾸면 스크롤 칸이 새로 생겨, 요소가 아니라 프로토타입에서 위치 쓰기를 본다.
  function spyScrollTop() {
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(1000)
    return vi.spyOn(Element.prototype, 'scrollTop', 'set')
  }

  it('탭을 바꾸면 위로 올려 읽던 중이어도 바닥으로 간다', async () => {
    const user = userEvent.setup()
    render(<GameLog events={rows([1, 2, 3])} />)
    const setScrollTop = spyScrollTop()

    // 전투 탭의 마지막 줄은 전체 탭과 같다. 마지막 seq가 같아도 내려가야 한다.
    await user.click(screen.getByRole('button', { name: '전투' }))
    expect(setScrollTop).toHaveBeenLastCalledWith(1000)

    setScrollTop.mockClear()
    await user.click(screen.getByRole('button', { name: '전체' }))
    expect(setScrollTop).toHaveBeenLastCalledWith(1000)
  })

  it('이미 고른 탭을 눌러도 읽던 자리를 지킨다', async () => {
    const user = userEvent.setup()
    render(<GameLog events={rows([1, 2, 3])} />)
    const setScrollTop = spyScrollTop()

    await user.click(screen.getByRole('button', { name: '전체' }))

    expect(setScrollTop).not.toHaveBeenCalled()
  })
})
