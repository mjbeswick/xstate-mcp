#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

import {
  findEventHandlers,
  findUndefinedActions,
  findUndefinedActors,
  findUndefinedGuards,
  findUnreachableStates,
  getAncestors,
  getSubtree,
  getTransitionsFrom,
  getTransitionsInto,
  summariseMachine,
} from './analysis/index.js'
import { graphCache } from './cache.js'
import { serializeGraph } from './types.js'

const server = new McpServer({
  name: 'xstate-analyser',
  version: '0.1.0',
})

const machineArgs = {
  filePath: z.string(),
  machineId: z.string().optional(),
}

server.tool(
  'analyse_machine',
  'Summarise a parsed XState machine.',
  machineArgs,
  async ({ filePath, machineId }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text(summariseMachine(graph))
  },
)

server.tool(
  'get_state',
  'Return a single normalized state node.',
  { ...machineArgs, stateId: z.string() },
  async ({ filePath, machineId, stateId }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text(graph.states.get(stateId) ?? null)
  },
)

server.tool(
  'get_transitions_from',
  'List transitions originating from a state.',
  { ...machineArgs, stateId: z.string() },
  async ({ filePath, machineId, stateId }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text(getTransitionsFrom(graph, stateId))
  },
)

server.tool(
  'get_transitions_into',
  'List transitions targeting a state.',
  { ...machineArgs, stateId: z.string() },
  async ({ filePath, machineId, stateId }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text(getTransitionsInto(graph, stateId))
  },
)

server.tool(
  'get_ancestors',
  'List the ancestor chain of a state.',
  { ...machineArgs, stateId: z.string() },
  async ({ filePath, machineId, stateId }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text(getAncestors(graph, stateId))
  },
)

server.tool(
  'find_unreachable_states',
  'Find unreachable states in a machine.',
  machineArgs,
  async ({ filePath, machineId }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text(findUnreachableStates(graph))
  },
)

server.tool(
  'find_event_handlers',
  'Find states that handle a given event.',
  { ...machineArgs, event: z.string() },
  async ({ filePath, machineId, event }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text(findEventHandlers(graph, event))
  },
)

server.tool(
  'find_undefined_implementations',
  'List referenced guards, actions, and actors that are not defined in setup.',
  machineArgs,
  async ({ filePath, machineId }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text({
      guards: findUndefinedGuards(graph),
      actions: findUndefinedActions(graph),
      actors: findUndefinedActors(graph),
    })
  },
)

server.tool(
  'validate_machine',
  'Return an aggregated validation result for the selected machine.',
  machineArgs,
  async ({ filePath, machineId }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text({
      summary: summariseMachine(graph),
      machineIdsInFile: graph.machineIdsInFile,
      filePath: graph.filePath,
    })
  },
)

server.tool(
  'get_subtree',
  'Return the normalized subgraph for a state.',
  { ...machineArgs, stateId: z.string() },
  async ({ filePath, machineId, stateId }) => {
    const graph = await graphCache.get(filePath, machineId)
    return text(serializeGraph(getSubtree(graph, stateId)))
  },
)

server.tool(
  'list_states',
  'List all state identifiers in a machine.',
  { ...machineArgs, filter: z.enum(['atomic', 'compound', 'parallel', 'final']).optional() },
  async ({ filePath, machineId, filter }) => {
    const graph = await graphCache.get(filePath, machineId)
    const stateIds = Array.from(graph.states.values())
      .filter((state) => !filter || state.type === filter)
      .map((state) => state.id)
    return text(stateIds)
  },
)

server.tool(
  'invalidate_cache',
  'Invalidate the cached graph for one file or all files.',
  { filePath: z.string().optional() },
  async ({ filePath }) => {
    graphCache.invalidate(filePath)
    return text({ ok: true })
  },
)

function text(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  }
}

const transport = new StdioServerTransport()
await server.connect(transport)
