import { describe, expect, it } from 'vitest'
import { loadObjectTemplates } from '../items/objectTemplate.js'

/**
 * 임무 물건 실데이터 가드(quest-completion-rewards 스펙 §1.1.3) — `data/world/objects.json`에서 임무 번호가
 * 있는 템플릿은 12개다. 11번은 물건이 둘이고 9번 물건은 없다.
 */

const QUEST_TEMPLATES = [
  { questnum: 1, objnum: 61, name: '타버린 두루마기' },
  { questnum: 2, objnum: 88, name: '빛나는 막대' },
  { questnum: 3, objnum: 401, name: '비밀 문서' },
  { questnum: 4, objnum: 311, name: '만능열쇠' },
  { questnum: 5, objnum: 334, name: '낙석비전' },
  { questnum: 6, objnum: 337, name: '권풍술전서' },
  { questnum: 7, objnum: 82, name: '은둔비서' },
  { questnum: 8, objnum: 346, name: '흑검' },
  { questnum: 10, objnum: 528, name: '파라오의 보물' },
  { questnum: 11, objnum: 606, name: '독수리 목걸이' },
  { questnum: 11, objnum: 607, name: '암흑 방패' },
  { questnum: 12, objnum: 585, name: '약병' },
]

describe('임무 물건 — 실데이터', () => {
  it('임무 번호가 있는 템플릿은 스펙 표의 12개뿐이다', () => {
    const found = [...loadObjectTemplates()]
      .filter(([, template]) => template.questnum > 0)
      .map(([objnum, { questnum, name }]) => ({ questnum, objnum, name: name.trim() }))
      .sort((a, b) => a.questnum - b.questnum || a.objnum - b.objnum)

    expect(found).toEqual(QUEST_TEMPLATES)
  })
})
