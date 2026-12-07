import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { makeStats, statsEvent } from '../test/statsFixtures.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { CombatLog } from './CombatLog'
import { describeEvent } from './describeEvent'

type CombatAttackedEvent = Extract<ServerEvent, { type: 'combat:attacked' }>

const ATTACKED: CombatAttackedEvent = {
  type: 'combat:attacked',
  targetInstanceId: 'm-42',
  targetName: '들쥐',
  hit: true,
  damage: 5,
  critical: false,
  fumble: false,
  died: false,
  attacks: [],
}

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

function combatLog(): HTMLElement {
  return screen.getByRole('log', { name: '전투 로그' })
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

describe('CombatLog rendering', () => {
  it('is a log region named 전투 로그', () => {
    render(<CombatLog events={[]} />)

    expect(combatLog().tagName).toBe('OL')
    expect(within(combatLog()).queryAllByRole('listitem')).toHaveLength(0)
  })

  it('renders received rows in order as describeEvent strings without filtering', () => {
    const events: LoggedEvent[] = [
      aggro(1),
      { seq: 2, event: { type: 'debug:echo:result', text: '퐁' } },
      { seq: 3, event: ATTACKED },
    ]

    render(<CombatLog events={events} />)

    const items = within(combatLog()).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    events.forEach(({ event }, index) => {
      expect(items[index]).toHaveTextContent(describeEvent(event) ?? '')
    })
  })

  it('passes selfCharacterId to describeEvent', () => {
    const event = aggro(1, 'c1')

    render(<CombatLog events={[event]} selfCharacterId="c1" />)

    const item = within(combatLog()).getByRole('listitem')
    expect(item).toHaveTextContent(describeEvent(event.event, 'c1') ?? '')
    expect(item.textContent).not.toBe(describeEvent(event.event, null))
  })

  it('does not render a row for an event whose description is null', () => {
    render(<CombatLog events={[aggro(1), { seq: 2, event: statsEvent(makeStats()) }]} />)

    expect(within(combatLog()).getAllByRole('listitem')).toHaveLength(1)
  })

  it('puts data-target-instance-id only on combat:attacked rows', () => {
    render(<CombatLog events={[aggro(1), { seq: 2, event: ATTACKED }]} />)

    const [aggroRow, attackedRow] = within(combatLog()).getAllByRole('listitem')
    expect(attackedRow).toHaveAttribute('data-target-instance-id', 'm-42')
    expect(aggroRow).not.toHaveAttribute('data-target-instance-id')
  })
})

describe('CombatLog auto scroll', () => {
  it('scrolls to the bottom on first mount', () => {
    // 마운트 전에는 엘리먼트가 없어 인스턴스에 측정값을 심을 수 없다 — 이 테스트만 프로토타입을 spy한다.
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300)
    const setScrollTop = vi.spyOn(Element.prototype, 'scrollTop', 'set')

    render(<CombatLog events={rows([1, 2])} />)

    expect(setScrollTop).toHaveBeenCalledWith(300)
  })

  it('follows the first row arriving after mounting with an empty list', () => {
    const { rerender } = render(<CombatLog events={[]} />)
    // 빈 목록은 넘치지 않는다 — 거리 = 50 - 0 - 50 = 0 (lastSeq null → 1)
    const model: ScrollModel = { scrollHeight: 50, clientHeight: 50, scrollTop: 0 }
    const setScrollTop = installScrollModel(combatLog(), model)

    rerender(<CombatLog events={rows([1])} />)

    expect(setScrollTop).toHaveBeenCalledWith(50)
  })

  it('(a) follows a new row when within 24px of the bottom just before the update', () => {
    const { rerender } = render(<CombatLog events={rows([1, 2, 3])} />)
    // 거리 = 100 - 26 - 50 = 24
    const model: ScrollModel = { scrollHeight: 100, clientHeight: 50, scrollTop: 26 }
    const setScrollTop = installScrollModel(combatLog(), model)

    rerender(<CombatLog events={rows([1, 2, 3, 4])} />)

    expect(setScrollTop).toHaveBeenCalled()
    expect(combatLog().scrollTop).toBe(combatLog().scrollHeight)
  })

  it('(b) keeps the position when 25px or more above the bottom', () => {
    const { rerender } = render(<CombatLog events={rows([1, 2, 3])} />)
    // 거리 = 100 - 25 - 50 = 25 — (a)의 24px과 함께 임계 경계를 양쪽에서 고정한다.
    const model: ScrollModel = { scrollHeight: 100, clientHeight: 50, scrollTop: 25 }
    const setScrollTop = installScrollModel(combatLog(), model)

    rerender(<CombatLog events={rows([1, 2, 3, 4])} />)

    expect(setScrollTop).not.toHaveBeenCalled()
    expect(combatLog().scrollTop).toBe(25)
  })

  it('(c) does not scroll on a removal-only commit, then follows the next new row', () => {
    const { rerender } = render(<CombatLog events={rows([1, 2, 3])} />)
    // 거리 = 65 - 0 - 50 = 15
    const model: ScrollModel = { scrollHeight: 65, clientHeight: 50, scrollTop: 0 }
    const setScrollTop = installScrollModel(combatLog(), model)

    // 공유 버퍼 축소 — 앞 행만 빠지고 마지막 seq는 그대로다.
    rerender(<CombatLog events={rows([2, 3])} />)

    expect(setScrollTop).not.toHaveBeenCalled()
    expect(combatLog().scrollTop).toBe(0)

    // 갱신된 위치에서도 갱신 직전 거리는 15다.
    rerender(<CombatLog events={rows([2, 3, 4])} />)

    expect(combatLog().scrollTop).toBe(combatLog().scrollHeight)
  })

  it('(d) keeps the position for a new array of the same rows, then follows a new seq', () => {
    const initial = rows([1, 2, 3])
    const { rerender } = render(<CombatLog events={initial} />)
    // 거리 = 65 - 0 - 50 = 15
    const model: ScrollModel = { scrollHeight: 65, clientHeight: 50, scrollTop: 0 }
    const setScrollTop = installScrollModel(combatLog(), model)

    rerender(<CombatLog events={[...initial]} />)

    expect(setScrollTop).not.toHaveBeenCalled()
    expect(combatLog().scrollTop).toBe(0)

    rerender(<CombatLog events={[...initial, aggro(4)]} />)

    expect(combatLog().scrollTop).toBe(combatLog().scrollHeight)
  })

  it('(e) judges by the distance just before the update even if scrollTop shifts after it', () => {
    const { rerender } = render(<CombatLog events={rows([1, 2, 3])} />)
    const el = combatLog()
    const lastRowBefore = el.lastElementChild
    // 갱신 직전 거리 = 1000 - 885 - 100 = 15. DOM이 바뀐 뒤(마지막 행 교체)에는 앵커링 보정을 흉내 내
    // 845(거리 55)를 돌려준다.
    const model: ScrollModel = {
      scrollHeight: 1000,
      clientHeight: 100,
      scrollTop: 885,
      readScrollTop: () => (el.lastElementChild === lastRowBefore ? 885 : 845),
    }
    installScrollModel(el, model)

    // 상한 — 앞 행 제거와 새 행 추가가 한 커밋에 일어나 행 개수는 같다.
    rerender(<CombatLog events={rows([2, 3, 4])} />)

    expect(el.scrollTop).toBe(el.scrollHeight)
  })

  it('(f) disables scroll anchoring on the container', () => {
    render(<CombatLog events={rows([1])} />)

    expect(combatLog().style.getPropertyValue('overflow-anchor')).toBe('none')
  })

  it('(g) measures just before commit, not at render time', () => {
    // Probe는 CombatLog 뒤의 형제라 CombatLog 렌더 뒤·커밋 앞에 렌더된다. armed일 때 렌더 본문이
    // moved를 켜 "렌더와 커밋 사이 위치 변화"를 흉내 낸다.
    const probe = { armed: false, moved: false }
    function Probe() {
      if (probe.armed) probe.moved = true
      return null
    }

    const initial = rows([1, 2, 3])
    const { rerender } = render(
      <>
        <CombatLog events={initial} />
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
    const setScrollTop = installScrollModel(combatLog(), model)
    probe.armed = true

    rerender(
      <>
        <CombatLog events={[...initial, aggro(4)]} />
        <Probe />
      </>,
    )

    expect(probe.moved).toBe(true)
    expect(setScrollTop).not.toHaveBeenCalled()
    expect(combatLog().scrollTop).toBe(0)
  })
})
