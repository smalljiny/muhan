import type { TurnCooldownSkill } from './turnCooldownSkill.js'

/**
 * 대기 공유 기술 서버 거부 문구 — 원문(스펙 §1.1.1) 그대로, 끝의 `\n`만 뺀다.
 * MUNKIL 문구의 대명사는 대상 MMALES면 "그", 아니면 "그녀"다(`%s`, command7.c:1247 등).
 */
export interface TurnCooldownSkillText {
  readonly classOnly: string
  readonly noCreature: string
  /** 방혼술만 — 대상이 MUNDED가 아니면. */
  readonly notUndead?: string
  readonly unkillable: (male: boolean) => string
}

/** 대상 없음 — 네 기술 공통(command7.c:1227·1333, magic3.c:185·312). */
const NO_CREATURE = '그런 괴물은 존재하지 않습니다.'

function pronoun(male: boolean): string {
  return male ? '그' : '그녀'
}

export const TURN_COOLDOWN_SKILL_TEXT: Readonly<Record<TurnCooldownSkill, TurnCooldownSkillText>> =
  {
    // command7.c:1220·1227·1246
    magic_stop: {
      classOnly: '포졸만이 혈도봉쇄를 사용할수 있습니다.',
      noCreature: NO_CREATURE,
      unkillable: (male) => `당신은 ${pronoun(male)}의 혈도를 봉쇄할수 없습니다.`,
    },
    // command7.c:1325·1333·1353
    poison_mon: {
      classOnly: '자객만이 가능합니다.',
      noCreature: NO_CREATURE,
      unkillable: (male) => `당신은 ${pronoun(male)}를 중독시킬수 없습니다.`,
    },
    // magic3.c:176·185·191·214
    turn: {
      classOnly: '불제자와 무사만이 방혼술을 사용할수 있습니다.',
      noCreature: NO_CREATURE,
      notUndead: '죽은 괴물에게만 사용가능합니다.',
      unkillable: (male) => `당신은 ${pronoun(male)}의 혼을 소멸시킬 수 없습니다.`,
    },
    // magic3.c:303·312·335
    absorb: {
      classOnly: '도술사만이 흡성대법을 사용할수 있습니다.',
      noCreature: NO_CREATURE,
      unkillable: (male) => `당신은 ${pronoun(male)}의 기를 흡수할수 없습니다.`,
    },
  }
