import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Character } from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { flagsHex, roomFlags } from '../../world/roomFixtures.testutil.js'
import { PINVIS } from '../../world/hexFlags.js'
import { RNOKIL, RSUVIV } from '../../world/moveGates.js'
import { CARRY, NOW, tough } from './meleeSkillCreature.testutil.js'
import {
  CMD_ID,
  PLAYER_ID,
  PLAYER_NAME,
  expectExecuted,
  snapshot,
  expectUntouched,
  type Arranged,
} from './meleeSkill.testutil.js'
import {
  NOT_FOUND,
  SKILLS,
  attacker,
  expectPvpRejected,
  pvpArrange,
  resultOf,
  victimDoc,
} from './meleeSkill.pvp.testutil.js'

/**
 * 직업 전투 기술 사전 단계의 사람 대상(melee-attack-skills 스펙 §3.2·§3.3, D7·OQ8, Story 9).
 *
 * 사람 해석(몬스터 먼저 → 같은 방 사람), PvP 관문(`SKILL_PVP_RULES`), 대기와 PvP의 순서, 피해자 조회를 고정한다.
 * 매혹 거부·기습 매혹2 사람 갈래는 `meleeSkill.pvp.charm.test.ts`가 맡는다. 거부는 `error{rule_rejected, 원문}`
 * 하나이고 공격자(은신·투명·대기·등록 상태)와 피해자(라이브 엔트리·등록 전투상태)가 그대로다. 사전 단계는
 * `combatRegistry.register`를 부르지 않는다(OQ8). 원문 기대 문자열은 리터럴이며 행마다 원본 줄을 둔다.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 대상 해석 ──────────────────────────────────────────────────────────────

describe('사람 대상 해석 — 몬스터 먼저, 없으면 같은 방 사람', () => {
  it.each(SKILLS)('%s — 몬스터가 없으면 같은 방 사람을 지목해 사람 실행으로 넘긴다', (skill) => {
    const a = pvpArrange(skill)
    const events = a.send(skill, PLAYER_NAME)
    expectExecuted(events)
    expect(resultOf(events)).toMatchObject({
      target: { kind: 'player', characterId: PLAYER_ID, name: PLAYER_NAME },
    })
  })

  it.each(SKILLS)('%s — 같은 이름의 몬스터가 있으면 몬스터가 먼저다', (skill) => {
    const a = pvpArrange(skill, { creatures: [tough({ instanceId: '1:c9', name: PLAYER_NAME })] })
    expect(resultOf(a.send(skill, PLAYER_NAME))).toMatchObject({
      target: { kind: 'creature', instanceId: '1:c9' },
    })
  })

  it.each(SKILLS)('%s — 공격자에게 투명한 사람은 후보가 아니다(대상 없음)', (skill) => {
    const a = pvpArrange(skill, {
      resolveActorFlags: (id) => (id === PLAYER_ID ? flagsHex(PINVIS) : ''),
    })
    expectPvpRejected(a, skill, PLAYER_NAME, NOT_FOUND[skill])
  })

  it.each(SKILLS)(
    '%s — 자기 이름은 대상 없음(command7.c:378, command8.c:375·522·1192)',
    (skill) => {
      const a = pvpArrange(skill)
      const { character } = attacker(skill)
      expectPvpRejected(a, skill, character.name, NOT_FOUND[skill])
    },
  )

  it.each([
    { line: 'command7.c:378', skill: 'backstab' },
    { line: 'command8.c:375', skill: 'circle' },
    { line: 'command8.c:522', skill: 'bash' },
  ] as const)('$skill — 1바이트 사람 질의는 대상 없음($line)', ({ skill }) => {
    const a = pvpArrange(skill, { victim: victimDoc({ name: 'Bob' }) })
    expectPvpRejected(a, skill, 'B', NOT_FOUND[skill])
  })

  it('kick — 1바이트 사람 질의도 해석한다(길이 검사 없음, command8.c:1192)', () => {
    const a = pvpArrange('kick', { victim: victimDoc({ name: 'Bob' }) })
    expect(resultOf(a.send('kick', 'B'))).toMatchObject({
      target: { kind: 'player', characterId: PLAYER_ID, name: 'Bob' },
    })
  })
})

// ── PvP 관문 ───────────────────────────────────────────────────────────────

describe('PvP 관문 — SKILL_PVP_RULES(레벨 조건 없음, 대기 증분 없음)', () => {
  it.each([
    { line: 'command7.c:390', skill: 'backstab' },
    { line: 'command8.c:383', skill: 'circle' },
    { line: 'command8.c:536', skill: 'bash' },
    { line: 'command8.c:1201', skill: 'kick' },
  ] as const)('$skill — RNOKIL 방 → 안전지대 문구($line)', ({ skill }) => {
    const a = pvpArrange(skill, { roomFlags: roomFlags(RNOKIL) })
    expectPvpRejected(a, skill, PLAYER_NAME, '이 방에서는 싸울 수 없습니다.')
  })

  it.each([
    {
      line: 'command7.c:395',
      skill: 'backstab',
      message: '당신은 선해서 다른 사람을 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:389',
      skill: 'circle',
      message: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:542',
      skill: 'bash',
      message: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:1207',
      skill: 'kick',
      message: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
  ] as const)('$skill — 공격자 선함 → 공격자 문구($line)', ({ skill, message }) => {
    const a = pvpArrange(skill, { attackerOver: { chaos: false } })
    expectPvpRejected(a, skill, PLAYER_NAME, message)
  })

  it.each([
    {
      line: 'command7.c:395',
      skill: 'backstab',
      message: '당신은 선해서 다른 사람을 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:1207',
      skill: 'kick',
      message: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
  ] as const)(
    '$skill — 공격자 level 200도 선악을 검사한다(레벨 128 조건 없음, $line)',
    ({ skill, message }) => {
      const a = pvpArrange(skill, { attackerOver: { chaos: false, level: 200 } })
      expectPvpRejected(a, skill, PLAYER_NAME, message)
    },
  )

  it.each([
    { line: 'command7.c:399', skill: 'backstab' },
    { line: 'command8.c:393', skill: 'circle' },
    { line: 'command8.c:546', skill: 'bash' },
    { line: 'command8.c:1211', skill: 'kick' },
  ] as const)(
    '$skill — 피해자 선함 → "그 사용자는 선해서 보호받고 있습니다."($line)',
    ({ skill }) => {
      const a = pvpArrange(skill, { victim: victimDoc({ chaos: false }) })
      expectPvpRejected(a, skill, PLAYER_NAME, '그 사용자는 선해서 보호받고 있습니다.')
    },
  )

  it.each(SKILLS)('%s — RSUVIV(대련장) 방은 양쪽이 선해도 선악 검사를 생략한다', (skill) => {
    const a = pvpArrange(skill, {
      attackerOver: { chaos: false },
      victim: victimDoc({ chaos: false }),
      roomFlags: roomFlags(RSUVIV),
    })
    expectExecuted(a.send(skill, PLAYER_NAME))
  })

  it.each([
    {
      line: 'command7.c:403-406',
      skill: 'backstab',
      message: '당신은 선해서 다른 사람을 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:397-400',
      skill: 'circle',
      message: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:550-553',
      skill: 'bash',
      message: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:1215-1218',
      skill: 'kick',
      message: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
  ] as const)(
    '$skill — 양쪽 패거리원이어도 check_war 1이면 선악 검사를 한다(공격자 선함, $line)',
    ({ skill, message }) => {
      const a = pvpArrange(skill, {
        attackerOver: { chaos: false, family: { id: 1 } },
        victim: victimDoc({ family: { id: 2 } }),
      })
      expectPvpRejected(a, skill, PLAYER_NAME, message)
    },
  )

  it.each(SKILLS)('%s — 양쪽 패거리원이어도 피해자가 선하면 보호 문구다(check_war 1)', (skill) => {
    const a = pvpArrange(skill, {
      attackerOver: { family: { id: 1 } },
      victim: victimDoc({ chaos: false, family: { id: 2 } }),
    })
    expectPvpRejected(a, skill, PLAYER_NAME, '그 사용자는 선해서 보호받고 있습니다.')
  })

  /** 등록 피해자 전투상태를 `stale` 문서로 다시 조립해 둔다(라이브 문서와 PCHAOS가 어긋난 상태). */
  function staleVictimState(a: Arranged, stale: Character): void {
    a.h.combatRegistry.register(
      assemblePlayerCombatState(
        { character: stale, inventory: [] },
        composeCharacterFlags(stale, NOW),
      ),
    )
    vi.mocked(a.h.combatRegistry.register).mockClear()
  }

  it.each(SKILLS)(
    '%s — 피해자 PCHAOS는 라이브 문서 기준이다(등록 상태가 선해도 통과, OQ8)',
    (skill) => {
      const a = pvpArrange(skill)
      staleVictimState(a, victimDoc({ chaos: false }))
      const events = a.send(skill, PLAYER_NAME)
      expectExecuted(events)
    },
  )

  it.each(SKILLS)(
    '%s — 라이브 문서가 선하면 등록 상태가 PCHAOS여도 거부하고 register를 부르지 않는다',
    (skill) => {
      const a = pvpArrange(skill, { victim: victimDoc({ chaos: false }) })
      staleVictimState(a, victimDoc({ chaos: true }))
      expectPvpRejected(a, skill, PLAYER_NAME, '그 사용자는 선해서 보호받고 있습니다.')
    },
  )
})

// ── 순서·불변식 ────────────────────────────────────────────────────────────

describe('대기와 PvP의 순서, 피해자 조회', () => {
  it('circle — 대기 미도래 + RNOKIL → PvP 문구(대기는 PvP 뒤, command8.c:381-420)', () => {
    const a = pvpArrange('circle', {
      roomFlags: roomFlags(RNOKIL),
      carry: { ...CARRY, nextAttackAt: NOW + 3 },
    })
    expectPvpRejected(a, 'circle', PLAYER_NAME, '이 방에서는 싸울 수 없습니다.')
  })

  it('backstab — 대기 미도래 + RNOKIL → 대기 문구(대기가 대상 앞, command7.c:366-371)', () => {
    const a = pvpArrange('backstab', {
      roomFlags: roomFlags(RNOKIL),
      carry: { ...CARRY, nextAttackAt: NOW + 3 },
    })
    expectPvpRejected(a, 'backstab', PLAYER_NAME, '3초동안 기다리세요.')
  })

  it.each(SKILLS)('%s — 피해자 전투상태 미등록 → error{internal}, 부작용 없음', (skill) => {
    const a = pvpArrange(skill, { victimInCombat: false })
    const before = snapshot(a)
    const events = a.send(skill, PLAYER_NAME)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: CMD_ID })
    expectUntouched(a, before)
  })

  it.each(SKILLS)(
    '%s — 방 점유자이나 피해자 라이브 엔트리가 없으면 error{internal}, 부작용 없음',
    (skill) => {
      // 이름은 레지스트리와 독립된 정적 리졸버로 준다 — 라이브 조회만 비워 방 점유자·라이브 불일치를 만든다.
      const a = pvpArrange(skill, {
        resolveCharacterName: (id) => (id === PLAYER_ID ? PLAYER_NAME : undefined),
      })
      a.h.liveGet.mockImplementation((id) =>
        id === PLAYER_ID ? undefined : a.h.liveRegistry.list().find((e) => e.character._id === id),
      )
      const before = snapshot(a)
      const events = a.send(skill, PLAYER_NAME)
      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: CMD_ID })
      expectUntouched(a, before)
    },
  )
})
