import { describe, it, expect } from 'vitest'
import { appraiseResultSchema } from 'shared'
import { loadObjectTemplates } from '../items/objectTemplate.js'
import { ARMOR, MISSILE } from '../items/taxonomy.js'
import { judgeAppraise } from './appraise.js'

/**
 * 감정 실데이터 가드 — `data/world/objects.json`(읽기만)의 소유 가능 type(0..14) 템플릿 전부를 감정하면
 * 와이어 스키마(`appraiseResultSchema`)를 통과해야 한다. 이름 빈 문자열·분류 불일치·특성 순서가 데이터
 * 재생성으로 깨지면 여기서 먼저 걸린다. 사용회수는 템플릿 초기값(새 인스턴스의 값)을 쓴다.
 */

const templates = [...loadObjectTemplates().values()]

describe('감정 judgeAppraise — 실데이터', () => {
  it('소유 가능 템플릿이 type 0..14 범위에 충분히 있다', () => {
    expect(templates.length).toBeGreaterThan(600)
    expect(templates.every((t) => t.type >= 0 && t.type <= 14)).toBe(true)
  })

  it('모든 템플릿의 감정 결과가 appraiseResultSchema를 통과한다', () => {
    const failures = templates
      .map((template) => ({
        objnum: template.objnum,
        parsed: appraiseResultSchema.safeParse(
          judgeAppraise({ instance: { shotscur: template.shotscur }, template }),
        ),
      }))
      .filter(({ parsed }) => !parsed.success)
      .map(({ objnum }) => objnum)

    expect(failures).toEqual([])
  })

  it('무기는 weapon, 방어구는 armor로 분류한다', () => {
    for (const template of templates) {
      const result = judgeAppraise({ instance: { shotscur: template.shotscur }, template })
      if (template.type <= MISSILE) expect(result.category).toBe('weapon')
      else if (template.type === ARMOR) expect(result.armor).toBe(template.armor)
      else expect(result.category).not.toBe('weapon')
    }
  })
})
