---
name: vue-apollo
description: Use when writing, reviewing, debugging or upgrading Vue code that imports @vue/apollo-composable, @vue/apollo-composable/compat or @vue/apollo-components (useQuery, useLazyQuery, useMutation, useSubscription, useFragment, ApolloQuery), when upgrading Apollo Client 3 to 4 in a Vue app, or when GraphQL variables arrive empty, a query ignores its options, or ApolloError, useResult or graphQLErrors no longer exist.
---

# Vue Apollo v5

v5 runs on Apollo Client 4 and Vue 3.5+. Its signatures are not the v4 ones you remember: a v4-style call can still run and
silently send no variables. Check every call against this page.

## Which API is this file using?

| Evidence | Use |
| --- | --- |
| Upgrading from v4 or Apollo Client 3 | [references/migration.md](references/migration.md) |
| Installed `@vue/apollo-composable` is 4.x, no upgrade planned | v4. This skill does not apply |
| File imports from `@vue/apollo-composable` (5.x) | This page |
| File imports from `@vue/apollo-composable/compat` | v4 signatures: [references/migration.md](references/migration.md) |
| `<ApolloQuery>` and other `<Apollo*>` tags | [references/components.md](references/components.md) |

In a `/compat` file, keep the v4 signatures unless the task is to convert the whole file. Write new files against the main entry.

## Signatures

```ts
useQuery(DOC, { variables: { id }, enabled, fetchPolicy, pollInterval, debounce, clientId })
useSubscription(DOC, { variables: { id }, enabled })
useLazyQuery(DOC) // then: await load({ id })
useMutation(DOC, { update, clientId }) // then: await mutate({ variables: { id }, refetchQueries: [OTHER] })
useFragment({ fragment: DOC, from: () => props.item })
```

Options can also be one getter: `useQuery(DOC, () => ({ variables, enabled }))`.

- There is never a positional variables argument. `useQuery(DOC, { id })` and `mutate({ id })` send `{}`.
- To skip, use `enabled: false`, a ref or a getter. `skip` is ignored.
- When they succeed, `refetch(vars?)` and `fetchMore(opts)` resolve to `{ result }`, or give `undefined` while the query is disabled: `(await refetch())?.result?.user`. `load()` resolves to the data itself. `mutate()` and `client.query()` resolve to `{ data }`. Failures: see below.
- Hooks are returned functions, not options: `const { onResult, onError } = useQuery(...)`.
- `onResult` receives the data itself, on both `useQuery` and `useSubscription`. On a query it also fires for partial and streamed data; use `onCompleteResult` for complete data only, `onNextState` for loading changes. A mutation's `onDone` receives `{ data, error }`.
- Errors are `ErrorLike | undefined`. Classify with `CombinedGraphQLErrors.is(e)` (then `e.errors`) or `ServerError.is(e)` (then `e.statusCode`), from `@apollo/client/errors`.

**Reactive variables:** each value may be a ref, a getter or a plain value, or pass one getter for the whole object. A destructured prop needs a getter: `variables: { id: () => id }`. Changes inside a nested object are not seen: pass a copy, `filter: () => ({ ...filter })`.

## Reading a query

`useQuery`, `useLazyQuery` and `useFragment` return a `current` ref. Checking `current.resultState === 'complete'` types `current.result`; the other states are `'empty'`, `'partial'` (cache) and `'streaming'` (`@defer`). The separate `result` ref may be partial and does not narrow, so `result.value.user` fails the type check.

```vue
<script setup lang="ts">
const { id } = defineProps<{ id: string }>()
const { current, refetch } = useQuery(GET_USER, { variables: { id: () => id } })
</script>

<template>
  <ErrorNote v-if="current.error" :error="current.error" />
  <UserCard v-if="current.resultState === 'complete'" :user="current.result.user" />
  <Spinner v-else-if="current.loading" />
</template>
```

Check the result before `loading`: `loading` is also `true` during `refetch`, `fetchMore` and polling, so a loading-first template blanks the page each time. After a failed refetch or poll, `resultState` stays `complete` and `error` is set as well.

`useMutation` and `useSubscription` have no `current`; read their `result`, `loading` and `error` refs.

`useFragment` reads the cache and never fetches. `from` must identify an entity (`__typename` and `id`), so select both in the parent query, next to the fragment spread.

## Behaviour that types do not show

**Queries**
- Changing variables clears the result. `keepPreviousResult: true` keeps it with its `resultState`, and sets `current.isPreviousResult`.
- A disabled query keeps its last result. To hide it, check your own condition in the template as well.
- `debounce` delays variable changes only. Starting a query, including `enabled` turning `true`, sends immediately. To debounce the first request too, debounce the ref (VueUse `refDebounced`) and use it in both `variables` and `enabled`.
- `refetch()` rejects on failure by default, even though `error` is set. Catch it in click handlers.
- `fetchMore` merges pages through a cache field policy or `updateQuery: (previous, { fetchMoreResult }) => merged`. With `fetchPolicy: 'no-cache'`, `updateQuery` is required. `result` may update after it resolves, so code that continues after `await fetchMore()` must take the cursor from the returned page.

**Lazy queries**
- `load(vars)` always returns a promise, and rejects on failure. Later calls merge `vars` into the previous ones and follow the fetch policy, so repeated variables are answered without a request.
- `refetch(vars)` always sends one, but does nothing before the first `load()`. For a request on every click: `query.value ? refetch(vars) : load(vars)`. The returned `query` ref is `undefined` until the query first runs.
- If you pass options and the query has required variables, the types require `variables` in those options too.

**Mutations**
- By default `mutate()` rejects on failure, unless you registered the returned `onError` hook: then it resolves to `{ data: undefined, error }`, which is truthy. So either use try/catch and no `onError`, or register `onError` and check `error` on the returned object. The option `throws: 'always' | 'never'` fixes either behaviour.
- With `errorPolicy: 'all'` it resolves on GraphQL errors and calls `onDone`, not `onError`. Check `error` on the result.
- When calls overlap, only the latest updates the refs and fires hooks, and earlier ones reject even with `onError`. For parallel saves, handle each promise.
- Results update cached entities by `id`. Adding to or removing from a list needs `refetchQueries` or `update`:

```ts
useMutation(ADD_TODO, {
  update(cache, { data }) {
    cache.updateQuery({ query: GET_TODOS }, old => old && data && { todos: [...old.todos, data.addTodo] })
  },
})
```

## Subscribing to more

`subscribeToMore` takes plain values, not refs, and does not follow variable changes: an old subscription stays open and writes into the new list. It returns `undefined` while the query is disabled, as is the returned `query` ref. Re-subscribe in a watcher:

```ts
const { query, subscribeToMore } = useQuery(GET_MESSAGES, { variables: { room: () => room } })

watch([query, () => room], ([active, room], _, onCleanup) => {
  if (!active)
    return
  const unsubscribe = subscribeToMore({
    document: ON_MESSAGE,
    variables: { room },
    updateQuery: (_prev, { complete, previousData, subscriptionData }) => complete
      ? { ...previousData, messages: [...previousData.messages, subscriptionData.data.newMessage] }
      : undefined,
  })
  onCleanup(() => unsubscribe?.())
}, { immediate: true })
```

## Outside components

In router guards and plain functions, call `client.query({ query, variables })`. It rejects on failure by default, and `data` is typed as possibly `undefined`. Composables there need `provideApolloClient(client)(() => ...)`, and stop by themselves only inside an effect scope.

## Setup

`npm i @vue/apollo-composable@next @apollo/client graphql rxjs @vueuse/core`, then `app.provide(DefaultApolloClient, client)`. For several clients, provide `ApolloClients` with `{ default, other }` and pass `clientId`.

## Looking things up

- Exact signatures: `node_modules/@vue/apollo-composable/dist/index.d.ts`. The installed types win over this page.
- Guides as markdown: `https://raw.githubusercontent.com/vuejs/apollo/v5/packages/docs/<page>.md`, such as `data/{queries,subscriptions,data-masking,typescript,suspense}`, `caching/{cache-updates,optimistic-ui}`, `pagination/cursor-based`, `networking/authentication`, `advanced/streaming` or `ssr/overview`.

Run the project's type check (`vue-tsc`) after editing. It catches most v4-style calls, unless an `as any` hides them.
