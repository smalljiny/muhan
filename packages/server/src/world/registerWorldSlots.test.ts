import { describe, it, expect } from 'vitest'
import type { WorldTickSlot } from './worldClock.js'
import { registerWorldSlots, type WorldSlotSources } from './registerWorldSlots.js'

/**
 * 부팅 슬롯 등록 순서(#249 D19) — WorldClock은 등록 순으로 슬롯을 동기 호출하므로 순서가 곧 한 틱 안의 실행
 * 순서다. 잠력격발 만료는 creatureTick(몬스터 자동 반격) 앞, health-pulse(재생·DoT)는 그 뒤,
 * 싸움 상태 검사는 맨 뒤여야 한다.
 */

const slot = (name: string): WorldTickSlot => ({ name, intervalSec: 1, run: () => undefined })

function sources(): WorldSlotSources {
  return {
    gameTime: slot('gameTime'),
    upDmgExpiry: slot('upDmgExpiry'),
    runtime: [slot('creatureTick'), slot('randomSpawn')],
    healthPulse: slot('healthPulse'),
    playTime: slot('playTime'),
    combatState: slot('combatState'),
  }
}

function registeredNames(src: WorldSlotSources): string[] {
  const names: string[] = []
  registerWorldSlots({ register: (s) => names.push(s.name) }, src)
  return names
}

describe('registerWorldSlots', () => {
  it('gameTime → upDmgExpiry → runtime 슬롯(순서 유지) → healthPulse → playTime → combatState 순으로 등록한다', () => {
    expect(registeredNames(sources())).toEqual([
      'gameTime',
      'upDmgExpiry',
      'creatureTick',
      'randomSpawn',
      'healthPulse',
      'playTime',
      'combatState',
    ])
  })

  it('싸움 상태 검사는 runtime 슬롯과 healthPulse 뒤, 맨 끝이다', () => {
    const src = sources()
    const names = registeredNames(src)

    expect(names.at(-1)).toBe('combatState')
    for (const before of [...src.runtime, src.healthPulse]) {
      expect(names.indexOf(before.name)).toBeLessThan(names.indexOf('combatState'))
    }
  })

  it('upDmgExpiry < creatureTick < healthPulse 순서를 지킨다', () => {
    const names = registeredNames(sources())
    const at = (name: string): number => names.indexOf(name)

    expect(at('upDmgExpiry')).toBeGreaterThanOrEqual(0)
    expect(at('upDmgExpiry')).toBeLessThan(at('creatureTick'))
    expect(at('creatureTick')).toBeLessThan(at('healthPulse'))
  })

  it('출구 재설정 슬롯을 등록하지 않는다(입장 훅이 담당, room.c:20-50)', () => {
    expect(registeredNames(sources())).not.toContain('checkExits')
  })

  it('같은 슬롯 인스턴스를 그대로 등록한다(감싸지 않는다)', () => {
    const src = sources()
    const registered: WorldTickSlot[] = []

    registerWorldSlots({ register: (s) => registered.push(s) }, src)

    const { gameTime, upDmgExpiry, runtime, healthPulse, playTime, combatState } = src
    expect(registered).toEqual([
      gameTime,
      upDmgExpiry,
      ...runtime,
      healthPulse,
      playTime,
      combatState,
    ])
    expect(registered[1]).toBe(src.upDmgExpiry)
  })
})
