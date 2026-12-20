import { describe, it, expect } from 'vitest'
import type { UpDmgHandlerDeps } from './handlers/upDmg.js'
import { assembleSelfBuffDeps } from './selfBuffDeps.js'

/**
 * 자기 강화 기술 deps 조립(D12) — 모든 필드를 잠력격발 deps에서 참조 그대로 고른다. 만료 정리 루틴은 같은
 * 참조여야 두 경로가 같은 만료를 따로 처리하지 않고, 굴림은 `upDmgRng`(= `mrand(1,100)`)를 공유한다.
 */

// 조립은 참조만 옮기므로 식별 가능한 표지 값으로 충분하다.
const upDmgDeps = {
  liveRegistry: { get: () => undefined, register: () => {} },
  combatRegistry: { get: () => undefined, register: () => {} },
  resolveRoom: () => undefined,
  now: () => 1,
  markCharacterDirty: () => {},
  upDmgRng: () => 50,
  upDmgExpiry: () => 'none',
  resolveCharacterName: () => '가람',
  resolveActorFlags: () => '',
  sendToRoom: () => {},
  logger: { error: () => {} },
} as unknown as UpDmgHandlerDeps

describe('assembleSelfBuffDeps', () => {
  it('굴림은 upDmgRng 참조다', () => {
    expect(assembleSelfBuffDeps(upDmgDeps).selfBuffRng).toBe(upDmgDeps.upDmgRng)
  })

  it.each([
    'liveRegistry',
    'combatRegistry',
    'resolveRoom',
    'now',
    'markCharacterDirty',
    'upDmgExpiry',
    'resolveCharacterName',
    'resolveActorFlags',
    'sendToRoom',
    'logger',
  ] as const)('%s는 upDmgDeps와 같은 참조다', (key) => {
    expect(assembleSelfBuffDeps(upDmgDeps)[key]).toBe(upDmgDeps[key])
  })

  it('잠력격발 전용 필드(upDmgRng)는 싣지 않는다', () => {
    expect(Object.keys(assembleSelfBuffDeps(upDmgDeps)).sort()).toEqual(
      [
        'combatRegistry',
        'liveRegistry',
        'logger',
        'markCharacterDirty',
        'now',
        'resolveActorFlags',
        'resolveCharacterName',
        'resolveRoom',
        'selfBuffRng',
        'sendToRoom',
        'upDmgExpiry',
      ].sort(),
    )
  })
})
