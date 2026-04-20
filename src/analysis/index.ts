import { MachineGraph, MachineSummary, Transition } from '../types.js'

export function findUndefinedGuards(graph: MachineGraph): string[] {
  return difference(graph.guards, graph.definedGuards)
}

export function findUndefinedActions(graph: MachineGraph): string[] {
  return difference(graph.actions, graph.definedActions)
}

export function findUndefinedActors(graph: MachineGraph): string[] {
  return difference(graph.actors, graph.definedActors)
}

export function getTransitionsFrom(graph: MachineGraph, stateId: string): Transition[] {
  return graph.states.get(stateId)?.transitions ?? []
}

export function getTransitionsInto(graph: MachineGraph, stateId: string): Transition[] {
  const matches: Transition[] = []

  for (const node of graph.states.values()) {
    for (const transition of node.transitions) {
      if (transition.target === stateId) {
        matches.push(transition)
      }
    }
  }

  return matches
}

export function getSubtree(graph: MachineGraph, stateId: string): MachineGraph {
  const state = graph.states.get(stateId)
  if (!state) {
    throw new Error(`Unknown state: ${stateId}`)
  }

  const subtreeStates = new Map<string, typeof state>()
  const queue = [stateId]

  while (queue.length > 0) {
    const currentId = queue.shift()!
    const current = graph.states.get(currentId)
    if (!current || subtreeStates.has(currentId)) {
      continue
    }

    subtreeStates.set(currentId, current)
    queue.push(...current.children)
  }

  return {
    ...graph,
    states: subtreeStates,
    initialState: stateId,
  }
}

export function getAncestors(graph: MachineGraph, stateId: string): string[] {
  const ancestors: string[] = []
  let current = graph.states.get(stateId)

  while (current?.parent) {
    ancestors.push(current.parent)
    current = graph.states.get(current.parent)
  }

  return ancestors
}

export function getParallelRegions(graph: MachineGraph): string[][] {
  return Array.from(graph.states.values())
    .filter((state) => state.type === 'parallel')
    .map((state) => state.children)
}

export function getStateDepth(graph: MachineGraph, stateId: string): number {
  return getAncestors(graph, stateId).length
}

export function findEventHandlers(graph: MachineGraph, event: string): string[] {
  return Array.from(graph.states.values())
    .filter((state) => state.transitions.some((transition) => transition.event === event))
    .map((state) => state.id)
}

export function findUnreachableStates(graph: MachineGraph): string[] {
  if (!graph.initialState) {
    return Array.from(graph.states.keys())
  }

  const visited = new Set<string>()
  const queue = [graph.initialState]

  while (queue.length > 0) {
    const currentId = queue.shift()!
    if (visited.has(currentId)) {
      continue
    }

    visited.add(currentId)
    const current = graph.states.get(currentId)
    if (!current) {
      continue
    }

    if (current.initialChild) {
      queue.push(current.initialChild)
    }

    if (current.type === 'parallel') {
      queue.push(...current.children)
    }

    for (const transition of current.transitions) {
      if (transition.target) {
        queue.push(transition.target)
      }
    }
  }

  return Array.from(graph.states.keys()).filter((stateId) => !visited.has(stateId))
}

export function summariseMachine(graph: MachineGraph): MachineSummary {
  const states = Array.from(graph.states.values())

  return {
    totalStates: states.length,
    atomicStates: states.filter((state) => state.type === 'atomic').length,
    parallelRegions: states.filter((state) => state.type === 'parallel').length,
    totalTransitions: states.reduce((count, state) => count + state.transitions.length, 0),
    guards: Array.from(graph.guards.values()).sort(),
    actions: Array.from(graph.actions.values()).sort(),
    actors: Array.from(graph.actors.values()).sort(),
    unreachableStates: findUnreachableStates(graph),
    undefinedGuards: findUndefinedGuards(graph),
    undefinedActions: findUndefinedActions(graph),
    undefinedActors: findUndefinedActors(graph),
  }
}

function difference(left: Set<string>, right: Set<string>): string[] {
  return Array.from(left.values())
    .filter((value) => !right.has(value))
    .sort()
}
