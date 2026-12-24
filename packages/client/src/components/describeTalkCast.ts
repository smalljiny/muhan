// 대화한 몬스터의 주문 행동(cast·castRefused·castApology) 문구를 만드는 순수 함수(monster-talk-cast 스펙 §3.7).
// describeTalkEvent.ts가 응답 줄 뒤에 이어 붙인다.
//
// - 거부·사과는 TALK_TEXT, 효과 줄은 주문 이벤트(magic:*)가 쓰는 기존 문구를 다시 쓴다.
// - 시전자는 늘 이름이 보이는 몬스터이고, 관찰자 줄의 플레이어 이름에는 대화 문구처럼 `님`을 붙인다.
// - 주문별 묘사 줄은 포트 어디에도 없어 넣지 않는다(magic.md D9).
import { withJosa } from 'shared/naming'
import { TALK_TEXT, type TalkActorAction, type TalkSeenAction } from 'shared/protocol'
import { describeBuffObserved, describeBuffReceived } from './buffMessages'
import { DEBUFF_RECEIVED_TEXT } from './describePvpMagicEvent'
import { DEBUFF_OBSERVED_TEXT, describeSupportEffect } from './spellEffectText'
import { teleportResistedReceivedText } from './teleportMessages'

type ActorCastAction = Extract<TalkActorAction, { kind: 'cast' | 'castRefused' | 'castApology' }>
type ActorCast = Extract<TalkActorAction, { kind: 'cast' }>
type SeenCast = Extract<TalkSeenAction, { kind: 'cast' }>

/** 방 전체가 같이 보는 발광 줄. */
function lightLine(creature: string): string | null {
  return describeBuffObserved('light', creature, { kind: 'self' })
}

function castToYou(creature: string, { spellName, result }: ActorCast): string | null {
  switch (result.kind) {
    case 'support':
      if (result.effect.kind === 'teleport' && result.effect.resisted)
        return teleportResistedReceivedText(withJosa(creature, '이/가'))
      return `${withJosa(creature, '이/가')} 당신에게 ${spellName} 주문을 걸었습니다. ${describeSupportEffect(result.effect)}`
    case 'buff':
      return describeBuffReceived(result.effect, { name: creature })
    case 'light':
      return lightLine(creature)
    case 'debuff':
      return DEBUFF_RECEIVED_TEXT[result.effect].applied(withJosa(creature, '이/가'))
    case 'offensive':
      // magic1.c:1250 — 사망 줄은 뒤이은 사망 통지가 그린다.
      return `${withJosa(creature, '이/가')} ${spellName} 주술로 당신에게 ${result.damage}만큼의 피해를 주었습니다.`
  }
}

function castSeen(
  creature: string,
  target: string,
  { spellName, result }: SeenCast,
): string | null {
  const chants = `${withJosa(creature, '이/가')} ${spellName} 주문을 ${target}에게 외웁니다.`
  switch (result.kind) {
    case 'support':
      return chants
    case 'buff':
      return describeBuffObserved(result.effect, creature, { kind: 'player', name: target })
    case 'light':
      return lightLine(creature)
    case 'debuff':
      return DEBUFF_OBSERVED_TEXT[result.effect].applied(creature, target)
    case 'offensive':
      return result.died
        ? `${chants} ${withJosa(creature, '이/가')} ${target}을 죽여버렸습니다.`
        : chants
  }
}

/** 대화한 본인이 보는 주문 행동 줄. 문구가 없는 조합이면 원시 JSON이다. */
export function describeTalkCastToYou(creature: string, action: ActorCastAction): string {
  switch (action.kind) {
    case 'castRefused':
      return TALK_TEXT.castRefused(creature)
    case 'castApology':
      return TALK_TEXT.castApology(creature)
    case 'cast':
      return castToYou(creature, action) ?? JSON.stringify(action)
  }
}

/** 같은 방 관찰자가 보는 주문 행동 줄. `actor`는 대화한 플레이어 이름이다. */
export function describeTalkCastSeen(creature: string, actor: string, action: SeenCast): string {
  return castSeen(creature, `${actor}님`, action) ?? JSON.stringify(action)
}
