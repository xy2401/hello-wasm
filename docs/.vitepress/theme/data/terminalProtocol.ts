import type { ITerminalAddon } from '@xterm/xterm'

interface TerminalSettings {
  iflag: number
  oflag: number
  cflag: number
  lflag: number
  cc: number[]
}

interface Slave {
  ioctl(action: 'TCGETS'): TerminalSettings
  ioctl(action: 'TCSETS', settings: TerminalSettings): void
}

interface TerminalProtocol {
  openpty(): { master: ITerminalAddon; slave: Slave }
  TtyServer: new (slave: Slave) => { start(worker: Worker): void; stop?(): void }
  Termios: new (input: number, output: number, control: number, local: number, cc: number[]) => TerminalSettings
}

const requests = new Map<string, Promise<TerminalProtocol>>()

// All workbenches on one site use the same PTY library. An existing DOM tag
// alone cannot distinguish success, an in-flight request and a failed load.
export function loadTerminalProtocol(url: string): Promise<TerminalProtocol> {
  const current = requests.get(url)
  if (current) return current
  const script = document.createElement('script')
  script.src = url
  const request = new Promise<TerminalProtocol>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('终端协议脚本加载超时。'))
    }, 30000)
    const cleanup = () => {
      clearTimeout(timer)
      script.onload = script.onerror = null
    }
    script.onerror = () => {
      cleanup()
      reject(new Error(`终端协议脚本加载失败：${url}`))
    }
    script.onload = () => {
      cleanup()
      const { openpty, TtyServer, Termios } = window as Window & Partial<TerminalProtocol>
      if (typeof openpty !== 'function' || typeof TtyServer !== 'function' || typeof Termios !== 'function') {
        reject(new Error('终端协议组件未正确初始化。'))
        return
      }
      resolve({ openpty, TtyServer, Termios })
    }
    try {
      document.head.appendChild(script)
    } catch (error) {
      cleanup()
      reject(error)
    }
  }).catch(error => {
    requests.delete(url)
    script.remove()
    throw error
  })
  requests.set(url, request)
  return request
}
