import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { alignClocks } from '../test/alignedClock.testutil'
import { IDLE_MAP_BUTTON } from '../test/mapFixtures.testutil'
import { makeCreatures, makeEmptyRoom, talkPartner } from '../test/roomFixtures.testutil'
import { enterAt, tapAt } from '../test/suggestionBar.testutil'
import type { RoomState } from '../transport/roomState'
import { RoomPanel } from './RoomPanel'

// 누르던 자리로 온 다른 일의 버튼을 누른 것을 본다. 자리를 재는 기준은 ExitRow.test.tsx가 더 본다.

const at = (x: number, y = 0) => ({ x, y })

/** 준 것만 있는 방. 이름이 같은 버튼이 하나뿐이게 한다. */
const only = (overrides: Partial<RoomState>) => makeEmptyRoom({ exits: [], ...overrides })
const exitRoom = (name: string, roomId = 1) => only({ exits: [name], roomId })
const itemRoom = (instanceId: string) => only({ items: [{ instanceId, name: '단검' }] })

const PIRATE = only({ creatures: makeCreatures(['해적']) })
const MERCHANT = only({ creatures: makeCreatures(['해적', '상인']).slice(1) })
const OTHER_PIRATE = only({ creatures: makeCreatures(['해적', '해적']).slice(1) })
/** id가 `해적`과 같은 m0이다. */
const ELDER = only({ creatures: makeCreatures([talkPartner('촌장')]) })
const OTHER_ELDER = only({
  creatures: makeCreatures([talkPartner('촌장'), talkPartner('촌장')]).slice(1),
})

const exit = (name: string) => `${name}, 안 가 본 곳`

/** 방 패널을 그린다. sent는 보낸 일과 연 `지도`다. */
function renderPanel(first: RoomState, guardsTaps?: boolean) {
  const sent: string[] = []
  const send = (kind: string) => (target: string) => void sent.push(`${kind} ${target}`)
  const panel = (room: RoomState) => (
    <RoomPanel
      room={room}
      selfCharacterId={null}
      onMove={send('이동')}
      onAttack={send('공격')}
      onTalk={send('대화')}
      onGetItem={send('주워')}
      mapButton={{ ...IDLE_MAP_BUTTON, onOpen: () => void sent.push('지도') }}
      guardsTaps={guardsTaps}
    />
  )
  const { rerender } = render(panel(first))
  return { sent, show: (room: RoomState) => rerender(panel(room)) }
}

/** 5000에 (0, 0)에서 `해적`을 공격하고, 그 자리에 `상인`이 온 방으로 바꾼다. */
function renderFelled(guardsTaps?: boolean) {
  const view = renderPanel(PIRATE, guardsTaps)
  tapAt(5000, '공격')
  view.show(MERCHANT)
  return view
}

alignClocks(0)

describe('RoomPanel의 누르던 자리로 온 다른 일', () => {
  it.each<[string, [RoomState, string], [RoomState, string], string]>([
    ['공격 뒤 이름이 다른 몬스터의 공격', [PIRATE, '공격'], [MERCHANT, '공격'], '공격 m0'],
    ['공격 뒤 이름이 같은 다른 몬스터의 공격', [PIRATE, '공격'], [OTHER_PIRATE, '공격'], '공격 m0'],
    ['공격 뒤 주워', [PIRATE, '공격'], [itemRoom('i1'), '주워'], '공격 m0'],
    ['공격 뒤 id가 같은 상대의 대화', [PIRATE, '공격'], [ELDER, '대화'], '공격 m0'],
    ['공격 뒤 출구', [PIRATE, '공격'], [exitRoom('북'), exit('북')], '공격 m0'],
    ['대화 뒤 다른 상대의 대화', [ELDER, '대화'], [OTHER_ELDER, '대화'], '대화 m0'],
    ['주워 뒤 공격', [itemRoom('i1'), '주워'], [PIRATE, '공격'], '주워 i1'],
    [
      '출구 뒤 방향이 있는 출구',
      [exitRoom('북'), exit('북')],
      [exitRoom('동'), exit('동')],
      '이동 북',
    ],
    ['출구 뒤 위', [exitRoom('북'), exit('북')], [exitRoom('위'), exit('위')], '이동 북'],
    [
      '출구 뒤 방향이 없는 출구',
      [exitRoom('북'), exit('북')],
      [exitRoom('문'), exit('문')],
      '이동 북',
    ],
    ['방향이 있는 출구 뒤 공격', [exitRoom('북'), exit('북')], [PIRATE, '공격'], '이동 북'],
    ['위 뒤 공격', [exitRoom('위'), exit('위')], [PIRATE, '공격'], '이동 위'],
    ['방향이 없는 출구 뒤 공격', [exitRoom('문'), exit('문')], [PIRATE, '공격'], '이동 문'],
  ])('막는다: %s', (_name, [before, pressed], [after, arrived], expected) => {
    const { sent, show } = renderPanel(before, true)
    tapAt(5000, pressed)
    show(after)
    tapAt(5100, arrived)
    expect(sent).toEqual([expected])
  })

  it.each<[string, number, number, { x: number; y: number }]>([
    ['699ms에 누른 것', 5699, 1, at(0)],
    ['옆으로 23px 떨어진 것', 5100, 1, at(23)],
    ['아래로 23px 떨어진 것', 5100, 1, at(0, 23)],
    ['detail이 2인 것', 5100, 2, at(0)],
  ])('%s은 보내지 않는다', (_name, ms, detail, spot) => {
    const { sent } = renderFelled(true)
    tapAt(ms, '공격', detail, spot)
    expect(sent).toEqual(['공격 m0'])
  })

  it.each<[string, number, { x: number; y: number }]>([
    ['700ms에 누른 것', 5700, at(0)],
    ['옆으로 24px 떨어진 것', 5100, at(24)],
    ['아래로 24px 떨어진 것', 5100, at(0, 24)],
  ])('%s은 보낸다', (_name, ms, spot) => {
    const { sent } = renderFelled(true)
    tapAt(ms, '공격', 1, spot)
    expect(sent).toEqual(['공격 m0', '공격 m1'])
  })

  it('막은 누름부터 다시 재어 700ms를 쉬어야 보낸다', () => {
    const { sent } = renderFelled(true)
    tapAt(5699, '공격')
    tapAt(6398, '공격')
    expect(sent).toEqual(['공격 m0'])

    tapAt(7098, '공격')
    expect(sent).toEqual(['공격 m0', '공격 m1'])
  })

  it('가려진 방을 거쳐도 막는다', () => {
    const { sent, show } = renderPanel(PIRATE, true)
    tapAt(5000, '공격')
    show(only({ obscured: 'dark' }))
    show(MERCHANT)
    tapAt(5100, '공격')
    expect(sent).toEqual(['공격 m0'])
  })
})

describe('RoomPanel의 막지 않는 누름', () => {
  it('첫 누름은 바로 보낸다', () => {
    const { sent } = renderPanel(PIRATE, true)
    tapAt(0, '공격')
    expect(sent).toEqual(['공격 m0'])
  })

  it.each<[string, RoomState, RoomState, string, string[]]>([
    ['같은 몬스터의 공격', PIRATE, PIRATE, '공격', ['공격 m0', '공격 m0']],
    ['같은 상대의 대화', ELDER, ELDER, '대화', ['대화 m0', '대화 m0']],
    [
      '방이 바뀌어도 이름이 같은 출구',
      exitRoom('북'),
      exitRoom('북', 2),
      exit('북'),
      ['이동 북', '이동 북'],
    ],
    ['다른 물건의 주워', itemRoom('i1'), itemRoom('i2'), '주워', ['주워 i1', '주워 i2']],
  ])('%s은 이어 눌러도 보낸다', (_name, before, after, pressed, expected) => {
    const { sent, show } = renderPanel(before, true)
    tapAt(5000, pressed)
    show(after)
    tapAt(5100, pressed)
    expect(sent).toEqual(expected)
  })

  it('키보드로 누른 것은 막는 동안에도 보내고, 손가락의 누름은 그대로 막는다', async () => {
    const { sent } = renderFelled(true)
    await enterAt(5100, '공격')
    expect(sent).toEqual(['공격 m0', '공격 m1'])

    tapAt(5200, '공격')
    expect(sent).toEqual(['공격 m0', '공격 m1'])
  })

  it('막는 속성을 주지 않으면 바로 보낸다', () => {
    const { sent } = renderFelled()
    tapAt(5100, '공격')
    expect(sent).toEqual(['공격 m0', '공격 m1'])
  })

  it('지도는 막는 동안에도 열리고, 누른 뒤에도 다른 공격을 막는다', () => {
    const { sent } = renderFelled(true)
    tapAt(5100, '지도')
    expect(sent).toEqual(['공격 m0', '지도'])

    tapAt(5200, '공격')
    expect(sent).toEqual(['공격 m0', '지도'])
  })

  it('지도를 누른 자리의 버튼은 바로 보낸다', () => {
    const { sent } = renderPanel(PIRATE, true)
    tapAt(5000, '지도')
    tapAt(5100, '공격')
    expect(sent).toEqual(['지도', '공격 m0'])
  })
})
