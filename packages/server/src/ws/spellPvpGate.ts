import type { Character, RoomNode } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { isPlayerCharmRefused } from '../combat/charmList.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { SPELL_PVP_RULES, checkPvpGate, checkWar } from '../combat/pvp.js'
import type { FamilyWar } from '../family/familyWar.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { TARGET_STATE_MISSING_MESSAGE } from './handlers/attackCommon.js'

/**
 * 공격 주문 사람 대상 PvP 게이트(pvp-spell-debuff-opening 스펙 §3.2, D2·D6·D15) — 원본 `offensive_spell`의 사람
 * 분기(magic1.c:1048-1084)를 원본 순서대로 판정한다.
 *
 *   피해자 라이브·등록 전투상태 조회(없으면 internal) → 안전지대(RNOKIL, :1049-1052) → 저레벨 보호(:1053-1056)
 *   → 선악·패거리(:1058-1077) → 매혹 거부(:1080-1084)
 *
 * 앞의 세 단계는 `checkPvpGate(…, SPELL_PVP_RULES)`가 맡는다. 피해자 PCHAOS·PFAMIL은 피해자 문서(`chaos`·`family`)에서
 * `composeCharacterFlags(피해자, now)`로 합성한다. 패거리 전쟁은 `checkWar(시전자 가문, 피해자 가문, 지금 전쟁)`이다.
 *
 * ## 읽기만 한다(D6)
 * 재조립·등록은 실행 단계(`handlers/offensiveAtPlayer.ts`)가 한다. 아이템 경로가 부수효과 앞에서 같은 판정을
 * 쓰므로 거부 갈래가 피해자 레지스트리를 바꾸면 안 된다. 매혹 거부도 피해자 매혹 목록을 지우지 않는다 — 원본
 * :1080-1084에는 `del_charm_crt`가 없다(근접 command5.c:126-127과 다르다).
 *
 * 거부는 모두 원본 `return(0)`(또는 값 없는 `return;`)이라 마나·대기시간을 건드리지 않는다(D3).
 */

/** 공격 주문 매혹 거부 문구 — 원문 영어 그대로(magic1.c:1082, D15). */
export const SPELL_CHARM_REFUSAL_MESSAGE = "You just can't bring yourself to do that."

/** 게이트 의존 — 피해자 라이브 엔트리·등록 전투상태와 지금 전쟁의 조회만. */
export interface SpellPvpGateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  /** 지금 전쟁. 없으면 전쟁이 없다. */
  readonly familyWar?: Pick<FamilyWar, 'atWarFor'>
}

/** 게이트 입력 — 시전자 합성 flags·문서(레벨·가문), 시전자 전투상태(매혹 만료 시각), 방, 피해자 id, 시각. */
export interface SpellPvpGateInput {
  /**
   * 시전자 P-flag 합성 스냅샷. PCHAOS·PFAMIL만 읽으므로 투명 해제 전후 어느 값이든 된다(CAST는 해제 뒤 값,
   * 아이템 경로는 해제 전 판정 장면 값).
   */
  readonly casterFlags: string
  /** 시전자 문서 — 레벨과 가문 id(`family?.id ?? 0`, `checkWar` 입력)는 게이트가 꺼낸다. */
  readonly caster: Pick<Character, 'level' | 'family'>
  /** 시전자 전투상태 — 매혹 거부가 `characterId`·`charmedUntil`만 읽는다. */
  readonly casterState: Pick<PlayerCombatState, 'characterId' | 'charmedUntil'>
  readonly room: Pick<RoomNode, 'flags'>
  readonly victimId: string
  readonly now: number
}

/** 게이트 결과 — 통과면 피해자 라이브 엔트리와 등록 전투상태(조회한 참조 그대로), 거부면 오류 코드와 문구. */
export type SpellPvpGateResult =
  | {
      readonly ok: true
      readonly victim: LiveCharacter
      readonly victimState: PlayerCombatState
    }
  | {
      readonly ok: false
      readonly code: 'rule_rejected' | 'internal'
      readonly message: string
    }

export function checkSpellPlayerTarget(
  deps: SpellPvpGateDeps,
  input: SpellPvpGateInput,
): SpellPvpGateResult {
  const { caster, victimId, now } = input
  // 라이브·전투상태는 진입 래퍼가 짝으로 등록한다 — 하나라도 없으면 불변식 위반이다(근접 (7')과 같은 판정).
  const victim = deps.liveRegistry.get(victimId)
  const victimState = deps.combatRegistry.get(victimId)
  if (victim === undefined || victimState === undefined) {
    return { ok: false, code: 'internal', message: TARGET_STATE_MISSING_MESSAGE }
  }

  const gate = checkPvpGate(
    {
      attacker: { flags: input.casterFlags, level: caster.level },
      defender: {
        flags: composeCharacterFlags(victim.character, now),
        level: victim.character.level,
      },
      room: input.room,
      checkWarResult: checkWar(
        caster.family?.id ?? 0,
        victim.character.family?.id ?? 0,
        deps.familyWar?.atWarFor(input.casterState.characterId, victimId),
      ),
    },
    SPELL_PVP_RULES,
  )
  if (!gate.ok) return { ok: false, code: 'rule_rejected', message: gate.reason }

  // 매혹 거부(magic1.c:1080-1084) — 시전자가 매혹 중이고 피해자가 시전자를 매혹한 사람이면 끊는다.
  if (isPlayerCharmRefused(input.casterState, victimState, now)) {
    return { ok: false, code: 'rule_rejected', message: SPELL_CHARM_REFUSAL_MESSAGE }
  }
  return { ok: true, victim, victimState }
}
