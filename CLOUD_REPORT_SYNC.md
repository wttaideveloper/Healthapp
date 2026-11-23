# Cloud report synchronization

Status: implemented in client source. It has not been built, tested, migrated, or runtime-verified.

## Architecture

PostgreSQL is the authenticated source of truth. Native SQLite and web AsyncStorage remain the offline cache. Local changes are committed before network work and create durable UUID mutation records. `reportSyncCoordinator.ts` performs one synchronization job at a time for the current account:

1. Durably mark eligible pre-sync local records owned by that exact account as pending, without uploading yet.
2. Pull and transactionally apply every server page from the account's saved cursor.
3. Upload ordered batches of at most 100 mutations.
4. Pull again for server-confirmed state.

Only a pull response's `nextCursor` advances the account cursor. Upload `changeSequence` values are never used as cursors.

## Native additive schema

`reports`, `groups`, and `report_groups` gain:

- `server_version`
- `updated_at`
- `deleted_at`
- `sync_status`
- `last_mutation_id`

New tables:

- `report_sync_state`: account-scoped pull cursor and last successful sync time.
- `report_sync_mutations`: account-scoped mutation JSON, durable UUID, entity IDs, state, attempt count, safe error text, and optional server conflict snapshot.

The migration uses `PRAGMA table_info` plus additive `ALTER TABLE` operations. It does not drop, recreate, reassign, or delete existing records.

Web stores equivalent metadata on report/group/link objects and uses `web_report_sync_mutations` and `web_report_sync_state`. All web writes share the existing report-storage serialization lock.

## Isolation and legacy rules

- The active account comes from the persisted authenticated session, never a screen-supplied owner.
- Queue reads, acknowledgements, cursors, and pulls are account-scoped.
- A request finishing after an account switch cannot acknowledge or apply data for the new account.
- Downloaded rows are always written with the session account ID.
- ID collisions with another local account fail closed rather than overwriting it.
- `user`, `web`, empty, null, and otherwise unassigned records are not discovered or uploaded.
- Guest data remains guest-owned unless the existing explicit transfer is accepted.

## Offline and conflicts

Network errors leave local data and mutation UUIDs intact. Retry uses exponential backoff while offline or while pending changes exist, and foreground/online/History actions also trigger sync.

HTTP 409 never overwrites either side. The atomic upload batch is moved to `conflict`, the newest server change is pulled, and its non-sensitive synchronization state plus server snapshot is stored alongside the local mutation. The local report remains available and History displays a conflict notice. The backend currently has no dedicated conflict-resolution endpoint, so source code deliberately does not perform an automatic last-write-wins retry.

New pending edits for an entity that already has a conflict remain blocked from upload. Relationship expected versions are derived from the durable operation chain, so offline add/remove/re-add sequences keep their exact server order even when the local link row is temporarily absent.

## Known source limitations

- The backend has no conflict-resolution endpoint and the existing client has no report editor/merge screen. Conflicts are preserved and surfaced, but cannot yet be resolved in-app.
- Native connectivity recovery uses foreground events plus bounded exponential retry. Web additionally listens for the browser `online` event; no new native network-information dependency was introduced.
- SQLite pull pages use a real transaction. AsyncStorage has no transactional primitive, so web applies the page data, queue metadata, and cursor through one serialized `multiSet` operation, which is the strongest guarantee available in the existing web storage architecture.

## Deployment prerequisite

The backend migration `0011_health_report_cloud_sync.sql` and the matching report-sync routes must be deployed before enabling this client in a release. Older backends will return 404 and the client will preserve its local queue.

## Manual verification checklist

1. Fresh account/device: sign in with server reports, confirm pull from cursor `0`, complete report content, groups, and relationships.
2. Same account on two devices: create on device A, sync, foreground device B, confirm the same stable ID and content.
3. Account switch: create pending data as A, sign out, sign in as B, confirm no A rows flash and no A mutation is sent with B's token; return to A and confirm it resumes.
4. Offline create: disconnect, create a report/group/link, close and reopen, reconnect, confirm the same mutation UUIDs are acknowledged once.
5. Timeout after server commit: interrupt the response, retry, confirm `replayed: true` causes no duplicate.
6. Offline delete: delete a synced report, reconnect, confirm the report and link tombstones remove it from another device.
7. Concurrent update: edit the same report on two devices, confirm one receives 409, keeps its local value, stores a conflict snapshot, and shows the conflict notice.
8. Server deletion versus offline edit: delete on A, edit offline on B, reconnect B, confirm the report is not resurrected and the local edit enters conflict.
9. Legacy quarantine: seed owner `user`, `web`, empty, and null rows; confirm none appear for an account, change owner, or enter the queue.
10. Guest transfer: create guest reports/groups, explicitly accept transfer, confirm IDs and links remain stable and then upload only to the chosen account.
11. Cursor transaction: force a local write failure while applying a pull page and confirm the old cursor remains; retry and confirm the page reapplies.
12. Malformed local JSON: seed invalid `answers`/`report_data`; confirm it remains local and is not uploaded.
13. Malformed server response: return missing report fields and confirm no page or cursor is applied.
14. Platforms: repeat new-device, offline retry, deletion, and account-switch checks on Android, iOS, browser, macOS Electron, and Windows Electron.
15. Relationship sequence: offline, add a report to a group, remove it, and add it again; reconnect and confirm the ordered chain restores one active relationship without a false version conflict.
