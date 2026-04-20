import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  findUnreachableStates,
  summariseMachine,
} from '../src/analysis/index.js'
import { parseMachine } from '../src/parser/index.js'

const fixture = (name: string) => path.join(process.cwd(), 'tests', 'fixtures', name)

describe('analysis helpers', () => {
  it('finds unreachable states', async () => {
    const graph = await parseMachine(fixture('unreachable.machine.ts'))

    expect(findUnreachableStates(graph)).toEqual(['ghost'])
  })

  it('summarises a machine graph', async () => {
    const graph = await parseMachine(fixture('multi.machine.ts'), 'alpha')
    const summary = summariseMachine(graph)

    expect(summary.totalStates).toBe(3)
    expect(summary.totalTransitions).toBe(2)
    expect(summary.undefinedActions).toEqual([])
  })
})
