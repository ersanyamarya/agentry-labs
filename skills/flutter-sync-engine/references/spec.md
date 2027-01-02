# The sync engine

The specification of the engine in `lib/core/sync/`, from gentlemans-stack's Phase 13 work on top of commit 98fbe29 (uncommitted when copied; release 1.5.0 is the last release).
"The write protocol" is the server contract below. "F3" and similar names are the rules in this file, and
names such as iam-service, `todo.update` and `init-project` are the stack's example: read them as your auth service, your
record type and your project setup.

The engine keeps a copy of records on the phone, accepts changes at once, and sends them later by "The write protocol". "Row"
means one record in the phone's store. "Parent" is a workspace, "child" a todo. Rules have a letter and a number, so tests and
reviews can name them.

**What the server must support**

| Need | Contract |
|---|---|
| Key and version | `create` and `update` take an `Idempotency-Key` header; `update` needs the record's `version`, `delete` may send it |
| Replay | A repeated key answers as the first call did, so only the server makes ids |
| Errors | The body has a `code`, and a `data.cause` such as `version_outdated`, `request_in_progress`, `idempotency_key_reused` or `not_a_member` |
| Lists | Cursor pages (`nextCursor`); no change feed or delete log is needed |
| Keys kept | Long enough for K7: the app stops resending a create after 29 days |
| From a browser | CORS allows the `idempotency-key` header, and `Retry-After` is readable |

**The store**

- **S1.** One Hive box per record type, one JSON text per row, plus a box `meta` with the owner. No Hive adapters: a row can then
  gain a field without generated code.
- **S2.** A row's `id` is made on the phone and never changes: a random UUID for a record made here, the server's id for a loaded
  one. The server's id is a separate field, `serverId`. Children name their parent by the phone's `id`. So an answer to a `create`
  changes one row, and no child or open page has to be moved to a new id.
- **S3.** A row holds:

| Field | Meaning |
|---|---|
| `saved` | The server's last known copy with its version. Empty for a record the server has not confirmed |
| `waiting` | The person's change: kind, changed fields, `baseVersion`, `key`, and `change`, a number that rises with each edit |
| `attempt` | A frozen copy of `waiting` as it was sent, with `firstSentAt`. Present while the answer is unknown |
| `refusal` | The cause and time, when the server refused it |
| `gone` | The server no longer lists this record for this person (L5, and a refused change of a deleted record) |

- **S4.** Screens show `saved` with the fields of `waiting` on top. They read only the store, never an answer.
- **S5.** Each step is one write of one row. After waiting for a request, the engine reads the row again before it changes it.
- **S6.** A row that cannot be read is skipped, kept and logged without its content. A box that cannot be opened is never deleted
  by itself: the app says so and offers to try again or to delete the saved data, naming that unsent changes are lost.
- **S7.** On the web the store lives in memory only, so a reload loses unsent changes. Two tabs would otherwise overwrite each
  other's rows, and a shared computer would keep the data.
- **S8.** Boxes are not encrypted. An app with sensitive records must encrypt them and accept that a lost key loses unsent
  changes.

**States**

| State | The person edits | The person deletes | The server accepts | The server refuses | Missing from a full load |
|---|---|---|---|---|---|
| Synced | Waiting update | Waiting delete | – | – | Row removed |
| Waiting create | Stays | Never sent: row removed. Sent: K5 | Synced | Refused | Kept |
| Waiting update | Stays | Waiting delete, same `baseVersion` | Synced | Refused | Kept; the server decides |
| Waiting delete | Not shown | Not shown | Row removed | Refused, shown again | Row removed |
| Refused | Waiting again, new key | Refused create: row removed. Else waiting delete | – | – | Kept, marked as gone |

- **T1.** An edit that ends equal to `saved` with no `attempt` makes the row synced. Nothing is sent.
- **T2.** Discarding a refused change removes a create, and shows `saved` for the others. A record that is gone is removed.
- **T3.** `baseVersion` is the version the form was filled from. Later loads update `saved`, never `baseVersion`.

**Sending**

- **K1.** The key is made with the change and saved in the same write. An edit before the first send replaces input and key.
- **K2.** `attempt` is saved before the request leaves. Every retry sends exactly that input, version and key.
- **K3.** On success `saved` becomes the answer and `attempt` is cleared. `waiting` is cleared only if its `change` is the one
  sent.
- **K4.** An edit made while an answer is unknown stays in `waiting`. The old attempt is settled first. The edit then goes out as
  an update with a new key and the version from that answer. Sending it earlier would make the person clash with their own change.
- **K5.** A delete made while an answer is unknown also waits for it, because only the answer holds the id or the new version. If
  a create was refused, the row is removed and nothing is sent.
- **K6.** An update sends only the changed fields. Done and not done go through `todo.update`, never `todo.complete`, so a todo
  has one kind of change. A delete sends its version, because it can be days old.
- **K6a.** A `create` takes only the title or the name. A field set before the create was sent, such as done, follows as an
  update with a new key and the version from the answer.
- **K7.** A `create` first sent 29 or more days ago without an answer is not sent again. It becomes refused with the cause
  `create_expired`. The same applies when the phone's clock is over an hour before `firstSentAt`. After a load, the person chooses
  "send as new", with a new key, or "discard". A create that was never sent has no limit.
- **K8.** After `version_outdated` the engine loads the list. If `saved` already equals the change, the row is synced: the earlier
  send had arrived. Otherwise it stays refused until the person decides. "Edit again" needs that load, and takes its version as
  `baseVersion`.

**Order in a run**

- **O1.** Create and update parents, then children, then delete children, then parents. Inside a step, the oldest change goes
  first.
- **O2.** A child is not sent while its parent has no `serverId`. If the parent's create is refused, the child waits with it, and
  is discarded only together with it, after the person agreed to the number of children.
- **O3.** Deleting a parent hides its children and holds their changes back, after a question that names how many are unsent. When
  the server accepts the delete, the children's rows are removed. When it refuses, they come back with their changes.
- **O4.** One run at a time: send, then load. A change made during a run starts another one after it.

**Loading**

- **L1.** A run loads the workspaces, the todos of the open workspace, and any list with a change refused for its version. It asks
  for pages of 100 until there is no `nextCursor`.
- **L2.** Rows are removed only after every page arrived. A failed load changes nothing and never empties a list.
- **L3.** A load writes `saved` only. It never touches `waiting`, `attempt` or `refusal`.
- **L4.** While a create in a list has an unanswered attempt, records the phone does not know are held back from that list: one of
  them may be that create. `create_expired` ends this.
- **L5.** When a workspace is missing from a complete load, its synced todos go too. Todos with waiting changes become refused
  with `not_a_member`, and stay listed under the workspace's name until the person discards them.

**Failures**

An answer counts as the service's only if its body has the error model's `code`. The names below are its `data.cause`; the
`code` beside it is the general one, such as `RESOURCE_CONFLICT` or `USER_UNAUTHORIZED`. A 4xx without one, such as from a proxy or a
wrong address, is a retry. This also stops a stray 404 from passing as a finished delete.

| Answer | Group | What happens |
|---|---|---|
| None, a timeout, 502, 503, 504, a 4xx other than 401 without `code` | Retry | The run stops |
| 408, 429 | Retry | The run stops, for at least `Retry-After` |
| 500, or a success whose body cannot be read | Retry | This row and its children wait, others go on. After three in a run, it stops |
| 409 `request_in_progress` | Retry | This row waits, others go on |
| 401 | Pause | F3 |
| 404 on a delete, or `not_a_member` on deleting a workspace | Done | Row removed |
| 409 `version_outdated` | Refused | K8 |
| 409 `idempotency_key_reused` or `idempotency_key_invalid` | Refused | Also logged as an error: a bug in the app |
| Any other 4xx with `code` | Refused | The cause is kept for the message. Never sent again by itself |

- **F1.** The wait grows from 15 seconds, doubling to 5 minutes, plus up to 20 % at random. A run that sends something resets it.
- **F2.** Coming back online, reopening the app and "Sync now" skip the wait, but never `Retry-After`.
- **F3.** On a 401 the run pauses and the app asks iam-service for the session. No session: the person is signed out, and all rows
  stay. A valid session, or no answer: the person stays signed in and the run is retried.
- **F4.** Nothing is sent while the app is closed or in the background. Being online is only a reason to try, never proof of a
  connection.

**Accounts**

The owner in `meta` is the id of the iam-service user, never Firebase's. It is saved before the first row.

| Owner in the store | Signed-in user | What happens |
|---|---|---|
| Same | Same | Go on |
| Another user | Any | No unsent changes: wipe. Else ask first, showing only their number: delete them, or sign out again |
| `guest`, or unknown with creates | Has no workspaces | Set the owner, then send |
| `guest`, or unknown with creates | Has workspaces | Stop and ask: add to the account, or delete. Signing out leaves the guest's data as it was |
| Unknown, no creates | Any | Keep the rows, set the owner, then load |

- **A1.** A wipe first notes in `meta` that it started, then removes every row, waiting deletes included, then the owner and the
  note. A start that finds the note finishes the wipe before anything else. Nothing of one account is ever sent for another.
- **A2.** While a question is open, nothing is sent and nothing loaded is stored. The question comes from the store's state, so it
  returns after a restart. "Add" is one write, the new owner, made before anything is sent. "Delete" wipes first and sets the
  owner after.
- **A3.** Signing out by hand wipes the store. With unsent changes the app first names their number and offers to send them, to
  sign out and lose them, or to cancel. An ended session (F3) wipes nothing, and shows nothing until someone signs in.
- **A4.** Every run belongs to a session number that rises on sign-in, sign-out and wipe. A late answer from an old session is
  dropped. If its row still exists, the same key brings the answer again.
- **A5.** Without a network the app starts with the user saved beside the token, and shows that user's rows.

**Use without signing in** (decided by the user on 2026-12-31)

- **G1.** The app can be used without an account. The developer chooses when making the project; one setting in `lib/core/config/`
  holds it.
- **G2.** `init-project` asks for the app product only: "Can people use the app without signing in (yes or no) [no]". The flag is
  `--allow-guests`. Without a terminal, or with `--yes`, sign-in is required. The answer is recorded like the others. The web
  product refuses the flag.
- **G3.** The example app in this repo has it on, so its tests cover the guest entry and the merge question.
- **G4.** With it on, the sign-in page has "Continue without an account", and settings has "Sign in". A guest creates workspaces
  and todos, all waiting creates that are never sent. Members and invitations ask for sign-in. On the web the entry says that a
  reload deletes the data (S7).
- **G5.** With it off, the sign-in page has no such button. The engine's guest rules stay and are tested, so guest data from an
  older version of the app still gets its question.
- **G6.** "Add to the account" adds the guest's workspaces beside the existing ones. Workspaces are not combined.

**The app is closed at any step**

| Closed after | At the next start |
|---|---|
| The change is saved, before `attempt` | Sent as a first send |
| `attempt` is saved, before the request left | The same request is sent; the server runs it once |
| The server stored it, before the answer arrived | The same request is sent; the server replays the answer |
| The answer arrived, before the row was written | As above |
| The row was written | Nothing to do |
| A parent was accepted, before its children | The children are sent with the parent's `serverId` |
| In the middle of a load | The rows written so far are correct; nothing was removed; the next load finishes |
| In the middle of a wipe | The note in `meta` is found and the wipe is finished (A1) |

Rows survive an ended app. After a power cut the last write can be missing, because the system had not put it on the disk yet.

**What the person sees**

- **P1.** A change shows at once. A small mark says "waiting" until the server has it. Waiting and retries never open a message.
- **P2.** The page frame shows one status: up to date with the time, sending, offline with the number waiting, or the number that
  needs attention.
- **P3.** A list names every waiting and refused change. A refused one says why in plain words, shows the person's text and the
  server's, and offers "edit again" and "discard". Causes the app does not know get a general text.
- **P4.** The first load shows progress, and a first load without a network says so. An empty list is never shown as "no todos"
  before a load has succeeded, except for a guest.

**When an app needs an outbox**

- **B1.** The engine sends the final state of a record: three offline edits become one update. Use an outbox when each action
  counts or their order does, such as start, pause and finish, or a message in a chat. The engine has none.
- **B2.** An outbox is its own box with one entry per action: key, owner, action, the record's phone `id`, input and time. It
  sends in order, and a retry stops everything behind it. A refused entry becomes a note for the person, and the next one is sent.
- **B3.** It uses the engine's controller, failure table, accounts and wipe. In a run it comes after creates and updates and
  before deletes, so its records have a `serverId`. A record type belongs to the engine or to an outbox, never to both.

**Tests**

Unless noted, they use a fake server that can hold, drop and repeat answers, and a clock the test sets. "Restart" closes the store
and opens it again.

1. Offline create, edit and delete show at once and survive a restart (S4).
2. A create gets its `serverId`; the row's `id` and its children stay the same (S2).
3. The answer to a create is lost: the retry has the same key and input, and one record exists (K2).
4. A restart after each row of "The app is closed at any step" gives the stated result.
5. An edit during a create or update with a lost answer: old attempt first, then an update with a new key and the answer's version
   (K4).
6. A delete during a create with a lost answer deletes the created record; after a refused create it sends nothing (K5).
7. A slow answer does not clear a newer edit (K3).
8. An edit back to the saved value sends nothing (T1).
9. A form opened before a load sends the version it was opened with (T3).
10. An old version is refused, the list is loaded, both texts are there, and nothing is sent until the person decides (K8).
11. A refused version whose saved value equals the change becomes synced (K8).
12. A create first sent 28 days ago is sent, one of 29 days asks, and a never-sent one of 60 days is sent. A clock set back asks
    (K7).
13. Every line of the failure table, each with and without `code`.
14. The wait grows, has its limit, resets, and is skipped by hand but not past `Retry-After` (F1, F2).
15. 100 creates against a limit of 30 a minute all arrive once.
16. A 401 with a valid session, with no answer from iam-service, and with no session (F3).
17. The order of a run with parents, children and deletes (O1).
18. A child waits for its parent, also when the parent is refused (O2).
19. Deleting a workspace with unsent todos asks, then sends one delete; a refusal brings the todos and their changes back (O3).
20. A change during a run is sent by the next one, and two runs never overlap (O4).
21. A load keeps waiting, sent and refused changes, and removes synced rows the server no longer has (L2, L3).
22. A load that fails on its second page changes no row's presence (L2).
23. An unanswered create does not appear twice after a load (L4).
24. Lost membership keeps unsent todos as refused (L5).
25. Every line of the account table, with a restart while a question is open (A2).
26. A wipe removes waiting deletes, is finished after a restart in the middle, and an answer arriving after it writes nothing (A1,
    A4).
27. Signing out by hand with and without unsent changes (A3).
28. Starting without a network keeps the user and the rows (A5).
29. Guest use on and off: the entry, a guest's work after a restart, and sign-in to an empty and to a used account (G1 to G6).
30. An unreadable row and an unreadable box lose nothing without a yes (S6).
31. No log line holds a title, a name, a key or a token.
32. Against the real services with the Auth emulator: changes made offline arrive once after a restart and a dropped answer, and
    an edit on an old version is refused. In a browser, a create from another origin passes.
