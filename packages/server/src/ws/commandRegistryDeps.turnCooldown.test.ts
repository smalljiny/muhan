import { describe, it, expect } from 'vitest'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'

/**
 * 명령 레지스트리 deps 조립 — 직업 대기 공유 기술(`skill:turnCooldown`)은 근접 공격 deps 묶음을 그대로 쓴다
 * (turn-cooldown-skills Story 6, D13). 플러그인·사망 seam 조립·라이브 월드 배선은 바꾸지 않으므로 같은 참조여야
 * 공유 사망 seam·전투 레지스트리·굴림이 근접 공격과 한 묶음으로 움직인다.
 */

// 핸들러 deps는 조립 함수가 참조만 옮기므로 식별 가능한 표지 객체로 충분하다
// (`commandRegistryDeps.test.ts`의 표지 묶음과 같은 모양 — 조립 함수가 읽는 필드만 둔다).
const wiring = {
  liveWorldBinding: { resolveCharacterName: () => '묶음이름' },
  moveDeps: {
    tag: 'move',
    tryMoveDeps: { tag: 'tryMove', resolveRoom: () => undefined, currentHour: () => 13 },
  },
  trainDeps: { tag: 'train' },
  studyDeps: { tag: 'study' },
  attackDeps: { tag: 'attack' },
  castDeps: {
    tag: 'cast',
    liveRegistry: { tag: 'live' },
    resolveRoomCreature: () => undefined,
    resolveActorFlags: () => '',
  },
  getDeps: { tag: 'get' },
  itemDeps: {
    tag: 'item',
    markObjectDirty: () => {},
    markObjectDeleted: () => {},
    markCharacterDirty: () => {},
    markCharacterDirtyRelocating: () => {},
    newObjectId: () => 'new-id',
  },
  inventoryDeps: { tag: 'inventory' },
  fleeDeps: { tag: 'flee' },
  hideDeps: { tag: 'hide' },
  upDmgDeps: { tag: 'upDmg' },
  optionsDeps: { tag: 'options' },
  releaseStealth: () => undefined,
  readCooldowns: { tag: 'readCooldowns' },
  pickCooldowns: { tag: 'pickCooldowns' },
  resolveRoomById: () => undefined,
  objectTemplates: new Map(),
} as unknown as CommandDepsWiring

describe('buildGameCommandDeps — turnCooldownSkill', () => {
  it('대기 공유 기술 deps는 근접 공격 deps와 같은 객체다(D13)', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.turnCooldownSkill).toBe(wiring.attackDeps)
    // 근접 기술 묶음과도 같은 참조다 — 두 기술 줄이 한 deps를 공유한다.
    expect(deps?.turnCooldownSkill).toBe(deps?.meleeSkill)
  })

  it('묶음이 없으면 조립 결과가 없다(대기 공유 기술 미등록)', () => {
    expect(buildGameCommandDeps(undefined, undefined)?.turnCooldownSkill).toBeUndefined()
  })
})
