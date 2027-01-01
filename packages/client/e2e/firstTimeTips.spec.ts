import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { FIRST_STEPS_DISMISSED } from '../src/components/firstStepsStorage'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { saveTextSize } from './screenFit'

// 처음 생긴 일의 안내 e2e — jsdom에는 레이아웃이 없어 단위 테스트가 볼 수 없는 가로 넘침과 색, 그리고 새로 고친 뒤를 본다.
// 게임 소켓을 가짜 서버로 바꿔 compose 스택과 dev 로그인이 없어도 된다.

// 설정은 안내를 모두 본 상태로 시작한다. 여기서는 처음 들어온 사람의 안내만 닫은 브라우저로 되돌린다.
test.use({
  storageState: {
    cookies: [],
    origins: [{ origin: 'http://localhost:5173', localStorage: [FIRST_STEPS_DISMISSED] }],
  },
})

const NARROW_PHONE = { width: 320, height: 640 }

const ENTER: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom()),
]
/** 다섯 가지 일이 차례로 생기고 말 한마디로 끝난다. */
const FIRST_TIMES: readonly ServerEvent[] = [
  {
    type: 'combat:attacked',
    targetInstanceId: 'm1',
    targetName: '생쥐',
    hit: true,
    damage: 5,
    critical: false,
    fumble: false,
    died: false,
    attacks: [],
    targetHealth: { cells: 8, tier: 'yellow' },
  },
  { type: 'chat:told', speakerName: '가람', text: '안녕하세요' },
  { type: 'mail:waiting' },
  { type: 'item:got', itemName: '단검' },
  statsEvent(makeStats({ level: 1, experience: 128 })),
  {
    type: 'chat:said',
    channel: 'say',
    speakerCharacterId: 'c2',
    speakerName: '가람',
    text: '마지막 말',
  },
]
const TIP_TEXTS = [
  "위험하면 '도망'을 치거나 '도망' 버튼을 누르세요",
  "'고마워요 대답'처럼 할 말 뒤에 '대답'을 쓰면 답장이 갑니다",
  "우체국에 가서 '편지받기'를 치면 읽을 수 있습니다",
  "가진 물건은 '소지품'으로 봅니다. 옷은 '입어', 무기는 '무장'을 물건 이름 뒤에 쓰세요",
  "경험치가 찼습니다. 직업에 맞는 수련장에서 '수련'을 치면 레벨이 오릅니다. 돈이 듭니다",
]

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const tips = (page: Page) =>
  gameLog(page)
    .getByRole('listitem')
    .filter({ has: page.getByText('도움', { exact: true }) })

async function enter(page: Page): Promise<void> {
  await serveGame(page, [...ENTER, ...FIRST_TIMES])
  await page.goto('/')
}

/** 화면, 로그, 안내 줄과 그 안의 것 가운데 가로로 넘친 것. 글꼴이 준비된 뒤에 잰다. */
const sidewaysOverflows = (page: Page) =>
  gameLog(page).evaluate(async (log) => {
    await document.fonts.ready
    const rows = [...log.querySelectorAll('li')].filter(
      (row) => row.firstElementChild?.textContent === '도움',
    )
    const right = log.getBoundingClientRect().right
    return [document.documentElement, log, ...rows.flatMap((row) => [row, ...row.children])]
      .filter(
        (el) =>
          (el.clientWidth > 0 && el.scrollWidth > el.clientWidth) ||
          (el !== document.documentElement && el.getBoundingClientRect().right > right),
      )
      .map((el) => el.tagName)
  })

test('폭 320px의 `더 크게`: 다섯 안내가 모두 보이고 가로로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize(NARROW_PHONE)
  await page.addInitScript(() => localStorage.setItem('muhan:textSize:v1', 'larger'))
  await enter(page)

  await expect(tips(page).locator('code')).toHaveText(TIP_TEXTS)
  await expect(page.locator('html')).toHaveAttribute('data-text-size', 'larger')
  expect(await sidewaysOverflows(page)).toEqual([])
  for (const tip of await tips(page).all()) {
    // 이 화면에서는 긴 안내가 로그의 칸보다 높아 한눈에 다 들어오지 않는다. 스크롤해 읽는다.
    await tip.scrollIntoViewIfNeeded()
    await expect(tip).toBeInViewport()
  }
})

test('새로 고친 뒤에는 같은 일이 생겨도 다시 나오지 않는다', async ({ page }) => {
  await enter(page)
  await expect(tips(page)).toHaveCount(TIP_TEXTS.length)

  await page.reload()

  // 마지막 이벤트까지 받은 뒤에 본다.
  await expect(gameLog(page)).toContainText('마지막 말')
  await expect(tips(page)).toHaveCount(0)
})

test('분류 이름과 문장은 정한 색으로 게임의 글과 가린다', async ({ page }) => {
  await enter(page)
  const tip = tips(page).first()
  const tokenColor = (token: string) =>
    page.evaluate((name) => {
      const probe = document.createElement('span')
      probe.style.color = `var(${name})`
      document.body.append(probe)
      const { color } = getComputedStyle(probe)
      probe.remove()
      return color
    }, token)

  await expect(tip.getByText('도움', { exact: true })).toHaveCSS(
    'color',
    await tokenColor('--color-text-heading'),
  )
  await expect(tip.locator('code')).toHaveCSS('color', await tokenColor('--color-text-notice'))
})

test.describe('터치 배치', () => {
  test.use({ hasTouch: true })

  const TOUCH_TIP_TEXTS = [
    "위험하면 '도망' 버튼을 누르세요",
    "'입력'을 누르고 '고마워요 대답'처럼 할 말 뒤에 '대답'을 쓰면 답장이 갑니다",
    "우체국에 가서 '입력'을 누르고 '편지받기'를 쓰면 읽을 수 있습니다",
    "가진 물건은 '메뉴'의 '소지품'에 있습니다. 물건 옆의 '입어'나 '무장'을 누르면 장비를 씁니다",
    "경험치가 찼습니다. 직업에 맞는 수련장에서 '수련' 버튼을 누르면 레벨이 오릅니다. 돈이 듭니다",
  ]

  test('폭 320px의 `더 크게`: 버튼으로 하는 법을 적고 가로로 넘치지 않는다', async ({ page }) => {
    await page.setViewportSize(NARROW_PHONE)
    await saveTextSize(page, 'larger')
    await enter(page)

    await expect(tips(page).locator('code')).toHaveText(TOUCH_TIP_TEXTS)
    await expect(page.locator('html')).toHaveAttribute('data-text-size', 'larger')
    expect(await sidewaysOverflows(page)).toEqual([])
  })
})
