import {
  spellByName,
  type ClientCommand,
  type CreatureInstance,
  type OspellEntry,
  type RoomNode,
} from 'shared'
import { F_ISSET, MUNKIL, PBLIND, PSILNC } from '../world/hexFlags.js'
import type {
  RoomCreatureByIdResolver,
  RoomCreatureResolver,
  RoomPlayerByIdResolver,
  RoomPlayerResolver,
} from '../world/roomTargetResolvers.js'
import { hasFlag } from '../world/door.js'
import { RNOMAG } from '../world/roomFlags.js'
import { eucKrByteLength } from '../world/eucKrByteLength.js'
import type { Caster } from '../magic/caster.js'
import type { SpellDelivery } from '../magic/castContext.js'
import {
  evaluateGate,
  passesClassGate,
  passesKnowledgeGate,
  passesManaGate,
} from '../magic/gate.js'
import type { SupportSpell } from '../magic/supportSpells.js'
import type { DebuffCastRule } from '../magic/debuffSpells.js'
import type { BuffCastRule } from '../magic/buffSpells.js'
import { spellFamilyOf } from '../magic/spellFamily.js'
import { CARETAKER } from '../combat/constants.js'
import { resolveNamedPlayer, selfIfAlive, type PlayerTargetDeps } from './playerTargetGates.js'

/**
 * 주문 시전 사전 게이트 — 스펙 §3.3 ①~⑧을 오라클 `cast()`(magic1.c:23-115)·`offensive_spell`
 * (magic1.c:835-843)·지원 주문 함수 순서로 평가하는 **부작용 없는** 함수다. 첫 실패에서 멈추고 사람용 문구를
 * 돌려준다.
 *
 * 순서가 곧 계약이다(각 거부는 앞선 게이트를 모두 통과한 입력에서만 나온다):
 *   ① PBLIND → ② PSILNC → ③ 주문명 해석 → ④ 방 RNOMAG → ⑤ 대기시간
 *   → ⑥ 주문 종류 판별 — 계열 조회는 `spellFamilyOf`(`magic/spellFamily.ts`). 계열이 없으면 거부
 *   → 공격: ⑦ class 0(D8) → ⑧ 마나·습득(`evaluateGate`, 순수 — 마나 미소비)
 *   → 지원: ⑦ 없음(D17) → ⑧ 주문별 `gateOrder`(`checkSupportGates`, 순수 — 마나 미소비)
 *   → 디버프: ⑦ 없음 → ⑧ `checkDebuffGates`(`debuffCastGates.ts`, 순수 — 마나 미소비)
 *   → 버프: ⑦ 없음 → ⑧ `checkBuffGates`(`buffCastGates.ts`, 순수 — 마나 미소비, 클래스 게이트 없음 D3).
 *
 * 단계 분리: `checkSpellGates`(①~⑥)는 시전자 전투상태 없이 판정하고 `kind`로 공격·지원·디버프·버프를 가른다.
 * `checkCasterGates`(공격 ⑦·⑧)·`checkSupportGates`(지원 ⑧)는 조립된 시전자를 읽는다. 핸들러는 ①~⑥ 통과
 * 뒤에만 전투상태를 조립한다. `checkCastGates`는 둘의 합성이다.
 *
 * 오라클의 `F_CLR(ply_ptr, PHIDDN)`(magic1.c:86 — 대기시간 통과 뒤 은신 해제)은 부작용이라 여기서 하지 않는다.
 * 해제는 호출부가 ⑤ 통과(ok 또는 passedWait)로 판단한다(#247).
 * 플래그는 호출부가 `composeCharacterFlags(character, now)`로 1회 합성해 넘긴다(공격 핸들러 선례).
 */

/**
 * ①~⑥ 입력 — 시전자 전투상태 없이 플래그·방·시각·대기시간만으로 판정한다. 호출부는 이 단계를 통과한
 * 뒤에만 전투상태를 조립한다(조립은 인벤토리 비례 비용이다 — 근접 공격의 쿨다운 선필터와 같은 이유).
 */
export interface CastSpellGateInput {
  /** 시전자 P-flag 16자 hex(합성 스냅샷). */
  readonly flags: string
  /** 와이어 `progress:cast.spell` — 완전 일치 또는 유일 접두. */
  readonly spellQuery: string
  /** 시전자가 있는 방 — RNOMAG만 읽는다. */
  readonly room: Pick<RoomNode, 'flags'>
  /** 현재 절대 틱(초). */
  readonly now: number
  /** 다음 시전 가능 시각(초). 미등록 전투상태면 0. */
  readonly nextCastAt: number
}

/** 게이트 입력(①~⑧). `caster`는 ⑦·⑧만 읽는다(class·mpCurrent·knows) — 이 함수는 어떤 필드도 쓰지 않는다. */
export interface CastGateInput extends CastSpellGateInput {
  readonly caster: Caster
}

/**
 * 게이트 거부 — 사람용 문구와 ⑤ 대기 통과 여부.
 *
 * `passedWait`는 `checkSpellGates` 호출부(`handlers/cast.ts`) 전용 의미다 — ⑤를 통과한 뒤의 거부(⑥ 미지원 주문)만
 * true이고, 호출부는 `ok || passedWait`이면 은신을 푼다(magic1.c:86, #247). ⑦·⑧(`checkCasterGates`)·지원 ⑧
 * (`checkSupportGates`) 거부는 ⑤ 뒤에 오지만 false다 — 그 시점에는 호출부가 이미 ①~⑥ 통과로 해제를 마쳤다.
 * 따라서 합성 함수 `checkCastGates`는 ⑤ 통과 후 거부여도 `passedWait: false`일 수 있다.
 */
export interface CastGateRejection {
  readonly ok: false
  readonly message: string
  readonly passedWait: boolean
}

/** 공격 주문 통과 — 해석된 주문번호와 공격 주문 파라미터. */
export interface OffensiveSpellGatePass {
  readonly ok: true
  readonly kind: 'offensive'
  readonly spellNo: number
  readonly osp: OspellEntry
}

/** 지원 주문 통과 — 해석된 주문번호와 지원 주문 표 행. */
export interface SupportSpellGatePass {
  readonly ok: true
  readonly kind: 'support'
  readonly spellNo: number
  readonly spell: SupportSpell
}

/** 디버프 주문 통과 — 해석된 주문번호와 디버프 시전 규칙 표 행. */
export interface DebuffSpellGatePass {
  readonly ok: true
  readonly kind: 'debuff'
  readonly spellNo: number
  readonly rule: DebuffCastRule
}

/** 버프 주문 통과 — 해석된 주문번호와 버프 시전 규칙 표 행(#229). */
export interface BuffSpellGatePass {
  readonly ok: true
  readonly kind: 'buff'
  readonly spellNo: number
  readonly rule: BuffCastRule
}

/** 게이트 결과 — 거부 문구, 또는 `kind`로 갈리는 공격·지원·디버프·버프 통과. */
export type CastGateResult =
  | CastGateRejection
  | OffensiveSpellGatePass
  | SupportSpellGatePass
  | DebuffSpellGatePass
  | BuffSpellGatePass

/**
 * 게이트 ⑥ 미연결 문구 — 공격·지원·디버프·버프 표 어디에도 없는 주문의 거부 문구다(포트 신규, D1).
 * 디버프 대상 해석(`debuffCastGates.ts`)이 대상 없음(`none`) 거부에 같은 문구를 재사용한다.
 */
export const SPELL_NOT_WIRED_MESSAGE = '아직 쓸 수 없는 주문입니다.'

/** 주문 카탈로그 누락 문구 — 표에는 있는데 `spellByNo`가 이름을 못 찾을 때의 `error{internal}` 문구(CAST 4계열·아이템 사용 공용). */
export const SPELL_CATALOG_MISSING_MESSAGE = '주문 카탈로그 항목을 찾을 수 없습니다'

/** 사람용 거부 문구 — 스펙 §3.3 표 원문 그대로. `Record`가 누락을 컴파일에서 막는다(attack.ts 선례). */
const CAST_GATE_MESSAGES: Record<
  | 'blind'
  | 'silenced'
  | 'notFound'
  | 'ambiguous'
  | 'noMagic'
  | 'notOffensive'
  | 'classZero'
  | 'mana'
  | 'knowledge',
  string
> = {
  // ① magic1.c:37-42
  blind: '아무것도 보이지 않습니다!',
  // ② magic1.c:43-48
  silenced: '한마디도 할수 없습니다!',
  // ③ magic1.c:63-70
  notFound: '그런 주문은 존재하지 않습니다.',
  ambiguous: '펼치실 주문의 이름이 이상하군요.',
  // ④ magic1.c:73-75
  noMagic: '주술을 출수 하는데 실패 하셨습니다.',
  // ⑥ 포트 신규(D1) — 공격(20종)·지원(10종: 회복·치유 8종, 저주해소, 축지법)·디버프(6종)·버프(14종) 어디에도 없는
  // 주문. 남은 미연결 6종: 빙의·귀환·소환·추적·천리안·전송.
  notOffensive: SPELL_NOT_WIRED_MESSAGE,
  // ⑦ magic1.c:91-93
  classZero: '당신은 공격주문을 쓸 수 없는 직업을 갖고 있습니다.',
  // ⑧ magic1.c:835-843
  mana: '당신의 도력이 부족합니다.',
  knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
}

/** 오라클 `please_wait`(misc.c:734-742) — 1초면 "1초만", 아니면 "{n}초동안". */
export function pleaseWaitMessage(seconds: number): string {
  return seconds === 1 ? '1초만 기다리세요.' : `${seconds}초동안 기다리세요.`
}

/**
 * 시전 대기 판정 — CAST ⑤(magic1.c:77-84)와 zap 12단계(:748-754)가 같은 `lasttime[LT_SPELL]`을 본다. 오라클은
 * `t < i`만 거부한다(같으면 통과). 남은 시간은 올림한 정수 초로 안내한다(소수 입력 방어 — 오라클 time()은 정수 초).
 * 대기 중이면 거부 문구, 아니면 undefined.
 */
export function castWaitMessage(now: number, nextCastAt: number): string | undefined {
  return now < nextCastAt ? pleaseWaitMessage(Math.ceil(nextCastAt - now)) : undefined
}

function reject(message: string, passedWait = false): CastGateRejection {
  return { ok: false, message, passedWait }
}

/**
 * 시전 사전 게이트 ①~⑧을 순서대로 평가한다(순수 — 입력·시전자 MP 불변). ①~⑥ 뒤 공격이면 ⑦·⑧
 * (`checkCasterGates`), 지원이면 주문별 ⑧(`checkSupportGates`)의 합성이다(테스트 전용 합성).
 * 디버프면 ①~⑥ 통과 결과를 그대로 돌려준다 — 디버프 ⑧은 방(대련장)도 읽는 `checkDebuffGates`
 * (`debuffCastGates.ts`)가 맡고, 이 모듈은 순환을 피하려고 그 모듈을 import하지 않는다.
 * 버프도 ①~⑥ 통과 결과를 그대로 돌려준다 — 버프 ⑧은 `checkBuffGates`(`buffCastGates.ts`)가 맡는다(같은 순환 회피).
 */
export function checkCastGates(input: CastGateInput): CastGateResult {
  const spell = checkSpellGates(input)
  if (!spell.ok) return spell
  if (spell.kind === 'offensive') return checkCasterGates(input.caster, spell.spellNo, spell.osp)
  if (spell.kind === 'debuff' || spell.kind === 'buff') return spell
  const support = checkSupportGates(input.caster, spell.spell)
  return support.ok ? spell : support
}

/**
 * 게이트 ①~⑥ — 시전자 전투상태 없이 판정한다(순수). 통과면 해석된 주문번호와 함께 공격이면 공격 주문
 * 파라미터(`kind: 'offensive'`), 지원이면 지원 주문 표 행(`kind: 'support'`), 디버프면 디버프 시전 규칙 표 행
 * (`kind: 'debuff'`), 버프면 버프 시전 규칙 표 행(`kind: 'buff'`)을 싣는다.
 */
export function checkSpellGates(input: CastSpellGateInput): CastGateResult {
  const { flags, spellQuery, room, now, nextCastAt } = input

  // ① 실명 → ② 침묵 — 주문명 해석보다 앞이다(magic1.c:37-48).
  if (F_ISSET(flags, PBLIND)) return reject(CAST_GATE_MESSAGES.blind)
  if (F_ISSET(flags, PSILNC)) return reject(CAST_GATE_MESSAGES.silenced)

  // ③ 주문명 해석 — 완전 일치 우선, 그 외 유일 접두(spllist 순회 규칙은 shared가 단독 소유).
  const match = spellByName(spellQuery)
  if (match.kind === 'notFound') return reject(CAST_GATE_MESSAGES.notFound)
  if (match.kind === 'ambiguous') return reject(CAST_GATE_MESSAGES.ambiguous)
  const { spellNo } = match

  // ④ 방 RNOMAG(magic1.c:73-75).
  if (hasFlag(room.flags, RNOMAG)) return reject(CAST_GATE_MESSAGES.noMagic)

  // ⑤ 대기시간 — 경계·올림 규칙은 `castWaitMessage`(zap 12단계와 공유).
  const wait = castWaitMessage(now, nextCastAt)
  if (wait !== undefined) return reject(wait)

  // ⑥ 주문 종류 판별 — 계열 조회는 `spellFamilyOf`(`magic/spellFamily.ts`). 계열이 없으면 마나 비용·규칙이
  //    정의되지 않아 ⑧을 평가할 수 없으므로 ⑦·⑧보다 먼저 거부한다(D16).
  const family = spellFamilyOf(spellNo)
  if (family === undefined) return reject(CAST_GATE_MESSAGES.notOffensive, true)
  switch (family.kind) {
    case 'offensive':
      return { ok: true, kind: 'offensive', spellNo, osp: family.row }
    case 'support':
      return { ok: true, kind: 'support', spellNo, spell: family.row }
    case 'debuff':
      return { ok: true, kind: 'debuff', spellNo, rule: family.row }
    case 'buff':
      return { ok: true, kind: 'buff', spellNo, rule: family.row }
  }
}

/**
 * 공격 주문 게이트 ⑦·⑧ — 조립된 시전자를 읽는다(순수 — MP 불변). `spellNo`·`osp`는 `checkSpellGates`의
 * 공격 통과 결과다. 통과면 같은 `spellNo`·`osp`를 `kind: 'offensive'`로 돌려준다.
 */
export function checkCasterGates(
  caster: Caster,
  spellNo: number,
  osp: OspellEntry,
): CastGateRejection | OffensiveSpellGatePass {
  // ⑦ class 0 — 포트 스키마가 0을 허용하므로 오라클 차단을 이식한다(D8, magic1.c:91-93).
  if (caster.class === 0) return reject(CAST_GATE_MESSAGES.classZero)

  // ⑧ 마나 → 습득(offensive_spell :835-843). 클래스 단계는 쓰지 않는다(requiredClasses 없음).
  const gate = evaluateGate(caster, { manaCost: osp.mp, spellNo }, true)
  if (gate.failure === 'mana') return reject(CAST_GATE_MESSAGES.mana)
  if (gate.failure === 'knowledge') return reject(CAST_GATE_MESSAGES.knowledge)
  //    requiredClasses를 넘기지 않아 'class'는 도달 불가다. 나오면 조립 오류이므로 통과로 흘리지 않고 던진다.
  if (gate.failure === 'class') {
    throw new Error('checkCastGates: requiredClasses 없이 class 게이트 실패가 나왔다')
  }

  return { ok: true, kind: 'offensive', spellNo, osp }
}

// ── 대상 해석 ──────────────────────────────────────────────────────────────────

/**
 * 시전 대상 지목 — 와이어 `progress:cast`의 대상 필드를 판별 유니온으로 접은 것(스펙 §3.2).
 *
 *   - `none`: 대상 필드가 모두 없다 — 주문별 대상 생략 규칙(공격·single 자기대상, 전회복 방 전체, 도력반은 클래스별).
 *   - `name`: 이름 접두(`target`)·서수(`ordinal`) — 현행 이름 리졸버 경로.
 *   - `creature`: 몬스터 `instanceId` 완전 일치.
 *   - `player`: 사람 `characterId` 완전 일치.
 */
export type CastTargetSelector =
  | { readonly kind: 'none' }
  | { readonly kind: 'name'; readonly query: string; readonly ordinal?: number }
  | { readonly kind: 'creature'; readonly instanceId: string }
  | { readonly kind: 'player'; readonly characterId: string }

/** 와이어 `progress:cast` 명령 — selector 변환은 대상 필드(target·ordinal·instanceId·characterId)만 읽는다. */
type CastCommand = Extract<ClientCommand, { readonly type: 'progress:cast' }>

/**
 * 대상 필드만 — 아이템 사용 명령(item:read 등)이 접두 필드(castTarget·castOrdinal)를 이 이름으로 옮겨 넘긴다(R8,
 * `itemCastSelectorOf`). 네 필드가 모두 선택이라 이것만 받으면, 대상 필드를 하나도 싣지 않은 progress:cast 명령이
 * 공통 속성이 없어 TS 약한 타입 검사(TS2559)에 걸린다. 그래서 `castTargetSelectorOf`는 명령 전체와의 합집합으로 받는다.
 */
type CastTargetFields = Pick<CastCommand, 'target' | 'ordinal' | 'instanceId' | 'characterId'>

/**
 * 와이어 대상 필드를 `CastTargetSelector`로 접는다(순수).
 *
 * 스키마 refine이 "대상 필드는 최대 하나"와 "ordinal은 target이 있을 때만"을 강제하므로, 둘 이상 실린 입력은
 * 라이브에서 도달 불가다. 그 방어선에서 어느 하나를 임의로 고르지 않고 `undefined`를 돌려 호출부가
 * `bad_payload`로 끊게 한다(`toRoomTargetSelector` 선례). ordinal은 이름 selector에만 싣고, 생략이면 키 자체를
 * 두지 않는다(리졸버 기본값 1로 떨어진다). `target` 없이 실린 ordinal(스키마가 막는 조합)도 `undefined`다.
 */
export function castTargetSelectorOf(
  command: CastCommand | CastTargetFields,
): CastTargetSelector | undefined {
  const { target, ordinal, instanceId, characterId } = command
  const present = [target, instanceId, characterId].filter((field) => field !== undefined)
  if (present.length > 1) return undefined
  if (ordinal !== undefined && target === undefined) return undefined
  if (target !== undefined) {
    return ordinal === undefined
      ? { kind: 'name', query: target }
      : { kind: 'name', query: target, ordinal }
  }
  if (instanceId !== undefined) return { kind: 'creature', instanceId }
  if (characterId !== undefined) return { kind: 'player', characterId }
  return { kind: 'none' }
}

/** 대상 해석 결과 — 자기대상·몬스터 대상·다른 사람(PvP 게이트는 호출자 몫)·거부(문구). */
export type CastTargetResult =
  | { readonly kind: 'self' }
  | { readonly kind: 'creature'; readonly creature: CreatureInstance }
  | { readonly kind: 'player'; readonly characterId: string }
  | { readonly kind: 'rejected'; readonly message: string }

/** 대상 해석에 쓰는 방 스코프 리졸버 seam(공격 핸들러와 같은 인스턴스를 받는다). id 리졸버는 id 지목 경로 전용이다. */
export interface CastTargetDeps {
  readonly resolveRoomCreature: RoomCreatureResolver
  readonly resolveRoomCreatureById: RoomCreatureByIdResolver
  readonly resolveRoomPlayer: RoomPlayerResolver
  readonly resolveRoomPlayerById: RoomPlayerByIdResolver
}

/** 대상 해석 거부 문구 — 스펙 §3.3 대상 해석 표 원문 그대로. */
const CAST_TARGET_MESSAGES: Record<'notFound' | 'unkillable', string> = {
  // magic1.c:1034-1036 — 자기 자신 지목·둘 다 없음(D15).
  notFound: '그런 것은 여기에 존재하지 않습니다.',
  // magic1.c:1042-1046 — 성별 플래그가 없어 대명사는 "그것"으로 고정한다(D12).
  unkillable: '당신은 그것을 공격할 수 없습니다.',
}

/** 몬스터 대상 — MUNKIL이면 거부한다(magic1.c:1042-1046). 이름·id 경로가 공유한다. */
function creatureTarget(creature: CreatureInstance): CastTargetResult {
  if (F_ISSET(creature.flags, MUNKIL)) {
    return { kind: 'rejected', message: CAST_TARGET_MESSAGES.unkillable }
  }
  return { kind: 'creature', creature }
}

/**
 * 플레이어 후보 판정 — 미해석·자기 자신·이름 질의 EUC-KR 2바이트 미만은 없음(D15, magic1.c:1034-1035), 다른 사람은
 * 사람 대상이다. 이름·id 경로가 공유하고, 길이 검사는 이름 질의(`query`)가 있을 때만 한다(id 지목은 검사 없음).
 */
function playerTarget(
  playerId: string | undefined,
  actorId: string,
  query?: string,
): CastTargetResult {
  const tooShort = query !== undefined && eucKrByteLength(query) < 2
  if (playerId === undefined || playerId === actorId || tooShort) {
    return { kind: 'rejected', message: CAST_TARGET_MESSAGES.notFound }
  }
  return { kind: 'player', characterId: playerId }
}

/**
 * 시전 대상을 해석한다(부작용 없음) — 오라클 `offensive_spell`(magic1.c:1020-1046) 순서.
 *
 *   - `none` → 자기대상(리졸버를 부르지 않는다).
 *   - `name` → 몬스터를 **먼저** 찾고, 없으면 플레이어를 찾는다(:1026-1039). 몬스터가 MUNKIL이면 거부한다.
 *   - `creature` → id 몬스터 리졸버만 부른다. 미해석이면 없음이고 플레이어 해석으로 넘어가지 않는다(스펙 §3.2).
 *   - `player` → id 플레이어 리졸버만 부른다. 해석 뒤 판정은 이름 경로와 같다.
 *   - 플레이어가 자기 자신이면(`crt_ptr == ply_ptr`) 없음으로 처리한다(D15). 포트 플레이어 리졸버는
 *     자기 제외를 하지 않으므로(`roomTargetResolvers.ts` 헤더 경계 2) 여기서 뺀다.
 *   - 다른 플레이어는 `player`로 돌려준다. PvP 게이트(안전지대·저레벨·선악·매혹)는 호출자가 `checkSpellPlayerTarget`
 *     (`ws/spellPvpGate.ts`)으로 본다(pvp-spell-debuff-opening D2).
 *
 * 오라클의 `strlen(query) < 2` 플레이어 거부(:1035)를 이름 질의에 둔다(pvp-spell-debuff-opening D8) — EUC-KR 바이트
 * 길이라 ASCII 한 글자는 없음, 한글 한 글자(2바이트)는 통과한다(근접 공격 command5.c:79와 같은 경계). 몬스터가 먼저
 * 잡히면 길이를 보지 않고, id 지목도 보지 않는다.
 * MMGONL·MENONL은 검사하지 않는다 — 오라클 공격 주문은 마법만 통하는 몬스터에 통하는 것이 원 의도다(D14).
 * `flags`는 시전자 P-flag 합성 스냅샷으로, 몬스터 리졸버의 가시성 게이트(PDINVI)와 플레이어 리졸버의 투명
 * 게이트(관찰자 = 시전자, 스펙 §3.9 행 4)에 쓰인다 — 시전자에게 투명한 사람은 미해석이라 없음 문구다.
 */
export function resolveCastTarget(
  deps: CastTargetDeps,
  room: RoomNode,
  actorId: string,
  flags: string,
  selector: CastTargetSelector,
): CastTargetResult {
  switch (selector.kind) {
    case 'none':
      return { kind: 'self' }
    case 'creature': {
      const creature = deps.resolveRoomCreatureById(room, selector.instanceId, flags)
      if (creature === undefined) {
        return { kind: 'rejected', message: CAST_TARGET_MESSAGES.notFound }
      }
      return creatureTarget(creature)
    }
    case 'player':
      return playerTarget(
        deps.resolveRoomPlayerById(room, selector.characterId, { characterId: actorId, flags }),
        actorId,
      )
    case 'name': {
      const creature = deps.resolveRoomCreature(room, selector.query, flags, selector.ordinal)
      if (creature !== undefined) return creatureTarget(creature)
      const viewer = { characterId: actorId, flags }
      return playerTarget(
        deps.resolveRoomPlayer(room, selector.query, viewer, selector.ordinal),
        actorId,
        selector.query,
      )
    }
  }
}

// ── 지원 주문 게이트 ⑧·대상 해석 ────────────────────────────────────────────────

/** 지원 주문 게이트 ⑧ 결과 — 통과 또는 주문별 거부 문구. */
export type SupportGateResult = { readonly ok: true } | CastGateRejection

type SupportMessageKey = keyof SupportSpell['messages']
type SupportGateStep = SupportSpell['gateOrder'][number]

/**
 * 표에서 주문별 문구를 꺼낸다. 비어 있으면 표 조립 오류이므로 통과·빈 문구로 흘리지 않고 던진다.
 * 지원 시전 경로의 일일 판정(`castSupport.ts`)도 `daily` 문구를 이 함수로 꺼낸다.
 */
export function supportMessage(spell: SupportSpell, key: SupportMessageKey): string {
  const message = spell.messages[key]
  if (message === undefined) {
    throw new Error(`SUPPORT_SPELLS ${spell.spellNo}: messages.${key}가 없다`)
  }
  return message
}

/**
 * 지원 주문 클래스 단계(P7) — `allowedClasses` 미지정이면 제한 없음, `[]`이면 INVINCIBLE↑만, 그 밖에는
 * 나열한 클래스 + INVINCIBLE↑가 통과한다. 공용 게이트 술어(`gate.ts` `passesClassGate`)의 재export다
 * (const 별칭은 모듈 평가 시점에 바인딩을 읽어 `gate.js`를 부분 mock하는 테스트를 깨뜨린다).
 */
export { passesClassGate as passesSupportClassGate } from '../magic/gate.js'

/**
 * 한 단계를 통과하는지 판정한다(순수). CAST 게이트 ⑧과 아이템 사전 게이트(`supportItemPreGates.ts`)가 같은 술어를
 * 쓴다.
 */
export function passesSupportStep(
  caster: Caster,
  spell: SupportSpell,
  step: SupportGateStep,
): boolean {
  switch (step) {
    case 'mana':
      return passesManaGate(caster.mpCurrent, spell.manaCost)
    case 'class':
      return passesClassGate(caster.class, spell.allowedClasses)
    case 'knowledge':
      return passesKnowledgeGate(caster, spell.spellNo)
  }
}

/**
 * 지원 주문 게이트 ⑧ — `spell.gateOrder` 순서로 마나·클래스·습득을 판정하고 첫 실패 문구를 돌려준다(순수 —
 * MP 불변). 배열에 없는 단계는 판정하지 않는다. ⑦ class 0 거부는 공격 경로 전용이라 여기에 없다(D17).
 */
export function checkSupportGates(caster: Caster, spell: SupportSpell): SupportGateResult {
  for (const step of spell.gateOrder) {
    if (!passesSupportStep(caster, spell, step)) {
      return reject(supportMessage(spell, step))
    }
  }
  return { ok: true }
}

/** 지원 주문 대상 해석 결과. `room`의 `characterIds`는 시전자를 포함한 도착 순서다. */
export type SupportTargetResult =
  | { readonly kind: 'self' }
  | { readonly kind: 'player'; readonly characterId: string; readonly name: string }
  | { readonly kind: 'room'; readonly characterIds: readonly string[] }
  | { readonly kind: 'rejected'; readonly message: string }

/** 지원 대상 해석 seam — 플레이어만 찾는다(몬스터 리졸버 없음, D3). 공유 모듈의 `PlayerTargetDeps`와 같다. */
export type SupportTargetDeps = PlayerTargetDeps

/** 주문별 대상 없음 거부 — 실패 분기에서만 만든다. */
function noTargetRejection(spell: SupportSpell): SupportTargetResult {
  return { kind: 'rejected', message: supportMessage(spell, 'noTarget') }
}

/**
 * 지원 주문 대상을 해석한다(부작용 없음) — 스펙 §3.2·§3.3 대상 해석 표.
 *
 *   - `room`: selector를 무시한다(떠난 사람 id여도). `room.occupants` 중 `isLive`·`hasPositiveHp`인 id 전원
 *     (시전자 포함, 도착 순서).
 *   - `creature`(몬스터 id): 지원 주문은 사람만 대상이라 `single`·`restore` 모두 noTarget이다(self로 바뀌지 않는다).
 *   - `single`: `none`이면 self(D3). 이름·id로 자기 자신이면 self, 다른 라이브 플레이어면 player, 못 찾으면
 *     (몬스터 이름·방에 없음·이름 미해석·라이브 미등록 포함) noTarget.
 *   - `restore`: `none`이면 CARETAKER↑만 self, 그 아래는 selfForbidden(magic3.c:570-573).
 *     클래스 게이트(⑧) 통과 후 호출 전제 — 실제로는 INVINCIBLE만 selfForbidden에 도달한다.
 *     아이템 경로(`delivery`가 cast가 아님)는 클래스 게이트(:560)·자기 시전 거부(:570)가 모두 `how == CAST`
 *     조건부라 `none`이면 클래스와 무관하게 self다. 이름 지목 규칙(:620)은 how와 무관해 같다.
 *     대상이 있으면 다른 플레이어만 허용하고 자기 자신·부재는 noTarget이다(magic3.c:620-624).
 *   - 투명(스펙 §3.9 행 4): 시전자(`casterFlags`)에게 투명한 사람은 리졸버가 빼므로 noTarget이다.
 *   - HP 0(#234 D9·D12, 스펙 §3.5 분기표): 실효 HP(`hasPositiveHp`)가 0 이하인 대상은 지목할 수 없다 — self로
 *     끝나는 분기는 시전자 HP, 타인 지목은 `isLive` 바로 뒤에 대상 HP를 보고 noTarget으로 거부한다. `restore`
 *     무지목 < CARETAKER의 selfForbidden·자기 지목 noTarget은 HP를 보지 않는다. `room`은 HP 0 점유자(시전자
 *     포함)를 목록에서 뺄 뿐 거부하지 않는다(대상 0명이어도 통상 실행 — D13).
 */
export function resolveSupportTarget(
  deps: SupportTargetDeps,
  room: RoomNode,
  casterId: string,
  casterFlags: string,
  casterClass: number,
  spell: SupportSpell,
  selector: CastTargetSelector,
  delivery: SpellDelivery = 'cast',
): SupportTargetResult {
  if (spell.targeting === 'room') {
    return {
      kind: 'room',
      characterIds: [...room.occupants].filter((id) => deps.isLive(id) && deps.hasPositiveHp(id)),
    }
  }
  // 실패 분기에서만 평가한다(문구 누락 시 던지는 시점 유지).
  const noTarget = (): string => supportMessage(spell, 'noTarget')
  if (selector.kind === 'creature') return noTargetRejection(spell)
  if (spell.targeting === 'single') {
    if (selector.kind === 'none') return selfIfAlive(deps, casterId, noTarget)
    return resolveNamedPlayer(deps, room, casterId, casterFlags, noTarget, true, selector)
  }
  if (selector.kind === 'none') {
    if (delivery !== 'cast' || casterClass >= CARETAKER)
      return selfIfAlive(deps, casterId, noTarget)
    return { kind: 'rejected', message: supportMessage(spell, 'selfForbidden') }
  }
  return resolveNamedPlayer(deps, room, casterId, casterFlags, noTarget, false, selector)
}
