import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { parseMachine, parseMachines } from '../src/parser/index.js'

const fixture = (name: string) => path.join(process.cwd(), 'tests', 'fixtures', name)

describe('parseMachines', () => {
  it('parses a simple inline machine', async () => {
    const graph = await parseMachine(fixture('simple.machine.ts'))

    expect(graph.id).toBe('simpleFlow')
    expect(graph.initialState).toBe('idle')
    expect(Array.from(graph.states.keys())).toEqual(['idle', 'done'])
    expect(graph.states.get('idle')?.transitions[0]?.target).toBe('done')
  })

  it('supports multiple machines per file with explicit selection', async () => {
    const graphs = await parseMachines(fixture('multi.machine.ts'))

    expect(graphs).toHaveLength(2)
    expect(graphs.map((graph) => graph.id)).toEqual(['alpha', 'beta'])

    const beta = await parseMachine(fixture('multi.machine.ts'), 'beta')
    expect(beta.initialState).toBe('running')
  })

  it('resolves imported configs and setup implementations', async () => {
    const graph = await parseMachine(fixture('imported.machine.ts'))

    expect(graph.actions.has('trackEvent')).toBe(true)
    expect(graph.guards.has('canProceed')).toBe(true)
    expect(graph.definedActions.has('trackEvent')).toBe(true)
    expect(graph.definedGuards.has('canProceed')).toBe(true)
  })

  it('handles child states created with createStateConfig', async () => {
    const graph = await parseMachine(fixture('create-state-config.machine.ts'))

    expect(Array.from(graph.states.keys())).toEqual([
      'form',
      'form.editing',
      'form.review',
      'form.submitted',
    ])
    expect(graph.states.get('form')?.initialChild).toBe('form.editing')
    expect(graph.states.get('form.editing')?.transitions[0]?.target).toBe('form.review')
    expect(graph.actions.has('saveDraft')).toBe(true)
  })

  it('collects implementations from createMachine options', async () => {
    const graph = await parseMachine(fixture('complex.machine.ts'))

    expect(graph.definedActions.has('setUser')).toBe(true)
    expect(graph.definedActions.has('appendItems')).toBe(true)
    expect(graph.definedGuards.has('isValidCredentials')).toBe(true)
    expect(graph.definedActors.has('verifyCredentials')).toBe(true)
  })

  it('parses invoke completion transitions', async () => {
    const graph = await parseMachine(fixture('complex.machine.ts'))

    expect(graph.states.get('loading')?.transitions).toContainEqual({
      event: 'onDone',
      target: 'dashboard',
      guards: [],
      actions: ['setItems'],
      description: undefined,
    })
    expect(graph.states.get('auth.verifying')?.transitions).toContainEqual({
      event: 'onError',
      target: 'auth.error',
      guards: [],
      actions: ['setError'],
      description: undefined,
    })
  })
})
