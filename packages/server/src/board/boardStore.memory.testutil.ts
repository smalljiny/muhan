import { vi, type Mock } from 'vitest'
import type { BoardStore, StoredBoardPost } from './boardStore.js'

/**
 * 메모리 `BoardStore`(test-only) — 게시판 핸들러 테스트가 쓴다(room-bulletin-boards 계획 T5.1).
 *
 * 번호는 `seq + 1`(첫 번호 2), 조회수는 갱신 전, 삭제는 갱신 뒤 문서를 돌려준다. 메서드마다 `vi.fn`이고
 * `hold(method)`로 다음 호출부터 정착을 붙잡고(돌려받은 함수를 부르면 놓는다), `failFrom(method)`로 reject시킨다.
 */

export type BoardStoreMethod = keyof BoardStore
export type BoardStoreMocks = { readonly [K in BoardStoreMethod]: Mock<BoardStore[K]> }

export interface MemoryBoardStore {
  readonly store: BoardStoreMocks
  readonly postsOf: (board: number) => readonly StoredBoardPost[]
  readonly hold: (method: BoardStoreMethod) => () => void
  readonly failFrom: (method: BoardStoreMethod) => void
}

function memoryImpl(initial: readonly StoredBoardPost[]) {
  let posts = [...initial]
  const counters = new Map<number, number>()
  const find = (board: number, number: number) =>
    posts.find((p) => p.board === board && p.number === number) ?? null
  const update = (board: number, number: number, readnum: (n: number) => number) => {
    const found = find(board, number)
    if (found === null) return null
    const next = { ...found, readnum: readnum(found.readnum) }
    posts = posts.map((p) => (p === found ? next : p))
    return next
  }
  const impl: BoardStore = {
    allocateNumber: (board) => {
      const seq = (counters.get(board) ?? 0) + 1
      counters.set(board, seq)
      return Promise.resolve(seq + 1)
    },
    insertPost: (post) => {
      const _id = `${post.board}:${post.number}`
      posts.push({ _id, ...post, lineCount: post.lines.length, readnum: 0 })
      return Promise.resolve()
    },
    listPosts: (board, query) => {
      const shown = posts.filter(
        (p) => p.board === board && (query.includeDeleted || p.readnum >= 0),
      )
      return Promise.resolve(shown.sort((a, b) => b.number - a.number).slice(0, query.limit))
    },
    findPost: (board, number) => Promise.resolve(find(board, number)),
    readAndCount: (board, number, query) => {
      const found = find(board, number)
      if (found === null || (!query.includeDeleted && found.readnum < 0)) {
        return Promise.resolve(null)
      }
      update(board, number, (n) => (n < 0 ? n - 1 : n + 1))
      return Promise.resolve(found)
    },
    deletePost: (board, number) => {
      const found = find(board, number)
      if (found === null || found.readnum < 0) return Promise.resolve(null)
      return Promise.resolve(update(board, number, (n) => (n === 0 ? -1 : -n)))
    },
  }
  return { impl, postsOf: (board: number) => posts.filter((p) => p.board === board) }
}

export function createMemoryBoardStore(initial: readonly StoredBoardPost[] = []): MemoryBoardStore {
  const { impl, postsOf } = memoryImpl(initial)
  const gates = new Map<BoardStoreMethod, Promise<void>>()
  const failing = new Set<BoardStoreMethod>()
  const hold = (method: BoardStoreMethod): (() => void) => {
    let release = (): void => undefined
    gates.set(method, new Promise<void>((resolve) => (release = resolve)))
    return () => {
      gates.delete(method)
      release()
    }
  }
  const methods = Object.keys(impl) as BoardStoreMethod[]
  const store = Object.fromEntries(
    methods.map((method) => [
      method,
      vi.fn(async (...args: unknown[]) => {
        await gates.get(method)
        if (failing.has(method)) throw new Error(`${method} 실패`)
        return (impl[method] as (...a: unknown[]) => Promise<unknown>)(...args)
      }),
    ]),
  ) as unknown as BoardStoreMocks
  return {
    store,
    postsOf,
    hold,
    failFrom: (method) => {
      failing.add(method)
    },
  }
}
