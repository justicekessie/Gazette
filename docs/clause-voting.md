# Clause voting, replies and regional breakdowns

## What people can do
- **Vote on a clause** of a gazetted bill while public input is open: support, oppose or unsure, with an optional reason of up to 280 characters. One vote per verified person per clause; voting again replaces it, and it can be withdrawn.
- **Reply** to a proposal or to another reply, up to four levels deep, and **upvote** replies. Replies are `Proposal` rows with `type = "reply"` and `parentId` set, so they reuse screening, moderation, reports, appeals and the `Support` table.
- **See results** in the clause panel and on the bill's "What people think" tab: the split for each clause, by region, and where voters took part from.

## Guardrails
| Rule | Where |
|---|---|
| One vote per verified person per clause | unique `ClauseVote(clauseId, userId)` |
| Officials can't vote; only while input is open; 120 vote changes (cast, change or withdraw) an hour per person, counted on the account | `castClauseVote`, `countVoteChange` |
| No split published under 10 voters; regions under 10 folded into "other regions", with secondary suppression so they can't be worked out by subtraction | `suppressRegions`, `billVoteResults` (`MIN_GROUP_SIZE`) |
| Results labelled as opinion of participants, not a poll | `OPINION_NOTICE` |
| Reasons never public; drafters, the Clerk, Speaker, leadership, admins and verified MPs read them without names or regions | `clauseVoteReasons` |
| Bursts, waves of new accounts and one-sided surges flagged in the moderation console ("Votes" tab); a moderator can mark results as under review, shown publicly and on the official record (`votes.review`) | `voteSignals`, `voteActivityAlerts`, `setClauseVoteReview` |
| Individual votes are not written to the append-only audit log, so deleting an account removes them completely | by design |
| Region is self-selected (starts from the identity record), changeable once every 90 days; the audit entry doesn't record the region | `setRegion` |

## For other channels (USSD, SMS) and reports
All in `web/src/lib/services/clause-votes.ts`:
- `castClauseVote(user, { billSlug, clauseKey, stance, reason?, channel? })`, `clearClauseVote(user, { billSlug, clauseKey })`. Stances are `VOTE_STANCES` in `domain.ts` (menu order 1, 2, 3); channels `web | ussd | sms`.
- `billVoteResults(billSlug)` and `clauseVoteResults(billSlug, clauseKey)` return suppressed totals, safe to publish.

Constituency results are planned once constituencies can be verified.
