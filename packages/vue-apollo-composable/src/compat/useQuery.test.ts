import type { ErrorPolicy, TypedDocumentNode } from '@apollo/client'
import type { MockedResponse } from '@apollo/client/testing'
import type { EffectScope } from '@vue/reactivity'
import { ApolloClient, ApolloLink, gql, InMemoryCache } from '@apollo/client'
import { MockLink } from '@apollo/client/testing'
import { computed, effectScope, isReactive, shallowRef } from '@vue/reactivity'
import { promiseTimeout, until } from '@vueuse/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { provideApolloClient } from '../useApolloClient.ts'
import { useLazyQuery, useQuery } from './index.ts'

const QUERY = gql`
  query Example {
    example
  }
` as TypedDocumentNode<{ example: string | null }, Record<string, never>>

const scopes: EffectScope[] = []
const clients: ApolloClient[] = []

function createClient(responses: MockedResponse[], errorPolicy?: ErrorPolicy, queryDeduplication = true) {
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    link: new MockLink(responses, { showWarnings: false }),
    queryDeduplication,
    defaultOptions: { watchQuery: errorPolicy ? { errorPolicy } : {} },
  })
  clients.push(client)
  return client
}

function inScope<T>(client: ApolloClient, fn: () => T): T {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(() => provideApolloClient(client)(fn))!
}

function success(value: string): MockedResponse {
  return {
    request: { query: QUERY },
    delay: 1,
    result: { data: { example: value } },
  }
}

function failure(kind: 'network' | 'graphql'): MockedResponse {
  return {
    request: { query: QUERY },
    delay: 1,
    ...(kind === 'network'
      ? { error: new Error('Request failed') }
      : { result: { data: { example: null }, errors: [{ message: 'Request failed' }] } }),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  scopes.splice(0).forEach(scope => scope.stop())
  clients.splice(0).forEach(client => client.stop())
})

describe('compat query error callbacks', () => {
  const policies = [
    { name: 'the default error policy', queryPolicy: undefined, clientPolicy: undefined },
    { name: 'errorPolicy none in query options', queryPolicy: 'none', clientPolicy: 'all' },
    { name: 'errorPolicy none in client defaults', queryPolicy: undefined, clientPolicy: 'none' },
  ] as const

  describe.each(policies)('$name', ({ queryPolicy, clientPolicy }) => {
    it.each(['network', 'graphql'] as const)('does not report a failed %s refetch as a result', async (kind) => {
      const client = createClient([success('before'), failure(kind), success('after')], clientPolicy)
      const query = inScope(client, () => useQuery(QUERY, undefined, queryPolicy ? { errorPolicy: queryPolicy } : {}))
      const onResult = vi.fn()
      const onError = vi.fn()
      query.onResult(onResult)
      query.onError(onError)

      await until(query.loading).toBe(false, { timeout: 1000, throwOnTimeout: true })
      expect(query.result.value).toEqual({ example: 'before' })
      onResult.mockClear()

      await expect(query.refetch()).rejects.toThrow('Request failed')
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onResult.mock.calls.map(([result]) => result).filter(result => !result.loading)).toEqual([])
      expect(query.error.value?.message).toBe('Request failed')

      await query.refetch()
      expect(onResult).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { example: 'after' }, loading: false }),
        { client },
      )
    })

    it.each(['network', 'graphql'] as const)('rejects lazy load on a %s error', async (kind) => {
      const client = createClient([failure(kind)], clientPolicy)
      const query = inScope(client, () => useLazyQuery(QUERY, undefined, queryPolicy ? { errorPolicy: queryPolicy } : {}))
      const onResult = vi.fn()
      query.onResult(onResult)

      await expect(query.load()).rejects.toThrow('Request failed')
      expect(onResult.mock.calls.map(([result]) => result).filter(result => !result.loading)).toEqual([])
      expect(query.error.value?.message).toBe('Request failed')
    })
  })

  describe.each(['all', 'ignore'] as const)('errorPolicy %s', (errorPolicy) => {
    it.each(['query', 'client'] as const)('keeps partial results with the policy set on the %s', async (source) => {
      const client = createClient([failure('graphql')], source === 'client' ? errorPolicy : undefined)
      const query = inScope(client, () => useLazyQuery(QUERY, undefined, source === 'query' ? { errorPolicy } : undefined))
      const onResult = vi.fn()
      const onError = vi.fn()
      query.onResult(onResult)
      query.onError(onError)

      await expect(query.load()).resolves.toEqual({ example: null })
      expect(onResult).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { example: null }, loading: false }),
        { client },
      )
      expect(onError).toHaveBeenCalledTimes(errorPolicy === 'all' ? 1 : 0)
    })
  })
})

describe('compat useLazyQuery document override', () => {
  const QUERY_A = gql`query A { a }`
  const QUERY_B = gql`query B { b }`
  const QUERY_C = gql`query C { c }`
  const QUERY_WITH_VARIABLES = gql`query WithVariables($id: ID!) { d(id: $id) }`

  const READONLY_WARNING = expect.stringContaining('computed value is readonly')

  function setup(document: Parameters<typeof useLazyQuery>[0], { queryDeduplication = true } = {}) {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sent: Array<{ name: string | undefined, variables: unknown }> = []
    const client = createClient([], undefined, queryDeduplication)
    client.setLink(ApolloLink.from([
      new ApolloLink((operation, forward) => {
        sent.push({ name: operation.operationName, variables: operation.variables })
        return forward(operation)
      }),
      new MockLink([
        { request: { query: QUERY_A }, delay: 1, result: { data: { a: 'A' } } },
        { request: { query: QUERY_B }, delay: 1, result: { data: { b: 'B' } } },
        { request: { query: QUERY_C }, delay: 1, result: { data: { c: 'C' } } },
        { request: { query: QUERY_WITH_VARIABLES, variables: { id: '1' } }, delay: 1, result: { data: { d: 'D' } } },
      ], { showWarnings: false }),
    ]))
    const query = inScope(client, () => useLazyQuery(document))
    return { query, sent, warn }
  }

  it('accepts the document the query was created with', async () => {
    const { query, sent, warn } = setup(QUERY_A)

    await expect(query.load(QUERY_A)).resolves.toEqual({ a: 'A' })
    expect(sent).toEqual([{ name: 'A', variables: {} }])
    expect(warn).not.toHaveBeenCalledWith(READONLY_WARNING)
  })

  it('runs a different document, by reference', async () => {
    const { query, sent, warn } = setup(QUERY_A)

    await expect(query.load(QUERY_B)).resolves.toEqual({ b: 'B' })
    expect(query.result.value).toEqual({ b: 'B' })
    expect(sent).toEqual([{ name: 'B', variables: {} }])
    expect(query.document.value).toBe(QUERY_B)
    expect(isReactive(query.document.value)).toBe(false)
    expect(warn).not.toHaveBeenCalledWith(READONLY_WARNING)
  })

  it('runs a different document with variables', async () => {
    const { query, sent } = setup(QUERY_A)

    await expect(query.load(QUERY_WITH_VARIABLES, { id: '1' })).resolves.toEqual({ d: 'D' })
    expect(sent).toEqual([{ name: 'WithVariables', variables: { id: '1' } }])
  })

  it.each([
    ['variables', QUERY_WITH_VARIABLES, null, { id: '1' }, 'WithVariables'],
    ['a different document', QUERY_A, QUERY_B, undefined, 'B'],
  ] as const)('sends one request for %s without deduplication', async (_, document, override, variables, name) => {
    const { query, sent } = setup(document, { queryDeduplication: false })

    await query.load(override, variables)
    await promiseTimeout(20)
    expect(sent.map(operation => operation.name)).toEqual([name])
  })

  it('writes to the caller\'s ref, and follows it afterwards', async () => {
    const document = shallowRef(QUERY_A)
    const { query, sent, warn } = setup(document)

    await expect(query.load(QUERY_B)).resolves.toEqual({ b: 'B' })
    expect(document.value).toBe(QUERY_B)

    document.value = QUERY_C
    await vi.waitFor(() => expect(query.result.value).toEqual({ c: 'C' }))
    expect(sent.map(({ name }) => name)).toEqual(['B', 'C'])
    expect(warn).not.toHaveBeenCalledWith(READONLY_WARNING)
  })

  it('overrides a writable computed through its setter', async () => {
    const source = shallowRef(QUERY_A)
    const document = computed({
      get: () => source.value,
      set: value => source.value = value,
    })
    const { query, warn } = setup(document)

    await expect(query.load(QUERY_B)).resolves.toEqual({ b: 'B' })
    expect(source.value).toBe(QUERY_B)
    expect(warn).not.toHaveBeenCalledWith(READONLY_WARNING)
  })

  it('loads when the query was created without a document', async () => {
    const { query } = setup(null)

    await expect(query.load(QUERY_B)).resolves.toEqual({ b: 'B' })
  })

  it('switches the active query on a later call, which still returns false', async () => {
    const { query, sent } = setup(QUERY_A)

    await expect(query.load()).resolves.toEqual({ a: 'A' })
    expect(query.load(QUERY_B)).toBe(false)
    await vi.waitFor(() => expect(query.result.value).toEqual({ b: 'B' }))
    expect(sent.map(({ name }) => name)).toEqual(['A', 'B'])
  })

  it.each([
    ['getter', () => QUERY_A],
    ['read-only computed', computed(() => QUERY_A)],
  ])('warns and keeps the original document for a %s', async (_, document) => {
    const { query, warn } = setup(document)

    await expect(query.load(QUERY_B)).resolves.toEqual({ a: 'A' })
    expect(warn).toHaveBeenCalledWith(READONLY_WARNING)
  })
})
