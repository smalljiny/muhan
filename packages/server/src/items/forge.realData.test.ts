import { describe, it, expect } from 'vitest'
import { loadWorldFile, objectSchema, type ForgeVariant } from 'shared'
import { hasFlag } from '../world/door.js'
import { F_ISSET } from '../world/hexFlags.js'
import { RFORGE } from '../world/roomFlags.js'
import { purchaseTransition } from './flagTransitions.js'
import { ONSHAT } from './flags.js'
import { FORGE_TEMPLATE_BASE, craftForgedItem } from './forge.js'
import { instantiateObjectTemplate, loadObjectTemplates } from './objectTemplate.js'
import { toOwnedObject } from './toOwnedObject.js'

/**
 * 대장간 실데이터 가드 — 기준 월드에서 RFORGE 방 집합과 템플릿 900~904를 고정하고,
 * 두 명령의 모든 조합(종류 5 × 재료 3 × 담금질 5 × 2 = 150)이 소유 문서 스키마를 통과함을 본다.
 * 소유 문서에는 `objnum`을 싣지 않는다(D8·R1-1).
 */

const OBJECT_ID = '65a1b2c3d4e5f60718293a4b'
const CHARACTER_ID = '65a1b2c3d4e5f60718293a4c'
// 바이트 폭 20을 꽉 채운 한글 이름(10자).
const LONGEST_NAME = '가나다라마바사아자차'

const objectTemplates = loadObjectTemplates()

describe('대장간 실데이터', () => {
  it('RFORGE 방은 정확히 611·1042', () => {
    const rooms = loadWorldFile<{ id: number; flags: number[] }[]>('rooms.json')
    const forgeRooms = rooms.filter((r) => hasFlag(r.flags, RFORGE)).map((r) => r.id)
    expect(forgeRooms.sort((a, b) => a - b)).toEqual([611, 1042])
  })

  it.each([0, 1, 2, 3, 4])('템플릿 90%i — type 동일·ndice 4·pdice 3·ONSHAT', (kind) => {
    const template = objectTemplates.get(FORGE_TEMPLATE_BASE + kind)
    expect(template).toBeDefined()
    expect(template?.type).toBe(kind)
    expect(template?.ndice).toBe(4)
    expect(template?.pdice).toBe(3)
    expect(F_ISSET(template?.flags ?? '', ONSHAT)).toBe(true)
  })

  it('150조합 모두 소유 문서 스키마를 통과한다', () => {
    let count = 0
    for (const variant of ['forge', 'newforge'] as const satisfies readonly ForgeVariant[]) {
      for (let kind = 1; kind <= 5; kind++) {
        const objnum = FORGE_TEMPLATE_BASE + kind - 1
        const template = objectTemplates.get(objnum)
        if (template === undefined) throw new Error(`template ${objnum} missing`)
        for (let material = 1; material <= 3; material++) {
          for (let temper = 1; temper <= 5; temper++) {
            const item = craftForgedItem(
              instantiateObjectTemplate(template, `forge:${template.objnum}`),
              variant,
              { material, temper },
              LONGEST_NAME,
            )
            const result = toOwnedObject(item, CHARACTER_ID, OBJECT_ID, purchaseTransition)
            expect(result.ok, `${variant} ${kind}/${material}/${temper}`).toBe(true)
            if (!result.ok) continue
            expect(objectSchema.safeParse(result.doc).success).toBe(true)
            expect(result.doc).not.toHaveProperty('objnum')
            expect(result.doc.name).toBe(LONGEST_NAME)
            expect(result.doc.shotsmax).toBe(100 * temper)
            count++
          }
        }
      }
    }
    expect(count).toBe(150)
  })
})
