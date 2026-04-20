import { setup } from 'xstate'

export const appSetup = setup({
  actions: {
    trackEvent: () => undefined,
  },
  guards: {
    canProceed: () => true,
  },
  actors: {
    worker: {} as never,
  },
})

export const importedConfig = {
  id: 'imported',
  initial: 'draft',
  states: {
    draft: {
      entry: { type: 'trackEvent' },
      on: {
        SUBMIT: {
          target: 'submitted',
          guard: { type: 'canProceed' },
        },
      },
    },
    submitted: {
      type: 'final',
    },
  },
} as const
