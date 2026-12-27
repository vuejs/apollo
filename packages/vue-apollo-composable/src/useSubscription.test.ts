import type { TypedDocumentNode } from '@apollo/client'
import type { EffectScope } from '@vue/reactivity'
import { ApolloClient, ApolloLink, gql, InMemoryCache, Observable } from '@apollo/client'
import { computed, effectScope, ref } from '@vue/reactivity'
import { watchEffect } from '@vue/runtime-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSubscription as useCompatSubscription } from './compat/index.ts'
import { provideApolloClient } from './useApolloClient.ts'
import { useSubscription } from './useSubscription.ts'

interface ItemData { item: string }
interface ItemVars { id: string | null, filter?: string | undefined }

const SUBSCRIPTION = gql`
  subscription Item($id: ID!, $filter: String) {
    item(id: $id, filter: $filter)
  }
` as TypedDocumentNode<ItemData, ItemVars>

// #region Test harness
const scopes: EffectScope[] = []

/** `log` holds `+id` for each subscribe and `-id` for each unsubscribe. */
function setup<T>(create: () => T, { sync = false } = {}) {
  const log: string[] = []
  const link = new ApolloLink(({ variables }) => new Observable((observer) => {
    const name = [variables.id, variables.filter].filter(value => value !== undefined).join(':')
    log.push(`+${name}`)

    const respond = () => observer.next({ data: { item: name } })
    const timer = sync ? undefined : setTimeout(respond, 1)
    if (sync) {
      respond()
    }

    return () => {
      clearTimeout(timer)
      log.push(`-${name}`)
    }
  }))

  const client = new ApolloClient({ link, cache: new InMemoryCache() })
  const scope = effectScope()
  scopes.push(scope)
  const subscription: T = scope.run(() => provideApolloClient(client)(create))!
  return { subscription, log }
}

/** Flushes watchers, then lets `ms` pass. */
const advance = (ms = 5) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.useRealTimers()
})
// #endregion

// #region Start
describe('useSubscription start', () => {
  it.each([
    ['native', false],
    ['compat', true],
  ])('uses the variables from the write that enabled it (%s)', async (_, compat) => {
    const id = ref<string | null>(null)
    const { subscription, log } = setup(() => compat
      ? useCompatSubscription(SUBSCRIPTION, () => ({ id: id.value }), () => ({ enabled: id.value != null }))
      : useSubscription(SUBSCRIPTION, () => ({ enabled: id.value != null, variables: { id: id.value } })))

    id.value = '1'
    await advance()

    expect(log).toEqual(['+1'])
    expect(subscription.result.value).toEqual({ item: '1' })
  })

  it('does not depend on the order in which watchers run', async () => {
    const id = ref<string | null>(null)
    const { log } = setup(() => {
      const enabled = computed(() => id.value != null)
      // Observing it first makes its watcher run before the variables one.
      watchEffect(() => void enabled.value)
      return useSubscription(SUBSCRIPTION, { enabled, variables: { id } })
    })

    id.value = '1'
    await advance()

    expect(log).toEqual(['+1'])
  })

  it.each([
    ['no delay', {}],
    ['debounce', { debounce: 20 }],
    ['throttle', { throttle: 20 }],
    ['shouldResubscribe: false', { shouldResubscribe: false }],
  ])('uses variables written in the same tick, with %s', async (_, options) => {
    const id = ref('0')
    const enabled = ref(false)
    const { subscription, log } = setup(() => useSubscription(SUBSCRIPTION, () => ({
      ...options,
      enabled: enabled.value,
      variables: { id: id.value },
    })))

    id.value = '1'
    enabled.value = true
    await advance(50)

    expect(log).toEqual(['+1'])
    expect(subscription.result.value).toEqual({ item: '1' })
  })

  it('uses variables written before start()', async () => {
    const id = ref('0')
    const { subscription, log } = setup(() => useSubscription(SUBSCRIPTION, () => ({ variables: { id: id.value } })))
    await advance()

    subscription.stop()
    id.value = '1'
    subscription.start()
    await advance()

    expect(log).toEqual(['+0', '-0', '+1'])
  })

  it('uses variables written before restart(), without waiting for debounce', async () => {
    const id = ref('0')
    const { subscription, log } = setup(() => useSubscription(SUBSCRIPTION, () => ({
      debounce: 20,
      variables: { id: id.value },
    })))
    await advance()

    id.value = '1'
    void subscription.restart()
    await advance(50)

    expect(log).toEqual(['+0', '-0', '+1'])
  })

  it('does not report results for outdated variables on a synchronous link', async () => {
    const id = ref('0')
    const enabled = ref(false)
    const onResult = vi.fn()
    setup(() => {
      const subscription = useSubscription(SUBSCRIPTION, () => ({
        enabled: enabled.value,
        variables: { id: id.value },
      }))
      subscription.onResult(onResult)
      return subscription
    }, { sync: true })

    id.value = '1'
    enabled.value = true
    await advance()

    expect(onResult.mock.calls.map(([data]) => data)).toEqual([{ item: '1' }])
  })
})
// #endregion

// #region Running
describe('useSubscription variable updates while running', () => {
  async function setupRunning(initialOptions: { debounce?: number, throttle?: number } = {}) {
    const id = ref('0')
    const filter = ref<string>()
    const options = ref(initialOptions)
    const { subscription, log } = setup(() => useSubscription(SUBSCRIPTION, () => ({
      ...options.value,
      variables: { id: id.value, filter: filter.value },
    })))
    await advance()
    log.length = 0
    return { id, filter, options, subscription, log }
  }

  it('throttle delivers the last value written inside the window', async () => {
    const { id, subscription, log } = await setupRunning({ throttle: 20 })

    id.value = '1'
    await advance(5)
    id.value = '2'
    await advance(50)

    expect(log).toEqual(['-0', '+1', '-1', '+2'])
    expect(subscription.result.value).toEqual({ item: '2' })
  })

  it.each([
    ['debounce', { debounce: 20 }, ['-0', '+3']],
    ['throttle', { throttle: 20 }, ['-0', '+1', '-1', '+3']],
  ])('does not bring back an old value when %s is removed while pending', async (_, options, expected) => {
    const running = await setupRunning(options)

    running.id.value = '1'
    await advance(5)
    running.id.value = '2'
    await advance(5)
    running.options.value = {}
    running.id.value = '3'
    await advance(50)

    expect(running.log).toEqual(expected)
  })

  it('a pending throttle does not cut a new debounce short', async () => {
    const { id, options, log } = await setupRunning({ throttle: 40 })

    id.value = '1'
    await advance(5)
    id.value = '2'
    await advance(5)
    options.value = { debounce: 100 }
    id.value = '3'

    await advance(90)
    expect(log).toEqual(['-0', '+1'])
    await advance(20)
    expect(log).toEqual(['-0', '+1', '-1', '+3'])
  })

  it('a pending debounce does not cut a new throttle window short', async () => {
    const { id, options, log } = await setupRunning({ debounce: 40 })

    id.value = '1'
    await advance(5)
    options.value = { throttle: 100 }
    id.value = '2'
    await advance(5)
    expect(log).toEqual(['-0', '+2'])
    id.value = '3'

    await advance(80)
    expect(log).toEqual(['-0', '+2'])
    await advance(30)
    expect(log).toEqual(['-0', '+2', '-2', '+3'])
  })

  it.each([
    ['no delay', {}],
    ['debounce', { debounce: 20 }],
    ['throttle', { throttle: 20 }],
  ])('batches writes in one tick into one resubscribe, with %s', async (_, options) => {
    const { id, filter, log } = await setupRunning(options)

    id.value = '1'
    id.value = '2'
    filter.value = 'a'
    await advance(50)

    expect(log).toEqual(['-0', '+2:a'])
  })

  it('does not resubscribe when variables are changed and changed back', async () => {
    const { id, log } = await setupRunning()

    id.value = '1'
    id.value = '0'
    await advance()

    expect(log).toEqual([])
  })
})
// #endregion
