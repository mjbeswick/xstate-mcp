export type StateType = 'atomic' | 'compound' | 'parallel' | 'final'

export interface Transition {
  event: string
  target: string | null
  guards: string[]
  actions: string[]
  description?: string
}

export interface StateNode {
  id: string
  type: StateType
  parent: string | null
  children: string[]
  transitions: Transition[]
  entry: string[]
  exit: string[]
  initialChild: string | null
  meta?: Record<string, unknown>
}

export interface MachineGraph {
  id: string
  filePath: string
  parsedAt: number
  states: Map<string, StateNode>
  guards: Set<string>
  actions: Set<string>
  actors: Set<string>
  definedGuards: Set<string>
  definedActions: Set<string>
  definedActors: Set<string>
  initialState: string
  machineIdsInFile: string[]
  dependencies: Set<string>
}

export interface MachineSummary {
  totalStates: number
  atomicStates: number
  parallelRegions: number
  totalTransitions: number
  guards: string[]
  actions: string[]
  actors: string[]
  unreachableStates: string[]
  undefinedGuards: string[]
  undefinedActions: string[]
  undefinedActors: string[]
}

export class ParseMachineError extends Error {
  readonly code = 'PARSE_ERROR'

  constructor(message: string) {
    super(message)
    this.name = 'ParseMachineError'
  }
}

export class MachineNotFoundError extends Error {
  readonly code = 'MACHINE_NOT_FOUND'

  constructor(filePath: string, machineId: string) {
    super(`Machine "${machineId}" was not found in ${filePath}.`)
    this.name = 'MachineNotFoundError'
  }
}

export class AmbiguousMachineSelectionError extends Error {
  readonly code = 'AMBIGUOUS_MACHINE_SELECTION'

  constructor(filePath: string, machineIds: string[]) {
    super(
      `Multiple machines were found in ${filePath}. Provide one of: ${machineIds.join(', ')}`,
    )
    this.name = 'AmbiguousMachineSelectionError'
  }
}

export function serializeGraph(graph: MachineGraph) {
  return {
    ...graph,
    states: Array.from(graph.states.values()),
    guards: Array.from(graph.guards.values()).sort(),
    actions: Array.from(graph.actions.values()).sort(),
    actors: Array.from(graph.actors.values()).sort(),
    definedGuards: Array.from(graph.definedGuards.values()).sort(),
    definedActions: Array.from(graph.definedActions.values()).sort(),
    definedActors: Array.from(graph.definedActors.values()).sort(),
    dependencies: Array.from(graph.dependencies.values()).sort(),
  }
}
