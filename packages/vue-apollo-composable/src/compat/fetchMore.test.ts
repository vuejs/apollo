import type { TypedDocumentNode } from '@apollo/client'
import type { UseQueryOptions } from './index.ts'
import { ApolloClient, ApolloLink, gql, InMemoryCache, Observable } from '@apollo/client'
import { effectScope } from '@vue/reactivity'
import { until } from '@vueuse/core'
import { afterEach, describe, expect, it } from 'vitest'
import { provideApolloClient, useLazyQuery, useQuery } from './index.ts'

interface Data { items: Array<{ __typename: 'Item', id: string }> }
interface Variables { offset: number }

const ITEMS = gql`
  query Items($offset: Int!) {
    items(offset: $offset) { id }
  }
` as TypedDocumentNode<Data, Variables>

const PAGE_SIZE = 10

interface SetupOptions {
  options?: UseQueryOptions<Data, Variables>
  lazy?: boolean
  /** Merge through a field policy instead of `updateQuery`. */
  fieldPolicy?: boolean
  respond?: (offset: number) => { delay?: number, size?: number, error?: Error }
}

let scope: ReturnType<typeof effectScope> | undefined
afterEach(() => scope?.stop())

async function setup({ options = {}, lazy = false, fieldPolicy = false, respond }: SetupOptions = {}) {
  const offsets: number[] = []
  const client = new ApolloClient({
    cache: new InMemoryCache(fieldPolicy
      ? {
          typePolicies: {
            Query: { fields: { items: { keyArgs: false, merge: (existing = [], incoming) => [...existing, ...incoming] } } },
          },
        }
      : {}),
    link: new ApolloLink(({ variables }) => new Observable((observer) => {
      const offset: number = variables.offset
      const { delay = 0, size = PAGE_SIZE, error } = respond?.(offset) ?? {}
      offsets.push(offset)
      const timer = setTimeout(() => {
        if (error) {
          observer.error(error)
          return
        }
        observer.next({
          data: {
            items: Array.from({ length: size }, (_, i) => ({ __typename: 'Item', id: String(offset + i) })),
          },
        })
        observer.complete()
      }, delay)
      return () => clearTimeout(timer)
    })),
  })

  scope = effectScope()
  const query = scope.run(() => provideApolloClient(client)(() => {
    if (!lazy)
      return useQuery(ITEMS, { offset: 0 }, options)
    const lazyQuery = useLazyQuery(ITEMS, { offset: 0 }, options)
    void lazyQuery.load()
    return lazyQuery
  }))!
  await until(() => query.result.value != null && !query.loading.value).toBe(true, { timeout: 500, throwOnTimeout: true })

  const count = () => query.result.value?.items.length
  const loadMore = (offset = count()!) => query.fetchMore({
    variables: { offset },
    ...(!fieldPolicy && {
      updateQuery: (previous, { fetchMoreResult }) => ({
        items: [...previous.items, ...fetchMoreResult.items] as Data['items'],
      }),
    }),
  })
  return { count, loading: query.loading, loadMore, offsets }
}

// Every assertion runs right after the await: waiting any longer would hide the regression.
describe('compat fetchMore', () => {
  it.each<[string, SetupOptions]>([
    ['cache-first', { options: { fetchPolicy: 'cache-first' } }],
    ['network-only', { options: { fetchPolicy: 'network-only' } }],
    ['cache-and-network', { options: { fetchPolicy: 'cache-and-network' } }],
    ['no-cache', { options: { fetchPolicy: 'no-cache' } }],
    ['field policy', { fieldPolicy: true }],
    ['notifyOnNetworkStatusChange: false', { options: { notifyOnNetworkStatusChange: false } }],
    ['useLazyQuery', { lazy: true }],
  ])('publishes the merged result before resolving (%s)', async (_, setupOptions) => {
    const { count, loading, loadMore } = await setup(setupOptions)

    const page = await loadMore()

    expect(page?.data?.items.map(item => item.id)).toEqual(Array.from({ length: PAGE_SIZE }, (_, i) => String(PAGE_SIZE + i)))
    expect(count()).toBe(PAGE_SIZE * 2)
    expect(loading.value).toBe(false)
  })

  it('lets sequential calls derive the next offset from the result', async () => {
    const { loadMore, offsets } = await setup()

    await loadMore()
    await loadMore()

    expect(offsets).toEqual([0, 10, 20])
  })

  it('publishes both pages once the later of two overlapping calls resolves', async () => {
    const { count, loadMore } = await setup({ respond: offset => ({ delay: offset === 20 ? 20 : 0 }) })

    const later = loadMore(20)
    await loadMore(10)
    await later

    expect(count()).toBe(PAGE_SIZE * 3)
  })

  it('settles on an empty page', async () => {
    const { count, loading, loadMore } = await setup({ respond: offset => (offset > 0 ? { size: 0 } : {}) })

    const page = await loadMore()

    expect(page?.data?.items).toEqual([])
    expect(count()).toBe(PAGE_SIZE)
    expect(loading.value).toBe(false)
  })

  it('rejects and keeps the previous result when the request fails', async () => {
    const { count, loading, loadMore } = await setup({ respond: offset => (offset > 0 ? { error: new Error('boom') } : {}) })

    await expect(loadMore()).rejects.toThrow('boom')

    expect(count()).toBe(PAGE_SIZE)
    expect(loading.value).toBe(false)
  })
})
