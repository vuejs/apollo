# `@vue/apollo-components` v5

Built on the composables. Provide the client with `app.provide(DefaultApolloClient, client)`; `ApolloProvider` and `@vue/apollo-option` are gone. Import each component where it is used (`import { ApolloQuery } from '@vue/apollo-components'`), because global registration turns slot props into `any`.

They render no element of their own: there is no `tag` prop, and `class` needs your own wrapper.

```vue-html
<ApolloQuery :query="GET_TODOS" :variables="{ list }" :empty="data => !data.todos.length">
  <template #loading>Loading</template>
  <template #error="{ error }">{{ error.message }}</template>
  <template #empty>Nothing yet</template>
  <template #data="{ data, loading, error, refetch, fetchMore }">
    <Todo v-for="todo in data.todos" :key="todo.id" :todo="todo" />
  </template>
</ApolloQuery>
```

| Component | Props | Slots | Events |
| --- | --- | --- | --- |
| `ApolloQuery` | `query`, `variables`, `disabled`, `fetchPolicy`, `pollInterval`, `debounce`, `throttle`, `keepPreviousResult`, `empty`, `clientId`, `options` | above, or default: the fields of `current` plus `refetch`, `fetchMore`, `start`, `stop` | `result` (data only), `error`, `nextState` |
| `ApolloMutation` | `mutation`, `variables`, `clientId`, `options` | default: `mutate`, `loading`, `error`, `called`, `result`, `reset` | `done`, `error` |
| `ApolloSubscription` | `subscription`, `variables`, `disabled`, `clientId`, `options` | default: `result`, `loading`, `error`, `start`, `stop`, `restart` | `result` (data only), `error`, `complete` |
| `ApolloSubscribeToMore` | `document`, `variables`, `updateQuery`, `context` | none; place inside `ApolloQuery` | `error` |
| `ApolloFragment` | `fragment`, `from`, `variables`, `fragmentName`, `optimistic`, `clientId`, `options` | `#data="{ data }"`, `#incomplete`, or default | `nextState` |

- Any other composable option goes through `options`, for example `:options="{ refetchQueries: [GET_TODOS] }"`.
- `variables` takes plain values and follows changes.
- `#data` keeps rendering during a refetch and after a failed one, with `loading` and `error` as slot props.
- `#data` types `data` as complete, but also renders for partial and streamed data. Use the default slot and check `resultState` if you use `returnPartialData` or `@defer`.
- The `empty` prop decides what counts as empty. Without it, `#data` also gets empty lists.
- `mutate` takes `{ variables }` and rejects on failure unless `@error` is bound or `:options="{ throws: 'never' }"` is set. The `error` slot prop is set either way.

## From v4

| v4 | v5 |
| --- | --- |
| `v-slot="{ result: { data, loading, error } }"` | Named slots, or `v-slot="{ result, loading, error }"` where `result` is the data |
| `isLoading`, `gqlError`, `times` | `loading`; `CombinedGraphQLErrors.is(error)`; removed |
| `skip` | `disabled` |
| `:query="gql => gql`...`"` | A parsed document |
| `:update` on `ApolloQuery` | Transform in the slot |
| `:update`, `:refetchQueries`, `:optimisticResponse` on `ApolloMutation` | Inside `:options` |
| `mutate({ text })` | `mutate({ variables: { text } })` |
| `@result="({ data }) => ..."` | `@result="data => ..."` |
| `@loading` | The `loading` slot prop |
| Previous data kept while variables change | Add `keepPreviousResult` |
