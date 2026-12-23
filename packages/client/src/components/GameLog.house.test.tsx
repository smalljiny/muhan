import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { GameLog } from './GameLog'

// 초대 명단의 줄바꿈을 pre-wrap으로 보존한다(private-house-invite 스펙 §3.4).
it('초대 명단이 한 줄에 한 명씩 보인다', () => {
  render(
    <GameLog events={[{ seq: 0, event: { type: 'house:inviteList', names: ['가람', '나래'] } }]} />,
  )
  const code = screen.getByRole('listitem').querySelector('code')

  expect(code?.style.whiteSpace).toBe('pre-wrap')
  expect(code?.textContent?.split('\n')).toEqual(['당신이 초대한 사람들 : ', '가람', '나래'])
})
