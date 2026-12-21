import { vi, type Mock } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { createScriptedMrand } from '../../world/scriptedMrand.testutil.js'
import { composeCharacterFlags } from '../../character/flags.js'
import type { MeleeSkill } from '../../combat/meleeSkill.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { normalizeHandlerEvents } from '../router.js'
import { actor, setup, type AttackHarness } from './attack.testutil.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import { ACTOR, CARRY, NOW, OBSERVER, makeWeapon } from './meleeSkillCreature.testutil.js'
import { executePlayerMeleeSkill, type PreparedPlayerMeleeSkill } from './meleeSkillPlayer.js'

/**
 * 직업 전투 기술 사람 대상 실행 모듈 테스트 공용 하네스(`meleeSkillPlayer.test.ts`·`meleeSkillPlayer.death.test.ts`).
 * 근접 공격 하네스(`attack.testutil.ts` `setup`)의 실 레지스트리·사망 seam·투명 해제 위에 사전 단계 통과 준비값을
 * 지어 실행 모듈을 직접 부른다. 공격자·관찰자 픽스처는 몬스터 대상 하네스(`meleeSkillCreature.testutil.ts`)를
 * 재사용한다. `setup`이 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 각 테스트 파일이
 * `character/flags.js`를 spy로 감싼다.
 */

export const VICTIM = 'char-v'
const REVIVE_ROOM_ID = 1008

export function victimDoc(over: Partial<Character> = {}): Character {
  return makeCharacter({ _id: VICTIM, name: '홍길동', accountId: 'acc-v', hpCurrent: 40, ...over })
}

export interface Run {
  readonly h: AttackHarness
  readonly deps: AttackHandlerDeps
  readonly calls: ReadonlyArray<readonly [number, number]>
  readonly firePvpDeath: Mock<AttackHandlerDeps['firePvpDeath']>
  readonly exec: (over?: { readonly live?: LiveCharacter }) => readonly ServerEvent[] | undefined
}

export function arrange(
  skill: MeleeSkill,
  opts: {
    readonly character: Character
    readonly victim?: Character
    readonly rolls?: readonly number[]
    readonly victimInCombat?: boolean
    readonly resolveActorFlags?: (id: string) => string
    readonly withWeapon?: boolean
  },
): Run {
  const scripted = createScriptedMrand(opts.rolls ?? [])
  const victim = opts.victim ?? victimDoc()
  const h = setup({
    character: opts.character,
    inventory: opts.withWeapon === true ? [makeWeapon()] : [],
    others: [victim, makeCharacter({ _id: OBSERVER, name: '구경꾼', accountId: 'acc-o' })],
    othersInCombat: opts.victimInCombat ?? true,
    carry: CARRY,
    rng: scripted.rng,
    invisibilityRelease: true,
    reviveRoom: makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' }),
    ...(opts.resolveActorFlags === undefined ? {} : { resolveActorFlags: opts.resolveActorFlags }),
  })
  const firePvpDeath = vi.fn(h.deps.firePvpDeath)
  const deps: AttackHandlerDeps = { ...h.deps, firePvpDeath }
  const exec: Run['exec'] = (over = {}) => {
    const live = over.live ?? h.liveRegistry.get(ACTOR)
    const victimLive = h.liveRegistry.get(VICTIM)
    if (live === undefined || victimLive === undefined) throw new Error('하네스: 미등록')
    const prepared: PreparedPlayerMeleeSkill = {
      actor,
      command: { type: 'skill:melee', skill, target: '홍길동', id: 'cmd-1' },
      now: NOW,
      room: h.room,
      live,
      flags: composeCharacterFlags(live.character, NOW),
      registered: h.combatRegistry.get(ACTOR),
      victimId: VICTIM,
      victim: victimLive,
    }
    const result = executePlayerMeleeSkill(deps, prepared)
    return result === undefined ? undefined : normalizeHandlerEvents(result)
  }
  return {
    h,
    deps,
    get calls() {
      return scripted.consumed().map(([min, max]) => [min, max] as const)
    },
    firePvpDeath,
    exec,
  }
}
