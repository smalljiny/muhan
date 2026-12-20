import { describe, it, expect, beforeEach } from 'vitest'
import { DirtyTracker, dirtyKey } from './dirtyTracker.js'

describe('DirtyTracker', () => {
  let tracker: DirtyTracker

  beforeEach(() => {
    tracker = new DirtyTracker()
  })

  it('같은 collection:id로 markDirty N회 후 checkout하면 마지막 스냅샷 1건만 반환한다(coalescing)', () => {
    tracker.markDirty('characters', 'char-1', { v: 1 })
    tracker.markDirty('characters', 'char-1', { v: 2 })
    tracker.markDirty('characters', 'char-1', { v: 3 })

    const checked = tracker.checkout()

    expect(checked).toHaveLength(1)
    expect(checked[0]).toEqual({
      collection: 'characters',
      id: 'char-1',
      snapshot: { v: 3 },
      seq: expect.any(Number) as number,
    })
  })

  it('서로 다른 키 M개 markDirty 후 checkout하면 M개를 반환하고 size는 0이 된다', () => {
    tracker.markDirty('characters', 'char-1', { gold: 10 })
    tracker.markDirty('bankAccounts', 'char-1', { balance: 500 })
    tracker.markDirty('roomStates', 'room-42', { open: true })

    const checked = tracker.checkout()

    expect(checked).toHaveLength(3)
    expect(checked.map((e) => `${e.collection}:${e.id}`).sort()).toEqual([
      'bankAccounts:char-1',
      'characters:char-1',
      'roomStates:room-42',
    ])
    expect(tracker.size).toBe(0)
  })

  it('markDirty는 전달된 snapshot 객체를 mutate하지 않고 동일 참조를 저장한다', () => {
    const snapshot = { gold: 10, name: '타이' }
    const pristine = { gold: 10, name: '타이' }

    tracker.markDirty('characters', 'char-1', snapshot)

    // (a) 원본 객체가 변경되지 않았다 — 필드 추가·수정 없음
    expect(snapshot).toEqual(pristine)
    // (b) .dirty 플래그가 심어지지 않았다
    expect('dirty' in snapshot).toBe(false)
    // (c) checkout된 항목이 원본과 동일 참조를 보관한다
    const checked = tracker.checkout()
    expect(checked[0]?.snapshot).toBe(snapshot)
  })

  it('markable 항목이 추가될 때마다 size가 pending 개수를 반영한다', () => {
    expect(tracker.size).toBe(0)
    tracker.markDirty('characters', 'char-1', {})
    expect(tracker.size).toBe(1)
    // 같은 키 재호출은 coalescing되어 size가 증가하지 않는다
    tracker.markDirty('characters', 'char-1', {})
    expect(tracker.size).toBe(1)
    tracker.markDirty('characters', 'char-2', {})
    expect(tracker.size).toBe(2)
  })

  /**
   * 마킹 순번(seq) — 큐가 같은 키의 낡은 엔트리를 수락 시점에 걸러내는 근거다(D17).
   * 같은 키 재-mark가 더 큰 seq를 받아야 "늦게 수락을 받은 이전 스냅샷"을 판별할 수 있다.
   */
  describe('seq (마킹 순번)', () => {
    it('같은 키를 재-mark하면 이전 엔트리보다 큰 seq를 받는다', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      const [first] = tracker.checkout()
      tracker.markDirty('characters', 'char-1', { v: 2 })
      const [second] = tracker.checkout()

      expect(second!.seq).toBeGreaterThan(first!.seq)
    })

    it('키가 달라도 tracker 인스턴스 안에서 markDirty 호출 순서대로 단조 증가한다', () => {
      tracker.markDirty('characters', 'char-1', {})
      tracker.markDirty('bankAccounts', 'b-1', {})
      tracker.markDirty('roomStates', 'r-1', {})

      const seqs = tracker.checkout().map((e) => e.seq)

      expect(seqs).toHaveLength(3)
      expect(seqs.every((seq) => Number.isInteger(seq))).toBe(true)
      expect([...seqs].sort((a, b) => a - b)).toEqual(seqs)
      expect(new Set(seqs).size).toBe(3)
    })

    it('coalescing된 엔트리는 마지막 markDirty의 seq를 싣는다', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      tracker.markDirty('characters', 'char-2', { v: 1 })
      tracker.markDirty('characters', 'char-1', { v: 2 })

      const [c1, c2] = tracker.checkout()

      expect(c1!.seq).toBeGreaterThan(c2!.seq)
    })
  })

  describe('evict (per-key 삭제)', () => {
    it('해당 collection:id 항목만 registry에서 제거하고 다른 키는 남긴다', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      tracker.markDirty('characters', 'char-2', { v: 2 })

      tracker.evict('characters', 'char-1')

      expect(tracker.size).toBe(1)
      const checked = tracker.checkout()
      expect(checked).toHaveLength(1)
      expect(checked[0]).toEqual({
        collection: 'characters',
        id: 'char-2',
        snapshot: { v: 2 },
        seq: expect.any(Number) as number,
      })
    })

    it('존재하지 않는 키를 evict하면 no-op이다(throw 없음, size 불변)', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })

      expect(() => tracker.evict('characters', 'ghost')).not.toThrow()
      expect(() => tracker.evict('bankAccounts', 'char-1')).not.toThrow()
      expect(tracker.size).toBe(1)
    })

    it('evict한 키를 이후 markDirty하면 다시 pending에 들어간다', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      tracker.evict('characters', 'char-1')
      expect(tracker.size).toBe(0)

      tracker.markDirty('characters', 'char-1', { v: 2 })

      expect(tracker.size).toBe(1)
      expect(tracker.checkout()[0]).toEqual({
        collection: 'characters',
        id: 'char-1',
        snapshot: { v: 2 },
        seq: expect.any(Number) as number,
      })
    })
  })

  /**
   * checkout/ack/discard/peek 수명 계약.
   *
   * checkout은 registry를 비우면서 같은 엔트리를 inProgress로 이관해, 스냅샷이 mark 시점부터
   * write 종결(ack/discard)까지 tracker 안에 연속 존재하게 만든다. peek은 registry를 먼저 보고
   * 없을 때만 inProgress를 보므로, checkout 이후 재-mark된 최신 스냅샷이 항상 우선한다.
   *
   * ack과 discard는 같은 해제 규칙(참조 동일성)을 공유하므로 두 메서드를 같은 본문으로
   * 검증한다 — 한쪽만 고쳐도 다른 쪽이 통과하는 복제 케이스를 만들지 않기 위해서다.
   */
  describe('checkout/ack/discard/peek (수명 계약)', () => {
    const settleMethods = ['ack', 'discard'] as const

    it('checkout은 registry를 비우지만 peek은 이관된 동일 참조를 계속 반환한다', () => {
      const snapshot = { v: 1 }
      tracker.markDirty('characters', 'char-1', snapshot)

      const checked = tracker.checkout()

      expect(checked).toEqual([{ collection: 'characters', id: 'char-1', snapshot, seq: expect.any(Number) as number }])
      expect(tracker.size).toBe(0)
      expect(tracker.peek('characters', 'char-1')).toBe(checked[0])
    })

    /**
     * checkout 순서 = write 시도 순서.
     *
     * checkout은 Map 삽입 순서를 그대로 내보내며, 재-mark는 값만 갱신하고 최초 삽입 위치를
     * 보존한다. flush가 이 배열 순서대로 enqueue하므로 이 성질이 깨지면 `save/saveEngine.ts`
     * 헤더의 순서 계약과, study 핸들러의 characters→objects(툼스톤) 순서가 세션 종료의
     * characters 재-mark를 지나서도 살아남는 근거가 조용히 무너진다. 여기서 고정하지 않으면
     * 유일한 감시자가 실 소켓 e2e(가장 느리고 간접적인 층)가 된다.
     */
    it('checkout은 Map 삽입 순서를 보존한다(checkout 순서 = write 시도 순서)', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      tracker.markDirty('objects', 'obj-9', { _id: 'obj-9', deleted: true })
      // characters 재-mark — 최신 삽입이라고 뒤로 밀리면 안 된다.
      tracker.markDirty('characters', 'char-1', { v: 2 })

      const checked = tracker.checkout()

      expect(checked.map((e) => e.collection)).toEqual(['characters', 'objects'])
      expect(checked[0]?.snapshot).toEqual({ v: 2 })
    })

    it('checkout 후 같은 키를 재-mark하면 peek이 registry의 최신 값을 우선 반환한다', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      tracker.checkout()

      tracker.markDirty('characters', 'char-1', { v: 2 })

      expect(tracker.peek('characters', 'char-1')?.snapshot).toEqual({ v: 2 })
      expect(tracker.size).toBe(1)
      expect(tracker.inProgressSize).toBe(1)
    })

    it.each(settleMethods)('%s 후 peek이 undefined를 반환한다', (settle) => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      const [entry] = tracker.checkout()

      tracker[settle](entry!)

      expect(tracker.peek('characters', 'char-1')).toBeUndefined()
      expect(tracker.inProgressSize).toBe(0)
    })

    it.each(settleMethods)('%s은 같은 배치의 다른 키에 영향을 주지 않는다', (settle) => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      tracker.markDirty('characters', 'char-2', { v: 2 })
      const checked = tracker.checkout()

      tracker[settle](checked[0]!)

      expect(tracker.peek('characters', 'char-1')).toBeUndefined()
      expect(tracker.peek('characters', 'char-2')?.snapshot).toEqual({ v: 2 })
      expect(tracker.inProgressSize).toBe(1)
    })

    it('참조가 다른 엔트리로 ack·discard하면 no-op이다', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      const [entry] = tracker.checkout()
      // collection·id는 같고 참조만 다른 위조 엔트리 — 키가 아니라 참조가 해제 조건임을 고정한다.
      const impostor = { collection: 'characters', id: 'char-1', snapshot: { v: 1 }, seq: entry!.seq }

      tracker.ack(impostor)
      tracker.discard(impostor)

      expect(tracker.peek('characters', 'char-1')).toBe(entry)
      expect(tracker.inProgressSize).toBe(1)
    })

    it('inProgress에 없는 키를 ack·discard해도 throw하지 않는다', () => {
      const ghost = { collection: 'characters', id: 'ghost', snapshot: {}, seq: 0 }

      expect(() => tracker.ack(ghost)).not.toThrow()
      expect(() => tracker.discard(ghost)).not.toThrow()
      expect(tracker.inProgressSize).toBe(0)
    })

    /**
     * 스펙 §8.6 — 해제의 참조 동일성 조건이 지키는 것.
     *
     * 키 K가 S1으로 in-flight인 동안 K가 S2로 재-mark되고 두 번째 checkout이 S2를 이관하면,
     * 뒤늦게 도착한 S1의 종결 통지가 inProgress의 K를 지워선 안 된다. 지우면 아직 write되지 않은
     * S2가 tracker에서 사라져 hydrate가 과거 문서를 읽는 진행도 revert가 재발한다.
     */
    it.each(settleMethods)(
      '§8.6: 재-checkout으로 S2가 이관된 뒤 도착한 S1의 %s는 S2를 지우지 않는다',
      (settle) => {
        const s2 = { v: 2 }
        tracker.markDirty('characters', 'char-1', { v: 1 })
        const [entry1] = tracker.checkout()

        tracker.markDirty('characters', 'char-1', s2)
        const [entry2] = tracker.checkout()

        tracker[settle](entry1!)

        expect(tracker.peek('characters', 'char-1')).toBe(entry2)
        expect(tracker.peek('characters', 'char-1')?.snapshot).toBe(s2)
        expect(tracker.inProgressSize).toBe(1)
      },
    )

    it('evict는 registry와 inProgress 양쪽에서 키를 제거한다', () => {
      // (a) checkout으로 inProgress에만 있는 상태
      tracker.markDirty('characters', 'char-1', { v: 1 })
      tracker.checkout()
      tracker.evict('characters', 'char-1')
      expect(tracker.peek('characters', 'char-1')).toBeUndefined()
      expect(tracker.inProgressSize).toBe(0)

      // (b) inProgress와 registry 양쪽에 있는 상태
      tracker.markDirty('characters', 'char-2', { v: 1 })
      tracker.checkout()
      tracker.markDirty('characters', 'char-2', { v: 2 })
      expect(tracker.size).toBe(1)
      expect(tracker.inProgressSize).toBe(1)

      tracker.evict('characters', 'char-2')

      expect(tracker.peek('characters', 'char-2')).toBeUndefined()
      expect(tracker.size).toBe(0)
      expect(tracker.inProgressSize).toBe(0)
    })

    it('두 번 연속 checkout은 서로소 집합을 반환한다(재호출 시 빈 배열)', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })
      const first = tracker.checkout()

      const second = tracker.checkout()

      expect(first).toHaveLength(1)
      // registry가 비어 두 번째 checkout은 빈 배열이다 — 동시 flush가 겹쳐도 서로소인 근거.
      expect(second).toEqual([])
      expect(tracker.size).toBe(0)

      tracker.markDirty('characters', 'char-2', { v: 2 })
      const third = tracker.checkout()

      expect(third.map((e) => e.id)).toEqual(['char-2'])
      expect(first.map((e) => e.id)).toEqual(['char-1'])
    })

    it('peek은 mark되지 않은 키에 undefined를 반환한다', () => {
      expect(tracker.peek('characters', 'ghost')).toBeUndefined()
    })

    it('inProgressSize는 checkout·ack에 따라 in-flight 개수를 반영한다', () => {
      expect(tracker.inProgressSize).toBe(0)

      tracker.markDirty('characters', 'char-1', {})
      tracker.markDirty('characters', 'char-2', {})
      expect(tracker.inProgressSize).toBe(0)

      const checked = tracker.checkout()
      expect(tracker.inProgressSize).toBe(2)
      expect(tracker.size).toBe(0)

      tracker.ack(checked[0]!)
      expect(tracker.inProgressSize).toBe(1)

      tracker.discard(checked[1]!)
      expect(tracker.inProgressSize).toBe(0)
    })
  })

  /**
   * markDirtyRelocating — 같은 키가 registry에 대기 중이면 꼬리로 옮겨 다시 마킹한다.
   *
   * 학습 경로가 "캐릭터 먼저, 툼스톤 나중"으로 마킹할 때, 줍기로 먼저 들어온 같은 objects 키가
   * 최초 삽입 위치(캐릭터 앞)를 유지하면 write 시도 순서가 뒤집힌다. inProgress는 건드리지 않는다 —
   * evict처럼 inProgress까지 지우면 진행 중 write가 끝나기 전 peek이 그 스냅샷을 잃는다.
   */
  describe('markDirtyRelocating (꼬리 이동 마킹)', () => {
    it('registry에 있던 같은 키를 꼬리로 옮기고 값을 바꾼다', () => {
      tracker.markDirty('objects', 'obj-9', { v: 'doc' })
      tracker.markDirty('characters', 'char-1', { v: 1 })

      tracker.markDirtyRelocating('objects', 'obj-9', { _id: 'obj-9', deleted: true })

      const checked = tracker.checkout()
      expect(checked.map((e) => e.collection)).toEqual(['characters', 'objects'])
      expect(checked[1]?.snapshot).toEqual({ _id: 'obj-9', deleted: true })
    })

    it('registry에 없는 키는 markDirty처럼 꼬리에 추가한다', () => {
      tracker.markDirty('characters', 'char-1', { v: 1 })

      tracker.markDirtyRelocating('objects', 'obj-9', { deleted: true })

      expect(tracker.size).toBe(2)
      expect(tracker.checkout().map((e) => e.id)).toEqual(['char-1', 'obj-9'])
    })

    it('새 엔트리는 이전 엔트리보다 큰 seq를 받는다', () => {
      tracker.markDirty('objects', 'obj-9', { v: 'doc' })
      const before = tracker.peek('objects', 'obj-9')

      tracker.markDirtyRelocating('objects', 'obj-9', { deleted: true })

      const after = tracker.peek('objects', 'obj-9')
      expect(after?.seq).toBeGreaterThan(before?.seq ?? Infinity)
    })

    it('inProgress의 같은 키 엔트리는 그대로 두고 registry에만 새 엔트리를 쌓는다', () => {
      tracker.markDirty('objects', 'obj-9', { v: 'doc' })
      const [inFlight] = tracker.checkout()

      tracker.markDirtyRelocating('objects', 'obj-9', { deleted: true })

      expect(tracker.inProgressSize).toBe(1)
      expect(tracker.size).toBe(1)
      expect(tracker.peek('objects', 'obj-9')?.snapshot).toEqual({ deleted: true })
      // 진행 중 엔트리의 반납 토큰이 여전히 유효하다.
      tracker.ack(inFlight!)
      expect(tracker.inProgressSize).toBe(0)
    })
  })

  /**
   * peekCollection — collection 하나의 미영속 엔트리를 id당 1건씩 조회한다(재적재 겹치기용).
   * 우선순위는 단건 peek와 같다: registry가 inProgress보다 우선한다.
   */
  describe('peekCollection', () => {
    it('다른 collection 엔트리는 빼고 해당 collection만 돌려준다', () => {
      tracker.markDirty('objects', 'obj-1', { a: 1 })
      tracker.markDirty('characters', 'obj-1', { c: 1 })

      expect(tracker.peekCollection('objects').map((e) => e.snapshot)).toEqual([{ a: 1 }])
    })

    it('registry와 inProgress에 같은 id가 있으면 registry 엔트리 1건만 돌려준다', () => {
      tracker.markDirty('objects', 'obj-1', { v: 'old' })
      tracker.markDirty('objects', 'obj-2', { v: 'flight' })
      tracker.checkout()
      tracker.markDirty('objects', 'obj-1', { v: 'new' })

      const entries = tracker.peekCollection('objects')

      expect(entries).toHaveLength(2)
      expect(entries.find((e) => e.id === 'obj-1')?.snapshot).toEqual({ v: 'new' })
      expect(entries.find((e) => e.id === 'obj-2')?.snapshot).toEqual({ v: 'flight' })
    })

    it('엔트리가 없으면 빈 배열이고 tracker 상태를 바꾸지 않는다', () => {
      tracker.markDirty('characters', 'char-1', {})

      expect(tracker.peekCollection('objects')).toEqual([])
      expect(tracker.size).toBe(1)
      expect(tracker.inProgressSize).toBe(0)
    })
  })

  describe('checkout(isFenced) — fence 키 건너뛰기', () => {
    it('fence 키는 registry에 남고 seq가 바뀌지 않으며, 다른 키만 inProgress로 이관된다', () => {
      tracker.markDirty('characters', 'fenced', { v: 1 })
      tracker.markDirty('characters', 'other', { v: 2 })
      const before = tracker.peek('characters', 'fenced')
      const fencedKey = dirtyKey('characters', 'fenced')

      const checked = tracker.checkout((key) => key === fencedKey)

      expect(checked.map((e) => e.id)).toEqual(['other'])
      expect(tracker.size).toBe(1)
      expect(tracker.inProgressSize).toBe(1)
      const after = tracker.peek('characters', 'fenced')
      expect(after).toBe(before)
      expect(after?.seq).toBe(before?.seq)
    })

    it('isFenced는 dirtyKey 형식(collection:id)의 키를 받는다', () => {
      tracker.markDirty('characters', 'c1', {})
      tracker.markDirty('bankAccounts', 'b1', {})
      const seen: string[] = []

      tracker.checkout((key) => {
        seen.push(key)
        return false
      })

      expect(seen).toEqual(['characters:c1', 'bankAccounts:b1'])
    })

    it('건너뛴 키는 checkedOutSeq를 갱신하지 않고, 이관된 키는 그 엔트리의 seq로 기록한다', () => {
      tracker.markDirty('characters', 'a', { v: 1 })
      tracker.markDirty('characters', 'b', { v: 1 })
      tracker.checkout()
      const aFirst = tracker.checkedOutSeq('characters', 'a')
      const bFirst = tracker.checkedOutSeq('characters', 'b')
      expect(aFirst).toBeDefined()
      expect(bFirst).toBeDefined()

      tracker.markDirty('characters', 'a', { v: 2 })
      tracker.markDirty('characters', 'b', { v: 2 })
      const bEntry = tracker.peek('characters', 'b')
      tracker.checkout((key) => key === dirtyKey('characters', 'a'))

      expect(tracker.checkedOutSeq('characters', 'a')).toBe(aFirst)
      expect(tracker.checkedOutSeq('characters', 'b')).toBe(bEntry?.seq)
      expect(tracker.checkedOutSeq('characters', 'b')).toBeGreaterThan(bFirst ?? 0)
    })

    it('checkout된 적 없는 키의 checkedOutSeq는 undefined다', () => {
      tracker.markDirty('characters', 'never', {})
      expect(tracker.checkedOutSeq('characters', 'never')).toBeUndefined()
    })

    it('인자 없는 checkout은 registry 전체를 비운다(회귀)', () => {
      tracker.markDirty('characters', 'a', {})
      tracker.markDirty('characters', 'b', {})

      const checked = tracker.checkout()

      expect(checked).toHaveLength(2)
      expect(tracker.size).toBe(0)
      expect(tracker.inProgressSize).toBe(2)
    })

    it('fence 중 registry 엔트리의 seq는 checkedOutSeq보다 크다(floor 기준 성질)', () => {
      tracker.markDirty('characters', 'a', { v: 1 })
      tracker.checkout()
      tracker.markDirty('characters', 'a', { v: 2 })
      tracker.checkout(() => true)

      const pendingSeq = tracker.peek('characters', 'a')?.seq ?? 0
      expect(pendingSeq).toBeGreaterThan(tracker.checkedOutSeq('characters', 'a') ?? Infinity)
    })
  })

  describe('evictInProgress', () => {
    it('inProgress만 지우고 registry의 같은 키 엔트리는 보존한다', () => {
      tracker.markDirty('characters', 'a', { v: 'flight' })
      tracker.checkout()
      tracker.markDirty('characters', 'a', { v: 'held' })

      tracker.evictInProgress('characters', 'a')

      expect(tracker.inProgressSize).toBe(0)
      expect(tracker.size).toBe(1)
      expect(tracker.peek('characters', 'a')?.snapshot).toEqual({ v: 'held' })
    })

    it('registry에 엔트리가 없으면 peek이 undefined가 된다(읽기 측 불변식)', () => {
      tracker.markDirty('characters', 'a', { v: 'flight' })
      tracker.checkout()

      tracker.evictInProgress('characters', 'a')

      expect(tracker.peek('characters', 'a')).toBeUndefined()
    })

    it('없는 키는 no-op이다', () => {
      expect(() => tracker.evictInProgress('characters', 'none')).not.toThrow()
    })
  })
})
