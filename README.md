# OC Phone Hub

Live-call capture for Outside Concepts. Find the caller, follow the script, tap chips, **Log it**: the call goes straight into Homeworks with the right to-dos.

Same setup as the estimator: GitHub Pages + the oc-relay Cloudflare Worker + Homeworks API. No Claude, no Base44, nothing to pay for.

## Set up (once, about 10 minutes)

1. **Create the repo.** On github.com: New repository → name `oc-phone-hub` → Public → Create.
2. **Upload the files.** In the new repo: Add file → Upload files → drag in everything from this folder (keep the `icons` and `fonts` folders) → Commit.
3. **Turn on Pages.** Settings → Pages → Source: Deploy from a branch → `main` / root → Save. After a minute it's live at
   `https://rekkjackson.github.io/oc-phone-hub/`
4. **Connect Homeworks.** Open the link → Settings. The relay address fills in from the estimator (same browser). If it's blank, paste the oc-relay address (the one ending in `workers.dev`). Tap **Connect Homeworks** and sign in.
5. **Who's who.** Settings → pick the Homeworks user for Estimator and for Lyndsie. Pick who uses this computer.
6. **Install it.** Chrome menu → Cast, save and share → Install page as app. It opens like a normal app and works with no signal.

Lyndsie does the same steps 4–6 on her computer, signing in with **her own** Homeworks user.

## Use

- **Calls:** type the caller's number or name. If they're in Homeworks you'll see their estimates, upcoming visits and last notes, and the app picks the call type. Fill what you can, pick the outcome, check the preview, **Log it** (or Ctrl+Enter).
- **Admin:** your Homeworks to-dos (last 30 days overdue, today, next 7 days) with Call / Log call / +1 day / Done, plus pending estimates by age with a follow-up call button.
- **Settings (Estimator only):** Homeworks connection and who gets which to-dos.

No signal or Homeworks down: the call is kept on the computer and sends on its own when you're back online. Today's log shows what made it in.

## Change the scripts and chips

Edit `flows.json` on github.com (pencil icon) → Commit. Live within a minute. You can change call types, field labels, chip options, script lines, and which to-dos each outcome creates and for whom. The `_help` line at the top explains the options.

## What goes into Homeworks

| Outcome | Writes |
| --- | --- |
| New lead: site visit booked | Customer (if new, with source), property, call note, site visit (Estimate meeting) for Estimator, "Confirm site visit" to-do for Lyndsie the day before |
| New lead: phone quote | Customer, property, call note, "Price it" to-do for Estimator next business day |
| Estimate: approved | Call note, "Collect deposit" for Lyndsie today, "Schedule job" for Estimator |
| Estimate: still deciding | Call note, follow-up to-do for Lyndsie on their decision date (default +7 days) |
| Urgent | Customer, call note, URGENT to-do for Estimator right now |

App-made to-dos start with `[Hub]` in Homeworks so you can tell them apart.

## Automatic to-dos (Phase 2, live)

A Claude scheduled task, **Phone Hub Follow-ups**, runs hourly through the day and adds `[Hub]` to-dos for the owner:

- **Call back**: a missed call, voicemail or text on the office line that nobody has answered after 20 minutes. One to-do per number; no second one while the first is open.
- **Follow up estimate**: pending, sent estimates at day 2 (text), 7 (call), 14 (final call and text) and 21 (keep or archive), unless a call note already covers that step.

It only creates to-dos. It never texts, calls or emails a customer and never changes or closes anything. Urgent items still arrive by email from the hourly Lead Alert.
