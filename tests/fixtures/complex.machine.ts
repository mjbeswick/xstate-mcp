import { createMachine, assign } from 'xstate'

export const complexMachine = createMachine({
  id: 'complex',
  initial: 'idle',
  context: {
    count: 0,
    user: null,
    items: [],
    error: null,
  },
  states: {
    idle: {
      on: {
        START: 'loading',
        LOGIN: 'auth',
      },
    },
    auth: {
      initial: 'login',
      states: {
        login: {
          on: {
            SUBMIT: {
              target: 'verifying',
              guard: 'isValidCredentials',
            },
            CANCEL: '#complex.idle',
          },
        },
        verifying: {
          invoke: {
            src: 'verifyCredentials',
            onDone: {
              target: 'authenticated',
              actions: 'setUser',
            },
            onError: {
              target: 'error',
              actions: 'setError',
            },
          },
        },
        authenticated: {
          type: 'final',
        },
        error: {
          on: {
            RETRY: 'login',
          },
        },
      },
      onDone: 'dashboard',
    },
    loading: {
      invoke: {
        src: 'loadData',
        onDone: {
          target: 'dashboard',
          actions: 'setItems',
        },
        onError: 'error',
      },
    },
    dashboard: {
      type: 'parallel',
      states: {
        navigation: {
          initial: 'home',
          states: {
            home: {
              on: {
                GO_TO_PROFILE: 'profile',
                GO_TO_SETTINGS: 'settings',
              },
            },
            profile: {
              on: {
                GO_TO_HOME: 'home',
                EDIT_PROFILE: 'editing',
              },
            },
            editing: {
              on: {
                SAVE: {
                  target: 'profile',
                  actions: 'saveProfile',
                  guard: 'isValidProfile',
                },
                CANCEL: 'profile',
              },
            },
            settings: {
              on: {
                GO_TO_HOME: 'home',
                UPDATE_SETTINGS: {
                  actions: 'updateSettings',
                  guard: 'isValidSettings',
                },
              },
            },
          },
        },
        data: {
          initial: 'idle',
          states: {
            idle: {
              on: {
                FETCH_DATA: 'fetching',
              },
            },
            fetching: {
              invoke: {
                src: 'fetchItems',
                onDone: {
                  target: 'loaded',
                  actions: 'appendItems',
                },
                onError: 'failed',
              },
            },
            loaded: {
              on: {
                REFRESH: 'fetching',
                CLEAR: {
                  target: 'idle',
                  actions: 'clearItems',
                },
              },
            },
            failed: {
              on: {
                RETRY: 'fetching',
              },
            },
          },
        },
        notifications: {
          initial: 'inactive',
          states: {
            inactive: {
              on: {
                ENABLE_NOTIFICATIONS: 'active',
              },
            },
            active: {
              on: {
                DISABLE_NOTIFICATIONS: 'inactive',
                NEW_NOTIFICATION: {
                  actions: 'showNotification',
                },
              },
            },
          },
        },
      },
      on: {
        LOGOUT: {
          target: 'idle',
          actions: 'clearUser',
        },
      },
    },
    error: {
      on: {
        RETRY: 'loading',
        GO_HOME: 'idle',
      },
    },
  },
}, {
  guards: {
    isValidCredentials: (context, event) => {
      return event.username && event.password
    },
    isValidProfile: (context, event) => {
      return event.profile?.name?.length > 0
    },
    isValidSettings: (context, event) => {
      return event.settings?.theme
    },
  },
  actions: {
    setUser: assign({
      user: (context, event) => event.data.user,
    }),
    setError: assign({
      error: (context, event) => event.data.message,
    }),
    setItems: assign({
      items: (context, event) => event.data.items,
    }),
    appendItems: assign({
      items: (context, event) => [...context.items, ...event.data.items],
    }),
    clearItems: assign({
      items: () => [],
    }),
    clearUser: assign({
      user: null,
    }),
    saveProfile: assign({
      user: (context, event) => ({ ...context.user, ...event.profile }),
    }),
    updateSettings: assign({
      user: (context, event) => ({ ...context.user, settings: event.settings }),
    }),
    showNotification: (context, event) => {
      console.log('Notification:', event.message)
    },
  },
  actors: {
    verifyCredentials: (context, event) => {
      return new Promise((resolve, reject) => {
        setTimeout(() => {
          if (event.username === 'admin' && event.password === 'password') {
            resolve({ user: { id: 1, name: 'Admin' } })
          } else {
            reject(new Error('Invalid credentials'))
          }
        }, 1000)
      })
    },
    loadData: () => {
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve({ items: [{ id: 1, name: 'Item 1' }, { id: 2, name: 'Item 2' }] })
        }, 1000)
      })
    },
    fetchItems: () => {
      return new Promise((resolve, reject) => {
        setTimeout(() => {
          Math.random() > 0.5
            ? resolve({ items: [{ id: 3, name: 'Item 3' }] })
            : reject(new Error('Network error'))
        }, 500)
      })
    },
  },
})