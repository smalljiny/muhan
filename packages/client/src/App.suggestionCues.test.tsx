import { fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { input, suggestionLabels } from './test/optionsTable.testutil'
import { openAndWrite, PHONE, renderRoom, tap, write } from './test/phoneKeyboard.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 추천 줄의 표시가 있는 화면. 어느 버튼에 붙는지는 SuggestionBar.marks.test.tsx가 본다.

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
