import {
  SPELL_NO,
  spellByNo,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { applyVitals } from '../../combat/applyVitals.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { BuffCastRule } from '../../magic/buffSpells.js'
import { castBuff, type BuffCastResult } from '../../magic/castBuff.js'
import { isBuffActive } from '../../magic/spellDuration.js'
import { toCaster, type Caster } from '../../magic/caster.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isFightingInRoom } from '../../world/moveGates.js'
import { applyBuffEffect } from '../applyBuffEffect.js'
import { checkBuffGates, resolveBuffTarget } from '../buffCastGates.js'
import type { CastTargetSelector } from '../castGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorRefFor, broadcastToObservers } from '../observerBroadcast.js'
import { createPlayerTargetDeps, type PlayerTargetDeps } from '../playerTargetGates.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import {
  buildBuffCastEvent,
  buildBuffObservedEvent,
  buildBuffReceivedEvent,
  type ResolvedBuffTarget,
} from './castEvents.js'

/** 버프 시전 경로 의존 — cast 핸들러 seam의 부분집합이다(원장·사망 seam·벽시계·투명 해제는 쓰지 않는다). */
export type CastBuffDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'resolveRoomPlayer'
  | 'resolveRoomPlayerById'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'rng'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'presence'
  | 'logger'
>

/**
 * 버프 시전 경로 입력 — `cast.ts`가 게이트 ①~⑥(`kind: 'buff'`)을 통과시킨 뒤 넘긴다. 시각·플래그·방·등록 상태는
 * cast 핸들러가 명령당 1회 읽은 값을 그대로 쓴다(`DebuffCastInput` 선례).
 */
export interface BuffCastInput {
  readonly command: Extract<ClientCommand, { readonly type: 'progress:cast' }>
  readonly casterId: string
  readonly live: LiveCharacter
  /** 시전자 P-flag 합성 스냅샷(은신 해제 뒤 값). 플레이어 리졸버 투명 게이트의 관찰자 쪽 인자다. */
  readonly flags: string
  readonly room: RoomNode
  /** cast 핸들러가 1회 읽은 절대 틱(`deps.now()`). */
  readonly now: number
  /** 게이트 ⑤에 쓴 등록 전투상태(미등록이면 undefined). 조립 carry로 이어받는다. */
  readonly registered: PlayerCombatState | undefined
  readonly rule: BuffCastRule
  /** cast 핸들러가 와이어 대상 필드에서 1회 접은 지목(`castTargetSelectorOf`). */
  readonly selector: CastTargetSelector
}

const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'

/**
 * 버프 14종(발광·수호진·성현진·은둔법·은둔감지술·주문감지술·부양술·방열진·비상술·보마진·선악감지·방한진·
 * 수생술·지방호) 시전 경로 팩토리 — #229 스펙 §3.4 1~8단계.
 *
 * 1. 전투상태 순수 조립(등록 상태 carry) → `checkBuffGates`(⑧, 마나 → 습득. 클래스 게이트 없음 D3).
 * 2. `resolveBuffTarget`(자기·같은 방 플레이어, 시전자에게 투명한 사람은 없음 — 스펙 §3.5·§3.9).
 *    1·2단계 거부는 레지스트리·MP·버프·대기시간을 건드리지 않고 굴림도 없다 — `error{rule_rejected}`(id 반향).
 * 3. `combatRegistry.register(state)` → `castBuff`(spell_fail → 은둔법 전투 검사 → 마나 차감 → 효과). `inCombat`은
 *    방 몬스터 `enemies`에 시전자가 있는지(`isFightingInRoom`, 이동·도망 전투 판정과 같은 술어)의 사전 계산값이다
 *    (은둔법만 읽는다, magic3.c:439-447).
 * 4. `rejected`(은둔법 전투 중)는 마나가 그대로라 반영할 것이 없다 — `error{rule_rejected}`를 돌려준다. spell_fail
 *    굴림 1회는 이미 썼다(오라클과 같다).
 * 5. 통지(`applied`만, **효과 반영 전**): 관찰자 `magic:buffObserved`(시전자·player 대상이 투명하게 보이는 관찰자
 *    제외, 대상은 `alsoExclude`) → 타인 시전이면 대상 `magic:buffReceived`(시전자가 대상에게 투명하면 actor
 *    `null`, D20). 반영 전에 보내는 이유는 오라클 은둔법이 문구 뒤에 PINVIS를 켜기 때문이다(magic3.c:472→480,
 *    :528→531) — 이 시점에는 대상이 아직 투명이 아니라 은둔법 자신의 시전 통지는 걸러지지 않는다.
 * 6. 반영(`applied`): `applyBuffEffect`(buffs만 옮겨 쓰고 전투상태 재조립, D8). 은둔법이면 이어서 대상의
 *    `concealed`를 투명을 못 보는 관찰자에게만(audience `'invisibleTo'`) 보낸다(스펙 §3.9, PD7). 반영 전 대상이
 *    이미 활성 투명이었으면(재시전) 보내지 않는다 — 그 관찰자 목록에 이미 없는 사람의 이름을 내지 않는다.
 * 7. 시전자 반영: 재조회 → `applyVitals`(MP) → (`applied`) 다시 읽은 등록 상태에 `nextCastAt = now +
 *    spellCooldownSeconds(class)` → `liveRegistry.register` → `refreshCombatState` → `markCharacterDirty` 1회.
 *    시전자 = 대상이면 6단계 결과(buffs)를 재조회해 그 위에 MP를 쓴다 — 문서 한 벌에 둘 다 실린다.
 * 8. 반환 `[magic:cast(buffed|failed), character:stats]`.
 *
 * ## 결과별 대기시간 (D7, magic1.c:104-112)
 * `cast()`는 주문 함수가 1을 돌려줄 때만 LT_SPELL을 건다. spell_fail·전투 중 거부는 0을 돌려주므로 `applied`에만
 * `nextCastAt`을 쓴다. `failed`는 마나만 잃고 `rejected`·거부 갈래는 마나도 그대로다.
 *
 * ## 공격·디버프 경로와 다른 점
 * - 영역 성장·적대 등록·`world:room`이 없다 — 버프는 `offensive_spell`의 `addrealm`도, 몬스터 적대도 거치지 않는다.
 * - 투명(PINVIS)을 풀지 않는다(D9) — 원본 버프 14종 함수에 `F_CLR(ply_ptr, PINVIS)`가 없다(§3.1.4).
 * - 대상에게 `character:stats`를 보내지 않는다 — 버프는 스탯 스냅샷 필드를 바꾸지 않는다(D8).
 */
export function createCastBuff(
  deps: CastBuffDeps,
): (input: BuffCastInput) => ServerEvent | readonly ServerEvent[] {
  const targetDeps = createPlayerTargetDeps(deps)
  return (input) => {
    const { command, casterId, room, now, rule } = input

    // 1·2. 조립 → 게이트 ⑧ → 주문명 → 대상 해석(부작용 없음).
    const resolved = resolveBuff(targetDeps, deps, input)
    if (!resolved.ok) return resolved.error
    const { state, caster, spellName, target, targetCharacter } = resolved

    // 3. 등록 → 실행(마나 write-through).
    deps.combatRegistry.register(state)
    const result = castBuff(caster, rule, targetCharacter, {
      now,
      delivery: 'cast',
      room,
      rng: deps.rng,
      inCombat: isFightingInRoom(room, casterId),
    })

    // 4. 은둔법 전투 중 거부 — 마나·대기시간 불변.
    if (result.kind === 'rejected') {
      return makeErrorEvent('rule_rejected', result.message, command.id)
    }

    // 5·6. 통지(반영 전) → 대상 반영 → (은둔법) concealed.
    if (result.kind === 'applied') applyBuffed(deps, input, { spellName, target, result })

    // 7·8. 시전자 반영 → 응답.
    const finalLive = finishBuffCaster(deps, input, state, result)
    if (finalLive === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)
    return [
      buildBuffCastEvent(spellName, rule, result, target),
      characterStatsEvent(finalLive.character, now),
    ]
  }
}

/** 1·2단계 결과 — 거부(응답 이벤트) 또는 실행에 필요한 조립 상태·시전자 어댑터·주문명·대상. */
type ResolvedBuff =
  | { readonly ok: false; readonly error: ServerEvent }
  | {
      readonly ok: true
      readonly state: PlayerCombatState
      /** `state`에 write-through 되는 어댑터 — 게이트와 실행이 같은 인스턴스를 쓴다. */
      readonly caster: Caster
      readonly spellName: string
      readonly target: ResolvedBuffTarget
      /** 효과 핸들러 입력 — 자기면 시전자 입력 문서, 타인이면 대상 라이브 문서. */
      readonly targetCharacter: Character
    }

/**
 * 1·2단계 — 전투상태 순수 조립 → `checkBuffGates`(⑧) → 주문명 조회 → `resolveBuffTarget`(부작용 없음).
 * 거부는 `error{rule_rejected}`(id 반향)다. 타인 대상 문서는 해석이 라이브 등록을 확인한 직후에 읽는다.
 */
function resolveBuff(
  targetDeps: PlayerTargetDeps,
  deps: CastBuffDeps,
  input: BuffCastInput,
): ResolvedBuff {
  const { command, casterId, room, rule } = input
  const state = assemblePlayerCombatState(
    input.live,
    input.flags,
    input.registered === undefined ? undefined : toCarry(input.registered),
  )
  const caster = toCaster(state)
  const gate = checkBuffGates(caster, rule)
  if (!gate.ok) return rejected('rule_rejected', gate.message, command.id)
  const spellName = spellByNo(rule.spellNo)?.koreanName
  if (spellName === undefined) {
    return rejected('internal', '주문 카탈로그 항목을 찾을 수 없습니다', command.id)
  }
  const target = resolveBuffTarget(targetDeps, room, casterId, input.flags, rule, input.selector)
  if (target.kind === 'rejected') return rejected('rule_rejected', target.message, command.id)
  const targetCharacter =
    target.kind === 'self'
      ? input.live.character
      : deps.liveRegistry.get(target.characterId)?.character
  if (targetCharacter === undefined) {
    return rejected('rule_rejected', rule.messages.notFound, command.id)
  }
  return { ok: true, state, caster, spellName, target, targetCharacter }
}

function rejected(
  code: 'rule_rejected' | 'internal',
  message: string,
  correlationId: string | undefined,
): ResolvedBuff {
  return { ok: false, error: makeErrorEvent(code, message, correlationId) }
}

/** 5·6단계 입력 — 주문명·해석된 대상·적용 결과. */
interface BuffApplication {
  readonly spellName: string
  readonly target: ResolvedBuffTarget
  readonly result: Extract<BuffCastResult, { readonly kind: 'applied' }>
}

/**
 * 5·6단계(applied) — 반영 전 통지 → `applyBuffEffect` → (은둔법이고 반영했으며 반영 전 대상이 활성 투명이
 * 아니었으면) 대상의 `concealed`를 투명을 못 보는 관찰자에게. 어느 송신도 던지지 않는다.
 */
function applyBuffed(deps: CastBuffDeps, input: BuffCastInput, app: BuffApplication): void {
  const { casterId, room, now, rule } = input
  const targetId = app.target.kind === 'self' ? casterId : app.target.characterId
  notifyBuff(deps, input, app, targetId)
  // 반영 전 대상 문서로 판정한다 — 이미 활성 투명이면 감지 없는 관찰자 목록에 없으므로 concealed는 목록 델타가
  // 아니고 이름만 샌다.
  const before = deps.liveRegistry.get(targetId)?.character
  const wasInvisible = before !== undefined && isBuffActive(before, SPELL_NO.SINVIS, now)
  const applied = applyBuffEffect(deps, targetId, app.result.target, now, casterId)
  if (applied && rule.effect === 'invisibility' && !wasInvisible) {
    deps.presence.broadcastVisibility(room, { characterId: targetId }, 'concealed', 'invisibleTo')
  }
}

/**
 * 5단계 — 관찰자 `magic:buffObserved`(시전자·player 대상이 투명하게 보이는 관찰자 제외, 대상은 따로 받으므로
 * `alsoExclude`) → 타인 시전이면 대상 `magic:buffReceived` 1건(수신자별 `actorRefFor`, D20). 대상 통지는
 * `isolateCall`로, 관찰자 통지는 하위 단계별로 격리하는 `broadcastToObservers`로 보낸다.
 */
function notifyBuff(
  deps: CastBuffDeps,
  input: BuffCastInput,
  app: BuffApplication,
  targetId: string,
): void {
  const { casterId, room, rule } = input
  const { spellName, target } = app
  const other = target.kind === 'player' ? [targetId] : []
  broadcastToObservers(deps, room, casterId, {
    observed: (name) =>
      buildBuffObservedEvent({ characterId: casterId, name }, spellName, rule.effect, target),
    killed: false,
    logFields: other.length > 0 ? { casterId, targetId } : { casterId },
    alsoExclude: other,
    subjectIds: other,
  })
  if (target.kind === 'self') return
  const casterRef = { characterId: casterId, name: input.live.character.name }
  isolateCall(
    safeLogError(deps.logger),
    { targetId, casterId },
    '버프 대상 통지 송신 실패 — 송신만 건너뛴다',
    () =>
      deps.sendToCharacter(
        targetId,
        buildBuffReceivedEvent(
          actorRefFor(deps.resolveActorFlags, casterRef, targetId),
          spellName,
          rule.effect,
        ),
      ),
  )
}

/**
 * 7단계 — 시전자 라이브 재조회 → `applyVitals`(MP) → (applied) 다시 읽은 등록 상태에 `nextCastAt` →
 * `liveRegistry.register` → `refreshCombatState` → `markCharacterDirty` 1회. 재조회에 실패하면 아무것도 쓰지 않고
 * undefined를 돌려준다(대상 반영은 이미 끝난 부분 반영 상태 — attack 선례).
 */
function finishBuffCaster(
  deps: CastBuffDeps,
  input: BuffCastInput,
  state: PlayerCombatState,
  result: Exclude<BuffCastResult, { readonly kind: 'rejected' }>,
): LiveCharacter | undefined {
  const { casterId, now } = input
  const relive = deps.liveRegistry.get(casterId)
  if (relive === undefined) return undefined
  const character = applyVitals(relive.character, state)
  if (result.kind === 'applied') {
    // 재조립 前에 등록 상태에 쓴다 — 6단계 refresh가 등록 객체를 교체했을 수 있어 다시 읽는다.
    const registeredState = deps.combatRegistry.get(casterId) ?? state
    registeredState.nextCastAt = now + spellCooldownSeconds(state.class)
  }
  const nextLive = { ...relive, character }
  deps.liveRegistry.register(nextLive)
  refreshCombatState(deps, nextLive, now)
  deps.markCharacterDirty(casterId, character)
  return nextLive
}
