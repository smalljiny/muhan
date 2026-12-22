import { expect, vi } from 'vitest'
import {
  SPELL_CATALOG,
  talkObservedEventSchema,
  talkRepliedEventSchema,
  type Character,
  type CreatureInstance,
  type RoomNode,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import type { CombatRng } from '../../combat/dice.js'
import { minRollRng } from '../../combat/dice.testutil.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_SET, MDINVI } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { flagsHex, makeCreature, makeRoom } from '../../world/roomFixtures.testutil.js'
import { NOW, receivedBy, setup } from './attack.testutil.js'
import { makeSpellWorld } from './spellWorld.testutil.js'
import {
  executeTalkCast,
  type TalkCastDeps,
  type TalkCastOutcome,
  type TalkCastScene,
} from './talkCast.js'

/**
 * 대화 주문 실행기 테스트 공용 하네스 — attack 하네스(실 레지스트리·사망 seam·송신기)에 몬스터 시전자와 대화한
 * 플레이어를 놓는다. `vi.mock('../../character/flags.js')`는 각 테스트 파일이 선언한다(attack 하네스 요구).
 *
 * 몬스터는 이름으로 준 주문의 비트만 `spells`에 세운다 — 항상 참인 `knows`를 쓰면 다른 주문 번호를 묻는 회귀를
 * 놓친다.
 */

export const PLAYER_ID = 'char-1'
export const OBSERVER_ID = 'char-2'
export const MONSTER_NAME = '아미타불'
export const REVIVE_ROOM_ID = 1008
/** 축지법 도착 방 번호. */
export const DESTINATION_ID = 700
export const MONSTER_MP = 100
export const PLAYER_HP = 60

/** 아무 출력도 없는 결과. */
export const NO_OUTPUT: TalkCastOutcome = { trailing: [] }
/** 사과만 하는 결과. */
export const APOLOGY: TalkCastOutcome = { actor: { kind: 'castApology' }, trailing: [] }

/** 주문 이름 → 번호. 카탈로그에 없으면 픽스처 오류다. */
export function spellNoOf(name: string): number {
  const entry = SPELL_CATALOG.find(({ koreanName }) => koreanName === name)
  if (entry === undefined) throw new Error(`카탈로그에 없는 주문: ${name}`)
  return entry.spellNo
}

/** 습득 비트 hex(32자) — 준 이름의 주문만 세운다. */
export function spellBits(...names: readonly string[]): string {
  return names.reduce((hex, name) => F_SET(hex, spellNoOf(name)), '0'.repeat(32))
}

/** 몬스터 시전자 — class 0·레벨 25·감지(MDINVI). `known`의 주문만 습득한다. */
export function monster(
  known: readonly string[],
  overrides: Partial<CreatureInstance> = {},
): CreatureInstance {
  return makeCreature('mon-1', MONSTER_NAME, {
    level: 25,
    mpmax: MONSTER_MP,
    mpcur: MONSTER_MP,
    intelligence: 15,
    piety: 18,
    spells: spellBits(...known),
    flags: flagsHex(MDINVI),
    ...overrides,
  })
}

/** 대화한 플레이어. */
export function player(overrides: Partial<Character> = {}): Character {
  return makeCharacter({ _id: PLAYER_ID, name: '무한도사', hpCurrent: PLAYER_HP, ...overrides })
}

export interface TalkCastSetupOptions {
  readonly creature: CreatureInstance
  readonly character?: Character
  /** 기본은 최소 굴림(spell_fail 통과·주사위 최소). */
  readonly rng?: CombatRng
  /** false면 플레이어 전투상태를 등록하지 않는다. */
  readonly inCombatRegistry?: boolean
  /** 축지법 후보 방. 기본은 도착 방 하나다. */
  readonly rooms?: readonly RoomNode[]
}

/** 한 번의 시전 결과와 관측 지점. */
export function setupTalkCast(options: TalkCastSetupOptions) {
  const { creature } = options
  const character = options.character ?? player()
  const rng = vi.fn<CombatRng>(options.rng ?? minRollRng)
  const base = setup({
    character,
    others: [makeCharacter({ _id: OBSERVER_ID, name: '구경꾼' })],
    creatures: [creature],
    rng,
    reviveRoom: makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' }),
  })
  if (options.inCombatRegistry !== false) {
    const flags = composeCharacterFlags(character, NOW)
    base.combatRegistry.register(assemblePlayerCombatState({ character, inventory: [] }, flags))
  }
  const firePlayerDeath = vi.fn<TalkCastDeps['firePlayerDeath']>(base.deps.firePlayerDeath)
  const rooms = options.rooms ?? [makeRoom({ roomId: DESTINATION_ID, name: '도착방' })]
  const spellWorld = makeSpellWorld(rooms)
  const deps: TalkCastDeps = { ...base.deps, firePlayerDeath, spellWorld }

  const liveOf = (): LiveCharacter => {
    const live = base.liveRegistry.get(PLAYER_ID)
    if (live === undefined) throw new Error('플레이어 라이브 엔트리 없음')
    return live
  }
  const stateOf = (): PlayerCombatState => {
    const state = base.combatRegistry.get(PLAYER_ID)
    if (state === undefined) throw new Error('플레이어 전투상태 없음')
    return state
  }
  const cast = (spellName: string, overrides: Partial<TalkCastDeps> = {}): TalkCastOutcome => {
    const live = liveOf()
    const flags = composeCharacterFlags(live.character, NOW)
    const scene: TalkCastScene = {
      actorId: PLAYER_ID,
      live,
      room: base.room,
      creature,
      flags,
      now: NOW,
    }
    return expectValidActions(executeTalkCast({ ...deps, ...overrides }, scene, spellName))
  }
  return {
    ...base,
    deps,
    creature,
    rng,
    firePlayerDeath,
    spellWorld,
    rooms,
    cast,
    liveOf,
    characterOf: (): Character => liveOf().character,
    stateOf,
    /** 플레이어가 직접 받은 이벤트 종류. */
    sentTypes: (): string[] => receivedBy(base.sendToCharacter, PLAYER_ID).map(({ type }) => type),
  }
}

/** action이 와이어 스키마를 통과하는지 확인한다 — strict라 관찰자 결과에 수치가 새면 실패한다. */
function expectValidActions(outcome: TalkCastOutcome): TalkCastOutcome {
  const { actor, seen } = outcome
  const base = { creatureName: MONSTER_NAME, reply: { kind: 'said', text: '응답' } }
  if (actor !== undefined) {
    const event = { type: 'talk:replied', ...base, action: actor }
    expect(talkRepliedEventSchema.safeParse(event).error).toBeUndefined()
  }
  if (seen !== undefined) {
    const from = { characterId: PLAYER_ID, name: '무한도사' }
    const event = { type: 'talk:observed', actor: from, ...base, keyword: '치료', action: seen }
    expect(talkObservedEventSchema.safeParse(event).error).toBeUndefined()
  }
  return outcome
}
