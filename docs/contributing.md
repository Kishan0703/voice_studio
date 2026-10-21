# Contributing

Thanks for contributing to Voice Studio.

## Setup

Follow [docs/local-development.md](local-development.md) to get the app and
media bridge running locally.

## Code style

Voice Studio is strict TypeScript. Before opening a PR, run:

```bash
npm run check
```

This runs `tsc --noEmit`, ESLint, and a production build in sequence.

## Commit convention

- `docs:` for documentation changes
- `feat:` for new features
- `fix:` for bug fixes
- `refactor:` for code restructuring

## Adding an API route

1. Add the route under `src/app/api/`.
2. Update [docs/api.md](api.md).
3. Add a health or integration check where relevant.
