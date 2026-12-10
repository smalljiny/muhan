import {
  spellByNo,
  type ClientCommand,
  type CreatureInstance,
  type OspellEntry,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { projectRoomView } from '../../world/roomView.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { toCombatant } from '../../combat/combatant.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCaster } from '../../magic/caster.js'
import { castOffensiveAt, castOffensiveSelf } from '../../magic/castOffensive.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { applyRealmGrowth } from '../../magic/realmGrowth.js'
import {
  castTargetSelectorOf,
  checkCasterGates,
  checkSpellGates,
  resolveCastTarget,
} from '../castGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { notifyContributors } from '../notifyContributors.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import type { AttackHandlerDeps } from './attack.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { withOpenerAwards } from '../withOpenerAwards.js'
import { buildMagicCastEvent, buildMagicObservedEvent, type CastExecution } from './castEvents.js'
import { createCastBuff } from './castBuff.js'
import { createCastDebuff } from './castDebuff.js'
import { createCastSupport } from './castSupport.js'
import { castUnveil } from './castUnveil.js'
import { withLead } from '../invisibilityRelease.js'

/**
 * cast 핸들러 의존성 seam — attack 핸들러와 **같은 seam 집합**에 벽시계 하나를 더한다(스펙 §3.3 조립:
 * `castWiring`이 `attackDeps`의 사망 seam·원장·오프너 수집기·전투 레지스트리·방 송신기·리졸버를 그대로
 * 재사용한다). 공통 부분을 교차 타입으로 두어 두 핸들러의 seam 계약이 갈라지지 않게 한다. 각 seam의
 * 불변식(같은 인스턴스 공유·던지지 않는 송신기 등)은 `AttackHandlerDeps` JSDoc이 단일 출처다.
 */
export type CastHandlerDeps = AttackHandlerDeps & {
  /**
   * epoch 초 벽시계 — 일일 판정(완치 일일 제한, #232) 전용이다. 대기시간·플래그는 부팅 기준 단조 틱
   * `now`를 쓴다. 두 시계를 섞지 않는다(D8).
   */
  readonly wallClockSec: () => number
}

/** 몬스터 대상 실행 — 오프너 범위 수집기를 이 호출에만 켜고 수령자 id를 `end()` 전에 복사한다. */
function castAtCreature(
  deps: CastHandlerDeps,
  state: PlayerCombatState,
  casterId: string,
  creature: CreatureInstance,
  cast: { readonly spellNo: number; readonly osp: OspellEntry },
  scene: { readonly room: RoomNode; readonly now: number },
): CastExecution {
  // 원장은 이 몬스터 전용이어야 한다(creatureLedgers.ts 헤더). 수집기는 이 호출에만 켠다.
  const { value: result, awardedIds } = withOpenerAwards(deps, () =>
    castOffensiveAt(toCaster(state), casterId, toCombatant(creature), cast.spellNo, cast.osp, {
      rng: deps.rng,
      room: scene.room,
      now: scene.now,
      fireCreatureDeath: deps.fireCreatureDeath,
      firePlayerDeath: deps.firePlayerDeath,
      ledger: deps.ledgers.for(creature.instanceId),
      gated: true,
    }),
  )
  // 기여자 통지 — 처치 시 사망 seam이 등록한 최신 문서로 시전자 외 수령자에게 1회씩(시전자는 응답으로 받는다).
  notifyContributors(deps, awardedIds, casterId, scene.now)
  return { kind: 'creature', creature, result }
}

/**
 * `progress:cast{spell, target?, ordinal?, instanceId?, characterId?, id?}` 명령 핸들러 팩토리(스펙 §3.2·§3.3).
 *
 * 단계: 사전 게이트 ①~⑧ → 대상 해석 → 전투상태 등록 → 실행(몬스터·자기) → 관찰자·기여자 통지 → 반영 → 응답.
 * 게이트 ⑥이 지원 주문(`kind: 'support'`)이면 여기서 `castSupport.ts`(`createCastSupport`)로 넘기고, 디버프
 * 주문(`kind: 'debuff'`)이면 `castDebuff.ts`(`createCastDebuff`)로 넘긴다(몬스터 대상 6종, #230). 버프 주문
 * (`kind: 'buff'`)이면 `castBuff.ts`(`createCastBuff`)로 넘긴다(자기·같은 방 플레이어 대상 14종, #229 — 투명을 풀지
 * 않는다, D9). 아래 설명은 공격 경로(`kind: 'offensive'`)에 대한 것이다.
 * 게임 규칙(마나 소비·spell_fail·피해·도술사 차단·적대 등록·사망)은 `magic/castOffensive`가, 게이트·대상
 * 해석은 `ws/castGates`(부작용 없음)가 담당한다. 핸들러는 라이브 상태 조회·결과 사상·되쓰기만 한다.
 *
 * ## 시각·플래그는 1회만 읽는다
 * `now()`를 1회 읽어 게이트 ⑤·실행·`nextCastAt` 계산·재조립에 같은 값을 쓴다. 단위는 attack 핸들러의 `now`
 * seam과 같은 절대 틱(1Hz = 초)이라 `spellCooldownSeconds`(초)를 그대로 더한다. 게이트·대상 단계의
 * P-flag는 `composeCharacterFlags`로 1회 합성한다. 반영 단계의 `refreshCombatState`는 스펙 §3.3 4단계대로
 * 같은 `now`로 다시 합성한다(영역 성장이 바뀐 문서로 전투상태를 재조립하는 단계다).
 *
 * ## 은신 해제 (#247, 스펙 §3.3)
 * 오라클 cast()는 ⑤ 대기 통과 직후 `F_CLR(PHIDDN)`(magic1.c:86)을 한다. 포트는 `checkSpellGates` 직후
 * `ok || passedWait`이면 `releaseStealth`로 푼다 — ①~⑤ 거부는 풀지 않고 ⑥ 미지원 주문 거부·⑦·⑧·대상 거부·
 * 성공(공격·지원 경로 모두)은 푼다. 이후 단계(조립·대상 해석·지원 경로)는 해제된 엔트리와 재합성 flags를 쓰고,
 * 관찰자 통지는 해제 뒤라 숨은 채로 시전자 이름이 방에 나가지 않는다.
 *
 * ## 투명 해제 (#229, 스펙 §3.8)
 * 오라클 `offensive_spell`은 마나·습득 게이트 뒤·대상 탐색 전에 PINVIS를 푼다(magic1.c:846-851). 포트도 ⑦·⑧
 * (`checkCasterGates`) 통과 직후·`resolveCastTarget` 전에 `castUnveil`(cause `'offensive'`)로 푼다 — ①~⑧ 거부는
 * 풀지 않고 대상 거부·성공은 푼다. 활성 투명이었으면 응답 첫 자리에 `world:unveiled`를 싣는다. 해제로 엔트리가
 * 바뀌면 같은 `now`로 flags를 다시 합성하고 같은 carry로 재조립해 전투상태에 PINVIS가 남지 않는다. 디버프
 * 4종은 `castDebuff.ts`가 같은 단계를 쓰고, 지원 경로는 풀지 않는다(D9).
 *
 * ## ①~⑥ 통과 뒤에만 조립하고, 게이트·대상을 통과한 뒤에만 등록한다
 * ①~⑥은 플래그·방·등록 상태의 `nextCastAt`(미등록 0)만으로 판정한다 — 조립(인벤토리 비례 비용)은 그 뒤다.
 * ⑦·⑧용 시전자는 `assemblePlayerCombatState`로 **순수 조립**한 상태에서 만든다(등록 상태가 있으면 hp·mp·
 * 대기시간을 carry로 이어받는다). 거부 갈래는 전투 레지스트리·몬스터를 건드리지 않고 시전 결과(HP·MP·영역·
 * 대기시간)를 문서에 쓰지 않는다(G2). 예외는 은신 해제 하나다 — ⑥ 이후 거부(⑦·⑧·대상 거부 포함)는 위 해제가
 * 이미 라이브 엔트리 교체·마킹·`revealed` 방송을 마친 뒤다.
 *
 * ## ★ 실행 뒤 라이브 엔트리를 다시 읽는다
 * 몬스터를 처치하면 사망 seam이 경험치를 올린 새 엔트리를 등록한다 — 시작 시점 `live`로 되쓰면 그
 * 경험치가 조용히 사라진다(attack.ts 헤더와 같은 불변식). 되쓰기 직전에 재조회한다.
 *
 * ## 반영 순서 (스펙 §3.3)
 * 재조회 → `applyVitals`(HP·MP) → (hit) `applyRealmGrowth` → (hit·self) 등록 상태 `nextCastAt = now +
 * spellCooldownSeconds(class)` → `liveRegistry.register` → `refreshCombatState`(`toCarry`가 `nextCastAt`을
 * 이어받는다) → `markCharacterDirty` 1회. `failed`·`mage-only`는 대기시간을 걸지 않는다(D6).
 *
 * 반환:
 *   - 성공 → `[magic:cast, character:stats]`, 처치면 `world:room`을 세 번째로 덧붙인다. correlationId 없음.
 *     활성 투명을 풀었으면 성공·대상 거부 응답 맨 앞에 `world:unveiled`가 붙는다(#229).
 *   - 관찰자(시전자 제외)는 `hit`·`self`에서만 `magic:observed`(처치면 뒤이어 `world:room`)를 받는다.
 *   - 게이트·대상 거부 → `error{rule_rejected}`(id 반향). 라이브 미등록·방 미해석·재조회 실패 → `error{internal}`.
 *   - 대상 필드가 둘 이상(스키마 refine이 막아 라이브 도달 불가) → `error{bad_payload}`. 시각·라이브 조회 전에 끊는다.
 *   - 재조회 실패 갈래는 실행 결과(MP 소비·피해·처치)가 이미 반영된 부분 반영 상태로 internal을 돌려준다(attack 선례).
 */
export function createCastHandler(deps: CastHandlerDeps): CommandHandler {
  const castSupportPath = createCastSupport(deps)
  const castDebuffPath = createCastDebuff(deps)
  const castBuffPath = createCastBuff(deps)
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // 라우터는 progress:cast에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'progress:cast') return undefined
    const casterId = actor.characterId
    // 대상 지목을 selector로 접는다 — 스키마 계약 위반(대상 필드 둘 이상)은 어느 하나를 고르지 않고 끊는다.
    const selector = castTargetSelectorOf(command)
    if (selector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    const now = deps.now()
    const live = deps.liveRegistry.get(casterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }
    const flags = composeCharacterFlags(live.character, now)
    const room = deps.resolveRoom(casterId)
    if (room === undefined) {
      return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
    }

    // 사전 게이트 ①~⑥(부작용 없음) — 조립 없이 플래그·방·등록 상태의 대기시간만으로 거른다.
    //    조립은 인벤토리 비례 비용이라 거부될 시전에서 돌리지 않는다(근접 공격의 쿨다운 선필터와 같은 이유).
    const registered = deps.combatRegistry.get(casterId)
    const spellGate = checkSpellGates({
      flags,
      spellQuery: command.spell,
      room,
      now,
      nextCastAt: registered?.nextCastAt ?? 0,
    })

    // 은신 해제(#247, magic1.c:86) — ⑤ 대기 통과 직후다. ①~⑤ 거부는 풀지 않고, ⑥ 거부(`passedWait`)·통과는
    //    푼다(이후 ⑦·⑧·대상 거부도 이미 풀린 상태). undefined(미연결 등)면 명령을 끊지 않고 조회한 엔트리로
    //    폴백한다. 해제로 엔트리가 바뀌었으면 같은 `now`로 flags를 다시 합성해 조립·대상 해석에 PHIDDN이
    //    남지 않게 한다(바뀌지 않았으면 기존 스냅샷 그대로 — 합성 1회 유지).
    const current =
      spellGate.ok || spellGate.passedWait ? (deps.releaseStealth(casterId) ?? live) : live
    if (!spellGate.ok) return makeErrorEvent('rule_rejected', spellGate.message, command.id)
    const casterFlags = current === live ? flags : composeCharacterFlags(current.character, now)
    if (spellGate.kind === 'support') {
      const { spellNo, spell } = spellGate
      return castSupportPath({
        command,
        casterId,
        live: current,
        flags: casterFlags,
        room,
        now,
        registered,
        spellNo,
        spell,
        selector,
      })
    }
    if (spellGate.kind === 'debuff') {
      return castDebuffPath({
        command,
        casterId,
        live: current,
        flags: casterFlags,
        room,
        now,
        registered,
        rule: spellGate.rule,
        selector,
      })
    }
    if (spellGate.kind === 'buff') {
      return castBuffPath({
        command,
        casterId,
        live: current,
        flags: casterFlags,
        room,
        now,
        registered,
        rule: spellGate.rule,
        selector,
      })
    }

    // 전투상태 순수 조립 — 진행 중 전투의 hp·mp·대기시간은 등록 상태에서 이어받는다. 등록은 게이트 뒤다.
    const assembled = assemblePlayerCombatState(
      current,
      casterFlags,
      registered === undefined ? undefined : toCarry(registered),
    )

    // 사전 게이트 ⑦·⑧(부작용 없음) — 조립된 시전자의 class·MP·습득을 본다.
    const gate = checkCasterGates(toCaster(assembled), spellGate.spellNo, spellGate.osp)
    if (!gate.ok) return makeErrorEvent('rule_rejected', gate.message, command.id)

    // 투명 해제(#229, magic1.c:846) — ⑦·⑧ 통과 직후·대상 해석 전. 이후 단계는 해제 뒤 flags·재조립 state를 쓰고,
    //    활성 해제였으면 응답(대상 거부 포함) 첫 자리에 `world:unveiled`가 붙는다.
    const unveil = castUnveil(deps, {
      casterId,
      live: current,
      flags: casterFlags,
      state: assembled,
      registered,
      now,
      cause: 'offensive',
    })
    const { state } = unveil
    const spellName = spellByNo(gate.spellNo)?.koreanName
    if (spellName === undefined) {
      const internal = makeErrorEvent(
        'internal',
        '주문 카탈로그 항목을 찾을 수 없습니다',
        command.id,
      )
      return withLead(unveil.lead, internal)
    }

    // 대상 해석(부작용 없음) — 이름은 몬스터 먼저, 다음 플레이어. id는 해당 종류만(자기 자신 제외·사람 거부·MUNKIL).
    const target = resolveCastTarget(deps, room, casterId, unveil.flags, selector)
    if (target.kind === 'rejected') {
      return withLead(unveil.lead, makeErrorEvent('rule_rejected', target.message, command.id))
    }

    // 게이트·대상을 모두 통과했다 — 이제 등록한다(실행이 이 객체를 in-place로 갱신한다).
    deps.combatRegistry.register(state)

    // 실행 → 관찰자 전송. 관찰자 전송은 몬스터 제거 뒤·시전자 재조회 앞이며 던지지 않는다.
    const execution: CastExecution =
      target.kind === 'creature'
        ? castAtCreature(deps, state, casterId, target.creature, gate, { room, now })
        : {
            kind: 'self',
            result: castOffensiveSelf(toCaster(state), gate.spellNo, gate.osp, state, {
              rng: deps.rng,
              room,
              gated: true,
            }),
          }
    const { result } = execution
    // 'hit'은 몬스터 실행에서만 나오므로 결과 종류만으로 처치를 판정한다.
    const killed = result.kind === 'hit' && result.outcome.died
    broadcastToObservers(deps, room, casterId, {
      observed: (name) =>
        buildMagicObservedEvent({ characterId: casterId, name }, spellName, execution),
      killed,
      logFields:
        execution.kind === 'creature'
          ? { casterId, targetInstanceId: execution.creature.instanceId }
          : { casterId },
    })

    // ★ 반영 — 되쓰기 직전 재조회(사망 seam이 엔트리를 교체했을 수 있다).
    const relive = deps.liveRegistry.get(casterId)
    if (relive === undefined) {
      // 투명 해제는 이미 일어났다 — 해제 문구 선두를 유지한다(castDebuff와 같은 순서).
      return withLead(
        unveil.lead,
        makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id),
      )
    }
    // 영역 성장은 몬스터 명중만(D13) — 성장량 0이면 applyRealmGrowth가 같은 문서를 돌려준다.
    const realmGrowth = result.kind === 'hit' ? result.outcome.realmGrowth : 0
    const character = applyRealmGrowth(
      applyVitals(relive.character, state),
      gate.osp.realm,
      realmGrowth,
    )
    if (result.kind === 'hit' || result.kind === 'self') {
      // 재조립 前에 등록 상태에 쓴다 — `toCarry`가 다음 단계의 새 전투상태로 이어 나른다(D6, 비영속).
      // registry에서 다시 꺼내는 것은 실행 중 사망 seam이 엔트리를 교체했을 수 있어서다(스펙 §3.3).
      // 미등록이면 실행에 쓴 state에 써서 대기시간이 우회되지 않게 한다.
      const registeredState = deps.combatRegistry.get(casterId) ?? state
      registeredState.nextCastAt = now + spellCooldownSeconds(state.class)
    }
    const nextLive = { ...relive, character }
    deps.liveRegistry.register(nextLive)
    refreshCombatState(deps, nextLive, now)
    deps.markCharacterDirty(casterId, character)

    const events: ServerEvent[] = [
      ...unveil.lead,
      buildMagicCastEvent(spellName, execution),
      characterStatsEvent(character, now),
    ]
    if (killed) {
      // 사망 seam이 이미 방 creatures[]에서 제거했다. 다른 점유자는 관찰자 2b 단계에서 받는다.
      events.push({
        type: 'world:room',
        ...projectRoomView(room, deps.resolveCharacterName, {
          observerId: casterId,
          resolveActorFlags: deps.resolveActorFlags,
        }),
      })
    }
    return events
  }
}
