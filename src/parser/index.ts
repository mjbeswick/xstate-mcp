import path from 'node:path'
import {
  CallExpression,
  Expression,
  Node,
  ObjectLiteralExpression,
  Project,
  SourceFile,
  SyntaxKind,
} from 'ts-morph'

import {
  AmbiguousMachineSelectionError,
  MachineGraph,
  MachineNotFoundError,
  ParseMachineError,
  StateNode,
  StateType,
  Transition,
} from '../types.js'

const project = new Project({
  compilerOptions: {
    target: 99, // ESNext
    module: 99, // ESNext
    moduleResolution: 2, // Node
    allowJs: true,
    esModuleInterop: true,
    allowSyntheticDefaultImports: true,
    strict: false,
    skipLibCheck: true,
  },
  skipAddingFilesFromTsConfig: true,
})

export async function parseMachines(filePath: string): Promise<MachineGraph[]> {
  const sourceFile = getSourceFile(filePath)
  const calls = sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter(isCreateMachineCall)

  const graphs = calls.map((call, index) => buildGraph(call, sourceFile, index))
  const machineIds = graphs.map((graph) => graph.id)

  for (const graph of graphs) {
    graph.machineIdsInFile = machineIds
  }

  return graphs
}

export async function parseMachine(
  filePath: string,
  machineId?: string,
): Promise<MachineGraph> {
  const graphs = await parseMachines(filePath)

  if (graphs.length === 0) {
    throw new ParseMachineError(`No createMachine() call was found in ${filePath}.`)
  }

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

function getSourceFile(filePath: string): SourceFile {
  const normalizedPath = path.resolve(filePath)
  const existing = project.getSourceFile(normalizedPath)

  if (existing) {
    existing.refreshFromFileSystemSync()
    return existing
  }

  return project.addSourceFileAtPath(normalizedPath)
}

function isCreateMachineCall(call: CallExpression): boolean {
  return isNamedCall(call, 'createMachine')
}

function isCreateStateConfigCall(call: CallExpression): boolean {
  return isNamedCall(call, 'createStateConfig')
}

function isNamedCall(call: CallExpression, methodName: string): boolean {
  const expression = call.getExpression()

  if (Node.isIdentifier(expression)) {
    return expression.getText() === methodName
  }

  return Node.isPropertyAccessExpression(expression) && expression.getName() === methodName
}

function buildGraph(
  call: CallExpression,
  sourceFile: SourceFile,
  index: number,
): MachineGraph {
  const configObject = resolveToObjectLiteral(getExpressionArgument(call, 0))

  if (!configObject) {
    throw new ParseMachineError(
      `Unable to statically resolve the createMachine config in ${sourceFile.getFilePath()}.`,
    )
  }

  const graph: MachineGraph = {
    id: getMachineId(call, configObject, index),
    filePath: sourceFile.getFilePath(),
    parsedAt: Date.now(),
    states: new Map<string, StateNode>(),
    guards: new Set<string>(),
    actions: new Set<string>(),
    actors: new Set<string>(),
    definedGuards: new Set<string>(),
    definedActions: new Set<string>(),
    definedActors: new Set<string>(),
    initialState: readStringProperty(configObject, 'initial') ?? '',
    machineIdsInFile: [],
    dependencies: new Set<string>([sourceFile.getFilePath()]),
  }

  const setupObject = resolveSetupObject(call)
  const machineOptionsObject = resolveToObjectLiteral(getExpressionArgument(call, 1))
  collectDefinitions(setupObject, 'guards', graph.definedGuards)
  collectDefinitions(setupObject, 'actions', graph.definedActions)
  collectDefinitions(setupObject, 'actors', graph.definedActors)
  collectDefinitions(machineOptionsObject, 'guards', graph.definedGuards)
  collectDefinitions(machineOptionsObject, 'actions', graph.definedActions)
  collectDefinitions(machineOptionsObject, 'actors', graph.definedActors)

  const statesObject = getObjectProperty(configObject, 'states')
  if (!statesObject) {
    throw new ParseMachineError(`Machine "${graph.id}" is missing a states object.`)
  }

  walkStates(statesObject, null, graph)

  if (!graph.initialState) {
    graph.initialState = Array.from(graph.states.keys())[0] ?? ''
  }

  return graph
}

function getMachineId(
  call: CallExpression,
  configObject: ObjectLiteralExpression,
  index: number,
): string {
  const explicitId = readStringProperty(configObject, 'id')
  if (explicitId) {
    return explicitId
  }

  const declaration = call.getFirstAncestorByKind(SyntaxKind.VariableDeclaration)
  if (declaration) {
    return declaration.getName()
  }

  return `machine-${index + 1}`
}

function resolveSetupObject(call: CallExpression): ObjectLiteralExpression | undefined {
  const expression = call.getExpression()

  if (!Node.isPropertyAccessExpression(expression)) {
    return undefined
  }

  const owner = resolveExpression(expression.getExpression())
  if (!owner || !Node.isCallExpression(owner)) {
    return undefined
  }

  const callee = owner.getExpression()
  if (Node.isIdentifier(callee) && callee.getText() === 'setup') {
    return resolveToObjectLiteral(getExpressionArgument(owner, 0))
  }

  return undefined
}

function walkStates(
  statesObject: ObjectLiteralExpression,
  parentId: string | null,
  graph: MachineGraph,
) {
  for (const property of statesObject.getProperties()) {
    const name = getObjectKeyName(property)
    if (!name) {
      continue
    }

    const configObject = getPropertyObjectValue(property)
    if (!configObject) {
      continue
    }

    const stateId = parentId ? `${parentId}.${name}` : name
    const childStates = getObjectProperty(configObject, 'states')
    const children = childStates
      ? childStates
          .getProperties()
          .map(getObjectKeyName)
          .filter((value): value is string => Boolean(value))
          .map((value) => `${stateId}.${value}`)
      : []

    const type = getStateType(configObject)
    const node: StateNode = {
      id: stateId,
      type,
      parent: parentId,
      children,
      transitions: [],
      entry: extractNamedRefs(getPropertyValue(configObject, 'entry')),
      exit: extractNamedRefs(getPropertyValue(configObject, 'exit')),
      initialChild: null,
      meta: undefined,
    }

    node.initialChild = resolveInitialChild(configObject, stateId)

    for (const action of node.entry) {
      graph.actions.add(action)
    }
    for (const action of node.exit) {
      graph.actions.add(action)
    }

    parseTransitions(configObject, node, graph)
    collectActors(configObject, graph)

    graph.states.set(stateId, node)

    if (childStates) {
      walkStates(childStates, stateId, graph)
    }
  }
}

function parseTransitions(
  configObject: ObjectLiteralExpression,
  node: StateNode,
  graph: MachineGraph,
) {
  const onObject = getObjectProperty(configObject, 'on')
  if (onObject) {
    for (const property of onObject.getProperties()) {
      const event = getObjectKeyName(property)
      const value = getPropertyValueFromProperty(property)
      if (event && value) {
        node.transitions.push(...normalizeTransitions(value, event, node.id, node.parent, graph))
      }
    }
  }

  const always = getPropertyValue(configObject, 'always')
  if (always) {
    node.transitions.push(...normalizeTransitions(always, '*', node.id, node.parent, graph))
  }

  const afterObject = getObjectProperty(configObject, 'after')
  if (afterObject) {
    for (const property of afterObject.getProperties()) {
      const delayKey = getObjectKeyName(property)
      const value = getPropertyValueFromProperty(property)
      if (delayKey && value) {
        node.transitions.push(
          ...normalizeTransitions(value, `after:${delayKey}`, node.id, node.parent, graph),
        )
      }
    }
  }

  const onDone = getPropertyValue(configObject, 'onDone')
  if (onDone) {
    node.transitions.push(...normalizeTransitions(onDone, 'onDone', node.id, node.parent, graph))
  }

  const onError = getPropertyValue(configObject, 'onError')
  if (onError) {
    node.transitions.push(...normalizeTransitions(onError, 'onError', node.id, node.parent, graph))
  }

  const invoke = getPropertyValue(configObject, 'invoke')
  if (invoke) {
    node.transitions.push(...extractInvokeTransitions(invoke, node.id, node.parent, graph))
  }
}

function extractInvokeTransitions(
  expression: Expression,
  stateId: string,
  parentId: string | null,
  graph: MachineGraph,
): Transition[] {
  const value = resolveExpression(expression)
  if (!value) {
    return []
  }

  if (Node.isArrayLiteralExpression(value)) {
    return value.getElements().flatMap((element) => {
      if (!Node.isExpression(element)) {
        return []
      }

      return extractInvokeTransitions(element, stateId, parentId, graph)
    })
  }

  if (!Node.isObjectLiteralExpression(value)) {
    return []
  }

  const transitions: Transition[] = []
  const onDone = getPropertyValue(value, 'onDone')
  if (onDone) {
    transitions.push(...normalizeTransitions(onDone, 'onDone', stateId, parentId, graph))
  }

  const onError = getPropertyValue(value, 'onError')
  if (onError) {
    transitions.push(...normalizeTransitions(onError, 'onError', stateId, parentId, graph))
  }

  return transitions
}

function normalizeTransitions(
  rawValue: Expression,
  event: string,
  stateId: string,
  parentId: string | null,
  graph: MachineGraph,
): Transition[] {
  const value = resolveExpression(rawValue)
  if (!value) {
    return []
  }

  if (Node.isArrayLiteralExpression(value)) {
    return value.getElements().flatMap((element) => {
      if (!Node.isExpression(element)) {
        return []
      }
      return normalizeTransitions(element, event, stateId, parentId, graph)
    })
  }

  if (Node.isStringLiteral(value) || Node.isNoSubstitutionTemplateLiteral(value)) {
    return [
      {
        event,
        target: resolveTarget(value.getLiteralText(), stateId, parentId),
        guards: [],
        actions: [],
      },
    ]
  }

  if (Node.isObjectLiteralExpression(value)) {
    const targetValue = readStringishExpression(getPropertyValue(value, 'target'))
    const guards = extractNamedRefs(getPropertyValue(value, 'guard')).concat(
      extractNamedRefs(getPropertyValue(value, 'cond')),
    )
    const actions = extractNamedRefs(getPropertyValue(value, 'actions'))

    for (const guard of guards) {
      graph.guards.add(guard)
    }
    for (const action of actions) {
      graph.actions.add(action)
    }

    return [
      {
        event,
        target: resolveTarget(targetValue, stateId, parentId),
        guards,
        actions,
        description: readStringProperty(value, 'description'),
      },
    ]
  }

  return []
}

function collectActors(configObject: ObjectLiteralExpression, graph: MachineGraph) {
  const invoke = getPropertyValue(configObject, 'invoke')
  if (!invoke) {
    return
  }

  for (const actor of extractInvokeSources(invoke)) {
    graph.actors.add(actor)
  }
}

function extractInvokeSources(expression: Expression): string[] {
  const value = resolveExpression(expression)
  if (!value) {
    return []
  }

  if (Node.isArrayLiteralExpression(value)) {
    return value.getElements().flatMap((element) => {
      if (!Node.isExpression(element)) {
        return []
      }
      return extractInvokeSources(element)
    })
  }

  if (Node.isObjectLiteralExpression(value)) {
    return extractNamedRefs(getPropertyValue(value, 'src'))
  }

  return []
}

function resolveInitialChild(
  configObject: ObjectLiteralExpression,
  stateId: string,
): string | null {
  const initial = readStringProperty(configObject, 'initial')
  return initial ? resolveTarget(initial, stateId, stateId) : null
}

function getStateType(configObject: ObjectLiteralExpression): StateType {
  const explicitType = readStringProperty(configObject, 'type')

  if (explicitType === 'parallel' || explicitType === 'final') {
    return explicitType
  }

  if (getObjectProperty(configObject, 'states')) {
    return 'compound'
  }

  return 'atomic'
}

function collectDefinitions(
  objectLiteral: ObjectLiteralExpression | undefined,
  propertyName: string,
  target: Set<string>,
) {
  const section = objectLiteral ? getObjectProperty(objectLiteral, propertyName) : undefined
  if (!section) {
    return
  }

  for (const property of section.getProperties()) {
    const name = getObjectKeyName(property)
    if (name) {
      target.add(name)
    }
  }
}

function getExpressionArgument(
  call: CallExpression,
  index: number,
): Expression | undefined {
  const argument = call.getArguments()[index]
  return argument && Node.isExpression(argument) ? argument : undefined
}

function resolveToObjectLiteral(
  expression: Expression | undefined,
): ObjectLiteralExpression | undefined {
  const value = resolveExpression(expression)

  if (!value) {
    return undefined
  }

  if (Node.isObjectLiteralExpression(value)) {
    return value
  }

  if (Node.isCallExpression(value) && isCreateStateConfigCall(value)) {
    return resolveToObjectLiteral(getExpressionArgument(value, 0))
  }

  return undefined
}

function resolveExpression(
  expression: Expression | undefined,
  visited = new Set<string>(),
): Expression | undefined {
  const current = unwrapExpression(expression)
  if (!current) {
    return undefined
  }

  if (Node.isIdentifier(current) || Node.isPropertyAccessExpression(current)) {
    const symbol = current.getSymbol()?.getAliasedSymbol?.() ?? current.getSymbol()
    const declarations = symbol?.getDeclarations() ?? []

    for (const declaration of declarations) {
      const resolved = resolveDeclarationExpression(declaration, visited)
      if (resolved) {
        return resolved
      }
    }
  }

  return current
}

function resolveDeclarationExpression(
  declaration: Node,
  visited: Set<string>,
): Expression | undefined {
  const key = `${declaration.getSourceFile().getFilePath()}:${declaration.getStart()}`
  if (visited.has(key)) {
    return undefined
  }
  visited.add(key)

  if (Node.isVariableDeclaration(declaration)) {
    return resolveExpression(declaration.getInitializer(), visited)
  }

  if (Node.isImportSpecifier(declaration)) {
    const symbol = declaration.getNameNode().getSymbol()?.getAliasedSymbol?.()
    for (const inner of symbol?.getDeclarations() ?? []) {
      const resolved = resolveDeclarationExpression(inner, visited)
      if (resolved) {
        return resolved
      }
    }
  }

  if (Node.isPropertyAssignment(declaration)) {
    return resolveExpression(declaration.getInitializer(), visited)
  }

  if (Node.isShorthandPropertyAssignment(declaration)) {
    const name = declaration.getName()
    const sourceFile = declaration.getSourceFile()
    const variableDeclaration = sourceFile.getVariableDeclaration(name)

    if (variableDeclaration) {
      return resolveExpression(variableDeclaration.getInitializer(), visited)
    }

    const importSpecifier = sourceFile
      .getImportDeclarations()
      .flatMap((importDeclaration) => importDeclaration.getNamedImports())
      .find((namedImport) => {
        return namedImport.getAliasNode()?.getText() === name || namedImport.getName() === name
      })

    if (importSpecifier) {
      return resolveDeclarationExpression(importSpecifier, visited)
    }

    return undefined
  }

  return undefined
}

function unwrapExpression(expression: Expression | undefined): Expression | undefined {
  let current = expression

  while (current) {
    if (
      Node.isAsExpression(current) ||
      Node.isSatisfiesExpression(current) ||
      Node.isParenthesizedExpression(current) ||
      Node.isNonNullExpression(current) ||
      Node.isTypeAssertion(current)
    ) {
      current = current.getExpression()
      continue
    }

    return current
  }

  return undefined
}

function getObjectProperty(
  objectLiteral: ObjectLiteralExpression,
  propertyName: string,
): ObjectLiteralExpression | undefined {
  return resolveToObjectLiteral(getPropertyValue(objectLiteral, propertyName))
}

function getPropertyValue(
  objectLiteral: ObjectLiteralExpression,
  propertyName: string,
): Expression | undefined {
  const property = objectLiteral.getProperty(propertyName)
  return property ? getPropertyValueFromProperty(property) : undefined
}

function getPropertyValueFromProperty(property: Node): Expression | undefined {
  if (Node.isPropertyAssignment(property)) {
    return property.getInitializer()
  }

  if (Node.isShorthandPropertyAssignment(property)) {
    return property.getNameNode()
  }

  return undefined
}

function getPropertyObjectValue(property: Node): ObjectLiteralExpression | undefined {
  return resolveToObjectLiteral(getPropertyValueFromProperty(property))
}

function getObjectKeyName(property: Node): string | undefined {
  if (
    Node.isPropertyAssignment(property) ||
    Node.isShorthandPropertyAssignment(property) ||
    Node.isMethodDeclaration(property)
  ) {
    return property.getName()
  }

  return undefined
}

function readStringProperty(
  objectLiteral: ObjectLiteralExpression,
  propertyName: string,
): string | undefined {
  return readStringishExpression(getPropertyValue(objectLiteral, propertyName))
}

function readStringishExpression(expression: Expression | undefined): string | undefined {
  const value = resolveExpression(expression)

  if (!value) {
    return undefined
  }

  if (Node.isStringLiteral(value) || Node.isNoSubstitutionTemplateLiteral(value)) {
    return value.getLiteralText()
  }

  if (Node.isNumericLiteral(value)) {
    return value.getText()
  }

  if (Node.isIdentifier(value)) {
    return value.getText()
  }

  return undefined
}

function extractNamedRefs(expression: Expression | undefined): string[] {
  const value = resolveExpression(expression)
  if (!value) {
    return []
  }

  if (Node.isArrayLiteralExpression(value)) {
    return value.getElements().flatMap((element) => {
      if (!Node.isExpression(element)) {
        return []
      }
      return extractNamedRefs(element)
    })
  }

  if (Node.isStringLiteral(value) || Node.isNoSubstitutionTemplateLiteral(value)) {
    return [value.getLiteralText()]
  }

  if (Node.isIdentifier(value)) {
    const text = value.getText()
    return text === 'undefined' ? [] : [text]
  }

  if (Node.isPropertyAccessExpression(value)) {
    return [value.getName()]
  }

  if (Node.isObjectLiteralExpression(value)) {
    const typeRef = readStringProperty(value, 'type')
    return typeRef ? [typeRef] : []
  }

  return []
}

function resolveTarget(
  target: string | undefined,
  stateId: string,
  parentId: string | null,
): string | null {
  if (!target) {
    return null
  }

  if (target.startsWith('#')) {
    return target.slice(1)
  }

  if (target.startsWith('.')) {
    return `${stateId}.${target.slice(1)}`
  }

  if (target.includes('.')) {
    return target
  }

  return parentId ? `${parentId}.${target}` : target
}
