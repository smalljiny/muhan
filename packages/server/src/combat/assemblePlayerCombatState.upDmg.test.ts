import { describe, it, expect } from 'vitest'
import { bonusOf, class_stats, type CreatureInstance, type RoomNode } from 'shared'
import { assemblePlayerCombatState } from './assemblePlayerCombatState.js'
import { resolveAttack, type ResolveContext } from './resolveAttack.js'
import { toCombatant } from './combatant.js'
import { seqRng } from './dice.testutil.js'
import { composeCharacterFlags } from '../character/flags.js'
import { makeCharacter, SEED_STRENGTH } from '../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'

/**
 * 잠력격발 다중공격 통합 — 영속 `upDmg` → `composeCharacterFlags`(PUPDMG) → `assemblePlayerCombatState`
 * → `resolveAttack`의 `multiAttackCount`까지 이어진 경로를 고정한다(#249, 스펙 §3.3·D16).
 *
 * `multiAttackCount`는 수정하지 않는다 — 이 테스트는 PUPDMG 입력만 생겨도 기존 판정이 다중공격을
 * 낸다는 사실을 증명한다. 초인(class 10) level ≤ 86이면 첫 분기 `trunc((level-97)/10) + rng(0,3) > 2`가
 * 성립할 수 없으므로 두 번째 분기 `rng(1,4) === 1`만으로 2타가 된다.
 *
 * 난수열은 경우별로 구성한다: 활성이면 count 굴림 2개(rng(0,3)·rng(1,4))가 타격 앞에 소비되고, 비활성이면
 * count 굴림 없이 곧바로 타격 굴림이 나온다. seqRng는 초과 호출에 throw하므로 굴림 개수도 계약이 된다.
 */

const NOW = 1000
const CARETAKER_CLASS = 10
const LEVEL = 80
const SELF = class_stats[CARETAKER_CLASS]!

/** 맨손 초인 1타 굴림 — 명중 d30=30, 자기 주사위 ndice개 모두 1, 크리 d100=100(미크리). 불발·내구도 굴림 없음. */
const STRIKE_ROLLS: readonly number[] = [30, ...new Array<number>(SELF.ndice).fill(1), 100]

/** 1타 피해 — pdice(+5 잠력격발) + 주사위 합 + 힘 보정 + trunc((level+3)/4). */
function strikeDamage(diceBonus: number): number {
  return SELF.pdice + diceBonus + SELF.ndice + bonusOf(SEED_STRENGTH) + Math.trunc((LEVEL + 3) / 4)
}

function makeCreature(): CreatureInstance {
  return {
    instanceId: 'crt-1',
    templateId: null,
    name: '허수아비',
    level: 3,
    hpmax: 10_000,
    hpcur: 10_000,
    mpmax: 0,
    mpcur: 0,
    dexterity: 12,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 10,
    ndice: 1,
    sdice: 6,
    pdice: 0,
    realm: [0, 0, 0, 0],
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 0,
    piety: 0,
    flags: '',
    enemies: [],
    inventory: [],
  }
}

function makeRoom(): RoomNode {
  return {
    roomId: 50,
    name: '방',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

function makeCtx(values: readonly number[]): ResolveContext {
  return {
    rng: seqRng(values),
    room: makeRoom(),
    now: NOW,
    fireCreatureDeath: () => {},
    firePlayerDeath: () => {},
    ledger: new Map<string, number>(),
  }
}

/** 영속 캐릭터 → 합성 flags → 전투상태 조립 → 1라운드 공격(연결 계층과 같은 순서). */
function attackRound(live: LiveCharacter, rolls: readonly number[]) {
  const flags = composeCharacterFlags(live.character, NOW)
  const state = assemblePlayerCombatState(live, flags)
  return resolveAttack(toCombatant(state), toCombatant(makeCreature()), makeCtx(rolls))
}

describe('잠력격발 다중공격 — upDmg 활성 여부만으로 갈린다(#249)', () => {
  it('활성 upDmg: rng(1,4)=1이면 2타, 각 타격에 맨손 주사위 +5', () => {
    const character = makeCharacter({
      class: CARETAKER_CLASS,
      level: LEVEL,
      upDmg: { until: NOW + 120, readyAt: NOW + 1200 },
    })
    // count 굴림: rng(0,3)=3(첫 분기 불성립 — level ≤ 86), rng(1,4)=1 → count 2.
    const out = attackRound({ character, inventory: [] }, [3, 1, ...STRIKE_ROLLS, ...STRIKE_ROLLS])

    expect(out.messageInputs.attacks).toHaveLength(2)
    expect(out.damage).toBe(strikeDamage(5) * 2)
  })

  it('upDmg 없음: count 굴림을 소비하지 않고 1타, 주사위 보너스 없음', () => {
    const character = makeCharacter({ class: CARETAKER_CLASS, level: LEVEL })
    const out = attackRound({ character, inventory: [] }, STRIKE_ROLLS)

    expect(out.messageInputs.attacks).toHaveLength(1)
    expect(out.damage).toBe(strikeDamage(0))
  })
})
