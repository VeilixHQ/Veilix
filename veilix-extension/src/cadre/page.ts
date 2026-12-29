import type { FromFrame, Inserted, Stake, Task, ToFrame } from '../lib/frame.ts'
import type { PageRequest, Replies } from '../lib/messages.ts'
import type { Result } from '../lib/types.ts'

export class Page {
  private readonly port: MessagePort
  private readonly waiting = new Map<number, (value: unknown) => void>()
  private last = 0

  constructor(port: MessagePort, receive: (message: ToFrame) => void) {
    this.port = port
    port.onmessage = event => {
      const message = event.data as ToFrame
      if (message.type !== 'answer') return receive(message)
      this.waiting.get(message.id)?.(message.value)
      this.waiting.delete(message.id)
    }
  }

  post(message: FromFrame): void {
    this.port.postMessage(message)
  }

  private run<T>(task: Task): Promise<T> {
    const id = ++this.last
    return new Promise(resolve => {
      this.waiting.set(id, resolve as (value: unknown) => void)
      this.post({ type: 'task', id, task })
    })
  }

  ask<T extends PageRequest>(message: T): Promise<Result<Replies[T['type']]>> {
    return this.run({ kind: 'ask', message })
  }

  clear(stake: Stake): Promise<boolean> {
    return this.run({ kind: 'clear', stake })
  }

  insert(field: number, address: string, { vacant = false, foreign = false } = {}): Promise<Inserted> {
    return this.run({ kind: 'insert', field, address, vacant, foreign })
  }

  undo(insertion: number): Promise<boolean> {
    return this.run({ kind: 'undo', insertion })
  }

  holds(field: number, address: string): Promise<boolean> {
    return this.run({ kind: 'holds', field, address })
  }
}
