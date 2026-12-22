import { describe, it, expect } from 'vitest'
import type { Character, CreatureInstance } from 'shared'
import { carryState } from '../items/carryState.js'
import { loadObjectTemplates } from '../items/objectTemplate.js'
import { completeQuest, isQuestCompleted } from '../quest/quests.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, MTALKS } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { judgeGive, type GiveOutcome } from './talkActions.js'
import { findTalkEntries, loadTalkCorpus } from './talkCorpus.js'

/**
 * 대화 임무 물건 실데이터(quest-completion-rewards 스펙 §1.1.3) — 방에 있는 백학도인과 흑검성주가 임무 물건을
 * 미완료면 주고 완료면 거부한다.
 */

const GIFTS = [
  { roomId: 355, giver: '백학도인', objnum: 337, questnum: 6 },
  { roomId: 3173, giver: '흑검성주', objnum: 346, questnum: 8 },
] as const

type Gift = (typeof GIFTS)[number]

const corpus = loadTalkCorpus()
const templates = loadObjectTemplates()
const world = loadWorldGraph()

/** 몬스터가 대화로 주는 물건 번호. */
function giftsOf(creature: CreatureInstance): number[] {
  if (!F_ISSET(creature.flags, MTALKS)) return []
  return (findTalkEntries(corpus, creature) ?? []).flatMap(({ action }) =>
    action?.kind === 'give' ? [action.objectId] : [],
  )
}

function giveTo(character: Character, objnum: number): GiveOutcome {
  return judgeGive({
    template: templates.get(objnum),
    carrier: carryState({ character, inventory: [] }, NO_FLAGS),
    rng: () => {
      throw new Error('인챈트 굴림이 없어야 한다')
    },
    isQuestDone: (questnum) => isQuestCompleted(character, questnum),
  })
}

describe('대화 임무 물건 — 실데이터', () => {
  it('방에 있는 몬스터가 대화로 주는 임무 물건은 둘뿐이다', () => {
    const found = [...world.values()].flatMap(({ roomId, creatures }) =>
      creatures.flatMap((creature) =>
        giftsOf(creature)
          .filter((objnum) => (templates.get(objnum)?.questnum ?? 0) > 0)
          .map((objnum) => ({ roomId, giver: creature.name, objnum })),
      ),
    )

    expect(found.sort((a, b) => a.roomId - b.roomId)).toEqual(
      GIFTS.map(({ roomId, giver, objnum }) => ({ roomId, giver, objnum })),
    )
  })

  it.each(GIFTS)('$giver: 미완료면 $objnum을 주고 완료면 거부한다', (gift: Gift) => {
    const fresh = makeCharacter()
    const { objnum, questnum } = gift
    expect(templates.get(objnum)?.questnum).toBe(questnum)

    expect(giveTo(fresh, objnum)).toMatchObject({ kind: 'give', item: { questnum } })

    const { character } = completeQuest(fresh, questnum)
    expect(giveTo(character, objnum)).toEqual({ kind: 'quest-item' })
  })
})
