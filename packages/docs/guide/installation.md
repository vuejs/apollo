# Installation

## Step 1: Install dependencies

Install Apollo Client and Vue Apollo:

:::: composition-api
::: code-group

```shell [npm]
npm install @apollo/client @vue/apollo-composable@next graphql
```

```shell [yarn]
yarn add @apollo/client @vue/apollo-composable@next graphql
```

```shell [pnpm]
pnpm add @apollo/client @vue/apollo-composable@next graphql
```

:::
::::

:::: components-api
`@vue/apollo-components` lists `@vue/apollo-composable` as a peer dependency, so install
both.

::: code-group

```shell [npm]
npm install @apollo/client @vue/apollo-composable@next @vue/apollo-components@next graphql
```

```shell [yarn]
yarn add @apollo/client @vue/apollo-composable@next @vue/apollo-components@next graphql
```

```shell [pnpm]
pnpm add @apollo/client @vue/apollo-composable@next @vue/apollo-components@next graphql
```

:::
::::

::: warning Pre-release version
Vue Apollo v5 is currently in pre-release. The `@next` tag installs the latest pre-release build.
:::

::: tip Choosing an API
The selector at the top of the sidebar switches every example in the guide between the
**Composition API** (`useQuery` and friends) and the **Components API** (`<ApolloQuery>`
and friends). They are the same library, so you can pick per component and change your
mind later. See the [API overview](/api/) for how to choose.
:::

## Step 2: Create an Apollo Client

Create a file to configure your Apollo Client instance:

```ts twoslash
// src/apollo.ts
import { ApolloClient, HttpLink, InMemoryCache } from '@apollo/client'

export const apolloClient = new ApolloClient({
  link: new HttpLink({ uri: 'http://localhost:4000/graphql' }),
  cache: new InMemoryCache(),
})
```

## Step 3: Provide Apollo Client to Vue

Use Vue's provide/inject system to make the client available to every component:

```ts twoslash
// @filename: apollo.d.ts
import type { ApolloClient } from '@apollo/client'

export const apolloClient: ApolloClient

// @filename: App.vue.d.ts
import type { Component } from 'vue'

declare const comp: Component

export default comp

// @filename: main.ts
// ---cut---
// src/main.ts
import { DefaultApolloClient } from '@vue/apollo-composable'
import { createApp } from 'vue'
import { apolloClient } from './apollo'
import App from './App.vue'

const app = createApp(App)
app.provide(DefaultApolloClient, apolloClient)
app.mount('#app')
```

:::: composition-api
That's it. You can now use [`useQuery`](/api/composable/functions/useQuery.md), [`useMutation`](/api/composable/functions/useMutation.md), and the other composables in any component.
::::

:::: components-api
That's it. You can now use [`<ApolloQuery>`](/api/components/ApolloQuery),
[`<ApolloMutation>`](/api/components/ApolloMutation) and the rest in any template.
::::

## Step 4: Your first query

Verify the setup with a simple query:

:::: composition-api
```vue twoslash
<script setup lang="ts">
import { TypedDocumentNode } from '@apollo/client'
import { useQuery } from '@vue/apollo-composable'

declare const gql: (literals: TemplateStringsArray, ...placeholders: any[]) => TypedDocumentNode<{ hello: string }, {}>
// ---cut---
const { current } = useQuery(gql`
  query Hello {
    hello
  }
`)
</script>

<template>
  <div v-if="current.loading">
    Loading...
  </div>
  <div v-else-if="current.error">
    Error: {{ current.error.message }}
  </div>
  <div v-else-if="current.resultState === 'complete'">
    {{ current.result.hello }}
  </div>
</template>
```
::::

:::: components-api
```vue twoslash
<script setup lang="ts">
import { TypedDocumentNode } from '@apollo/client'

declare const gql: (literals: TemplateStringsArray, ...placeholders: any[]) => TypedDocumentNode<{ hello: string }, Record<string, never>>
// ---cut---
import { ApolloQuery } from '@vue/apollo-components'
</script>

<template>
  <ApolloQuery
    :query="gql`
      query Hello {
        hello
      }
    `"
  >
    <template #loading>
      Loading...
    </template>
    <template #error="{ error }">
      Error: {{ error.message }}
    </template>
    <template #data="{ data }">
      {{ data.hello }}
    </template>
  </ApolloQuery>
</template>
```
::::

## Set up your AI agent

If you use a coding agent, install the Vue Apollo skill so it writes v5 code instead of v4 code from memory:

```shell
npx skills add vuejs/apollo
```

See [Working with AI](/guide/ai).

## IDE integration

### VS Code

Install the [Apollo GraphQL extension](https://marketplace.visualstudio.com/items?itemName=apollographql.vscode-apollo) and create `apollo.config.js`:

```js
export default {
  client: {
    service: {
      name: 'my-app',
      url: 'http://localhost:4000/graphql',
      // localSchemaFile: './path/to/schema.graphql', // instead of url
    },
    includes: ['src/**/*.vue', 'src/**/*.ts'],
  },
}
```

### WebStorm

Install the [JS GraphQL plugin](https://plugins.jetbrains.com/plugin/8097-js-graphql/) and create `.graphqlconfig`:

```json
{
  "name": "My App",
  "schemaPath": "./schema.graphql",
  "extensions": {
    "endpoints": {
      "Default": {
        "url": "http://localhost:4000/graphql",
        "introspect": true
      }
    }
  }
}
```

## Next steps

Now that Apollo Client is set up, learn how to fetch data:

[Queries →](/data/queries)
