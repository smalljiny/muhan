import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CreatureInstance } from 'shared'
import type { MeleeSkill } from '../../combat/meleeSkill.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { MMALES, MUNKIL } from '../../world/hexFlags.js'
import { actor, run } from './attack.testutil.js'
import {
  ACTOR,
  CARRY,
  FIGHTER,
  NOW,
  barbarian,
  makeWeapon,
  thief,
  tough,
} from './meleeSkillCreature.testutil.js'
import {
  BLIND,
  CMD_ID,
  PLAYER_NAME,
  arrange,
  eligible,
  expectExecuted,
  expectRejected,
  rejected,
} from './meleeSkill.testutil.js'

/**
 * 직업 전투 기술 사전 단계 핸들러(melee-attack-skills 스펙 §1.1.1·§3.3, D3·D12, OQ8, Story 6).
 *
 * 각 거부 케이스는 앞 단계를 모두 통과하는 입력으로 쓴다(다층 guard 원칙). 거부는 `error{rule_rejected, 원문,
 * correlationId}` 하나이고 은신·투명·대기·적대·등록 전투상태가 바뀌지 않는다(사전 단계는 부작용 없음). 통과하면
 * 실행 모듈(`meleeSkillCreature.ts`)이 `skill:meleeResult`를 낸다 — 굴림은 하네스 기본 `maxRollRng`이다.
 *
 * 원문 기대 문자열은 리터럴이며 행마다 원본 줄(`iconv -f euc-kr -t utf-8`)을 둔다.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/** 기술별 대상 없음 원문(command7.c:379, command8.c:376·523·1193). */
const NOT_FOUND = {
  backstab: '그런건 여기 없어요.',
  circle: '그런것은 여기 없습니다.',
  bash: '그런 것은 여기 없습니다.',
  kick: '그런 것은 여기 없습니다.',
} as const satisfies Record<MeleeSkill, string>
const SKILLS = ['backstab', 'circle', 'bash', 'kick'] as const

// ── 기습 ───────────────────────────────────────────────────────────────────

describe('기습(backstab) 사전 단계 — command7.c:352-427', () => {
  it('클래스 거부가 실명보다 먼저다(실명 + 비자격 → 클래스 문구, command7.c:354)', () => {
    const a = arrange({
      character: makeCharacter({ _id: ACTOR, class: FIGHTER, statusEffects: BLIND }),
      inventory: [makeWeapon()],
    })
    expectRejected(a, 'backstab', '고블린', '도둑과 자객만 사용할 수 있는 기술입니다.')
  })

  it('실명이면 "누구를 기습하시려구요?"(command7.c:358)', () => {
    const a = arrange({ character: thief({ statusEffects: BLIND }), inventory: [makeWeapon()] })
    expectRejected(a, 'backstab', '고블린', '누구를 기습하시려구요?')
  })

  it.each([
    { line: 'command7.c:363', label: '무기 없음', inventory: [] },
    { line: 'command7.c:363', label: 'type 2(둔기)', inventory: [makeWeapon({ type: 2 })] },
  ])('$label → 무기 문구($line)', ({ inventory }) => {
    const a = arrange({ character: thief(), inventory })
    expectRejected(a, 'backstab', '고블린', '기습을 하시려면 도나 검종류의 무기가 필요합니다.')
  })

  it('type 0(베기) 무기는 무기 단계를 통과한다', () => {
    const a = arrange({ character: thief(), inventory: [makeWeapon({ type: 0 })] })
    expectExecuted(a.send('backstab', '고블린'))
  })

  it('대기 미도래는 대상 해석 앞이다 — 없는 대상이어도 대기 문구(command7.c:366-371)', () => {
    const a = arrange({
      character: thief(),
      inventory: [makeWeapon()],
      carry: { ...CARRY, nextAttackAt: NOW + 3 },
    })
    expectRejected(a, 'backstab', '없는놈', '3초동안 기다리세요.')
  })

  it('무기 단계가 대기보다 먼저다(무기 없음 + 대기 미도래 → 무기 문구, command7.c:361-371)', () => {
    const a = arrange({ character: thief(), carry: { ...CARRY, nextAttackAt: NOW + 3 } })
    expectRejected(a, 'backstab', '고블린', '기습을 하시려면 도나 검종류의 무기가 필요합니다.')
  })

  it('없는 대상 → "그런건 여기 없어요."(command7.c:379)', () => {
    const a = arrange({ character: thief(), inventory: [makeWeapon()] })
    expectRejected(a, 'backstab', '없는놈', '그런건 여기 없어요.')
  })

  it('몬스터가 이미 나를 적으로 가지면 "싸울 수 없습니다"(MMALES 대명사, command7.c:384)', () => {
    const male = arrange({
      character: thief(),
      inventory: [makeWeapon()],
      creatures: [tough({ enemies: [ACTOR], flags: flagsHex(MMALES) })],
    })
    expectRejected(male, 'backstab', '고블린', '당신은 그와 싸울 수 없습니다.')
    const female = arrange({
      character: thief(),
      inventory: [makeWeapon()],
      creatures: [tough({ enemies: [ACTOR] })],
    })
    expectRejected(female, 'backstab', '고블린', '당신은 그녀와 싸울 수 없습니다.')
  })

  it('MUNKIL → "해칠수 없습니다"이고 해제 앞이라 world:unveiled가 없다(command7.c:420)', () => {
    const a = arrange({
      character: thief(),
      inventory: [makeWeapon()],
      creatures: [tough({ flags: flagsHex(MUNKIL) })],
    })
    expectRejected(a, 'backstab', '고블린', '당신은 그녀를 해칠수 없습니다.')
  })

  it('매혹2 — 공격자 매혹 중 ∧ 몬스터 이름이 charmList에 있으면 거부(command7.c:425)', () => {
    const a = arrange({
      character: thief(),
      inventory: [makeWeapon()],
      carry: { ...CARRY, charmList: ['고블린'], charmedUntil: NOW + 5 },
    })
    expectRejected(
      a,
      'backstab',
      '고블린',
      '당신은  고블린를  너무 좋아해서   그렇게 할 용기가   나지 않는군요.',
    )
  })

  it.each([
    { label: '매혹 만료(charmedUntil < now)', charmedUntil: NOW - 1 },
    { label: '매혹 아님(charmedUntil 0)', charmedUntil: 0 },
  ])('매혹2 — $label이면 목록에 있어도 통과한다', ({ charmedUntil }) => {
    const a = arrange({
      character: thief(),
      inventory: [makeWeapon()],
      carry: { ...CARRY, charmList: ['고블린'], charmedUntil },
    })
    expectExecuted(a.send('backstab', '고블린'))
  })
})

// ── 교란 ───────────────────────────────────────────────────────────────────

describe('교란(circle) 사전 단계 — command8.c:361-420', () => {
  it('비자격 클래스 → 클래스 문구(command8.c:363)', () => {
    const a = arrange({ character: thief() })
    expectRejected(a, 'circle', '고블린', '권법가와 검사만 쓸수 있는 기술입니다.')
  })

  it('없는 대상 → "그런것은 여기 없습니다."(command8.c:376)', () => {
    const a = arrange({ character: barbarian() })
    expectRejected(a, 'circle', '없는놈', '그런것은 여기 없습니다.')
  })

  it('대기 미도래는 대상 해석 뒤다 — 없는 대상은 대상 문구, 있는 대상은 대기 문구(command8.c:414-420)', () => {
    const carry = { ...CARRY, nextAttackAt: NOW + 2.5 }
    const a = arrange({ character: barbarian(), carry })
    expectRejected(a, 'circle', '없는놈', '그런것은 여기 없습니다.')
    expectRejected(a, 'circle', '고블린', '3초동안 기다리세요.')
  })

  it('몬스터가 이미 적대여도 통과한다(전투 중 사용)', () => {
    const a = arrange({ character: barbarian(), creatures: [tough({ enemies: [ACTOR] })] })
    expectExecuted(a.send('circle', '고블린'))
  })

  it('실명이어도 사전 단계를 통과한다(실명 검사 없음)', () => {
    const a = arrange({ character: barbarian({ statusEffects: BLIND }) })
    expectExecuted(a.send('circle', '고블린'))
  })
})

// ── 맹공 ───────────────────────────────────────────────────────────────────

describe('맹공(bash) 사전 단계 — command8.c:499-573', () => {
  it('실명이 클래스보다 먼저다(실명 + 비자격 → "누굴 때립니까?", command8.c:500)', () => {
    const a = arrange({ character: thief({ statusEffects: BLIND }) })
    expectRejected(a, 'bash', '고블린', '누굴 때립니까?')
  })

  it('비자격 클래스 → 클래스 문구(command8.c:510)', () => {
    const a = arrange({ character: thief() })
    expectRejected(a, 'bash', '고블린', '권법가와 검사만 쓸수 있는 기술입니다.')
  })

  it('없는 대상 → "그런 것은 여기 없습니다."(command8.c:523)', () => {
    const a = arrange({ character: barbarian() })
    expectRejected(a, 'bash', '없는놈', '그런 것은 여기 없습니다.')
  })

  it('몬스터가 이미 적대 → "당신은 그와 싸우는 중입니다."(command8.c:530)', () => {
    const a = arrange({
      character: barbarian(),
      creatures: [tough({ enemies: [ACTOR], flags: flagsHex(MMALES) })],
    })
    expectRejected(a, 'bash', '고블린', '당신은 그와 싸우는 중입니다.')
  })

  it('대기 미도래는 대상 뒤다 — 없는 대상은 대상 문구, 있는 대상은 대기 문구(command8.c:567-573)', () => {
    const a = arrange({ character: barbarian(), carry: { ...CARRY, nextAttackAt: NOW + 1 } })
    expectRejected(a, 'bash', '없는놈', '그런 것은 여기 없습니다.')
    expectRejected(a, 'bash', '고블린', '1초만 기다리세요.')
  })

  it('MUNKIL은 사전 단계에서 보지 않는다(실행 단계 거부, 대기 소모)', () => {
    const a = arrange({ character: barbarian(), creatures: [tough({ flags: flagsHex(MUNKIL) })] })
    const events = a.send('bash', '고블린')
    expect(events.at(-1)).toEqual(rejected('당신은 그녀를 해칠 수 없습니다.')[0])
    expect(a.h.combatRegistry.get(ACTOR)?.nextAttackAt).toBe(NOW + 1)
  })
})

// ── 차기 ───────────────────────────────────────────────────────────────────

describe('차기(kick) 사전 단계 — command8.c:1169-1238', () => {
  it('실명 → "누굴 공격합니까?"(command8.c:1170)', () => {
    const a = arrange({ character: barbarian({ statusEffects: BLIND }) })
    expectRejected(a, 'kick', '고블린', '누굴 공격합니까?')
  })

  it('실명이 클래스보다 먼저다(실명 + 비자격(검사) → "누굴 공격합니까?", command8.c:1169-1177)', () => {
    const a = arrange({
      character: makeCharacter({ _id: ACTOR, class: FIGHTER, statusEffects: BLIND }),
    })
    expectRejected(a, 'kick', '고블린', '누굴 공격합니까?')
  })

  it('검사는 "권법가만 쓸수 있는 기술입니다."(command8.c:1175)', () => {
    const a = arrange({ character: makeCharacter({ _id: ACTOR, class: FIGHTER }) })
    expectRejected(a, 'kick', '고블린', '권법가만 쓸수 있는 기술입니다.')
  })

  it('없는 대상 → "그런 것은 여기 없습니다."(command8.c:1193)', () => {
    const a = arrange({ character: barbarian() })
    expectRejected(a, 'kick', '없는놈', '그런 것은 여기 없습니다.')
  })

  it('대기 슬롯은 nextKickAt이다 — nextAttackAt 미도래여도 통과(command8.c:1232)', () => {
    const a = arrange({ character: barbarian(), carry: { ...CARRY, nextAttackAt: NOW + 5 } })
    expectExecuted(a.send('kick', '고블린'))
  })

  it('nextKickAt 미도래면 거부, 없는 대상은 대상 문구가 먼저다(command8.c:1232-1238)', () => {
    const a = arrange({ character: barbarian(), carry: { ...CARRY, nextKickAt: NOW + 2 } })
    expectRejected(a, 'kick', '없는놈', '그런 것은 여기 없습니다.')
    expectRejected(a, 'kick', '고블린', '2초동안 기다리세요.')
  })

  it('이미 적대 중인 몬스터도 통과한다("이미 싸우는 중" 검사 없음)', () => {
    const a = arrange({ character: barbarian(), creatures: [tough({ enemies: [ACTOR] })] })
    expectExecuted(a.send('kick', '고블린'))
  })
})

// ── 대상 해석 공통 ────────────────────────────────────────────────────────

describe('대상 해석 — 몬스터 해석에는 질의 길이 검사가 없다(find_crt)', () => {
  const ant = (): CreatureInstance => tough({ instanceId: '1:c1', name: 'ant' })

  it.each(SKILLS)('%s — 한 바이트 질의 a가 몬스터를 해석한다', (skill) => {
    const { character, inventory } = eligible(skill)
    const a = arrange({ character, inventory, creatures: [ant()] })
    const events = a.send(skill, 'a')
    expectExecuted(events)
    expect(events.find((e) => e.type === 'skill:meleeResult')).toMatchObject({
      target: { kind: 'creature', instanceId: '1:c1', name: 'ant' },
    })
  })

  // 2바이트 검사는 사람 해석(Story 9)에만 붙는다 — 2a에서 짧은 질의는 몬스터와 안 맞으면 대상 없음이다.
  it.each(SKILLS)('%s — 몬스터와 안 맞는 짧은 질의 → 대상 없음', (skill) => {
    const { character, inventory } = eligible(skill)
    const a = arrange({ character, inventory })
    expectRejected(a, skill, 'z', NOT_FOUND[skill])
  })

  it.each(SKILLS)('%s — 자기 이름은 대상 없음', (skill) => {
    const { character, inventory } = eligible(skill)
    const a = arrange({ character, inventory })
    expectRejected(a, skill, character.name, NOT_FOUND[skill])
  })

  it('서수가 몬스터 수를 넘으면 대상 없음', () => {
    const a = arrange({ character: barbarian() })
    expectRejected(a, 'kick', '고블린', NOT_FOUND.kick, 2)
  })

  // 2a 상태(스펙 §1.3) — 사람 해석은 Story 9가 연다. Story 9가 이 `it` 하나를 지운다.
  it('2a: 같은 방 사람 이름은 기술별 대상 없음 문구다', () => {
    for (const skill of SKILLS) {
      const { character, inventory } = eligible(skill)
      const a = arrange({ character, inventory })
      expectRejected(a, skill, PLAYER_NAME, NOT_FOUND[skill])
    }
  })
})

// ── 공통 전처리 ──────────────────────────────────────────────────────────

describe('공통 전처리', () => {
  it('라이브 미등록 actor → error{internal}', () => {
    const a = arrange({ character: barbarian() })
    const events = run(
      a.handler,
      { type: 'skill:melee', skill: 'kick', target: '고블린', id: CMD_ID },
      { accountId: 'acc-x', characterId: 'ghost' },
    )
    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: CMD_ID }),
    ])
  })

  it('방 미해석 → error{internal}', () => {
    const a = arrange({ character: barbarian(), roomless: true })
    expect(a.send('kick', '고블린')).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: CMD_ID }),
    ])
  })

  it('다른 type → undefined', () => {
    const a = arrange({ character: barbarian() })
    expect(a.handler({ type: 'combat:attack', target: '고블린' }, actor)).toBeUndefined()
  })

  it('미등록 전투상태(첫 사용)는 대기 게이트가 없다', () => {
    const a = arrange({ character: barbarian(), carry: null })
    expect(a.h.combatRegistry.get(ACTOR)).toBeUndefined()
    expectExecuted(a.send('kick', '고블린'))
    expect(a.h.combatRegistry.get(ACTOR)).toBeDefined()
  })

  it('now()와 flags 합성은 사전 단계에서 1회다', async () => {
    const { composeCharacterFlags } = await import('../../character/flags.js')
    const a = arrange({ character: barbarian(), carry: { ...CARRY, nextKickAt: NOW + 2 } })
    a.send('kick', '고블린')
    expect(a.h.nowFn).toHaveBeenCalledTimes(1)
    expect(vi.mocked(composeCharacterFlags)).toHaveBeenCalledTimes(1)
  })
})
