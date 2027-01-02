import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import {
  commandTexts,
  disconnect,
  input,
  renderWith,
  suggestionLabels,
} from './test/optionsTable.testutil'
import { makeCreatures, makeRoom, roomEvent, talkPartner } from './test/roomFixtures.testutil'
import { BOLT, HEAL, makeSpell, spellsEvent } from './test/spellFixtures.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'

// 주문 이름의 대상 버튼(web-client-spell-drawer 스펙 §3.2) — 누르면 버튼에 적힌 대상에게 걸고 입력줄을 그대로 두는지
// 본다. 어떤 추천이 나오는지는 suggestions.spells.test.ts가 본다.

const PHONE = 390
const DESKTOP = 1440

/** 이름의 앞부분이 같은 몬스터와 사람이 함께 있다. */
const ROOM = makeRoom({
  creatures: [
    { instanceId: 'm1', name: '해적', level: 3, unkillable: false },
    { instanceId: 'm2', name: '해적', level: 3, unkillable: false },
  ],
  occupants: [
    { characterId: 'c1', name: '용사' },
    { characterId: 'c2', name: '해적왕' },
  ],
  items: [],
})
const WAVE = makeSpell({ name: '파동', targets: ['creature', 'player'] })

beforeEach(() => {
  stubViewport(DESKTOP)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const renderInRoom = () => renderWith(roomEvent(ROOM), spellsEvent(BOLT, HEAL, WAVE))

const bar = () => screen.getByRole('group', { name: '이어 쓸 말' })
const button = (name: string) => within(bar()).getByRole('button', { name })
const write = (text: string) => fireEvent.change(input(), { target: { value: text } })

const cast = (spell: string, target: object = {}) => ({ type: 'progress:cast', spell, ...target })

describe('App 주문의 대상 버튼', () => {
  it('이름을 치다 주문 버튼을 누르면 이름을 채우고 대상과 도력을 보인다', async () => {
    const { user, frames } = renderInRoom()
    await user.type(input(), '파')

    await user.click(button('파동'))

    expect(input()).toHaveValue('파동 ')
    expect(suggestionLabels()).toEqual([
      '도망',
      '주문',
      '해적에게 주문',
      '해적 2에게 주문',
      '해적왕(사람)에게 주문',
    ])
    expect(bar()).toHaveTextContent(/도력 2$/)
    expect(frames()).toEqual([])
  })

  it.each([
    ['파동', '해적에게 주문', { instanceId: 'm1' }],
    ['파동', '해적 2에게 주문', { instanceId: 'm2' }],
    ['파동', '해적왕(사람)에게 주문', { characterId: 'c2' }],
    ['회복', '나에게 주문', {}],
  ])('%s의 %s은(는) 그 대상의 id를 싣는다', async (spell, label, target) => {
    const { user, frames } = renderInRoom()
    write(spell)

    await user.click(button(label))

    expect(frames()).toEqual([cast(spell, target)])
  })

  it('연타하던 몬스터가 떠난 자리로 온 사람에게는 걸지 않는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { user, socket, frames } = renderInRoom()
    write('파동 해')
    await user.click(button('해적에게 주문'))
    const frame = cast('파동', { instanceId: 'm1' })

    emit(socket, roomEvent({ ...ROOM, creatures: [] }))
    // 주문 버튼 가운데 맨 앞이다.
    expect(suggestionLabels()).toEqual(['도망', '주문', '해적왕(사람)에게 주문'])
    await user.click(button('해적왕(사람)에게 주문'))
    expect(frames()).toEqual([frame])

    vi.setSystemTime(Date.now() + 700)
    await user.click(button('해적왕(사람)에게 주문'))
    expect(frames()).toEqual([frame, cast('파동', { characterId: 'c2' })])
  })

  describe('막 온 대상', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      // jsdom의 event.timeStamp는 Date.now()다. 브라우저처럼 두 시각이 같은 시계를 따르게 한다.
      vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
    })

    afterEach(() => {
      vi.mocked(performance.now).mockRestore()
    })

    it('첫 누름 직전에 방이 바뀌면 그 자리로 온 사람에게는 700ms 뒤에야 건다', async () => {
      const { user, socket, frames } = renderInRoom()
      write('파동 해')
      emit(socket, roomEvent({ ...ROOM, creatures: [] }))

      await user.click(button('해적왕(사람)에게 주문'))
      expect(frames()).toEqual([])

      vi.setSystemTime(Date.now() + 700)
      await user.click(button('해적왕(사람)에게 주문'))
      expect(frames()).toEqual([cast('파동', { characterId: 'c2' })])
    })

    it('배운 주문의 목록이 늦게 와 나온 버튼도 700ms 뒤에야 건다', async () => {
      const { user, socket, frames } = renderWith(roomEvent(ROOM))
      write('파동 해적왕')
      emit(socket, spellsEvent(WAVE))

      await user.click(button('해적왕(사람)에게 주문'))
      expect(frames()).toEqual([])

      vi.setSystemTime(Date.now() + 700)
      await user.click(button('해적왕(사람)에게 주문'))
      expect(frames()).toEqual([cast('파동', { characterId: 'c2' })])
    })

    it('글을 바꿔 나온 대상에게는 바로 건다', async () => {
      const { user, frames } = renderInRoom()
      write('파동 용')
      write('파동 해적왕')

      await user.click(button('해적왕(사람)에게 주문'))

      expect(frames()).toEqual([cast('파동', { characterId: 'c2' })])
    })

    /** 주문을 치던 글을 둔 채 편지를 쓰기 시작했다가 그만둔다. 돌려주는 값은 버튼이 다시 나온 때다. */
    const reopenAfterMail = async () => {
      const world = renderInRoom()
      write('파동 해')
      vi.setSystemTime(Date.now() + 5000)
      emit(world.socket, { type: 'mail:composing', recipient: '철수' })
      expect(suggestionLabels()).toEqual(['도망'])
      vi.setSystemTime(Date.now() + 5000)
      await world.user.click(screen.getByRole('button', { name: '그만두기' }))
      expect(input()).toHaveValue('파동 해')
      return { ...world, reopenedAt: Date.now() }
    }

    it('글쓰기 칸을 닫아 다시 나온 버튼은 699ms까지 막고, 그 뒤로 700ms를 쉬면 건다', async () => {
      const { user, frames, reopenedAt } = await reopenAfterMail()

      vi.setSystemTime(reopenedAt + 699)
      await user.click(button('해적에게 주문'))
      expect(frames()).toEqual([])

      // 막은 누름이 온 때를 미룬다.
      vi.setSystemTime(reopenedAt + 699 + 700)
      await user.click(button('해적에게 주문'))
      expect(frames()).toEqual([cast('파동', { instanceId: 'm1' })])
    })

    it('글쓰기 칸을 닫고 700ms 뒤의 첫 누름은 건다', async () => {
      const { user, frames, reopenedAt } = await reopenAfterMail()

      vi.setSystemTime(reopenedAt + 700)
      await user.click(button('해적에게 주문'))

      expect(frames()).toEqual([cast('파동', { instanceId: 'm1' })])
    })
  })

  describe('고쳐 쓴 글을 채운 뒤', () => {
    const PIRATE = { instanceId: 'm1', name: '해적', level: 3, unkillable: false }
    const WOLF = { instanceId: 'm2', name: '늑대', level: 3, unkillable: false }
    const ON_WOLF = cast('귀환', { instanceId: 'm2' })

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: 0 })
      vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
    })

    afterEach(() => {
      vi.mocked(performance.now).mockRestore()
    })

    /** 휴대폰의 연속 탭은 탭마다 detail이 1이다. */
    const tapAt = (ms: number, name: string) => {
      vi.setSystemTime(ms)
      fireEvent.click(button(name), { detail: 1 })
    }

    /** 10초에 고쳐 쓴 주문 이름을 채운다. sent는 그 뒤에 나간 프레임이다. */
    const renderCorrected = () => {
      const room = { ...ROOM, creatures: [PIRATE, WOLF], occupants: [] }
      const { socket, frames } = renderWith(
        roomEvent(room),
        spellsEvent(makeSpell({ name: '귀환', targets: ['creature'] })),
      )
      write('귀한')
      fireEvent.submit(input())
      const before = frames().length
      tapAt(10_000, '귀환')
      return {
        sent: () => frames().slice(before),
        /** 앞의 해적이 떠나 늑대가 당겨진다. */
        pirateLeavesAt: (ms: number) => {
          vi.setSystemTime(ms)
          emit(socket, roomEvent({ ...room, creatures: [WOLF] }))
        },
      }
    }

    it('연타로 막혀 걸지 않은 대상은 자리를 옮기면 막 온 대상으로 막는다', () => {
      const { sent, pirateLeavesAt } = renderCorrected()
      tapAt(10_200, '늑대에게 주문')
      pirateLeavesAt(10_300)

      // 앞의 누름에서 700ms가 지나 연타로는 막히지 않는다.
      tapAt(10_900, '늑대에게 주문')
      expect(sent()).toEqual([])

      tapAt(11_600, '늑대에게 주문')
      expect(sent()).toEqual([ON_WOLF])
    })

    it('실제로 건 대상은 자리를 옮겨도 바로 건다', () => {
      const { sent, pirateLeavesAt } = renderCorrected()
      tapAt(10_700, '늑대에게 주문')
      expect(sent()).toEqual([ON_WOLF])
      pirateLeavesAt(10_800)

      tapAt(10_801, '늑대에게 주문')

      expect(sent()).toEqual([ON_WOLF, ON_WOLF])
    })
  })

  it('로그에 다시 칠 수 있는 글을 남긴다', async () => {
    // 시계를 멈춰 모두 700ms 안에 누른다. 주문을 바꾼 직후의 누름도 나간다.
    vi.useFakeTimers({ toFake: ['Date'] })
    const { user } = renderInRoom()
    write('파동 해')
    await user.click(button('해적에게 주문'))
    await user.click(button('해적 2에게 주문'))
    await user.click(button('해적왕(사람)에게 주문'))
    write('회복')
    await user.click(button('나에게 주문'))

    expect(commandTexts()).toEqual([
      '파동 해적 주문',
      '파동 해적 2 주문',
      '파동 해적왕 주문',
      '회복 주문',
    ])
  })

  describe('이야기 상대가 있는 방', () => {
    const renderWithCreatures = (...specs: Parameters<typeof makeCreatures>[0]) =>
      renderWith(
        roomEvent(makeRoom({ creatures: makeCreatures(specs), occupants: [], items: [] })),
        spellsEvent(BOLT),
      )

    // 이름이 같은 몬스터와 이야기 상대가 한 방에 섞인 경우를 만든 목록이다.
    it('버튼은 몬스터 하나뿐이고, 함께 센 번호를 적고 그 몬스터의 id를 싣는다', async () => {
      const { user, frames } = renderWithCreatures(talkPartner('계석치무'), '계석치무')
      write('삭풍')
      expect(suggestionLabels()).toEqual(['도망', '주문', '계석치무 2에게 주문'])

      await user.click(button('계석치무 2에게 주문'))

      expect(frames()).toEqual([cast('삭풍', { instanceId: 'm1' })])
      expect(commandTexts()).toEqual(['삭풍 계석치무 2 주문'])
    })

    it('이야기 상대뿐이면 몬스터에게만 거는 주문은 걸 상대가 없다고 알린다', () => {
      renderWithCreatures(talkPartner('계석치무'))

      write('삭풍')

      expect(suggestionLabels()).toEqual(['도망', '주문'])
      expect(bar()).toHaveTextContent(/걸 수 있는 상대가 없습니다$/)
    })

    // 버튼으로 권하지 않을 뿐 막지 않는다. 거절은 서버가 한다.
    it.each([
      ['삭풍 계석치무 주문', cast('삭풍', { target: '계석치무' })],
      ['계석치무 공격', { type: 'combat:attack', target: '계석치무' }],
    ])('직접 친 `%s`은(는) 그대로 보낸다', async (line, frame) => {
      const { user, frames } = renderWithCreatures(talkPartner('계석치무'))

      await user.type(input(), `${line}{Enter}`)

      expect(frames()).toEqual([frame])
      expect(commandTexts()).toEqual([line])
    })
  })

  // 서버가 거절한다. 여기서는 막지 않는다.
  it('도력이 모자라도 막지 않는다', () => {
    const { socket } = renderInRoom()
    emit(socket, statsEvent(makeStats({ mpCurrent: 0 })))

    write('삭풍')

    expect(button('해적에게 주문')).toBeEnabled()
  })

  it('서버가 거절하면 까닭을 로그에 보인다', async () => {
    const { user, socket, frames } = renderInRoom()
    write('삭풍')
    await user.click(button('해적에게 주문'))
    expect(frames()).toEqual([cast('삭풍', { instanceId: 'm1' })])

    emit(socket, { type: 'error', code: 'rule_rejected', message: '그런 주문은 모릅니다.' })

    expect(noticeTexts()).toEqual(['그런 주문은 모릅니다.'])
  })

  it('끊긴 동안에는 못 쓴다', () => {
    const { socket } = renderInRoom()
    write('삭풍')

    disconnect(socket)

    expect(button('해적에게 주문')).toBeDisabled()
  })
})

describe('App 주문을 건 뒤의 입력줄', () => {
  it.each([DESKTOP, PHONE])(
    '폭 %i: 글과 초점이 그대로이고, 다시 누르면 같은 프레임이 한 번 더 나간다',
    async (width) => {
      stubViewport(width)
      const { user, frames } = renderInRoom()
      await user.type(input(), '삭풍 해')
      act(() => input().setSelectionRange(2, 2))

      await user.click(button('해적에게 주문'))

      expect(input()).toHaveValue('삭풍 해')
      expect(input()).toHaveFocus()
      expect(input().selectionStart).toBe(2)
      const frame = cast('삭풍', { instanceId: 'm1' })
      expect(frames()).toEqual([frame])

      await user.click(button('해적에게 주문'))

      expect(input()).toHaveValue('삭풍 해')
      expect(input()).toHaveFocus()
      expect(frames()).toEqual([frame, frame])
    },
  )

  it.each([DESKTOP, PHONE])('폭 %i: 입력줄에 초점이 없었으면 옮기지 않는다', async (width) => {
    stubViewport(width)
    const { user, frames } = renderInRoom()
    write('삭풍')
    expect(input()).not.toHaveFocus()

    await user.click(button('해적에게 주문'))

    expect(frames()).toHaveLength(1)
    expect(input()).not.toHaveFocus()
  })

  it('키보드로 누르면 초점이 버튼에 남아 Enter로 거듭 건다', async () => {
    const { user, frames } = renderInRoom()
    write('삭풍')
    act(() => button('해적에게 주문').focus())

    await user.keyboard('{Enter}{Enter}')

    expect(frames()).toHaveLength(2)
    expect(button('해적에게 주문')).toHaveFocus()
    expect(input()).toHaveValue('삭풍')
  })
})
