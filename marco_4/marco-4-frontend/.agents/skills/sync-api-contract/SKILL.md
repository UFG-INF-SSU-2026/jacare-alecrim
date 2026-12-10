---
name: sync-api-contract
description: Export OpenAPI 3.1 schema from the live HTTPS FastAPI backend (`../backend`) and regenerate TypeScript types and TanStack Query hooks.
---
# Cross-Folder FastAPI -> React Native Contract Sync

1. **Ensure the Backend is Running (HTTPS on `127.0.0.1:8443`):**
   From `marco_4/`, start the backend stack if it is not already healthy:
   ```powershell
   docker compose up -d
   ```
   Verify `https://127.0.0.1:8443/health` responds `200 {"status":"ok"}` (using `../certs/cert.pem`).

2. **Export Live OpenAPI 3.1 Schema as UTF-8 (`docs/openapi.json`):**
   From `marco-4-frontend/`, download `https://127.0.0.1:8443/openapi.json` trusting `../certs/cert.pem` and write pretty-formatted JSON to `docs/openapi.json`:
   ```powershell
   node -e "const https=require('node:https'),fs=require('node:fs'); const ca=fs.existsSync('../certs/cert.pem')?fs.readFileSync('../certs/cert.pem'):undefined; https.get('https://127.0.0.1:8443/openapi.json',{ca,rejectUnauthorized:Boolean(ca)},res=>{let d='';res.on('data',c=>d+=c);res.on('end',()=>{if(res.statusCode!==200){process.exit(1);} fs.writeFileSync('docs/openapi.json',JSON.stringify(JSON.parse(d),null,2)+'\n','utf8');});}).on('error',e=>{console.error(e);process.exit(1);});"
   ```
   *Offline fallback (if Docker is stopped):*
   ```powershell
   $env:PYTHONPATH = "src"
   uv --directory ..\backend run python -c "import json; from main import app; open('../marco-4-frontend/docs/openapi.json', 'w', encoding='utf-8').write(json.dumps(app.openapi(), indent=2) + '\n')"
   ```

3. **Regenerate TypeScript Types (`src/api/schema.d.ts`):**
   Run:
   ```powershell
   pnpm generate:api
   ```
   Verify `src/api/schema.d.ts` contains full `components['schemas']` (`Channel`, `FieldMetadata`, `FieldValue`, `Reading`, `LoginPayload`, `TokenResponse`, `Role`, `AcConfigStatus`, `AcThresholdPayload`, `AcThresholdStatus`, `HTTPValidationError`, `ValidationError`).

4. **Keep `src/api/types.ts` and `src/api/hooks/` Aligned:**
   - Derive all exported API contract types in `src/api/types.ts` directly from `components['schemas']`, `operations`, and `paths` in `src/api/schema.d.ts`. Never hand-write duplicate interfaces or empty-schema normalization workarounds.
   - Use `process.env.EXPO_PUBLIC_API_URL` (defaulting to `https://localhost:8443`) with JWT Bearer auth middleware (`POST /api/v1/auth/login`), RBAC (`viewer` vs `operator`), WSS (`wss://.../api/v1/ws/readings?token=<access_token>`, close code `1008`), and AC threshold endpoints (`GET/POST /api/v1/actuators/ac-threshold`).

5. **Verify Compilation & Tests:**
   Run `pnpm typecheck && pnpm test` inside `marco-4-frontend/` and fix any breaking contract changes before concluding.
