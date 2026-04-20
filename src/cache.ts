import chokidar, { FSWatcher } from 'chokidar'

import { parseMachines } from './parser/index.js'
import {
  AmbiguousMachineSelectionError,
  MachineGraph,
  MachineNotFoundError,
} from './types.js'

export class GraphCache {
  private cache = new Map<string, MachineGraph[]>()
  private pending = new Map<string, Promise<MachineGraph[]>>()
  private watcher: FSWatcher

  constructor() {
    this.watcher = chokidar.watch([], { ignoreInitial: true })
    this.watcher.on('change', (filePath) => this.invalidate(filePath))
    this.watcher.on('unlink', (filePath) => this.invalidate(filePath))
  }

  async getFile(filePath: string): Promise<MachineGraph[]> {
    if (this.cache.has(filePath)) {
      return this.cache.get(filePath)!
    }

    if (this.pending.has(filePath)) {
      return this.pending.get(filePath)!
    }

    const pending = parseMachines(filePath).then((graphs) => {
      this.cache.set(filePath, graphs)
      this.pending.delete(filePath)
      this.watcher.add(filePath)
      for (const graph of graphs) {
        this.watcher.add(Array.from(graph.dependencies.values()))
      }
      return graphs
    })

    this.pending.set(filePath, pending)
    return pending
  }

  async get(filePath: string, machineId?: string): Promise<MachineGraph> {
    const graphs = await this.getFile(filePath)

    if (machineId) {
      const match = graphs.find((graph) => graph.id === machineId)
      if (!match) {
        throw new MachineNotFoundError(filePath, machineId)
      }
      return match
    }

    if (graphs.length > 1) {
      throw new AmbiguousMachineSelectionError(filePath, graphs.map((graph) => graph.id))
    }

    return graphs[0]
  }

  invalidate(filePath?: string) {
    if (!filePath) {
      this.cache.clear()
      return
    }

    this.cache.delete(filePath)
  }
}

export const graphCache = new GraphCache()
