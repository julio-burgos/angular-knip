# Copilot Instructions

## Project Overview

`angular-knip` (`angular-knip`) is a CLI tool and Node.js library that detects unused Angular artifacts (components, services, pipes, modules, directives) by statically analyzing TypeScript source files and HTML templates using the TypeScript compiler API.

## Build & Dev Commands

```bash
npm run build      # Production build via tsdown → dist/
npm run dev        # Watch mode build
node dist/cli.mjs --help   # Smoke test (the only "test" that exists)
DEBUG=1 node dist/cli.mjs <path>  # Enable stack traces on errors
```

Always build before running the CLI locally (`npm run build` first).

## Architecture

The pipeline has five layers, each a single class:

1. **`FileScanner`** (`src/scanner/file-scanner.ts`) — globs for `**/*.ts` and `**/*.html`, respects exclude patterns, validates that a directory is an Angular project.
2. **`TypeScriptParser`** (`src/parser/typescript-parser.ts`) — uses the TypeScript compiler API (`import ts from 'typescript'`) to parse `.ts` files and extract `AngularArtifact` objects (components, services, pipes, modules, directives).
3. **`TemplateParser`** (`src/parser/template-parser.ts`) — scans HTML files and inline templates for selector usage and pipe syntax (`| pipeName`).
4. **`UsageAnalyzer`** (`src/analyzer/usage-analyzer.ts`) — orchestrates the full pipeline: scan → parse → analyze templates → analyze class-level usage → generate `AnalysisReport`.
5. **`ConsoleReporter`** (`src/reporter/console-reporter.ts`) — formats and prints the `AnalysisReport` to stdout.

**Two entry points** (both built by tsdown):
- `src/cli.ts` → `dist/cli.mjs` (binary, uses Commander)
- `src/index.ts` → `dist/index.mjs` (public programmatic API)

All types are defined in `src/types.ts`. The key domain types are `AngularArtifact`, `AnalysisReport`, `AnalyzeOptions`, and `Usage`.

## Key Conventions

- **ESM throughout**: `"type": "module"` in `package.json`. All internal imports use `.js` extensions (e.g., `'./types.js'`), even though the source files are `.ts`. Do not use `.ts` extensions in imports.
- **TypeScript strict mode**: `"strict": true`. No implicit `any`.
- **TypeScript compiler API for parsing**: Use `import ts from 'typescript'` (not `@angular/compiler`) for AST analysis of `.ts` files. `@angular/compiler` / `@angular/compiler-cli` are available but currently not the primary parsing approach.
- **Exit codes**: The CLI exits `1` when unused artifacts are found (CI/CD contract). Do not change this behavior.
- **Error handling in analyzer**: Files that fail to parse are silently skipped (`continue`) so one bad file doesn't abort the scan.
- **`sourceFile: any`** in `ParsedFile` type is intentional to avoid TypeScript version coupling with the compiler API's `SourceFile` type.
- **No test suite**: There are no unit or integration tests. Validate changes by running a build and pointing the CLI at a real Angular project.
