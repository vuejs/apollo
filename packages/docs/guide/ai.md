# Working with AI

AI coding agents learned Vue Apollo mostly from v4 code. Left to memory, they pass variables as a positional argument, look for `ApolloError`, or import `useResult`, and some of those mistakes fail silently.

Vue Apollo ships an [agent skill](https://agentskills.io) that corrects this. It is a short set of instructions your agent loads when it works with Vue Apollo code.

## Install the skill

Run this in your project:

```shell
npx skills add vuejs/apollo
```

The [`skills`](https://github.com/vercel-labs/skills) CLI adds the skill for the agents it detects, such as Claude Code, Codex and Cursor. Commit the files it creates so your whole team gets the same instructions.

::: tip Vue Apollo v5 only
The skill describes v5 and its compat layer. Do not install it in a project that is staying on v4.
:::

## What it covers

- The v5 signatures of the composables and components.
- Behavior the types do not show, such as when `mutate()` rejects or a result is cleared.
- Upgrading from v4 and Apollo Client 3, with or without the [compat layer](/migration/compat).

For anything else, it points the agent to this documentation and to the installed type declarations.

## Use it

Your agent loads the skill by itself when a task involves Vue Apollo. You can also name it in the prompt, which is useful for larger work:

```text
Use the vue-apollo skill to upgrade this project from Vue Apollo v4 to v5.
Move every file to the compat layer first, then run the type check.
```

Ask the agent to run your type check (`vue-tsc`) after its changes. [Typed documents](/data/typescript) let it catch most remaining mistakes on its own.

## Keep it up to date

The skill follows the `v5` branch. Update it when you upgrade Vue Apollo:

```shell
npx skills update vue-apollo
```

## Next steps

- [Installation](/guide/installation) sets up Apollo Client and Vue Apollo.
- [Migration guide](/migration/guide) explains the upgrade the skill follows.
