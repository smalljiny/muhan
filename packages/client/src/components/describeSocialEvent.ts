// 감정표현 결과(chat:acted) 한 행 문구를 만드는 순수 함수(social-actions-and-world-notices 스펙 D7·§3.4).
// describeChatEvent가 chat:acted를 이 모듈로 위임한다. 문구 데이터는 socialActionPhrases.ts의 action.c 전사다.
//
// - 갈래는 SOCIAL_ACTION_GROUP[action], 대상 갈래 여부는 target 유무로 고른다. 대상 갈래 문구가 없는 갈래는
//   무대상 문구를 쓴다.
// - `{행이}`: 이름이면 `<이름>님이`, 가려지면(null) `누군가가`.
// - `{대}`: 플레이어면 `<이름>님`, 가려지면 `누군가`, 몬스터면 이름 그대로.
// - `{j}`: 플레이어 을·과, 가려진 플레이어 를·와, 몬스터 을(를)·과(와) 병기.
// - `{s}`: 사용자 부사 + 공백, 없으면 갈래 기본 부사.
// - 원문 앞뒤 줄바꿈은 버린다.
// 문자열은 React 텍스트 노드로만 렌더되므로 여기서 이스케이프하지 않는다.

import { SOCIAL_ACTION_GROUP, type ServerEvent } from 'shared/protocol'
import { SOCIAL_ACTION_PHRASES, type PhraseLines } from './socialActionPhrases'

type ActedEvent = Extract<ServerEvent, { type: 'chat:acted' }>
type ActedTarget = NonNullable<ActedEvent['target']>

const JOSA = {
  object: { player: '을', hidden: '를', creature: '을(를)' },
  with: { player: '과', hidden: '와', creature: '과(와)' },
} as const

function targetName(target: ActedTarget | undefined): string {
  if (target === undefined) return ''
  if (target.kind === 'creature') return target.name
  return target.name === null ? '누군가' : `${target.name}님`
}

function targetJosa(target: ActedTarget | undefined, josa: 'object' | 'with' | undefined): string {
  if (target === undefined || josa === undefined) return ''
  if (target.kind === 'creature') return JOSA[josa].creature
  return target.name === null ? JOSA[josa].hidden : JOSA[josa].player
}

/** 문구 토큰 — 정규식의 네 갈래와 같다. */
type PhraseToken = '행이' | '대' | 'j' | 's'

function describeActed(event: ActedEvent): string {
  const phrase = SOCIAL_ACTION_PHRASES[SOCIAL_ACTION_GROUP[event.action]]
  const targeted = event.target !== undefined ? phrase.targeted : undefined
  const lines: PhraseLines = targeted ?? phrase.untargeted
  const template =
    targeted !== undefined && event.perspective === 'target'
      ? targeted.target
      : event.perspective === 'actor'
        ? lines.actor
        : lines.observer
  const values: Record<PhraseToken, string> = {
    행이: event.actorName === null ? '누군가가' : `${event.actorName}님이`,
    대: targetName(event.target),
    j: targetJosa(event.target, targeted?.josa),
    s: event.modifier !== undefined ? `${event.modifier} ` : lines.defaultModifier,
  }
  return template
    .replace(/\{(행이|대|j|s)\}/g, (_, token: PhraseToken) => values[token])
    .replace(/^\n+|\n+$/g, '')
}

export function describeSocialEvent(event: ServerEvent): string | undefined {
  return event.type === 'chat:acted' ? describeActed(event) : undefined
}
