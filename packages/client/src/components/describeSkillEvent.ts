// 직업 기술 결과·관찰·만료 이벤트의 로그 한 행 문구를 만드는 순수 함수(class-self-buff-skills §1.1.1, G6).
// describeEvent.ts가 800줄 상한에 가까워 describeAccountEvent 선례대로 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// - skill:selfBuffResult(본인 결과)는 command9.c 성공·실패 본인 문구다. 두 줄 원문(`\n`으로 나뉜 성공 문구)은
//   공백 하나로 잇는다(combat:upDmgResult 선례).
// - skill:selfBuffObserved(같은 방 관찰)는 broadcast_rom 문구다. `%M이`는 `<이름>이/가`로 쓴다 — 조사는
//   이름의 받침으로 고른다(combat:upDmgObserved 선례). 신원법은 성공·실패 방송이 같다(command9.c:180·188).
// - skill:selfBuffExpired(만료)는 player.c update_ply 문구다.
// 문구 표는 기술 키별 Record라 기술이 늘면 누락이 컴파일 오류로 드러난다.
import { withJosa } from 'shared/naming'
import type { SelfBuffSkill, ServerEvent } from 'shared'

import { describeMeleeSkillEvent } from './describeMeleeSkillEvent'
import { describeTurnCooldownSkillEvent } from './describeTurnCooldownSkillEvent'

interface SelfBuffTexts {
  /** 성공 본인 문구 — 원문 줄 단위. */
  readonly succeeded: readonly string[]
  readonly failed: string
  /** 관찰 문구에서 `<이름>이/가 ` 뒤에 오는 부분. */
  readonly observedSucceeded: string
  readonly observedFailed: string
  readonly expired: string
}

const SELF_BUFF_TEXTS: Readonly<Record<SelfBuffSkill, SelfBuffTexts>> = {
  haste: {
    succeeded: ['당신의 동작이 좀더 민첩해진것 같습니다.'],
    failed: '활보법이 실패하였습니다.',
    observedSucceeded: '활보법을 사용하였습니다.',
    observedFailed: '활보법을 써봅니다.',
    expired: '당신의 몸이 느려졌습니다.',
  },
  pray: {
    succeeded: ['당신은 매우 신앙심이 깊어지는 것을 느낄 수 있습니다.'],
    failed: '당신의 기원에 대한 신의 응답이 없습니다.',
    observedSucceeded: '신에게 기원합니다.',
    observedFailed: '신에게 기원합니다.',
    expired: '당신의 믿음이 약해졌습니다.',
  },
  power: {
    succeeded: [
      '당신은 가부좌를 틀고 기를 모으기 시작합니다.',
      '온몸으로 기가 퍼져나가는것을 느낍니다.',
    ],
    failed: '기공집결이 실패하였습니다.',
    observedSucceeded: '가부좌를 틀고 앉아 기를 모읍니다.',
    observedFailed: '기공집결을 시도합니다.',
    expired: '당신의 힘이 약해졌습니다.',
  },
  accurate: {
    succeeded: ['당신은 당신의 무기에 피를 먹입니다.', '무기에 살기가 감도는 것을 느낍니다.'],
    failed: '살기충전이 실패하였습니다.',
    observedSucceeded: '그의 무기에 피를 먹입니다.',
    observedFailed: '그의 무기에 살기충전을 시도합니다.',
    expired: '당신의 무기가 살기를 잃었습니다.',
  },
  meditate: {
    succeeded: ['당신은 자리에 앉아 참선에 들어갑니다.', '새롭게 사물을 바라보는 눈이 뜨였습니다.'],
    failed: '참선도중 주화입마에 빠졌습니다.',
    observedSucceeded: '자리에 앉아 참선을 행합니다.',
    observedFailed: '참선을 하다가 주화입마에 빠졌습니다.',
    expired: '참선의 영향력이 떨어졌습니다.',
  },
}

/** 직업 기술 이벤트의 로그 문구. skill: 밖의 이벤트는 undefined다. */
export function describeSkillEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'skill:selfBuffResult': {
      const texts = SELF_BUFF_TEXTS[event.skill]
      return event.succeeded ? texts.succeeded.join(' ') : texts.failed
    }
    case 'skill:selfBuffObserved': {
      const texts = SELF_BUFF_TEXTS[event.skill]
      const rest = event.succeeded ? texts.observedSucceeded : texts.observedFailed
      return `${withJosa(event.actor.name, '이/가')} ${rest}`
    }
    case 'skill:selfBuffExpired':
      return SELF_BUFF_TEXTS[event.skill].expired
    case 'skill:meleeResult':
    case 'skill:meleeReceived':
    case 'skill:meleeObserved':
      return describeMeleeSkillEvent(event)
    case 'skill:turnCooldownResult':
    case 'skill:turnCooldownObserved':
      return describeTurnCooldownSkillEvent(event)
    default:
      return undefined
  }
}
