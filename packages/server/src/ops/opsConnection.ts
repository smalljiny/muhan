import type { parseOpsEnv } from './opsEnv.js'
import { dbErrorLine, EXIT_FAILURE, maskedMessage } from './opsOutput.js'

/**
 * 운영 CLI(`ops:*`)가 함께 쓰는 env 읽기와 연결 절차(ops-check-before-connect 스펙 §3.1).
 *
 * 명령은 인자를 먼저 보고 `readOpsEnv`, `runConnected` 순서로 부른다. 틀린 입력으로 운영 DB에 닿지
 * 않게 하려는 순서다.
 */
type OpsEnvResult = ReturnType<typeof parseOpsEnv>
type OpsEnv = Extract<OpsEnvResult, { ok: true }>['env']

/** 명령이 쓰는 연결. 명령마다 저장소를 더해 넓힌다. */
export interface OpsConnection {
  /** 대상 DB 표시. 찍을 때 접속 문자열을 가린다. */
  readonly target: string
  readonly close: () => Promise<void>
}

/** 진입점이 주입하는 것 가운데 모든 명령에 공통인 부분. */
export interface OpsCliDeps<Connection extends OpsConnection> {
  readonly parseEnv: () => OpsEnvResult
  readonly connect: (env: OpsEnv) => Promise<Connection>
  readonly out: (line: string) => void
  readonly err: (line: string) => void
}

/** env를 읽는다. 틀리면 필드 이름 한 줄을 찍고 null이다. 부른 쪽은 `EXIT_FAILURE`로 끝낸다. */
export function readOpsEnv({
  parseEnv,
  err,
}: Pick<OpsCliDeps<OpsConnection>, 'parseEnv' | 'err'>): OpsEnv | null {
  const parsed = parseEnv()
  if (parsed.ok) return parsed.env
  err(`환경 변수가 없거나 잘못됐습니다: ${parsed.fields.join(', ')}`)
  return null
}

/** 명령을 실행하고 닫는다. 명령이 던지면 닫기 오류가 그 오류를 가리지 않게 한다. */
async function executeAndClose(
  close: OpsConnection['close'],
  execute: () => Promise<number>,
): Promise<number> {
  let code: number
  try {
    code = await execute()
  } catch (error) {
    await close().catch(() => undefined)
    throw error
  }
  await close()
  return code
}

/**
 * 연결해서 대상 DB를 알리고 명령을 실행한 뒤 닫는다. 명령의 종료 코드를 돌려준다. 던지지 않는다 —
 * 연결·명령·닫기의 오류는 stderr 한 줄과 `EXIT_FAILURE`다. 입력이나 상태 때문에 거부할 때는 `execute`가
 * 던지지 않고 종료 코드로 돌려줘야 한다.
 */
export async function runConnected<Connection extends OpsConnection>(
  env: OpsEnv,
  { connect, err }: Pick<OpsCliDeps<Connection>, 'connect' | 'err'>,
  execute: (connection: Connection) => Promise<number>,
): Promise<number> {
  try {
    const connection = await connect(env)
    return await executeAndClose(connection.close, () => {
      err(`대상 DB: ${maskedMessage(connection.target)}`)
      return execute(connection)
    })
  } catch (error) {
    err(dbErrorLine(error))
    return EXIT_FAILURE
  }
}
