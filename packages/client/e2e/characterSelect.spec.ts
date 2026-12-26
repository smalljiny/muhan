import { expect, test, type Page } from '@playwright/test'
import type { CharacterSummary, ServerEvent } from 'shared/protocol'

import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { selectOnlyCharacter } from './session'

// 캐릭터를 고르고 지우는 화면 e2e — 키보드만으로 하는 일과 실제 배치를 본다. 게임 소켓은 가짜 서버다.

const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 360, height: 800 }
const NARROW_PHONE = { width: 320, height: 640 }
const MIN_TOUCH_HEIGHT = 44
const MIN_ROW_HEIGHT = 76

const GARAM: CharacterSummary = { characterId: 'c1', name: '가람', class: 4, race: 5, level: 72 }
const NARAE: CharacterSummary = { characterId: 'c2', name: '나래', class: 8, race: 6, level: 3 }
/** 띄어쓰기가 없어 한 칸에 들지 않는 이름. */
const LONG: CharacterSummary = { ...GARAM, characterId: 'c3', name: '가'.repeat(40), level: 127 }
const FIVE = [GARAM, NARAE, LONG, { ...GARAM, characterId: 'c4' }, { ...NARAE, characterId: 'c5' }]

const listOf = (characters: CharacterSummary[]): ServerEvent => ({
  type: 'session:characterList',
  characters,
})
const PROMPT: ServerEvent = {
  type: 'session:prompt',
  promptId: 'session:select-character',
  kind: 'selectCharacter',
  options: [
    { value: 'create', label: '새 캐릭터 생성' },
    { value: 'delete', label: '캐릭터 삭제' },
  ],
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const enterButton = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`^${name} Lv`) })
const title = (page: Page) => page.getByRole('heading', { name: '누구로 들어가시겠습니까?' })
const confirmInput = (page: Page) => page.getByRole('textbox')

async function openSelect(page: Page, characters: CharacterSummary[]) {
  const game = await serveGame(page, [listOf(characters), PROMPT], ({ type }) =>
    type.startsWith('session:'),
  )
  await page.goto('/')
  await expect(title(page)).toBeVisible()
  return game
}

test('키보드만으로 지우고 다른 캐릭터로 들어간다', async ({ page }) => {
  const { frames, send } = await openSelect(page, [GARAM, NARAE])

  await enterButton(page, '가람').focus()
  await page.keyboard.press('Tab')
  await expect(button(page, '가람 삭제')).toBeFocused()

  // 열었다가 그만두면 누른 버튼으로 돌아온다.
  await page.keyboard.press('Enter')
  await expect(confirmInput(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button(page, '가람 삭제')).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(button(page, '삭제')).toBeDisabled()
  await page.keyboard.insertText('찐짜로')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(button(page, '삭제')).toHaveAttribute('aria-disabled', 'true')
  const deletion = { type: 'session:deleteCharacter', characterId: 'c1', confirm: '찐짜로' }
  await expect.poll(() => frames).toEqual([deletion])

  send(listOf([NARAE]))
  await expect(title(page)).toBeFocused()
  await expect(enterButton(page, '가람')).toHaveCount(0)

  await page.keyboard.press('Tab')
  await expect(enterButton(page, '나래')).toBeFocused()
  await page.keyboard.press('Enter')
  const entering = { type: 'session:selectCharacter', characterId: 'c2' }
  await expect.poll(() => frames).toEqual([deletion, entering])
  send({ type: 'session:entered', characterId: 'c2' })
  await expect(page.getByRole('log', { name: '기록' })).toBeVisible()
})

test('한글을 조합하는 중에 누른 Enter로 지우지 않고 Esc로 닫지 않는다', async ({ page }) => {
  const { frames } = await openSelect(page, [GARAM])
  await button(page, '가람 삭제').click()
  const ime = await page.context().newCDPSession(page)
  const text = '찐짜로'
  await ime.send('Input.imeSetComposition', {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
  })
  await expect(button(page, '삭제')).toBeEnabled()

  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(confirmInput(page)).toHaveValue(text)
  expect(frames).toEqual([])

  await ime.send('Input.insertText', { text })
  await page.keyboard.press('Enter')
  await expect.poll(() => frames.length).toBe(1)
})

test('버튼을 더블클릭해도 명령은 하나다', async ({ page }) => {
  const { frames } = await openSelect(page, [GARAM])

  await enterButton(page, '가람').dblclick()

  await expect(enterButton(page, '가람')).toHaveAttribute('aria-disabled', 'true')
  expect(frames).toEqual([{ type: 'session:selectCharacter', characterId: 'c1' }])
})

test('compose e2e의 진입 도우미가 하나뿐인 캐릭터를 고른다', async ({ page }) => {
  const { frames } = await openSelect(page, [NARAE])

  await selectOnlyCharacter(page)

  await expect.poll(() => frames).toEqual([{ type: 'session:selectCharacter', characterId: 'c2' }])
})

for (const [name, viewport, size] of [
  ['1440px, 보통', DESKTOP, 'normal'],
  ['360px, 보통', PHONE, 'normal'],
  ['360px, 더 크게', PHONE, 'larger'],
  ['320px, 더 크게', NARROW_PHONE, 'larger'],
] as const) {
  test(`${name}: 가로로 넘치지 않고 누를 만큼 크다`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('muhan:textSize:v1', value), size)
    await page.setViewportSize(viewport)
    const { send } = await openSelect(page, [])
    const expectFits = async () => {
      expect(await brokenText(page.locator('body'))).toEqual([])
      const main = page.getByRole('main')
      expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      if (viewport === DESKTOP) return
      for (const it of await main.locator('button, input').all()) {
        expect((await it.boundingBox())?.height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
      }
    }
    await expect(page.getByText('아직 캐릭터가 없습니다.')).toBeVisible()
    await expectFits()

    send(listOf([GARAM]))
    await expect(enterButton(page, '가람')).toBeVisible()
    await expectFits()

    send(listOf(FIVE))
    await expect(page.getByText('캐릭터는 다섯까지 만들 수 있습니다.')).toBeVisible()
    await expectFits()
    for (const row of await page.getByRole('listitem').all()) {
      expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(MIN_ROW_HEIGHT)
    }

    await button(page, `${LONG.name} 삭제`).click()
    await expect(confirmInput(page)).toBeVisible()
    await expectFits()
  })
}
