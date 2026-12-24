// 본인 설정 상태 전이와, 설정 목록(character:options)을 로그에 그리는 방법 — 순수 함수 모듈. 전송 계층 클래스를
// import하지 않는다(inventoryState.ts 관례).
// - 서버는 `설정`을 친 때와 값을 바꾼 때 모두 같은 목록을 보낸다. 표를 그릴지 바뀐 것만 적을지는 앞의 값과 견줘 정한다.
// - 상태가 바뀌지 않으면 같은 참조를 돌려줘 설정 표를 다시 그리지 않게 한다.

import type { ServerEvent, ServerEventPayload } from 'shared/protocol'

/** 본인의 설정 — character:options 페이로드를 그대로 쓰는 계약 파생 타입이다. */
export type OptionsState = Readonly<ServerEventPayload<'character:options'>>

/** 설정의 키. 표와 바뀐 줄이 이 순서를 따른다. */
export const OPTION_STATE_KEYS = [
  'tells',
  'broadcast',
  'cheer',
  'wimpy',
  'familyRecall',
] as const satisfies readonly (keyof OptionsState)[]

export type OptionStateKey = (typeof OPTION_STATE_KEYS)[number]

/** 설정 목록을 로그에 그리는 방법. changed의 keys는 바뀐 설정이고 OPTION_STATE_KEYS의 순서다. */
export type OptionsDisplay =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'table' }
  | { readonly kind: 'changed'; readonly keys: readonly OptionStateKey[] }

type ClearedOption = Extract<ServerEvent, { type: 'character:optionCleared' }>['option']

/** 해제한 뒤의 값. 수동공격은 설정 목록에 없다. */
const CLEARED: Readonly<Record<ClearedOption, Partial<OptionsState>>> = {
  wimpy: { wimpy: null },
  familyRecall: { familyRecall: false },
  tells: { tells: true },
  broadcast: { broadcast: true },
  manualAttack: {},
}

function changedKeys(previous: OptionsState, next: OptionsState): readonly OptionStateKey[] {
  return OPTION_STATE_KEYS.filter((key) => previous[key] !== next[key])
}

/**
 * 이벤트를 받은 뒤의 지금 설정. 해제는 값을 아는 때만 고친다. session:entered와, 직전 캐릭터(characterId)가 아닌
 * 캐릭터의 session:resumed는 남의 값을 남기지 않게 null로 비운다.
 */
export function nextOptions(
  options: OptionsState | null,
  event: ServerEvent,
  characterId: string | null = null,
): OptionsState | null {
  switch (event.type) {
    case 'character:options': {
      const { type: _type, ...next } = event
      return options !== null && changedKeys(options, next).length === 0 ? options : next
    }
    case 'character:optionCleared': {
      if (options === null) return null
      const next = { ...options, ...CLEARED[event.option] }
      return changedKeys(options, next).length === 0 ? options : next
    }
    case 'session:entered':
      return null
    case 'session:resumed':
      return event.characterId === characterId ? options : null
    default:
      return options
  }
}

/**
 * 받은 설정 목록을 그리는 방법. previousEvent는 바로 앞에 받은 이벤트, previous는 이 목록을 받기 전의 값이다.
 * 서버는 character:optionSet 바로 뒤에 늘 목록을 보내고, 그 이벤트의 줄이 이미 결과를 말하므로 숨긴다.
 */
export function optionsDisplayOf(
  previousEvent: ServerEvent | undefined,
  previous: OptionsState | null,
  next: OptionsState,
): OptionsDisplay {
  if (previousEvent?.type === 'character:optionSet') return { kind: 'hidden' }
  if (previous === null) return { kind: 'table' }
  const keys = changedKeys(previous, next)
  return keys.length === 0 ? { kind: 'table' } : { kind: 'changed', keys }
}
