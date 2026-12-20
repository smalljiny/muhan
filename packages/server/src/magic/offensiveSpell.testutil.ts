import { REALM, ospellOf, type CreatureInstance, type OspellEntry, type RoomNode } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { DamageLedger } from '../combat/enmity.js'
import type { ResolveContext } from '../combat/resolveAttack.js'
import { seqRng } from '../combat/dice.testutil.js'
import { setFlag } from '../world/door.js'
import { MAGE, FIGHTER } from '../combat/constants.js'
import type { Caster } from './caster.js'
import { castContextOf, type CastContext, type SpellDelivery } from './castContext.js'
import type { SpellBlocked, SpellDamageOutcome } from './offensiveSpell.js'

/**
 * offensiveSpell 테스트 공용 픽스처 — test-only(`.testutil.ts`라 build·coverage에서 제외).
 * offensiveSpell.test.ts와 offensiveSpell.mageEnmity.test.ts가 함께 쓴다.
 */

export const ZERO16 = '0000000000000000'

export function makeCaster(over: Partial<Caster> = {}): Caster {
  return {
    mpCurrent: 100,
    level: 20,
    realm: [0, 0, 0, 0],
    class: MAGE,
    intBonus: 0,
    knows: () => true,
    ...over,
  }
}

// realm은 number로 받아 OspellEntry['realm'](Realm union)로 캐스트한다 — fixture 입력·상성 루프가
// plain number(realm 코드)를 넘기고, offensiveSpell은 realm을 REALM.* 숫자와 === 비교만 하므로 안전하다.
export function makeOsp(over: Partial<Record<keyof OspellEntry, number>> = {}): OspellEntry {
  // tier2 기본(2d5+7, bonusType 2) — 명시 오버라이드로 tier·realm 변경.
  return {
    spellNo: over.spellNo ?? 29,
    realm: (over.realm ?? REALM.WIND) as OspellEntry['realm'],
    mp: over.mp ?? 7,
    ndice: over.ndice ?? 2,
    sdice: over.sdice ?? 5,
    pdice: over.pdice ?? 7,
    bonusType: over.bonusType ?? 2,
  }
}

/** 카탈로그 osp를 조회한다 — 공격 주문이 아니면 throw(테스트가 실제 OSPELL_GRID 값을 쓰도록 강제). */
export function ospOrThrow(spellNo: number): OspellEntry {
  const osp = ospellOf(spellNo)
  if (osp === undefined) throw new Error(`offensive 주문이 아님: ${spellNo}`)
  return osp
}

export function makeCreatureTarget(over: Partial<CreatureInstance> = {}): CreatureInstance {
  return {
    instanceId: 'crt-1',
    templateId: null,
    name: '고블린',
    level: 3,
    hpmax: 30,
    hpcur: 30,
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
    spells: ZERO16.repeat(2),
    class: 0,
    intelligence: 0,
    piety: 0,
    flags: ZERO16,
    enemies: [],
    inventory: [],
    ...over,
  }
}

export function makePlayerTarget(over: Partial<PlayerCombatState> = {}): PlayerCombatState {
  return {
    characterId: 'char-1',
    hpCurrent: 30,
    mpCurrent: 0,
    level: 10,
    class: FIGHTER,
    effectiveStrength: 10,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 0,
    thaco: 10,
    dexterity: 12,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: '',
    alignment: 0,
    weapon: null,
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
    ...over,
  }
}

export function makeRoom(flags: number[] = [0, 0, 0, 0, 0, 0, 0, 0]): RoomNode {
  return {
    roomId: 50,
    name: '방',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags,
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

export type DeathCall = readonly [unknown, RoomNode, number]
export interface CtxHarness {
  readonly ctx: CastContext
  readonly ledger: DamageLedger
  readonly creatureDeaths: DeathCall[]
  readonly playerDeaths: DeathCall[]
}

/** makeCtx 옵션 — gated와 delivery는 상호배타다(둘 다 주면 컴파일 오류). */
export type MakeCtxOptions = { readonly room?: RoomNode } & (
  | { readonly gated?: boolean; readonly delivery?: never }
  | { readonly delivery: SpellDelivery; readonly gated?: never }
)

/**
 * 시전 컨텍스트 하네스. delivery를 주면 그 경로로, 없으면 `gated`로 고른다 — gated=true는 'cast',
 * 미지정·false는 아이템 경로 대표값 'scroll'(gated=false). gated는 castContextOf가 delivery에서 파생한다.
 */
export function makeCtx(rolls: readonly number[], opts: MakeCtxOptions = {}): CtxHarness {
  const ledger: DamageLedger = new Map<string, number>()
  const creatureDeaths: DeathCall[] = []
  const playerDeaths: DeathCall[] = []
  const delivery = opts.delivery ?? (opts.gated === true ? 'cast' : 'scroll')
  const base: ResolveContext = {
    rng: seqRng(rolls),
    room: opts.room ?? makeRoom(),
    now: 1000,
    fireCreatureDeath: (dead, r, n) => {
      creatureDeaths.push([dead, r, n])
    },
    firePlayerDeath: (dead, r, n) => {
      playerDeaths.push([dead, r, n])
    },
    ledger,
  }
  const ctx: CastContext = castContextOf(base, delivery)
  return { ctx, ledger, creatureDeaths, playerDeaths }
}

export function roomWith(bit: number): RoomNode {
  const flags = [0, 0, 0, 0, 0, 0, 0, 0]
  setFlag(flags, bit)
  return makeRoom(flags)
}

/**
 * offensiveSpell 반환값을 피해 결과로 좁힌다 — test-only.
 *
 * 반환 타입이 `SpellDamageOutcome | SpellBlocked`로 넓어졌으므로, 피해 필드(dmg·died·realmGrowth)를
 * 읽는 테스트는 이 헬퍼를 거친다. 차단 결과가 오면 즉시 실패시켜 의도치 않은 차단을 드러낸다.
 */
export function expectDamage(out: SpellDamageOutcome | SpellBlocked): SpellDamageOutcome {
  if ('blocked' in out) throw new Error(`피해 결과를 기대했으나 차단됨: ${out.blocked}`)
  return out
}
