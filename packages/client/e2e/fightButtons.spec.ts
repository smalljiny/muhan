import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import { inventorySnapshotEvent, makeItemView } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { COMBAT_EVENT_SAMPLES } from '../src/test/serverEventSamples.combat.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { centerOf } from './regionMapScreen'
import { NARROW_PHONE, rectOf, saveTextSize } from './screenFit'
import { expectTouchable, FADE_PX, pause, pressTwice } from './touchPress'

// 터치 화면의 싸움 버튼과 `도망` e2e — 두 버튼이 스크롤 없이 함께 보이는지, 이어 두드린 손가락이 무엇에 떨어지는지는
// jsdom이 모른다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 664 }

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom()),
  statsEvent(makeStats()),
]
const FIGHT: ServerEvent = { type: 'combat:state', fighting: true, opponentIds: ['m1'] }
const PEACE: ServerEvent = { type: 'combat:state', fighting: false, opponentIds: [] }
/** 들쥐가 죽어 방에서 사라지고 싸움이 끝난다. */
const KILLED: readonly ServerEvent[] = [roomEvent(makeRoom({ creatures: [] })), PEACE]
const ATTACK_FRAME = { type: 'combat:attack', instanceId: 'm1' }
/** 기술을 쓰고 약을 마셔, 싸움 버튼이 셋이 된다. */
const USED: readonly ServerEvent[] = [
  inventorySnapshotEvent('entry', [
    makeItemView({ id: 'p1', name: '푸른 회복수', useVerb: 'drink' }),
  ]),
  {
    ...COMBAT_EVENT_SAMPLES['skill:meleeResult'],
    skill: 'kick',
    target: { kind: 'creature', instanceId: 'm1', name: '들쥐' },
    targetHealth: COMBAT_EVENT_SAMPLES['combat:attacked'].targetHealth,
  },
  { type: 'item:consumed', action: 'drink', itemName: '푸른 회복수' },
]
/** `봐`가 보내는 것. */
const LOOK_FRAME = { type: 'info:query', action: 'look', target: '' }

test.use({ hasTouch: true })

const buttonOf = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const fleeButton = (page: Page) => buttonOf(page, '도망')
const attackButton = (page: Page) => buttonOf(page, '들쥐 공격')

/** 싸움 상태를 모르는 채로 들어간다. onAttack은 `combat:attack`을 받는 즉시 보내는 이벤트다. */
async function enter(
  page: Page,
  {
    size = 'normal',
    viewport = PHONE,
    onAttack = [],
  }: { size?: TextSize; viewport?: typeof PHONE; onAttack?: readonly ServerEvent[] } = {},
) {
  await saveTextSize(page, size)
  const isAttack = ({ type }: { readonly type: string }) => type === 'combat:attack'
  const server: Awaited<ReturnType<typeof serveGame>> = await serveGame(page, ENTRY, (frame) => {
    if (isAttack(frame)) onAttack.forEach((event) => server.send(event))
    return true
  })
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(fleeButton(page)).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return server
}

/** 색이 `button:disabled`와 같은지. */
const looksDisabled = (button: Locator) =>
  button.evaluate((it) => {
    const sample = document.createElement('button')
    sample.disabled = true
    it.after(sample)
    const [shown, disabled] = [it, sample].map((each) => {
      const { color, backgroundColor, borderTopColor } = getComputedStyle(each)
      return [color, backgroundColor, borderTopColor].join()
    })
    sample.remove()
    return shown === disabled
  })

for (const [sizeName, size] of [
  ['보통', 'normal'],
  ['더 크게', 'larger'],
] as const) {
  test(`${sizeName}: 싸우는 동안 도망과 공격이 스크롤 없이 함께 보인다`, async ({ page }) => {
    const { send } = await enter(page, { size })
    send(FIGHT)
    const [flee, attack] = [fleeButton(page), attackButton(page)]
    // 아래의 expectTouchable은 버튼이 보이게 스크롤하므로, 그 전에 본다.
    for (const target of [flee, attack]) await expect(target).toBeInViewport({ ratio: 1 })
    const bar = page.getByRole('group', { name: '이어 쓸 말' })
    const [line, fled, attacked] = [await rectOf(bar), await rectOf(flee), await rectOf(attack)]
    expect(fled.x + fled.width).toBeLessThanOrEqual(attacked.x)
    expect(attacked.x + attacked.width).toBeLessThanOrEqual(line.x + line.width - FADE_PX)

    for (const target of [flee, attack]) await expectTouchable(target)
    expect(await bar.evaluate((it) => it.scrollLeft)).toBe(0)
  })

  test(`${sizeName}: 싸우지 않으면 도망이 같은 자리에서 흐려지고 눌러도 보내지 않는다`, async ({
    page,
  }) => {
    const { frames, send } = await enter(page, { size })
    const before = frames.length
    const flee = fleeButton(page)
    send(PEACE)
    await expect(flee).toHaveAttribute('aria-disabled', 'true')
    await expect.poll(() => looksDisabled(flee)).toBe(true)
    const off = await rectOf(flee)
    // tap()은 aria-disabled인 버튼이 풀리기를 기다리므로 자리를 누른다.
    const { x, y } = await centerOf(flee)
    await page.touchscreen.tap(x, y)
    await pause(page)
    expect(frames).toHaveLength(before)

    send(FIGHT)
    await expect(attackButton(page)).toBeVisible()
    await expect(flee).not.toHaveAttribute('aria-disabled')
    await expect.poll(() => looksDisabled(flee)).toBe(false)
    expect(await rectOf(flee)).toEqual(off)

    // 앞의 탭이 빗나간 것이 아니라 버려진 것임을, 같은 자리를 눌러 확인한다.
    await page.touchscreen.tap(x, y)
    await expect.poll(() => frames.slice(before)).toEqual([{ type: 'combat:flee' }])
  })
}

test('공격을 두 번 두드리면 두 번 나간다', async ({ page }) => {
  const { frames, send } = await enter(page)
  const before = frames.length
  send(FIGHT)
  await pressTwice(page, await centerOf(attackButton(page)))
  await expect.poll(() => frames.slice(before)).toEqual([ATTACK_FRAME, ATTACK_FRAME])
})

for (const viewport of [NARROW_PHONE, PHONE]) {
  test(`${String(viewport.width)}px: 마신 약의 마셔가 생겨도 도망과 공격이 그대로이고, 밀어서 누르면 한 번만 나간다`, async ({
    page,
  }) => {
    const { frames, send } = await enter(page, { viewport })
    send(FIGHT)
    const [flee, attack, drink] = [
      fleeButton(page),
      attackButton(page),
      buttonOf(page, '푸른 회복수 마셔'),
    ]
    const before = [await rectOf(flee), await rectOf(attack)]

    USED.forEach(send)
    await expect(buttonOf(page, '들쥐 차기')).toBeVisible()
    await expect(drink).toBeVisible()
    expect([await rectOf(flee), await rectOf(attack)]).toEqual(before)
    for (const target of [flee, attack]) await expect(target).toBeInViewport({ ratio: 1 })

    if (viewport === NARROW_PHONE) await expect(drink).not.toBeInViewport({ ratio: 1 })
    await drink.scrollIntoViewIfNeeded()
    await expectTouchable(drink)

    await pause(page)
    const sent = frames.length
    await pressTwice(page, await centerOf(drink))
    await expect.poll(() => frames.slice(sent)).toEqual([{ type: 'item:drink', objectId: 'p1' }])
    // 늦게 나가는 둘째 프레임이 없는지 본다.
    await pause(page)
    expect(frames).toHaveLength(sent + 1)
  })
}

/**
 * 같은 자리에 온 것을 100ms마다 15번 누르고, 누른 버튼의 이름을 차례대로 돌려준다. 러너가 느려도 누른 간격이 벌어지지
 * 않게 페이지 안에서 한 번에 두드린다. detail이 1인 까닭은 pressTwice와 같다.
 */
const drum = (page: Page, spot: Readonly<{ x: number; y: number }>) =>
  page.evaluate(async ({ x, y }) => {
    const pressed: (string | undefined)[] = []
    for (let press = 0; press < 15; press += 1) {
      const target = document.elementFromPoint(x, y)
      pressed.push(target?.closest('button')?.textContent)
      const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
        clientX: x,
        clientY: y,
      })
      target?.dispatchEvent(click)
      await new Promise((done) => setTimeout(done, 100))
    }
    return pressed
  }, spot)

test('상대가 죽은 뒤 같은 자리를 이어 두드려도 그 자리에 온 봐가 나가지 않는다', async ({
  page,
}) => {
  const { frames, send } = await enter(page, { onAttack: KILLED })
  const before = frames.length
  // 싸움 버튼이 없을 때 `봐`가 있는 자리 가운데 `공격`과 겹치는 곳을 두드린다. `공격`의 가운데는 버튼 사이의 틈일 수 있다.
  const look = await rectOf(buttonOf(page, '봐'))
  send(FIGHT)
  const attack = await rectOf(attackButton(page))
  const left = Math.max(look.x, attack.x)
  const right = Math.min(look.x + look.width, attack.x + attack.width)
  expect(right).toBeGreaterThan(left)
  const spot = { x: (left + right) / 2, y: attack.y + attack.height / 2 }

  const pressed = await drum(page, spot)
  expect(pressed[0]).toBe('들쥐 공격')
  // 상대가 죽은 것을 알기 전에 `공격`을 몇 번 더 누를 수 있다. 나머지는 모두 `봐`다.
  const attacks = pressed.filter((name) => name === '들쥐 공격')
  expect(pressed.slice(attacks.length)).toEqual(
    Array.from({ length: 15 - attacks.length }, () => '봐'),
  )
  expect(pressed.at(-1)).toBe('봐')
  await expect(page.getByRole('button', { name: / 공격$/ })).toHaveCount(0)
  const sent = attacks.map(() => ATTACK_FRAME)
  await expect.poll(() => frames.slice(before)).toEqual(sent)

  // `봐`가 막힌 것임을, 쉬었다가 같은 자리를 눌러 확인한다.
  await pause(page)
  await page.touchscreen.tap(spot.x, spot.y)
  await expect.poll(() => frames.slice(before)).toEqual([...sent, LOOK_FRAME])
})
