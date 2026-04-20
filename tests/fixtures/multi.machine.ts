import { createMachine, setup } from 'xstate'

const flowSetup = setup({
  actions: {
    trackEvent: () => undefined,
  },
  guards: {
    canProceed: () => true,
  },
})

export const alphaMachine = flowSetup.createMachine({
  id: 'alpha',
  initial: 'idle',
  states: {
    idle: {
      on: {
        NEXT: {
          target: 'review',
          actions: { type: 'trackEvent' },
          guard: { type: 'canProceed' },
        },
      },
    },
    review: {
      on: {
        FINISH: 'done',
      },
    },
    done: {
      type: 'final',
    },
  },
})

export const betaMachine = createMachine({
  id: 'beta',
  initial: 'running',
  states: {
    running: {},
  },
})
