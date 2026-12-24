import { describe, it, expect, vi } from 'vitest'
import {
  emptySpellStore,
  isKnown,
  resolveHpMax,
  resolveMpMax,
  serverEventSchema,
  setKnown,
  SPELL_NO,
  type Character,
  type ClientCommand,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { OCLSEL, OEVILO } from '../../world/hexFlags.js'
import { MISC, SCROLL } from '../../items/taxonomy.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../../items/objectFixtures.testutil.js'
import { promoteV1 } from '../../repo/objectPromotion.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { MarkObjectDeleted } from '../../save/markObjectDeleted.js'
import type { ActorContext } from '../actorContext.js'
import { createStudyHandler, type StudyHandlerDeps } from './study.js'
import { createStealthRelease, type ReleaseStealth } from '../stealthRelease.js'
import type { BroadcastVisibility } from '../presenceBroadcaster.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { dispatch, createCommandRegistry, normalizeHandlerEvents } from '../router.js'
import type { ChannelPort } from '../channelPort.js'
import type { PermissionPort } from '../permissionPort.js'

/**
 * progress:study 핸들러 스펙 — 소지품 이름 해석(#120)·study() 게이트·비법서 소멸·라이브 교체를
 * 하나의 명령 경로로 연결한다.
 *
 * 인스턴스 팩토리는 `items/objectFixtures.testutil.ts`(단일 출처)에서 상속하고, 여기서는
 * study 도메인 기본값("연마 가능한 비법서")만 덮어쓴다. 이름·type·ndice·magicpower·flags는 인스턴스가
 * 직접 싣는다(자기기술 v2). 게이트 임계는 magic/learning.test.ts와
 * 같은 값을 쓴다.
 */

// ── 픽스처 ───────────────────────────────────────────────────────────────────

/** 현재 틱(고정). 실명 만료 판정 기준이 이 값이다. */
const NOW = 50

/** 표준 비법서 objnum. */
const BOOK_OBJNUM = 2
/** 표준 비법서가 담은 주문번호(magicpower - 1) — 카탈로그 0번 `회복`. */
const BOOK_SPELL_NO = 0

function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '타이',
    class: 5,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 0,
    currentRoom: 1,
    level: 10,
    hpCurrent: 55,
    mpCurrent: 40,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 6,
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...overrides,
  }
}

/** 테스트용 ObjectInstance 팩토리 — 기본값이 곧 "소지 중인, 연마 가능한 비법서"다. */
function makeInstance(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'book-1',
    objnum: BOOK_OBJNUM,
    name: '비법서',
    type: SCROLL,
    // ndice는 레벨 제한이다(0이면 무제한) — 공용 기본값 0을 그대로 쓴다.
    // magicpower = 주문번호 + 1.
    magicpower: BOOK_SPELL_NO + 1,
    ...overrides,
  })
}

const actor: ActorContext = { accountId: 'acc-1', characterId: 'char-1' }

/**
 * 핸들러 deps 조립기 — 라이브 엔트리를 주입하고 두 마킹 seam·now를 spy로 노출한다.
 *
 * 두 마킹은 `createMark*`를 거치지 않은 순수 spy다 — OQ1 순서 단언이 두 spy의
 * `mock.invocationCallOrder` 비교에 서기 때문이다(래퍼를 끼우면 호출 순서가 아니라 원시 seam의
 * 인자 형태를 보게 되어 순서가 흐려진다).
 */
function makeDeps(options: {
  character?: Character
  inventory?: readonly ObjectInstance[]
  registry?: ReturnType<typeof createLiveCharacterRegistry>
}) {
  const registry = options.registry ?? createLiveCharacterRegistry()
  if (options.character !== undefined) {
    registry.register({ character: options.character, inventory: options.inventory ?? [] })
  }
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const markObjectDeleted = vi.fn<MarkObjectDeleted>()
  const now = vi.fn(() => NOW)
  // 실 해제 헬퍼를 같은 레지스트리·마킹으로 조립해 spy로 감싼다(#247). 헬퍼는 시계를 읽지 않아 `now` 1회
  // 합성 단언(T7.2)과 섞이지 않는다.
  const broadcastVisibility = vi.fn<BroadcastVisibility>()
  const releaseStealth = vi.fn<ReleaseStealth>(
    createStealthRelease({
      liveRegistry: registry,
      markCharacterDirty,
      resolveRoom: () => makeRoom({ roomId: 1 }),
      presence: { broadcastVisibility },
    }),
  )
  const deps: StudyHandlerDeps = {
    liveRegistry: registry,
    now,
    markCharacterDirty,
    markObjectDeleted,
    releaseStealth,
  }
  return {
    deps,
    registry,
    markCharacterDirty,
    markObjectDeleted,
    now,
    releaseStealth,
    broadcastVisibility,
  }
}

/** 성공 경로 표준 하네스 — 인벤에 비법서 1권. */
function makeSuccessDeps() {
  return makeDeps({ character: makeChar(), inventory: [makeInstance()] })
}

/**
 * 핸들러 반환을 항상 배열로 정규화한다 — 성공 경로는 3개(`[progress:studied, character:spells,
 * character:stats]`), 거부 경로는 1개다.
 *
 * 프로덕션 `dispatch`가 쓰는 것과 **같은** 정규화 함수를 쓴다(train.test.ts 선례). 배열 판별을 손으로
 * 다시 적으면 라우터가 규칙을 바꿔도 이 테스트가 계속 통과한다.
 */
function run(deps: StudyHandlerDeps, command: ClientCommand): readonly ServerEvent[] {
  return normalizeHandlerEvents(createStudyHandler(deps)(command, actor))
}

describe('createStudyHandler', () => {
  describe('성공 경로', () => {
    it('progress:studied·character:spells·character:stats 3개를 순서대로 내고 spells 비트를 세팅한다', () => {
      const { deps } = makeSuccessDeps()

      const events = run(deps, { type: 'progress:study', target: '비법' })

      expect(events).toHaveLength(3)
      expect(events[0]).toMatchObject({
        type: 'progress:studied',
        spellNo: BOOK_SPELL_NO,
        spellName: '회복',
        consumedObjectId: 'book-1',
      })
      const studied = events[0]
      const spells = studied?.type === 'progress:studied' ? studied.spells : []
      expect(isKnown(spells, BOOK_SPELL_NO)).toBe(true)
      expect(events[1]).toMatchObject({
        type: 'character:spells',
        spells: [expect.objectContaining({ name: '회복' })],
      })
      expect(events[2]).toMatchObject({ type: 'character:stats' })
    })

    it('character:spells는 전에 배운 주문과 방금 배운 주문을 함께 싣는다', () => {
      const { deps } = makeDeps({
        character: makeChar({ spells: setKnown(emptySpellStore(), SPELL_NO.SBLESS) }),
        inventory: [makeInstance()],
      })

      const events = run(deps, { type: 'progress:study', target: '비법서' })

      const names = events.flatMap((event) =>
        event.type === 'character:spells' ? event.spells.map(({ name }) => name) : [],
      )
      expect(names).toEqual(['회복', '성현진'])
    })

    it('발생한 이벤트가 전부 와이어 계약(serverEventSchema)을 통과한다', () => {
      const { deps } = makeSuccessDeps()

      const events = run(deps, { type: 'progress:study', target: '비법서' })

      expect(events).toHaveLength(3) // 빈 배열을 순회하며 통과하는 공허한 단언 방지.
      for (const event of events) {
        expect(serverEventSchema.safeParse(event).success).toBe(true)
      }
      const parsed = serverEventSchema.safeParse(events[0])
      if (parsed.success && parsed.data.type === 'progress:studied') {
        expect(parsed.data.spells).toHaveLength(16)
      }
    })

    /**
     * D10 — 스탯 통지는 `character:stats` 하나로 통일한다. study 핸들러도 **자신이
     * `liveRegistry.register`에 실은 그 문서**에서 변환한다.
     *
     * ⚠ 이 단언은 연마와 달리 "낡은 문서" 변이를 잡지 못한다 — study()는 `spells`만 바꾸고
     * `character:stats`의 6필드(hp·mp·exp·level)를 하나도 건드리지 않아, 시작 시점 문서로 변환해도
     * 같은 값이 나온다. 그 변이를 잡는 지점은 train.test.ts의 레벨 상승 케이스다.
     */
    it('character:stats가 라이브 엔트리의 확정 문서에서 변환된다', () => {
      const { deps, registry } = makeSuccessDeps()

      const events = run(deps, { type: 'progress:study', target: '비법서' })

      const after = registry.get('char-1')?.character
      expect(after).toBeDefined()
      expect(events[2]).toMatchObject({
        type: 'character:stats',
        hpCurrent: after?.hpCurrent,
        mpCurrent: after?.mpCurrent,
        experience: after?.experience,
        level: after?.level,
      })
    })

    it('character:stats의 hpMax·mpMax가 resolveHpMax·resolveMpMax와 일치한다', () => {
      const character = makeChar()
      const { deps } = makeDeps({ character, inventory: [makeInstance()] })

      const events = run(deps, { type: 'progress:study', target: '비법서' })

      // 최대치는 문서에 없고 class·level에서 파생한다(compute-on-read) — 핸들러가 산술을 재구현하면
      // 이 단언이 깨진다.
      expect(events[2]).toMatchObject({
        type: 'character:stats',
        hpMax: resolveHpMax(character),
        mpMax: resolveMpMax(character),
      })
    })

    it('markCharacterDirty가 markObjectDeleted보다 먼저 호출된다 (OQ1 마킹 순서)', () => {
      const { deps, markCharacterDirty, markObjectDeleted } = makeSuccessDeps()

      createStudyHandler(deps)({ type: 'progress:study', target: '비법서' }, actor)

      expect(markCharacterDirty).toHaveBeenCalledTimes(1)
      expect(markObjectDeleted).toHaveBeenCalledTimes(1)
      // 코얼레싱은 각 키의 **최초 삽입 위치**를 보존하므로, 순서 보장은 최초 마킹이 올바른 순서로
      // 나갈 때만 성립한다 — 그래서 호출 순서 자체를 단언한다.
      const characterOrder = markCharacterDirty.mock.invocationCallOrder[0] ?? -1
      const objectOrder = markObjectDeleted.mock.invocationCallOrder[0] ?? -1
      expect(characterOrder).toBeLessThan(objectOrder)
    })

    it('마킹 인자는 actor.characterId·소모 인스턴스 _id다', () => {
      const { deps, markCharacterDirty, markObjectDeleted } = makeSuccessDeps()

      createStudyHandler(deps)({ type: 'progress:study', target: '비법서' }, actor)

      expect(markCharacterDirty).toHaveBeenCalledWith(
        'char-1',
        expect.objectContaining({ _id: 'char-1' }),
      )
      expect(markObjectDeleted).toHaveBeenCalledWith('book-1')
      // 스냅샷은 학습 후 spells를 실어야 한다(마킹이 갱신 전 객체를 보면 학습이 유실된다).
      const snapshot = markCharacterDirty.mock.calls[0]?.[1] as Character
      expect(isKnown(snapshot.spells, BOOK_SPELL_NO)).toBe(true)
    })

    it('라이브 엔트리에서 소모된 인스턴스만 빠지고 나머지는 순서대로 남는다', () => {
      const first = makeInstance({ _id: 'misc-1', objnum: 9, name: '단도', type: MISC })
      const book = makeInstance({ _id: 'book-1' })
      const last = makeInstance({ _id: 'misc-2', objnum: 9, name: '단도', type: MISC })
      const { deps, registry } = makeDeps({
        character: makeChar(),
        inventory: [first, book, last],
      })

      createStudyHandler(deps)({ type: 'progress:study', target: '비법서' }, actor)

      expect(registry.get('char-1')?.inventory).toEqual([first, last])
      expect(isKnown(registry.get('char-1')?.character.spells ?? [], BOOK_SPELL_NO)).toBe(true)
    })

    it('관찰자 flags를 1회만 합성한다 (now seam 1회 호출 — T7.2)', () => {
      const { deps, now } = makeSuccessDeps()

      createStudyHandler(deps)({ type: 'progress:study', target: '비법서' }, actor)

      expect(now).toHaveBeenCalledTimes(1)
    })

    it('ordinal로 두 번째 비법서를 지목한다', () => {
      const { deps, markObjectDeleted } = makeDeps({
        character: makeChar(),
        inventory: [makeInstance({ _id: 'book-a' }), makeInstance({ _id: 'book-b' })],
      })

      const events = run(deps, { type: 'progress:study', target: '비법서', ordinal: 2 })

      expect(events[0]).toMatchObject({ type: 'progress:studied', consumedObjectId: 'book-b' })
      expect(markObjectDeleted).toHaveBeenCalledWith('book-b')
    })

    it('이미 학습한 주문의 비법서를 다시 연마해도 성공하고 삭제가 다시 마킹된다 (OQ1 자가 치유)', () => {
      const registry = createLiveCharacterRegistry()
      const first = makeDeps({
        character: makeChar(),
        inventory: [makeInstance({ _id: 'book-a' }), makeInstance({ _id: 'book-b' })],
        registry,
      })
      createStudyHandler(first.deps)({ type: 'progress:study', target: '비법서' }, actor)

      // 같은 라이브 레지스트리 위에서 두 번째 비법서를 연마한다(주문은 이미 습득 상태).
      const second = makeDeps({ registry })
      const events = run(second.deps, { type: 'progress:study', target: '비법서' })

      expect(events[0]).toMatchObject({ type: 'progress:studied', consumedObjectId: 'book-b' })
      expect(second.markObjectDeleted).toHaveBeenCalledWith('book-b')
      expect(registry.get('char-1')?.inventory).toEqual([])
    })
  })

  describe('실패 7종 → rule_rejected + 고유 한국어 message', () => {
    /**
     * 사유별 픽스처 — 각 케이스는 검증 대상 게이트 이전의 모든 게이트를 통과하는 입력을 쓴다
     * (.harness/rules/testing.md 다층 guard 원칙).
     */
    const cases: {
      name: string
      character: Character
      book: ObjectInstance
      target: string
    }[] = [
      {
        name: 'blind',
        character: makeChar({ statusEffects: { blind: { until: NOW + 10 } } }),
        book: makeInstance(),
        target: '비법서',
      },
      {
        name: 'not-a-book',
        character: makeChar(),
        book: makeInstance({ type: MISC }),
        target: '비법서',
      },
      {
        name: 'level',
        character: makeChar({ level: 1 }),
        book: makeInstance({ ndice: 99 }),
        target: '비법서',
      },
      {
        // OEVILO 비법서는 성향 > 100이면 거부된다(magic1.c:312). 경계값은 learning.test.ts가 고정한다.
        name: 'alignment',
        character: makeChar({ alignment: 200 }),
        book: makeInstance({ flags: flagsHex(OEVILO) }),
        target: '비법서',
      },
      {
        // OCLSEL 세트 + (OCLSEL+class) 비트 없음 + class < CARETAKER.
        name: 'class',
        character: makeChar({ class: 1 }),
        book: makeInstance({ flags: flagsHex(OCLSEL) }),
        target: '비법서',
      },
      {
        name: 'no-spell',
        character: makeChar(),
        book: makeInstance({ magicpower: 0 }),
        target: '비법서',
      },
      {
        // 해석 실패 — 소지품 어디에도 그 이름이 없다.
        name: 'not-found',
        character: makeChar(),
        book: makeInstance(),
        target: '방패',
      },
    ]

    it.each(cases)(
      '$name → rule_rejected + 한국어 message, 두 마킹 모두 미호출',
      ({ character, book, target }) => {
        const { deps, markCharacterDirty, markObjectDeleted, registry } = makeDeps({
          character,
          inventory: [book],
        })

        const event = createStudyHandler(deps)({ type: 'progress:study', target }, actor)

        expect(event).toMatchObject({ type: 'error', code: 'rule_rejected' })
        const message = (event as { message: string }).message
        expect(message).toMatch(/[가-힣]/)
        expect(markCharacterDirty).not.toHaveBeenCalled()
        expect(markObjectDeleted).not.toHaveBeenCalled()
        // 거부 시 인벤은 그대로다 — alignment 거부가 아이템을 소모하지 않는다는 divergence(T7.5)도
        // 이 단언에 포함된다.
        expect(registry.get('char-1')?.inventory).toHaveLength(1)
      },
    )

    /**
     * 거부는 error 이벤트 **1개**다 — 상태가 바뀌지 않았으므로 주문 목록과 스탯 스냅샷을 덧붙이지 않는다.
     * 성공 경로만 배열을 낸다는 계약을 여기서 고정한다.
     */
    it.each(cases)(
      '$name 거부는 이벤트 1개만 낸다 (character:spells·character:stats 없음)',
      ({ character, book, target }) => {
        const { deps } = makeDeps({
          character,
          inventory: [book],
        })

        const events = run(deps, { type: 'progress:study', target })

        expect(events).toHaveLength(1)
        expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
      },
    )

    it('실패 7종이 서로 다른 message를 갖는다 (사유별 사상 누락 적발)', () => {
      const messages = cases.map(({ character, book, target }) => {
        const { deps } = makeDeps({
          character,
          inventory: [book],
        })
        const event = createStudyHandler(deps)({ type: 'progress:study', target }, actor)
        return (event as { message: string }).message
      })
      expect(new Set(messages).size).toBe(cases.length)
    })

    it('id가 있으면 rule_rejected 이벤트에 correlationId를 반향한다', () => {
      const { deps } = makeDeps({ character: makeChar(), inventory: [] })

      const event = createStudyHandler(deps)(
        { type: 'progress:study', target: '비법서', id: 's9' },
        actor,
      )

      expect(event).toMatchObject({ type: 'error', code: 'rule_rejected', correlationId: 's9' })
    })
  })

  /**
   * v1 승격 경계(스펙 D9, 리뷰 Note 1) — 승격은 저장값 우선이라 v1 문서의 저장 type이 템플릿 type을 이긴다.
   * 템플릿이 SCROLL(7)이어도 저장 type이 5면 승격 인스턴스는 type 5이고, ② SCROLL 게이트에서 거부된다.
   * 템플릿 type으로 판정하던 이전 동작과 다른 **의도된 변화**를 고정한다.
   */
  describe('v1 승격 경계 — 저장 type이 템플릿 type을 이긴다(D9)', () => {
    const bookTemplate = makeObjectTemplate({
      objnum: BOOK_OBJNUM,
      name: '비법서',
      type: SCROLL,
      magicpower: BOOK_SPELL_NO + 1,
    })

    function promotedBook(storedType: number): ObjectInstance {
      const promoted = promoteV1(
        {
          _id: 'book-v1',
          objnum: BOOK_OBJNUM,
          type: storedType,
          owner: { type: 'character', id: 'char-1' },
          slot: null,
          equipped: false,
          value: 50,
          shotscur: 0,
          schemaVersion: 1,
        },
        makeTemplateIndex([bookTemplate]),
      )
      if (promoted === undefined) throw new Error('승격 실패 — 템플릿 픽스처 불일치')
      return promoted
    }

    it('템플릿 SCROLL·저장 type 5 문서를 승격해 연마하면 rule_rejected(비법서 아님)이고 상태가 불변이다', () => {
      const book = promotedBook(5)
      const { deps, registry, markCharacterDirty, markObjectDeleted } = makeDeps({
        character: makeChar(),
        inventory: [book],
      })

      const events = run(deps, { type: 'progress:study', target: '비법서' })

      expect(book.type).toBe(5)
      expect(events).toEqual([
        expect.objectContaining({
          type: 'error',
          code: 'rule_rejected',
          message: '이것은 비법서가 아닙니다',
        }),
      ])
      expect(markCharacterDirty).not.toHaveBeenCalled()
      expect(markObjectDeleted).not.toHaveBeenCalled()
      expect(registry.get('char-1')?.inventory).toEqual([book])
    })

    it('대조 — 같은 템플릿에서 저장 type도 SCROLL이면 연마에 성공한다', () => {
      const { deps } = makeDeps({ character: makeChar(), inventory: [promotedBook(SCROLL)] })

      const events = run(deps, { type: 'progress:study', target: '비법서' })

      expect(events[0]).toMatchObject({ type: 'progress:studied', consumedObjectId: 'book-v1' })
    })
  })

  /**
   * 은신 해제 지점(#247, 스펙 §3.3) — 오라클 study()는 클래스 검사(magic1.c:320-325) 뒤 `F_CLR(PHIDDN)`(328)을
   * 한다. `study()` 판정 순서상 클래스 뒤 거부는 `no-spell`뿐이라 성공과 `no-spell`만 풀린다.
   */
  describe('은신 해제', () => {
    const HIDDEN = { hidden: { until: NOW + 100 } } as const

    const noReleaseCases: { name: string; character: Character; book: ObjectInstance }[] = [
      {
        name: 'blind',
        character: makeChar({ ...HIDDEN, statusEffects: { blind: { until: NOW + 10 } } }),
        book: makeInstance(),
      },
      { name: 'not-a-book', character: makeChar(HIDDEN), book: makeInstance({ type: MISC }) },
      {
        name: 'level',
        character: makeChar({ ...HIDDEN, level: 1 }),
        book: makeInstance({ ndice: 99 }),
      },
      {
        name: 'alignment',
        character: makeChar({ ...HIDDEN, alignment: 200 }),
        book: makeInstance({ flags: flagsHex(OEVILO) }),
      },
      {
        name: 'class',
        character: makeChar({ ...HIDDEN, class: 1 }),
        book: makeInstance({ flags: flagsHex(OCLSEL) }),
      },
    ]

    it.each(noReleaseCases)('$name 거부는 은신을 풀지 않는다', ({ character, book }) => {
      const { deps, registry, releaseStealth } = makeDeps({ character, inventory: [book] })

      const events = run(deps, { type: 'progress:study', target: '비법서' })

      expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
      expect(releaseStealth).not.toHaveBeenCalled()
      expect(registry.get('char-1')?.character.hidden).toEqual({ until: NOW + 100 })
    })

    it('not-found(대상 미해석)는 은신을 풀지 않는다', () => {
      const { deps, releaseStealth } = makeDeps({
        character: makeChar(HIDDEN),
        inventory: [makeInstance()],
      })

      run(deps, { type: 'progress:study', target: '방패' })

      expect(releaseStealth).not.toHaveBeenCalled()
    })

    it('no-spell 거부는 클래스 검사 뒤라 은신을 1회 푼다', () => {
      const { deps, registry, releaseStealth, broadcastVisibility } = makeDeps({
        character: makeChar(HIDDEN),
        inventory: [makeInstance({ magicpower: 0 })],
      })

      const events = run(deps, { type: 'progress:study', target: '비법서' })

      expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
      expect(releaseStealth).toHaveBeenCalledTimes(1)
      expect(releaseStealth).toHaveBeenCalledWith('char-1')
      expect(registry.get('char-1')?.character.hidden).toBeNull()
      expect(broadcastVisibility).toHaveBeenCalledTimes(1)
    })

    it('성공하면 은신을 1회 풀고 확정 라이브 문서의 hidden이 null로 남는다(옛 엔트리로 되쓰지 않음)', () => {
      const { deps, registry, releaseStealth, markCharacterDirty } = makeDeps({
        character: makeChar(HIDDEN),
        inventory: [makeInstance()],
      })

      const events = run(deps, { type: 'progress:study', target: '비법서' })

      expect(events[0]).toMatchObject({ type: 'progress:studied' })
      expect(releaseStealth).toHaveBeenCalledTimes(1)
      const after = registry.get('char-1')
      expect(after?.character.hidden).toBeNull()
      expect(after?.inventory).toHaveLength(0)
      expect(isKnown(after?.character.spells ?? [], BOOK_SPELL_NO)).toBe(true)
      expect(markCharacterDirty).toHaveBeenLastCalledWith(
        'char-1',
        expect.objectContaining({ hidden: null }),
      )
    })
  })

  describe('연결 격리 (internal)', () => {
    it('라이브 미등록 actor면 error{internal}, 두 마킹 모두 미호출', () => {
      const { deps, markCharacterDirty, markObjectDeleted } = makeDeps({})

      const events = run(deps, { type: 'progress:study', target: '비법서', id: 's1' })

      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 's1' })
      expect(markCharacterDirty).not.toHaveBeenCalled()
      expect(markObjectDeleted).not.toHaveBeenCalled()
    })

    it('defensive narrow: progress:study가 아닌 명령은 undefined를 반환한다', () => {
      const { deps } = makeSuccessDeps()
      expect(createStudyHandler(deps)({ type: 'debug:echo', text: '핑' }, actor)).toBeUndefined()
    })
  })
})

// ── 조건부 등록 ──────────────────────────────────────────────────────────────

describe('createCommandRegistry — progress:study 조건부 등록', () => {
  const testChannelPort: ChannelPort = { deliver: () => {} }
  const testPermission: PermissionPort = { check: () => true }

  it('study deps 없이 만들면 progress:study는 미등록 → unknown_type', () => {
    const registry = createCommandRegistry(testChannelPort)

    const result = dispatch(
      registry,
      { type: 'progress:study', target: '비법서' },
      actor,
      testPermission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('study deps를 주면 progress:study가 study 핸들러로 디스패치된다', () => {
    const { deps } = makeSuccessDeps()
    const registry = createCommandRegistry(testChannelPort, { study: deps })

    const result = dispatch(
      registry,
      { type: 'progress:study', target: '비법서' },
      actor,
      testPermission,
    )

    expect(result.outcome).toBe('handled')
    // dispatch가 핸들러의 배열 반환을 그대로 정규화해 내보낸다(주문 목록과 스탯 통지가 소켓까지 나간다).
    expect(result.events).toHaveLength(3)
    expect(result.events[0]).toMatchObject({
      type: 'progress:studied',
      spellNo: BOOK_SPELL_NO,
      consumedObjectId: 'book-1',
    })
    expect(result.events[1]).toMatchObject({ type: 'character:spells' })
    expect(result.events[2]).toMatchObject({ type: 'character:stats' })
  })
})
