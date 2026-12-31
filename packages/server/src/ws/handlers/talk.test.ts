import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, TALK_TEXT, type Character, type ClientCommand } from 'shared'
import { MDINVI, MHIDDN, MINVIS, MTALKS, MTLKAG, PDINVI } from '../../world/hexFlags.js'
import { flagsHex, makeRoom, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import type { BroadcastVisibility } from '../presenceBroadcaster.js'
import { createStealthRelease } from '../stealthRelease.js'
import { ACTOR, ACTOR_ID, NOW, OBSERVER_ID, SEER_ID } from './itemHandler.testutil.js'
import { createTalkHandler } from './talk.js'
import {
  ask,
  askById,
  BASE_TALK,
  entry,
  heardBy,
  mob,
  MOB_FILE,
  MOB_NAME,
  observed,
  rejected,
  replied,
  runTalk,
  said,
  setupTalk,
  type TalkSetupOptions,
} from './talk.testutil.js'

/**
 * talk:ask 핸들러 — 스펙 §3.7 단계 0~8과 §3.11 대조 표 K2~K8의 응답·관찰·적대. 응답 뒤 행동(A1~A4)은
 * `talk.actions.test.ts`가 본다.
 */

const HIDDEN: Partial<Character> = { hidden: { until: NOW + 1000 } }
const DETECT: Partial<Character> = {
  buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } },
}

interface RejectRow {
  readonly name: string
  readonly options?: TalkSetupOptions
  readonly command?: ClientCommand
}

const NOT_HERE_ROWS: readonly RejectRow[] = [
  { name: 'K2 몬스터 없음 // command8.c:816-822', options: { creatures: [] } },
  { name: 'K2 같은 이름 사람만 있음 // command8.c:816-822', command: ask(undefined, '관찰자') },
  {
    name: 'K2 MINVIS 몬스터 + PDINVI 없음 // command8.c:816-822',
    options: { creatures: [mob({ flags: flagsHex(MINVIS, MTALKS) })] },
  },
  { name: 'K2 서수 99 // command8.c:816-822', command: { ...ask(), ordinal: 99 } },
]

describe('createTalkHandler — 몬스터 해석(K2)', () => {
  it.each(NOT_HERE_ROWS)('$name — notHere이고 은신이 남는다', ({ options, command }) => {
    const h = runTalk({ character: HIDDEN, ...options }, command)

    expect(h.events).toEqual(rejected(TALK_TEXT.notHere))
    expect(h.registry.get(ACTOR_ID)).toBe(h.before)
    expect(h.deps.releaseStealth).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('id가 없으면 correlationId 없이 거부한다', () => {
    const h = runTalk({ creatures: [] }, { type: 'talk:ask', target: MOB_NAME })

    expect(h.events).toEqual([{ type: 'error', code: 'rule_rejected', message: TALK_TEXT.notHere }])
  })

  it('PDINVI면 MINVIS 몬스터와 이야기한다', () => {
    const creatures = [mob({ flags: flagsHex(MINVIS, MTALKS) })]

    expect(runTalk({ creatures, character: DETECT }).events).toEqual([
      replied({ kind: 'said', text: BASE_TALK }),
    ])
  })

  it('서수 2는 둘째 몬스터를 고른다', () => {
    const creatures = [mob(), mob({ instanceId: 'mon-2', talk: '둘째요.' })]

    expect(runTalk({ creatures }, { ...ask(), ordinal: 2 }).events).toEqual([
      replied({ kind: 'said', text: '둘째요.' }),
    ])
  })

  it('행위자가 라이브에 없으면 error{internal}이다', () => {
    const h = runTalk({ registered: false })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'k1' }])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('다른 명령이면 undefined를 돌려준다', () => {
    const { deps } = setupTalk()

    expect(createTalkHandler(deps)({ type: 'item:drop', target: '열쇠' }, ACTOR)).toBeUndefined()
  })
})

describe('createTalkHandler — instanceId 지목', () => {
  /** 이름과 레벨이 같고 기본 대화만 다른 두 몬스터. */
  const twins = () => [mob(), mob({ instanceId: 'mon-2', talk: '둘째요.' })]

  it.each([
    { instanceId: 'mon-1', text: BASE_TALK },
    { instanceId: 'mon-2', text: '둘째요.' },
  ])('이름이 같은 둘 가운데 지목한 $instanceId가 답한다', ({ instanceId, text }) => {
    const h = runTalk({ creatures: twins() }, askById(instanceId))

    expect(h.events).toEqual([replied({ kind: 'said', text })])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed(null, { kind: 'said', text })])
  })

  it('키워드 행동도 지목한 몬스터가 한다', () => {
    const creatures = twins()
    const h = runTalk({ creatures }, askById('mon-2', '덤벼'))

    expect(h.events).toEqual([replied(said('덤벼'), { kind: 'attack' })])
    expect(creatures.map((creature) => creature.enemies)).toEqual([[], [ACTOR_ID]])
  })

  it.each([
    { name: '없는 id', instanceId: 'mon-9', creatures: twins() },
    { name: '다른 방의 몬스터', instanceId: 'other-1', creatures: twins() },
    {
      name: '보이지 않는 몬스터(MINVIS, PDINVI 없음)',
      instanceId: 'mon-1',
      creatures: [mob({ flags: flagsHex(MINVIS, MTALKS) })],
    },
    { name: '같은 방 사람의 id', instanceId: OBSERVER_ID, creatures: twins() },
    { name: '몬스터의 이름', instanceId: MOB_NAME, creatures: twins() },
  ])('$name — 이름 지목과 같은 notHere이고 은신이 남는다', ({ instanceId, creatures }) => {
    const otherRoom = makeRoom({ roomId: 2, creatures: [mob({ instanceId: 'other-1' })] })
    const h = setupTalk({ character: HIDDEN, creatures })
    const before = h.registry.get(ACTOR_ID)
    const resolveRoom = (id: string) => (id === ACTOR_ID ? h.room : otherRoom)

    expect(h.fire(askById(instanceId), { resolveRoom })).toEqual(rejected(TALK_TEXT.notHere))
    expect(h.registry.get(ACTOR_ID)).toBe(before)
    expect(h.deps.releaseStealth).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('PDINVI면 MINVIS 몬스터도 지목한다', () => {
    const creatures = [mob({ flags: flagsHex(MINVIS, MTALKS) })]

    expect(runTalk({ creatures, character: DETECT }, askById('mon-1')).events).toEqual([
      replied({ kind: 'said', text: BASE_TALK }),
    ])
  })

  it('숨은 몬스터(MHIDDN)도 이름으로 지목하면 답한다', () => {
    const creatures = [mob({ flags: flagsHex(MHIDDN, MTALKS) })]

    expect(runTalk({ creatures }, ask()).events).toEqual([
      replied({ kind: 'said', text: BASE_TALK }),
    ])
  })

  it.each([
    { name: 'PDINVI 없음', character: HIDDEN },
    { name: 'PDINVI 있음', character: { ...HIDDEN, ...DETECT } },
  ])(
    '숨은 몬스터(MHIDDN)의 id는 없는 id와 같은 notHere이고 은신이 남는다 ($name)',
    ({ character }) => {
      const options = { character, creatures: [mob({ flags: flagsHex(MHIDDN, MTALKS) })] }
      const hidden = runTalk(options, askById('mon-1'))
      const missing = runTalk(options, askById('mon-9'))

      expect(hidden.events).toEqual(rejected(TALK_TEXT.notHere))
      expect(hidden.events).toEqual(missing.events)
      for (const h of [hidden, missing]) {
        expect(h.registry.get(ACTOR_ID)).toBe(h.before)
        expect(h.deps.releaseStealth).not.toHaveBeenCalled()
        expect(h.sendToRoom).not.toHaveBeenCalled()
      }
    },
  )

  it('은신 해제와 관찰자 통지가 이름 지목과 같다', () => {
    const byName = runTalk({ character: HIDDEN }, ask('안녕'))
    const byId = runTalk({ character: HIDDEN }, askById('mon-1', '안녕'))

    expect(byId.deps.releaseStealth).toHaveBeenCalledTimes(1)
    expect(byId.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(byId.events).toEqual(byName.events)
    expect(byId.sendToRoom).toHaveBeenCalledTimes(1)
    expect(heardBy(byId, OBSERVER_ID)).toEqual(heardBy(byName, OBSERVER_ID))
    expect(byId.registry.get(ACTOR_ID)).toEqual(byName.registry.get(ACTOR_ID))
  })

  it.each([
    { name: '지목 필드가 없음', command: { type: 'talk:ask', id: 'k1' } as const },
    { name: '둘 다 있음', command: { ...ask(), instanceId: 'mon-1' } },
  ])('$name — bad_payload로 끊는다(스키마가 막는 방어선)', ({ command }) => {
    const h = runTalk({ character: HIDDEN }, command)

    expect(h.events).toMatchObject([{ type: 'error', code: 'bad_payload', correlationId: 'k1' }])
    expect(h.deps.releaseStealth).not.toHaveBeenCalled()
  })
})

describe('createTalkHandler — 은신 해제(K3, command8.c:824)', () => {
  it('은신 중이면 관찰 통지보다 먼저 revealed 1건과 캐릭터 저장 표시를 하고 이야기한다', () => {
    const h = setupTalk({ character: HIDDEN })
    const markCharacterDirty = vi.fn<(id: string, character: Character) => void>()
    const broadcastVisibility = vi.fn<BroadcastVisibility>()
    const releaseStealth = createStealthRelease({
      liveRegistry: h.registry,
      markCharacterDirty,
      resolveRoom: () => h.room,
      presence: { broadcastVisibility },
    })

    const events = h.fire(ask(), { releaseStealth })

    expect(events).toEqual([replied({ kind: 'said', text: BASE_TALK })])
    expect(broadcastVisibility.mock.calls).toEqual([
      [h.room, { characterId: ACTOR_ID }, 'revealed'],
    ])
    // 숨은 채로는 관찰 이벤트가 나가지 않는다 — 해제(:824)가 판정과 통지보다 앞이다.
    const [revealedAt = Infinity] = broadcastVisibility.mock.invocationCallOrder
    const [observedAt = -Infinity] = h.sendToRoom.mock.invocationCallOrder
    expect(revealedAt).toBeLessThan(observedAt)
    expect(markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(markCharacterDirty.mock.calls[0]?.[1].hidden).toBeNull()
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
  })

  it('은신 중에 물건을 받아도 은신이 되살아나지 않는다', () => {
    const h = runTalk({ character: HIDDEN }, ask('열쇠'))

    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(h.registry.get(ACTOR_ID)?.inventory).toHaveLength(1)
  })

  it('K5 무응답이어도 은신은 풀린다 // command8.c:824·844-847', () => {
    const h = runTalk({ character: HIDDEN, corpus: new Map() }, ask('안녕'))

    expect(h.events).toEqual([replied({ kind: 'silent' })])
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
  })

  it('해제 헬퍼가 undefined를 돌려주면 이미 가진 엔트리로 이어 간다', () => {
    const h = setupTalk()
    const before = h.registry.get(ACTOR_ID)

    expect(h.fire(ask('열쇠'), { releaseStealth: () => undefined })).toHaveLength(2)
    expect(h.registry.get(ACTOR_ID)?.character).toBe(before?.character)
  })
})

describe('createTalkHandler — 기본 대화(K4)', () => {
  it.each([
    { name: 'K4a 키워드 없음 // command8.c:826-835', flags: flagsHex(MTALKS), command: ask() },
    { name: 'K4a MTALKS 없음 + 키워드 // command8.c:826', flags: NO_FLAGS, command: ask('덤벼') },
  ])('$name — 기본 문구를 말하고 관찰자 keyword는 null이다', ({ flags, command }) => {
    const creature = mob({ flags })
    const h = runTalk({ creatures: [creature] }, command)
    const reply = { kind: 'said', text: BASE_TALK } as const

    expect(h.events).toEqual([replied(reply)])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed(null, reply)])
    expect(creature.enemies).toEqual([])
    expect(h.calls).toEqual([])
  })

  it.each([{ talk: '' }, { talk: undefined }])(
    'K4b 문구가 $talk이면 본인·관찰자 모두 stare다 // command8.c:837-839',
    ({ talk }) => {
      const { talk: _talk, ...bare } = mob()
      void _talk
      const h = runTalk({ creatures: [talk === undefined ? bare : { ...bare, talk }] })

      expect(h.events).toEqual([replied({ kind: 'stare' })])
      expect(heardBy(h, OBSERVER_ID)).toEqual([observed(null, { kind: 'stare' })])
    },
  )

  it('K4c MTLKAG 몬스터는 두 번 대화해도 적 목록에 한 번 넣는다 // command8.c:840-841', () => {
    const creature = mob({ flags: flagsHex(MTALKS, MTLKAG) })
    const h = setupTalk({ creatures: [creature] })

    expect(h.fire()).toEqual([replied({ kind: 'said', text: BASE_TALK })])
    h.fire()

    expect(creature.enemies).toEqual([ACTOR_ID])
  })

  it('문구의 색 코드와 백스페이스를 지우지 않고 싣는다', () => {
    const talk = '\u001b[31m붉은\u0008 글'
    const h = runTalk({ creatures: [mob({ talk })] })

    expect(h.events).toEqual([replied({ kind: 'said', text: talk })])
  })
})

describe('createTalkHandler — 키워드(K5~K8)', () => {
  it.each([
    { name: '자원에 파일 없음', corpus: new Map() },
    { name: '레벨이 다른 파일만 있음', corpus: new Map([[`${MOB_NAME}-1`, [entry('안녕')]]]) },
    { name: '빈 목록', corpus: new Map([[MOB_FILE, []]]) },
  ])('K5 $name — silent 1건, 관찰 0건, MTLKAG여도 적대 없음 // command8.c:844-847', (row) => {
    const creature = mob({ flags: flagsHex(MTALKS, MTLKAG) })
    const h = runTalk({ creatures: [creature], corpus: row.corpus }, ask('안녕'))

    expect(h.events).toEqual([replied({ kind: 'silent' })])
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(creature.enemies).toEqual([])
  })

  it('K7 일치한 첫 항목으로 응답하고 MTLKAG여도 적대가 없다 // command8.c:852-862', () => {
    const creature = mob({ flags: flagsHex(MTALKS, MTLKAG) })
    const corpus = new Map([[MOB_FILE, [entry('안녕'), { ...entry('안녕'), response: '둘째' }]]])
    const h = runTalk({ creatures: [creature], corpus }, ask('안녕'))

    expect(h.events).toEqual([replied(said('안녕'))])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed('안녕', said('안녕'))])
    expect(creature.enemies).toEqual([])
    expect(h.calls).toEqual([])
  })

  it('이름의 공백은 밑줄로 바꿔 파일을 찾는다', () => {
    const creatures = [mob({ name: '늙은 포졸' })]
    const corpus = new Map([['늙은_포졸-57', [entry('안녕')]]])

    expect(runTalk({ creatures, corpus }, ask('안녕', '늙은')).events).toMatchObject([
      { creatureName: '늙은 포졸', reply: said('안녕') },
    ])
  })

  it.each([
    { name: '적대 몬스터', flags: flagsHex(MTALKS, MTLKAG), enemies: [ACTOR_ID] },
    { name: '보통 몬스터', flags: flagsHex(MTALKS), enemies: [] },
  ])('K8 불일치 — $name이 어깨를 으쓱한다 // command8.c:865-867', ({ flags, enemies }) => {
    const creature = mob({ flags })
    const h = runTalk({ creatures: [creature] }, ask('모름'))

    expect(h.events).toEqual([replied({ kind: 'shrug' })])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed('모름', { kind: 'shrug' })])
    expect(creature.enemies).toEqual(enemies)
  })
})

describe('createTalkHandler — 행동은 키워드가 일치한 응답에만 실린다', () => {
  it.each([
    { name: '기본 대화', creature: mob(), command: ask() },
    { name: 'MTALKS 없음', creature: mob({ flags: NO_FLAGS }), command: ask('열쇠') },
    { name: '빈 문구 stare', creature: mob({ talk: '' }), command: ask() },
    { name: 'shrug', creature: mob(), command: ask('모름') },
    { name: 'silent', creature: mob({ level: 1 }), command: ask('열쇠') },
  ])('$name에는 action 키가 없다', ({ creature, command }) => {
    const h = runTalk({ creatures: [creature] }, command)

    expect(h.events).toHaveLength(1)
    for (const event of [...h.events, ...heardBy(h, OBSERVER_ID)]) {
      expect(event).not.toHaveProperty('action')
    }
    expect(h.calls).toEqual([])
  })
})

describe('createTalkHandler — 관찰자(D17)', () => {
  it('본인을 뺀 모두가 1건씩 받고 방 스냅샷은 보내지 않는다', () => {
    const h = runTalk({}, ask('안녕'))

    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
    expect(heardBy(h, ACTOR_ID)).toEqual([])
    expect(heardBy(h, SEER_ID)).toEqual([observed('안녕', said('안녕'))])
  })

  it('투명 행위자를 못 보는 관찰자는 아무것도 받지 않고 감지 관찰자는 받는다', () => {
    const h = runTalk(
      {
        creatures: [mob({ flags: flagsHex(MTALKS, MDINVI) })],
        character: { buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } } },
        actorFlags: { [SEER_ID]: flagsHex(PDINVI) },
      },
      ask('덤벼'),
    )

    expect(heardBy(h, OBSERVER_ID)).toEqual([])
    expect(heardBy(h, SEER_ID)).toEqual([observed('덤벼', said('덤벼'), { kind: 'attack' })])
  })

  it('전송이 던져도 본인 응답은 그대로이고 로그 1건을 남긴다', () => {
    const h = setupTalk()
    h.sendToRoom.mockImplementation(() => {
      throw new Error('boom')
    })

    expect(h.fire()).toEqual([replied({ kind: 'said', text: BASE_TALK })])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })

  it.each([undefined, ''])('행위자 이름이 %j이면 관찰 통지를 생략한다', (name) => {
    const h = setupTalk()

    expect(h.fire(ask(), { resolveCharacterName: () => name })).toHaveLength(1)
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('createTalkHandler — 키워드의 이어진 결합 문자', () => {
  const stacked = (marks: number) => `a${'\u0301'.repeat(marks)}`

  it('방 사람은 셋까지만 남은 키워드를 본다', () => {
    const h = runTalk({}, ask(stacked(31)))

    expect(h.events).toEqual([replied({ kind: 'shrug' })])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed(stacked(3), { kind: 'shrug' })])
  })

  it('몬스터의 답도 방 사람이 보는 키워드로 찾는다', () => {
    const corpus = new Map([[MOB_FILE, [entry(stacked(3))]]])
    const h = runTalk({ corpus }, ask(stacked(5)))

    expect(h.events).toEqual([replied(said(stacked(3)))])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed(stacked(3), said(stacked(3)))])
  })
})
