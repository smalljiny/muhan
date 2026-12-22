import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import { AccountRepository } from '../repo/accountRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { FirebaseSessionAuthAdapter } from './firebaseSessionAuthAdapter.js'
import { InMemorySessionAuthAdapter } from './inMemorySessionAuthAdapter.js'
import {
  CharacterNameTakenError,
  type CreateCharacterInput,
  type SessionAuthPort,
} from './sessionAuthPort.js'

const dtoNamed = (name: string): CreateCharacterInput => ({
  name,
  gender: 1,
  class: 2,
  race: 3,
  stats: [10, 10, 10, 10, 10],
  weapon: 2,
  alignment: 1,
})

describe('캐릭터 이름 중복 계약 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let characters: CharacterRepository

  const openFirebase = (): SessionAuthPort =>
    new FirebaseSessionAuthAdapter(
      () => Promise.reject(new Error('이 테스트에서 미사용')),
      new AccountRepository(db),
      characters,
    )

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_character_name_taken_test')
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

  describe.each([
    { label: 'FirebaseSessionAuthAdapter', open: openFirebase },
    { label: 'InMemorySessionAuthAdapter', open: () => new InMemorySessionAuthAdapter() },
  ])('$label — 다른 계정에 Kim이 있으면', ({ open }) => {
    let port: SessionAuthPort

    beforeEach(async () => {
      port = open()
      await port.createCharacter('acc-1', dtoNamed('Kim'))
    })

    it.each([
      { name: 'Kim', taken: true },
      { name: 'kim', taken: true },
      { name: 'KIM', taken: true },
      { name: 'Lee', taken: false },
    ])('isCharacterNameTaken($name)은 $taken이다', async ({ name, taken }) => {
      expect(await port.isCharacterNameTaken(name)).toBe(taken)
    })

    it('kim 생성을 CharacterNameTakenError로 거부하고 목록을 늘리지 않는다', async () => {
      await expect(port.createCharacter('acc-2', dtoNamed('kim'))).rejects.toBeInstanceOf(
        CharacterNameTakenError,
      )

      expect(await port.listCharacters('acc-2')).toEqual([])
      expect(await port.listCharacters('acc-1')).toHaveLength(1)
    })

    it('이름을 입력한 대소문자로 저장한다', async () => {
      await port.createCharacter('acc-2', dtoNamed('lEe'))

      const names = (await port.listCharacters('acc-2')).map((c) => c.name)
      expect(names).toEqual(['lEe'])
    })
  })

  describe('FirebaseSessionAuthAdapter만', () => {
    it('삭제된 캐릭터의 이름도 쓸 수 없다', async () => {
      const port = openFirebase()
      const { characterId } = await port.createCharacter('acc-1', dtoNamed('Kim'))
      await port.deleteCharacter('acc-1', characterId)

      expect(await port.isCharacterNameTaken('kim')).toBe(true)
      await expect(port.createCharacter('acc-1', dtoNamed('kim'))).rejects.toBeInstanceOf(
        CharacterNameTakenError,
      )
    })

    it('저장소의 다른 오류는 바꾸지 않고 던진다', async () => {
      const boom = new Error('저장소 내부 오류')
      const insert = vi.spyOn(characters, 'insert').mockRejectedValueOnce(boom)
      try {
        await expect(openFirebase().createCharacter('acc-1', dtoNamed('Kim'))).rejects.toBe(boom)
      } finally {
        insert.mockRestore()
      }
    })
  })
})
