import { describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { createFakeFamilyStore, makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { toMemoView } from '../memo/memoService.js'
import type { StoredMemo } from '../memo/memoStore.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry, type LiveCharacter } from '../world/liveCharacterRegistry.js'
import { membershipOf } from './handlers/family.testutil.js'
import { settle } from './handlers/mail.testutil.js'
import { fakeMemoStore } from './handlers/memo.testutil.js'
import { withEntryWirings } from './liveWorldEntryWiring.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import type { SessionEndContext } from './sessionLifecyclePort.js'
import { arrivedNotice, departedNotice } from './worldNotice.js'

/**
 * 접속 처리의 조립(ws-plugin-split 스펙 §3.2) — 감싸개 넷이 모두 붙었는지와 새 배치·퇴장에서 이벤트가 나가는
 * 순서를 본다. 감싸개 하나하나의 규칙은 각자의 테스트가 본다.
 */

const WATCHER = 'watcher'
const NEWCOMER = 'newcomer'
const NEWS = ['공지 한 줄']
const MEMO: StoredMemo = {
  _id: 'memo-1',
  senderId: WATCHER,
  senderName: '파수꾼',
  sentAt: new Date(1_000),
  text: '안녕',
}

const live = (_id: string, name: string, over: Partial<Character> = {}): LiveCharacter => ({
  character: makeCharacter({ _id, name, ...over }),
  inventory: [],
})
const newcomer = () => live(NEWCOMER, '나그네', { class: 3 })

type Sent = { readonly to: string; readonly event: ServerEvent }

/** 지켜보는 사람 하나가 있는 묶음. `log`는 내부 배치·종료, 메모·편지 조회, 송신을 시간순으로 남긴다. */
function setup() {
  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register(live(WATCHER, '파수꾼'))
  const log: (string | Sent)[] = []
  const family = createFakeFamilyStore({
    families: [makeFamily()],
    memberships: [membershipOf(NEWCOMER)],
    news: { 1: NEWS },
  })
  const memoStore = fakeMemoStore()
  memoStore.listForRecipient.mockImplementation(() => {
    log.push('listMemos')
    return Promise.resolve([MEMO])
  })
  const mailStore = {
    hasLetters: vi.fn(() => {
      log.push('hasLetters')
      return Promise.resolve(true)
    }),
  }
  const logger = { error: vi.fn(), warn: vi.fn() }
  const wiring = {
    liveWorldBinding: {
      entry: {
        hydrate: vi.fn(),
        place: (entry: LiveCharacter) => {
          log.push('place')
          const existing = liveRegistry.get(entry.character._id)
          if (existing !== undefined) return existing
          liveRegistry.register(entry)
          return entry
        },
        release: vi.fn(),
      },
    },
    lifecyclePort: {
      onSessionEnd: (ctx: SessionEndContext) => {
        log.push('end')
        liveRegistry.remove(ctx.characterId)
      },
    },
    castDeps: {
      liveRegistry,
      markCharacterDirty: vi.fn(),
      logger,
      sendToCharacter: (to: string, event: ServerEvent) => {
        log.push({ to, event })
        return true
      },
    },
    familyStore: family.store,
    memoStore,
    mailStore,
  } as unknown as LiveWorldWiring
  const wrapped = withEntryWirings(wiring)
  return {
    wrapped,
    log,
    logger,
    memoStore,
    tracker: family.store.tracker,
    place: (entry: LiveCharacter) => wrapped.liveWorldBinding.entry.place(entry),
    familyOf: (id: string) => liveRegistry.get(id)?.character.family ?? null,
  }
}

const isFamilyEvent = (entry: string | Sent): entry is Sent =>
  typeof entry !== 'string' && entry.event.type === 'family:newsShown'

describe('withEntryWirings — 새 배치', () => {
  it('입장 공지 → 메모 → 편지 알림 순서로 나간다', async () => {
    const s = setup()
    const entry = newcomer()

    expect(s.place(entry)).toBe(entry)
    await settle()

    // 패거리 공지는 메모·편지와의 순서를 보장하지 않으므로 빼고 본다.
    expect(s.log.filter((logged) => !isFamilyEvent(logged))).toEqual([
      'place',
      { to: WATCHER, event: arrivedNotice(entry.character) },
      'listMemos',
      { to: NEWCOMER, event: { type: 'memo:delivered', memos: [toMemoView(MEMO)] } },
      'hasLetters',
      { to: NEWCOMER, event: { type: 'mail:waiting' } },
    ])
    expect(s.memoStore.deleteDelivered.mock.calls).toEqual([[NEWCOMER, ['memo-1']]])
    expect(s.logger.error).not.toHaveBeenCalled()
  })

  it('소속은 배치와 같은 동기 구간에서 미확인이 되고 정리가 끝나면 풀린다', async () => {
    const s = setup()

    s.place(newcomer())
    expect(s.tracker.isUnverified(NEWCOMER)).toBe(true)
    await settle()

    expect(s.tracker.isUnverified(NEWCOMER)).toBe(false)
    expect(s.familyOf(NEWCOMER)).toEqual({ id: 1 })
    expect(s.log.filter(isFamilyEvent).map(({ to }) => to)).toEqual([NEWCOMER])
  })

  it('이미 있던 캐릭터의 배치(rebind)는 아무것도 보내지 않는다', async () => {
    const s = setup()

    s.place(live(WATCHER, '파수꾼'))
    // 정리가 성공하면 표시가 지워지므로 기다리기 전에 본다.
    expect(s.tracker.isUnverified(WATCHER)).toBe(false)
    await settle()

    expect(s.log).toEqual(['place'])
  })
})

describe('withEntryWirings — 퇴장', () => {
  it('추종 저장소를 싣고, 추종 통지를 퇴장 공지보다 먼저 보낸다 // player.c:283-327', () => {
    const s = setup()
    s.place(newcomer())
    s.wrapped.followRegistry?.follow(WATCHER, NEWCOMER)
    expect(s.wrapped.followRegistry?.leaderOf(WATCHER)).toBe(NEWCOMER)
    const before = s.log.length

    s.wrapped.lifecyclePort.onSessionEnd({
      accountId: 'acct',
      characterId: NEWCOMER,
      reason: 'quit',
    })

    expect(s.log.slice(before)).toEqual([
      'end',
      {
        to: WATCHER,
        event: { type: 'group:notice', notice: { kind: 'leaderLeft', name: '나그네' } },
      },
      { to: WATCHER, event: departedNotice('나그네') },
    ])
    expect(s.wrapped.followRegistry?.leaderOf(WATCHER)).toBeUndefined()
  })
})
