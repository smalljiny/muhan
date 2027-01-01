import { connectMongo } from '../db/connection.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { runAccountCli } from './accountCli.js'
import { parseOpsEnv } from './opsEnv.js'

// `ops:account` 진입점 — env·연결·출력을 주입만 하고 분기와 순서는 accountCli.ts에 둔다(커버리지 제외).
const out = (line: string): void => void process.stdout.write(`${line}\n`)
const err = (line: string): void => void process.stderr.write(`${line}\n`)

process.exitCode = await runAccountCli(process.argv.slice(2), {
  parseEnv: () => parseOpsEnv(process.env),
  connect: async ({ MONGODB_URI, MONGODB_DB_NAME }) => {
    const { db, client, close } = await connectMongo(MONGODB_URI, MONGODB_DB_NAME)
    // 캐릭터는 이름으로 찾기만 하므로 아이템 템플릿 없이 저장소를 만든다.
    const objects = new ObjectRepository(db, new Map(), {
      warn: (_context, message) => err(message),
    })
    return {
      accounts: new AccountRepository(db),
      characters: new CharacterRepository(db, objects),
      target: `${db.databaseName} (${client.options.hosts.join(', ')})`,
      close,
    }
  },
  out,
  err,
})
