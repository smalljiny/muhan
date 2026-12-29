import { describe, it, expect, vi } from 'vitest'
import { characterSchema, type Character } from 'shared'
import { characterPatchSchema } from '../repo/characterSchemas.js'
import { CURRENT_CHARACTER_SCHEMA_VERSION } from '../repo/characterBackfill.js'
import {
  createMarkCharacterDirty,
  createRebaseCharacterSnapshotGold,
  type RawMarkDirty,
} from './markCharacterDirty.js'

/**
 * markCharacterDirty — characters 컬렉션 markDirty의 단일 계약 지점.
 *
 * 두 가지를 고정한다: (a) 스냅샷이 라이브 객체와 **별칭을 공유하지 않는다**(mark 이후 라이브 변이가
 * 기록된 스냅샷에 새지 않는다), (b) 인자가 전체 `Character`가 아니면 **컴파일 단계에서 거부**된다.
 * (a)가 깨지면 DirtyTracker LWW 계약이 무너지고, (b)가 깨지면 부분 스냅샷이 flush돼 write-loss가 난다.
 */
function makeCharacter(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '테스토스',
    class: 4,
    race: 1,
    stats: [16, 18, 12, 10, 14],
    gold: 100,
    currentRoom: 7,
    hpCurrent: 42,
    mpCurrent: 15,
    level: 7,
    experience: 1234,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: CURRENT_CHARACTER_SCHEMA_VERSION,
    accountId: 'acct-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...overrides,
  }
}

/** 원시 markDirty seam을 spy로 두고 헬퍼를 감싼 하네스. */
function harness() {
  const markDirty = vi.fn<RawMarkDirty>()
  const markCharacterDirty = createMarkCharacterDirty(markDirty)
  const snapshot = (): Character => markDirty.mock.calls[0]?.[2] as Character
  return { markDirty, markCharacterDirty, snapshot }
}

describe('createMarkCharacterDirty', () => {
  describe('markDirty 위임 형태', () => {
    it("collection은 'characters' 리터럴, id는 그대로 전달하고 1회만 호출한다", () => {
      const h = harness()

      h.markCharacterDirty('char-9', makeCharacter({ _id: 'char-9' }))

      expect(h.markDirty).toHaveBeenCalledTimes(1)
      expect(h.markDirty).toHaveBeenCalledWith('characters', 'char-9', expect.anything())
    })

    it('top-level 스칼라(_id·level·gold·currentRoom)를 스냅샷에 그대로 싣는다', () => {
      const h = harness()
      const character = makeCharacter({ _id: 'char-1', level: 7, gold: 100, currentRoom: 7 })

      h.markCharacterDirty('char-1', character)

      expect(h.snapshot()).toMatchObject({ _id: 'char-1', level: 7, gold: 100, currentRoom: 7 })
    })
  })

  describe('별칭 차단 — mark 이후 라이브 변이가 스냅샷에 새지 않는다', () => {
    it('stats·spells·realm 원소를 변이해도 스냅샷은 불변이다(배열 1단 복사)', () => {
      const h = harness()
      const character = makeCharacter()

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()
      character.stats[0] = 99
      character.spells[0] = 255
      character.realm[0] = 5_000

      expect(snap.stats[0]).toBe(16)
      expect(snap.spells[0]).toBe(0)
      expect(snap.realm[0]).toBe(0)
      // 컨테이너 자체도 별개 참조여야 한다(원소 변이 차단의 전제).
      expect(snap.stats).not.toBe(character.stats)
      expect(snap.spells).not.toBe(character.spells)
      expect(snap.realm).not.toBe(character.realm)
    })

    it("buffs['5'].until을 변이해도 스냅샷은 불변이다(엔트리 객체 단위 복사)", () => {
      const h = harness()
      const character = makeCharacter({ buffs: { 5: { until: 100 } } })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()
      const liveBuff = character.buffs?.[5]
      if (liveBuff === undefined) throw new Error('픽스처 불변식: buffs[5]가 있어야 한다')
      liveBuff.until = 999

      expect(snap.buffs?.[5]?.until).toBe(100)
    })

    it('statusEffects.poison.until을 변이해도 스냅샷은 불변이다(엔트리 객체 단위 복사)', () => {
      const h = harness()
      const character = makeCharacter({
        statusEffects: {
          poison: { until: 200, interval: 10 },
          disease: { until: 300, interval: 20 },
          blind: { until: 400 },
        },
      })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()
      const livePoison = character.statusEffects?.poison
      if (livePoison === undefined) throw new Error('픽스처 불변식: poison이 있어야 한다')
      livePoison.until = 999

      expect(snap.statusEffects?.poison?.until).toBe(200)
      // 나머지 두 효과도 값 보존 + 별개 참조.
      expect(snap.statusEffects?.disease).toEqual({ until: 300, interval: 20 })
      expect(snap.statusEffects?.blind).toEqual({ until: 400 })
      expect(snap.statusEffects?.disease).not.toBe(character.statusEffects?.disease)
    })

    it('silence·fear도 값 보존 + 별개 참조로 스냅샷한다 (v6 신규 효과)', () => {
      // 복사기 목록에서 누락되면 두 디버프가 조용히 스냅샷에서 빠져 flush 시 write-loss가 난다.
      // satisfies Record<StatusEffectName, ...>가 컴파일에서 누락을 막지만, 값 복사 자체는 여기서 고정한다.
      const h = harness()
      const character = makeCharacter({
        statusEffects: { silence: { until: 500 }, fear: { until: 600 } },
      })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()

      expect(snap.statusEffects?.silence).toEqual({ until: 500 })
      expect(snap.statusEffects?.fear).toEqual({ until: 600 })
      expect(snap.statusEffects?.silence).not.toBe(character.statusEffects?.silence)
      expect(snap.statusEffects?.fear).not.toBe(character.statusEffects?.fear)
    })
    it('hidden·wimpy·family는 값 보존 + 별개 참조이고 라이브 변이가 스냅샷에 새지 않는다', () => {
      const h = harness()
      const character = makeCharacter({
        hidden: { until: 300 },
        wimpy: { threshold: 5 },
        family: { id: 3 },
      })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()

      expect(snap.hidden).toEqual({ until: 300 })
      expect(snap.wimpy).toEqual({ threshold: 5 })
      expect(snap.family).toEqual({ id: 3 })
      expect(snap.hidden).not.toBe(character.hidden)
      expect(snap.wimpy).not.toBe(character.wimpy)
      expect(snap.family).not.toBe(character.family)

      const { hidden, wimpy, family } = character
      if (hidden == null || wimpy == null || family == null) {
        throw new Error('픽스처 불변식: hidden·wimpy·family가 있어야 한다')
      }
      hidden.until = 999
      wimpy.threshold = 99
      family.id = 77

      expect(snap.hidden).toEqual({ until: 300 })
      expect(snap.wimpy).toEqual({ threshold: 5 })
      expect(snap.family).toEqual({ id: 3 })
    })
  })

  describe('upDmg 스냅샷 복사 (PUPDMG 잠력격발)', () => {
    it('키가 없으면 스냅샷에도 키가 없다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter())

      expect('upDmg' in h.snapshot()).toBe(false)
    })

    it('null이면 스냅샷 값도 null이다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter({ upDmg: null }))

      expect(h.snapshot().upDmg).toBeNull()
    })

    it('객체는 값 보존 + 별개 참조이고 라이브 변이가 스냅샷에 새지 않는다', () => {
      const h = harness()
      const character = makeCharacter({ upDmg: { until: 1_120, readyAt: 2_200 } })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()

      expect(snap.upDmg).toEqual({ until: 1_120, readyAt: 2_200 })
      expect(snap.upDmg).not.toBe(character.upDmg)

      const { upDmg } = character
      if (upDmg == null) throw new Error('픽스처 불변식: upDmg가 있어야 한다')
      upDmg.until = null
      upDmg.readyAt = 9_999

      expect(snap.upDmg).toEqual({ until: 1_120, readyAt: 2_200 })
    })

    it('끄기 값 {until: null}이 담긴 객체를 그대로 싣는다', () => {
      const h = harness()
      const character = makeCharacter({ upDmg: { until: null, readyAt: 2_200 } })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()

      expect(snap.upDmg).toEqual({ until: null, readyAt: 2_200 })
      expect(snap.upDmg).not.toBe(character.upDmg)
    })
  })

  describe('selfBuffs 스냅샷 복사 (자기 강화 기술, 2단 복사)', () => {
    it('키가 없으면 스냅샷에도 키가 없다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter())

      expect('selfBuffs' in h.snapshot()).toBe(false)
    })

    it('컨테이너와 각 엔트리가 별개 참조이고 값은 같다', () => {
      const h = harness()
      const character = makeCharacter({
        selfBuffs: {
          haste: { until: 1_120, readyAt: 1_600 },
          pray: { until: null, readyAt: 1_700 },
        },
      })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()

      expect(snap.selfBuffs).toEqual({
        haste: { until: 1_120, readyAt: 1_600 },
        pray: { until: null, readyAt: 1_700 },
      })
      expect(snap.selfBuffs).not.toBe(character.selfBuffs)
      expect(snap.selfBuffs?.haste).not.toBe(character.selfBuffs?.haste)
      expect(snap.selfBuffs?.pray).not.toBe(character.selfBuffs?.pray)
    })

    it('라이브 엔트리를 나중에 바꿔도 스냅샷이 바뀌지 않는다', () => {
      const h = harness()
      const character = makeCharacter({ selfBuffs: { haste: { until: 1_120, readyAt: 1_600 } } })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()

      const { selfBuffs } = character
      const haste = selfBuffs?.haste
      if (selfBuffs === undefined || haste === undefined) {
        throw new Error('픽스처 불변식: selfBuffs.haste가 있어야 한다')
      }
      haste.until = null
      haste.readyAt = 9_999
      selfBuffs.power = { until: 5, readyAt: 6 }

      expect(snap.selfBuffs).toEqual({ haste: { until: 1_120, readyAt: 1_600 } })
    })
  })

  describe('trapPrepare 스냅샷 복사 (PPREPA 경계)', () => {
    it('키가 없으면 스냅샷에도 키가 없다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter())

      expect('trapPrepare' in h.snapshot()).toBe(false)
    })

    it('null이면 스냅샷 값도 null이다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter({ trapPrepare: null }))

      expect(h.snapshot().trapPrepare).toBeNull()
    })

    it('객체는 값 보존 + 별개 참조이고 라이브 변이가 스냅샷에 새지 않는다', () => {
      const h = harness()
      const trapPrepare = { active: true, readyAt: 1_015 }

      h.markCharacterDirty('char-1', makeCharacter({ trapPrepare }))
      const snap = h.snapshot()

      expect(snap.trapPrepare).toEqual({ active: true, readyAt: 1_015 })
      expect(snap.trapPrepare).not.toBe(trapPrepare)

      trapPrepare.active = false
      trapPrepare.readyAt = 9_999

      expect(snap.trapPrepare).toEqual({ active: true, readyAt: 1_015 })
    })
  })

  describe('dailyUses 별칭 격리 — 컨테이너 + fullHeal 엔트리 복사', () => {
    it('마킹 뒤 라이브 dailyUses.fullHeal.cur를 바꿔도 스냅샷 값은 그대로다', () => {
      const h = harness()
      const character = makeCharacter({
        dailyUses: { fullHeal: { cur: 5, lastReset: 1_765_000_000 } },
      })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()
      character.dailyUses.fullHeal.cur = 0
      character.dailyUses.fullHeal.lastReset = 1_765_100_000

      expect(snap.dailyUses.fullHeal).toEqual({ cur: 5, lastReset: 1_765_000_000 })
    })

    it('마킹 뒤 라이브 dailyUses 컨테이너의 fullHeal을 교체해도 스냅샷 값은 그대로다', () => {
      const h = harness()
      const character = makeCharacter({
        dailyUses: { fullHeal: { cur: 5, lastReset: 1_765_000_000 } },
      })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()
      character.dailyUses.fullHeal = { cur: 1, lastReset: 9 }

      expect(snap.dailyUses.fullHeal).toEqual({ cur: 5, lastReset: 1_765_000_000 })
    })

    it('스냅샷의 dailyUses·dailyUses.fullHeal은 원본과 다른 참조다', () => {
      const h = harness()
      const character = makeCharacter()

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()

      expect(snap.dailyUses).not.toBe(character.dailyUses)
      expect(snap.dailyUses.fullHeal).not.toBe(character.dailyUses.fullHeal)
      expect(snap.dailyUses).toEqual(character.dailyUses)
    })
  })

  describe('optional 키 형태 보존', () => {
    it('buffs·statusEffects 미보유 캐릭터의 스냅샷에는 두 키가 존재하지 않는다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter())
      const snap = h.snapshot()

      // `{buffs: undefined}` 주입은 $set 문서 형태를 바꾸므로 키 자체가 없어야 한다.
      expect('buffs' in snap).toBe(false)
      expect('statusEffects' in snap).toBe(false)
    })

    it('엔트리 값이 undefined면 그 엔트리 키를 스냅샷에 만들지 않는다', () => {
      const h = harness()
      const character = makeCharacter({
        buffs: { 5: { until: 100 }, 7: undefined },
        statusEffects: { poison: { until: 200, interval: 10 } },
      })

      h.markCharacterDirty('char-1', character)
      const snap = h.snapshot()

      expect(snap.buffs).toEqual({ 5: { until: 100 } })
      expect(snap.statusEffects).toEqual({ poison: { until: 200, interval: 10 } })
    })

    it('성격 플래그 5필드 미보유 캐릭터의 스냅샷에는 5개 키가 존재하지 않는다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter())
      const snap = h.snapshot()

      for (const key of ['hidden', 'dmInvisible', 'chaos', 'wimpy', 'family']) {
        expect(key in snap, key).toBe(false)
      }
    })

    it('hidden·wimpy·family가 null이면 스냅샷 값도 null이다 (D3 — 끄기 값 보존)', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter({ hidden: null, wimpy: null, family: null }))
      const snap = h.snapshot()

      expect(snap.hidden).toBeNull()
      expect(snap.wimpy).toBeNull()
      expect(snap.family).toBeNull()
    })

    it('dmInvisible·chaos boolean을 스냅샷에 그대로 싣는다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter({ dmInvisible: true, chaos: false }))
      const snap = h.snapshot()

      expect(snap.dmInvisible).toBe(true)
      expect(snap.chaos).toBe(false)
    })

    it.each([false, true])('familyRecall %s를 스냅샷에 그대로 싣는다', (familyRecall) => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter({ familyRecall }))
      const snap = h.snapshot()

      expect(snap.familyRecall).toBe(familyRecall)
    })

    it('familyRecall 키가 없으면 스냅샷에 키를 만들지 않는다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter())
      const snap = h.snapshot()

      expect('familyRecall' in snap).toBe(false)
    })

    it.each([false, true])('noTells·noBroadcast·noCheer %s를 스냅샷에 그대로 싣는다', (on) => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter({ noTells: on, noBroadcast: on, noCheer: on }))
      const snap = h.snapshot()

      expect(snap.noTells).toBe(on)
      expect(snap.noBroadcast).toBe(on)
      expect(snap.noCheer).toBe(on)
    })

    it('deletedAt은 같은 Date 참조를 유지한다(soft-delete 필드 — 라이브 in-place 변이 없음)', () => {
      const h = harness()
      const deletedAt = new Date('2026-07-29T00:00:00.000Z')
      const character = makeCharacter({ status: 'deleted', deletedAt })

      h.markCharacterDirty('char-1', character)

      expect(h.snapshot().deletedAt).toBe(deletedAt)
    })
  })

  describe('타입 경계 — 부분 스냅샷 차단', () => {
    it('부분 스냅샷 리터럴은 컴파일 단계에서 거부된다', () => {
      const h = harness()
      // 타입 경계만 고정한다 — 실행하면 Character 필수 필드가 없어 런타임에서 깨지므로 호출하지 않는다.
      // 검증 주체는 `@ts-expect-error`다: 이 줄이 실제로 타입 에러가 아니면 tsc가 unused directive로
      // 실패하므로, 런타임 단언 없이도 계약이 강제된다.
      const _rejectedByCompiler = (): void => {
        // @ts-expect-error 부분 스냅샷은 Character가 아니므로 markCharacterDirty에 도달할 수 없다.
        h.markCharacterDirty('char-1', { currentRoom: 3 })
      }
    })
  })

  describe('status 제외 — 라이브가 소유하지 않는 필드', () => {
    it("status:'active' 라이브 캐릭터의 스냅샷에 status 키가 존재하지 않는다", () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter({ status: 'active' }))

      // status를 실으면 형제 세션의 soft-delete(status='deleted')를 라이브 flush가 되돌린다(무덤 부활).
      expect('status' in h.snapshot()).toBe(false)
    })

    it("status:'deleted' 라이브 객체라도 스냅샷은 status를 싣지 않는다", () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter({ status: 'deleted' }))

      expect('status' in h.snapshot()).toBe(false)
    })
  })

  describe('lastSeenTick 스탬프(D4 — 스냅샷 시점이 소유한다)', () => {
    it('now를 주입하면 스냅샷에 lastSeenTick === now()를 싣는다', () => {
      const markDirty = vi.fn<RawMarkDirty>()
      const markCharacterDirty = createMarkCharacterDirty(markDirty, () => 1_765_000_000)

      markCharacterDirty('char-1', makeCharacter())

      const snapshot = markDirty.mock.calls[0]?.[2] as Character
      expect(snapshot.lastSeenTick).toBe(1_765_000_000)
    })

    it('호출 사이 now 값이 바뀌면 각 스냅샷은 호출 시점 값을 가진다', () => {
      const markDirty = vi.fn<RawMarkDirty>()
      let tick = 100
      const markCharacterDirty = createMarkCharacterDirty(markDirty, () => tick)
      const character = makeCharacter()

      markCharacterDirty('char-1', character)
      tick = 105
      markCharacterDirty('char-1', character)

      expect((markDirty.mock.calls[0]?.[2] as Character).lastSeenTick).toBe(100)
      expect((markDirty.mock.calls[1]?.[2] as Character).lastSeenTick).toBe(105)
    })

    it('라이브 객체에 lastSeenTick 키를 만들지 않는다(스냅샷에만 싣는다)', () => {
      const markDirty = vi.fn<RawMarkDirty>()
      const markCharacterDirty = createMarkCharacterDirty(markDirty, () => 200)
      const character = makeCharacter()

      markCharacterDirty('char-1', character)

      expect('lastSeenTick' in character).toBe(false)
    })

    it('라이브 객체에 기존 lastSeenTick이 있으면 그 값을 유지하고 스냅샷만 now()로 덮는다', () => {
      const markDirty = vi.fn<RawMarkDirty>()
      const markCharacterDirty = createMarkCharacterDirty(markDirty, () => 300)
      const character = makeCharacter({ lastSeenTick: 50 })

      markCharacterDirty('char-1', character)

      expect(character.lastSeenTick).toBe(50)
      expect((markDirty.mock.calls[0]?.[2] as Character).lastSeenTick).toBe(300)
    })

    it('now 미주입이면 라이브에 키가 없을 때 스냅샷에도 lastSeenTick 키가 없다', () => {
      const h = harness()

      h.markCharacterDirty('char-1', makeCharacter())

      expect('lastSeenTick' in h.snapshot()).toBe(false)
    })

    it('스탬프된 스냅샷은 characterPatchSchema를 통과한다', () => {
      const markDirty = vi.fn<RawMarkDirty>()
      const markCharacterDirty = createMarkCharacterDirty(markDirty, () => 1_765_000_000)

      markCharacterDirty('char-1', makeCharacter())

      const result = characterPatchSchema.safeParse(markDirty.mock.calls[0]?.[2])
      expect(result.success).toBe(true)
    })
  })

  describe('lastSeenAtMs 벽시계 스탬프(셋째 인자)', () => {
    it('호출 시점 벽시계를 스냅샷에만 싣고 라이브 객체는 바꾸지 않는다', () => {
      const markDirty = vi.fn<RawMarkDirty>()
      const wallNow = vi.fn(() => 2_000).mockReturnValueOnce(1_000)
      const mark = createMarkCharacterDirty(markDirty, () => 7, wallNow)
      const fresh = makeCharacter()
      const stamped = makeCharacter({ lastSeenAtMs: 5 })

      mark('char-1', fresh)
      mark('char-1', stamped)

      const snapshots = markDirty.mock.calls.map((call) => call[2] as Character)
      expect(snapshots.map((s) => s.lastSeenAtMs)).toEqual([1_000, 2_000])
      expect(snapshots.map((s) => s.lastSeenTick)).toEqual([7, 7])
      expect('lastSeenAtMs' in fresh).toBe(false)
      expect(stamped.lastSeenAtMs).toBe(5)
      expect(characterPatchSchema.safeParse(snapshots[0]).success).toBe(true)
      expect(characterPatchSchema.safeParse({ lastSeenAtMs: -1 }).success).toBe(false)
    })

    it('미주입이면 스냅샷에 lastSeenAtMs 키가 없다', () => {
      const h = harness()
      h.markCharacterDirty('char-1', makeCharacter())
      expect('lastSeenAtMs' in h.snapshot()).toBe(false)
    })
  })

  describe('스키마 드리프트 가드', () => {
    it('characterSchema 키 인벤토리가 스냅샷 복사 목록과 동기화돼 있다', () => {
      // snapshotCharacter는 얕은 spread + stats/spells/realm/buffs/statusEffects/dailyUses 명시 복사다.
      // 스키마에 필드가 추가되면 이 단언이 실패한다 — 새 필드가 배열·객체 같은 **가변 컨테이너**면
      // snapshotCharacter의 복사 목록에 추가하고(별칭 잔존 방지), 스칼라면 이 기대 목록만 갱신하라.
      const EXPECTED_KEYS = [
        '_id',
        'accountId',
        'aliases',
        'alignment',
        'buffs',
        'chaos',
        'class',
        'completedQuests',
        'currentRoom',
        'dailyUses',
        'deletedAt',
        'description',
        'dmInvisible',
        'experience',
        'exploredRooms',
        'family',
        'familyRecall',
        'gender',
        'gold',
        'hidden',
        'hpCurrent',
        'hpMaxBonus',
        'lastSeenAtMs',
        'lastSeenTick',
        'level',
        'mpCurrent',
        'mpMaxBonus',
        'name',
        'noBroadcast',
        'noCheer',
        'noTells',
        'playedSeconds',
        'race',
        'realm',
        'schemaVersion',
        'selfBuffs',
        'spells',
        'spouseName',
        'stats',
        'status',
        'statusEffects',
        'title',
        'trapPrepare',
        'upDmg',
        'weapon',
        'weaponProficiency',
        'wimpy',
      ]

      expect(
        Object.keys(characterSchema.shape).sort(),
        '새 필드가 가변 컨테이너면 snapshotCharacter의 복사 목록에 추가하라',
      ).toEqual(EXPECTED_KEYS)
    })
  })
})

/**
 * rebaseCharacterSnapshotGold — 라이브가 없을 때 보류 스냅샷의 gold만 바꿔 재마킹한다
 * (bank-write-behind-coordination 스펙 §3.4 기준 문서 규칙). 원시 seam을 조정기에서 직접 부르지 않도록
 * 검증과 형태 보존을 이 헬퍼가 맡는다.
 */
describe('createRebaseCharacterSnapshotGold', () => {
  function rebaseHarness() {
    const markDirty = vi.fn<RawMarkDirty>()
    const logger = { error: vi.fn<(context: Record<string, unknown>, message: string) => void>() }
    const rebase = createRebaseCharacterSnapshotGold(markDirty, logger)
    return { markDirty, logger, rebase }
  }

  /** peekPending이 돌려주는 형태 — `_id`·`status`가 빠진 전체 스냅샷. */
  function pendingSnapshot(gold: number): Record<string, unknown> {
    const { _id: _ignoredId, status: _ignoredStatus, ...rest } = makeCharacter({ gold })
    return rest
  }

  it('검증을 통과하면 gold만 바꾼 새 스냅샷을 characters 키로 마킹하고 true를 돌려준다', () => {
    const h = rebaseHarness()
    const pending = pendingSnapshot(700)

    const result = h.rebase('char-1', pending, 1000)

    expect(result).toBe(true)
    expect(h.markDirty).toHaveBeenCalledTimes(1)
    expect(h.markDirty).toHaveBeenCalledWith('characters', 'char-1', { ...pending, gold: 1000 })
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('입력 스냅샷을 변이하지 않고 새 객체로 마킹한다', () => {
    const h = rebaseHarness()
    const pending = pendingSnapshot(700)
    const before = structuredClone(pending)

    h.rebase('char-1', pending, 1000)

    expect(pending).toEqual(before)
    expect(h.markDirty.mock.calls[0]?.[2]).not.toBe(pending)
  })

  it('검증에 실패하면 error 로그 1건을 남기고 마킹 없이 false를 돌려준다', () => {
    const h = rebaseHarness()

    const result = h.rebase('char-1', { gold: 'many' }, 1000)

    expect(result).toBe(false)
    expect(h.markDirty).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: 'char-1' }),
      expect.any(String),
    )
  })

  it.each([undefined, null, 42, 'snapshot'])('객체가 아닌 스냅샷(%s)은 검증 실패로 다룬다', (pending) => {
    const h = rebaseHarness()

    expect(h.rebase('char-1', pending, 1000)).toBe(false)
    expect(h.markDirty).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})
