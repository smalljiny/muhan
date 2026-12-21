import { matchTarget, type CreatureInstance, type ItemInstance } from 'shared'
import type { FlagTransition } from '../items/flagTransitions.js'
import { isPersonalBound, MALE } from '../items/flags.js'
import { hasFlag } from './door.js'
import {
  F_ISSET,
  MMALES,
  MPURIT,
  MTRADE,
  MUNKIL,
  MUNSTL,
  OHIDDN,
  OINVIS,
  OSCENE,
  PCHAOS,
} from './hexFlags.js'
import { RNOKIL } from './moveGates.js'
import { detectsInvisible } from './occupantVisibility.js'

/**
 * 엿봐·훔쳐 순수 판정 — 원본 `peek`(command4.c:940-1028)·`steal`(command6.c:723-884)의 직업 게이트,
 * 확률식, 보호 비트, 소지품 목록·해석, 훔쳐 몬스터·사람 게이트를 부수효과 없는 함수로 옮긴다.
 * `c(x) = trunc((x+3)/4)`는 C 정수 나눗셈이다.
 *
 * 오라클:
 *   - 직업(command4.c:959·command6.c:747): `class == THIEF || class >= INVINCIBLE`.
 *   - 엿봐 성공(command4.c:1001-1005): `25 + c(level)*10 - c(대상 level)*5`, 음수면 0, CARETAKER 이상 100.
 *   - 엿봐 들킴(command4.c:1009): `min(90, 15 + c(level)*5)`.
 *   - 엿봐 보호(command4.c:996): 대상 flags의 MUNSTL·MTRADE·MPURIT && `class < DM`. 대상이 사람이어도
 *     몬스터 비트 번호로 읽는다 — PRCOLD(36)·PBRWAT(37)가 걸린 사람이 보호된다(PS6, as-shipped).
 *   - 목록(object.c:174-200): OHIDDN·OSCENE은 늘, OINVIS는 PDINVI가 없으면 뺀다. 같은 이름 묶음·강화치
 *     표지는 옮기지 않는다(PS10).
 *   - 물건 해석(object.c:134-163): OINVIS는 PDINVI만, OHIDDN은 보지 않는다.
 *   - 훔쳐 확률(command6.c:828-850): `stealChance` 주석의 줄 순서 그대로 덮어쓴다.
 *
 * 민첩 보너스(`bonus[dex]`) 변환은 호출부가 한다. 여기서는 변환된 값을 받기만 한다.
 * 계층 규약: `world/`는 `combat/`을 import하지 않는다. 클래스 값은 아래 로컬 사본을 쓰고,
 * 테스트가 `combat/constants.ts` 값과 같음을 단언한다(searchTrack.ts 선례). 모든 함수가 입력을 바꾸지 않는다.
 */

/** 엿봐·훔쳐 판정이 읽는 class 값(mtype.h:94-105). combat/constants.ts의 로컬 사본. */
export const PEEK_STEAL_CLASS = {
  THIEF: 8,
  INVINCIBLE: 9,
  CARETAKER: 10,
  SUB_DM: 11,
  DM: 12,
} as const

/** 엿봐 대기(초, LT_PEEKS — command4.c:994). */
export const PEEK_WAIT_SEC = 5
/** 훔쳐 대기(초, LT_STEAL — command6.c:770). */
export const STEAL_WAIT_SEC = 5

/** 성별 대명사 — 원본 `F_ISSET(crt_ptr, MMALES) ? "그" : "그녀"`. */
function pronoun(male: boolean): string {
  return male ? '그' : '그녀'
}

/**
 * 엿봐·훔쳐 원문. 문장 앞의 `\n`은 뺀다. `%M`은 호출부가 만든 표시 이름(사람 `<이름>님`, 몬스터 이름)을 받고,
 * 엿봐 들킴의 `%s`는 행위자 원래 이름을 받는다. 대기 문구는 `pleaseWaitMessage`, 투명 해제는 `world:unveiled`.
 */
export const PEEK_STEAL_TEXT = {
  /** P1 인자 없음(command4.c:955). */
  peekNoTarget: '누구의 소지품을 보려구요?',
  /** P2 직업 거부(command4.c:960). */
  peekClass: '당신 직업으로는 다른사람의 소지품을 볼 수 없습니다.',
  /** P3 실명(command4.c:966). */
  peekBlind: '당신은 눈이 멀어 있습니다!',
  /** P4 대상 없음(command4.c:980). */
  peekNotFound: '그런 사람 없어요!',
  /** P7 보호 비트(command4.c:997). */
  peekProtected:
    '당신은 다른사람의 소지품을 볼 수 없습니다.\n다른사람이 당신보고 도둑이라고 생각할 것입니다.',
  /** P8 실패(command4.c:1006). */
  peekFailed: '실패하였습니다!',
  /** P9 대상에게(command4.c:1012). */
  peekNoticed: (actorName: string) => `${actorName}님이 당신의 소지품을 슬쩍 엿봅니다.`,
  /** P9 방에(command4.c:1014). */
  peekObserved: (actor: string, target: string) => `${actor}이 ${target}의 소지품을 슬쩍 엿봅니다.`,
  /** P10 목록(command4.c:1018). */
  peekList: (male: boolean, names: readonly string[]) =>
    `${pronoun(male)}의 소지품: ${names.join(', ')}`,
  /** P10 빈 목록(command4.c:1023). */
  peekEmpty: (male: boolean) => `${pronoun(male)}는 아무것도 들고 있지 않습니다.`,
  /** S1 인자 없음(command6.c:738). */
  stealNoItem: '무엇을 훔치려구요?',
  /** S2 대상 인자 없음(command6.c:743). */
  stealNoVictim: '누구한테서 훔치려구요?',
  /** S3 직업 거부(command6.c:748). */
  stealClass: '도둑만 훔칠수 있습니다.',
  /** S8 대상 없음·본인·실명(command6.c:781). */
  stealNotFound: '그런건 여기 없습니다.',
  /** S9 MUNKIL(command6.c:789). */
  stealUnkillable: (male: boolean) => `당신은 ${pronoun(male)}를 해칠수 없습니다.`,
  /** S10 이미 적(command6.c:794). 뜻과 반대지만 원문 그대로다. */
  stealAlreadyEnemy: (male: boolean) => `${pronoun(male)}는 싸우는 중이 아닙니다.`,
  /** S11 RNOKIL(command6.c:801). */
  stealNoKillRoom: '이 방에서는 훔칠 수 없습니다.',
  /** S12 행위자 선(command6.c:806). */
  stealActorLawful: '당신은 선해서 훔칠 수 없습니다.',
  /** S13 대상 선(command6.c:811). */
  stealVictimLawful: '그 사용자는 선해서 보호받고 있습니다.',
  /** S14 실명(command6.c:816). */
  stealBlind: '당신은 눈이 멀어 훔칠 수 없습니다.',
  /** S15 물건 없음(command6.c:823). */
  stealNoSuchItem: (male: boolean) => `${pronoun(male)}는 그런 물건을 갖고 있지 않습니다.`,
  /** S17 성공(command6.c:855). */
  stolen: '훔쳤습니다.',
  /** S18 본인(command6.c:869-870). 몬스터 둘째 줄의 "그가"는 성별과 무관하다. */
  stealFailed: (creature: boolean) =>
    creature ? '실패하였습니다.\n그가 당신을 공격합니다.' : '실패하였습니다.',
  /** S18 방에(command6.c:872). */
  stealObserved: (actor: string, victim: string) =>
    `${actor}이 ${victim}에게서 물건을 훔치려고 합니다.`,
  /** S18 사람 대상에게(command6.c:876, `%j` "3" = 을/를 병기). */
  stealNoticed: (actor: string, itemName: string) =>
    `${actor}이 당신에게서 ${itemName}을(를) 훔치려고 합니다.`,
} as const

/** 엿봐 성공 확률 기준값(command4.c:1001). */
const PEEK_CHANCE_BASE = 25
/** 엿봐 들킴 문턱 기준값·상한(command4.c:1009). */
const PEEK_NOTICE_BASE = 15
const PEEK_NOTICE_CAP = 90
/** 훔쳐 확률 상한(command6.c:834). */
const STEAL_CHANCE_CAP = 65
/** 확정 확률(command4.c:1003·command6.c:840). */
const SURE_CHANCE = 100

/** 원본 `(level+3)/4`(C 정수 나눗셈). */
function levelQuarter(level: number): number {
  return Math.trunc((level + 3) / 4)
}

/** 직업 게이트(command4.c:959·command6.c:747). 거부 문구는 `peekClass`·`stealClass`. */
export function canPeekOrSteal(cls: number): boolean {
  return cls === PEEK_STEAL_CLASS.THIEF || cls >= PEEK_STEAL_CLASS.INVINCIBLE
}

/** 엿봐 성공 확률 입력. */
export interface PeekChanceInput {
  readonly level: number
  readonly targetLevel: number
  readonly class: number
}

/**
 * 엿봐 성공 확률(command4.c:1001-1005). `mrand(1,100) > chance`면 실패다.
 * 원본 식은 위 상한이 없지만 굴림이 100을 넘지 않아 100 초과는 100과 같으므로 100으로 자른다.
 */
export function peekChance(input: PeekChanceInput): number {
  let chance =
    PEEK_CHANCE_BASE + levelQuarter(input.level) * 10 - levelQuarter(input.targetLevel) * 5
  if (chance < 0) chance = 0
  chance = Math.min(chance, SURE_CHANCE)
  if (input.class >= PEEK_STEAL_CLASS.CARETAKER) chance = SURE_CHANCE
  return chance
}

/** 엿봐 들킴 문턱(command4.c:1009). 굴림 `> chance && class < CARETAKER`면 들킨다. */
export function peekNoticeChance(level: number): number {
  return Math.min(PEEK_NOTICE_CAP, PEEK_NOTICE_BASE + levelQuarter(level) * 5)
}

/** 엿봐 보호 비트(command4.c:996). 사람 대상에도 몬스터 비트 번호로 읽는다(PS6). */
export function isPeekProtected(targetFlags: string, cls: number): boolean {
  const guarded =
    F_ISSET(targetFlags, MUNSTL) || F_ISSET(targetFlags, MTRADE) || F_ISSET(targetFlags, MPURIT)
  return guarded && cls < PEEK_STEAL_CLASS.DM
}

/** 대명사 대상 — 사람은 `character.gender`, 몬스터는 `creature.flags`. */
export type PronounTarget =
  | { readonly kind: 'player'; readonly gender: number }
  | { readonly kind: 'creature'; readonly flags: string }

/** 대상이 남성인지(PMALES·MMALES 비트 12). 사람 `PMALES`는 합성 flags 밖이라 `gender === MALE`로 본다. */
export function targetIsMale(target: PronounTarget): boolean {
  return target.kind === 'player' ? target.gender === MALE : F_ISSET(target.flags, MMALES)
}

/** 목록·해석이 보는 물건의 최소 형태. */
interface NamedFlags {
  readonly name: string
  readonly flags: string
}

/** OINVIS 물건은 PDINVI 관찰자에게만 보인다 — 목록·해석 공통 술어. */
function invisibleGate(observerFlags: string): (item: { readonly flags: string }) => boolean {
  const seesInvisible = detectsInvisible(observerFlags)
  return (item) => seesInvisible || !F_ISSET(item.flags, OINVIS)
}

/** 엿봐 목록(object.c:174-200) — 보이는 물건 이름을 입력 순서대로. 묶음·표지 없음(PS10). */
export function listPeekItems(items: readonly NamedFlags[], observerFlags: string): string[] {
  const visible = invisibleGate(observerFlags)
  return items
    .filter((item) => visible(item) && !F_ISSET(item.flags, OHIDDN) && !F_ISSET(item.flags, OSCENE))
    .map((item) => item.name)
}

/**
 * 몬스터 소지품에서 물건을 이름·서수로 해석한다(object.c:134-163 `find_obj`). OINVIS는 PDINVI 관찰자만
 * 후보이고 매칭 전에 걸러 서수를 소모하지 않는다. OHIDDN은 보지 않아 숨은 물건도 지목된다.
 */
export function resolveCreatureItem(
  creature: Pick<CreatureInstance, 'inventory'>,
  query: string,
  observerFlags: string,
  ordinal = 1,
): ItemInstance | undefined {
  return matchTarget(creature.inventory.filter(invisibleGate(observerFlags)), query, ordinal)
}

/** 몬스터 대상 게이트(command6.c:788-797). 통과면 `undefined`, 거부면 원문. MUNKIL이 적 목록보다 먼저다. */
export function stealCreatureGate(
  creature: { readonly flags: string; readonly enemies: readonly string[] },
  actorId: string,
): string | undefined {
  const male = targetIsMale({ kind: 'creature', flags: creature.flags })
  if (F_ISSET(creature.flags, MUNKIL)) return PEEK_STEAL_TEXT.stealUnkillable(male)
  if (creature.enemies.includes(actorId)) return PEEK_STEAL_TEXT.stealAlreadyEnemy(male)
  return undefined
}

/** 사람 대상 게이트 입력. `roomFlags`는 `RoomNode.flags`, flags 둘은 합성 P-flag hex다. */
export interface StealPlayerGateInput {
  readonly roomFlags: readonly number[]
  readonly actorFlags: string
  readonly actorClass: number
  readonly victimFlags: string
}

/**
 * 사람 대상 게이트(command6.c:800-813) — RNOKIL → 행위자 비PCHAOS → 대상 비PCHAOS 순. 선악 검사는
 * `class < SUB_DM`만 받는다. PvP 공용 게이트를 쓰지 않는다(PS7). 통과면 `undefined`.
 */
export function stealPlayerGate(input: StealPlayerGateInput): string | undefined {
  const bound = input.actorClass < PEEK_STEAL_CLASS.SUB_DM
  if (hasFlag([...input.roomFlags], RNOKIL)) return PEEK_STEAL_TEXT.stealNoKillRoom
  if (!F_ISSET(input.actorFlags, PCHAOS) && bound) return PEEK_STEAL_TEXT.stealActorLawful
  if (!F_ISSET(input.victimFlags, PCHAOS) && bound) return PEEK_STEAL_TEXT.stealVictimLawful
  return undefined
}

/** 확률식이 보는 물건 한 단계. `questnum`은 `> 0`만 임무다. */
export interface StealItemLeaf {
  readonly questnum: number
  readonly flags: string
}

/** 훔쳐 확률 입력. `dexBonus`는 `bonus[dex]` 변환이 끝난 값, `victimFlags`는 몬스터 flags 또는 합성 P-flag hex. */
export interface StealChanceInput {
  readonly actorClass: number
  readonly actorLevel: number
  readonly dexBonus: number
  readonly victimClass: number
  readonly victimLevel: number
  readonly victimFlags: string
  readonly item: StealItemLeaf & { readonly contains: readonly StealItemLeaf[] }
}

const isQuest = (leaf: StealItemLeaf): boolean => leaf.questnum > 0
const isBound = (leaf: StealItemLeaf): boolean => isPersonalBound(leaf.flags)

/** 훔쳐 확률(command6.c:828-850). `mrand(1,100) <= chance`면 성공. 하한이 없어 음수면 늘 실패한다. */
export function stealChance(input: StealChanceInput): number {
  const { THIEF, DM } = PEEK_STEAL_CLASS
  const { item } = input
  const own = levelQuarter(input.actorLevel)
  const belowDm = input.actorClass < DM
  // :828-829 직업 계수, :830 민첩 보너스
  let chance = (input.actorClass === THIEF ? 4 : 3) * own + input.dexBonus * 3
  // :831-832 대상 레벨이 높을 때만 감산
  if (input.victimLevel > input.actorLevel) {
    chance -= 15 * (levelQuarter(input.victimLevel) - own)
  }
  if (isQuest(item)) chance = 0 // :833
  chance = Math.min(chance, STEAL_CHANCE_CAP) // :834
  if (isQuest(item) || F_ISSET(input.victimFlags, MUNSTL)) chance = 0 // :836-837
  if (input.actorClass === DM) chance = SURE_CHANCE // :839-840
  if (input.victimClass === DM) chance = 0 // :842
  if (isBound(item)) chance = 0 // :843
  if (isQuest(item) && belowDm) chance = 0 // :844
  // :845-850 내용물 한 단계
  if (belowDm && item.contains.some((leaf) => isQuest(leaf) || isBound(leaf))) chance = 0
  return chance
}

/** 훔친 몬스터 소지품의 소유 문서 플래그 전이 — 항등(원본 `del_obj_crt`·`add_obj_crt`는 플래그를 바꾸지 않는다). */
export const stealTransition: FlagTransition = (flags) => flags
