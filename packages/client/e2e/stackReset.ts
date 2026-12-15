import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// e2e 출발 상태 초기화 — compose 스택(server+mongo)을 새로 만든다.
//
// `--force-recreate`가 서버 컨테이너를 새로 띄워 메모리 월드(방 몬스터·바닥 아이템)를 부팅 상태로 되돌리고,
// `--renew-anon-volumes`가 mongo 익명 볼륨을 새로 만들어 시드 캐릭터의 저장 위치(currentRoom)를 지운다.
// `--wait`는 healthcheck가 있는 서비스가 healthy가 될 때까지 기다린다(mongo). server에는 healthcheck가 없어
// 컨테이너 시작까지만 보장되므로, 이어서 dev 로그인 엔드포인트가 200을 줄 때까지 짧은 간격으로 폴링한다.
//
// 셸을 거치지 않고 execFileSync에 인자 배열을 넘긴다 — 경로·인자 보간이 없다.
//
// 전제: compose 프로젝트 이름은 이 compose 파일이 있는 디렉토리(worktree 루트) 이름을 따른다. 다른 체크아웃에서
// 띄운 스택이 3000·27017 포트를 쥐고 있으면 `up`이 실패한다. `up`에 `--build`가 없으므로 소스를 바꿨다면 먼저
// `docker compose up -d --build`로 이미지를 새로 만든다. 재생성 때마다 이전 mongo 익명 볼륨이 남으니 가끔
// `docker volume prune`으로 정리한다.

/** 저장소 루트 compose 파일 — 이 파일(packages/client/e2e) 기준 세 단계 위. */
export const COMPOSE_FILE = fileURLToPath(new URL('../../../docker-compose.yml', import.meta.url))
/** Vite 프록시를 거치지 않고 서버에 직접 묻는다(Vite는 webServer가 따로 띄운다). */
const SERVER_READY_URL = 'http://localhost:3000/dev/login'
/** 두 대기 예산의 합(compose + 폴링)은 attack.spec.ts의 beforeAll 상한보다 작아야 마감 오류 문구가 보인다. */
export const COMPOSE_TIMEOUT_MS = 120_000
export const READY_TIMEOUT_MS = 60_000
/** 요청 하나가 응답 없이 매달려 마감 판정을 막지 않게 하는 요청별 상한. */
const READY_REQUEST_TIMEOUT_MS = 2_000
const READY_POLL_INTERVAL_MS = 500

/**
 * 루트 compose 파일로 `docker compose <args>`를 실행한다. 셸을 거치지 않고 인자 배열을 넘긴다 — 스택 재생성과
 * 시드 삽입(seedObject.ts)이 같은 compose 프로젝트를 쓰도록 이 함수 하나를 거친다.
 */
export function runCompose(args: readonly string[], timeoutMs: number): void {
  execFileSync('docker', ['compose', '-f', COMPOSE_FILE, ...args], {
    stdio: 'pipe',
    timeout: timeoutMs,
  })
}

function recreateStack(): void {
  runCompose(
    ['up', '-d', '--force-recreate', '--renew-anon-volumes', '--wait', 'mongo', 'server'],
    COMPOSE_TIMEOUT_MS,
  )
}

async function isServerReady(): Promise<boolean> {
  try {
    const response = await fetch(SERVER_READY_URL, {
      signal: AbortSignal.timeout(READY_REQUEST_TIMEOUT_MS),
    })
    return response.status === 200
  } catch {
    // 서버가 아직 포트를 열지 않았거나 요청별 상한 안에 답하지 않았다 — 다음 폴링에서 다시 묻는다.
    return false
  }
}

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (await isServerReady()) return
    await new Promise((resolve) => setTimeout(resolve, READY_POLL_INTERVAL_MS))
  }
  throw new Error(`서버가 ${READY_TIMEOUT_MS}ms 안에 준비되지 않았다: ${SERVER_READY_URL}`)
}

/** compose 스택을 재생성하고 서버가 요청을 받을 때까지 기다린다. */
export async function resetStack(): Promise<void> {
  recreateStack()
  await waitForServer()
}
