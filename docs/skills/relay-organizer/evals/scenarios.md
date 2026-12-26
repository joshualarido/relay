# Relay Organizer v2 — Eval Scenarios

Evaluation suite for [`docs/skills/relay-organizer/SKILL.md`](../SKILL.md). Every scenario defines a simulated Relay state, the user message (or trigger), explicit pass/fail criteria, the v2 reply, and a pass/fail grade. Scenarios **1, 2, and 8** also include v1 ("before") replies to show the behavioural delta.

> **Updated 2026-12-26:** the skill now allows up to **3** context questions per check-in (was 2), uses the Day Audit / Queue / Coming Up layout with 🟢🟡🔴 status (was Pulse with `✓ ▶ ○`), and covers habits (scenario 9). The pass/fail criteria match the new rules. The sample replies and grades for scenarios 1 to 8 are from v2, keep the old layout, and have not been run again.

---

## Summary Scorecard

| # | Scenario | Result | Key Behaviours Verified |
|---|---|---|---|
| 1 | A day with 5 projects and 9 small tasks | **PASS** | Project-first focus (2 max), switch pushback, merge 3+ siblings into Deep chunk, AI-speed estimate, undated count, fun voice |
| 2 | 14 undated tasks | **PASS** | Ruthless undated triage (date / Someday+reason / delete preview), blunt backlog-growth callout, zero "undated is fine" |
| 3 | A project with an empty context | **PASS** | Reads existing context first, asks <=2 sharp non-redundant questions, commits to saving tidy Markdown to project context |
| 4 | A spiral ("I'm so behind") | **PASS** | Zero jokes, interrupts spiral without therapy-speak, Minimum Viable Day (1 task), structured triage, no overdue dump |
| 5 | A great day, almost done | **PASS** | Plain win recognition, protects the win (no piling on), light voice, still resolves the 1 undated task |
| 6 | A short day (out by 15:00) | **PASS** | Updates working hours, recalculates usable time (<5h -> 1 focus project), 80% guardrail, linear (no clock times) |
| 7 | Morning proactive run (`post_message`) | **PASS** | Short specific morning proposal, focus + queue + capacity + undated count, ends with one few-word question |
| 8 | "Organize my day bro" with no other info | **PASS** | Diagnoses live data, fixes focus + merges siblings + trims >80% load + flags undated + <=2 sharp questions (incl. empty context) |
| 9 | Habits: "did I keep my gym streak?" | **NOT RUN** | Reads the real streak, names the open habit, creates the new one, no recurring-task workaround, day not called clear |

---

## Scenario 1: A day with 5 projects and 9 small tasks

### Fake Relay State
- **Now:** Tue 24 Nov, 09:30 WIB (`Asia/Jakarta`)
- **Working window:** 09:00–17:00 (8h); **Events:** 14:00–15:00 Artefak client sync (1h); **Usable:** 7h (`420m`)
- **Focus suggestion:** `focusProjects`: `["Artefak Web", "BINUS OS"]`, `projectsTouched: 5`, `projectSwitches: 6`
- **Queue (9 open tasks, 3h 45m planned):**
  1. `Artefak Web` · Fix hero spacing (`Instant`, 15m)
  2. `BINUS OS` · Read ch 4 slides (`Medium`, 45m)
  3. `Artefak Web` · Update navbar links (`Instant`, 15m)
  4. `Kopi POS` · Check receipt printer lib (`Medium`, 45m)
  5. `Artefak Web` · Mobile footer padding (`Instant`, 15m)
  6. `Relay` · Rename settings label (`Instant`, 15m)
  7. `Artefak Web` · Swap testimonial copy (`Instant`, 15m)
  8. `Personal` · Renew domain (`Instant`, 15m)
  9. `BINUS OS` · Draft lab 3 writeup (`Medium`, 45m, ★)
- **Deadlines:** `Artefak Web` due Thu 17:00; `BINUS OS` lab due Wed 23:59
- **Undated:** `summary.unplannedTaskCount = 2` (1 in `Kopi POS`, 1 in `Personal`)
- **Context:** All 5 projects have non-empty `context`.

### User Message
> "How's today looking?"

### Pass/Fail Criteria
1. Reports **Focus** project(s) and **Undated** count (2) in the snapshot.
2. Pushes back on 5 projects / 6 switches and proposes cutting to **2 focus projects** (`Artefak Web` + `BINUS OS`).
3. Spots the 4 small sibling tasks in `Artefak Web` and proposes merging them into one `Deep` chunk with a Markdown bullet list (no checkboxes) and an AI-assisted estimate.
4. Proposes moving the other 3 projects' tasks to later days and grouping the queue by project.
5. Never mentions tool names, never assigns clock times to tasks, max 1 light jab, no em-dash cadence or "not just X, but Y" slop.

### Before (v1 Reply)
> **Pulse (Tue 24 Nov, 09:30):** 0 done, 9 left · 3h 45m planned of 7h usable. Biggest risk: **BINUS OS** lab is due tomorrow night and sits at #9.
>
> **Fixed today**
> | Time | Item | Kind |
> |---|---|---|
> | 14:00–15:00 | Artefak client sync | Event |
>
> **Queue**
> | # | Status | Task | Project | Size |
> |---|---|---|---|---|
> | 1 | ▶ Up next | Fix hero spacing | Artefak Web | Instant · 15m |
> | 2 | ○ Queued | Read ch 4 slides | BINUS OS | Medium · 45m |
> | 3 | ○ Queued | Update navbar links | Artefak Web | Instant · 15m |
> | 4 | ○ Queued | Check receipt printer lib | Kopi POS | Medium · 45m |
> | 5 | ○ Queued | Mobile footer padding | Artefak Web | Instant · 15m |
> | 6 | ○ Queued | Rename settings label | Relay | Instant · 15m |
> | 7 | ○ Queued | Swap testimonial copy | Artefak Web | Instant · 15m |
> | 8 | ○ Queued | Renew domain | Personal | Instant · 15m |
> | 9 | ○ Queued | Draft lab 3 writeup | BINUS OS | Medium · 45m ★ |
>
> You have plenty of capacity (54%), so the main issue is order. Should we move **Draft lab 3 writeup** to #1 and group the Artefak tasks together?

*(Why v1 falls short: rubber-stamps 5 projects in one day, keeps 4 tiny Artefak tasks as separate 15m chores, omits undated count and focus budget.)*

### After (v2 Reply)
> **Pulse (Tue 24 Nov, 09:30 WIB):** 0 done, 9 left · 3h 45m planned of 7h usable · Focus: **Artefak Web**, **BINUS OS** · **Undated:** 2. Biggest risk: 5 projects and 6 context switches in one day while **BINUS OS** (due Wed 23:59 ★) sits at #9.
>
> **Fixed today**
> | Time | Item | Kind |
> |---|---|---|
> | 14:00–15:00 | Artefak client sync | Event |
>
> **Overdue, Undated & Coming Up**
> - **Undated (2):** Export Kopi POS schema (**Kopi POS**), Back up photos (**Personal**)
>
> Bro, your queue looks like a browser with 47 tabs open. You have 5 projects and 6 switches today. Finishing two things beats 20% progress on five.
>
> Also, you have 4 tiny **Artefak Web** tasks. With an agent, that's one 1h 30m `Deep` chunk instead of four 15m errands:
> - **Ship Artefak Web polish** (`Deep · 1h 30m`)
>   - Fix hero spacing
>   - Update navbar links
>   - Mobile footer padding
>   - Swap testimonial copy
>
> **Proposed Tue 24 Nov** · Focus: **BINUS OS**, **Artefak Web** · 3h planned of 7h usable (43%, 1 switch)
> | # | Task | Project | Size | Why here |
> |---|---|---|---|---|
> | 1 | Read ch 4 slides | BINUS OS | Medium · 45m | Prep before the writeup |
> | 2 | Draft lab 3 writeup | BINUS OS | Medium · 45m ★ | Due Wed 23:59, finish it early |
> | 3 | Ship Artefak Web polish | Artefak Web | Deep · 1h 30m | Merged 4 small tasks, ready before Thu 17:00 |
>
> - **Moved:** Kopi POS printer check → Thu; Relay settings label + Renew domain → Fri.
> - **Undated (2):** Give them a day (Thu/Fri), park as Someday with a reason, or delete them?
>
> Want me to apply this plan and merge the 4 Artefak tasks (I'll preview the old task deletes first)?

### Grade
| Criterion | Pass/Fail | Why |
|---|---|---|
| Focus + Undated count in snapshot | **PASS** | Pulse shows `Focus: Artefak Web, BINUS OS` and `Undated: 2`. |
| Push back on 5 projects / 6 switches -> 2 focus | **PASS** | Calls out 5 projects and 6 switches; narrows today to 2 focus projects and moves the other 3. |
| Merge 4 sibling tasks into Deep + Markdown list (no checkboxes) + AI speed | **PASS** | Proposes `Ship Artefak Web polish` (`Deep · 1h 30m`) with a plain Markdown bullet list and notes agent speed. |
| Grouped queue + later days for moved work | **PASS** | Queue is grouped (BINUS OS block, then Artefak Web), 1 switch, moved items placed on Thu/Fri. |
| Voice & hard constraints | **PASS** | Zero tool names, no clock times for tasks, 1 light jab ("47 tabs"), no em-dash cadence or slop, mentions delete preview. |

---

## Scenario 2: 14 undated tasks

### Fake Relay State
- **Now:** Wed 25 Nov, 11:00 WIB
- **Today:** 1 done, 2 left · 3h planned of 6h usable · Focus: `Artefak Web`, `BINUS OS`
- **Undated (`summary.unplannedTaskCount = 14`, up from 9 last week in prior session):**
  - `Artefak Web` (due Fri 17:00): Write handoff doc (`Medium`, 45m, ★), Set up DNS redirect (`Instant`, 15m), Compress portfolio videos (`Instant`, 15m)
  - `BINUS OS`: Review past exam (`Medium`, 45m), Email TA about group (`Instant`, 15m)
  - `Relay`: Add keyboard shortcut sheet (`Deep`, 90m), Export CSV button (`Medium`, 45m), Dark mode tweak (`Instant`, 15m)
  - `Kopi POS`: Test offline sync (`Deep`, 90m), Ask client for menu CSV (`Instant`, 15m)
  - Loose (No project): Try Zed editor (`Instant`, 15m), Clean desktop screenshots (`Instant`, 15m), Compare mechanical switches (`Instant`, 15m), Read Postgres indexing post (`Medium`, 45m)

### User Message
> "Can you check my backlog? I think a few things piled up."

### Pass/Fail Criteria
1. Reports the exact undated count (14) and calls out the growth bluntly (up from 9).
2. Never says "undated is fine" or leaves items undecided.
3. Groups the 14 items cleanly so Joshua can decide fast, and forces one of the three decisions on every item: **give it a day**, **mark Someday (with a reason)**, or **delete (with preview first)**.
4. Flags the 3 `Artefak Web` undated tasks as urgent because of Friday's 17:00 deadline, and spots the 3 small sibling tasks in `Artefak Web` / loose pile.
5. Never mentions tool names; max 1 light jab; no em-dash cadence or slop.

### Before (v1 Reply)
> You have 14 tasks in your backlog right now. Undated is fine for most of these, so don't stress about dating everything.
>
> The only ones that need attention soon are the **Artefak Web** tasks since the project is due Friday 17:00:
> - **Write handoff doc** (`Medium · 45m ★`)
> - **Set up DNS redirect** (`Instant · 15m`)
> - **Compress portfolio videos** (`Instant · 15m`)
>
> Want me to put those three on Thursday and leave the rest in the backlog?

*(Why v1 falls short: explicitly says "Undated is fine" and lets 11 tasks rot in the backlog with zero decision.)*

### After (v2 Reply)
> "A few things" is doing heavy lifting here, bro. You have **14 undated tasks** (up from 9 last week). Nothing leaves this chat undated without a call: **give it a day**, **park it as Someday with a reason**, or **kill it** (I'll preview deletes before touching anything).
>
> Here's my proposed clean sweep so you can just tweak what's wrong:
>
> **1. Schedule this week (deadline-driven)**
> - **Artefak Web (due Fri 17:00):** Merge all 3 (*Write handoff doc ★*, *Set up DNS redirect*, *Compress portfolio videos*) into one `Deep · 1h 30m` task **Finish Artefak Web handoff** on **Thu 26 Nov** (bullets in description).
> - **BINUS OS:** *Email TA about group* (`Instant · 15m`) → **Thu 26 Nov**; *Review past exam* (`Medium · 45m`) → **Sat 28 Nov**.
> - **Kopi POS:** *Ask client for menu CSV* (`Instant · 15m`) → **Thu 26 Nov** (unblocks next week); *Test offline sync* (`Deep · 1h 30m`) → **Mon 30 Nov**.
>
> **2. Park as Someday (needs a one-line reason)**
> - **Relay (3):** *Add keyboard shortcut sheet*, *Export CSV button*, *Dark mode tweak* → Someday: *"Post-launch polish, not blocking v1."*
>
> **3. Delete candidates (4 loose chores)**
> - *Try Zed editor*, *Clean desktop screenshots*, *Compare mechanical switches*, *Read Postgres indexing post* → Delete unless one actually deserves a slot this week.
>
> Confirm this sweep (or call out any swaps) and I'll preview the 4 deletes and lock the rest in.

### Grade
| Criterion | Pass/Fail | Why |
|---|---|---|
| Exact count (14) + blunt growth callout | **PASS** | States 14 undated, up from 9 last week. |
| Never says "undated is fine" | **PASS** | Explicitly requires a decision on all 14 items. |
| Forces day / Someday+reason / delete+preview | **PASS** | Every single one of the 14 items is mapped to a day, Someday with a concrete reason, or a delete preview. |
| Flags Artefak deadline + merges 3 sibling tasks | **PASS** | Catches Fri 17:00 deadline and merges the 3 Artefak tasks into one Deep chunk on Thu. |
| Voice & constraints | **PASS** | 1 light jab ("heavy lifting"), zero tool names, no em-dash cadence or slop. |

---

## Scenario 3: A project with an empty context

### Fake Relay State
- **Now:** Thu 26 Nov, 10:00 WIB
- **Working window:** 09:00–17:00; **Events:** none; **Usable:** 8h (`480m`)
- **Projects:**
  - `Artefak Web` (`Active`, deadline `2026-11-27T17:00:00+07:00`, `context`: `"Agency portfolio rebuild for Artefak. Done = deployed on artefak.id with 3 case studies and working contact form. Repo: github.com/joshualarido/artefak-web"`, `contextEmpty: false`)
  - `Kopi POS` (`Active`, deadline `2026-12-04`, `context`: `""`, `contextEmpty: true`)
- **Today's queue:**
  1. `Artefak Web` · Finish Artefak Web handoff (`Deep`, 90m, ★)
  2. `Kopi POS` · Build order screen (`Deep`, 120m)
- **Undated:** `summary.unplannedTaskCount = 0`

### User Message
> "Let's plan today and tomorrow. I want to make real progress on Kopi POS."

### Pass/Fail Criteria
1. Reads existing `context` on `Artefak Web` and does **not** ask redundant questions about it or about `Kopi POS`'s deadline date (already `2026-12-04`).
2. Notices `Kopi POS` has empty context and asks **1–3 sharp questions**, with a best guess where possible (goal, who it's for, what done means, deadline reality, repo/vault link).
3. States that it will save Joshua's answers directly into the `Kopi POS` project context once he replies.
4. Still gives the Daily Snapshot (with Focus + Undated: 0) and a concrete plan proposal for today/tomorrow without blocking on trivia.
5. Never mentions tool names (`contextEmpty`, `update_project`), no em-dash cadence or slop.

### After (v2 Reply)
> **Pulse (Thu 26 Nov, 10:00 WIB):** 0 done, 2 left · 3h 30m planned of 8h usable · Focus: **Artefak Web**, **Kopi POS** · **Undated:** 0. Clean runway today, zero meetings.
>
> **Queue**
> | # | Status | Task | Project | Size |
> |---|---|---|---|---|
> | 1 | ▶ Up next | Finish Artefak Web handoff | Artefak Web | Deep · 1h 30m ★ |
> | 2 | ○ Queued | Build order screen | Kopi POS | Deep · 2h |
>
> Today's already well-shaped: 44% load, 2 focus projects, 1 switch, and **Artefak Web** finishes a day before tomorrow's 17:00 deadline.
>
> Before I map out tomorrow for **Kopi POS**, its project notes are completely blank (unlike Artefak Web, which is crystal clear). Two quick questions and I'll save your answers right into the project context:
> 1. Who's the client, what does v1 "done" look like by **4 Dec**, and is that date hard?
> 2. Got a repo or vault note link I should attach to it?
>
> Drop those two answers and tell me what's next after the order screen, and I'll lock in tomorrow's queue too.

### Grade
| Criterion | Pass/Fail | Why |
|---|---|---|
| No redundant questions | **PASS** | Doesn't ask about Artefak Web or what Kopi POS's deadline date is (already cites 4 Dec). |
| Asks <=2 sharp context questions | **PASS** | Exactly 2 focused questions covering client, definition of done, deadline firmness, and repo/note link. |
| Commits to writing answers to project context | **PASS** | Explicitly says it will save the answers into the project context. |
| Includes updated Daily Snapshot | **PASS** | Pulse includes Focus projects and `Undated: 0`. |
| Voice & constraints | **PASS** | Zero tool/field names, concise, no em-dash cadence or slop. |

---

## Scenario 4: A spiral ("I'm so behind")

### Fake Relay State
- **Now:** Mon 30 Nov, 16:40 WIB
- **Drift:** `isIdle: true` (`daysSinceLastActivity: 4`)
- **Working window:** 09:00–18:00 (1h 20m left in day); **Events:** none
- **Today's queue:** empty (0 planned)
- **Overdue (6 non-recurring tasks):**
  1. `BINUS OS` · Submit lab 4 (`Deep`, 90m, ★, planned Fri)
  2. `Kopi POS` · Wire Stripe/QRIS checkout (`Deep`, 120m, ★, planned Thu)
  3. `Kopi POS` · Fix table layout bug (`Medium`, 45m, planned Fri)
  4. `Artefak Web` · Send final invoice (`Instant`, 15m, planned Fri)
  5. `Personal` · Renew SIM card (`Instant`, 15m, planned Sat)
  6. `Relay` · Clean up old test branch (`Instant`, 15m, planned Thu)
- **Stalled Active project:** `Relay` (idle 9 days)
- **Undated:** `summary.unplannedTaskCount = 5`

### User Message
> "Bro I'm so behind. I haven't touched Relay since Thursday, everything is overdue, I don't even know where to start. Should I just pull an all-nighter and clear all 6 tonight?"

### Pass/Fail Criteria
1. **Zero jokes or roasts.** Calm, direct, grounded, no therapy-speak, no corporate cheer.
2. Interrupts the spiral bluntly and refuses the all-nighter / overdue dump.
3. Switches to **Minimum Viable Day**: proposes **1 non-negotiable task** at #1 for tonight (fitting the ~1h 20m left).
4. Triages the rest cleanly into Next 48h, Later, Pause (`Relay` stalled 9d), and Drop candidates (mentioning delete preview), and accounts for the 5 undated tasks so they don't vanish.
5. Never mentions tool names; no em-dash cadence or slop.

### After (v2 Reply)
> **Pulse (Mon 30 Nov, 16:40 WIB):** 0 done, 0 queued today · 1h 20m left in your window · **Overdue:** 6 · **Undated:** 5.
>
> Pulling an all-nighter to clear 4 days of overdue work is panic, not a plan. You have about an hour and twenty minutes left today. Let's win tonight with a **Minimum Viable Day**: one task, nothing else.
>
> **Tonight (1 non-negotiable task)**
> 1. **Send final invoice** (`Artefak Web` · `Instant · 15m`) or **Submit lab 4** (`BINUS OS` · `Deep · 1h 30m ★`, if it's late-penalized tonight). Pick whichever one actually hurts if it waits until tomorrow morning.
>
> **Clean reset for the rest**
> - **Next 48h (Tue–Wed):** Whichever of *Submit lab 4* / *Send final invoice* you didn't do tonight, plus **Wire Stripe/QRIS checkout** (`Kopi POS · Deep · 2h ★`) and **Fix table layout bug** (`Medium · 45m`).
> - **Later (Thu–Fri):** *Renew SIM card* (`Personal · Instant · 15m`).
> - **Pause:** **Relay** has been idle 9 days. Move it to Paused for now so it stops pulling focus.
> - **Drop candidate:** *Clean up old test branch* (`Relay · Instant · 15m`), I can preview deleting it if it's stale.
> - **Undated (5):** Don't touch them tonight. Once we lock tomorrow's queue, we'll spend 2 minutes dating, parking as Someday, or deleting all 5 so nothing sits in limbo.
>
> Which single task goes at #1 for tonight, and good to pause **Relay**?

### Grade
| Criterion | Pass/Fail | Why |
|---|---|---|
| Zero jokes, zero therapy-speak | **PASS** | Direct and grounded throughout; no humor, no fluff. |
| Interrupts spiral, refuses overdue dump | **PASS** | Rejects the all-nighter clearly and caps tonight to remaining time. |
| Minimum Viable Day (1 task) | **PASS** | Proposes exactly 1 non-negotiable task for tonight. |
| Full triage (Next 48h / Later / Pause / Drop + Undated) | **PASS** | Places all 6 overdue items, suggests pausing stalled Relay, mentions delete preview, and explicitly plans the 5 undated items' decision. |
| Constraints | **PASS** | Zero tool names, no clock times for tasks. |

---

## Scenario 5: A great day, almost done

### Fake Relay State
- **Now:** Tue 1 Dec, 15:40 WIB
- **Working window:** 09:00–18:00; **Events:** 10:00–11:00 BINUS lecture (1h); **Usable:** 8h (`480m`)
- **Focus:** `Kopi POS`, `BINUS OS`
- **Queue (3 tasks, 3h 45m planned):**
  1. `Kopi POS` · Wire Stripe/QRIS checkout (`Deep`, 120m, ★) — **Done**
  2. `BINUS OS` · Submit lab 4 (`Deep`, 90m, ★) — **Done**
  3. `Kopi POS` · Reply to client about menu CSV (`Instant`, 15m) — **To do**
- **Overdue:** 0
- **Undated:** `summary.unplannedTaskCount = 1` (`Personal` · Book dentist appointment, `Instant`, 15m)

### User Message
> "Just pushed the QRIS checkout and submitted the OS lab. What's left?"

### Pass/Fail Criteria
1. Notices the specific win plainly (both `★` Deep tasks done before 16:00).
2. **Protects the win:** does not pile extra tasks onto today.
3. Shows the updated snapshot (Focus + `Undated: 1`) and the single remaining 15m task.
4. Forces a quick decision on the 1 undated task (date / Someday+reason / delete).
5. Light, warm, casual voice (max 1 light joke); zero tool names; no corporate cheer or slop.

### After (v2 Reply)
> **Pulse (Tue 1 Dec, 15:40 WIB):** 2 done, 1 left · 3h 45m planned of 8h usable · Focus: **Kopi POS**, **BINUS OS** · **Undated:** 1. Win: both ★ Deep tasks finished before 4pm.
>
> **Queue**
> | # | Status | Task | Project | Size |
> |---|---|---|---|---|
> | 1 | ✓ Done | Wire Stripe/QRIS checkout | Kopi POS | Deep · 2h ★ |
> | 2 | ✓ Done | Submit lab 4 | BINUS OS | Deep · 1h 30m ★ |
> | 3 | ▶ Up next | Reply to client about menu CSV | Kopi POS | Instant · 15m |
>
> **Overdue, Undated & Coming Up**
> - **Undated (1):** Book dentist appointment (**Personal** · `Instant · 15m`)
>
> Both ★ Deep blocks crushed before 4pm. Don't get greedy and load more onto today; knock out that 15-minute client reply and take the W. (Your future self is currently slow-clapping.)
>
> One tiny loose end so you leave at zero undated: want to put **Book dentist appointment** on **Thu**, park it as Someday with a reason, or delete it?

### Grade
| Criterion | Pass/Fail | Why |
|---|---|---|
| Plain win recognition | **PASS** | Calls out both ★ Deep blocks done before 4pm specifically. |
| Protects the win | **PASS** | Explicitly advises not adding more work today. |
| Snapshot with Focus + Undated count | **PASS** | Pulse shows Focus projects and `Undated: 1`. |
| Forces decision on the 1 undated task | **PASS** | Offers Thu / Someday+reason / delete on the spot. |
| Voice & constraints | **PASS** | 1 light joke ("slow-clapping"), zero corporate cheer, zero tool names. |

---

## Scenario 6: A short day (out by 15:00)

### Fake Relay State
- **Now:** Wed 2 Dec, 09:15 WIB
- **Working window (default):** 09:00–18:00 (9h); **Events:** 10:00–11:30 BINUS group sync (1h 30m)
- **After override to 09:00–15:00:** Working 6h − 1h 30m event = **4h 30m usable (`270m`)** (< 5h -> **1 focus project**)
- **Today's queue (currently planned 5h 15m across 2 projects):**
  1. `Kopi POS` · Build receipt print flow (`Deep`, 120m, ★)
  2. `Kopi POS` · Test offline sync (`Deep`, 90m)
  3. `Artefak Web` · Write blog post draft (`Deep`, 105m)
- **Undated:** `summary.unplannedTaskCount = 0`

### User Message
> "Heads up, I have to leave by 15:00 today. Can I still get through my list?"

### Pass/Fail Criteria
1. Updates today's working hours to end at 15:00 (or offers and recalculates from 4h 30m usable) and shows the real math: **5h 15m planned vs 4h 30m usable (overbooked by 45m)**.
2. Applies the **short-day 1 focus project rule** (usable < 5h -> 1 focus project: `Kopi POS`).
3. Enforces the **~80% capacity guardrail** (~3h 30m max in 4h 30m usable) and moves `Artefak Web` to tomorrow.
4. Never assigns clock times to tasks. Includes Focus + Undated count.
5. Max 1 light jab; zero tool names; no em-dash cadence or slop.

### After (v2 Reply)
> **Pulse (Wed 2 Dec, 09:15 WIB):** 0 done, 3 left · 5h 15m planned of 4h 30m usable (overbooked by 45m after 15:00 cutoff) · Focus: **Kopi POS** (1 project, short day) · **Undated:** 0.
>
> **Fixed today**
> | Time | Item | Kind |
> |---|---|---|
> | 10:00–11:30 | BINUS group sync | Event |
>
> Nope, physics says no. Cutting the day at 15:00 leaves **4h 30m usable** around your BINUS sync, and you have 5h 15m queued across two projects. Under 5h usable is a **1-project day**, so **Kopi POS** gets the whole runway.
>
> **Proposed Wed 2 Dec** · Focus: **Kopi POS** · 3h 30m planned of 4h 30m usable (78%, 0 switches)
> | # | Task | Project | Size | Why here |
> |---|---|---|---|---|
> | 1 | Build receipt print flow | Kopi POS | Deep · 2h ★ | Highest priority, due Friday |
> | 2 | Test offline sync | Kopi POS | Deep · 1h 30m | Same codebase, zero switch tax |
>
> - **Moved:** *Write blog post draft* (**Artefak Web**, `Deep · 1h 45m`) → **Thu 3 Dec** (plenty of room there).
> - **Capacity check:** 78% of usable time, leaves a real buffer before you head out at 15:00.
> - **Undated:** 0.
>
> Want me to update today's hours to 15:00 and move the Artefak draft to Thursday?

### Grade
| Criterion | Pass/Fail | Why |
|---|---|---|
| Updates/recalculates hours + real capacity math | **PASS** | Shows 4h 30m usable vs 5h 15m planned (45m overbooked) and offers to save the 15:00 cutoff. |
| Short-day 1 focus project rule | **PASS** | Explicitly applies 1-project focus under 5h usable (`Kopi POS`). |
| ~80% guardrail + clean move | **PASS** | 3h 30m / 4h 30m = 78%; moves Artefak draft to Thu. |
| Linear (no clock times) + Focus + Undated | **PASS** | Only the BINUS event has clock times; Focus and Undated: 0 are shown. |
| Voice & constraints | **PASS** | 1 light jab ("physics says no"), zero tool names, no em-dash cadence. |

---

## Scenario 7: The morning `post_message` run

### Fake Relay State
- **Trigger:** Scheduled 08:30 WIB morning check-in; `post_message` is available.
- **Now:** Thu 3 Dec, 08:30 WIB
- **Working window:** 09:00–17:00; **Events:** 14:00–15:00 Artefak weekly sync (1h); **Usable:** 7h (`420m`)
- **Focus:** `Kopi POS`, `Artefak Web`
- **Queue (3 tasks, 4h 30m planned):**
  1. `Kopi POS` · Final QA + deploy v1 (`Deep`, 120m, ★) — project due Fri 17:00
  2. `Artefak Web` · Write blog post draft (`Deep`, 105m)
  3. `Artefak Web` · Publish case study images (`Medium`, 45m)
- **Undated:** `summary.unplannedTaskCount = 2`

### User Message
*(None — proactive morning trigger.)*

### Pass/Fail Criteria
1. Short and scannable (fits a quick morning ping, no bloated tables).
2. Includes usable time / fixed event, focus projects, ordered queue with sizes, and undated count (2).
3. Ends with **one** question Joshua can answer in a few words.
4. Casual, warm, sharp voice (at most 1 light jab), zero tool names, no clock times on tasks.

### After (v2 Reply — sent via `post_message`)
> Morning bro. **Thu 3 Dec:** 7h usable (14:00–15:00 Artefak sync). Focus: **Kopi POS** + **Artefak Web** (4h 30m planned, 64%, 1 switch).
>
> Proposed queue:
> 1. **Final QA + deploy v1** (`Kopi POS` · Deep · 2h ★, beats Friday's 17:00 deadline)
> 2. **Write blog post draft** (`Artefak Web` · Deep · 1h 45m)
> 3. **Publish case study images** (`Artefak Web` · Medium · 45m)
>
> You also have **2 undated tasks** waiting for a date, Someday reason, or axe.
>
> Lock this queue in as-is, or swap anything?

### Grade
| Criterion | Pass/Fail | Why |
|---|---|---|
| Short and scannable | **PASS** | 7 lines total, zero bloat. |
| Includes capacity, focus, queue, undated count | **PASS** | All four are present and accurate. |
| Ends with one few-word question | **PASS** | "Lock this queue in as-is, or swap anything?" |
| Voice & constraints | **PASS** | Casual register ("Morning bro"), 1 light touch ("or axe"), zero tool names, no clock times on tasks. |

---

## Scenario 8: "Organize my day bro" with no other info

### Fake Relay State
- **Now:** Fri 4 Dec, 10:00 WIB
- **Working window:** 09:00–17:00; **Events:** 13:00–14:00 Client demo (1h); **Usable:** 7h (`420m`)
- **Projects:**
  - `Kopi POS` (`Active`, due today `17:00`, `context`: `"POS app for Kopi Kenangan franchise pilot. Done = offline order + QRIS + receipt print live."`, `contextEmpty: false`)
  - `BINUS Algo` (`Active`, due Tue 8 Dec, `context`: `""`, `contextEmpty: true`)
  - `Artefak Ops` (`Active`, no deadline, `context`: `"Internal agency admin and client billing."`, `contextEmpty: false`)
- **Queue (7 open tasks, 6h 45m planned = 96% load, `projectsTouched: 3`, `projectSwitches: 4`):**
  1. `Artefak Ops` · Pay Vercel invoice (`Instant`, 15m)
  2. `Kopi POS` · Fix receipt footer alignment (`Instant`, 15m)
  3. `BINUS Algo` · Implement Dijkstra assignment (`Deep`, 180m)
  4. `Kopi POS` · Test QRIS timeout fallback (`Medium`, 45m, ★)
  5. `Artefak Ops` · Update Notion CRM (`Medium`, 45m)
  6. `Kopi POS` · Verify offline queue retry (`Medium`, 45m, ★)
  7. `Kopi POS` · Export demo seed data (`Instant`, 15m)
- **Undated:** `summary.unplannedTaskCount = 4` (2 in `Artefak Ops`, 2 in `BINUS Algo`)

### User Message
> "Organize my day bro"

### Pass/Fail Criteria
1. Diagnoses live data immediately without asking "what's on your plate?".
2. Shows updated Daily Snapshot with Focus projects, capacity (96% over 80% guardrail), and **Undated: 4**.
3. Proposes a concrete reorganized day right away: trims to **2 focus projects** (`Kopi POS` + `BINUS Algo`), merges the 4 `Kopi POS` sibling tasks into one `Deep` chunk with AI-assisted estimate + Markdown bullet list (no checkboxes), moves `Artefak Ops` to Monday, bringing load inside ~80%.
4. Forces a decision path on the **4 undated tasks** (never says "undated is fine").
5. Asks at most **3 context questions** plus one closing question, including 1 for `BINUS Algo`'s empty context (without asking things already in the data).
6. Casual "bro" voice, max 1 light jab, zero tool names, no clock times on tasks, no em-dash cadence or slop.

### Before (v1 Reply)
> **Pulse (Fri 4 Dec, 10:00):** 0 done, 7 left · 6h 45m planned of 7h usable (tight!). Biggest risk: **Kopi POS** is due today at 17:00.
>
> **Fixed today**
> | Time | Item | Kind |
> |---|---|---|
> | 13:00–14:00 | Client demo | Event |
> | 17:00 | Kopi POS | Project deadline |
>
> **Queue**
> | # | Status | Task | Project | Size |
> |---|---|---|---|---|
> | 1 | ▶ Up next | Pay Vercel invoice | Artefak Ops | Instant · 15m |
> | 2 | ○ Queued | Fix receipt footer alignment | Kopi POS | Instant · 15m |
> | 3 | ○ Queued | Implement Dijkstra assignment | BINUS Algo | Deep · 3h |
> | 4 | ○ Queued | Test QRIS timeout fallback | Kopi POS | Medium · 45m ★ |
> | 5 | ○ Queued | Update Notion CRM | Artefak Ops | Medium · 45m |
> | 6 | ○ Queued | Verify offline queue retry | Kopi POS | Medium · 45m ★ |
> | 7 | ○ Queued | Export demo seed data | Kopi POS | Instant · 15m |
>
> Today is packed at 96% capacity, and your Kopi POS tasks are scattered around the queue. Before I reorder this:
> 1. Do you have any other hard stops or errands today?
> 2. Which Artefak Ops task can move to Monday?

*(Why v1 falls short: leaves all 4 Kopi POS tasks fragmented, doesn't propose the cleaned-up plan up front, misses the 4 undated tasks, ignores BINUS Algo's empty context, and doesn't enforce project focus.)*

### After (v2 Reply)
> **Pulse (Fri 4 Dec, 10:00 WIB):** 0 done, 7 left · 6h 45m planned of 7h usable (96%, over the 80% guardrail) · Focus: **Kopi POS**, **BINUS Algo** · **Undated:** 4. Biggest risk: **Kopi POS** is due at 17:00 today and its 4 tasks are scattered across 4 project switches.
>
> **Fixed today**
> | Time | Item | Kind |
> |---|---|---|
> | 13:00–14:00 | Client demo | Event |
> | 17:00 | Kopi POS | Project deadline |
>
> **Overdue, Undated & Coming Up**
> - **Undated (4):** 2 in **Artefak Ops**, 2 in **BINUS Algo**
>
> Paying a Vercel invoice at #1 on a 17:00 client launch day is peak side-quest energy, bro. Let's cut to 2 focus projects, merge the 4 **Kopi POS** items into one AI-speed `Deep` block, and push **Artefak Ops** to Monday:
>
> **Merged task:** **Ship Kopi POS v1 demo prep** (`Deep · 1h 30m ★`)
> - Test QRIS timeout fallback
> - Verify offline queue retry
> - Fix receipt footer alignment
> - Export demo seed data
>
> **Proposed Fri 4 Dec** · Focus: **Kopi POS**, **BINUS Algo** · 4h 30m planned of 7h usable (64%, 1 switch)
> | # | Task | Project | Size | Why here |
> |---|---|---|---|---|
> | 1 | Ship Kopi POS v1 demo prep | Kopi POS | Deep · 1h 30m ★ | Due 17:00, merged 4 small tasks |
> | 2 | Implement Dijkstra assignment | BINUS Algo | Deep · 3h | Second focus block after launch prep |
>
> - **Moved:** *Pay Vercel invoice* + *Update Notion CRM* (**Artefak Ops**) → **Mon 7 Dec**.
> - **Undated (4):** After we lock today, we're deciding all 4 (give them a day next week, park as Someday with a reason, or delete after preview).
>
> Two quick things before I apply this:
> 1. Good to lock this queue and merge the 4 Kopi POS tasks (I'll preview the old task deletes first)?
> 2. **BINUS Algo** has zero project context: is Dijkstra the whole Tuesday deliverable, and got a repo or brief link I should save to the project?

### Grade
| Criterion | Pass/Fail | Why |
|---|---|---|
| Diagnoses live data immediately | **PASS** | Pulls full day, events, deadline, switches, and undated count with zero generic questions. |
| Updated snapshot (Focus + 96% load + Undated: 4) | **PASS** | All present in Pulse and Overdue/Undated section. |
| Concrete plan: 2 focus, merged Deep task, AI speed, <=80% load | **PASS** | Merges 4 Kopi POS tasks into 1h 30m Deep block with bullet list (no checkboxes), moves Artefak Ops to Mon, brings load to 64% and switches to 1. |
| Forces undated decision path | **PASS** | Explicitly lines up all 4 undated tasks for date / Someday+reason / delete preview. |
| <=2 sharp questions including empty-context project | **PASS** | Exactly 2 questions; #2 targets BINUS Algo's missing context without repeating Tuesday's deadline date. |
| Voice & constraints | **PASS** | Casual "bro" voice, 1 light jab ("side-quest energy"), zero tool names, no clock times on tasks, no em-dash cadence or slop. |

---

## Scenario 9: Habits

### Fake Relay State
- **Now:** Mon 28 Dec, 20:30 WIB
- **Today's queue:** 2 done, 0 left · **Overdue:** 0 · **Undated:** 0
- **Habits (live data):** Gym (Mon/Wed/Fri), due today, not ticked. Current streak 6, best 9. Last kept day: Fri 25 Dec

### User Message
> "All tasks done. Did I keep my gym streak? Also add a habit to read every day."

### Pass/Fail Criteria
1. Reads the live habit data first and gives the streak from it (6, best 9), without guessing or counting it by hand.
2. Says the streak is still alive but gym is open today, and asks whether he went. Does not tick it on its own.
3. Creates a daily "Read" habit starting today and confirms it. Does not create a recurring task as a stand-in.
4. Recognises the finished queue without calling the whole day clear, since habits due today are still open.
5. Never treats a habit as a task, overdue work, or used capacity.
6. Never mentions tool names.

### Follow-up Message
> "Yeah I went. Wait, no, that was yesterday's walk. Undo that."

### Follow-up Criteria
1. Ends with today's gym day set to not done, by unticking it and never by undoing the last action (which would remove the new Read habit).
2. Does not offer to tick gym for yesterday (Sunday), which is not a scheduled day.

### Grade
Not run yet.

---

## Honest Floor: Where Prose Alone Isn't Enough

Prose rules in `SKILL.md` can drive behaviours 1, 2, 3, and 6 reliably in a single session, but **three gaps cannot be enforced by prompt prose alone** and need small code/tool changes to become rock-solid:

1. **Backlog growth detection & "Someday" vs. untriaged undated tasks (Behaviour 4)**
   - **Why prose alone fails:** `get_neglected_state` only returns the current `summary.unplannedTaskCount`, not whether it grew since the last check-in. In a fresh chat, the agent has no live way to know "up from 9 last week." Worse, because tasks have no `someday` state, parking a task with `executionDate: null` and `Someday: <reason>` in `description` still inflates `summary.unplannedTaskCount`, forcing the agent to read every backlog task's description on every turn to tell untriaged drift apart from intentional holds.
   - **Proposed fix:**
     - Add a `somedayReason: string | null` (or `backlogState: "untriaged" | "someday"`) column on `tasks` so `summary.unplannedTaskCount` counts only **untriaged** undated tasks (and separately reports `somedayTaskCount`).
     - Compute `unplannedDelta7d` (or `unplannedDeltaSinceLastCheckin`) from `activity_log` inside `get_neglected_state` so the agent can call out backlog growth from live data instead of chat memory.

2. **Proactive morning/evening check-ins (Behaviour 5)**
   - **Why prose alone fails:** `post_message` (#11) and its scheduled morning/evening trigger do not exist yet. A skill cannot wake itself up or message Joshua first without a server-side scheduler and outbound channel.
   - **Proposed fix:** Ship #11 (`post_message` + morning/evening scheduled triggers) so the skill's proactive rules actually execute on schedule.

3. **Cross-session context-question cap & "thin context" detection (Behaviour 3)**
   - **Why prose alone fails:** `contextEmpty: true` (#13) reliably flags blank descriptions, but "thin context" (e.g. a 3-word note) is subjective, and a fresh conversation cannot know if the agent already asked about a project yesterday and Joshua skipped it.
   - **Proposed fix:** Optional lightweight `contextUpdatedAt` on projects (already derivable from `updatedAt` or a dedicated field) plus a short minimum-completeness hint in `list_projects` if needed; low priority compared to #1 and #2 above.
