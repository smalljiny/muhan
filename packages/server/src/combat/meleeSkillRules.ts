import { withJosa } from 'shared'
import { isPlayerCharmRefused } from './charmList.js'
import type { MeleeSkill } from './meleeSkill.js'
import type { PvpRules } from './pvp.js'
import type { PlayerCombatState } from './playerState.js'

/**
 * 직업 전투 기술 규칙표 — 사전 단계 순서(D3·OQ8), 거부 문구, 기술용 PvP 규칙표(D7), 피해자 방향 매혹
 * 판정(D8·OQ2). 원본 command7.c:342-522(backstab), command8.c:340-477(circle)·487-703(bash)·
 * 1157-1336(kick). 문구는 끝의 `\n`을 빼고 원문 공백을 그대로 두며, 이름 뒤 조사는 `%M%j`("3")와
 * 원문에 박힌 `%s를` 모두 이름의 받침으로 고른다. 대명사 뒤의 조사는 고정한다.
 */

/** 사전 단계(부작용 없음) — 핸들러가 `MELEE_SKILL_STEPS[skill]` 순서로 실행한다. 실행 단계는 따로 둔다. */
export type MeleeSkillStep =
  'class' | 'blind' | 'weapon' | 'wait' | 'target' | 'fighting' | 'pvp' | 'munkil' | 'charm2'

/**
 * 기술별 사전 단계 순서. 교란은 실명 검사가 없고 인자 없음은 클라이언트가 막는다. 교란·차기에는
 * "이미 싸우는 중" 검사가 없다. `munkil`·`charm2`는 기습만 해제 앞에서 본다(나머지는 실행 단계).
 */
export const MELEE_SKILL_STEPS: Readonly<Record<MeleeSkill, readonly MeleeSkillStep[]>> = {
  // command7.c:352-427
  backstab: ['class', 'blind', 'weapon', 'wait', 'target', 'fighting', 'pvp', 'munkil', 'charm2'],
  // command8.c:361-420
  circle: ['class', 'target', 'pvp', 'wait'],
  // command8.c:499-573
  bash: ['blind', 'class', 'target', 'fighting', 'pvp', 'wait'],
  // command8.c:1169-1238
  kick: ['blind', 'class', 'target', 'pvp', 'wait'],
}

/**
 * 사람 대상 질의의 EUC-KR 최소 바이트 — 방 사람 해석 단계에만 적용한다(몬스터 해석에는 길이 검사가 없다).
 * 기습·교란·맹공은 `strlen < 2`면 미해석(command7.c:378, command8.c:375·522), 차기는 검사 없음(:1192).
 */
export const MELEE_SKILL_PLAYER_QUERY_MIN_BYTES: Readonly<Record<MeleeSkill, number>> = {
  backstab: 2,
  circle: 2,
  bash: 2,
  kick: 0,
}

/** 성별 대명사 — 원본 `F_ISSET(crt_ptr, MMALES) ? "그" : "그녀"`. */
const pronoun = (male: boolean): string => (male ? '그' : '그녀')

/** 기술별 거부 문구. 기술에 해당 단계가 없으면 항목도 없다. */
export interface MeleeSkillTexts {
  readonly classRejected: string
  /** 인자 없음 또는 실명 — 교란은 인자 없음만. */
  readonly noTarget: string
  readonly notFound: string
  readonly weaponRequired?: string
  /** 몬스터가 이미 나를 적으로 가짐(기습·맹공). */
  readonly alreadyFighting?: (male: boolean) => string
  /** MUNKIL. */
  readonly unkillable: (male: boolean) => string
  /** MMGONL(교란 없음). */
  readonly magicOnly?: (name: string) => string
  /** MENONL(교란 없음). */
  readonly enchantedOnly?: (name: string) => string
  /** 매혹2 — 대상 이름이 공격자 매혹 목록에 있음(기습만). */
  readonly charm2?: (name: string) => string
  /** 플레이어 매혹 거부(스펙 §1.1.3). */
  readonly playerCharmed: (name: string) => string
}

export const MELEE_SKILL_TEXT: Readonly<Record<MeleeSkill, MeleeSkillTexts>> = {
  backstab: {
    // command7.c:354
    classRejected: '도둑과 자객만 사용할 수 있는 기술입니다.',
    // command7.c:358
    noTarget: '누구를 기습하시려구요?',
    // command7.c:379
    notFound: '그런건 여기 없어요.',
    // command7.c:363
    weaponRequired: '기습을 하시려면 도나 검종류의 무기가 필요합니다.',
    // command7.c:384
    alreadyFighting: (male) => `당신은 ${pronoun(male)}와 싸울 수 없습니다.`,
    // command7.c:420
    unkillable: (male) => `당신은 ${pronoun(male)}를 해칠수 없습니다.`,
    // command7.c:445
    magicOnly: (name) => `당신의 무기는 ${name}에게는 아무 소용이 없습니다.`,
    // command7.c:451
    enchantedOnly: (name) => `당신의 무기는 ${name}에게 아무 소용이 없습니다.`,
    // command7.c:425
    charm2: (name) =>
      `당신은  ${withJosa(name, '을/를')}  너무 좋아해서   그렇게 할 용기가   나지 않는군요.`,
    // command7.c:414
    playerCharmed: (name) =>
      `당신은 ${withJosa(name, '을/를')} 아끼기 때문에 그를 해칠 수 없습니다.`,
  },
  circle: {
    // command8.c:363
    classRejected: '권법가와 검사만 쓸수 있는 기술입니다.',
    // command8.c:353
    noTarget: '누구를 교란시키려구요?',
    // command8.c:376
    notFound: '그런것은 여기 없습니다.',
    // command8.c:440
    unkillable: (male) => `당신은 ${pronoun(male)}를 해칠수 없습니다.`,
    // command8.c:408
    playerCharmed: (name) =>
      `당신은 ${withJosa(name, '을/를')} 너무 좋아해서 그렇게 할 수 없습니다.`,
  },
  bash: {
    // command8.c:510
    classRejected: '권법가와 검사만 쓸수 있는 기술입니다.',
    // command8.c:500
    noTarget: '누굴 때립니까?',
    // command8.c:523
    notFound: '그런 것은 여기 없습니다.',
    // command8.c:530
    alreadyFighting: (male) => `당신은 ${pronoun(male)}와 싸우는 중입니다.`,
    // command8.c:588
    unkillable: (male) => `당신은 ${pronoun(male)}를 해칠 수 없습니다.`,
    // command8.c:593
    magicOnly: (name) => `당신의 무기가 ${name}에게 아무소용이 없는듯 합니다.`,
    // command8.c:600
    enchantedOnly: (name) => `당신의 무기가 ${name}에게 아무 소용이 없는듯 합니다.`,
    // command8.c:561
    playerCharmed: (name) => `당신은 ${withJosa(name, '을/를')} 너무 좋아해 그렇게 할 수 없습니다.`,
  },
  kick: {
    // command8.c:1175
    classRejected: '권법가만 쓸수 있는 기술입니다.',
    // command8.c:1170
    noTarget: '누굴 공격합니까?',
    // command8.c:1193
    notFound: '그런 것은 여기 없습니다.',
    // command8.c:1253
    unkillable: (male) => `당신은 ${pronoun(male)}를 해칠 수 없습니다.`,
    // command8.c:1258
    magicOnly: (name) => `당신의 공격이 ${name}에게 아무소용이 없는듯 합니다.`,
    // command8.c:1265
    enchantedOnly: (name) => `당신의 공격이 ${name}에게 아무 소용이 없는듯 합니다.`,
    // command8.c:1226
    playerCharmed: (name) => `당신은 ${withJosa(name, '을/를')} 너무 좋아해 그렇게 할 수 없습니다.`,
  },
}

/** 네 기술 공통 — RNOKIL·피해자 선함 문구는 같고, 선악 검사에 레벨 조건이 없으며 통과해도 대기 증분이 없다. */
const skillPvpRules = (attackerGood: string): PvpRules => ({
  messages: {
    // command7.c:390, command8.c:383·536·1201
    noKill: '이 방에서는 싸울 수 없습니다.',
    attackerGood,
    // command7.c:399, command8.c:393·546·1211
    defenderGood: '그 사용자는 선해서 보호받고 있습니다.',
  },
  lowLevelGuard: false,
  cooldownIncrement: 0,
})

/** 기술용 PvP 규칙표(D7) — `checkPvpGate(input, SKILL_PVP_RULES[skill])`. */
export const SKILL_PVP_RULES: Readonly<Record<MeleeSkill, PvpRules>> = {
  // command7.c:395
  backstab: skillPvpRules('당신은 선해서 다른 사람을 공격할 수 없습니다.'),
  // command8.c:389
  circle: skillPvpRules('당신은 선해서 다른 사용자를 공격할 수 없습니다.'),
  // command8.c:542
  bash: skillPvpRules('당신은 선해서 다른 사용자를 공격할 수 없습니다.'),
  // command8.c:1207
  kick: skillPvpRules('당신은 선해서 다른 사용자를 공격할 수 없습니다.'),
}

/**
 * 교란·맹공·차기의 플레이어 매혹 거부 — **피해자**가 매혹 중(`charmedUntil >= now`, 0은 매혹 아님)이고
 * 피해자 `charmedPlayers`에 공격자가 있으면 참. 원본 command8.c:407·560·1225
 * `is_charm_crt(ply_ptr->name, crt_ptr) && F_ISSET(crt_ptr, PCHARM)`(crt_ptr = 피해자) 그대로다(OQ2,
 * 원본 오기로 보이나 as-shipped). 기습은 공격자 방향인 `charmList.ts` `isPlayerCharmRefused`를 쓴다.
 * 매혹 목록을 지우지 않는다(D8).
 */
export function isVictimCharmRefused(
  victim: Pick<PlayerCombatState, 'charmedUntil' | 'charmedPlayers'>,
  attackerId: string,
  now: number,
): boolean {
  // 공격자 방향 판정의 두 필드를 피해자 쪽에서 읽는다 — 만료 규칙(0·`< now`)을 한 곳에 둔다.
  return isPlayerCharmRefused(
    { charmedUntil: victim.charmedUntil, characterId: attackerId },
    victim,
    now,
  )
}
