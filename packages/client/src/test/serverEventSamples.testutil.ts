import type { ServerEvent } from 'shared/protocol'

import type { ServerEventSampleMap } from './serverEventSampleMap.testutil'
import { COMBAT_EVENT_SAMPLES } from './serverEventSamples.combat.testutil'
import { ITEM_EVENT_SAMPLES } from './serverEventSamples.item.testutil'
import { SOCIAL_EVENT_SAMPLES } from './serverEventSamples.social.testutil'
import { WORLD_EVENT_SAMPLES } from './serverEventSamples.world.testutil'

/** 모든 서버 이벤트 타입의 와이어에서 유효한 표본. */
export const SERVER_EVENT_SAMPLES: ServerEventSampleMap = {
  ...COMBAT_EVENT_SAMPLES,
  ...ITEM_EVENT_SAMPLES,
  ...SOCIAL_EVENT_SAMPLES,
  ...WORLD_EVENT_SAMPLES,
}

export const SERVER_EVENT_TYPES = Object.keys(SERVER_EVENT_SAMPLES) as ServerEvent['type'][]

/**
 * 전용 문구가 없어 describeEvent가 JSON을 돌려주는 값. 서버는 보내지 않는다(발광은 자기 대상만 있다).
 * 직렬화 횟수를 세는 테스트의 대조군이다. 서로 다른 값이 필요하면 spellName을 바꾼다.
 */
export function unworded(spellName = '발광'): ServerEvent {
  return { type: 'magic:buffReceived', actor: null, spellName, effect: 'light' }
}
