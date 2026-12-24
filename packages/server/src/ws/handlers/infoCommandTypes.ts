import type { ClientCommand } from 'shared'

export type InfoCommand = Extract<ClientCommand, { type: 'info:query' }>
