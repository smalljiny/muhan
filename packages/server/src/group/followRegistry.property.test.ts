import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { createFollowRegistry, type FollowRegistry } from './followRegistry.js'

/** 추종 저장소 불변식(follow-group-commands 스펙 §3.12) — 임의 연산 열 뒤에도 두 방향이 어긋나지 않는다. */

const IDS = ['a', 'b', 'c', 'd', 'e'] as const

type Op =
  | { readonly kind: 'follow'; readonly follower: string; readonly leader: string }
  | { readonly kind: 'unfollow' | 'release'; readonly id: string }

const idArb = fc.constantFrom(...IDS)
// 자기 추종은 저장소가 던지므로 생성기에서 뺀다.
const followArb: fc.Arbitrary<Op> = fc
  .tuple(idArb, idArb)
  .filter(([follower, leader]) => follower !== leader)
  .map(([follower, leader]) => ({ kind: 'follow', follower, leader }))
const dropArb: fc.Arbitrary<Op> = fc.record({
  kind: fc.constantFrom('unfollow' as const, 'release' as const),
  id: idArb,
})
const opsArb = fc.array(fc.oneof({ weight: 3, arbitrary: followArb }, dropArb), { maxLength: 40 })

function apply(registry: FollowRegistry, op: Op): void {
  if (op.kind === 'follow') registry.follow(op.follower, op.leader)
  else registry[op.kind](op.id)
}

function run(ops: readonly Op[]): FollowRegistry {
  const registry = createFollowRegistry()
  for (const op of ops) apply(registry, op)
  return registry
}

/** 관계를 [따르는 사람, 대장] 시간순 배열 하나로만 갖는 단순 모델. 뒤에 있을수록 최근이다. */
function modelPairs(ops: readonly Op[]): ReadonlyArray<readonly [string, string]> {
  return ops.reduce<ReadonlyArray<readonly [string, string]>>((pairs, op) => {
    if (op.kind === 'follow') {
      return [...pairs.filter(([f]) => f !== op.follower), [op.follower, op.leader]]
    }
    return pairs.filter(([f, l]) => f !== op.id && (op.kind === 'unfollow' || l !== op.id))
  }, [])
}

/** 비교용 사본 — 저장소가 내부 배열을 그대로 돌려줘도 함께 바뀌지 않게 펼쳐 담는다. */
function snapshot(registry: FollowRegistry) {
  return IDS.map((id) => ({
    leader: registry.leaderOf(id),
    followers: [...registry.followersOf(id)],
  }))
}

describe('followRegistry 불변식', () => {
  it('leaderOf(f) === l 이면 그리고 그때만 followersOf(l)에 f가 정확히 한 번 있다', () => {
    fc.assert(
      fc.property(opsArb, (ops) => {
        const registry = run(ops)
        for (const f of IDS) {
          for (const l of IDS) {
            const count = registry.followersOf(l).filter((id) => id === f).length
            expect(count).toBe(registry.leaderOf(f) === l ? 1 : 0)
          }
        }
      }),
    )
  })

  it('자기 자신을 따르는 사람이 없다', () => {
    fc.assert(
      fc.property(opsArb, (ops) => {
        const registry = run(ops)
        for (const id of IDS) {
          expect(registry.leaderOf(id)).not.toBe(id)
          expect(registry.followersOf(id)).not.toContain(id)
        }
      }),
    )
  })

  it('followersOf는 마지막 follow 시각의 역순이다', () => {
    fc.assert(
      fc.property(opsArb, (ops) => {
        const registry = run(ops)
        const newestFirst = [...modelPairs(ops)].reverse()
        for (const leader of IDS) {
          const expected = newestFirst.filter(([, l]) => l === leader).map(([f]) => f)
          expect(registry.followersOf(leader)).toEqual(expected)
        }
      }),
    )
  })

  it('groupOf는 대장(없으면 나)의 목록이고 비면 undefined다', () => {
    fc.assert(
      fc.property(opsArb, (ops) => {
        const registry = run(ops)
        for (const id of IDS) {
          const leaderId = registry.leaderOf(id) ?? id
          const memberIds = registry.followersOf(leaderId)
          const expected = memberIds.length === 0 ? undefined : { leaderId, memberIds }
          expect(registry.groupOf(id)).toEqual(expected)
        }
      }),
    )
  })

  it('release(x) 뒤 x는 어느 쪽에도 없고 반환값은 직전 관계다', () => {
    fc.assert(
      fc.property(opsArb, idArb, (ops, id) => {
        const registry = run(ops)
        const before = { leaderId: registry.leaderOf(id), followerIds: registry.followersOf(id) }
        expect(registry.release(id)).toEqual(before)
        expect(registry.leaderOf(id)).toBeUndefined()
        expect(registry.followersOf(id)).toEqual([])
        for (const other of IDS) {
          expect(registry.leaderOf(other)).not.toBe(id)
          expect(registry.followersOf(other)).not.toContain(id)
        }
      }),
    )
  })

  it('반환 배열을 바꿔도 저장소가 바뀌지 않는다', () => {
    fc.assert(
      fc.property(opsArb, (ops) => {
        const registry = run(ops)
        const before = snapshot(registry)
        for (const id of IDS) {
          ;(registry.followersOf(id) as string[]).push('침입')
          ;(registry.groupOf(id)?.memberIds as string[] | undefined)?.reverse().pop()
        }
        expect(snapshot(registry)).toEqual(before)
      }),
    )
  })
})
