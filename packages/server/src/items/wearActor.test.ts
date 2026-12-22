import { describe, it, expect } from 'vitest'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { MALE, FEMALE } from './flags.js'
import { toWearActor, isBoundOwner } from './wearActor.js'

describe('toWearActor — 캐릭터 문서를 착용 주체로 바꾼다(D11)', () => {
  it('class·level·race·alignment는 문서 값을 그대로 쓴다', () => {
    const character = makeCharacter({ class: 6, level: 12, race: 3, alignment: 2, gender: MALE })
    expect(toWearActor(character)).toEqual({
      class: 6,
      level: 12,
      race: 3,
      alignment: 2,
      gender: MALE,
      married: false,
    })
  })

  it('gender가 없으면 여성이다(오라클 PMALES 미설정 = 남성 아님)', () => {
    const character = makeCharacter()
    expect(character.gender).toBeUndefined()
    expect(toWearActor(character).gender).toBe(FEMALE)
  })

  it('gender가 여성이면 여성이다', () => {
    expect(toWearActor(makeCharacter({ gender: FEMALE })).gender).toBe(FEMALE)
  })

  it('배우자 이름이 있으면 기혼, 키가 없거나 null이면 미혼이다', () => {
    expect(toWearActor(makeCharacter({ spouseName: '춘향' })).married).toBe(true)
    expect(toWearActor(makeCharacter()).married).toBe(false)
    expect(toWearActor(makeCharacter({ spouseName: null })).married).toBe(false)
  })

  it('입력 문서를 바꾸지 않는다', () => {
    const character = makeCharacter()
    const snapshot = structuredClone(character)
    toWearActor(character)
    expect(character).toEqual(snapshot)
  })
})

describe('isBoundOwner — ONEWEV 소유 일치는 keys[2] === 캐릭터 이름(command3.c:831)', () => {
  const character = makeCharacter({ name: '테스토스' })

  it('keys[2]가 캐릭터 이름과 같으면 true', () => {
    const instance = makeObjectInstance({ keys: ['검', '장검', '테스토스'] })
    expect(isBoundOwner(instance, character)).toBe(true)
  })

  it('keys[2]가 다른 이름이면 false', () => {
    const instance = makeObjectInstance({ keys: ['검', '장검', '다른이'] })
    expect(isBoundOwner(instance, character)).toBe(false)
  })

  it('keys[2]가 없으면 false', () => {
    expect(isBoundOwner(makeObjectInstance({ keys: ['검'] }), character)).toBe(false)
    expect(isBoundOwner(makeObjectInstance({ keys: [] }), character)).toBe(false)
  })

  it('이름이 keys의 다른 위치에만 있으면 false', () => {
    const instance = makeObjectInstance({ keys: ['테스토스', '테스토스', '남'] })
    expect(isBoundOwner(instance, character)).toBe(false)
  })
})
