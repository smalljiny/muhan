import type { CreatureInstance, RoomNode } from 'shared'
import type { ItemDelivery } from '../magic/castContext.js'
import type { Caster } from '../magic/caster.js'
import type { DebuffCastRule } from '../magic/debuffSpells.js'
import { passesKnowledgeGate, passesManaGate } from '../magic/gate.js'
import { hasFlag } from '../world/door.js'
import { eucKrByteLength } from '../world/eucKrByteLength.js'
import { F_ISSET, MMALES, MUNKIL } from '../world/hexFlags.js'
import { RSUVIV } from '../world/moveGates.js'
import {
  SPELL_NOT_WIRED_MESSAGE,
  type CastGateRejection,
  type CastTargetDeps,
  type CastTargetSelector,
} from './castGates.js'
import { ITEM_PRE_GATE_PASS, rejectItemPreGate, type ItemPreGateResult } from './itemPreGates.js'

/**
 * 디버프 주문 게이트 ⑧과 대상 해석 — 스펙 §3.1·§3.4(G2). 둘 다 **부작용 없는** 순수 함수다(마나·rng·몬스터 불변).
 *
 * 게이트 ⑧(`checkDebuffGates`)은 `DEBUFF_CAST_RULES` 행의 `gateOrder` 순서로 마나·습득·클래스 하한·대련장을
 * 판정하고 첫 실패의 주문별 원문을 돌려준다. ⑦ class 0 거부는 공격 경로(`offensive_spell`) 전용이라 여기에 없다
 * (magic1.c:90-94, D4).
 *
 * 대상 해석(`resolveDebuffTarget`)은 행의 `lookup`(몬스터 먼저·사람 먼저)을 따른다.
 *
 *   - D2: 공격 경로의 `playerTarget`(castGates.ts)은 없음 문구를 "그런 것은 여기에 존재하지 않습니다."로 고정한다.
 *     공격 경로 문구를 바꾸지 않으려고 판정 구조(미해석·자기 → 없음, 다른 사람 → `player`)만 재사용해 디버프용
 *     갈래를 이 모듈에 따로 둔다. 없음 문구는 주문별 원문(`rule.messages.notFound`)이다.
 *     사람 대상에는 동의 게이트(안전지대·선악·패거리)가 없다(pvp-spell-debuff-opening D5 — 원본 여섯 함수에 없다).
 *   - D3: 대상 없음(`none`)은 오라클의 자기 시전 분기(`cmnd->num == 2`)다. 포트는 자기 대상 디버프를 다루지 않으므로
 *     게이트 ⑥ 미연결 문구로 거부한다.
 *   - D5 (loud divergence): 원본 백치술은 몬스터 탐색에서 `find_crt(…, cmnd->str[2], cmnd->str[2])`로 서수 인자
 *     자리에 문자열 포인터를 넘긴다(magic7.c:497-498). `find_crt`(creature.c:29-60)는 `match == val`일 때만
 *     찾으므로 as-shipped 백치술은 몬스터를 찾지 못하고 항상 없음 문구를 낸다. 포트는 형제 함수 다섯 곳과 같이
 *     서수를 넘기는 **고친 동작**으로 몬스터를 찾는다.
 *   - D7: MUNKIL 문구의 대명사는 몬스터 MMALES 비트(mtype.h:423)로 "그"/"그녀"를 고른다
 *     (magic3.c:759-764, magic8.c:263-267·:384-388·:522-526).
 *   - 몬스터 먼저 4종의 이름 질의 사람 탐색은 `strlen(cmnd->str[2]) < 3`이면 없음이다(pvp-spell-debuff-opening D8,
 *     magic3.c:751, magic8.c:256·377·515). EUC-KR 바이트 길이라 ASCII 2자·한글 1자는 없음이다. 사람 먼저 2종과
 *     id 지목은 검사하지 않는다.
 *   - 몬스터 리졸버의 가시성 게이트(PDINVI·MINVIS)는 기존 리졸버 그대로다. `flags`는 시전자 P-flag 합성 스냅샷이다.
 *   - `playerFirst`(이혼대법·백치술)는 원본이 자기 검사 없이 자기 자신을 플레이어 대상으로 처리한다
 *     (magic8.c:727-740·magic7.c:491-504). 자기 대상 디버프가 범위 밖이므로 미연결 문구로 거부한다
 *     (pvp-spell-debuff-opening D9).
 */

/** 디버프 게이트 ⑧ 결과 — 통과 또는 주문별 거부 문구. */
export type DebuffGateResult = { readonly ok: true } | CastGateRejection

type DebuffGateStep = DebuffCastRule['gateOrder'][number]

/**
 * 표에서 단계 문구를 꺼낸다. 비어 있으면 표 조립 오류이므로 빈 문구로 흘리지 않고 던진다(`supportMessage` 선례).
 * CAST 게이트 ⑧과 아이템 사전 게이트(`checkDebuffItemPreGates`)가 같은 문구를 쓴다.
 */
export function debuffGateMessage(rule: DebuffCastRule, step: DebuffGateStep): string {
  const message = rule.messages[step]
  if (message === undefined) {
    throw new Error(`DEBUFF_CAST_RULES ${rule.spellNo}: messages.${step}가 없다`)
  }
  return message
}

/** 클래스 하한 — `class >= minClass`면 통과(`class < SUB_DM`·`class < DM` 거부의 이식). */
function passesMinClass(caster: Caster, rule: DebuffCastRule): boolean {
  if (rule.minClass === undefined) {
    throw new Error(`DEBUFF_CAST_RULES ${rule.spellNo}: class 단계에 minClass가 없다`)
  }
  return caster.class >= rule.minClass
}

/**
 * 한 단계를 통과하는지 판정한다(순수). CAST 게이트 ⑧과 아이템 사전 게이트가 같은 술어를 쓴다(`passesSupportStep`
 * 선례).
 */
export function passesDebuffStep(
  caster: Caster,
  rule: DebuffCastRule,
  room: Pick<RoomNode, 'flags'>,
  step: DebuffGateStep,
): boolean {
  switch (step) {
    case 'mana':
      return passesManaGate(caster.mpCurrent, rule.manaCost)
    case 'knowledge':
      return passesKnowledgeGate(caster, rule.spellNo)
    case 'class':
      return passesMinClass(caster, rule)
    case 'arena':
      return !hasFlag(room.flags, RSUVIV)
  }
}

/**
 * 디버프 게이트 ⑧ — `rule.gateOrder` 순서로 판정하고 첫 실패 문구를 돌려준다(순수 — MP 불변).
 * 배열에 없는 단계는 판정하지 않는다(백치술은 마나 단계가 없어 마나 0이어도 통과한다).
 */
export function checkDebuffGates(
  caster: Caster,
  rule: DebuffCastRule,
  room: Pick<RoomNode, 'flags'>,
): DebuffGateResult {
  for (const step of rule.gateOrder) {
    if (!passesDebuffStep(caster, rule, room, step)) {
      return { ok: false, message: debuffGateMessage(rule, step), passedWait: false }
    }
  }
  return { ok: true }
}

/**
 * 디버프 아이템 사전 게이트(D11·D13 확장) — 행의 `itemPreGates`를 순서대로 판정해 첫 거부 문구를 돌려준다.
 *
 * 명령 핸들러(읽어·zap·사용)가 분류·대상 해석 직후, 부수효과(대기 기록·은신 해제·튕김·명령 단계 spell_fail) 전에
 * 부른다. 거부면 아이템을 소비하지 않는다. 원본 위치는 주문 함수 안(명령 단계 부수효과 뒤)이지만 how 조건이 없는
 * 무작위 없는 거부라 사용자 결정(D13 확장)에 따라 앞당긴다. CAST 경로는 이 함수를 부르지 않는다(⑧이 맡는다).
 *
 * 순수 함수다 — rng를 받지 않고 마나를 건드리지 않는다. 클래스·대련장 술어와 문구는 CAST ⑧과 같다
 * (`passesDebuffStep`·`debuffGateMessage`). 두루마리 거부 칸은 두루마리일 때만 걸린다.
 */
export function checkDebuffItemPreGates(
  rule: DebuffCastRule,
  delivery: ItemDelivery,
  caster: Caster,
  room: Pick<RoomNode, 'flags'>,
): ItemPreGateResult {
  for (const step of rule.itemPreGates) {
    if (typeof step === 'object') {
      if (delivery === 'scroll') return rejectItemPreGate(step.message)
    } else if (!passesDebuffStep(caster, rule, room, step)) {
      return rejectItemPreGate(debuffGateMessage(rule, step))
    }
  }
  return ITEM_PRE_GATE_PASS
}

// ── 대상 해석 ──────────────────────────────────────────────────────────────────

/** 디버프 대상 해석 결과 — 몬스터 1마리, 다른 사람 1명 또는 거부 문구. */
export type DebuffTargetResult =
  | { readonly kind: 'creature'; readonly creature: CreatureInstance }
  | { readonly kind: 'player'; readonly characterId: string }
  | { readonly kind: 'rejected'; readonly message: string }

function rejectTarget(message: string): DebuffTargetResult {
  return { kind: 'rejected', message }
}

function notFound(rule: DebuffCastRule): DebuffTargetResult {
  return rejectTarget(rule.messages.notFound)
}

/** MUNKIL 거부 문구 — `munkil` 종류별 원문에 MMALES 대명사를 끼운다(D7). */
function munkilMessage(kind: 'harm' | 'spell', creature: CreatureInstance): string {
  const pronoun = F_ISSET(creature.flags, MMALES) ? '그' : '그녀'
  return kind === 'harm'
    ? `당신은 ${pronoun}를 해칠수 없습니다.`
    : `당신은 ${pronoun}에게 주술을 걸 수 없습니다.`
}

/** 몬스터 대상 — 행에 `munkil`이 있으면 MUNKIL을 거부한다(없으면 보지 않는다 — 이혼대법·백치술). */
function creatureTarget(rule: DebuffCastRule, creature: CreatureInstance): DebuffTargetResult {
  if (rule.munkil !== undefined && F_ISSET(creature.flags, MUNKIL)) {
    return rejectTarget(munkilMessage(rule.munkil, creature))
  }
  return { kind: 'creature', creature }
}

/**
 * 몬스터 먼저(혼동·실명·공포·봉합구)의 사람 후보 판정 — 미해석·자기·이름 질의 3바이트 미만은 없음, 다른 사람은
 * `player`다(magic3.c:750-751, magic8.c:256·377·515). 길이 검사는 이름 질의(`query`)가 있을 때만 한다.
 */
function creatureFirstPlayer(
  rule: DebuffCastRule,
  playerId: string | undefined,
  casterId: string,
  query?: string,
): DebuffTargetResult {
  const tooShort = query !== undefined && eucKrByteLength(query) < 3
  if (playerId === undefined || playerId === casterId || tooShort) return notFound(rule)
  return { kind: 'player', characterId: playerId }
}

/** 사람 먼저(이혼대법·백치술)의 해석된 사람 판정 — 자기면 미연결 문구(D9), 다른 사람은 `player`(길이 검사 없음). */
function playerFirstPlayer(playerId: string, casterId: string): DebuffTargetResult {
  if (playerId === casterId) return rejectTarget(SPELL_NOT_WIRED_MESSAGE)
  return { kind: 'player', characterId: playerId }
}

/** 몬스터 먼저 — 몬스터 리졸버 → (없으면) 사람 리졸버. */
function resolveCreatureFirst(
  deps: CastTargetDeps,
  room: RoomNode,
  casterId: string,
  flags: string,
  rule: DebuffCastRule,
  selector: Exclude<CastTargetSelector, { readonly kind: 'none' }>,
): DebuffTargetResult {
  switch (selector.kind) {
    case 'creature': {
      const creature = deps.resolveRoomCreatureById(room, selector.instanceId, flags)
      return creature === undefined ? notFound(rule) : creatureTarget(rule, creature)
    }
    case 'player':
      return creatureFirstPlayer(
        rule,
        deps.resolveRoomPlayerById(room, selector.characterId, { characterId: casterId, flags }),
        casterId,
      )
    case 'name': {
      const creature = deps.resolveRoomCreature(room, selector.query, flags, selector.ordinal)
      if (creature !== undefined) return creatureTarget(rule, creature)
      return creatureFirstPlayer(
        rule,
        deps.resolveRoomPlayer(
          room,
          selector.query,
          { characterId: casterId, flags },
          selector.ordinal,
        ),
        casterId,
        selector.query,
      )
    }
  }
}

/** 사람 먼저 — 사람 리졸버(해석되면 다른 사람은 `player`, 자기는 미연결 문구) → (없으면) 몬스터 리졸버. */
function resolvePlayerFirst(
  deps: CastTargetDeps,
  room: RoomNode,
  casterId: string,
  flags: string,
  rule: DebuffCastRule,
  selector: Exclude<CastTargetSelector, { readonly kind: 'none' }>,
): DebuffTargetResult {
  switch (selector.kind) {
    case 'creature': {
      const creature = deps.resolveRoomCreatureById(room, selector.instanceId, flags)
      return creature === undefined ? notFound(rule) : creatureTarget(rule, creature)
    }
    case 'player': {
      const playerId = deps.resolveRoomPlayerById(room, selector.characterId, {
        characterId: casterId,
        flags,
      })
      return playerId === undefined ? notFound(rule) : playerFirstPlayer(playerId, casterId)
    }
    case 'name': {
      const viewer = { characterId: casterId, flags }
      const playerId = deps.resolveRoomPlayer(room, selector.query, viewer, selector.ordinal)
      if (playerId !== undefined) return playerFirstPlayer(playerId, casterId)
      // D5 — 원본 백치술은 여기서 서수 자리에 문자열을 넘겨 몬스터를 못 찾는다. 포트는 서수를 그대로 넘긴다.
      const creature = deps.resolveRoomCreature(room, selector.query, flags, selector.ordinal)
      return creature === undefined ? notFound(rule) : creatureTarget(rule, creature)
    }
  }
}

/**
 * 디버프 대상을 해석한다(부작용 없음) — 스펙 §3.4 표.
 *
 *   - `none` → 미연결 문구로 거부(D3). 리졸버를 부르지 않는다.
 *   - `creature`(id) → id 몬스터 리졸버만. 미해석이면 주문별 없음 문구.
 *   - `creatureFirst`: `name`은 몬스터 → 사람(3바이트 미만 질의는 없음), `player`는 미해석·자기면 없음·다른
 *     사람이면 `player`. MUNKIL 검사.
 *   - `playerFirst`: `name`은 사람 → 몬스터, `player`는 미해석이면 없음. 해석된 사람이 자기면 미연결 문구(D9),
 *     다른 사람이면 `player`. MUNKIL을 보지 않는다.
 */
export function resolveDebuffTarget(
  deps: CastTargetDeps,
  room: RoomNode,
  casterId: string,
  flags: string,
  rule: DebuffCastRule,
  selector: CastTargetSelector,
): DebuffTargetResult {
  if (selector.kind === 'none') return rejectTarget(SPELL_NOT_WIRED_MESSAGE)
  return rule.lookup === 'creatureFirst'
    ? resolveCreatureFirst(deps, room, casterId, flags, rule, selector)
    : resolvePlayerFirst(deps, room, casterId, flags, rule, selector)
}
