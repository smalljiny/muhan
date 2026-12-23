// 직업 전투 기술 이벤트(skill:meleeResult·skill:meleeReceived·skill:meleeObserved)의 로그 한 행 문구
// (melee-attack-skills §1.1.2, G2). describeSkillEvent가 이 모듈로 위임만 한다.
//
// 변환 규칙(describeSkillEvent 선례): 원문 낱말·띄어쓰기·마침표는 그대로 두고(원문의 겹공백 포함), `%M이`·
// `%M%j`는 `<이름>이/가`·`<이름>을/를`에서 받침에 맞춰 고르고, 끝의 `\n`은 빼고 여러 줄 원문은 공백 하나로 잇는다.
// - 본인(print(fd, …)): 기습 선행 → 명중/빗맞음 → 처치 순. 기습 선행은 몬스터 대상(command7.c:441)과 사람
//   대상(:458)의 원문 공백이 다르다.
// - 피해자(print(crt_ptr->fd, …)): 기습 선행은 두 줄(command7.c:417·459)이다. 기습 빗맞음은 broadcast_rom이라
//   피해자도 "그가/그녀가" 문구를 받는다. 처치 줄은 피해자 사망 처리가 따로 알리므로 두지 않는다(스펙 §1.1.2).
//   공격자가 null(피해자에게 투명)이면 이름을 `누군가`로 쓴다(combat:pvpReceived 선례) — 주어는 `누군가가`다.
// - 관찰자(broadcast_rom2·broadcast_rom): 기습 선행은 몬스터 대상(command7.c:443)과 사람 대상(:461, 느낌표)이
//   다르다. 기습 명중 관찰 문구는 원본에 없다.
// 기습 빗맞음 대명사는 공격자 성별(attackerMale·actorMale, 원본 PMALES)이다.
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared'

type MeleeSkillEvent = Extract<
  ServerEvent,
  { type: 'skill:meleeResult' | 'skill:meleeReceived' | 'skill:meleeObserved' }
>
type MeleeSkill = MeleeSkillEvent['skill']
type ReceivedEvent = Extract<MeleeSkillEvent, { type: 'skill:meleeReceived' }>

/** 문구 보간 값. subject는 조사가 붙은 공격자 주어(`철수가`·`누군가가`)다. */
interface PhraseContext {
  readonly subject: string
  readonly attacker: string
  readonly target: string
  readonly playerTarget: boolean
  readonly damage: number
  readonly male: boolean
}

/** 원문 한 조각. null이면 그 수신자에게 원문이 없다. */
type Phrase = (c: PhraseContext) => string | null

interface RolePhrases {
  readonly result: Phrase
  readonly received: Phrase
  readonly observed: Phrase
}

interface MeleeSkillTexts {
  /** 명중·빗맞음 앞에 붙는 선행 문구(기습만). */
  readonly lead?: RolePhrases
  readonly hit: RolePhrases
  readonly miss: RolePhrases
}

const NONE: Phrase = () => null

// command7.c:470·517
const backstabMissed: Phrase = (c) =>
  `${c.male ? '그' : '그녀'}가 기습을 시도했지만 상대방이 피했습니다.`

const MELEE_SKILL_TEXTS: Readonly<Record<MeleeSkill, MeleeSkillTexts>> = {
  backstab: {
    lead: {
      // command7.c:441(몬스터)·458(사람)
      result: (c) =>
        c.playerTarget
          ? `당신은 ${c.target}의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다.`
          : `당신은 ${c.target}의  뒤로 몰래  기어가 옆구리를  쿡~ 찌릅니다.`,
      // command7.c:417·459
      received: (c) =>
        `${c.subject} 당신의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다. ${c.subject} 당신의 옆구리를 쿡~ 찌릅니다.`,
      // command7.c:443(몬스터)·461(사람)
      observed: (c) =>
        c.playerTarget
          ? `${c.subject} ${c.target}의 옆구리를 쿡~ 찌릅니다!`
          : `${c.subject} ${c.target}의   옆구리를 쿡~  찌릅니다.`,
    },
    hit: {
      // command7.c:502·503
      result: (c) => `당신은 ${c.damage} 만큼의 피해를 주었습니다.`,
      received: (c) => `당신은  ${c.attacker}에게서  ${c.damage}   만큼의 피해를   입었습니다.`,
      observed: NONE,
    },
    // command7.c:516·517
    miss: { result: () => '허공을 쳤습니다.', received: backstabMissed, observed: backstabMissed },
  },
  circle: {
    hit: {
      // command8.c:457·459·461
      result: (c) => `당신은 이리저리 왔다갔다 하면서 ${withJosa(c.target, '을/를')} 교란시킵니다.`,
      received: (c) => `${c.subject} 당신주위를 어지럽게 돌아다닙니다.`,
      observed: (c) => `${c.subject} ${c.target} 주위를 뱅글뱅글 돕니다.`,
    },
    miss: {
      // command8.c:466·467·469
      result: () => '당신은 적을 교란시키는데 실패하였습니다.',
      received: (c) => `${c.subject} 당신을 교란시키려고 합니다.`,
      observed: (c) => `${c.subject} ${withJosa(c.target, '을/를')} 교란시키려고 합니다.`,
    },
  },
  bash: {
    hit: {
      // command8.c:665·668·667
      result: (c) => `당신은 ${c.damage}점의 맹공을 가했습니다.`,
      received: (c) => `${c.subject} ${c.damage}점의 맹공을 가했습니다.`,
      observed: (c) => `${c.subject} ${c.target}에게 맹공을 가합니다.`,
    },
    miss: {
      // command8.c:686·687·689 (성공률 실패 :695·696·698도 같다)
      result: () => '당신의 맹공이 실패했습니다.',
      received: (c) => `${c.subject} 당신에게 맹공을 가하려 합니다.`,
      observed: (c) => `${c.subject} ${c.target}에게 맹공을 가하려 합니다.`,
    },
  },
  kick: {
    hit: {
      // command8.c:1295·1298·1297
      result: (c) => `당신은 발차기로 ${c.damage}점의 공격을 가했습니다.`,
      received: (c) => `${c.subject} 발차기로 ${c.damage}점의 공격을 가했습니다.`,
      observed: (c) => `${c.subject} ${c.target}에게 발차기로 공격을 가합니다.`,
    },
    miss: {
      // command8.c:1319·1320·1322 (성공률 실패 :1328·1329·1331도 같다)
      result: () => '당신의 발차기가 실패했습니다.',
      received: (c) => `${c.subject} 당신에게 발차기를 하려고 합니다.`,
      observed: (c) => `${c.subject} ${c.target}에게 발차기를 하려고 합니다.`,
    },
  },
}

// command7.c:505·507, command8.c:674·677·1307·1310 — 교란은 died가 항상 false다(스키마 refine).
const KILLED: RolePhrases = {
  result: (c) => `당신은 ${withJosa(c.target, '을/를')} 죽였습니다.`,
  received: NONE,
  observed: (c) => `${c.subject} ${withJosa(c.target, '을/를')} 죽였습니다.`,
}

type Role = keyof RolePhrases

const UNKNOWN_ATTACKER = '누군가'
const EMPTY_CONTEXT: PhraseContext = {
  subject: '',
  attacker: '',
  target: '',
  playerTarget: false,
  damage: 0,
  male: false,
}

/** 수신자 역할과 보간 값. 그 역할 문구가 쓰지 않는 칸은 빈 값이다. */
function contextOf(event: MeleeSkillEvent): { role: Role; context: PhraseContext } {
  if (event.type === 'skill:meleeResult') {
    const { target, damage } = event
    const playerTarget = target.kind === 'player'
    return {
      role: 'result',
      context: { ...EMPTY_CONTEXT, target: target.name, playerTarget, damage },
    }
  }
  if (event.type === 'skill:meleeReceived') {
    const { attacker, attackerMale: male, damage } = event
    const name = attacker?.name ?? UNKNOWN_ATTACKER
    const context = {
      ...EMPTY_CONTEXT,
      subject: actorSubject(attacker),
      attacker: name,
      damage,
      male,
    }
    return { role: 'received', context }
  }
  const { actor, actorMale: male, target } = event
  const context = {
    ...EMPTY_CONTEXT,
    subject: actorSubject(actor),
    attacker: actor.name,
    target: target.name,
    playerTarget: target.kind === 'player',
    male,
  }
  return { role: 'observed', context }
}

// 공격자 주어 — 조사까지 붙인 형태다. 피해자에게 투명한 공격자(null)는 `누군가가`(describeEvent 선례).
function actorSubject(actor: ReceivedEvent['attacker']): string {
  return actor === null ? '누군가가' : withJosa(actor.name, '이/가')
}

// 여러 문장을 공백 하나로 이어 한 줄로 만든다(null은 건너뛴다).
function joinSentences(sentences: readonly (string | null)[]): string {
  return sentences.filter((s): s is string => s !== null).join(' ')
}

/** 직업 전투 기술 이벤트의 로그 문구 — 선행·명중/빗맞음·처치 조각을 공백으로 잇는다. */
export function describeMeleeSkillEvent(event: MeleeSkillEvent): string {
  const texts = MELEE_SKILL_TEXTS[event.skill]
  const { role, context } = contextOf(event)
  const phrases = [
    texts.lead,
    event.succeeded ? texts.hit : texts.miss,
    event.died ? KILLED : undefined,
  ]
  return joinSentences(phrases.map((p) => p?.[role](context) ?? null))
}
