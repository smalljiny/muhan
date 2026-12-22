import { describe, expect, it, vi } from 'vitest'
import {
  SPELL_CATALOG,
  talkObservedEventSchema,
  talkRepliedEventSchema,
  type CreatureInstance,
  type TalkEntry,
} from 'shared'
import { minRollRng } from '../combat/dice.testutil.js'
import { defaultCreatureRng, fromTemplate } from '../world/creatureFactory.js'
import { loadSpawnTemplates } from '../world/spawn.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import type { TalkCastOutcome } from '../ws/handlers/talkCast.js'
import { player, PLAYER_ID, setupTalkCast } from '../ws/handlers/talkCast.testutil.js'
import { TALK_CAST_SPELLS } from './monsterCast.js'
import { loadTalkCorpus, talkFileKey } from './talkCorpus.js'

/**
 * 대화 주문 행동 실데이터 전수(monster-talk-cast §1.1.4) — 커밋된 말뭉치의 주문 행동 54건을 실제 시전 몬스터로
 * 실행해 결과 분류를 고정한다. 굴림은 모두 최솟값이다.
 */

vi.mock('../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/** 시전 몬스터 템플릿 — 아미타불·떠돌이 검객·포도대장·묘봉·문주. */
const TEMPLATE_IDS = [302, 457, 460, 488, 611]
/** 타이는 방에 박힌 몬스터다. */
const [TAI_ROOM, TAI_FILE] = [1057, '타이-5']
/** 문주는 어느 방에도 배치되지 않는다. */
const UNPLACED_FILE = '문주-99'

const spawnTemplates = loadSpawnTemplates()
const embedded = loadWorldGraph().get(TAI_ROOM)?.creatures ?? []
const casters = new Map<string, CreatureInstance>(
  [
    ...TEMPLATE_IDS.flatMap(
      (id) => fromTemplate(id, 1, 0, defaultCreatureRng, spawnTemplates) ?? [],
    ),
    ...embedded.filter((creature) => talkFileKey(creature) === TAI_FILE),
  ].map((creature) => [talkFileKey(creature), creature]),
)

interface CastEntry {
  readonly file: string
  readonly entry: TalkEntry
  readonly spell: string
}

const castEntries: readonly CastEntry[] = [...loadTalkCorpus()].flatMap(([file, entries]) =>
  entries.flatMap((entry) =>
    entry.action?.kind === 'cast' ? [{ file, entry, spell: entry.action.spell }] : [],
  ),
)

type Category =
  | 'offensive'
  | 'support'
  | 'buff'
  | 'light'
  | 'debuff'
  | 'castApology'
  | 'castRefused'
  | 'error'
  | 'manaOnly'
  | 'nothing'

/** 실행 결과만 보고 분류한다. 출력이 없으면 도력을 썼는지로 마법사 전용과 미이식을 가른다. */
function classify({ actor, trailing }: TalkCastOutcome, manaSpent: boolean): Category {
  if (actor?.kind === 'cast') return actor.result.kind
  if (actor?.kind === 'castApology' || actor?.kind === 'castRefused') return actor.kind
  if (trailing.length > 0) return 'error'
  return manaSpent ? 'manaOnly' : 'nothing'
}

function run({ file, entry, spell }: CastEntry) {
  const template = casters.get(file)
  if (template === undefined) throw new Error(`시전 몬스터 없음: ${file}`)
  const creature = structuredClone(template)
  const character = player({ name: '철수', class: 4, hpCurrent: 1000 })
  const h = setupTalkCast({ creature, character, rng: minRollRng })
  const mpBefore = creature.mpcur
  const outcome = h.cast(spell)
  const category = classify(outcome, creature.mpcur < mpBefore)
  return { file, entry, spell, creatureName: creature.name, outcome, category }
}

const results = castEntries.map(run)

function countBy<T>(items: readonly T[], keyOf: (item: T) => string): Record<string, number> {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1)
  return Object.fromEntries(counts)
}

const spellNames = [...new Set(castEntries.map(({ spell }) => spell))]

describe('대화 주문 행동 실데이터', () => {
  it('54건이 여섯 몬스터의 파일에 있다', () => {
    expect(countBy(castEntries, ({ file }) => file)).toEqual({
      '문주-99': 23,
      '타이-5': 22,
      '아미타불-25': 4,
      '떠돌이_검객-60': 2,
      '묘봉-71': 2,
      '포도대장-70': 1,
    })
  })

  it('서로 다른 주문은 31종이고 모두 카탈로그 이름과 완전히 같다', () => {
    const catalog = new Set(SPELL_CATALOG.map(({ koreanName }) => koreanName))
    expect(spellNames).toHaveLength(31)
    expect(spellNames.filter((name) => !catalog.has(name))).toEqual([])
  })

  it('실행하는 주문 집합은 31종에서 축지법·저주해소를 뺀 것과 같다', () => {
    const ported = spellNames.filter((name) => name !== '축지법' && name !== '저주해소')
    const spellNos = SPELL_CATALOG.filter(({ koreanName }) => ported.includes(koreanName)).map(
      ({ spellNo }) => spellNo,
    )
    expect(new Set(spellNos)).toEqual(new Set(TALK_CAST_SPELLS))
  })
})

describe('대화 주문 행동 실행 결과', () => {
  it('54건의 결과 분류', () => {
    expect(countBy(results, ({ category }) => category)).toEqual({
      offensive: 5,
      manaOnly: 4,
      castApology: 7,
      support: 2,
      buff: 26,
      light: 2,
      debuff: 4,
      nothing: 4,
    })
  })

  it('배치된 몬스터 31건의 결과 분류', () => {
    const placed = results.filter(({ file }) => file !== UNPLACED_FILE)
    expect(placed).toHaveLength(31)
    expect(countBy(placed, ({ category }) => category)).toEqual({
      offensive: 4,
      manaOnly: 3,
      castApology: 5,
      support: 1,
      buff: 13,
      light: 1,
      debuff: 2,
      nothing: 2,
    })
  })

  it.each<{ category: Category; spells: string[] }>([
    { category: 'offensive', spells: ['지동술', '권풍술', '뇌전', '화풍술'] },
    { category: 'manaOnly', spells: ['동설주', '파천풍', '태양안'] },
    { category: 'castApology', spells: ['회복', '치료', '개안술', '실명'] },
    { category: 'support', spells: ['해독', '원기회복'] },
    { category: 'light', spells: ['발광'] },
    { category: 'debuff', spells: ['혼동', '공포'] },
    { category: 'nothing', spells: ['축지법', '저주해소'] },
  ])('$category 분류의 주문은 $spells다', ({ category, spells }) => {
    const hits = results.filter((result) => result.category === category)
    expect(new Set(hits.map(({ spell }) => spell))).toEqual(new Set(spells))
  })

  it('버프 13종은 원본 주문표의 이름대로 걸린다 // global.c:581-622', () => {
    const effects = results.flatMap(({ spell, outcome: { actor } }) =>
      actor?.kind === 'cast' && actor.result.kind === 'buff' ? [[spell, actor.result.effect]] : [],
    )
    expect(Object.fromEntries(effects)).toEqual({
      성현진: 'bless',
      수호진: 'protection',
      은둔법: 'invisibility',
      은둔감지술: 'detectInvisible',
      주문감지술: 'detectMagic',
      부양술: 'levitate',
      방열진: 'resistFire',
      비상술: 'fly',
      보마진: 'resistMagic',
      선악감지: 'knowAlignment',
      방한진: 'resistCold',
      수생술: 'breatheWater',
      지방호: 'earthShield',
    })
  })

  it('모든 결과가 실제 이름·응답과 함께 본인·관찰자 이벤트로 나갈 수 있다', () => {
    const from = { characterId: PLAYER_ID, name: '철수' }
    const failed = results.filter(({ creatureName, entry, outcome: { actor, seen } }) => {
      const body = { creatureName, reply: { kind: 'said', text: entry.response } }
      const replied = {
        type: 'talk:replied',
        ...body,
        ...(actor === undefined ? {} : { action: actor }),
      }
      const observed = {
        type: 'talk:observed',
        ...body,
        actor: from,
        keyword: entry.key,
        ...(seen === undefined ? {} : { action: seen }),
      }
      return !(
        talkRepliedEventSchema.safeParse(replied).success &&
        talkObservedEventSchema.safeParse(observed).success
      )
    })
    expect(results).toHaveLength(54)
    expect(failed.map(({ file, spell }) => `${file}:${spell}`)).toEqual([])
  })
})
