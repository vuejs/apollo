# Upgrading from v4, and the compat layer

Components (`<ApolloQuery>`) have no compat layer: see [components.md](components.md).

## Order of work

1. Install `@vue/apollo-composable@next`, `@apollo/client@^4.1`, `rxjs`, `@vueuse/core`. Vue must be 3.5+. Remove `vue-demi`.
2. Update the client file (below).
3. Point every import at `@vue/apollo-composable/compat`, and fix what compat cannot keep (below).
4. Later, convert one file at a time to the native API and change its import back.

For a small app, or when asked for native code, go straight from step 2 to native.

## Apollo Client 4

| Client 3 | Client 4 |
| --- | --- |
| `createHttpLink(o)`, `new ApolloClient({ uri })` | `link: new HttpLink(o)` |
| `from([...])`, `split(...)` | `ApolloLink.from([...])`, `ApolloLink.split(...)` |
| `setContext((operation, prev) => ...)` | `new SetContextLink((prev, operation) => ...)`: **arguments swapped** |
| `onError(({ graphQLErrors, networkError }) => ...)` | `new ErrorLink(({ error }) => ...)`: one `error`, classify with `.is()` |
| `ApolloError`, `e.graphQLErrors`, `e.networkError` | `CombinedGraphQLErrors.is(e)` then `e.errors`; anything else is a network or client error |
| `connectToDevTools: true` | `devtools: { enabled: true }` |
| `ApolloClient<NormalizedCacheObject>` | `ApolloClient` |

`ApolloClient`, `ApolloLink`, `HttpLink` and `InMemoryCache` are in `@apollo/client`, `SetContextLink` is in `@apollo/client/link/context`, `ErrorLink` in `@apollo/client/link/error`, error classes in `@apollo/client/errors`.

`notifyOnNetworkStatusChange` now defaults to `true`, so `loading` also turns `true` on every poll. Set it to `false` only on polling queries whose template checks `loading` first. During `refetch` and `fetchMore`, `loading` is `true` as it was in v4.

## Compat: what stays v4

`@vue/apollo-composable/compat` keeps these, in both signature and return value:

- `useQuery(doc, variables?, options?)` and `useSubscription(...)`, the same way
- `mutate(variables, overrides)`, resolving to `null` when it fails and `onError` is registered
- `useLazyQuery(doc, variables?, options?)` with `load(document?, variables?)`, returning `false` after the first call, so `load(null, vars) || refetch(vars)` still works
- `{ data }` from `refetch` and `fetchMore`, now typed as possibly `undefined`: `(await refetch())?.data?.user`; `onResult(({ data }, { client }) => ...)`; `error` is `null` when empty

There is no `current`. Do not pass `{ variables }` as the second argument: it is sent as a variable. Use the third.

## Compat: what you still have to change

| v4 | Replacement, in compat and native |
| --- | --- |
| `useResult(result, fallback, pick)` | `computed(() => result.value ? pick(result.value) : fallback)` |
| `ApolloError` checks | Error classes, as above |
| `subscribeToMore(() => ({ ... }))` or a ref | Plain object inside a `watch` with cleanup. Copy the watcher from "Subscribing to more" in [SKILL.md](../SKILL.md); `query`, `subscribeToMore` and its `updateQuery` arguments are the same in compat |
| `load(doc, vars, options)` | No third argument. Make the options passed to `useLazyQuery` reactive |
| `forceDisabled` | `stop()` and `start()` |
| `subscription` from `useSubscription` | Removed. `client.subscribe()` if you need the observable |

## Compat or v4 to native

| v4 or compat | Native v5 |
| --- | --- |
| `useQuery(D, () => ({ id }), () => ({ enabled }))` | `useQuery(D, () => ({ variables: { id }, enabled }))` |
| `useSubscription(D, vars, opts)` | `useSubscription(D, () => ({ ...toValue(opts), variables: toValue(vars) }))` |
| `mutate(vars, opts)` | `mutate({ variables: vars, ...opts })` |
| `if (!(await mutate(...))) return`, with `onError` registered | `const { error } = await mutate(...); if (error) return`: **never `null` now** |
| `load(null, vars) \|\| refetch(vars)` | `query.value ? refetch(vars) : load(vars)`: **`load` always returns a promise, so the `\|\|` branch never runs** |
| `load(doc)` | Make the document passed to `useLazyQuery` a ref |
| `(await refetch()).data` | `(await refetch())?.result` |
| `onResult(({ data }) => ...)` | `onResult(data => ...)`, never called while empty |
| `onResult((r, { client }) => ...)` | `const { client } = useApolloClient(clientId)` during setup |
| `error.value === null` | `error.value === undefined` |

The bold notes are traps that still compile once the arguments are fixed. Search for both patterns by hand.
