import { connectMongo } from '../db/connection.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { runNameCheckCli } from './nameCheckCli.js'
import { parseOpsEnv } from './opsEnv.js'
import { dbErrorLine, EXIT_FAILURE } from './opsOutput.js'

// `ops:names` 진입점 — 연결과 대상 DB 표시(자격 증명 없이)만 하고 분기는 nameCheckCli.ts에 둔다(커버리지 제외).
const out = (line: string): void => void process.stdout.write(`${line}\n`)
const err = (line: string): void => void process.stderr.write(`${line}\n`)

async function main(): Promise<number> {
  const parsed = parseOpsEnv(process.env)
  if (!parsed.ok) {
    err(`환경 변수가 없거나 잘못됐습니다: ${parsed.fields.join(', ')}`)
    return EXIT_FAILURE
  }
  try {
    const conn = await connectMongo(parsed.env.MONGODB_URI, parsed.env.MONGODB_DB_NAME)
    err(`대상 DB: ${conn.db.databaseName} (${conn.client.options.hosts.join(', ')})`)
    try {
      // 이름만 읽으므로 아이템 템플릿 없이 저장소를 만든다. 인덱스 생성도 쓰기라 init()은 부르지 않는다.
      const objects = new ObjectRepository(conn.db, new Map(), {
        warn: (_context, message) => err(message),
      })
      const characters = new CharacterRepository(conn.db, objects)
      return await runNameCheckCli(process.argv.slice(2), { characters, out, err })
    } finally {
      await conn.close()
    }
  } catch (error) {
    err(dbErrorLine(error))
    return EXIT_FAILURE
  }
}

process.exitCode = await main()
