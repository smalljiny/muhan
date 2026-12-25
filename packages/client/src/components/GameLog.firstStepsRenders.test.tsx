import { render } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { expect, it, vi } from 'vitest'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import { GameLog, type GameLogProps } from './GameLog'
import { useUnseenTells } from './useUnseenTells'

// 닫은 안내가 로그를 한 번 더 그리게 하지 않는지 본다. 그리는 중의 setState는 커밋하기 전에 다시 그려 React Profiler에
// 드러나지 않는다. 그래서 GameLog가 그릴 때마다 한 번 부르는 훅을 센다.
vi.mock('./useUnseenTells', async (importOriginal) => {
  const original = await importOriginal<typeof import('./useUnseenTells')>()
  return { ...original, useUnseenTells: vi.fn(original.useUnseenTells) }
})

/** 빈 로그에 이 기록이 왔을 때 로그를 그린 횟수. */
function rendersOn(event: ServerEvent, firstSteps: GameLogProps['firstSteps']): number {
  const { rerender, unmount } = render(<GameLog events={[]} firstSteps={firstSteps} />)
  vi.mocked(useUnseenTells).mockClear()
  rerender(<GameLog events={[{ seq: 0, event }]} firstSteps={firstSteps} />)
  const count = vi.mocked(useUnseenTells).mock.calls.length
  unmount()
  return count
}

it.each([
  ['안내를 닫았으면', { dismissed: true, dismiss: () => undefined }],
  ['안내를 받지 않았으면', undefined],
])('%s 첫 방이 와도 다른 기록이 온 때보다 더 그리지 않는다', (_name, firstSteps) => {
  const usual = rendersOn(SERVER_EVENT_SAMPLES['mail:waiting'], firstSteps)

  expect(usual).toBeGreaterThan(0)
  expect(rendersOn(roomEvent(makeRoom()), firstSteps)).toBe(usual)
})

it('안내가 보이면 첫 방이 온 때 자리를 정하느라 한 번 더 그린다', () => {
  // 위의 시험이 더 그리는 것을 셀 수 있는지 본다.
  const firstSteps = { dismissed: false, dismiss: () => undefined }

  const usual = rendersOn(SERVER_EVENT_SAMPLES['mail:waiting'], firstSteps)

  expect(rendersOn(roomEvent(makeRoom()), firstSteps)).toBeGreaterThan(usual)
})
