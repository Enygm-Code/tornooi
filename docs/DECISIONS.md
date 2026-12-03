# Decisions

This file records choices made where the rebuild spec left room. None of them changes the shared schema or the stored data formats.

## Data and API

- **Draft tournaments for players.** While the tournament is a Draft, `/api/state` returns `tournament: null` and empty lists to anyone who is not an admin. It still returns `commentsEnabled` and the comments, so the comments page can work before publishing.
- **One snapshot for the state.** `/api/state` reads everything in one `db.batch` and computes standings with the same shared module the UI uses. The ETag ignores `serverTime`, so unchanged data returns `304`.
- **Confirming with results.** `POST …/confirm` accepts the final `results` and saves and confirms them in one batch. In the same batch it writes the frozen `playing_order_json`. Without `results`, it confirms the stored draft.
- **Corrections.** The description is optional. Without one, the server stores "Scores corrected by admin".
- **Reopening a group.** Reopening sets the group back to `in_progress` and deletes its `group_confirmations` row. It also logs a `score_corrections` row with "Group reopened for editing" and `{}` for the before and after JSON.
- **Restoring a cancelled group.** A restored group becomes `in_progress` if it still has results, otherwise `not_started`. Either way it must be confirmed again. Jokers that were returned when the group was cancelled are not restored, the same rule as for rounds.
- **Player Jokers.** `PUT /api/players/:id/jokers` replaces the player's whole allocation. Duo rounds write a row for both team members, with `team_id`. The teammate's limit is checked too, and the error names the teammate. An admin may change allocations even while allocation is closed. A Joker on a cancelled round, or on a round that no longer allows Jokers, can always be removed. Only a round that has already started blocks removing it.
- **Groups with 0–2 teams.** A new group can start empty. Assigning a team that is already in another group moves it out of that group, in the same batch.
- **Comment limit.** A device can post one comment every 30 seconds. The device is identified by `SHA-256("comment:" + IP)`. The player chosen in "who are you" is always stored in `player_id`.

## Background work and push

- **When background work runs.** Achievements and push notifications run after the response, through `waitUntil`. The Pages Function passes its context to Hono for this.
- **The waiting queue.** It is re-evaluated, oldest group first, after every confirmation and after admin changes that can free up or remove rounds. Those changes are: creating, cancelling, restoring, editing or deleting a round; creating, editing or deleting a group; and cancelling or restoring a group. A round offered to one group is reserved for the rest of that pass.
- **"All rounds played".** This notification links to `/standings`.
- **Achievement pushes.** Only Rare and Very rare unlocks send a push notification.

## Achievements

- **Steady Eddie.** "Top half" uses n = the number of ranked entries in that round.
- **Rarity labels in Dutch.** They are Gewoon, Ongewoon, Zeldzaam and Heel zeldzaam. Achievement names stay in English, and the Dutch unlock text comes from `ruleNl`.

## UI

- **Podium.** An empty podium place still takes one reveal step and shows "—". This can happen with ties, for example when there is no 2nd place.
- **TV screen.**
  - New scores only update the numbers on screen. They never change the current view or restart its timer.
  - When a newer round is complete, Spotlight shows at the next view change. If rotation is off, it shows for one interval and then the screen returns to the previous view.
  - During the podium, the TV polls every 1.5 seconds.
- **Admin score entry in Draft.** On the admin route, an admin can enter scores while the tournament is still a Draft. Players can enter scores only after publishing, and the server enforces this.
- **Comment cooldown.** The 30-second wait is also kept on the device, so it survives a page reload.
- **Profile "rounds played".** This counts the rounds where the player's group is confirmed and the player has a result, out of all rounds that are not cancelled.
- **Bundle size.** The admin area, the TV screen and the profile page load as separate chunks. The profile page holds the charts library. The player bundle is about 470 kB, 140 kB gzipped.
