import { act, cleanup, screen, within } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { driveToResumed, driveToSelecting, emit } from './test/appHarness.testutil'
import {
  commandTexts,
  disconnect,
  input,
  SHOP,
  suggestionLabels,
} from './test/optionsTable.testutil'
import {
  button,
  expectButtonState,
  openAndWrite,
  PHONE,
  queryButton,
  renderRoom,
  roomOf,
  TAI,
  tap,
  write,
} from './test/phoneKeyboard.testutil'
import { openSettings } from './test/settingsPanel.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 터치 화면의 추천 줄에 둔 자주 쓰는 명령(favorite-command-buttons 스펙 §3.4) — 언제 있고 무엇을 보내는지 본다. 줄의
// 차례와 연타를 가리는 규칙은 SuggestionBar.favorite.test.tsx가, 넣고 빼는 구역은 App.favoriteSettings.test.tsx가 본다.

const [LOOT, POTION] = ['모두 주워', '회복수 마셔']
const ATTACK = '들쥐 공격'
const FIGHT: ServerEvent = { type: 'combat:state', fighting: true, opponentIds: ['m1'] }
const ALIASES: ServerEvent = {
  type: 'alias:table',
  reason: 'sync',
  entries: [{ name: '챙겨', body: '$* 주워' }],
}
const keyOf = (characterId: string) => `muhan:favoriteCommands:${characterId}:v1`

let viewport: FakeViewport

const store = (characterId: string, ...commands: readonly string[]) =>
  localStorage.setItem(keyOf(characterId), JSON.stringify({ commands }))

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
  store('c1', LOOT, POTION)
  localStorage.removeItem(keyOf('c2'))
})

afterEach(() => {
  localStorage.removeItem(keyOf('c1'))
  localStorage.removeItem(keyOf('c2'))
  vi.unstubAllGlobals()
})

alignClocks(1_000_000)

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)
/** 막 온 버튼을 막는 동안이 지난 화면. */
const renderCalm = (...events: readonly unknown[]) => {
  const world = renderRoom(...events)
  wait(1000)
  return world
}
const favoriteLabels = () =>
  suggestionLabels().filter((label) => [LOOT, POTION].includes(label ?? ''))
const BOTH = [LOOT, POTION]

describe('App 터치 화면의 자주 쓰는 명령', () => {
  it('도망 뒤에 넣은 차례로 있고, 싸우면 싸움 버튼 뒤에 있다', () => {
    const { socket } = renderCalm()
    expect(suggestionLabels().slice(0, 4)).toEqual(['도망', ...BOTH, '봐'])
    emit(socket, FIGHT)
    expect(suggestionLabels().slice(0, 5)).toEqual(['도망', ATTACK, ...BOTH, '봐'])
  })

  it.each<[string, string, unknown]>([
    ['명령', LOOT, { type: 'item:get', all: true }],
    ['줄임말', '모두 챙겨', { type: 'item:get', all: true }],
  ])('%s을(를) 누르면 같은 글을 친 것과 똑같이 나간다', async (_kind, text, frame) => {
    store('c1', text)
    /** 보낸 프레임, 로그의 명령 줄, 입력줄에서 위쪽 방향키로 나오는 이전 명령. */
    const resultOf = async (send: () => void) => {
      const { user, frames } = renderCalm(ALIASES)
      send()
      const result = { frames: frames(), commands: commandTexts() }
      if (queryButton('입력') !== null) tap('입력')
      await user.type(input(), '{ArrowUp}')
      const recalled = input().value
      cleanup()
      return { ...result, recalled }
    }
    const typed = await resultOf(() => {
      openAndWrite(text)
      tap('보내기')
    })

    const pressed = await resultOf(() => tap(text))

    expect(pressed).toEqual({ frames: [frame], commands: [text], recalled: text })
    expect(pressed).toEqual(typed)
  })

  it('눌러도 입력줄, 고른 말, 초점이 그대로다', async () => {
    const { user, frames } = renderCalm()
    const focused = button('메뉴')
    act(() => focused.focus())
    const before = suggestionLabels()

    await user.click(button(LOOT))

    expect(frames()).toHaveLength(1)
    expect(suggestionLabels()).toEqual(before)
    expect(focused).toHaveFocus()
    expectButtonState()
    tap('입력')
    expect(input()).toHaveValue('')
  })

  it('공백만 쓰고 닫았으면 눌러도 그 글이 남는다', () => {
    const { frames } = renderCalm()
    openAndWrite('  ')
    tap('닫기')
    wait(1000)

    tap(LOOT)

    expect(frames()).toHaveLength(1)
    tap('입력')
    expect(input()).toHaveValue('  ')
  })
})

describe('App 자주 쓰는 명령이 없는 때', () => {
  it.each<[string, () => void]>([
    [
      '글이 있으면',
      () => {
        openAndWrite('들쥐 ')
        tap('닫기')
      },
    ],
    ['이름을 고르면', () => tap('들쥐')],
    ['품목 표에서 상품을 고르면', () => tap('단검 30냥')],
  ])('%s 없고, 지우면 돌아온다', (_name, fill) => {
    renderCalm(SHOP)
    expect(favoriteLabels()).toEqual(BOTH)

    fill()
    expect(favoriteLabels()).toEqual([])

    act(() => screen.getByRole('button', { name: / 지우기$/ }).click())
    expect(favoriteLabels()).toEqual(BOTH)
  })

  it('입력하는 동안에는 없고, 닫으면 돌아온다', () => {
    renderCalm()
    expect(favoriteLabels()).toEqual(BOTH)
    tap('입력')
    expect(queryButton(LOOT)).toBeNull()
    write('들쥐')
    expect(queryButton(LOOT)).toBeNull()
    write('')
    tap('닫기')
    expect(favoriteLabels()).toEqual(BOTH)
  })

  it.each<[string, unknown]>([
    ['한 줄 대화', { type: 'family:composing', step: 'leave' }],
    ['글쓰기 칸', { type: 'mail:composing', recipient: '나래' }],
  ])('%s 중에는 없다', (_name, event) => {
    const { socket } = renderCalm()
    expect(favoriteLabels()).toEqual(BOTH)
    emit(socket, event)
    expect(favoriteLabels()).toEqual([])
  })

  it.each<[string, () => void]>([
    ['주된 입력이 마우스인 좁은 창', () => viewport.setCoarse(false)],
    ['넓은 화면', () => viewport.resize(1440)],
  ])('%s에는 없다', (_name, change) => {
    renderCalm()
    expect(favoriteLabels()).toEqual(BOTH)
    act(change)
    expect(suggestionLabels()).toContain('봐')
    expect(favoriteLabels()).toEqual([])
  })

  it('모르는 명령의 추천 중에는 없고 싸움 버튼은 있으며, 추천이 물러나면 돌아온다', () => {
    renderCalm(FIGHT)
    expect(favoriteLabels()).toEqual(BOTH)
    openAndWrite('공격 들쥐')
    tap('보내기')
    tap('닫기')
    wait(1000)
    // 싸움 버튼과 고쳐 쓴 글의 이름이 같다.
    expect(suggestionLabels().slice(0, 4)).toEqual(['도망', ATTACK, `${ATTACK}›`, '도움말'])
    expect(favoriteLabels()).toEqual([])

    tap('숨어')

    expect(suggestionLabels().slice(0, 5)).toEqual(['도망', ATTACK, ...BOTH, '봐'])
  })
})

describe('App 자주 쓰는 명령과 접속', () => {
  it('끊기면 못 쓰고, 재접속한 뒤에도 있다', () => {
    const { socket, frames } = renderCalm()
    disconnect(socket)
    expect(button(LOOT)).toBeDisabled()
    expect(button(POTION)).toBeDisabled()

    tap('끊김, 눌러서 다시 연결')
    driveToResumed(socket)
    emit(socket, roomOf(TAI))
    wait(1000)
    const sent = frames().length
    expect(suggestionLabels().slice(0, 4)).toEqual(['도망', ...BOTH, '봐'])
    tap(LOOT)
    expect(frames()).toHaveLength(sent + 1)
  })

  it('다른 캐릭터로 들어가면 그 캐릭터의 것이다', () => {
    store('c2', '가죽 팔아')
    const { socket } = renderCalm()
    expect(favoriteLabels()).toEqual(BOTH)

    disconnect(socket)
    tap('끊김, 눌러서 다시 연결')
    driveToSelecting(socket)
    emit(socket, { type: 'session:entered', characterId: 'c2' })
    emit(socket, roomOf(TAI))

    expect(suggestionLabels().slice(0, 3)).toEqual(['도망', '가죽 팔아', '봐'])
  })
})

it('설정 패널에서 넣고 닫으면 줄에 있고, 빼면 사라진다', () => {
  renderCalm()
  openAndWrite('가죽 팔아')
  tap('보내기')
  tap('닫기')
  const pressInPanel = (name: string) => {
    openSettings()
    const section = screen.getByRole('region', { name: '자주 쓰는 명령' })
    act(() => within(section).getByRole('button', { name }).click())
    const panel = document.getElementById('settings-panel')
    if (panel === null) throw new Error('설정 패널이 없다')
    act(() => within(panel).getByRole('button', { name: '닫기' }).click())
    expect(panel).not.toBeVisible()
  }

  pressInPanel('가죽 팔아 넣기')
  expect(suggestionLabels().slice(0, 5)).toEqual(['도망', ...BOTH, '가죽 팔아', '봐'])

  pressInPanel('모두 주워 빼기')
  expect(suggestionLabels().slice(0, 4)).toEqual(['도망', POTION, '가죽 팔아', '봐'])
})
