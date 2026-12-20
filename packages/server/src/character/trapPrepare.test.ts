import { describe, it, expect } from 'vitest'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { clearPrepareOnArrival, isPrepareActive, setTrapPrepare } from './trapPrepare.js'

describe('isPrepareActive', () => {
  it.each([
    ['키 부재', makeCharacter(), false],
    ['null', makeCharacter({ trapPrepare: null }), false],
    ['active false', makeCharacter({ trapPrepare: { active: false, readyAt: 10 } }), false],
    ['active true', makeCharacter({ trapPrepare: { active: true, readyAt: 10 } }), true],
  ])('%s → %s', (_label, character, expected) => {
    expect(isPrepareActive(character)).toBe(expected)
  })
})

describe('setTrapPrepare', () => {
  it('trapPrepare만 바꾼 새 문서를 돌려주고 입력은 바꾸지 않는다', () => {
    const character = makeCharacter({ trapPrepare: { active: false, readyAt: 10 } })
    const before = structuredClone(character)

    const result = setTrapPrepare(character, { active: true, readyAt: 1_015 })

    expect(result).not.toBe(character)
    expect(result).toEqual({ ...before, trapPrepare: { active: true, readyAt: 1_015 } })
    expect(character).toEqual(before)
  })

  it('키가 없던 문서에도 값을 싣는다', () => {
    const result = setTrapPrepare(makeCharacter(), { active: false, readyAt: 15 })

    expect(result.trapPrepare).toEqual({ active: false, readyAt: 15 })
  })
})

describe('clearPrepareOnArrival — 도착 방 함정 번호로 경계를 끈다(D8)', () => {
  it.each([0, 1, 5, 7])('경계 중이고 함정 %i이면 active만 끈 새 문서를 돌려준다', (trap) => {
    const character = makeCharacter({ trapPrepare: { active: true, readyAt: 1_015 } })
    const before = structuredClone(character)

    const result = clearPrepareOnArrival(character, { trap })

    expect(result).not.toBe(character)
    expect(result).toEqual({ ...before, trapPrepare: { active: false, readyAt: 1_015 } })
    expect(character).toEqual(before)
  })

  it('방 노드에 trap이 없으면 0으로 보고 끈다(리터럴 픽스처 호환)', () => {
    const character = makeCharacter({ trapPrepare: { active: true, readyAt: 1_015 } })

    expect(clearPrepareOnArrival(character, {}).trapPrepare).toEqual({
      active: false,
      readyAt: 1_015,
    })
  })

  it.each([8, 49])('함정 %i이면 같은 참조를 돌려준다(끄지 않음)', (trap) => {
    const character = makeCharacter({ trapPrepare: { active: true, readyAt: 1_015 } })

    expect(clearPrepareOnArrival(character, { trap })).toBe(character)
  })

  it.each([
    ['키 부재', makeCharacter()],
    ['null', makeCharacter({ trapPrepare: null })],
    ['active false', makeCharacter({ trapPrepare: { active: false, readyAt: 10 } })],
  ])('경계 중이 아니면(%s) 같은 참조를 돌려준다', (_label, character) => {
    const result = clearPrepareOnArrival(character, { trap: 0 })

    expect(result).toBe(character)
  })

  it('키 부재 문서는 키를 만들지 않는다', () => {
    const result = clearPrepareOnArrival(makeCharacter(), { trap: 0 })

    expect('trapPrepare' in result).toBe(false)
  })
})
