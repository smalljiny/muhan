import { screen, within } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { disconnect, renderWith } from './test/optionsTable.testutil'

// 싸우는 동안의 표시(engaged-state-display 스펙 §3.1, §3.4) — 받은 싸움 상태가 화면까지 이어지는지 본다. 어느 행에
// 적는지는 RoomPanel.test.tsx가, 자리와 색은 e2e/engagedState.spec.ts가 본다.

const fighting = (...opponentIds: readonly string[]): ServerEvent => ({
  type: 'combat:state',
  fighting: true,
  opponentIds: [...opponentIds],
})
const FIGHT = fighting('m1')
const PEACE: ServerEvent = { type: 'combat:state', fighting: false, opponentIds: [] }

const CALM_ROW = '들쥐 Lv.2 공격'
const ENGAGED_ROW = '들쥐 Lv.2 교전 중 공격'

/** 방 패널의 몬스터 행의 글. */
const monsterRows = () =>
  within(screen.getByRole('list', { name: '몬스터' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent)

describe('App 방 패널의 교전 중', () => {
  it('싸움이 시작되면 나타나고 끝나면 사라진다', () => {
    const { socket } = renderWith()

    emit(socket, FIGHT)
    expect(monsterRows()).toEqual([ENGAGED_ROW])

    emit(socket, PEACE)
    expect(monsterRows()).toEqual([CALM_ROW])
  })

  it('연결이 끊기면 사라지고 몬스터의 행은 남는다', () => {
    const { socket } = renderWith(FIGHT)
    expect(monsterRows()).toEqual([ENGAGED_ROW])

    disconnect(socket)

    expect(monsterRows()).toEqual([CALM_ROW])
  })

  it.each<[string, readonly ServerEvent[]]>([
    ['싸움 상태를 모르면', []],
    ['싸우지 않으면', [PEACE]],
    ['보이지 않는 상대하고만 싸우면', [fighting()]],
  ])('%s 없다', (_name, events) => {
    renderWith(...events)

    expect(monsterRows()).toEqual([CALM_ROW])
  })
})
