import { z } from 'zod'
import { EnvSchema } from '../config/env.js'

/** 운영 CLI가 읽는 env — Mongo 연결 두 키만(D12). 게임 서버 전용 필수 값을 운영자에게 요구하지 않는다. */
const OpsEnvSchema = EnvSchema.pick({ MONGODB_URI: true, MONGODB_DB_NAME: true })

type OpsEnvResult =
  | { readonly ok: true; readonly env: z.infer<typeof OpsEnvSchema> }
  | { readonly ok: false; readonly fields: readonly string[] }

/** env를 파싱한다. 실패하면 필드 이름만 돌려준다 — 접속 문자열 같은 값은 싣지 않는다. */
export function parseOpsEnv(source: Readonly<Record<string, string | undefined>>): OpsEnvResult {
  const result = OpsEnvSchema.safeParse(source)
  if (result.success) return { ok: true, env: result.data }
  return { ok: false, fields: Object.keys(z.flattenError(result.error).fieldErrors) }
}
