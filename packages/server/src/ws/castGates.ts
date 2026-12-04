import {
  ospellOf,
  spellByName,
  type CreatureInstance,
  type OspellEntry,
  type RoomNode,
} from 'shared'
import { F_ISSET, MUNKIL, PBLIND, PSILNC } from '../world/hexFlags.js'
import type { RoomCreatureResolver, RoomPlayerResolver } from '../world/roomTargetResolvers.js'
import { hasFlag } from '../world/door.js'
import { RNOMAG } from '../world/roomFlags.js'
import { PLAYER_TARGET_REJECT } from '../combat/pvp.js'
import type { Caster } from '../magic/caster.js'
import { evaluateGate } from '../magic/gate.js'

/**
 * 주문 시전 사전 게이트 — 스펙 §3.3 ①~⑧을 오라클 `cast()`(magic1.c:23-115)·`offensive_spell`
 * (magic1.c:835-843) 순서로 평가하는 **부작용 없는** 함수다. 첫 실패에서 멈추고 사람용 문구를 돌려준다.
 *
 * 순서가 곧 계약이다(각 거부는 앞선 게이트를 모두 통과한 입력에서만 나온다):
 *   ① PBLIND → ② PSILNC → ③ 주문명 해석 → ④ 방 RNOMAG → ⑤ 대기시간 → ⑥ 비-공격 주문(D16)
 *   → ⑦ class 0(D8) → ⑧ 마나·습득(`evaluateGate`, 순수 — 마나 미소비).
 *
 * 단계 분리: `checkSpellGates`(①~⑥)는 시전자 전투상태 없이 판정하고, `checkCasterGates`(⑦·⑧)는 조립된
 * 시전자를 읽는다. 핸들러는 ①~⑥ 통과 뒤에만 전투상태를 조립한다. `checkCastGates`는 둘의 합성이다.
 *
 * 오라클의 `F_CLR(ply_ptr, PHIDDN)`(magic1.c:86 — 대기시간 통과 뒤 은신 해제)은 부작용이라 여기서 하지 않는다.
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

/** 게이트 결과 — 통과면 해석된 주문번호와 공격 주문 파라미터를 싣는다. */
export type CastGateResult =
  | { readonly ok: false; readonly message: string }
  | { readonly ok: true; readonly spellNo: number; readonly osp: OspellEntry }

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
  // ⑥ 포트 신규(D1) — 비-공격 주문은 이 토픽 범위 밖이다.
  notOffensive: '아직 쓸 수 없는 주문입니다.',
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

function reject(message: string): CastGateResult {
  return { ok: false, message }
}

/** 시전 사전 게이트 ①~⑧을 순서대로 평가한다(순수 — 입력·시전자 MP 불변). ①~⑥ → ⑦·⑧의 합성이다. */
export function checkCastGates(input: CastGateInput): CastGateResult {
  const spell = checkSpellGates(input)
  if (!spell.ok) return spell
  return checkCasterGates(input.caster, spell.spellNo, spell.osp)
}

/** 게이트 ①~⑥ — 시전자 전투상태 없이 판정한다(순수). 통과면 해석된 주문번호와 공격 주문 파라미터를 싣는다. */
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

  // ⑤ 대기시간 — 오라클은 `t < i`만 거부한다(같으면 통과, magic1.c:77-84).
  //    남은 시간은 올림한 정수 초로 안내한다(소수 입력 방어 — 오라클 time()은 정수 초).
  if (now < nextCastAt) return reject(pleaseWaitMessage(Math.ceil(nextCastAt - now)))

  // ⑥ 비-공격 주문 — 마나 비용이 정의되지 않아 ⑧을 평가할 수 없으므로 ⑦·⑧보다 먼저 본다(D16).
  const osp = ospellOf(spellNo)
  if (osp === undefined) return reject(CAST_GATE_MESSAGES.notOffensive)

  return { ok: true, spellNo, osp }
}

/**
 * 게이트 ⑦·⑧ — 조립된 시전자를 읽는다(순수 — MP 불변). `spellNo`·`osp`는 `checkSpellGates` 통과 결과다.
 * 통과면 같은 `spellNo`·`osp`를 그대로 돌려준다.
 */
export function checkCasterGates(
  caster: Caster,
  spellNo: number,
  osp: OspellEntry,
): CastGateResult {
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

  return { ok: true, spellNo, osp }
}

// ── 대상 해석 ──────────────────────────────────────────────────────────────────

/** 대상 해석 결과 — 자기대상·몬스터 대상·거부(문구). */
export type CastTargetResult =
  | { readonly kind: 'self' }
  | { readonly kind: 'creature'; readonly creature: CreatureInstance }
  | { readonly kind: 'rejected'; readonly message: string }

/** 대상 해석에 쓰는 방 스코프 리졸버 seam(공격 핸들러와 같은 인스턴스를 받는다). */
export interface CastTargetDeps {
  readonly resolveRoomCreature: RoomCreatureResolver
  readonly resolveRoomPlayer: RoomPlayerResolver
}

/** 대상 해석 거부 문구 — 스펙 §3.3 대상 해석 표 원문 그대로. */
const CAST_TARGET_MESSAGES: Record<'playerTarget' | 'notFound' | 'unkillable', string> = {
  // D2 — 근접 공격 거부와 같은 단일 출처 문구.
  playerTarget: PLAYER_TARGET_REJECT,
  // magic1.c:1034-1036 — 자기 자신 지목·둘 다 없음(D15).
  notFound: '그런 것은 여기에 존재하지 않습니다.',
  // magic1.c:1042-1046 — 성별 플래그가 없어 대명사는 "그것"으로 고정한다(D12).
  unkillable: '당신은 그것을 공격할 수 없습니다.',
}

/**
 * 시전 대상을 해석한다(부작용 없음) — 오라클 `offensive_spell`(magic1.c:1020-1046) 순서.
 *
 *   - `target` 없음 → 자기대상(리졸버를 부르지 않는다).
 *   - 몬스터를 **먼저** 찾고, 없으면 플레이어를 찾는다(:1026-1039). 몬스터가 MUNKIL이면 거부한다.
 *   - 플레이어가 자기 자신이면(`crt_ptr == ply_ptr`) 없음으로 처리한다(D15). 포트 플레이어 리졸버는
 *     자기 제외를 하지 않으므로(`roomTargetResolvers.ts` 헤더 경계 2) 여기서 뺀다.
 *   - 다른 플레이어는 PvP 경로가 없어 거부한다(D2).
 *
 * 오라클의 `strlen(query) < 2` 플레이어 거부(:1035)는 스펙 대상 표에 없어 두지 않는다 — 1글자 질의로
 * 다른 플레이어가 지목되면 없음 대신 D2 거부 문구가 나간다(근접 공격 핸들러와 같은 경계).
 * MMGONL·MENONL은 검사하지 않는다 — 오라클 공격 주문은 마법만 통하는 몬스터에 통하는 것이 원 의도다(D14).
 * `flags`는 시전자 P-flag 합성 스냅샷으로, 몬스터 리졸버의 가시성 게이트(PDINVI)에 쓰인다.
 */
export function resolveCastTarget(
  deps: CastTargetDeps,
  room: RoomNode,
  actorId: string,
  flags: string,
  target?: string,
  ordinal?: number,
): CastTargetResult {
  if (target === undefined) return { kind: 'self' }

  const creature = deps.resolveRoomCreature(room, target, flags, ordinal)
  if (creature !== undefined) {
    if (F_ISSET(creature.flags, MUNKIL)) {
      return { kind: 'rejected', message: CAST_TARGET_MESSAGES.unkillable }
    }
    return { kind: 'creature', creature }
  }

  const playerId = deps.resolveRoomPlayer(room, target, ordinal)
  if (playerId === undefined || playerId === actorId) {
    return { kind: 'rejected', message: CAST_TARGET_MESSAGES.notFound }
  }
  return { kind: 'rejected', message: CAST_TARGET_MESSAGES.playerTarget }
}
