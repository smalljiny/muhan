import { expect, test, type Page } from '@playwright/test'
import type { AuthSessionResponse } from 'shared/protocol'

import { brokenText } from './brokenText'

// 구글 로그인 화면이 실제 Firebase SDK를 불러오는 e2e — 세션 요청을 가짜로 두고 localhost 밖으로 나가는 요청은
// 모두 막는다. 팝업을 여는 동작은 구글에 닿아야 하므로 보지 않는다.

const API_KEY = 'fake-web-key'
const GOOGLE: AuthSessionResponse['login'] = {
  kind: 'google',
  apiKey: API_KEY,
  authDomain: 'login.example.test',
  projectId: 'test-project',
}
const LOAD_FAILED = '로그인하지 못했습니다. 다시 시도해 주세요.'
const SDK_MODULE = '**/src/session/googleSdk.ts*'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** 로그인하지 않은 서버. 화면이 보낸 요청 가운데 SDK에 관한 것과 밖으로 나가려던 것을 모은다. */
async function serveLogin(page: Page, login: AuthSessionResponse['login']) {
  const sdk: string[] = []
  const outside: string[] = []
  await page.route(
    (url) => url.hostname !== 'localhost',
    async (route) => {
      outside.push(route.request().url())
      await route.abort()
    },
  )
  page.on('request', (request) => {
    // SDK와 그것을 감싼 모듈. 감싼 모듈을 부르는 loadGoogleSdk.ts는 첫 화면에도 있다.
    if (/firebase|\/googleSdk\./.test(request.url())) sdk.push(request.url())
  })
  const session: AuthSessionResponse = { authenticated: false, login }
  await page.route('**/auth/session', (route) => route.fulfill({ json: session }))
  return { sdk, outside }
}

test('구글 로그인 화면은 SDK를 불러와 버튼을 켜고, 밖으로 요청하거나 웹 설정을 저장하지 않는다', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const { sdk, outside } = await serveLogin(page, GOOGLE)
  await page.goto('/')

  await expect(button(page, '구글로 로그인')).toBeEnabled()
  expect(sdk.length).toBeGreaterThan(0)
  await page.waitForLoadState('networkidle')
  expect(outside).toEqual([])
  expect(errors).toEqual([])
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  )
  expect(stored).not.toContain(API_KEY)
  // SDK가 로그인 상태를 두는 저장소다.
  const databases = await page.evaluate(async () =>
    (await indexedDB.databases()).map(({ name }) => name),
  )
  expect(databases).not.toContain('firebaseLocalStorageDb')
})

test('개발용 로그인 화면은 SDK를 불러오지 않는다', async ({ page }) => {
  const { sdk, outside } = await serveLogin(page, { kind: 'dev' })
  await page.goto('/')

  await expect(button(page, '개발용으로 들어가기')).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(sdk).toEqual([])
  expect(outside).toEqual([])
})

test('SDK를 불러오지 못하면 알리고, 새로 고치지 않고 다시 시도해 버튼을 켠다', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('muhan:textSize:v1', 'larger'))
  await page.setViewportSize({ width: 320, height: 640 })
  await serveLogin(page, GOOGLE)
  await page.route(SDK_MODULE, (route) => route.abort())
  await page.goto('/')

  await expect(page.getByRole('alert')).toHaveText(LOAD_FAILED)
  await expect(button(page, '다시 시도')).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  expect(await brokenText(page.locator('body'))).toEqual([])

  await page.unroute(SDK_MODULE)
  await button(page, '다시 시도').click()
  await expect(button(page, '구글로 로그인')).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
