import type { TypedDocumentNode } from '@apollo/client'
import { ApolloClient, ApolloLink, gql, InMemoryCache } from '@apollo/client'
import { effectScope, ref } from '@vue/reactivity'
import { nextTick } from '@vue/runtime-core'
import { describe, expect, it, onTestFinished } from 'vitest'
import { provideApolloClient } from './useApolloClient.ts'
import { useFragment } from './useFragment.ts'

interface Thing { __typename: 'Thing', id: string }

const THING_FRAGMENT = gql`
  fragment ThingFields on Thing {
    id
  }
` as TypedDocumentNode<Thing>

describe('useFragment', () => {
  it('resets to the null state when `from` becomes null', async () => {
    const client = new ApolloClient({ link: ApolloLink.empty(), cache: new InMemoryCache() })
    client.cache.writeFragment({
      from: { __typename: 'Thing', id: '1' },
      fragment: THING_FRAGMENT,
      data: { __typename: 'Thing', id: '1' },
    })

    const from = ref<string | null>('Thing:1')
    const scope = effectScope()
    onTestFinished(() => scope.stop())
    const fragment = scope.run(() =>
      provideApolloClient(client)(() => useFragment({ fragment: THING_FRAGMENT, from })),
    ) as useFragment.Result<Thing | null>

    const states: unknown[] = []
    fragment.onNextState(state => states.push(state))
    expect(fragment.complete.value).toBe(true)

    from.value = null
    await nextTick()

    const nullState = { result: {}, resultState: 'partial', complete: false }
    expect(fragment.current.value).toEqual(nullState)
    expect(states).toEqual([nullState])
  })
})
