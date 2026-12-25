import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from 'mongodb'
import type { Character } from 'shared'
import { AccountRepository } from '../repo/accountRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { FirebaseSessionAuthAdapter } from './firebaseSessionAuthAdapter.js'
import { InMemorySessionAuthAdapter } from './inMemorySessionAuthAdapter.js'
import {
  CharacterLimitError,
  CharacterNameTakenError,
  type CreateCharacterInput,
  type SessionAuthPort,
} from './sessionAuthPort.js'

/** 정책 값. 제품 상수를 가져오지 않아, 상수가 바뀌면 여기서 드러난다. */
const LIMIT = 5

const ACCOUNT = 'acc-1'
const OTHER = 'acc-2'

const dtoNamed = (name: string): CreateCharacterInput => ({
  name,
  gender: 1,
  class: 2,
  race: 3,
  stats: [10, 10, 10, 10, 10],
  weapon: 2,
  alignment: 1,
})

/** 이미 가진 캐릭터. id와 이름은 `own-1`부터다. */
const owned = (count: number): Character[] =>
  Array.from({ length: count }, (_, index) =>
    makeCharacter({ _id: `own-${index + 1}`, name: `own-${index + 1}`, accountId: ACCOUNT }),
  )

describe('계정당 캐릭터 수 상한 계약 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let characters: CharacterRepository

  /** 어댑터를 거치지 않고 문서를 직접 넣어 상한을 넘은 계정도 만든다. */
  const openFirebase = async (count: number): Promise<SessionAuthPort> => {
    if (count > 0) await db.collection<Character>('characters').insertMany(owned(count))
    return new FirebaseSessionAuthAdapter(
      () => Promise.reject(new Error('이 테스트에서 미사용')),
      new AccountRepository(db),
      characters,
    )
  }

  const openInMemory = (count: number): Promise<SessionAuthPort> => {
    const list = owned(count).map((c) => ({
      characterId: c._id,
      name: c.name,
      class: c.class,
      race: c.race,
      level: c.level,
    }))
    return Promise.resolve(new InMemorySessionAuthAdapter({ characters: { [ACCOUNT]: list } }))
  }

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_character_limit_test')
    db = harness.db
    const objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    characters = new CharacterRepository(db, objects)
    await characters.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('characters').deleteMany({})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const expectRefused = async (port: SessionAuthPort, name: string): Promise<void> => {
    await expect(port.createCharacter(ACCOUNT, dtoNamed(name))).rejects.toBeInstanceOf(
      CharacterLimitError,
    )
  }

  describe.each([
    { label: 'FirebaseSessionAuthAdapter', open: openFirebase },
    { label: 'InMemorySessionAuthAdapter', open: openInMemory },
  ])('$label', ({ open }) => {
    it('다섯째는 만들고 여섯째는 거부하며, 하나를 지우면 다시 하나를 만든다', async () => {
      const port = await open(0)
      for (let nth = 1; nth < LIMIT; nth += 1) {
        await port.createCharacter(ACCOUNT, dtoNamed(`new-${nth}`))
      }
      const fifth = await port.createCharacter(ACCOUNT, dtoNamed('fifth'))

      await expectRefused(port, 'sixth')
      expect(await port.listCharacters(ACCOUNT)).toHaveLength(LIMIT)

      await port.deleteCharacter(ACCOUNT, fifth.characterId)
      await port.createCharacter(ACCOUNT, dtoNamed('sixth'))
      await expectRefused(port, 'seventh')
      const names = (await port.listCharacters(ACCOUNT)).map((c) => c.name)
      expect(names.sort()).toEqual(['new-1', 'new-2', 'new-3', 'new-4', 'sixth'])
    })

    it('자리가 없는 계정이 있어도 다른 계정은 만든다', async () => {
      const port = await open(LIMIT)

      await port.createCharacter(OTHER, dtoNamed('Kim'))

      expect(await port.listCharacters(OTHER)).toHaveLength(1)
    })

    it('자리가 없고 이름도 이미 있으면 상한의 에러가 난다', async () => {
      const port = await open(LIMIT)

      // 같은 이름을 자리가 있는 계정이 쓰면 이름의 에러다.
      await expect(port.createCharacter(OTHER, dtoNamed('own-1'))).rejects.toBeInstanceOf(
        CharacterNameTakenError,
      )
      await expectRefused(port, 'own-1')
    })

    it('이미 여섯을 가진 계정은 모두 보고 고르고 지울 수 있으며, 넷이 되어야 만든다', async () => {
      const port = await open(LIMIT + 1)
      const ids = (await port.listCharacters(ACCOUNT)).map((c) => c.characterId)
      expect(ids.sort()).toEqual(['own-1', 'own-2', 'own-3', 'own-4', 'own-5', 'own-6'])
      for (const id of ids) {
        await expect(port.assertOwnership(ACCOUNT, id)).resolves.toBeUndefined()
      }

      await expectRefused(port, 'new')
      await port.deleteCharacter(ACCOUNT, 'own-1')
      await expectRefused(port, 'new')
      await port.deleteCharacter(ACCOUNT, 'own-2')
      await port.createCharacter(ACCOUNT, dtoNamed('new'))

      expect(await port.listCharacters(ACCOUNT)).toHaveLength(LIMIT)
    })
  })

  describe('FirebaseSessionAuthAdapter의 차례', () => {
    it('넷을 가진 계정이 동시에 여러 번 만들면 하나만 성공하고 문서는 다섯이다', async () => {
      const port = await openFirebase(LIMIT - 1)
      const names = ['a', 'b', 'c', 'd', 'e', 'f']
      // 연결을 미리 맺어, 차례가 없으면 개수 조회들이 삽입보다 먼저 겹치게 한다.
      await Promise.all(names.map(() => port.listCharacters(ACCOUNT)))

      const outcomes = await Promise.allSettled(
        names.map((name) => port.createCharacter(ACCOUNT, dtoNamed(name))),
      )

      const refusals = outcomes.flatMap((o) => (o.status === 'rejected' ? [o.reason as unknown] : []))
      expect(refusals).toHaveLength(names.length - 1)
      for (const reason of refusals) expect(reason).toBeInstanceOf(CharacterLimitError)
      expect(await db.collection('characters').countDocuments({ accountId: ACCOUNT })).toBe(LIMIT)
    })

    it('앞의 생성이 실패해도 줄 서 있던 다음 생성은 진행한다', async () => {
      const port = await openFirebase(LIMIT - 1)
      const boom = new Error('저장소 내부 오류')
      vi.spyOn(characters, 'insert').mockRejectedValueOnce(boom)

      const [first, second] = await Promise.allSettled([
        port.createCharacter(ACCOUNT, dtoNamed('first')),
        port.createCharacter(ACCOUNT, dtoNamed('second')),
      ])

      expect(first).toEqual({ status: 'rejected', reason: boom })
      expect(second).toMatchObject({ status: 'fulfilled', value: { name: 'second' } })
    })

    it('앞 생성의 삽입이 끝나지 않으면 같은 계정만 기다리고 다른 계정은 만든다', async () => {
      const port = await openFirebase(LIMIT - 1)
      let release!: () => void
      const held = new Promise<void>((resolve) => (release = resolve))
      const original = characters.insert.bind(characters)
      const insert = vi.spyOn(characters, 'insert').mockImplementationOnce(async (doc) => {
        await held
        await original(doc)
      })

      const first = port.createCharacter(ACCOUNT, dtoNamed('first'))
      let secondSettled = false
      const second = port
        .createCharacter(ACCOUNT, dtoNamed('second'))
        .catch((error: unknown) => error)
        .finally(() => (secondSettled = true))
      try {
        await vi.waitFor(() => expect(insert).toHaveBeenCalledTimes(1))

        await expect(port.createCharacter(OTHER, dtoNamed('other'))).resolves.toMatchObject({
          name: 'other',
        })
        // 같은 계정의 둘째는 삽입까지 가지 않았다.
        expect(insert.mock.calls.map(([doc]) => doc.name)).toEqual(['first', 'other'])
        expect(secondSettled).toBe(false)
      } finally {
        release()
      }

      await expect(first).resolves.toMatchObject({ name: 'first' })
      expect(await second).toBeInstanceOf(CharacterLimitError)
    })
  })
})
