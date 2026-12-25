// 직업 대기 공유 기술 이벤트(skill:turnCooldownResult·skill:turnCooldownObserved)의 로그 한 행 문구
// (turn-cooldown-skills §1.1.3, G2). describeSkillEvent가 이 모듈로 위임만 한다.
//
// 표시 규칙(D16):
// - 원문 낱말·마침표·줄 안 겹공백·오타(빙글비글·혼을소멸·모든기)는 그대로 둔다. 마침표 없는 원문도 그대로다.
// - 조사는 이름의 받침으로 고른다 — `%M이`·`%M가`·`%M%j("1")`는 `<이름>이/가`, `%M을`·`%m을`·
//   `%M%j("3")`은 `<이름>을/를`.
// - 문구 표는 원본 print/broadcast_rom 문자열을 `\n`까지 그대로 옮긴다. 그리는 시점에 `\n`으로 나눠 줄 끝
//   공백을 지우고, 빈 줄(공백만 남은 줄 포함)은 버린 뒤 공백 하나로 잇는다. 줄 앞 공백은 남는다(흡성대법
//   처치 관찰 " <대상>의 기운이").
// - 한 이벤트 = 한 행. 갈래 문구를 원본 출력 순서(성공 → 급소/피해 → 처치)대로 잇는다.
// - 관찰자 damage는 혈도봉쇄·독살포 문구에만 있다. 방혼술·흡성대법 방 문구에는 수치가 없다.
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared'

type TurnCooldownEvent = Extract<
  ServerEvent,
  { type: 'skill:turnCooldownResult' | 'skill:turnCooldownObserved' }
>
type TurnCooldownSkill = TurnCooldownEvent['skill']
type Outcome = TurnCooldownEvent['outcome']

/** 문구 보간 값. actor는 관찰자 문구의 행위자 이름이다(본인 문구는 빈 값). */
interface PhraseContext {
  readonly actor: string
  readonly target: string
  readonly damage: number
}

/** 원본 print 한 번의 문자열(`\n` 포함). */
type Phrase = (c: PhraseContext) => string

interface RolePhrases {
  readonly result: readonly Phrase[]
  readonly observed: readonly Phrase[]
}

interface SkillTexts {
  /** 기술별 허용 갈래만 둔다(§3.2 허용 표). */
  readonly outcomes: Readonly<Partial<Record<Outcome, RolePhrases>>>
  /** damaged·died일 때 뒤에 붙는 처치 문구. */
  readonly killed: RolePhrases
}

// command7.c:1282·1284·1389·1391 — 혈도봉쇄·독살포 처치 문구가 같다.
const PHYSICAL_KILLED: RolePhrases = {
  result: [(c) => `\n당신은 ${withJosa(c.target, '을/를')} 죽였습니다.`],
  observed: [
    (c) => `\n${withJosa(c.actor, '이/가')}    ${withJosa(c.target, '을/를')}    죽였습니다.`,
  ],
}

// command7.c:1268·1271
const stopResult: Phrase = () =>
  '\n당신은 적의 혈도를 재빨리 봉쇄했습니다.\n적의 혈도를 짚어 주문을 봉쇄했습니다.\n '
const stopObserved: Phrase = (c) =>
  `\n${withJosa(c.actor, '이/가')} 적의 혈도를 재빨리 봉쇄했습니다.\n${c.target}의 혈도가 짚혀 주문이 봉쇄되었습니다.\n`

// command7.c:1374·1377
const poisonResult: Phrase = (c) =>
  `\n당신은 적에게 독을 뿌렸습니다.\n${c.target}의 몸이 중독되었습니다.\n `
const poisonObserved: Phrase = (c) =>
  `\n${withJosa(c.actor, '이/가')} 적에게 독을 뿌렸습니다.\n${c.target}의 몸이 중독되었습니다.\n`

// magic3.c:244·256·259 — 방혼술 방 문구 첫 두 줄은 소멸·피해가 같다.
const turnObservedLead = (c: PhraseContext): string =>
  `\n${withJosa(c.actor, '이/가')} 부적을 하늘로 날리며 혼을 소환시키는 방혼술의 \n주문을 외칩니다.\n`
const TURN_RESULT_LEAD = '\n부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다.\n'

// magic3.c:361·364
const absorbResult: Phrase = () =>
  '\n손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다.\n적의 몸에서 기가 흘러나와 손으로\n빨려 들어갑니다.\n '
const absorbObserved: Phrase = (c) =>
  `\n${withJosa(c.actor, '이/가')} 손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다.\n${c.target}의 몸에서 기가 흘러나와 손으로 빨려듭니다.\n`

const TURN_COOLDOWN_TEXTS: Readonly<Record<TurnCooldownSkill, SkillTexts>> = {
  magic_stop: {
    outcomes: {
      resisted: {
        // command7.c:1260·1263
        result: [
          () => '\n당신은 적의 혈도를 재빨리 봉쇄했습니다.\n그러나 적이 살짝 피해 빗나갔습니다.\n',
        ],
        observed: [
          (c) =>
            `\n${withJosa(c.actor, '이/가')} 적의 혈도를 재빨리 봉쇄했습니다.\n그러나 ${withJosa(c.target, '이/가')} 살짝 피했습니다.\n`,
        ],
      },
      applied: { result: [stopResult], observed: [stopObserved] },
      damaged: {
        // command7.c:1275·1277
        result: [
          stopResult,
          (c) => `${c.target}의 급소를 짚어서 ${c.damage}의 피해를 입혔습니다.\n`,
        ],
        observed: [
          stopObserved,
          (c) =>
            `${withJosa(c.actor, '이/가')} ${c.target}의 급소를 짚어서 ${c.damage}의 피해를 입혔습니다.\n`,
        ],
      },
    },
    killed: PHYSICAL_KILLED,
  },
  poison_mon: {
    outcomes: {
      resisted: {
        // command7.c:1366·1369
        result: [() => '\n당신은 적에게 독을 뿌렸습니다.\n그러나 적이 살짝 피해 실패했습니다.\n'],
        observed: [
          (c) =>
            `\n${withJosa(c.actor, '이/가')} 적에게 독을 뿌렸습니다.\n그러나  ${withJosa(c.target, '이/가')} 살짝 피했습니다.\n`,
        ],
      },
      applied: { result: [poisonResult], observed: [poisonObserved] },
      damaged: {
        // command7.c:1382·1384
        result: [
          poisonResult,
          (c) =>
            `${withJosa(c.target, '을/를')} 중독을  시켜서 ${c.damage}의  피해를 입혔습니다.\n`,
        ],
        observed: [
          poisonObserved,
          (c) =>
            `${withJosa(c.actor, '이/가')} ${withJosa(c.target, '을/를')} 중독을  시켜서 ${c.damage}의  피해를 입혔습니다.\n`,
        ],
      },
    },
    killed: PHYSICAL_KILLED,
  },
  turn: {
    outcomes: {
      resisted: {
        // magic3.c:231·234
        result: [
          (c) =>
            `\n부적을 하늘로 날리며 혼을 소환하는 방혼술의 주문을 \n외쳤습니다.하지만 주문이 튕겨져 나오면서 ${withJosa(c.target, '이/가')} 당신의 주술을 \n견뎌냈습니다.\n`,
        ],
        observed: [
          (c) =>
            `${turnObservedLead(c)}하지만 주문이 튕겨져 나오면서 ${withJosa(c.target, '이/가')} 그의 주술을 \n견뎌냈습니다.\n`,
        ],
      },
      destroyed: {
        // magic3.c:241·244 — 소멸은 처치 문구 없이 die만 부른다.
        result: [
          (c) =>
            `${TURN_RESULT_LEAD}부적이 빙글비글 돌면서 소용돌이를 일으키자 그 자리에서 저승사자가\n올라와 ${c.target}의 혼을 소멸시켜 버렸습니다.\n `,
        ],
        observed: [
          (c) =>
            `${turnObservedLead(c)}부적이 빙글빙글 돌면서 소용돌이를 일으키자 그 자리에서 \n저승사자가 올라와 ${c.target}의 혼을소멸시켜 버렸습니다.\n`,
        ],
      },
      damaged: {
        // magic3.c:256·259 — 방 문구에는 수치가 없다.
        result: [
          (c) =>
            `${TURN_RESULT_LEAD}부적이 ${c.target}의 몸을 공격하며 ${c.damage}만큼의 타격을 입혔습니다\n`,
        ],
        observed: [
          (c) => `${turnObservedLead(c)}부적이 ${c.target}의 몸을 공격하며 타격을 입혔습니다\n`,
        ],
      },
    },
    killed: {
      // magic3.c:263·266
      result: [
        (c) =>
          `\n당신은 ${c.target}의 혼을 소멸시켰습니다.\n${c.target}의 몸에서 혼이 사라지자 녹아버립니다.\n`,
      ],
      observed: [
        (c) =>
          `\n${withJosa(c.actor, '이/가')} ${c.target}의  혼을 소멸시켰습니다.\n\n${c.target}의 혼이 사라지자 몸이 녹아버립니다.\n`,
      ],
    },
  },
  absorb: {
    outcomes: {
      resisted: {
        // magic3.c:352·355
        result: [
          (c) =>
            `\n손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 \n외쳤습니다.하지만 주문이 튕겨져 나오면서 ${withJosa(c.target, '이/가')} 당신의 주술을 \n견뎌냈습니다.\n`,
        ],
        observed: [
          (c) =>
            `\n${withJosa(c.actor, '이/가')} 손을 적에게 뻗으며 기를 흡수하는 흡성대법의 \n주문을 외칩니다.\n하지만 주문이 튕겨져 나오면서 ${withJosa(c.target, '이/가')} 그의 주술을 \n견뎌냈습니다.\n`,
        ],
      },
      // magic3.c:369 — 반동 문구는 본인 print뿐이다.
      backlash: {
        result: [absorbResult, () => '\n윽! 악령의 사악한 기운이 당신에게 흘러듭니다.\n'],
        observed: [absorbObserved],
      },
      // magic3.c:376-383 — 흡수 피해는 문구가 없고 처치일 때만 처치 문구가 붙는다.
      damaged: { result: [absorbResult], observed: [absorbObserved] },
    },
    killed: {
      // magic3.c:388·391
      result: [
        (c) =>
          `\n당신은 ${c.target}의 모든기를 흡수했습니다.\n${c.target}의 몸에서 기가 빠지자 쓰러져 버립니다.\n`,
      ],
      observed: [
        (c) =>
          `\n${withJosa(c.actor, '이/가')} ${c.target}의  모든기를 흡수했습니다.\n\n ${c.target}의 기운이 ${c.actor} 의 몸 주위로 둘러싸이면서 하얀 기운을 내뿜습니다.\n\n${c.target}의 몸에서 기가 빠지자 쓰러져 버립니다.\n`,
      ],
    },
  },
}

// 원문 한 조각의 `\n`을 D16 규칙으로 접는다 — 줄 끝 공백 제거, 빈 줄 버림, 공백 하나로 잇기.
function foldLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '')
}

/** 대기 공유 기술 이벤트의 로그 문구 — 갈래·처치 조각을 원본 출력 순서대로 한 행으로 잇는다. */
export function describeTurnCooldownSkillEvent(event: TurnCooldownEvent): string {
  const texts = TURN_COOLDOWN_TEXTS[event.skill]
  const role = event.type === 'skill:turnCooldownResult' ? 'result' : 'observed'
  const context: PhraseContext = {
    actor: event.type === 'skill:turnCooldownObserved' ? event.actor.name : '',
    target: event.target.name,
    damage: event.damage,
  }
  const branch = texts.outcomes[event.outcome]?.[role] ?? []
  const killed = event.died && event.outcome === 'damaged' ? texts.killed[role] : []
  return [...branch, ...killed].flatMap((phrase) => foldLines(phrase(context))).join(' ')
}
