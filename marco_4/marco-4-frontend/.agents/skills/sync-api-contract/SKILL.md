---
name: sync-api-contract
description: Export OpenAPI 3.1 schema from the sibling FastAPI backend and regenerate TypeScript types and TanStack Query hooks.
---
# Cross-Folder FastAPI -> React Native Contract Sync

1. **Export OpenAPI Schema as UTF-8 (`docs/openapi.json`):**
   Run the following command from `marco-4-frontend` (using `uv --directory` so FastAPI loads its `.env` file and `PYTHONPATH=src` so `src/main.py` resolves internal imports):
   - **Windows (PowerShell):**
     ```powershell
     $env:PYTHONPATH = "src"
     uv --directory ..\marco-4-comp-ubiqua-main run python -c "import json; from main import app; open('../marco-4-frontend/docs/openapi.json', 'w', encoding='utf-8').write(json.dumps(app.openapi(), indent=2))"
     ```
2. **Regenerate TypeScript Types:**
   Run `pnpm generate:api` (or `npx openapi-typescript docs/openapi.json -o src/api/schema.d.ts`) to update `src/api/schema.d.ts`.
3. **Update TanStack Query Hooks:**
   Inspect any schema changes and update or create typed hooks in `src/api/hooks/` using `process.env.EXPO_PUBLIC_API_URL` (defaulting to `http://localhost:8000`). Never hand-write interfaces that duplicate schemas in `docs/openapi.json`.
4. **Verify Compilation:**
   Run `pnpm typecheck` and fix any breaking contract changes across hooks and UI components before concluding.