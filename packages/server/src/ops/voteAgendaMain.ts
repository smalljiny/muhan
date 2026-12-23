import { readFile } from 'node:fs/promises'
import { connectMongo } from '../db/connection.js'
import { VoteRepository } from '../repo/voteRepository.js'
import { parseOpsEnv } from './opsEnv.js'
import { runVoteAgendaCli } from './voteAgendaCli.js'

// `ops:vote` 진입점 — env·연결·출력을 주입만 하고 분기와 순서는 voteAgendaCli.ts에 둔다(커버리지 제외).
const out = (line: string): void => void process.stdout.write(`${line}\n`)
const err = (line: string): void => void process.stderr.write(`${line}\n`)

/** 안건 파일을 읽는다. UTF-8이 아니면 던진다 — 깨진 글자로 등록되지 않게 한다. */
async function readUtf8(path: string): Promise<string> {
  return new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path))
}

process.exitCode = await runVoteAgendaCli(process.argv.slice(2), {
  parseEnv: () => parseOpsEnv(process.env),
  connect: async ({ MONGODB_URI, MONGODB_DB_NAME }) => {
    const { db, client, close } = await connectMongo(MONGODB_URI, MONGODB_DB_NAME)
    return {
      repo: new VoteRepository(db),
      target: `${db.databaseName} (${client.options.hosts.join(', ')})`,
      close,
    }
  },
  readFile: readUtf8,
  out,
  err,
})
