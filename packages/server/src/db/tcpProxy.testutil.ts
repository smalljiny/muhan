/**
 * 끊었다 이을 수 있는 TCP 프록시 — 실제 드라이버로 DB 단절을 시험하는 대역.
 *
 * 127.0.0.1의 빈 포트에서 듣고 대상 포트로 그대로 넘긴다. 끊는 동안에도 듣는 포트는 닫지 않고 새 연결을
 * 받자마자 끊는다. 포트를 닫으면 다시 열 때 다른 프로세스가 차지했을 수 있다.
 */
import { connect, createServer, type AddressInfo, type Socket } from 'node:net'

export type TcpProxy = {
  /** 프록시가 듣는 포트. */
  readonly port: number
  /** 이어진 소켓을 모두 끊고, 새 연결은 받자마자 끊는다. */
  cut: () => void
  /** 새 연결을 다시 대상으로 잇는다. */
  restore: () => void
  /** 소켓을 모두 끊고 서버가 닫힐 때까지 기다린다. */
  close: () => Promise<void>
}

export async function createTcpProxy(targetPort: number): Promise<TcpProxy> {
  const host = '127.0.0.1'
  const sockets = new Set<Socket>()
  let isCut = false

  /** 소켓을 등록하고, 어느 쪽이 닫히든 짝도 닫는다. */
  const link = (socket: Socket, peer: Socket): void => {
    sockets.add(socket)
    // 끊을 때 나는 ECONNRESET 등은 시험이 만든 것이다. 뒤따르는 close가 정리한다.
    socket.on('error', () => undefined)
    socket.on('close', () => {
      sockets.delete(socket)
      peer.destroy()
    })
  }

  const server = createServer((inbound) => {
    if (isCut) {
      inbound.on('error', () => undefined)
      inbound.destroy()
      return
    }
    const outbound = connect(targetPort, host)
    link(inbound, outbound)
    link(outbound, inbound)
    inbound.pipe(outbound)
    outbound.pipe(inbound)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, host, resolve)
  })

  const destroyAll = (): void => {
    for (const socket of sockets) socket.destroy()
  }

  return {
    port: (server.address() as AddressInfo).port,
    cut: () => {
      isCut = true
      destroyAll()
    },
    restore: () => {
      isCut = false
    },
    close: async () => {
      isCut = true
      destroyAll()
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)))
      })
    },
  }
}
