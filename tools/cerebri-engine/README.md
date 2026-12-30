# Cerebri local preview for Main and Mobile

This developer build offers a read-only time search. Standard builds leave it off.
The existing Electron host, native binary allowlist, IPC, CSP, sync schema, cloud API
and execution lifecycle remain unchanged. Production rollout still needs the
independent qualification described in [N2](../../packages/nexus-core/src/planning/cerebri/N2-preview.md).

## Build in the existing workspace

The Windows preview build requires the adjacent `Nexus Cerebri Project` to have clean Rust inputs at
`8458196e788d852909f94091c3f524fa2e89bbde`. The prototype uses the Rust integration
boundary with CPIR 0.2 and Integration 0.1. Install the normal Main, Mobile and
nexus-core dependencies. From the Ecosystem root, use PowerShell and Node 24+.

```powershell
rustup toolchain install 1.97.0 --profile minimal --component rust-src --target wasm32-unknown-unknown
cargo +1.97.0 build --locked --manifest-path '../Nexus Cerebri Project/Cargo.toml' -p cerebri-node --bin cerebri-node-bridge
npm ci --ignore-scripts --prefix tools/cerebri-engine
npm run build --prefix tools/cerebri-engine
npm test --prefix tools/cerebri-engine
$env:NEXUS_CEREBRI_PREVIEW = '1'
npm --prefix 'Nexus Main' run build:cloud-beta
npm --prefix 'Nexus Mobile' run build:cloud-beta
Remove-Item Env:NEXUS_CEREBRI_PREVIEW
```

The same flag works with regular Vite builds and dev servers. The generated worker
stays under the ignored `.cache/target` directory. Binaryen translates the import-free
Wasm module to static JavaScript for the existing script policy. The Vite plugin
checks the exact pair of worker and Wasm digests. The Windows developer workspace
and hosted runner produced different Wasm bytes with the same Rust sources.
Both builds use `rust-src` and have separate pins in `vite.mjs`. Another environment
may produce a different file. Investigate any mismatch and compare to native Rust
before reviewing a new pin. No binaries or generated source are versioned here. Build-time hashing
assumes a trusted local app package.

## Try it

1. In Agenda, use an existing open task and a day with confirmed coverage.
   The existing *Verfügbarkeit* editor records one working window and the user's
   explicit coverage statement. Saving it is an ordinary manual Nexus edit.
2. In *Zeit einplanen*, choose the task, enter the duration and click *Passende Zeit
   finden*. Select one window if multiple windows exist. Optionally narrow it and
   click *Vorschläge suchen*. This search cannot persist, move or book anything.
3. For an optional chat comparison, use a linked Main or Mobile client with
   a current sync and workspace-wide read access. Enter `agent` in the terminal
   and select *Chat & Zeiten*, or open *Plugin* in the Cloud Agent tab.
   Choose *Zeit mit Cerebri finden*, search, then *Als Chat-Entwurf übernehmen*.
   Check the visible text and delivery mode. Only the separate send button
   transfers a message through the existing direct or plugin path. Discarding
   the draft leaves the ordinary composer untouched. The plugin path makes a
   message available for retrieval in ChatGPT. Direct replies also require the
   existing direct-mode consent and account capability. Switching to another
   Agent mode discards the transient time draft and cancels pending verification.
   The personal desktop chat and local orders never receive the draft.

## Boundaries

- The source is the current local Nexus projection. Complete coverage requires
  confirmation of all busy sources. No external calendar is crawled. Unsupported
  recurrence, partial imports, date-only deadlines, unresolved prerequisites,
  invalid instants and coverage gaps stop the preview.
- Each explicit invocation has a fresh local analysis scope. No cloud grants
  are minted. The projection aliases busy events and active blocks and omits
  user text. Search stays inside one validated window on a 15-minute grid.
  For today, elapsed starts are skipped on that grid. The budget is 64 candidates.
- A single disposable worker receives only FIND_SLOT with zero mutation authority
  after the manifest check. Cancellation, timeout or protocol failure closes the
  worker. No secondary solver runs. The client checks the response and local
  conflicts, preserves Rust ordering and displays at most three alternatives.
- Only the selected times, duration, zone, search status and a comparison question
  are included in a chat draft. It contains no title, task ID, busy event, source ID
  or raw evidence. The linked session, device, grant, workspace, last successful
  sync (under 60 seconds) and local data must remain current. A fresh account,
  device and grant check precedes transfer. Chat answers are advisory text.
  Existing channel retention and permissions apply after an explicit send.

## Verify

```powershell
node tools/typecheck-nexus-core.mjs
npm test --prefix packages/nexus-core
node --test tools/cloud-foundation/*.test.mjs
node tools/cerebri-engine/node_modules/playwright/cli.js install chromium --only-shell
npm run test:browser --prefix tools/cerebri-engine
```

The standard public suite runs the worker contract tests without local build artifacts.
The separate Windows CI job builds the pinned source and compares complete results
with the adjacent debug bridge and Wasm. It builds both opt-in clients and runs
the Chromium fixtures. The build remaps local paths before hashing the worker.
They use synthetic planning data, a real worker and an in-memory chat transport.
They block external requests. Native packaging, physical devices and live ChatGPT
delivery require separate verification.
