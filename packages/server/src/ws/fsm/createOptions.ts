import { classLabel, raceLabel, type PromptOption } from 'shared'
import { CREATE_CONFIRM_VALUE, type CreateStep } from './sessionModel.js'

/** 고를 수 있는 직업·종족 코드의 끝. 직업은 ASSASSIN(1)~THIEF(8), 종족은 DWARF(1)~GNOME(8)이다. */
export const LAST_CREATE_CLASS = 8
export const LAST_CREATE_RACE = 8

function numbered(labels: readonly string[]): readonly PromptOption[] {
  return labels.map((label, index) => ({ value: String(index + 1), label }))
}

/** 1부터 last까지의 코드. */
function codes(last: number): number[] {
  return Array.from({ length: last }, (_, index) => index + 1)
}

/**
 * 고르는 단계의 선택지. 이름은 원작 create_ply(command1.c)의 것이고, 값은 메뉴 번호가 아니라 저장하는 코드다.
 * 원작 종족 메뉴의 번호는 코드와 다르다.
 */
const OPTIONS: Partial<Record<CreateStep, readonly PromptOption[]>> = {
  gender: numbered(['남자', '여자']),
  class: numbered(codes(LAST_CREATE_CLASS).map(classLabel)),
  weapon: numbered(['도', '검', '봉', '창', '궁']),
  alignment: numbered(['선함', '악함']),
  race: numbered(codes(LAST_CREATE_RACE).map(raceLabel)),
  confirm: [{ value: CREATE_CONFIRM_VALUE, label: '이 캐릭터로 시작' }],
}

/** 생성 단계의 선택지. 이름과 능력치처럼 글로 답하는 단계는 undefined다. */
export function createOptions(step: CreateStep): PromptOption[] | undefined {
  const options = OPTIONS[step]
  return options === undefined ? undefined : [...options]
}
