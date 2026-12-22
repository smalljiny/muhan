import { readFile } from 'node:fs/promises'
import { connectMongo } from '../db/connection.js'
import { VoteRepository } from '../repo/voteRepository.js'
import { parseOpsEnv } from './opsEnv.js'
import { dbErrorLine, EXIT_FAILURE, runVoteAgendaCli } from './voteAgendaCli.js'

// `ops:vote` 진입점 — 연결과 대상 DB 표시(자격 증명 없이)만 하고 분기는 voteAgendaCli.ts에 둔다(커버리지 제외).
const out = (line: string): void => void process.stdout.write(`${line}\n`)
const err = (line: string): void => void process.stderr.write(`${line}\n`)

/** 안건 파일을 읽는다. UTF-8이 아니면 던진다 — 깨진 글자로 등록되지 않게 한다. */
async function readUtf8(path: string): Promise<string> {
  return new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path))
}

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
      const repo = new VoteRepository(conn.db)
      await repo.init()
      const deps = { repo, readFile: readUtf8, out, err }
      return await runVoteAgendaCli(process.argv.slice(2), deps)
    } finally {
      await conn.close()
    }
  } catch (error) {
    err(dbErrorLine(error))
    return EXIT_FAILURE
  }
}

process.exitCode = await main()
