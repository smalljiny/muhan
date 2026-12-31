import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { NO_ERRORS } from '../test/errorFixtures.testutil'
import { CLOSED_MAP } from '../test/mapFixtures.testutil'
import { makeHarness } from '../test/wsHarness.testutil'
import { useGameActions } from '../useGameActions'
import type { WsClient } from '../transport/wsClient'
import { GameScreen } from './GameScreen'
import { useChannelFilter } from './useChannelFilter'
import { useTellSound } from './useTellSound'
import { useTextSize } from './useTextSize'

function Screen({ client }: { client: WsClient }) {
  return (
    <GameScreen
      snapshot={client.getSnapshot()}
      actions={useGameActions(client)}
      commandLine={{ onSubmit: () => true }}
      channelFilter={useChannelFilter()}
      textSize={useTextSize()}
      tellSound={useTellSound()}
      regionMap={CLOSED_MAP}
      errors={NO_ERRORS}
      narrow={false}
      touch={false}
      visibleSize={null}
      onHelp={null}
    />
  )
}

it('스냅샷에 기록한 명령을 로그에 그린다', () => {
  const { client } = makeHarness()
  client.logCommand('쥐 공격')
  render(<Screen client={client} />)

  const log = screen.getByRole('log', { name: '기록' })
  expect(log.querySelector('[data-command] code')).toHaveTextContent('쥐 공격')
})
