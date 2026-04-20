# XState MCP

A local Model Context Protocol (MCP) server for inspecting XState v5 machines without forcing coding agents to read the full source file every time.

It parses machine definitions into a normalized graph and exposes targeted tools for questions like:

- Which states are unreachable?
- What transitions leave or enter this state?
- Which guards, actions, or actors are referenced but not defined?
- What does this subtree of the machine look like?
- Which states handle a specific event?

This makes the project especially useful for agentic coding workflows in tools like Claude Code, Cursor, and GitHub Copilot.

---

## Why this exists

State machines are excellent for product logic, but they are often expensive for agents to work with directly:

- machine files can be long and deeply nested
- transitions may be spread across many states
- actions, guards, and actors may be defined elsewhere
- every raw-source re-read consumes context and tokens

This MCP shifts the workflow from:

> “Load the whole machine and infer structure from source”

to:

> “Ask the machine for the exact structural answer you need”

Instead of sending hundreds or thousands of lines of XState code into context, an agent can request a compact summary, a single state, or a focused subgraph.

---

## How it speeds agents and reduces token usage

### Faster agent workflows

With this MCP, an agent can:

1. inspect the machine structure directly
2. identify the impacted states quickly
3. validate guards/actions/actors without manual tracing
4. avoid repeatedly loading the full source file

That usually means:

- less exploration time
- smaller prompts
- fewer redundant reads
- more reliable edits around complex flows

### Estimated token savings

This depends on machine size, but a reasonable estimate is:

- **small machines:** around **30% to 60%** fewer state-machine-related tokens
- **medium machines:** around **60% to 85%** fewer tokens
- **large nested machines:** often **70% to 95%** fewer tokens

Why the range is large:

- a full machine file might cost several thousand to tens of thousands of tokens once imports and surrounding code are included
- a targeted MCP response is often only a few dozen lines of JSON

So if an agent would normally pull in a 500-line machine several times during a task, this server can plausibly cut that portion of context usage by **multiple times over**.

> These numbers are informed estimates, not a benchmark yet.

---

## Can it help with correct event and context types?

**Partly today, and potentially much more with a type-aware extension.**

Right now, the MCP helps agents use the correct machine structure by exposing:

- valid state IDs
- transition paths
- handled event names
- referenced guards, actions, and actors
- validation signals such as unreachable states or missing implementations

That already reduces common agent mistakes, because the agent can reason against the machine graph instead of guessing from raw source.

However, the current implementation does **not yet fully expose TypeScript-level schemas** for:

- context shape
- event payload fields
- action parameter types
- actor input/output types

Since the project already uses ts-morph, this is very feasible to add. A next iteration could inspect XState v5 type declarations from `setup({ types: ... })` and expose tools such as:

- `get_context_type`
- `get_event_type`
- `list_event_payloads`
- `validate_action_params`

That would let agents not only find the right state or event name, but also use the right payload keys and context fields when editing code.

### Suggested implementation plan

A practical way to add this is in four phases:

#### Phase 1: extract declared machine types

Read XState v5 type declarations from patterns such as `setup({ types: ... })` and collect:

- context type
- event union type
- input and output types
- action and guard parameter types where statically available

#### Phase 2: normalize type information

Convert those TypeScript declarations into a compact MCP-friendly model, for example:

- context field names and primitive/object shapes
- event names mapped to payload fields
- action names mapped to expected params
- guard names mapped to expected params

The goal is not to dump raw TypeScript, but to produce small structured answers that agents can use directly.

#### Phase 3: expose new tools

Add focused tools such as:

- `get_context_type`
- `get_event_type`
- `list_events`
- `list_event_payloads`
- `get_action_params`
- `get_guard_params`

These should return concise JSON so an agent can ask exactly one question instead of loading a full machine file.

#### Phase 4: add validation and autofix guidance

Use the extracted type info to power checks like:

- event payload missing required fields
- wrong context field names in updates
- invalid action parameter usage
- likely misspelled event names

This would make the MCP useful not just for inspection, but for preventing incorrect edits before they happen.

### Design notes

To keep token usage low, the server should:

- prefer summaries over raw type source
- return only the requested event or action shape
- cache extracted type metadata alongside the machine graph
- expose simplified schemas when full TypeScript is too large

### Expected outcome

After this extension, an agent should be able to answer questions like:

- “What fields does the `SUBMIT` event require?”
- “Is `context.customerId` a valid field here?”
- “What params does the `trackEvent` action expect?”

That would materially improve edit accuracy for XState-heavy codebases.

---

## What the server provides

### Analysis tools

The current server exposes tools for:

- `analyse_machine`
- `get_state`
- `get_transitions_from`
- `get_transitions_into`
- `get_subtree`
- `get_ancestors`
- `find_unreachable_states`
- `find_undefined_implementations`
- `find_event_handlers`
- `validate_machine`
- `list_states`
- `invalidate_cache`

### What is extracted

For each machine, the parser builds a graph including:

- state IDs
- parent/child relationships
- transition targets
- guards
- actions
- actors
- initial state information
- machine IDs when multiple machines exist in one file

### Supported patterns

The current implementation supports:

- XState v5 `createMachine(...)`
- XState v5 `setup({...}).createMachine(...)`
- inline machine configs
- imported or referenced config objects that can be statically resolved
- nested compound states
- parallel and final states
- transitions from `on`, `always`, `after`, `onDone`, and `onError`
- multiple machines in a single file via optional `machineId`
- cache invalidation when watched files change

---

## Project structure

```text
xstate-mcp/
├── src/
│   ├── index.ts
│   ├── cache.ts
│   ├── types.ts
│   ├── analysis/
│   │   └── index.ts
│   └── parser/
│       └── index.ts
├── tests/
│   ├── analysis.test.ts
│   ├── parser.test.ts
│   └── fixtures/
├── package.json
└── tsconfig.json
```

---

## Getting started

### 1. Install dependencies

```bash
npm install
```

### 2. Build the server

```bash
npm run build
```

### 3. Run it locally

Development mode:

```bash
npm run dev
```

Built mode:

```bash
node dist/index.js
```

---

## MCP client configuration

A project-level MCP config can point your client at the built server:

```json
{
  "mcpServers": {
    "xstate-analyser": {
      "command": "node",
      "args": ["./dist/index.js"]
    }
  }
}
```

This repository already includes that configuration in the project root.

---

## Example use cases for agents

An agent working on a checkout flow could ask:

- summarize the machine
- show all states reachable from `checkout.payment`
- list every handler for `SUBMIT_ORDER`
- find undefined guards or actions before making changes
- validate whether a state is unreachable after a refactor

That is much cheaper and safer than pasting the entire machine into the conversation.

---

## Development commands

```bash
npm test
npm run build
npm run dev
```

---

## Current validation status

The implementation currently has:

- parser coverage for representative fixtures
- analysis unit tests
- passing build
- passing test suite

---

## Limitations and future improvements

A few things to keep in mind:

- this is a static analyzer, so heavily dynamic machine construction may not resolve cleanly
- some advanced cross-file composition patterns may need deeper graph merging in the future
- token savings are estimated and should be benchmarked with real agent sessions

Potential future work:

- richer subtree serialization for edit suggestions
- more detailed source-location reporting
- performance benchmarks on large machine files
- explicit token-savings measurements across real workflows

---

## Summary

XState MCP turns state machines into a queryable interface for coding agents.

That helps agents:

- work faster
- stay focused
- use less context
- spend fewer tokens understanding state-heavy codebases

If your workflow includes large XState machines, this can make agent assistance noticeably cheaper and more effective.
# xstate-mcp
# xstate-mcp
