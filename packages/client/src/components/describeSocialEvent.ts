// 감정표현 결과(chat:acted) 한 행 문구를 만드는 순수 함수(docs/specs/social-chat.md).
// 전 서버 공지(chat:notice) 문구(§1.1.2 원문, D10·D19)도 여기서 그린다.
// describeChatEvent가 chat:acted·chat:notice를 이 모듈로 위임한다. 문구 데이터는 socialActionPhrases.ts의 action.c 전사다.
//
// - 갈래는 SOCIAL_ACTION_GROUP[action], 대상 갈래 여부는 target 유무로 고른다. 대상 갈래 문구가 없는 갈래는
//   무대상 문구를 쓴다.
// - `{행이}`: 이름이면 `<이름>님이`, 가려지면(null) `누군가가`.
// - `{대}`: 플레이어면 `<이름>님`, 가려지면 `누군가`, 몬스터면 이름 그대로.
// - `{j}`: `{대}`에 넣은 이름의 받침으로 고른 을/를 또는 과/와.
// - `{s}`: 사용자 부사 + 공백, 없으면 갈래 기본 부사.
// - 원문 앞뒤 줄바꿈은 버린다.
// 문자열은 React 텍스트 노드로만 렌더되므로 여기서 이스케이프하지 않는다.

import { josaFor } from 'shared/naming'
import {
  FAMILY_TEXT,
  MARRIAGE_TEXT,
  SOCIAL_ACTION_GROUP,
  classLabel,
  type ServerEvent,
} from 'shared/protocol'
import { SOCIAL_ACTION_PHRASES, TARGET_JOSA, type PhraseLines } from './socialActionPhrases'

type ActedEvent = Extract<ServerEvent, { type: 'chat:acted' }>
type ActedTarget = NonNullable<ActedEvent['target']>

function targetName(target: ActedTarget | undefined): string {
  if (target === undefined) return ''
  if (target.kind === 'creature') return target.name
  return target.name === null ? '누군가' : `${target.name}님`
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
  const target = targetName(event.target)
  const values: Record<PhraseToken, string> = {
    행이: event.actorName === null ? '누군가가' : `${event.actorName}님이`,
    대: target,
    j: targeted?.josa === undefined ? '' : josaFor(target, TARGET_JOSA[targeted.josa]),
    s: event.modifier !== undefined ? `${event.modifier} ` : lines.defaultModifier,
  }
  return template
    .replace(/\{(행이|대|j|s)\}/g, (_, token: PhraseToken) => values[token])
    .replace(/^\n+|\n+$/g, '')
}

type Notice = Extract<ServerEvent, { type: 'chat:notice' }>['notice']

// 공지 주인공 이름은 가리지 않는다(원본 %s). 처치자는 %1m이라 플레이어여도 "님"이 없고, 가려지면 누군가다.
function describeNotice(notice: Notice): string {
  switch (notice.kind) {
    case 'arrived':
      return `### ${classLabel(notice.characterClass)} ${notice.name}님이 들어오셨습니다.`
    case 'departed':
      return `### ${notice.name}님이 나가셨습니다.`
    case 'died':
      return notice.killer === null
        ? `### 애석하게도 ${notice.name}님이 죽었습니다.`
        : `### 애석하게도 ${notice.name}님이 ${notice.killer.name ?? '누군가'}에게 죽었습니다.`
    case 'levelUp':
      return notice.levelsGained > 1
        ? `### ${notice.name}님이 ${notice.level}레벨로 ${notice.levelsGained}단계 올랐습니다!`
        : `### ${notice.name}님이 ${notice.level}레벨로 올랐습니다!`
    case 'prestige':
      return `### ${notice.name}님께서 초인이 되셨습니다!!`
    case 'statUpgrade':
      return `### ${notice.name}님의 능력치가 향상이 되었습니다!`
    case 'familyJoined':
      return FAMILY_TEXT.joinedNotice(notice.name, notice.family)
    case 'familyLeft':
      return FAMILY_TEXT.leftNotice(notice.name, notice.family)
    case 'married':
      return MARRIAGE_TEXT.marriedNotice(notice.first, notice.second)
    case 'divorced':
      return MARRIAGE_TEXT.divorcedNotice(notice.first, notice.second)
    case 'warDeclared':
      return FAMILY_TEXT.warDeclaredNotice(notice.family, notice.target)
    case 'warCancelled':
      return FAMILY_TEXT.warCancelledNotice(notice.family)
    case 'warAccepted':
      return FAMILY_TEXT.warAcceptedNotice(notice.family)
    case 'warLost':
      return [
        FAMILY_TEXT.warBossDiedNotice(notice.family),
        FAMILY_TEXT.warLostNotice(notice.family),
      ].join('\n')
    case 'announcement':
      return `### ${notice.text}`
  }
}

export function describeSocialEvent(event: ServerEvent): string | undefined {
  if (event.type === 'chat:acted') return describeActed(event)
  if (event.type === 'chat:notice') return describeNotice(event.notice)
  return undefined
}
