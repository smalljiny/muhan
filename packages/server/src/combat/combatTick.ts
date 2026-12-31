import type { CreatureInstance, RoomNode } from 'shared'
import type { CombatRng } from './dice.js'
import type { CombatRegistry } from './combatRegistry.js'
import type { CreatureLedgers } from './creatureLedgers.js'
import type { PlayerCombatState } from './playerState.js'
import type { FirePlayerDeath } from './playerDeathSeam.js'
import {
  resolveAttack,
  rollHit,
  noDamageOutcome,
  fireDeath,
  type ResolveContext,
  type AttackOutcome,
} from './resolveAttack.js'
import { toCombatant } from './combatant.js'
import { forgetCharmOnKill, isCharmed } from './charmList.js'
import { resolveAggro, type AggroPlayer } from './aggro.js'
import { registerEnemy } from './enmity.js'
import { decideFlee, type FleePlayer } from './flee.js'
import type { OnCombatTick } from '../world/creatureTick.js'
import { F_ISSET, MMAGIC, MCHARM, PBLIND } from '../world/hexFlags.js'
import {
  MONSTER_SPELL_CAST_CHANCE,
  ATTACK_COOLDOWN_INTERVAL,
  ATTACK_COOLDOWN_BLIND,
} from './constants.js'

/**
 * createCombatTick — deps를 클로저 바인딩해 몬스터 근접 + 적 플레이어 반격을 실행하는 OnCombatTick
 * 핸들러를 만드는 팩토리(오라클 update.c §1·§3, 반격 command5.c). creatureTick 슬롯이 §3.5 게이트를
 * 통과시킨 몬스터마다 이 핸들러를 호출한다.
 *
 * 라운드 모델: 몬스터가 첫 present 적을 근접(또는 MMAGIC 주문으로 대체)하고, 그 몬스터의 적 리스트에
 * 오른 present 플레이어들이 각자 LT_ATTCK 쿨다운(nextAttackAt) 게이트를 통과할 때만 자동 반격한다.
 * 오프너·능동 공격 루프는 없다 — 플레이어 피해는 전부 이 몬스터 틱에 접힌 반격이다.
 *
 * criterion 5(케이던스 재구현 없음): 이 핸들러는 `creature.nextActionAt`을 절대 읽거나 쓰지 않는다.
 * 몬스터 행동 케이던스(민첩 기반 2~3초 재스케줄)는 creatureTick 슬롯이 담당하며, 여기서는 이번 틱의
 * 근접·반격 실행만 담당한다. 플레이어 반격 쿨다운은 별도 필드 `nextAttackAt`으로만 관리한다.
 *
 * ## 선공 분기 (#195)
 * 방에 있는 적(present 적)이 하나도 없으면 — 적 목록이 비었거나, 적이 모두 방에 없거나 미등록이면 —
 * 선공 분기로 간다(오라클 update.c:587~617, 적을 못 찾은 뒤 같은 tick 낙하). 후보는 `room.occupants`
 * 순서대로 레지스트리에 등록된 플레이어이며 HP로 거르지 않는다(오라클 lowest_piety·low_piety_alg에 HP
 * 필터 없음). `resolveAggro`가 표적을 고르면 `registerEnemy`로 적대를 등록하고 `onAggro`를 1회 부른다.
 * 비공격형 몬스터는 `resolveAggro`가 굴림 없이 무-표적을 돌려주므로 따로 거르지 않는다.
 *   - 같은 tick 미공격(D3): 선공 tick에는 등록·통지만 하고 끝낸다 — 근접·시전·원장 라우팅 없음. 실제
 *     공격은 그 몬스터의 다음 행동 tick에 기존 라운드로 일어난다(오라클 :614 등록 뒤 :617 다음 몬스터).
 *   - 방에 없는 적 미회전(D4): 방에 없는 적 항목은 지우거나 목록 끝으로 돌리지 않는다. 방에 있는 적이
 *     하나라도 있으면 그 적과 기존 라운드를 진행하고 선공하지 않는다(오라클 첫 적 회전과의 차이).
 *   - 케이던스(D6): 다음 공격까지의 간격은 creatureTick 슬롯의 `nextActionAt`이 정한다. 오라클
 *     LT_ATTCK 초기화(interval=0)는 옮기지 않는다(criterion 5 — 이 핸들러는 케이던스를 다루지 않는다).
 *
 * ## 오라클 충실 라운드 순서 (#91, update.c:501~530)
 * resolveAttack가 fire-free가 되면서(Story 10 T10.1) 오라클 근접 라운드를 충실히 재현한다:
 *   (a) counter 역순 — OTHER enemies(presentEnemies[1..]) 먼저, TARGET(presentEnemies[0]) 마지막
 *       (오라클 first_enm->next_tag 루프 뒤 att_ptr 반격 last).
 *   (b) attack_crt에 attacker-HP 가드가 없어 근접에 죽어가는 target도 마지막에 반격을 날린다.
 *   (c) counter가 몬스터를 죽이면(goto crt_died; if(rtn) continue) target 사망 체크를 스킵 →
 *       "막타치면 target 생존"(target pending death 취소).
 *   (d) target 사망 판정을 end-of-round로 지연한다(att_ptr->hpcur<1이면 die) — 몬스터 생존 시에만.
 * death seam은 이제 combatTick이 실행한다(resolveAttack fire-free) — 몬스터 death는 이를 죽인 counter가
 * 1회, target death는 end-of-round 1회(취소 안 됐을 때). 근접이 target을 HP<1로 떨어뜨려도 즉시
 * 발생시키지 않고 pending으로 남긴다.
 *   (e) 보고 뒤 자동 도주 판정(update.c:525-553 death → PWIMPY → PFEARS else-if 체인) — 근접이 표적을
 *       명중했고, 반격으로 몬스터가 죽지 않았고, 표적의 라운드 끝 사망이 대기하지 않을 때만 표적 1명에게
 *       `decideFlee`를 적용한다(아래 "자동 도주 판정 seam" 절).
 *
 * ## 라운드 보고 seam (§3.2)
 * `deps.onRoundResolved`(옵셔널)는 몬스터가 표적에게 시전이나 근접으로 행동한 라운드마다 정확히 1회
 * `CombatRoundReport`를 받는다. 행동 전에 끝나는 경로(몬스터 사망·present 적 없음 — 선공 분기 포함)는
 * 보고하지 않는다. 선공 시작은 별도 seam `deps.onAggro`가 받는다. 보고는 모든 상태 변경(end-of-round
 * 사망 실행 포함) 뒤에 하므로 콜백은 확정된 결과만 본다.
 * 콜백 주입 여부는 라운드 진행에 영향을 주지 않는다 — 보고서 조립만 달라진다.
 *
 * ## 자동 도주 판정 seam (#198, update.c:525-553)
 * `deps.autoFlee`(옵셔널)가 주입되면 라운드 보고 뒤에 표적(presentEnemies[0]) 1명에게만 도주를 판정한다.
 * 판정 조건은 세 가지다 — (1) 이번 라운드에 근접이 있었고 명중했다(미명중 분기 update.c:555-에는 체인이 없고,
 * `'cast'`(원본 rtn==1 → n=21 → 미명중 분기)에도 체인이 없다), (2) 반격으로 몬스터가 죽지 않았다(update.c:518-523 continue),
 * (3) 표적의 라운드 끝 사망이 대기하지 않는다(update.c:525-531 death가 체인의 첫 분기 — 사망 취소 상태
 * 표적(D8)의 명중도 사망 대기라 판정하지 않는다). `profile`이 FleePlayer를 주면 `decideFlee`가 PWIMPY(굴림
 * 없음) → PFEARS(rng(1,100) 1회) 체인으로 결정하고, 도주면 `execute`를 1회 부른다. 미주입이면 판정도 굴림도
 * 없어 기존 전투 난수열이 그대로다.
 *
 * ## 시전 치사 라운드 종료 (D7)
 * `castSpell` 안에서 표적의 사망 seam이 실행되면(offensiveSpell 치사 경로) 근접·반격 없이 라운드를
 * 끝낸다. 다른 적의 반격도 없다(오라클 update.c: crt_spell 뒤 표적 재조회 실패 → end_enm_crt 후 continue).
 * 시전 피해는 castSpell 전후 표적 전투상태 객체의 hpCurrent 차이다(D5 — 사망 seam은 옛 객체를 바꾸지
 * 않으므로 시전 치사여도 실제 차감량과 같다).
 *
 * ## 사망 취소 상태 표적 (D8)
 * 반격으로 몬스터가 죽어 사망이 취소된 표적은 HP<1인 채 생존한다. 라운드 시작 hpCurrent<1인 표적에게는
 * 근접 대신 명중 판정(rollHit) 굴림 1개만 소비한다 — 피해 차감·원장 누적 없음, resolveAttack의
 * DEAD_DEFENDER_NOOP 가드는 그대로다. 명중했고 몬스터가 반격으로 죽지 않았을 때만 라운드 끝에 사망
 * seam을 1회 실행한다(반격 처치 시 다시 취소). MMAGIC 'cast'면 근접이 없어 그 라운드엔 사망하지 않는다.
 * 이 표적은 반격하지 않는다(aliveAtStart). 오라클 사망 판정(update.c `if(att_ptr->hpcur < 1) die()`)이
 * 명중 분기 안에 있는 것을 따른다.
 *
 * ## 매혹 억제 (update.c:343-383)
 * 오라클 `p = is_charm_crt(crt_ptr->name, att_ptr) && MCHARM`을 표적 확정 뒤 라운드마다 1회 계산한다
 * (`charmed` — 표적 `charmList`에 이 몬스터 이름이 있고 몬스터에 MCHARM이 있다). 매혹이면 표적에게
 * 시전하지 않고 근접은 빗나감(피해 0)으로 처리한다. MCHARM이어도 매혹하지 않은 표적에게는 평소대로
 * 시전·근접한다 — 억제는 매혹한 시전자 한 사람에게만 걸린다.
 *   - 굴림 순서(D4): 억제 여부와 무관하게 굴림은 원본처럼 소비한다. MMAGIC이면 시전 확률 `rng(1,100)`을
 *     먼저 굴리고 `roll <= 시전 확률 && !charmed`일 때만 시전한다(`mrand(1,100) <= n && !p`). 근접은 명중
 *     굴림 `rollHit` 1개를 소비한 뒤 빗나감으로 처리한다(`mrand(1,20) >= n && !p`) — 피해·특수공격 굴림 없음.
 *     같은 시드에서 이후 굴림이 원본과 맞는다.
 *   - 일반 표적·사망 취소 상태 표적(D8) 모두 같은 규칙이다. 빗나감이라 라운드 끝 사망 대기·자동 도주
 *     판정이 없다. 반격 순서와 라운드 끝 사망 판정 식은 바꾸지 않는다.
 */

/** 주문 시전 결과 — 'cast'=주문이 그 라운드 근접을 대체(근접 스킵), 'none'=근접 진행(update.c:348 return 1/0). */
export type SpellCastResult = 'cast' | 'none'

/**
 * 주문 시전 seam — MMAGIC 몬스터가 target에게 주문을 시전한다(A6 담당). 반환값이 근접 진행 여부를 정한다.
 * update.c:348 return 2(라운드 재시작)는 #84 범위 밖이라 이식하지 않는다. 기본 seam은 'none'을 반환한다.
 *
 * 계약: 시전으로 target의 사망 seam을 실행했으면 반드시 'cast'를 반환해야 한다. 라운드가 거기서 끝나야
 * 사망 seam의 `forget`으로 라우터에서 떨어진 원장 참조에 반격 피해가 쌓이지 않는다(`creatureLedgers.ts`의
 * `forget` 전제).
 */
export type CastSpellSeam = (
  caster: CreatureInstance,
  target: PlayerCombatState,
  ctx: ResolveContext,
) => SpellCastResult

/**
 * 표적에 대한 몬스터 행동 — 근접이면 집계 AttackOutcome, 시전이면 시전 전후 표적 HP 차이(D5).
 * 표적 외 대상 시전(자기 회복 등)은 damage 0이다.
 */
export type IncomingAction =
  | { readonly kind: 'melee'; readonly outcome: AttackOutcome }
  | { readonly kind: 'cast'; readonly damage: number }

/** 몬스터가 행동한 라운드 1회의 결과 보고서(§3.2) — 메시지·상태 송신 계층의 입력. */
export interface CombatRoundReport {
  /** 이번 라운드의 몬스터. */
  readonly creature: CreatureInstance
  /** 이번 라운드의 방. */
  readonly room: RoomNode
  /** 표적 플레이어(presentEnemies[0])의 characterId. */
  readonly targetId: string
  /** 표적에 대한 몬스터 행동. */
  readonly incoming: IncomingAction
  /** 실제로 굴린 반격만, 굴린 순서대로(쿨다운 미도래·stale-dead는 빠진다). */
  readonly counters: ReadonlyArray<{
    readonly characterId: string
    readonly outcome: AttackOutcome
    /** 이 반격 직후, 사망 처리 전의 몬스터 체력. 뒤에 때린 사람의 피해는 섞이지 않는다. */
    readonly creatureHpAfter: number
  }>
  /** 이번 라운드 반격으로 몬스터가 죽었는가. */
  readonly monsterDied: boolean
  /** 이번 라운드에 사망 seam이 실행된 플레이어의 characterId(실행 순서). */
  readonly playerDeaths: readonly string[]
  /** 표적이 흡수로 실제로 잃은 경험치. 발동하지 않았거나 seam이 없으면 `null`, 가진 경험치가 없었으면 0이다. */
  readonly expDrained: number | null
  /** 라운드 시작 시 presentEnemies 전원의 hp·mp 스냅샷(상태 변경자 판정용). */
  readonly statsBefore: ReadonlyMap<
    string,
    { readonly hpCurrent: number; readonly mpCurrent: number }
  >
}

/** 선공 시작 보고서(#195) — 방에 있는 적이 없던 몬스터가 표적에게 적대를 등록한 tick 1회. */
export interface AggroReport {
  /** 선공한 몬스터. */
  readonly creature: CreatureInstance
  /** 선공이 일어난 방. */
  readonly room: RoomNode
  /** 선공 표적 플레이어의 characterId(`creature.enemies`에 등록된 값과 같다). */
  readonly targetId: string
}

/**
 * 자동 도주 seam(#198) — combatTick이 판정 지점과 체인을, 연결 계층이 판정 입력과 실행을 맡는다.
 * `combat/`은 `character/flags`를 import하지 않으므로 FleePlayer 조립(라이브 P-flag 합성·도망수치·유효 최대
 * HP)은 `profile`을 주입하는 연결 계층 몫이다.
 */
export interface AutoFleeSeam {
  /**
   * 표적 전투상태(라운드 끝 값)와 틱 시각으로 판정 입력을 만든다. 판정할 수 없으면(라이브 미등록 등) undefined.
   * 던지지 않는 계약 — 조립 실패는 안에서 격리하고(로그) undefined를 돌려준다.
   */
  profile(target: PlayerCombatState, now: number): FleePlayer | undefined
  /** 도주를 실행한다(도망 명령과 같은 실행 코어). 던지지 않는 계약 — 실패는 안에서 격리한다. */
  execute(characterId: string, room: RoomNode, now: number): void
}

/** 기본 주문 seam — 항상 'none'(근접 진행). A6 마법 연결이 대체한다. */
const defaultCastSpell: CastSpellSeam = () => 'none'

/** 표적에 대한 몬스터 행동 결과 + 라운드 끝 표적 사망 대기 여부. */
interface TargetAction {
  readonly incoming: IncomingAction
  readonly pendingTargetDeath: boolean
}

/**
 * 표적 근접 단계 — 시전했으면 그대로 넘기고(근접 없음, 사망 대기 없음), 아니면 근접을 굴린다.
 * 매혹(charmed)이면 표적 종류와 무관하게 rollHit 굴림 1개만 소비하고 빗나감(피해 0)을 돌려준다(파일 머리
 * "매혹 억제" 절). 사망 취소 상태 표적(D8)은 resolveAttack 대신 rollHit 굴림 1개만 소비해 피해 0 결과를
 * 만들고, 명중이 곧 사망 대기다. 일반 표적은 resolveAttack(fire-free)의 died가 사망 대기다. 굴림 위치는
 * 기존 근접과 같다.
 */
function targetAction(
  castIncoming: IncomingAction | null,
  creature: CreatureInstance,
  target: PlayerCombatState,
  ctx: ResolveContext,
  deathCancelled: boolean,
  charmed: boolean,
): TargetAction {
  if (castIncoming !== null) return { incoming: castIncoming, pendingTargetDeath: false }
  if (charmed) {
    // 명중 굴림은 소비만 한다(D4, update.c:383 `mrand(1,20) >= n && !p`).
    rollHit(toCombatant(creature), toCombatant(target), ctx.rng)
    return {
      incoming: { kind: 'melee', outcome: noDamageOutcome(false) },
      pendingTargetDeath: false,
    }
  }
  if (deathCancelled) {
    const hit = rollHit(toCombatant(creature), toCombatant(target), ctx.rng)
    return { incoming: { kind: 'melee', outcome: noDamageOutcome(hit) }, pendingTargetDeath: hit }
  }
  const outcome = resolveAttack(toCombatant(creature), toCombatant(target), ctx)
  return { incoming: { kind: 'melee', outcome }, pendingTargetDeath: outcome.died }
}

/** createCombatTick 의존성 — 팩토리가 클로저로 바인딩한다. */
export interface CombatTickDeps {
  /** 전투 굴림 seam(주입 CombatRng) — MMAGIC 시전·근접·반격이 공유한다. */
  readonly rng: CombatRng
  /** present 적 플레이어 해석 — characterId로 라이브 전투상태 조회. */
  readonly registry: Pick<CombatRegistry, 'get'>
  /**
   * 몬스터별 데미지 원장 라우터 — 라운드마다 `for(creature.instanceId)`로 이번 몬스터의 원장을 얻는다.
   * 공격 핸들러와 같은 인스턴스를 주입한다(몬스터별로 나누는 근거는 `creatureLedgers.ts` 헤더).
   */
  readonly ledgers: Pick<CreatureLedgers, 'for'>
  /** 몬스터 사망 seam — resolveAttack이 (dead, room, now)로 실행. */
  readonly fireCreatureDeath: (dead: CreatureInstance, room: RoomNode, now: number) => void
  /**
   * 플레이어 사망 seam — 4인자 단일 출처(`playerDeathSeam.ts`). resolveAttack·castSpell은 ctx의 3인자 seam
   * (dead, room, now)로 부르고, 라운드 로컬 클로저가 이번 라운드 몬스터를 `killer`로 덧붙여 실행한다(#197 D7b).
   */
  readonly firePlayerDeath: FirePlayerDeath
  /**
   * tick 소스 공급자 — 실 연결에서 반드시 WorldClock/creatureTick 슬롯이 쓰는 동일 monotonic tick
   * 소스(tickSec)를 읽어야 한다. Date.now 등 다른 시계에 물리면 player nextAttackAt 쿨다운이 몬스터
   * 케이던스와 어긋나 반격 빈도가 밸런스에서 이탈한다.
   */
  readonly now: () => number
  /** MMAGIC 주문 시전 seam(옵셔널). 미주입이면 기본 no-op('none' → 근접 진행). */
  readonly castSpell?: CastSpellSeam
  /**
   * 라운드 보고 seam(옵셔널) — 몬스터가 행동한 라운드마다 모든 상태 변경 뒤 1회 호출된다.
   * 미주입이어도 라운드 진행(D7 포함)은 같다. 콜백은 throw하지 않아야 한다(계약 — 전송 실패는 콜백 안에서
   * 격리한다). creatureTick은 try/catch 없이 호출하지만 프로덕션 조립(`liveWorldWiring`의 전투 tick 래퍼)이
   * 몬스터 단위로 잡아 로그를 남기므로, 계약 위반은 그 몬스터의 라운드만 끊고 나머지 몬스터는 진행한다.
   * 다만 콜백은 모든 상태 변경 뒤에 불리므로 그때의 예외는 통지 누락으로만 나타난다.
   */
  readonly onRoundResolved?: (report: CombatRoundReport) => void
  /**
   * 선공 보고 seam(옵셔널, #195) — 선공 표적에게 적대를 등록한 뒤 1회 호출된다(민첩 회피·표적 없음에는
   * 없음). 미주입이어도 적대 등록은 같다. 예외 계약은 `onRoundResolved`와 같다 — 등록 뒤에 불리므로 위반은
   * 통지 누락으로만 나타난다.
   */
  readonly onAggro?: (report: AggroReport) => void
  /**
   * 선공 후보 P-flag의 tick 시각 합성 seam(옵셔널) — characterId로 지금 시각의 16자 hex를 돌려준다.
   * `PlayerCombatState.flags`는 조립 시점 스냅샷이라 SINVIS가 만료돼도 PINVIS가 남는다. 선공 자격
   * (PHIDDN·PINVIS·PDMINV)은 이 seam 값으로 판정하고, 미주입이면 스냅샷을 쓴다. `combat/`은
   * `character/flags`를 import하지 않으므로 합성은 연결 계층이 주입한다.
   */
  readonly currentFlags?: (characterId: string) => string
  /**
   * 자동 도주 seam(옵셔널, #198) — 근접 명중·반격 처치 없음·라운드 끝 사망 없음일 때만 보고 뒤에 표적에게
   * 도주를 판정한다(파일 머리 "자동 도주 판정 seam" 절). 미주입이면 판정도 굴림도 없다 — 기존 라운드의 난수
   * 소비가 그대로다. `profile`·`execute`는 던지지 않아야 한다(계약 — `onRoundResolved`와 같은 선. 모든 상태 변경과
   * 보고 뒤에 불리므로 위반은 그 몬스터 라운드 뒤처리만 끊는다). 판정 블록은 여기서 try/catch로 감싸지 않는다 —
   * 프로덕션 전투 tick 래퍼(`ws/tickHandlerWiring.ts`)가 몬스터 단위로 잡아 로그를 남기고 같은 tick의 다음
   * 몬스터를 진행한다(`ws/autoFleeLiveWorld.isolation.integration.test.ts`가 고정). `combat/`은 `character/flags`를 import하지
   * 않으므로 `profile` 조립은 연결 계층이 주입한다.
   */
  readonly autoFlee?: AutoFleeSeam
  /** 반격 타격의 무기 숙련 성장 통지(옵셔널) — 틱 문맥에 그대로 싣는다. 던지지 않는 계약이다. */
  readonly growWeaponProficiency?: ResolveContext['growWeaponProficiency']
  /** 반격자가 떨어뜨린 무기의 착용 해제(옵셔널) — 틱 문맥에 그대로 싣는다. 던지지 않는 계약이다. */
  readonly dropWeapon?: ResolveContext['dropWeapon']
  /**
   * 경험치 흡수 seam(옵셔널) — 근접이 굴린 흡수량을 받아 차감하고 실제로 뺀 양을 돌려준다. 반격과 사망보다
   * 먼저 불리므로 같은 라운드의 사망 손실은 줄어든 경험치에서 센다. 던지지 않는 계약이다.
   */
  readonly drainExperience?: (characterId: string, rolled: number) => number
}

/** 근접이 굴린 흡수를 seam에 넘긴다. 발동한 흡수는 늘 6 이상이라 0이면 발동하지 않은 것이다. */
function drainTarget(
  seam: CombatTickDeps['drainExperience'],
  characterId: string,
  incoming: IncomingAction,
): number | null {
  if (seam === undefined || incoming.kind !== 'melee') return null
  const rolled = incoming.outcome.specialAttack?.expDrain ?? 0
  return rolled > 0 ? seam(characterId, rolled) : null
}

/** 전투상태 → 선공 후보 shape(스펙 §3.3). id는 characterId, flags는 tick 시각 합성값이다. */
function toAggroPlayer(state: PlayerCombatState, flags: string): AggroPlayer {
  return {
    id: state.characterId,
    level: state.level,
    piety: state.piety,
    alignment: state.alignment,
    dexterity: state.dexterity,
    flags,
  }
}

/** 선공 분기(#195) — 규칙과 근거는 파일 머리의 "선공 분기" 절을 본다. */
function runAggro(deps: CombatTickDeps, creature: CreatureInstance, room: RoomNode): void {
  const candidates: AggroPlayer[] = []
  for (const id of room.occupants) {
    const state = deps.registry.get(id)
    if (state !== undefined) {
      candidates.push(toAggroPlayer(state, deps.currentFlags?.(id) ?? state.flags))
    }
  }
  // CreatureInstance가 AggroAttacker(level·dexterity·flags)를 구조적으로 만족한다.
  const { target } = resolveAggro(creature, candidates, deps.rng)
  if (target === null) return
  registerEnemy(creature, target.id)
  deps.onAggro?.({ creature, room, targetId: target.id })
}

/** 자동 도주 판정(#198) — 판정 지점 조건은 호출자가 확인한다. 도주면 execute 1회. */
function runAutoFlee(
  seam: AutoFleeSeam,
  rng: CombatRng,
  target: PlayerCombatState,
  room: RoomNode,
  now: number,
): void {
  const player = seam.profile(target, now)
  if (player === undefined) return
  if (decideFlee(player, rng)) seam.execute(target.characterId, room, now)
}

/**
 * 몬스터 근접 + 적 플레이어 반격 핸들러를 만든다. deps를 클로저로 바인딩한 순수 seam이다
 * (resolveAttack ctx는 매 호출마다 새로 조립).
 */
export function createCombatTick(deps: CombatTickDeps): OnCombatTick {
  const castSpell = deps.castSpell ?? defaultCastSpell

  return (creature: CreatureInstance, room: RoomNode): void => {
    // stale-dead 가드 — 이미 사망(hpcur<1)한 몬스터는 이번 틱에 행동하지 않는다. 사망 제거가 커넥션
    // 계층으로 보류돼(D2/#99, deathDistribution) creatureTick이 HP 가드 없이 재디스패치할 수 있으므로,
    // 선공·근접·counter 진입 전 차단한다(resolveAttack DEAD_DEFENDER_NOOP 선례). 없으면 counter의 NOOP 뒤
    // `creature.hpcur<1` 관찰이 fireCreatureDeath를 재실행해 exactly-once를 깨고 정당한 target death까지
    // 취소한다. 오라클도 die()가 몬스터를 즉시 제거해 재행동이 구조적으로 불가능하다.
    if (creature.hpcur < 1) return

    const now = deps.now()

    // present 적 플레이어 해석 — enemies 순서를 보존하며 방에 있고 레지스트리에 등록된 것만 수집한다.
    // "첫 적"은 enemies[0]이 아니라 이 리스트의 [0](= enemies 중 첫 present 플레이어)이다 — enemies[0]이
    // 미해석(퇴장·미등록)면 다음 present 적으로 넘어간다.
    const presentEnemies: PlayerCombatState[] = []
    for (const id of creature.enemies) {
      if (!room.occupants.has(id)) continue
      const state = deps.registry.get(id)
      if (state === undefined) continue
      presentEnemies.push(state)
    }
    // 방에 있는 적이 없으면(적 목록이 빈 경우 포함) 선공 분기로 가고 이번 tick을 끝낸다(#195, D3·D4).
    // 원장 라우팅(ctx 조립)보다 앞이라 행동하지 않는 몬스터에 빈 원장 캐시를 만들지 않는다(A3).
    if (presentEnemies.length === 0) {
      runAggro(deps, creature, room)
      return
    }

    const target = presentEnemies[0]!
    // 매혹 억제 p(update.c:343-346) — 라운드마다 1회 계산한다(파일 머리 "매혹 억제" 절).
    const charmed = F_ISSET(creature.flags, MCHARM) && isCharmed(target.charmList, creature.name)

    // stale-dead 플레이어 가드 — 틱 시작(근접 전) 생존을 스냅샷해 counter 자격을 스코핑한다. 오라클은
    // die()가 죽은 플레이어를 즉시 제거해 반격이 구조적으로 불가능하나, 이 포트는 사망 제거를 #99로
    // 보류하므로 이전 틱 사망(stale-dead) 플레이어가 occupants/registry에 잔존해 반격할 수 있다. counter는
    // resolveAttack(player→monster)를 굴리는데 DEAD_DEFENDER_NOOP는 defender(몬스터)만 검사하므로,
    // 죽은 플레이어가 몬스터에 데미지·ledger 크레딧·심지어 킬까지 하는 결함이 생긴다. 틱 시작 생존
    // 스냅샷으로 이번 라운드 근접에 죽는 target(시작 시 생존 → 반격 유지, attack_crt attacker-HP 가드
    // 없음)과 stale-dead(시작 시 사망 → 반격 자격 박탈)를 구분한다. 사망 seam이 부활 처리를 끝내므로
    // stale-dead 대상은 사망 취소 상태(D8 — 반격 처치로 사망이 취소돼 HP<1인 채 생존) 하나만 남는다.
    const aliveAtStart = new Map<PlayerCombatState, boolean>(
      presentEnemies.map((p) => [p, p.hpCurrent >= 1]),
    )

    // 보고서용 라운드 시작 스냅샷 — 근접·시전 차감 이전 값. 보고 콜백이 없으면 만들지 않는다(핫 패스).
    const onReport = deps.onRoundResolved
    const statsBefore =
      onReport === undefined
        ? undefined
        : new Map(
            presentEnemies.map((p) => [
              p.characterId,
              { hpCurrent: p.hpCurrent, mpCurrent: p.mpCurrent },
            ]),
          )

    // 플레이어 사망 seam 라운드 로컬 래퍼 — 실행된 characterId를 기록한 뒤 deps에 위임한다. 시전 치사
    // 판정(D7)과 보고서 playerDeaths가 이 기록을 쓴다. 사망 1회 실행 규칙은 기존 호출 지점 그대로다.
    // 이번 라운드 몬스터를 killer로 넘긴다(#197 D7b) — 근접·시전 치사가 모두 이 래퍼를 지나므로 resolveAttack·
    // castSpell 호출 지점은 3인자 그대로다. 래퍼 자신의 타입은 ctx가 요구하는 3인자 seam이다.
    const playerDeaths: string[] = []
    const firePlayerDeath: ResolveContext['firePlayerDeath'] = (dead, deathRoom, deathNow) => {
      playerDeaths.push(dead.characterId)
      deps.firePlayerDeath(dead, deathRoom, deathNow, creature)
    }
    const counters: { characterId: string; outcome: AttackOutcome; creatureHpAfter: number }[] = []
    const report = (
      incoming: IncomingAction,
      monsterDied: boolean,
      expDrained: number | null,
    ): void => {
      if (onReport === undefined || statsBefore === undefined) return
      onReport({
        creature,
        room,
        targetId: target.characterId,
        incoming,
        counters,
        monsterDied,
        playerDeaths,
        expDrained,
        statsBefore,
      })
    }

    // 이번 틱의 ResolveContext를 조립한다 — deps만 바인딩하고 death seam은 커링하지 않는다(사전
    // 바인딩 금지, resolveAttack.ts:37). resolveAttack이 ctx를 read-only로 취급하므로(유일 변형은
    // 공유 참조 ledger 누적) 틱당 1개 인스턴스를 근접·반격에서 공유한다.
    // 원장 라우팅은 조기 반환 뒤에서 한다 — 행동하지 않는 몬스터에 빈 원장 캐시를 만들지 않는다.
    const ctx: ResolveContext = {
      rng: deps.rng,
      room,
      now,
      fireCreatureDeath: deps.fireCreatureDeath,
      firePlayerDeath,
      ledger: deps.ledgers.for(creature.instanceId),
      growWeaponProficiency: deps.growWeaponProficiency,
      dropWeapon: deps.dropWeapon,
    }

    // MMAGIC 주문 분기 — 시전 성공('cast')이면 그 라운드 근접만 스킵한다(update.c:348).
    // 매혹 억제: 시전 확률 굴림을 먼저 소비하고 매혹이 아닐 때만 시전한다(update.c:352
    // `mrand(1,100) <= n && !p`, D4). MCHARM이어도 매혹하지 않은 표적에게는 시전한다.
    // 시전 치사(D7)를 제외하면 반격은 주문과 무관하게 유지한다.
    let castIncoming: IncomingAction | null = null
    if (F_ISSET(creature.flags, MMAGIC)) {
      const castRoll = deps.rng(1, 100)
      if (castRoll <= MONSTER_SPELL_CAST_CHANCE && !charmed) {
        const hpBeforeCast = target.hpCurrent
        if (castSpell(creature, target, ctx) === 'cast') {
          castIncoming = { kind: 'cast', damage: hpBeforeCast - target.hpCurrent }
        }
      }
    }

    // 시전 치사(D7) — 시전 안에서 표적 사망 seam이 실행됐으면 근접·반격 없이 보고하고 라운드를 끝낸다.
    if (castIncoming !== null && playerDeaths.includes(target.characterId)) {
      report(castIncoming, false, null)
      return
    }

    // 몬스터 근접(target melee) — fire-free. target이 HP<1로 떨어져도 즉시 발생시키지 않고 pending으로
    // 남긴다(end-of-round 지연). action.pendingTargetDeath가 "이번 라운드 끝에 target이 죽는가"의 신호다 —
    // 일반 target은 근접 died, 사망 취소 상태 target(D8, 라운드 시작 HP<1)은 rollHit 명중이다.
    // 시전 치사는 위 D7 분기에서 이미 끝났으므로 여기 오는 'cast'는 비치사 시전뿐이고, 그때 근접이
    // 없어 end-of-round 사망도 없다.
    const deathCancelled = aliveAtStart.get(target) !== true // 라운드 시작(시전 전) HP<1
    const action = targetAction(castIncoming, creature, target, ctx, deathCancelled, charmed)
    // 원본처럼 반격과 사망보다 먼저 뺀다(update.c:426-436).
    const expDrained = drainTarget(deps.drainExperience, target.characterId, action.incoming)

    // counter 역순(update.c:501~530): OTHER enemies(presentEnemies[1..]) 먼저, TARGET(presentEnemies[0])
    // 마지막. attack_crt엔 attacker-HP 가드가 없으므로 근접에 죽어가는 target도 last에 반격을 날린다.
    // 단, live HP 가드 대신 틱 시작 생존 스냅샷(aliveAtStart)으로 stale-dead만 배제한다 — 이번 라운드
    // 근접에 죽는 target은 시작 시 생존이라 자격을 유지하고, 이전 틱 사망 잔존자만 걸러진다.
    const counterOrder = [...presentEnemies.slice(1), target]

    let monsterDied = false
    for (const player of counterOrder) {
      // stale-dead(틱 시작 시 이미 사망) 플레이어는 반격 자격 없음 — 오라클 die() 즉시 제거 근사.
      if (!aliveAtStart.get(player)) continue
      // LT_ATTCK 쿨다운 미도래 → 이 반격만 스킵.
      if (player.nextAttackAt > now) continue

      // 공격이 끝난 뒤, 아래 사망 처리보다 앞에서 체력을 읽는다.
      const outcome = resolveAttack(toCombatant(player), toCombatant(creature), ctx)
      counters.push({
        characterId: player.characterId,
        outcome,
        creatureHpAfter: creature.hpcur,
      })
      // 쿨다운 재설정 — 반격 대상이 몬스터라 PvP +3 미적용(command5.c:131/135).
      player.nextAttackAt =
        now + (F_ISSET(player.flags, PBLIND) ? ATTACK_COOLDOWN_BLIND : ATTACK_COOLDOWN_INTERVAL)

      // 몬스터가 이 counter에 사망 → death 1회 발생(fire-free 이양) + target pending death 취소 후 중단.
      // 오라클 goto crt_died; if(rtn){ continue }로 target 사망 체크를 스킵 → "막타치면 target 생존".
      if (creature.hpcur < 1) {
        forgetCharmOnKill(player, creature) // 처치자 매혹 목록 정리(creature.c die()의 del_charm_crt).
        fireDeath(toCombatant(creature), ctx)
        monsterDied = true
        break
      }
    }

    // end-of-round target 사망 판정(update.c:522 att_ptr->hpcur<1 → die) — 몬스터가 counter에 죽지
    // 않았고(취소 안 됨) target이 이번 라운드 근접으로 죽었을 때만 1회 발생시킨다(D8 명중 포함).
    if (!monsterDied && action.pendingTargetDeath) {
      fireDeath(toCombatant(target), ctx)
    }

    // 모든 상태 변경(end-of-round 사망 실행 포함) 뒤 보고 1회.
    report(action.incoming, monsterDied, expDrained)

    // 보고 뒤 자동 도주 판정(#198, update.c:525-553) — 근접 명중 분기에만 체인이 있고, 반격 처치(continue)와
    // 라운드 끝 사망(체인 첫 분기)이 우선한다. 미주입이면 판정·굴림 없음.
    if (
      deps.autoFlee !== undefined &&
      castIncoming === null &&
      action.incoming.kind === 'melee' &&
      action.incoming.outcome.hit &&
      !monsterDied &&
      !action.pendingTargetDeath
    ) {
      runAutoFlee(deps.autoFlee, deps.rng, target, room, now)
    }
  }
}
