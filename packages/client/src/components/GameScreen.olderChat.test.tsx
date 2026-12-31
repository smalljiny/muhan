import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { NO_ERRORS } from '../test/errorFixtures.testutil'
import { CLOSED_MAP } from '../test/mapFixtures.testutil'
import { SERVER_EVENT_SAMPLES as S } from '../test/serverEventSamples.testutil'
import { connectedHarness } from '../test/wsHarness.testutil'
import { useGameActions } from '../useGameActions'
import { EVENT_LOG_LIMIT, type WsClient } from '../transport/wsClient'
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

it('스냅샷의 밀려난 대화를 `대화` 탭에 그린다', () => {
  const { client, last } = connectedHarness()
  last().emit({ type: 'chat:told', speakerName: '나래', text: '어디야?' })
  for (let count = 0; count < EVENT_LOG_LIMIT; count += 1) last().emit(S['combat:attacked'])
  render(<Screen client={client} />)

  const log = () => screen.getByRole('log', { name: '기록' })
  expect(log()).not.toHaveTextContent('어디야?')
  fireEvent.click(screen.getByRole('button', { name: '대화' }))
  expect(log()).toHaveTextContent('어디야?')
})
