import { expect, test, type Locator, type Page } from '@playwright/test'
import type { CharacterSummary, ServerEvent } from 'shared/protocol'

import { serveGame } from './fakeGameServer'
import { DESKTOP, expectFits, SCREENS, setScreen } from './screenFit'

// 캐릭터를 한 화면에서 골라 만드는 e2e — 키보드만으로 하는 일, 재연결, 실제 배치를 본다. 게임 소켓은 가짜 서버다.

const MIN_CHOICE_HEIGHT = 48

const GARAM: CharacterSummary = { characterId: 'c1', name: '가람', class: 4, race: 5, level: 72 }
const SELECTING: readonly ServerEvent[] = [
  { type: 'session:characterList', characters: [GARAM] },
  {
    type: 'session:prompt',
    promptId: 'session:select-character',
    kind: 'selectCharacter',
    options: [{ value: 'create', label: '새 캐릭터 생성' }],
  },
]
const TAKEN: ServerEvent = { type: 'session:nameRejected', reason: 'taken' }
const TAKEN_TEXT = '이미 있는 이름입니다. 영문 대소문자만 다른 이름도 쓸 수 없습니다.'
const REQUEST = {
  type: 'session:createCharacter',
  name: '한별',
  gender: 2,
  class: 4,
  race: 5,
  stats: [11, 10, 13, 10, 10],
  weapon: 2,
  alignment: 1,
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const nameInput = (page: Page) => page.getByRole('textbox', { name: '이름' })
const title = (page: Page) => page.getByRole('heading', { name: '새 캐릭터' })

async function openSelect(page: Page) {
  const game = await serveGame(page, SELECTING, ({ type }) => type.startsWith('session:'))
  await page.goto('/')
  await expect(button(page, '새 캐릭터 만들기')).toBeVisible()
  return game
}

/** 초점이 target에 갈 때까지 Tab을 누른다. */
async function tabTo(page: Page, target: Locator, key = 'Tab'): Promise<void> {
  for (let count = 0; count < 40; count += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press(key)
  }
  await expect(target).toBeFocused()
}

/** 라디오 묶음에 Tab으로 들어가 Space로 첫째를 고르고 방향키로 옮긴다. */
async function pickByKeyboard(page: Page, first: string, name: string): Promise<void> {
  await tabTo(page, radio(page, first))
  await page.keyboard.press('Space')
  for (let count = 0; count < 10; count += 1) {
    if (await radio(page, name).isChecked()) return
    await page.keyboard.press('ArrowRight')
  }
  await expect(radio(page, name)).toBeChecked()
}

/** chooseAll이 고르는 것. */
const CHOSEN = ['여자', '검사', '인간족', '검', '선함']

/** 글자를 눌러 고른다. 라디오는 칸 뒤에 숨어 있다. */
async function chooseAll(page: Page, name = '한별'): Promise<void> {
  await nameInput(page).fill(name)
  for (const choice of CHOSEN) {
    await page
      .locator('label')
      .filter({ has: radio(page, choice) })
      .click()
    await expect(radio(page, choice)).toBeChecked()
  }
}

test('키보드만으로 만들고, 도중에 끊겨도 거부된 이름을 고쳐 게임에 들어간다', async ({ page }) => {
  const { frames, send, close, opened } = await openSelect(page)

  await tabTo(page, button(page, '새 캐릭터 만들기'))
  await page.keyboard.press('Enter')
  await expect(title(page)).toBeFocused()

  await tabTo(page, nameInput(page))
  await page.keyboard.insertText('한별')
  await pickByKeyboard(page, '남자', '여자')
  await pickByKeyboard(page, '자객', '검사')
  await pickByKeyboard(page, '난장이족', '인간족')
  await tabTo(page, button(page, '힘 내리기'))
  await page.keyboard.press('Enter')
  await expect(page.getByText('남은 점수 1')).toBeVisible()
  await tabTo(page, button(page, '맷집 올리기'))
  await page.keyboard.press('Space')
  await expect(page.getByText('남은 점수 0')).toBeVisible()
  // 눌러서 꺼진 버튼에 초점이 남아 이어서 갈 수 있다.
  await expect(button(page, '맷집 올리기')).toHaveAttribute('aria-disabled', 'true')
  await expect(button(page, '맷집 올리기')).toBeFocused()
  await pickByKeyboard(page, '도', '검')
  await pickByKeyboard(page, '선함', '선함')
  await tabTo(page, button(page, '이 캐릭터로 시작'))
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect.poll(() => frames).toEqual([REQUEST])

  send(TAKEN)
  await expect(nameInput(page)).toBeFocused()
  await expect(nameInput(page)).toHaveAccessibleDescription(TAKEN_TEXT)

  const before = opened()
  await close()
  await expect(button(page, '이 캐릭터로 시작')).toHaveAttribute('aria-disabled', 'true')
  await tabTo(page, button(page, '재연결'), 'Shift+Tab')
  await page.keyboard.press('Enter')
  await expect.poll(opened).toBe(before + 1)
  await expect(button(page, '이 캐릭터로 시작')).not.toHaveAttribute('aria-disabled')

  await tabTo(page, nameInput(page))
  await expect(nameInput(page)).toHaveAccessibleDescription(TAKEN_TEXT)
  // Tab으로 들어가면 글이 모두 선택된다. macOS의 End는 선택을 풀지 않는다.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.insertText('이')
  await expect(page.getByText(TAKEN_TEXT)).toHaveCount(0)
  await page.keyboard.press('Enter')
  await tabTo(page, button(page, '이 캐릭터로 시작'))
  await page.keyboard.press('Enter')
  await expect.poll(() => frames).toEqual([REQUEST, { ...REQUEST, name: '한별이' }])

  send({ type: 'session:entered', characterId: 'c9' })
  await expect(page.getByRole('log', { name: '기록' })).toBeVisible()
})

test('고르다 끊겨도 고른 내용이 남아, 재연결한 뒤 이어서 만든다', async ({ page }) => {
  const { frames, opened } = await openSelect(page)
  await button(page, '새 캐릭터 만들기').click()
  await chooseAll(page)
  const before = opened()

  await button(page, '재연결').click()

  await expect.poll(opened).toBe(before + 1)
  await expect(title(page)).toBeVisible()
  await expect(nameInput(page)).toHaveValue('한별')
  for (const choice of CHOSEN) {
    await expect(radio(page, choice)).toBeChecked()
  }
  await expect(button(page, '이 캐릭터로 시작')).not.toHaveAttribute('aria-disabled')
  await button(page, '이 캐릭터로 시작').dblclick()
  await expect.poll(() => frames).toEqual([{ ...REQUEST, stats: [12, 10, 12, 10, 10] }])
})

test('서버가 끊은 동안에도 고를 수 있고 시작만 눌리지 않는다', async ({ page }) => {
  const { frames, close } = await openSelect(page)
  await button(page, '새 캐릭터 만들기').click()
  await chooseAll(page)

  await close()

  await expect(page.getByRole('status', { name: '연결 상태' })).toHaveAttribute(
    'data-status',
    'disconnected',
  )
  await page
    .locator('label')
    .filter({ has: radio(page, '도둑') })
    .click()
  await expect(radio(page, '도둑')).toBeChecked()
  await expect(button(page, '이 캐릭터로 시작')).toHaveAttribute('aria-disabled', 'true')
  await button(page, '이 캐릭터로 시작').click({ force: true })
  expect(frames).toEqual([])
})

test('새 캐릭터 만들기를 더블클릭해도 아무것도 골라지지 않는다', async ({ page }) => {
  await openSelect(page)

  await button(page, '새 캐릭터 만들기').dblclick()

  await expect(title(page)).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
})

test('돌아가기로 나갔다 와도 고른 내용이 남는다', async ({ page }) => {
  const { opened } = await openSelect(page)
  await button(page, '새 캐릭터 만들기').click()
  await chooseAll(page)

  await button(page, '돌아가기').click()
  await expect(button(page, '새 캐릭터 만들기')).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(nameInput(page)).toHaveValue('한별')
  await expect(radio(page, '선함')).toBeChecked()

  // 더블클릭의 둘째 click이 그 자리로 온 `재연결`을 누르지 않는다.
  const before = opened()
  await button(page, '돌아가기').dblclick()
  await expect(button(page, '새 캐릭터 만들기')).toBeVisible()
  expect(opened()).toBe(before)
})

for (const screen of SCREENS) {
  test(`${screen[0]}: 가로로 넘치지 않고 누를 만큼 크다`, async ({ page }) => {
    await setScreen(page, screen)
    const { send } = await openSelect(page)
    await button(page, '새 캐릭터 만들기').click()
    const expectScreenFits = async () => {
      await expectFits(page, screen, page.locator('button, input:not([type="radio"])'))
      for (const it of await page.locator('label:has(input[type="radio"])').all()) {
        expect((await it.boundingBox())?.height).toBeGreaterThanOrEqual(MIN_CHOICE_HEIGHT)
      }
    }
    await expect(title(page)).toBeVisible()
    await expectScreenFits()
    // 고른 내용은 넓으면 오른쪽, 좁으면 아래다.
    const choices = (await page.getByRole('group', { name: '성향' }).boundingBox())!
    const summary = (await page.getByRole('complementary', { name: '고른 내용' }).boundingBox())!
    if (screen[1] === DESKTOP) expect(summary.x).toBeGreaterThan(choices.x + choices.width)
    else expect(summary.y).toBeGreaterThan(choices.y + choices.height)

    await chooseAll(page, '가'.repeat(40))
    await expectScreenFits()

    await button(page, '이 캐릭터로 시작').click()
    send(TAKEN)
    await expect(page.getByText(TAKEN_TEXT)).toBeInViewport({ ratio: 1 })
    await expectScreenFits()
  })
}
