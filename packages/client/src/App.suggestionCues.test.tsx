import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { input, suggestionLabels } from './test/optionsTable.testutil'
import {
  openAndWrite,
  PHONE,
  queryGroup,
  renderRoom,
  tap,
  write,
} from './test/phoneKeyboard.testutil'
import { makeCreatures, makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 추천 줄의 표시와, 이름이 더 있다는 안내가 있는 화면. 어느 버튼에 표시가 붙는지는 SuggestionBar.marks.test.tsx가,
// 이름이 더 있는지의 규칙은 suggestions.more.test.ts가 본다.

const DESKTOP = 1440
const BLANK = ['도망', '봐', '소지품', '도움말', '들쥐', '타이', '단검', '숨어']
const MARKED_BLANK = ['도망', '봐', '소지품', '도움말', '들쥐›', '타이›', '단검›', '숨어']

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App 채우기만 하는 추천 버튼의 표시', () => {
  it('터치 화면의 이름 버튼에 있고, 고른 뒤의 동작에는 없다', () => {
    renderRoom()
    expect(suggestionLabels()).toEqual(MARKED_BLANK)

    tap('들쥐')

    expect(suggestionLabels()).toEqual(['도망', '들쥐✕', '공격', '봐'])
  })

  it('터치 화면의 고쳐 쓴 글에 있고, 도움말에는 없다', () => {
    renderRoom()
    openAndWrite('공격 들쥐')
    tap('보내기')
    tap('닫기')

    expect(suggestionLabels().slice(0, 3)).toEqual(['도망', '들쥐 공격›', '도움말'])
  })

  it.each<[string, () => void]>([
    ['마우스로 쓰는 좁은 창', () => viewport.setCoarse(false)],
    ['넓은 화면', () => viewport.resize(DESKTOP)],
  ])('%s에는 없다', (_name, change) => {
    change()
    renderRoom()
    expect(suggestionLabels()).toEqual(expect.arrayContaining(['들쥐', '타이', '단검']))
    expect(suggestionLabels().join()).not.toContain('›')

    write('공격 들쥐')
    fireEvent.submit(input())

    expect(suggestionLabels()).toContain('들쥐 공격')
    expect(suggestionLabels().join()).not.toContain('›')
  })

  it('주된 입력이 마우스로 바뀌면 사라진다', () => {
    renderRoom()
    expect(suggestionLabels()).toEqual(MARKED_BLANK)

    viewport.setCoarse(false)

    expect(suggestionLabels()).toEqual(BLANK)
  })
})

describe('App 맞는 이름이 더 있다는 안내', () => {
  const MORE_HINT = '더 있습니다. 이름을 더 써 주세요'
  const FIVE = ['가재', '가물치', '가오리', '가자미', '가마귀']
  const SIX = [...FIVE, '가시']
  const renderCreatures = (names: readonly string[], ...events: readonly unknown[]) =>
    renderRoom(roomEvent(makeRoom({ creatures: makeCreatures(names) })), ...events)
  const queryHint = () => screen.queryByText(MORE_HINT)

  it('터치 화면에서 맞는 이름이 여섯이면 이름 버튼 뒤에 있다', () => {
    renderCreatures(SIX)
    openAndWrite('가')
    expect(queryHint()).toBeNull()

    tap('닫기')

    expect(suggestionLabels()).toEqual(expect.arrayContaining(FIVE.map((name) => `${name}›`)))
    expect(queryGroup('이어 쓸 말')).toHaveTextContent(`가마귀›${MORE_HINT}`)
  })

  it('맞는 이름이 다섯이면 없다', () => {
    renderCreatures(FIVE)
    openAndWrite('가')
    tap('닫기')

    expect(suggestionLabels()).toEqual(expect.arrayContaining(FIVE.map((name) => `${name}›`)))
    expect(queryHint()).toBeNull()
  })

  it('입력줄이 비었으면 대상이 많아도 없다', () => {
    renderCreatures(SIX)
    expect(queryHint()).toBeNull()
  })

  it('한 줄 대화의 답에는 없다', () => {
    renderCreatures(SIX, { type: 'family:composing', step: 'leave' })
    write('가')

    expect(queryGroup('이어 쓸 말')).toBeInTheDocument()
    expect(queryHint()).toBeNull()
  })

  it.each<[string, () => void]>([
    ['마우스로 쓰는 좁은 창', () => viewport.setCoarse(false)],
    ['넓은 화면', () => viewport.resize(DESKTOP)],
  ])('%s에는 여섯이어도 없다', (_name, change) => {
    change()
    renderCreatures(SIX)
    write('가')

    expect(suggestionLabels()).toEqual(expect.arrayContaining(FIVE))
    expect(queryHint()).toBeNull()
  })

  it('주된 입력이 마우스로 바뀌면 사라진다', () => {
    renderCreatures(SIX)
    openAndWrite('가')
    tap('닫기')
    expect(queryHint()).toBeInTheDocument()

    viewport.setCoarse(false)

    expect(suggestionLabels()).toEqual(expect.arrayContaining(FIVE))
    expect(queryHint()).toBeNull()
  })
})
