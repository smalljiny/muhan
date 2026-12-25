/**
 * world/quitGate — 끝(`끝`, 오라클 `command5.c` quit)의 전투 직후 게이트 순수 판정(account-environment-commands D1).
 *
 * 원본 c5:1085-1091:
 *   `i = LT(ply_ptr, LT_ATTCK) + 20; if (ply_is_attacking(ply_ptr, cmnd) && t < i) { please_wait(fd, i - t); return 0; }`
 *   — 방 안 몬스터와 싸우는 중이고 마지막 공격 대기 끝(`LT_ATTCK`)에서 20초가 지나지 않았으면 남은 초를 안내하고
 *   거부한다. `t == LT + 20`이면 통과한다.
 *
 * 포트 대응:
 *   - 싸우는 중 → `isFightingInRoom(room, id)`(방 몬스터 적 목록에 있음).
 *   - `LT(LT_ATTCK)` → 전투상태 `nextAttackAt`. 전투상태가 없으면 핸들러가 0을 넘긴다.
 *   - 남은 초는 올림한 정수 초(`castWaitMessage` 관례). 문구는 만들지 않는다 — `world/`가 `ws/castGates.ts`의
 *     `pleaseWaitMessage`를 import하면 레이어가 뒤집히므로 핸들러(`ws/handlers/quit.ts`)가 조립한다.
 *
 * OQ1 대조(`nextAttackAt` ≡ `LT(LT_ATTCK)`) — 이식된 모든 원본 writer가 같은 포트 필드를 쓴다:
 *   - 공격(c5:138-144) → `ws/handlers/attack.ts`(`nextAttackAt = now + base`).
 *   - 맞기만 하는 플레이어의 매 라운드 자동 반격 `attack_crt`(update.c:501-530) → `combat/combatTick.ts`(반격 뒤 재설정).
 *   - 질병(player.c:626-629·670-673)·RPBEFU 방(player.c:653-654) → `combat/dot.ts` `attackCooldownSec` →
 *     `ws/healthPulseWiring.ts`.
 *   - 혼동 피해자(magic3.c:788-789) → `ws/handlers/debuffAtPlayer.ts`.
 *   - 기습·교란·맹공(command7.c:434-438·519, command8.c:463·470·473·575-576·671) → `ws/handlers/meleeSkillCreature.ts`·`meleeSkillPlayer.ts`.
 *   - 혈도봉쇄·독살포·방혼술·흡성대법(`magic_stop` command7.c:1252, `poison_mon` :1359, `turn` magic3.c:222,
 *     `absorb` :343) → `ws/handlers/turnCooldownSkill.ts`(`max(nextAttackAt, now + 1)` — 원본은 직전 간격을 유지하나
 *     포트는 간격을 저장하지 않는다, turn-cooldown-skills D9).
 */

/** 전투 직후 끝을 막는 대기 — 마지막 공격 대기 끝에서 이 초가 지나야 한다(원본 `+ 20`). */
export const QUIT_COMBAT_GRACE_SECONDS = 20

export interface QuitInput {
  /** 현재 방 몬스터와 싸우는 중인지(`isFightingInRoom`). */
  readonly fighting: boolean
  /** 명령 시각(단조 틱, 초). */
  readonly now: number
  /** 전투상태 다음 공격 가능 시각 — 원본 `LT(LT_ATTCK)`. 전투상태가 없으면 0. */
  readonly nextAttackAt: number
}

export type QuitJudgement =
  { readonly ok: true } | { readonly ok: false; readonly waitSeconds: number }

/** 싸우는 중이고 `now < nextAttackAt + 20`이면 남은 초(올림)로 거부하고, 아니면 통과한다. */
export function judgeQuit(input: QuitInput): QuitJudgement {
  const readyAt = input.nextAttackAt + QUIT_COMBAT_GRACE_SECONDS
  if (input.fighting && input.now < readyAt) {
    return { ok: false, waitSeconds: Math.ceil(readyAt - input.now) }
  }
  return { ok: true }
}
