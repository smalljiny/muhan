import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import {
  makeCreatures,
  makeEmptyRoom,
  makeRoom,
  roomEvent,
} from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { centerOf } from './regionMapScreen'
import { rectOf, saveTextSize } from './screenFit'
import { expectTouchable, pause } from './touchPress'

// 터치 화면의 `›` 표시와 `더 보기` e2e — 버튼의 크기와 줄의 높이는 jsdom이 모른다. `더 보기`를 이어 두드려도 그 자리에
// 온 `공격`이 나가지 않는지도 실제 자리로 본다. `주워`, 출구, `닫기`는 App.suggestionCues.test.tsx가 본다. 게임 소켓은
// 가짜 서버다.

const PHONE = { width: 390, height: 664 }

/** 이름 버튼은 셋까지라 나머지는 `더 보기`에 있다. */
const SHOWN = ['들쥐', '토끼', '여우']
const CROWDED = roomEvent(makeRoom({ creatures: makeCreatures([...SHOWN, '늑대', '곰']) }))
/** 이름 버튼이 없어 추천 줄에 명령만 있다. */
const EMPTY = roomEvent(makeEmptyRoom())

test.use({ hasTouch: true })

const buttonOf = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const moreButton = (page: Page) => buttonOf(page, '더 보기')

async function enter(page: Page, size: TextSize, room: ServerEvent) {
  await saveTextSize(page, size)
  const server = await serveGame(page, [
    { type: 'session:entered', characterId: 'c1' },
    room,
    statsEvent(makeStats()),
  ])
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await expect(buttonOf(page, '도망')).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return server
}

/**
 * spot에 있는 `더 보기`를 누르고, 열린 방 패널의 첫 `공격`을 그 자리로 옮겨 100ms마다 15번 두드린다. 누른 버튼의
 * 글을 차례대로 돌려준다. 러너가 느려도 누른 간격이 벌어지지 않게 페이지 안에서 한 번에 한다. detail이 1인 까닭은
 * pressTwice와 같다.
 *
 * 390px에서 `공격`은 가로로 `입력`과 같은 자리라 추천 줄과 겹치지 않는다. 패널이나 줄을 밀어도 `더 보기`의 자리에
 * 오지 않으므로 옮긴다.
 */
const openAndDrum = (page: Page, spot: Readonly<{ x: number; y: number }>) =>
  page.evaluate(async ({ x, y }) => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
    const press = () => {
      const target = document.elementFromPoint(x, y)
      const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
        clientX: x,
        clientY: y,
      })
      target?.dispatchEvent(click)
      return target?.closest('button')?.textContent
    }

    const opened = press()
    await wait(0)
    const attack = document.querySelector<HTMLElement>('#room-panel [data-instance-id="m0"] button')
    if (attack === null) throw new Error('방 패널에 공격이 없다')
    const { width, height } = attack.getBoundingClientRect()
    Object.assign(attack.style, {
      position: 'fixed',
      left: `${x - width / 2}px`,
      top: `${y - height / 2}px`,
      width: `${width}px`,
      height: `${height}px`,
    })

    const drummed: (string | undefined)[] = []
    for (let count = 0; count < 15; count += 1) {
      drummed.push(press())
      await wait(100)
    }
    return { opened, drummed }
  }, spot)

for (const [sizeName, size] of [
  ['보통', 'normal'],
  ['더 크게', 'larger'],
] as const) {
  test(`${sizeName}: 이름과 더 보기가 누를 만큼 크고, 줄의 높이는 명령만 있을 때와 같다`, async ({
    page,
  }) => {
    const { send } = await enter(page, size, EMPTY)
    const bar = page.getByRole('group', { name: '이어 쓸 말' })
    await expect(buttonOf(page, '봐')).toBeVisible()
    // 한 줄의 버튼은 높이가 늘 같아, 표시가 줄을 높이는지는 표시가 없는 줄과 견주어야 안다.
    await expect(bar.getByText('›')).toHaveCount(0)
    const plain = await rectOf(bar)

    send(CROWDED)
    await expect(bar.getByText('›')).toHaveCount(SHOWN.length + 1)
    expect((await rectOf(bar)).height).toBe(plain.height)
    for (const target of [...SHOWN.map((name) => buttonOf(page, name)), moreButton(page)]) {
      await target.scrollIntoViewIfNeeded()
      await expectTouchable(target)
    }
  })

  test(`${sizeName}: 더 보기를 이어 두드려도 그 자리에 온 공격이 나가지 않는다`, async ({
    page,
  }) => {
    const { frames } = await enter(page, size, CROWDED)
    const before = frames.length
    const more = moreButton(page)
    await more.scrollIntoViewIfNeeded()
    const spot = await centerOf(more)

    const { opened, drummed } = await openAndDrum(page, spot)
    expect(opened).toBe('더 보기›')
    expect(drummed).toEqual(Array.from({ length: 15 }, () => '공격'))
    await expect(page.locator('#room-panel')).toBeVisible()

    // `공격`이 막힌 것임을, 쉬었다가 같은 자리를 눌러 확인한다.
    await pause(page)
    expect(frames).toHaveLength(before)
    await page.touchscreen.tap(spot.x, spot.y)
    await expect
      .poll(() => frames.slice(before))
      .toEqual([{ type: 'combat:attack', instanceId: 'm0' }])
  })
}
