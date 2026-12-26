// 만들던 캐릭터와, 무엇이 남았고 무엇을 바꿀 수 있는지의 규칙(character-create-screen 스펙 §3.4). 화면을 모른다.
import {
  ALIGNMENT_CHOICES,
  checkCharacterName,
  CLASS_LABELS,
  CREATION_STAT_MAX,
  CREATION_STAT_MIN,
  CREATION_STAT_TOTAL,
  GENDER_CHOICES,
  LAST_CREATE_CLASS,
  LAST_CREATE_RACE,
  RACE_LABELS,
  WEAPON_CHOICES,
  type NameRejectReason,
} from 'shared/protocol'

import type { CreateCharacterRequest } from '../transport/wsClient'

/** [힘, 민첩, 맷집, 지식, 신앙심]. 종족 보정을 더하기 전 값이다. */
type DraftStats = Readonly<CreateCharacterRequest['stats']>
export type StatIndex = 0 | 1 | 2 | 3 | 4

/** 아직 고르지 않은 칸은 null이다. */
export interface CharacterDraft {
  readonly name: string
  readonly gender: CreateCharacterRequest['gender'] | null
  readonly class: number | null
  readonly race: number | null
  readonly stats: DraftStats
  readonly weapon: CreateCharacterRequest['weapon'] | null
  readonly alignment: CreateCharacterRequest['alignment'] | null
}

/** 능력치는 원작이 예로 든 값이다. 성향은 싸움에 대한 동의라 모르고 정해지지 않게, 나머지는 비워 둔다. */
export const INITIAL_DRAFT: CharacterDraft = {
  name: '',
  gender: null,
  class: null,
  race: null,
  stats: [12, 10, 12, 10, 10],
  weapon: null,
  alignment: null,
}

/** 표의 0번은 고를 수 없는 값이다. */
const choicesFrom = (labels: readonly string[], last: number) =>
  labels.slice(1, last + 1).map((name, index) => ({ code: index + 1, name }))

export const CHOICE_FIELDS = {
  gender: { label: '성별', choices: GENDER_CHOICES },
  class: { label: '직업', choices: choicesFrom(CLASS_LABELS, LAST_CREATE_CLASS) },
  race: { label: '종족', choices: choicesFrom(RACE_LABELS, LAST_CREATE_RACE) },
  weapon: { label: '무기', choices: WEAPON_CHOICES },
  alignment: { label: '성향', choices: ALIGNMENT_CHOICES },
} as const

const CHOICE_KEYS = ['gender', 'class', 'race', 'weapon', 'alignment'] as const

/** 고르는 칸마다 고른 것의 이름. 고르지 않았으면 null이다. */
export function chosenNames(draft: CharacterDraft) {
  return CHOICE_KEYS.map((key) => {
    const { label, choices } = CHOICE_FIELDS[key]
    return { label, name: choices.find(({ code }) => code === draft[key])?.name ?? null }
  })
}

/** 아직 정하지 않은 칸의 이름. */
export function missingFields(draft: CharacterDraft): string[] {
  const unchosen = chosenNames(draft).filter(({ name }) => name === null)
  return [...(draft.name.trim() === '' ? ['이름'] : []), ...unchosen.map(({ label }) => label)]
}

/** 보내기 전에 아는 이름의 문제. 비어 있으면 아직 정하지 않은 것이라 문제가 아니다. */
export function nameProblem(name: string): NameRejectReason | null {
  const checked = checkCharacterName(name)
  return checked.ok || checked.reason === 'empty' ? null : checked.reason
}

/** 서버에 보낼 내용. 덜 골랐거나 이름에 문제가 있으면 null이다. */
export function requestOf(draft: CharacterDraft): CreateCharacterRequest | null {
  const { gender, class: classCode, race, stats, weapon, alignment } = draft
  const checked = checkCharacterName(draft.name)
  if (!checked.ok || gender === null || classCode === null || race === null) return null
  if (weapon === null || alignment === null) return null
  const { name } = checked
  return { name, gender, class: classCode, race, stats: [...stats], weapon, alignment }
}

export function remainingPoints(stats: DraftStats): number {
  return CREATION_STAT_TOTAL - stats.reduce((sum, stat) => sum + stat, 0)
}

export function canRaise(stats: DraftStats, index: StatIndex): boolean {
  return remainingPoints(stats) > 0 && stats[index] < CREATION_STAT_MAX
}

export function canLower(stats: DraftStats, index: StatIndex): boolean {
  return stats[index] > CREATION_STAT_MIN
}

export function changeStat(stats: DraftStats, index: StatIndex, by: 1 | -1): DraftStats {
  const next: CreateCharacterRequest['stats'] = [...stats]
  next[index] += by
  return next
}
