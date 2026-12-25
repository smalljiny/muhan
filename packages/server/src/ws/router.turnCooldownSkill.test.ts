import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import { setup } from './handlers/attack.testutil.js'

/**
 * 라우터 등록 — 직업 대기 공유 기술 묶음(`deps.turnCooldownSkill`, 근접 공격 deps 그대로 D13)이 주입되면
 * `skill:turnCooldown`이 핸들러로 디스패치된다(turn-cooldown-skills Story 6). deps 없이 만든 레지스트리에서는
 * 미등록(unknown_type)이다. 핸들러 동작은 `handlers/turnCooldownSkill*.test.ts`가 고정한다.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const ghost: ActorContext = { accountId: 'acct-x', characterId: 'ghost' }

describe('createCommandRegistry — skill:turnCooldown', () => {
  it.each(['magic_stop', 'poison_mon', 'turn', 'absorb'] as const)(
    'turnCooldownSkill deps가 있으면 skill:turnCooldown(%s)을 디스패치한다',
    (skill) => {
      const registry = createCommandRegistry(channelPort, { turnCooldownSkill: setup().deps })

      const result = dispatch(
        registry,
        { type: 'skill:turnCooldown', skill, target: '해골', id: 't1' },
        ghost,
        permission,
      )

      // 라이브 미등록 캐릭터라 핸들러가 internal로 답한다 — 라우터 거부(unknown_type)가 아니다.
      expect(result.outcome).toBe('handled')
      expect(result.events).toEqual([
        expect.objectContaining({ type: 'error', code: 'internal', correlationId: 't1' }),
      ])
    },
  )

  it('deps가 없으면 skill:turnCooldown은 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'skill:turnCooldown', skill: 'turn', target: '해골', id: 't1' },
      ghost,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'unknown_type' }),
    ])
  })

  it('근접 기술 deps만 있으면 skill:turnCooldown은 unknown_type이다(등록 키 분리)', () => {
    const result = dispatch(
      createCommandRegistry(channelPort, { meleeSkill: setup().deps }),
      { type: 'skill:turnCooldown', skill: 'absorb', target: '해골' },
      ghost,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'unknown_type' }),
    ])
  })

  it('알 수 없는 기술 키는 bad_payload이고 상관 키를 반향한다', () => {
    const registry = createCommandRegistry(channelPort, { turnCooldownSkill: setup().deps })

    const result = dispatch(
      registry,
      { type: 'skill:turnCooldown', skill: 'bash', target: '해골', id: 'x' },
      ghost,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'bad_payload', correlationId: 'x' }),
    ])
  })
})
