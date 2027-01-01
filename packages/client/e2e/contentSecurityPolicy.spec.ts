import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import type { AuthSessionResponse } from 'shared/protocol'

import { FIRST_STEPS_DISMISSED } from '../src/components/firstStepsStorage'
import { FIRST_TIME_TIPS_SEEN } from '../src/components/firstTimeTipsStorage'
import { mapEvent } from '../src/test/mapFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { buildClient } from './clientBundle'
import { serveGame } from './fakeGameServer'
import { answerMap, input, mapFrame, pressMap } from './regionMapScreen'
import { DESKTOP } from './screenFit'
import { readPolicy, serveClient } from './servedClient'

// 운영의 정책(Content-Security-Policy) 아래에서 화면이 막히지 않는지 보는 e2e. 정책은 베껴 적지 않고
// deploy/Caddyfile에서 읽어, 빌드한 화면과 함께 내보낸다. 게임 서버와 구글은 가짜로 답한다.

const CADDYFILE = fileURLToPath(new URL('../../../deploy/Caddyfile', import.meta.url))
// 소켓이 바깥 DNS를 기다리지 않고 바로 실패하게 localhost 아래에 둔다.
const SITE_ADDRESS = 'game.localhost'
const FIREBASE_AUTH_DOMAIN = 'login.example.test'

const PROJECTS_URL = 'https://identitytoolkit.googleapis.com/v1/projects'
// 로그인 토큰을 새로 받는 곳이라 로그인 시험에서는 닿지 않는다.
const TOKEN_URL = 'https://securetoken.googleapis.com/v1/token'
const GAPI_URL = 'https://apis.google.com/js/api.js'

/**
 * 구글 스크립트의 대역. Firebase SDK가 인증 도메인의 창틀을 열고 팝업까지 가는 데 쓰는 것만 있다. 창틀을 실제로
 * 불러온 뒤에 넘어간다.
 */
const GAPI_STUB = `;(() => {
  const ready = new URL(document.currentScript.src).searchParams.get('onload')
  const frame = { restyle: async () => {}, ping: async () => {}, register() {}, send() {} }
  const open = async ({ where, url }, prepare) => {
    const element = document.createElement('iframe')
    const loaded = new Promise((resolve) => element.addEventListener('load', resolve))
    element.src = url
    where.append(element)
    await loaded
    return prepare(frame)
  }
  window.gapi = {
    load: (_name, { callback }) => callback(),
    iframes: { CROSS_ORIGIN_IFRAMES_FILTER: null, getContext: () => ({ open }) },
  }
  window[ready]()
})()`

interface Violation {
  readonly directive: string
  readonly blocked: string
}

declare global {
  interface Window {
    policyViolations?: Violation[]
    injected?: boolean
  }
}

let outDir: string | undefined
let served: Awaited<ReturnType<typeof serveClient>> | undefined

test.beforeAll(async () => {
  const policy = readPolicy(readFileSync(CADDYFILE, 'utf8'), { SITE_ADDRESS, FIREBASE_AUTH_DOMAIN })
  outDir = mkdtempSync(join(tmpdir(), 'muhan-csp-'))
  await buildClient(outDir)
  served = await serveClient(outDir, policy)
})

test.afterAll(async () => {
  await served?.close()
  if (outDir !== undefined) rmSync(outDir, { recursive: true, force: true })
})

/** 내보낸 화면의 주소. */
function origin(): string {
  if (served === undefined) throw new Error('화면을 내보내는 서버가 없다')
  return served.origin
}

/** 페이지를 열기 전에 위반을 모으기 시작하고 안내를 닫아 둔다. */
async function prepare(page: Page) {
  await page.addInitScript(() => {
    const violations: Violation[] = []
    window.policyViolations = violations
    document.addEventListener('securitypolicyviolation', (event) => {
      violations.push({ directive: event.effectiveDirective, blocked: event.blockedURI })
    })
  })
  // 설정의 storageState는 5173 출처에만 걸린다.
  await page.addInitScript(
    (items) => {
      for (const { name, value } of items) localStorage.setItem(name, value)
    },
    [FIRST_STEPS_DISMISSED, FIRST_TIME_TIPS_SEEN],
  )
}

// waitForFunction은 페이지 안에서 eval에 걸릴 수 있어 쓰지 않는다. 듣는 쪽이 없으면 undefined라 `[]`와 같지 않다.
const violationsOf = (page: Page) => page.evaluate(() => window.policyViolations)

/** 밖으로 가는 요청에 모두 가짜로 답하고, 정책을 지나 여기 닿은 주소를 모은다. 팝업의 요청도 받는다. */
async function answerOutside(context: BrowserContext) {
  const reached: string[] = []
  await context.route(
    ({ hostname }) => hostname !== '127.0.0.1',
    async (route) => {
      const { origin: site, pathname } = new URL(route.request().url())
      const address = site + pathname
      reached.push(address)
      if (address === GAPI_URL) {
        await route.fulfill({ contentType: 'text/javascript', body: GAPI_STUB })
      } else if (address === PROJECTS_URL) {
        await route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: { projectId: 'test-project', authorizedDomains: ['127.0.0.1'] },
        })
      } else {
        await route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
      }
    },
  )
  return reached as readonly string[]
}

/** 로그인하지 않은 서버. */
async function serveLogin(page: Page, login: AuthSessionResponse['login']) {
  const session: AuthSessionResponse = { authenticated: false, login }
  await page.route('**/auth/session', (route) => route.fulfill({ json: session }))
}

test('게임 화면은 위반 없이 돈다', async ({ page, context }) => {
  const reached = await answerOutside(context)
  await prepare(page)
  const game = await serveGame(
    page,
    [{ type: 'session:entered', characterId: 'c1' }, roomEvent(makeRoom())],
    ({ type }) => type === 'chat:message' || type === 'map:view',
  )
  await page.setViewportSize(DESKTOP)
  await page.goto(origin())

  await input(page).fill('안녕 말')
  await input(page).press('Enter')
  await expect
    .poll(() => game.frames)
    .toEqual([{ type: 'chat:message', channel: 'say', text: '안녕' }])

  await pressMap(page, DESKTOP)
  await answerMap(game, mapEvent(), 2)
  await expect(mapFrame(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  expect(await violationsOf(page)).toEqual([])
  expect(reached).toEqual([])
})

test('구글 로그인은 위반 없이 팝업까지 간다', async ({ page, context }) => {
  const reached = await answerOutside(context)
  await prepare(page)
  await serveLogin(page, {
    kind: 'google',
    apiKey: 'fake-web-key',
    authDomain: FIREBASE_AUTH_DOMAIN,
    projectId: 'test-project',
  })
  await page.goto(origin())
  await page.getByRole('button', { name: '구글로 로그인', exact: true }).click()

  // 마지막 요청은 팝업이 열린 뒤에 나간다.
  const handler = `https://${FIREBASE_AUTH_DOMAIN}/__/auth/handler`
  await expect
    .poll(async () => ({
      violations: await violationsOf(page),
      reached: [...new Set(reached)].sort(),
    }))
    .toEqual({
      violations: [],
      reached: [
        GAPI_URL,
        PROJECTS_URL,
        handler,
        `https://${FIREBASE_AUTH_DOMAIN}/__/auth/iframe`,
      ].sort(),
    })
  await expect
    .poll(() => context.pages().map((it) => it.url().split('?')[0]))
    .toEqual([`${origin()}/`, handler])
})

/** 요청을 보내고 끝나기를 기다린다. 막혔는지는 위반으로 본다. */
const sendRequest = (page: Page, url: string) =>
  page.evaluate(async (address) => {
    await fetch(address).catch(() => undefined)
  }, url)

/** 소켓을 열고 연결이 실패할 때까지 기다린다. 정책에 막힌 소켓은 `close` 없이 `error`만 낸다. */
const openSocket = (page: Page, url: string) =>
  page.evaluate(
    (address) =>
      new Promise<void>((resolve) => {
        new WebSocket(address).addEventListener('error', () => resolve())
      }),
    url,
  )

test('정해진 소켓과 토큰 요청은 막지 않고, 끼워 넣은 스크립트와 다른 출처는 막는다', async ({
  page,
  context,
}) => {
  const reached = await answerOutside(context)
  await prepare(page)
  await serveLogin(page, { kind: 'dev' })
  await page.goto(origin())
  await expect(page.getByRole('button', { name: '개발용으로 들어가기', exact: true })).toBeVisible()
  expect(await violationsOf(page)).toEqual([])

  // serveGame은 WebSocket을 가짜로 바꿔 소켓의 정책을 보지 못한다. 받는 서버가 없어 연결은 실패한다.
  await openSocket(page, `${origin().replace('http:', 'ws:')}/game`)
  await openSocket(page, `wss://${SITE_ADDRESS}/game`)
  await sendRequest(page, TOKEN_URL)
  expect(await violationsOf(page)).toEqual([])

  await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.injected = true'
    document.head.append(script)
  })
  const inline: Violation = { directive: 'script-src-elem', blocked: 'inline' }
  await expect.poll(() => violationsOf(page)).toEqual([inline])
  expect(await page.evaluate(() => window.injected)).toBeUndefined()

  const elsewhere = 'elsewhere.example.test'
  await page.evaluate((url) => {
    const script = document.createElement('script')
    script.src = url
    document.head.append(script)
  }, `https://${elsewhere}/x.js`)
  await sendRequest(page, `https://${elsewhere}/`)
  await openSocket(page, `wss://${elsewhere}/`)
  await page.evaluate((url) => {
    const frame = document.createElement('iframe')
    frame.src = url
    document.body.append(frame)
  }, `https://${elsewhere}/`)
  await expect
    .poll(() => violationsOf(page))
    .toEqual([
      inline,
      { directive: 'script-src-elem', blocked: `https://${elsewhere}/x.js` },
      { directive: 'connect-src', blocked: `https://${elsewhere}/` },
      { directive: 'connect-src', blocked: `wss://${elsewhere}/` },
      // 창틀의 위반에는 출처만 적힌다.
      { directive: 'frame-src', blocked: `https://${elsewhere}` },
    ])
  expect(reached).toEqual([TOKEN_URL])
})

test('실패한다: 정책을 읽을 수 없다', () => {
  const line = `\t\tContent-Security-Policy "default-src 'none'; frame-src https://{$DOMAIN}"`
  const values = { DOMAIN: 'login.example.test' }
  expect(readPolicy(line, values)).toBe("default-src 'none'; frame-src https://login.example.test")

  expect(() => readPolicy('\t\tX-Frame-Options DENY', values)).toThrow('0개')
  expect(() => readPolicy(`${line}\n${line}`, values)).toThrow('2개')
  expect(() => readPolicy(line.slice(0, -1), values)).toThrow('닫는 큰따옴표가 없다')
  expect(() => readPolicy(line, {})).toThrow('{$DOMAIN}')
})
