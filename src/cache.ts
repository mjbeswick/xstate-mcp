import chokidar, { FSWatcher } from 'chokidar'
import fg from 'fast-glob'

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
  private machineIdIndex = new Map<string, string>()

  constructor() {
    this.watcher = chokidar.watch([], { ignoreInitial: true })
    this.watcher.on('change', (filePath) => this.invalidate(filePath))
    this.watcher.on('unlink', (filePath) => this.invalidate(filePath))
  }

  async scanProject(cwd: string): Promise<Record<string, string>> {
    const files = await fg(['**/*.ts', '**/*.js'], {
      cwd,
      absolute: true,
      ignore: ['**/node_modules/**', '**/dist/**', '**/*.d.ts']
    })
    
    await Promise.all(
      files.map(async (file) => {
        try {
          // Attempt to parse, ignoring ParseMachineErrors
          const pending = parseMachines(file).then((graphs) => {
            this.cache.set(file, graphs)
            this.pending.delete(file)
            this.watcher.add(file)
            for (const graph of graphs) {
              if (graph.id) this.machineIdIndex.set(graph.id, file)
              this.watcher.add(Array.from(graph.dependencies.values()))
            }
            return graphs
          })
          this.pending.set(file, pending)
          await pending
        } catch (e) {
          this.pending.delete(file)
        }
      })
    )
    
    return Object.fromEntries(this.machineIdIndex.entries())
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
        if (graph.id) this.machineIdIndex.set(graph.id, filePath)
        this.watcher.add(Array.from(graph.dependencies.values()))
      }
      return graphs
    })

    this.pending.set(filePath, pending)
    return pending
  }

  async get(filePath?: string, machineId?: string): Promise<MachineGraph> {
    if (!filePath) {
      if (!machineId) {
        throw new Error('Must provide either a filePath or machineId')
      }
      const indexedPath = this.machineIdIndex.get(machineId)
      if (indexedPath) {
        filePath = indexedPath
      } else {
        throw new Error(`Machine ID "${machineId}" not found in index. Try running scan_workspace first, or provide a filePath.`)
      }
    }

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
      this.machineIdIndex.clear()
      return
    }

    this.cache.delete(filePath)
    
    for (const [id, fp] of this.machineIdIndex.entries()) {
      if (fp === filePath) {
        this.machineIdIndex.delete(id)
      }
    }
  }
}

export const graphCache = new GraphCache()
