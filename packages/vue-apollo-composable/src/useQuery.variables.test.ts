import type { TypedDocumentNode } from '@apollo/client'
import type { EffectScope } from '@vue/reactivity'
import { ApolloClient, ApolloLink, gql, InMemoryCache, Observable } from '@apollo/client'
import { computed, effectScope, ref } from '@vue/reactivity'
import { watch, watchEffect } from '@vue/runtime-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLazyQuery as useCompatLazyQuery } from './compat/index.ts'
import { provideApolloClient } from './useApolloClient.ts'
import { useLazyQuery } from './useLazyQuery.ts'
import { useQuery } from './useQuery.ts'

interface ItemData { item: string }
interface ItemVars { id: string | null, filter?: string | undefined }
type Options = Omit<useQuery.Options<ItemData, ItemVars>, 'variables' | 'enabled'>

const QUERY = gql`
  query Item($id: ID!, $filter: String) {
    item(id: $id, filter: $filter)
  }
` as TypedDocumentNode<ItemData, ItemVars>

const DEBOUNCE = { debounce: 20 }
const THROTTLE = { throttle: 20 }

// #region Test harness
const scopes: EffectScope[] = []

/** Each result names its own request. The id `bad` fails. */
function setup<T extends Pick<useQuery.Result<ItemData, ItemVars>, 'loading'>>(create: () => T) {
  const sent: string[] = []
  const link = new ApolloLink(({ variables }) => new Observable((observer) => {
    const name = [variables.id, variables.filter].filter(value => value !== undefined).join(':')
    sent.push(name)

    const timer = setTimeout(() => {
      if (variables.id === 'bad') {
        observer.error(new Error('Request failed'))
        return
      }
      observer.next({ data: { item: name } })
      observer.complete()
    }, 1)
    return () => clearTimeout(timer)
  }))

  const client = new ApolloClient({ link, cache: new InMemoryCache() })
  const scope = effectScope()
  scopes.push(scope)

  const loading: boolean[] = []
  const query: T = scope.run(() => {
    const query: T = provideApolloClient(client)(create)
    watch(query.loading, value => loading.push(value), { flush: 'sync' })
    return query
  })!

  function reset() {
    sent.length = 0
    loading.length = 0
  }

  return { query, sent, loading, scope, reset }
}

function setupQuery(initialOptions: Options = {}, initiallyEnabled = false) {
  const id = ref('0')
  const enabled = ref(initiallyEnabled)
  const options = ref(initialOptions)
  return {
    ...setup(() => useQuery(QUERY, () => ({
      ...options.value,
      enabled: enabled.value,
      variables: { id: id.value },
    }))),
    id,
    enabled,
    options,
  }
}

function setupLazy(initialOptions: Options = {}) {
  const id = ref('0')
  const options = ref(initialOptions)
  return {
    ...setup(() => useLazyQuery(QUERY, () => ({ ...options.value, variables: { id: id.value } }))),
    id,
    options,
  }
}

function setupCompatLazy(initialOptions: Options = {}) {
  const id = ref('0')
  const options = ref(initialOptions)
  const { query, ...rest } = setup(() => useCompatLazyQuery<ItemData, ItemVars>(
    QUERY,
    () => ({ id: id.value }),
    () => options.value as {},
  ))
  return {
    ...rest,
    query: { ...query, load: (variables?: ItemVars) => query.load(null, variables) },
    id,
    options,
  }
}

const lazyFlavors = [
  ['native', setupLazy],
  ['compat', setupCompatLazy],
] as const

/** Flushes watchers, then lets `ms` pass. */
const advance = (ms = 5) => vi.advanceTimersByTimeAsync(ms)

async function settled<T>(promise: Promise<T>) {
  const result = promise.then(value => ({ value }), (error: Error) => ({ error: error.message }))
  await advance()
  return result
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.useRealTimers()
})
// #endregion

// #region load(variables)
describe.each(lazyFlavors)('variables passed to load() (%s)', (_, setupFlavor) => {
  it('stay when an unrelated option changes', async () => {
    const { query, sent, options } = setupFlavor()
    void query.load({ id: '9' })
    await advance()

    options.value = { context: { trace: true } }
    await advance()

    expect(sent).toEqual(['9'])
    expect(query.result.value).toEqual({ item: '9' })
  })

  it('give way to a later change of the reactive variables', async () => {
    const { query, sent, id } = setupFlavor()
    void query.load({ id: '9' })
    await advance()

    id.value = '1'
    await advance()
    id.value = '0'
    await advance()

    expect(sent).toEqual(['9', '1', '0'])
    expect(query.result.value).toEqual({ item: '0' })
  })

  it('stay after stop() and start()', async () => {
    const { query, sent } = setupFlavor()
    void query.load({ id: '9' })
    await advance()

    query.stop()
    await advance()
    query.start()
    await advance()

    expect(sent).toEqual(['9'])
    expect(query.result.value).toEqual({ item: '9' })
  })

  it.each([
    ['debounce', DEBOUNCE],
    ['throttle', THROTTLE],
  ])('let loading finish with %s', async (_, options) => {
    const { query, loading } = setupFlavor(options)
    void query.load({ id: '9' })
    await advance(50)

    expect(query.result.value).toEqual({ item: '9' })
    expect(query.loading.value).toBe(false)
    expect(loading).toEqual([true, false])
  })

  it('replace a change waiting for debounce, without loading dropping in between', async () => {
    const { query, sent, loading, id, reset } = setupFlavor(DEBOUNCE)
    void query.load()
    await advance()
    reset()

    id.value = '1'
    void query.load({ id: '9' })
    await advance(50)

    expect(sent).toEqual(['9'])
    expect(query.result.value).toEqual({ item: '9' })
    expect(loading).toEqual([true, false])
  })

  it('replace a change waiting for a trailing throttle', async () => {
    const { query, sent, id, reset } = setupFlavor(THROTTLE)
    void query.load()
    await advance()
    reset()

    id.value = '1'
    await advance()
    id.value = '2'
    void query.load({ id: '9' })
    await advance(50)

    expect(sent).toEqual(['1', '9'])
    expect(query.result.value).toEqual({ item: '9' })
  })

  it('cancel a waiting change even when they match what was already sent', async () => {
    const { query, sent, loading, id, reset } = setupFlavor(DEBOUNCE)
    void query.load()
    await advance()
    reset()

    id.value = '1'
    void query.load({ id: '0' })
    await advance(50)

    expect(sent).toEqual([])
    expect(query.result.value).toEqual({ item: '0' })
    expect(loading).toEqual([true, false])
  })

  it('send one request when passed twice in one tick', async () => {
    const { query, sent, loading, reset } = setupFlavor()
    void query.load()
    await advance()
    reset()

    void query.load({ id: '9' })
    void query.load({ id: '9' })
    await advance()

    expect(sent).toEqual(['9'])
    expect(loading).toEqual([true, false])
  })
})

describe('compat load() with a reused variables object', () => {
  // Observing `variables` here would hide the problem this covers.
  it('finishes loading when going back to it in one tick', async () => {
    const { query, sent } = setupCompatLazy()
    const variables = { id: 'a' }
    void query.load(variables)
    await advance()

    void query.load({ id: 'b' })
    void query.load(variables)
    await advance()

    expect(sent).toEqual(['a'])
    expect(query.loading.value).toBe(false)
  })
})

describe('native load(variables) merging', () => {
  it.each([
    ['before the first load', false],
    ['on a running query', true],
  ])('includes a change waiting for debounce, %s', async (_, running) => {
    const { query, sent, id, scope, reset } = setupLazy(DEBOUNCE)
    if (running) {
      void query.load()
      await advance()
      reset()
    }
    const seen: unknown[] = []
    scope.run(() => watch(query.variables, value => seen.push(value), { flush: 'sync' }))

    id.value = '1'
    void query.load({ filter: 'x' } as ItemVars)
    await advance(50)

    expect(sent).toEqual(['1:x'])
    expect(seen).toEqual([{ id: '1', filter: 'x' }])
    expect(query.loading.value).toBe(false)
  })

  it('builds on the previous load', async () => {
    const { query, sent } = setupLazy()
    void query.load({ filter: 'x' } as ItemVars)
    await advance()
    void query.load({ id: '9' })
    await advance()

    expect(sent).toEqual(['0:x', '9:x'])
  })
})

describe('awaiting native load(variables) repeatedly', () => {
  it.each([
    ['default options', {}],
    ['network-only', { fetchPolicy: 'network-only' }],
    ['no-cache', { fetchPolicy: 'no-cache' }],
    ['keepPreviousResult', { keepPreviousResult: true }],
    ['notifyOnNetworkStatusChange: false', { notifyOnNetworkStatusChange: false }],
  ] as Array<[string, Options]>)('settles each call with its own outcome, with %s', async (_, options) => {
    const { query } = setupLazy(options)

    expect(await settled(query.load({ id: '1' }))).toEqual({ value: { item: '1' } })
    expect(await settled(query.load({ id: '2' }))).toEqual({ value: { item: '2' } })
    expect(await settled(query.load({ id: '1' }))).toEqual({ value: { item: '1' } })
    expect(await settled(query.load({ id: 'bad' }))).toEqual({ error: 'Request failed' })
    expect(await settled(query.load({ id: '3' }))).toEqual({ value: { item: '3' } })
    expect(await settled(query.load({ id: '3' }))).toEqual({ value: { item: '3' } })
  })
})
// #endregion

// #region Reactive variables
describe('useQuery variables at start', () => {
  it('do not depend on the order in which watchers run', async () => {
    const id = ref<string | null>(null)
    const { sent } = setup(() => {
      const enabled = computed(() => id.value != null)
      // Observing it first makes its watcher run before the variables one.
      watchEffect(() => void enabled.value)
      return useQuery(QUERY, { enabled, variables: { id } })
    })

    id.value = '1'
    await advance()

    expect(sent).toEqual(['1'])
  })

  it.each([
    ['debounce', DEBOUNCE],
    ['throttle', THROTTLE],
  ])('are the current ones with %s, without loading dropping in between', async (_, options) => {
    const { query, sent, loading, id, enabled } = setupQuery(options)

    id.value = '1'
    id.value = '2'
    enabled.value = true
    await advance(50)

    expect(sent).toEqual(['2'])
    expect(query.result.value).toEqual({ item: '2' })
    expect(loading).toEqual([true, false])
  })
})

describe('useQuery delayed variables', () => {
  it.each([
    ['debounce', DEBOUNCE, ['3']],
    ['throttle', THROTTLE, ['1', '3']],
  ])('do not bring back an old value when %s is removed while waiting', async (_, options, expected) => {
    const running = setupQuery(options, true)
    await advance()
    running.reset()

    running.id.value = '1'
    await advance()
    running.id.value = '2'
    await advance()
    running.options.value = {}
    running.id.value = '3'
    await advance(50)

    expect(running.sent).toEqual(expected)
    expect(running.query.result.value).toEqual({ item: '3' })
  })

  it('a waiting throttle does not cut a new debounce short', async () => {
    const { sent, id, options, reset } = setupQuery({ throttle: 40 }, true)
    await advance()
    reset()

    id.value = '1'
    await advance()
    id.value = '2'
    await advance()
    options.value = { debounce: 100 }
    id.value = '3'

    await advance(90)
    expect(sent).toEqual(['1'])
    await advance(20)
    expect(sent).toEqual(['1', '3'])
  })

  it('a waiting debounce does not replace what a new throttle has sent', async () => {
    const { query, id, options } = setupQuery({ debounce: 40 }, true)
    await advance()

    id.value = '1'
    await advance()
    options.value = THROTTLE
    id.value = '2'
    await advance(80)

    expect(query.result.value).toEqual({ item: '2' })
  })

  it('a waiting debounce does not cut a new throttle window short', async () => {
    const { query, sent, id, options, reset } = setupQuery({ debounce: 40 }, true)
    await advance()
    reset()

    id.value = '1'
    await advance()
    options.value = { throttle: 100 }
    await advance()
    sent.length = 0
    id.value = '2'

    await advance(80)
    expect(sent).toEqual([])
    await advance(30)
    expect(sent).toEqual(['2'])
    expect(query.result.value).toEqual({ item: '2' })
  })
})
// #endregion

// #region Reported state
describe('useQuery state while variables change', () => {
  it('is not pending when the reactive variables catch up with load(variables)', async () => {
    const { query, sent, loading, id, reset } = setupLazy(DEBOUNCE)
    void query.load({ id: '9' })
    await advance(50)
    reset()

    id.value = '9'
    expect(query.pending.value).toBe(false)
    await advance(50)

    expect(sent).toEqual([])
    expect(loading).toEqual([])
  })

  it('stays loading when a result watcher changes the variables again', async () => {
    const { query, sent, loading, id, scope, reset } = setupQuery({}, true)
    await advance()
    id.value = '1'
    await advance()
    id.value = '0'
    await advance()
    reset()

    // '1' is cached, so it is delivered while the options watcher is still running.
    scope.run(() => watch(query.result, (result) => {
      if (result?.item === '1') {
        id.value = '2'
      }
    }, { flush: 'sync' }))
    id.value = '1'
    await advance()

    expect(sent).toEqual(['2'])
    expect(query.result.value).toEqual({ item: '2' })
    expect(loading).toEqual([true, false])
  })

  it('settles when a result watcher changes the variables and stops the query', async () => {
    const { query, sent, id, scope, reset } = setupQuery({}, true)
    await advance()
    id.value = '1'
    await advance()
    id.value = '0'
    await advance()
    reset()

    scope.run(() => watch(query.result, (result) => {
      if (result?.item === '1') {
        id.value = '2'
        try {
          query.stop()
        }
        catch {
          // Apollo Client throws when a query is stopped while it delivers a cached result.
        }
      }
    }, { flush: 'sync' }))
    id.value = '1'
    await advance()

    expect(sent).toEqual([])
    expect(query.loading.value).toBe(false)
  })

  it('agrees between the refs and `current` at every step', async () => {
    const { query, id, scope } = setupLazy(DEBOUNCE)
    const steps: Array<{ refs: boolean[], current: boolean[] }> = []
    scope.run(() => watch(
      () => ({
        refs: [query.pending.value, query.loading.value],
        current: [query.current.value.pending, query.current.value.loading],
      }),
      step => steps.push(step),
      { flush: 'sync' },
    ))

    void query.load()
    await advance()
    id.value = '1'
    await advance()
    void query.load({ id: '9' })
    await advance(50)

    expect(steps.length).toBeGreaterThan(0)
    expect(steps.map(step => step.refs)).toEqual(steps.map(step => step.current))
  })

  it('does not expose internals', () => {
    expect(setupQuery().query).not.toHaveProperty('latestVariables')
    expect(setupLazy().query).not.toHaveProperty('latestVariables')
  })
})
// #endregion
