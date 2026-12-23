// 대화 이벤트(talk:replied·talk:observed)의 로그 한 행 문구를 만드는 순수 함수(monster-keyword-talk 스펙 §3.8).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// - 문구는 서버 거부 문구와 같은 원문 표(TALK_TEXT)에서, 사회 행동 줄은 SOCIAL_ACTION_PHRASES에서 가져온다.
// - 원본은 줄마다 `\n`으로 바꾸지만 대화 이벤트는 EventLog pre-wrap 대상이 아니라 한 행에 공백 하나로 잇는다.
// - 몬스터가 행위자라 `{행이}`에 `님`이 없고 조사는 몬스터 이름의 받침으로 고른다. 토큰 규칙은 describeSocialEvent.ts와 같다.
// - 서버는 몬스터 이름·대사·물건 이름을 원문 그대로 보낸다. 색 코드와 제어 문자는 legacyText.ts로 푼다.
import { withJosa } from 'shared/naming'
import {
  SOCIAL_ACTION_GROUP,
  TALK_TEXT,
  type ServerEvent,
  type TalkActorAction,
  type TalkObservedEvent,
  type TalkRepliedEvent,
  type TalkSeenAction,
  type TalkSeenReply,
} from 'shared/protocol'
import { cleanLegacyText } from './legacyText'
import { SOCIAL_ACTION_PHRASES } from './socialActionPhrases'
import { describeTalkCastSeen, describeTalkCastToYou } from './describeTalkCast'

type SocialAction = Extract<TalkActorAction | TalkSeenAction, { kind: 'social' }>

const GIVE_REFUSED: Readonly<
  Record<Extract<TalkActorAction, { kind: 'giveRefused' }>['reason'], (creature: string) => string>
> = {
  noTemplate: TALK_TEXT.nothingToGive,
  full: () => TALK_TEXT.cannotCarry,
  questItem: () => TALK_TEXT.questItem,
}

/** 사회 행동을 보는 쪽 — 행동을 당한 본인, 행동을 당한 플레이어(`님` 포함)를 보는 관찰자, 대상 없음. */
type SocialView =
  | { readonly kind: 'target' }
  | { readonly kind: 'watchTarget'; readonly targetName: string }
  | { readonly kind: 'untargeted' }

/** 관찰 대상은 언제나 `님`으로 끝나는 플레이어 이름이라 조사가 하나로 정해진다. */
const PLAYER_JOSA = { object: '을', with: '과' } as const

/** 몬스터의 사회 행동 한 줄. 대상 갈래 문구가 없는 행동은 대상 없는 문구를 쓴다. */
function socialLine(creature: string, action: SocialAction, view: SocialView): string {
  const phrase = SOCIAL_ACTION_PHRASES[SOCIAL_ACTION_GROUP[action.verb]]
  const targeted = view.kind === 'untargeted' ? undefined : phrase.targeted
  const lines = targeted ?? phrase.untargeted
  const template =
    targeted !== undefined && view.kind === 'target' ? targeted.target : lines.observer
  const values: Readonly<Record<'행이' | '대' | 'j' | 's', string>> = {
    행이: withJosa(creature, '이/가'),
    대: view.kind === 'watchTarget' ? view.targetName : '',
    j: targeted?.josa === undefined ? '' : PLAYER_JOSA[targeted.josa],
    s: action.modifier === undefined ? lines.defaultModifier : `${action.modifier} `,
  }
  return template
    .replace(/\{(행이|대|j|s)\}/g, (_, token: keyof typeof values) => values[token])
    .replace(/^\n+|\n+$/g, '')
}

/** 응답 한 줄. 본인과 관찰자는 말하는 줄(`says`)만 다르다. */
function replyLine(creature: string, reply: TalkSeenReply, says: (text: string) => string): string {
  switch (reply.kind) {
    case 'said':
      return says(cleanLegacyText(reply.text))
    case 'stare':
      return TALK_TEXT.stares(creature)
    case 'shrug':
      return TALK_TEXT.shrugs(creature)
  }
}

function actionToYou(creature: string, action: TalkActorAction): string {
  switch (action.kind) {
    case 'attack':
      return TALK_TEXT.attacksYou(creature)
    case 'given':
      return TALK_TEXT.givesYou(creature, cleanLegacyText(action.itemName))
    case 'giveRefused':
      return GIVE_REFUSED[action.reason](creature)
    case 'social':
      return socialLine(creature, action, {
        kind: action.perspective === 'target' ? 'target' : 'untargeted',
      })
    case 'cast':
    case 'castRefused':
    case 'castApology':
      return describeTalkCastToYou(creature, action)
  }
}

/** 본인 행. 그릴 줄이 없으면(`silent`) null이다. */
function describeReplied({ creatureName, reply, action }: TalkRepliedEvent): string | null {
  const creature = cleanLegacyText(creatureName)
  const actionLines = action === undefined ? [] : [actionToYou(creature, action)]
  const says = (text: string): string => TALK_TEXT.saysToYou(creature, text)
  const replyLines = reply.kind === 'silent' ? [] : [replyLine(creature, reply, says)]
  const lines = [...replyLines, ...actionLines]
  return lines.length === 0 ? null : lines.join(' ')
}

function seenAction(creature: string, actor: string, action: TalkSeenAction): string {
  switch (action.kind) {
    case 'attack':
      return TALK_TEXT.attacks(creature, actor)
    case 'given':
      return TALK_TEXT.gives(creature, actor, cleanLegacyText(action.itemName))
    case 'social':
      return socialLine(
        creature,
        action,
        action.targeted
          ? { kind: 'watchTarget', targetName: `${actor}님` }
          : { kind: 'untargeted' },
      )
    case 'cast':
      return describeTalkCastSeen(creature, actor, action)
  }
}

function describeObserved(event: TalkObservedEvent): string {
  const { keyword, reply, action } = event
  const creature = cleanLegacyText(event.creatureName)
  const actor = event.actor.name
  const opening =
    keyword === null
      ? TALK_TEXT.talksWith(actor, creature)
      : TALK_TEXT.asks(actor, creature, keyword)
  const actionLines = action === undefined ? [] : [seenAction(creature, actor, action)]
  const says = (text: string): string => TALK_TEXT.saysTo(creature, actor, text)
  return [opening, replyLine(creature, reply, says), ...actionLines].join(' ')
}

/** 대화 이벤트 한 행의 표시 문자열. null이면 행을 그리지 않고, undefined면 대화 이벤트가 아니다. */
export function describeTalkEvent(event: ServerEvent): string | null | undefined {
  if (event.type === 'talk:replied') return describeReplied(event)
  if (event.type === 'talk:observed') return describeObserved(event)
  return undefined
}
