import { connectMongo } from '../db/connection.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { runNameCheckCli } from './nameCheckCli.js'
import { parseOpsEnv } from './opsEnv.js'

// `ops:names` 진입점 — env·연결·출력을 주입만 하고 분기와 순서는 nameCheckCli.ts에 둔다(커버리지 제외).
const out = (line: string): void => void process.stdout.write(`${line}\n`)
const err = (line: string): void => void process.stderr.write(`${line}\n`)

process.exitCode = await runNameCheckCli(process.argv.slice(2), {
  parseEnv: () => parseOpsEnv(process.env),
  connect: async ({ MONGODB_URI, MONGODB_DB_NAME }) => {
    const { db, client, close } = await connectMongo(MONGODB_URI, MONGODB_DB_NAME)
    // 이름만 읽으므로 아이템 템플릿 없이 저장소를 만든다. 인덱스 생성도 쓰기라 init()은 부르지 않는다.
    const objects = new ObjectRepository(db, new Map(), {
      warn: (_context, message) => err(message),
    })
    return {
      characters: new CharacterRepository(db, objects),
      target: `${db.databaseName} (${client.options.hosts.join(', ')})`,
      close,
    }
  },
  out,
  err,
})
