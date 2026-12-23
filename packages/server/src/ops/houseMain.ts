import { connectMongo } from '../db/connection.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { HouseRepository } from '../repo/houseRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { privateHouseRooms } from './houseArgs.js'
import { runHouseCli } from './houseCli.js'
import { parseOpsEnv } from './opsEnv.js'

// `ops:house` 진입점 — 월드·env·연결·시각·출력을 주입만 하고 분기와 순서는 houseCli.ts에 둔다(커버리지 제외).
const out = (line: string): void => void process.stdout.write(`${line}\n`)
const err = (line: string): void => void process.stderr.write(`${line}\n`)

process.exitCode = await runHouseCli(process.argv.slice(2), {
  loadHouseRooms: () => privateHouseRooms(loadWorldGraph().values()),
  parseEnv: () => parseOpsEnv(process.env),
  connect: async ({ MONGODB_URI, MONGODB_DB_NAME }) => {
    const { db, client, close } = await connectMongo(MONGODB_URI, MONGODB_DB_NAME)
    // 캐릭터는 이름으로 찾기만 하므로 아이템 템플릿 없이 저장소를 만든다.
    const objects = new ObjectRepository(db, new Map(), {
      warn: (_context, message) => err(message),
    })
    return {
      repo: new HouseRepository(db),
      characters: new CharacterRepository(db, objects),
      target: `${db.databaseName} (${client.options.hosts.join(', ')})`,
      close,
    }
  },
  now: () => new Date(),
  out,
  err,
})
