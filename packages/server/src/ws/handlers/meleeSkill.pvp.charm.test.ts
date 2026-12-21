import { describe, it, vi, beforeEach } from 'vitest'
import { ACTOR, CARRY, NOW } from './meleeSkillCreature.testutil.js'
import { PLAYER_ID, PLAYER_NAME, expectExecuted, type Arranged } from './meleeSkill.testutil.js'
import { expectPvpRejected, pvpArrange, victimState } from './meleeSkill.pvp.testutil.js'

/**
 * 직업 전투 기술 사전 단계의 사람 대상 매혹 거부(melee-attack-skills 스펙 §1.1.3, D8·OQ2, Story 9).
 *
 * 기습은 공격자 매혹 상태(command7.c:412), 교란·맹공·차기는 피해자 매혹 상태(command8.c:407·560·1225, as-shipped)를
 * 본다. 기습 매혹2 사람 갈래(command7.c:424)도 여기서 고정한다. 거부는 공격자·피해자 모두 부작용이 없고 매혹 목록을
 * 지우지 않는다(`expectPvpRejected`가 피해자 등록 전투상태 깊은 사본을 비교한다).
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 매혹(D8·OQ2) ───────────────────────────────────────────────────────────

describe('플레이어 매혹 거부 — 기습은 공격자, 교란·맹공·차기는 피해자 매혹 상태(OQ2 as-shipped)', () => {
  /** 공격자 매혹 중(`charmedUntil >= now`). */
  const attackerCharmed = { carry: { ...CARRY, charmedUntil: NOW } }
  /** 피해자 매혹 목록에 공격자를 넣고 `charmedUntil`을 정한다(등록 상태 필드 재대입 — 하네스 준비). */
  function victimCharm(a: Arranged, charmedUntil: number): void {
    const state = victimState(a)
    state.charmedPlayers = [ACTOR]
    state.charmedUntil = charmedUntil
  }

  it('backstab — 공격자 매혹 중 ∧ 피해자 목록에 공격자 → 아낌 문구(command7.c:414)', () => {
    const a = pvpArrange('backstab', attackerCharmed)
    victimCharm(a, 0)
    expectPvpRejected(
      a,
      'backstab',
      PLAYER_NAME,
      '당신은 철수을(를) 아끼기 때문에 그를 해칠 수 없습니다.',
    )
  })

  it('backstab — 피해자만 매혹 중이면 통과한다(반대 쪽)', () => {
    const a = pvpArrange('backstab')
    victimCharm(a, NOW + 10)
    expectExecuted(a.send('backstab', PLAYER_NAME))
  })

  it.each([
    {
      line: 'command8.c:408',
      skill: 'circle',
      message: '당신은 철수를 너무 좋아해서 그렇게 할 수 없습니다.',
    },
    {
      line: 'command8.c:561',
      skill: 'bash',
      message: '당신은 철수을(를) 너무 좋아해 그렇게 할 수 없습니다.',
    },
    {
      line: 'command8.c:1226',
      skill: 'kick',
      message: '당신은 철수을(를) 너무 좋아해 그렇게 할 수 없습니다.',
    },
  ] as const)(
    '$skill — 피해자 매혹 중 ∧ 피해자 목록에 공격자 → 기술 문구($line)',
    ({ skill, message }) => {
      const a = pvpArrange(skill)
      victimCharm(a, NOW)
      expectPvpRejected(a, skill, PLAYER_NAME, message)
    },
  )

  it.each(['circle', 'bash', 'kick'] as const)(
    '%s — 공격자만 매혹 중이면 통과한다(반대 쪽)',
    (skill) => {
      const a = pvpArrange(skill, attackerCharmed)
      victimCharm(a, 0)
      expectExecuted(a.send(skill, PLAYER_NAME))
    },
  )

  it('backstab 매혹2 사람 갈래 — 공격자 매혹 중 ∧ 공격자 목록에 피해자 → 원문 공백 그대로(command7.c:425)', () => {
    const a = pvpArrange('backstab', {
      carry: { ...CARRY, charmedUntil: NOW + 5, charmedPlayers: [PLAYER_ID] },
    })
    expectPvpRejected(
      a,
      'backstab',
      PLAYER_NAME,
      '당신은  철수를  너무 좋아해서   그렇게 할 용기가   나지 않는군요.',
    )
  })

  it('backstab 매혹2 — 공격자 매혹이 끝났으면 목록에 피해자가 있어도 통과한다', () => {
    const a = pvpArrange('backstab', {
      carry: { ...CARRY, charmedUntil: NOW - 1, charmedPlayers: [PLAYER_ID] },
    })
    expectExecuted(a.send('backstab', PLAYER_NAME))
  })
})
