import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { setupMail } from './handlers/mail.testutil.js'

/**
 * 라이브 월드 묶음의 우편 저장소(post-office-mail D8) — boot가 넘긴 인스턴스를 wiring 출력에 참조 그대로
 * 싣고, 미지정이면 없다(우편 명령 미등록).
 */

function bundleOf() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  return makeBundle(world, makeCharacter('char-1', 7)).bundle
}

describe('createLiveWorldWiring — mailStore', () => {
  it('묶음의 우편 저장소를 참조 그대로 싣는다', () => {
    const store = setupMail().store

    const wiring = createLiveWorldWiring({ ...bundleOf(), mailStore: store })

    expect(wiring.mailStore).toBe(store)
  })

  it('미지정이면 undefined다', () => {
    expect(createLiveWorldWiring(bundleOf()).mailStore).toBeUndefined()
  })
})
