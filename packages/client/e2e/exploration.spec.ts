import { expect, test, type Page } from '@playwright/test'

import { knownRegionsOf, loadWorld, walkOf } from './explorationWorld'
import { inspectFrames } from './leakCheck'
import { mapFrame, roomTile } from './regionMapScreen'
import { enterAsSeedCharacter, loginWithDevCookie } from './session'
import { COMPOSE_TIMEOUT_MS, READY_TIMEOUT_MS, resetStack } from './stackReset'

// 탐험 기록과 지도의 전체 흐름 e2e(region-map-exploration) — 실제 서버에서 처음부터 보이는 지역 밖으로 걸어 나가고,
// 다시 접속하고, 지도를 연다. 그동안 받은 모든 프레임에 안 가 본 곳이 없는지 검사한다(leakCheck.ts).
//
// 사전 조건은 attack.spec.ts와 같다 — 호스트 docker CLI, compose 스택을 재생성(stackReset.ts). 기록이 시드 캐릭터에
// 저장되므로 끝난 뒤에도 되돌린다. 단언은 web-first assertion(자동 재시도)으로 기다린다.

const STEP_TIMEOUT = 10_000
/** 로그인 두 번, 이동 여덟 번, 지도 여덟 장을 한 테스트에서 한다. */
const FLOW_TIMEOUT = 90_000
const STACK_RESET_TIMEOUT = COMPOSE_TIMEOUT_MS + READY_TIMEOUT_MS + 30_000

/**
 * 시작 방(1) → 광장(1001) → 마을 거리(49, 61, 62, 67) → 놀이동산 길(2701) → 입장권 판매소(2703) → 놀이동산 길.
 *
 * - 밖의 방을 둘 들어간다. 처음부터 보이는 방과 이어진 2701에서는 돌아가는 쪽이 늘 이름이라, 그 안쪽의 2703까지 가야
 *   `?`가 이름으로 바뀌는 것을 본다.
 * - 비밀 출구가 있는 광장과, 안 가 본 다른 지역으로 가는 출구가 있는 방(49, 61, 67)을 지난다.
 *   지나는 방의 감춰진 출구는 모두 비밀 출구다. 투명과 불가시 출구를 가리는 것은 서버의 단위 테스트가 본다.
 * - 문, 열쇠, 시각, 레벨에 막히지 않고 덤비는 몬스터와 무작위 몬스터가 없다. walkOf가 월드 데이터로 확인한다.
 */
const START_ROOM = 1
const OUT = ['밑', '나가는길', '북', '동', '북', '북'] as const
const [FORWARD, BACK] = ['북', '남'] as const
const ROAD = { id: 2701, name: '놀이동산 길' }
const BOOTH = { id: 2703, name: '입장권 판매소' }
const REGION_NAME = '만남의 광장 입구'

test.beforeAll(async () => {
  test.setTimeout(STACK_RESET_TIMEOUT)
  await resetStack()
})

test.afterAll(async () => {
  test.setTimeout(STACK_RESET_TIMEOUT)
  await resetStack()
})

/** 게임 소켓이 받는 글을 소켓마다 처음부터 차례로 모은다. 앱을 열기 전에 부른다. */
function collectFrames(page: Page, sockets: string[][]): void {
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/game') return
    const frames: string[] = []
    sockets.push(frames)
    socket.on('framereceived', ({ payload }) => {
      frames.push(String(payload))
    })
  })
}

const roomPanel = (page: Page) => page.locator('section[aria-label="방"]')
const exitButton = (page: Page, name: string) =>
  roomPanel(page)
    .getByRole('list', { name: '출구' })
    .getByRole('button', { name: new RegExp(`^${name},`) })

async function expectRoom(page: Page, roomId: number): Promise<void> {
  await expect(roomPanel(page)).toHaveAttribute('data-room-id', String(roomId), {
    timeout: STEP_TIMEOUT,
  })
}

test('걸어서 밝힌 방이 다시 접속해도 남고 지도에 나오며, 안 가 본 곳은 오지 않는다', async ({
  page,
  browser,
}) => {
  test.setTimeout(FLOW_TIMEOUT)
  const world = loadWorld()
  const walk = walkOf(world, START_ROOM, [...OUT, FORWARD, BACK])
  const sockets: string[][] = []

  await test.step('들어가서 처음부터 보이는 지역 밖으로 걷는다', async () => {
    collectFrames(page, sockets)
    await loginWithDevCookie(page)
    await enterAsSeedCharacter(page)
    await expectRoom(page, START_ROOM)
    for (const [index, exit] of OUT.entries()) {
      await exitButton(page, exit).click()
      await expectRoom(page, walk[index + 1] ?? NaN)
    }
    await expectRoom(page, ROAD.id)
  })

  await test.step('새 방에 들어갔다 오면 지나온 방향이 `?`에서 이름으로 바뀐다', async () => {
    await expect(exitButton(page, FORWARD)).toHaveAccessibleName(`${FORWARD}, 안 가 본 곳`)
    await exitButton(page, FORWARD).click()
    await expectRoom(page, BOOTH.id)
    await expect(exitButton(page, BACK)).toHaveAccessibleName(`${BACK}, ${ROAD.name}`)
    await exitButton(page, BACK).click()
    await expectRoom(page, ROAD.id)
    await expect(exitButton(page, FORWARD)).toHaveAccessibleName(`${FORWARD}, ${BOOTH.name}`)
  })

  const beforeReconnect = sockets.length
  await page.close()
  // 새 브라우저 창이라 쿠키도 없다. 로그인부터 다시 한다.
  const context = await browser.newContext()
  const again = await context.newPage()

  await test.step('다시 로그인해도 이름이 남는다', async () => {
    collectFrames(again, sockets)
    await loginWithDevCookie(again)
    await enterAsSeedCharacter(again)
    await expectRoom(again, ROAD.id)
    await expect(exitButton(again, FORWARD)).toHaveAccessibleName(`${FORWARD}, ${BOOTH.name}`)
    // 화면을 다시 청해도 정답과 같은지 검사에 넣는다.
    await again.getByRole('textbox', { name: '명령' }).fill('봐')
    await again.getByRole('textbox', { name: '명령' }).press('Enter')
    await expect(
      again.getByRole('log', { name: '기록' }).locator('li[data-event-type="info:result"]'),
    ).toContainText(ROAD.name, { timeout: STEP_TIMEOUT })
  })

  await test.step('`지도`에 가 본 두 방이 있고, 아는 지역을 모두 열 수 있다', async () => {
    await roomPanel(again).getByRole('button', { name: '지도', exact: true }).click()
    const title = mapFrame(again).getByRole('heading', { level: 2 })
    await expect(title).toHaveText(REGION_NAME, { timeout: STEP_TIMEOUT })
    await expect(roomTile(again, ROAD.id)).toHaveAttribute('data-here', '')
    await expect(roomTile(again, BOOTH.id)).toHaveText(BOOTH.name)
    await expect(roomTile(again, BOOTH.id)).not.toHaveAttribute('data-here')

    const picker = mapFrame(again).getByRole('combobox', { name: '지역 선택' })
    const names = await picker.getByRole('option').allTextContents()
    expect(names).toContain(REGION_NAME)
    for (const name of names.filter((it) => it !== REGION_NAME)) {
      await picker.selectOption({ label: name })
      await expect(title).toHaveText(name, { timeout: STEP_TIMEOUT })
    }
  })
  await context.close()

  await test.step('받은 모든 프레임에 안 가 본 곳이 없다', () => {
    const { violations, counts } = inspectFrames(sockets.flat(), world, walk)
    test.info().annotations.push({
      type: '누출 검사',
      description: JSON.stringify({ sockets: sockets.map((it) => it.length), ...counts }),
    })
    expect(violations).toEqual([])
    // 두 접속에서 모두 방 화면을 받았고, 아는 곳과 모르는 곳이 모두 있었다.
    const hasRoom = (part: readonly string[][]) =>
      part.flat().some((it) => it.includes('"world:room"'))
    expect([
      hasRoom(sockets.slice(0, beforeReconnect)),
      hasRoom(sockets.slice(beforeReconnect)),
    ]).toEqual([true, true])
    expect(counts.unknownPlaces).toBeGreaterThan(0)
    expect(counts.places).toBeGreaterThan(counts.unknownPlaces)
    // 아는 지역을 하나도 빠뜨리지 않고 열었다.
    const known = new Set([...world.startingRooms, ...walk])
    expect(counts.maps).toBe(knownRegionsOf(world, known).length)
  })
})
