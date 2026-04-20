import { setup } from 'xstate'

const formSetup = setup({
  actions: {
    saveDraft: () => undefined,
  },
})

const editing = formSetup.createStateConfig({
  entry: { type: 'saveDraft' },
  on: {
    REVIEW: 'review',
  },
})

const review = formSetup.createStateConfig({
  on: {
    EDIT: 'editing',
    SUBMIT: 'submitted',
  },
})

export const formMachine = formSetup.createMachine({
  id: 'stateConfigMachine',
  initial: 'form',
  states: {
    form: {
      initial: 'editing',
      states: {
        editing,
        review,
        submitted: {
          type: 'final',
        },
      },
    },
  },
})
