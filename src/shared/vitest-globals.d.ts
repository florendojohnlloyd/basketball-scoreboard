// Type declarations for the vitest globals (describe/it/test/expect/vi…).
// vitest.config.ts enables `globals: true`, so test files use them without
// importing. This file lives in src/shared because both tsconfig.web.json and
// tsconfig.node.json include it. Type-only — nothing is bundled.
/// <reference types="vitest/globals" />
