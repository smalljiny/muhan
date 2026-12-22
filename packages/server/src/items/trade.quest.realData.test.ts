import { describe, it, expect } from 'vitest'
import type { Character, CreatureInstance } from 'shared'
import { completeQuest, isQuestCompleted } from '../quest/quests.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, MTRADE } from '../world/hexFlags.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import {
  instantiateObjectTemplate,
  loadObjectTemplates,
  type ObjectTemplate,
} from './objectTemplate.js'
import { judgeTrade, type TradeOutcome } from './trade.js'

/**
 * 임무 보상 교환 실데이터(quest-completion-rewards 스펙 §1.1.3) — 보상이 임무 물건인 교환처 네 곳이 미완료면 보상을
 * 내고 완료면 거부한다. 11번은 물건이 둘이라 하나로 완료하면 다른 하나도 거부한다.
 */

const EXCHANGES = [
  { roomId: 292, wanted: 312, reward: 334, questnum: 5 },
  { roomId: 5013, wanted: 609, reward: 606, questnum: 11 },
  { roomId: 5028, wanted: 608, reward: 607, questnum: 11 },
  { roomId: 6182, wanted: 584, reward: 585, questnum: 12 },
] as const

type Exchange = (typeof EXCHANGES)[number]

const templates = loadObjectTemplates()
const world = loadWorldGraph()

function templateOf(objnum: number): ObjectTemplate {
  const template = templates.get(objnum)
  if (template === undefined) throw new Error(`템플릿 없음 ${objnum}`)
  return template
}

/** 방에 배치된 교역 몬스터 중 이 짝(원하는 칸 → 보상 칸)을 가진 몬스터. */
function traderOf({ roomId, wanted, reward }: Exchange): CreatureInstance {
  const trader = world
    .get(roomId)
    ?.creatures.find(
      ({ flags, carry = [] }) =>
        F_ISSET(flags, MTRADE) && carry[carry.slice(0, 5).indexOf(wanted) + 5] === reward,
    )
  if (trader === undefined) throw new Error(`교역 몬스터 없음 ${roomId}`)
  return trader
}

function tradeAs(character: Character, exchange: Exchange): TradeOutcome {
  return judgeTrade({
    creature: traderOf(exchange),
    object: instantiateObjectTemplate(templateOf(exchange.wanted), 'offered'),
    templates,
    isQuestDone: (questnum) => isQuestCompleted(character, questnum),
  })
}

describe('임무 보상 교환 — 실데이터', () => {
  it('보상이 임무 물건인 교환처는 네 곳뿐이다', () => {
    const found = [...world.values()].flatMap((room) =>
      room.creatures
        .filter((creature) => F_ISSET(creature.flags, MTRADE))
        .flatMap(({ carry = [] }) => carry.slice(5, 10))
        .filter((objnum) => (templates.get(objnum)?.questnum ?? 0) > 0)
        .map((reward) => ({ roomId: room.roomId, reward })),
    )

    expect(found.sort((a, b) => a.roomId - b.roomId)).toEqual(
      EXCHANGES.map(({ roomId, reward }) => ({ roomId, reward })),
    )
  })

  it.each(EXCHANGES)('방 $roomId: 미완료면 보상 $reward, 완료면 거부한다', (exchange) => {
    const fresh = makeCharacter()
    const template = templateOf(exchange.reward)
    expect(template.questnum).toBe(exchange.questnum)

    expect(tradeAs(fresh, exchange)).toEqual({ kind: 'reward', template })

    const { character } = completeQuest(fresh, exchange.questnum)
    expect(tradeAs(character, exchange)).toEqual({ kind: 'quest-reward' })
  })

  it('606으로 11번을 완료하면 607도 거부하고, 다른 번호는 그대로 받는다', () => {
    const [fairy, necklace, shield] = EXCHANGES
    const { character } = completeQuest(makeCharacter(), templateOf(necklace.reward).questnum)

    expect(tradeAs(character, shield)).toEqual({ kind: 'quest-reward' })
    expect(tradeAs(character, fairy)).toMatchObject({ kind: 'reward' })
  })
})
