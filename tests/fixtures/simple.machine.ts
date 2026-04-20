import { createMachine } from 'xstate'

export const simpleMachine = createMachine({
  id: 'simpleFlow',
  initial: 'idle',
  states: {
    idle: {
      on: {
        START: {
          target: 'done',
        },
      },
    },
    done: {
      type: 'final',
    },
  },
})
