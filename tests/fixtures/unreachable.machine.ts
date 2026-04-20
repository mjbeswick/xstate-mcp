import { createMachine } from 'xstate'

export const unreachableMachine = createMachine({
  id: 'unreachable',
  initial: 'idle',
  states: {
    idle: {
      on: {
        GO: 'live',
      },
    },
    live: {},
    ghost: {},
  },
})
