import { once } from 'node:events'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, relative, sep } from 'node:path'

// 빌드한 화면을 운영의 정책과 함께 내보내는 e2e 준비. Vite 개발 서버는 끼워 넣은 스크립트를 써서 정책 아래에서
// 돌지 않는다.

const POLICY_START = 'Content-Security-Policy "'

/** Caddyfile에 한 줄로 적힌 정책을 읽고 `{$이름}`을 values로 채운다. */
export function readPolicy(caddyfile: string, values: Readonly<Record<string, string>>): string {
  const lines = caddyfile
    .split('\n')
    .map((line) => line.trimStart())
    .filter((line) => line.startsWith(POLICY_START))
  const [line] = lines
  if (line === undefined || lines.length > 1) {
    throw new Error(`정책을 적은 줄이 하나여야 하는데 ${lines.length}개다`)
  }
  const end = line.indexOf('"', POLICY_START.length)
  if (end === -1) throw new Error('정책을 닫는 큰따옴표가 없다')

  const policy = Object.entries(values).reduce(
    (text, [name, value]) => text.replaceAll(`{$${name}}`, () => value),
    line.slice(POLICY_START.length, end),
  )
  if (policy.includes('{$')) throw new Error(`정책에 채우지 못한 값이 있다: ${policy}`)
  return policy
}

const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.woff2', 'font/woff2'],
  ['.txt', 'text/plain; charset=utf-8'],
])

/** outDir의 파일만 내보내는 서버를 빈 포트에 연다. 404를 포함한 모든 응답에 정책을 붙인다. */
export async function serveClient(outDir: string, policy: string) {
  const files = new Map(
    readdirSync(outDir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [`/${relative(outDir, path).split(sep).join('/')}`, readFileSync(path)]),
  )
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://127.0.0.1')
    const path = pathname === '/' ? '/index.html' : pathname
    const body = files.get(path)
    response.setHeader('Content-Security-Policy', policy)
    if (body === undefined) {
      response.writeHead(404).end()
      return
    }
    const type = CONTENT_TYPES.get(extname(path)) ?? 'application/octet-stream'
    response.writeHead(200, { 'Content-Type': type }).end(body)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  const close = () =>
    new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
      // 브라우저가 이어 둔 연결을 기다리지 않는다.
      server.closeAllConnections()
    })
  return { origin: `http://127.0.0.1:${port}`, close }
}
