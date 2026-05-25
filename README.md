# kanban

A **board view** of your task trackers. Optional (install from the store), not a
default app.

Each tracker is a **column**; **drag a card by its ⠿ handle** (works on touch and
mouse) to another column to move the task to that tracker, or within a column to
reorder. Add/complete/edit/delete cards, add columns.

It's just a **different view of the same data as
[tasks](https://github.com/solid-apps/tasks)** — the SolidOS **`wf:Tracker`**
model under `/public/tracker/` (`ical:Vtodo` issues). So edit in kanban and see
it in tasks/pilot, and vice-versa.

```jsonc
// /public/tracker/<slug>-data.jsonld  (one file per column)
{ "@type":"Tracker", "title":"…", "issue":[
   { "@id":"#Iss…", "@type":"Vtodo", "summary":"a card",
     "status":"NEEDS-ACTION"|"COMPLETED", "created":"…", "modified":"…" } ] }
```

Reads/writes use `window.xlogin.authFetch`; sign in (login pill) to edit.

## License

AGPL-3.0-only.
