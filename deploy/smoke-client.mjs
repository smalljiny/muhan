// deploy/smoke.sh가 쓰는 소켓 확인. 사용: node deploy/smoke-client.mjs <hold|forbidden|slow-header> <포트> <CA 파일>
// 거부된 업그레이드의 상태 코드를 봐야 하므로 Node의 내장 WebSocket 대신 server의 개발 의존성 ws를 쓴다.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import process from 'node:process'
import { clearTimeout, setTimeout } from 'node:timers'
import { setTimeout as sleep } from 'node:timers/promises'
import { connect } from 'node:tls'
import { URL } from 'node:url'

const HELLO_LIMIT_MS = 10_000
// 서버의 첫 ping은 25초 뒤라 이 동안 오가는 것이 없다. 웹의 읽기 시간 제한(10초)보다 길다.
const IDLE_MS = 15_000
const PONG_LIMIT_MS = 5_000
const SLOW_HEADER_MIN_MS = 8_000
const SLOW_HEADER_MAX_MS = 15_000

const { WebSocket } = createRequire(new URL('../packages/server/package.json', import.meta.url))(
  'ws',
)

/** 기한 안에 끝나지 않으면 실패한다. */
function within(promise, limitMs, name) {
  let timer
  const limit = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${name}: ${limitMs}ms 안에 끝나지 않았다`)), limitMs)
  })
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}

function openGame({ port, ca }, origin) {
  return new WebSocket(`wss://localhost:${port}/game`, {
    ca,
    origin,
    headers: { Cookie: '__session=dev-seed-session-cookie' },
  })
}

/** 업그레이드의 결과. 받아들이면 101, 거부하면 그 상태 코드다. */
function upgradeStatus(socket) {
  return new Promise((resolve, reject) => {
    socket.once('open', () => resolve(101))
    socket.once('unexpected-response', (_request, response) => resolve(response.statusCode))
    socket.once('error', reject)
  })
}

function firstMessage(socket) {
  return new Promise((resolve, reject) => {
    socket.once('message', (data) => resolve(JSON.parse(data.toString())))
    socket.once('close', (code) => reject(new Error(`글을 받기 전에 닫혔다(${code})`)))
    socket.once('error', reject)
  })
}

async function hold(target) {
  const socket = openGame(target, `https://localhost:${target.port}`)
  const hello = await within(firstMessage(socket), HELLO_LIMIT_MS, 'system:hello')
  if (hello.type !== 'system:hello')
    throw new Error(`첫 글이 system:hello가 아니라 ${hello.type}이다`)

  await sleep(IDLE_MS)
  if (socket.readyState !== WebSocket.OPEN) throw new Error('쉬는 동안 연결이 끊겼다')

  const pong = new Promise((resolve) => socket.once('pong', resolve))
  socket.ping()
  await within(pong, PONG_LIMIT_MS, 'pong')
}

async function forbidden(target) {
  const socket = openGame(target, 'https://other.example')
  const status = await within(upgradeStatus(socket), HELLO_LIMIT_MS, '업그레이드의 답')
  if (status !== 403) throw new Error(`기대 403, 실제 ${status}`)
}

/** 머리글을 끝내지 않은 연결을 웹이 읽기 시간 제한으로 닫는지 본다. */
async function slowHeader({ port, ca }) {
  const socket = connect({ host: 'localhost', port, ca, servername: 'localhost' })
  const closed = new Promise((resolve, reject) => {
    socket.once('close', resolve)
    socket.once('error', reject)
  })
  await within(
    Promise.race([new Promise((resolve) => socket.once('secureConnect', resolve)), closed]),
    HELLO_LIMIT_MS,
    'TLS 연결',
  )
  const startedAt = Date.now()
  socket.resume()
  socket.write('GET / HTTP/1.1\r\nHost: localhost\r\n')
  await within(closed, SLOW_HEADER_MAX_MS, '느린 머리글의 연결 닫기')
  const elapsedMs = Date.now() - startedAt
  if (elapsedMs < SLOW_HEADER_MIN_MS) throw new Error(`${elapsedMs}ms 만에 닫혔다`)
}

const COMMANDS = new Map([
  ['hold', hold],
  ['forbidden', forbidden],
  ['slow-header', slowHeader],
])

const [name, port, caFile] = process.argv.slice(2)
const command = COMMANDS.get(name)
if (command === undefined || port === undefined || caFile === undefined) {
  process.stderr.write('사용: smoke-client.mjs <hold|forbidden|slow-header> <포트> <CA 파일>\n')
  process.exit(2)
}

try {
  await command({ port, ca: readFileSync(caFile) })
  process.exit(0)
} catch (error) {
  process.stderr.write(`${name}: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
}
