# Themes in public input

Thousands of proposals, replies and vote reasons on a clause become a short list of main concerns, each with a count of people and anonymous example quotes.

## How it works
1. **Grouping** (`groupThemes` in `web/src/lib/services/themes.ts`). For each clause with at least 5 pieces of input, the text of every published proposal and reply and every reason given with a vote is grouped into up to 8 themes.
   - With `OPENAI_API_KEY` set, OpenAI does it (`web/src/lib/ai/themes.ts`, model `OPENAI_MODEL`). Large clauses go in batches of 250 comments, then the batch themes are merged. Only comment text is sent: no names, regions, ids or dates.
   - Without a key, a keyword method groups comments by the words they share (`web/src/lib/themes/keywords.ts`). It is cruder; reviewers should rename its themes.
   - "Group new input" does every clause that was never grouped or has new input since. Regrouping a clause replaces its themes with new drafts. If someone edited a theme while the AI was running, that clause is skipped.
2. **Review** at `/bills/[slug]/themes`, for moderators, the bill's appointed drafters, its sponsors and the Clerk's Office. Every grouped theme starts as a draft. Reviewers read the examples, rename or rewrite it, and publish, unpublish or hide it.
3. **Publishing.** Published themes appear in the clause panel of the bill page, on the leadership dashboard and in the MP report PDF, labelled "grouped by AI, checked by people" (or "grouped automatically" for keyword themes).

## Privacy
| Rule | Where |
|---|---|
| Drafts are never public | `publishedThemes` reads `status = "published"` only |
| A theme is shown publicly only with at least 10 people in it (`MIN_GROUP`); smaller ones are counted as "N smaller themes not shown" | `publishedThemes` |
| Counts are distinct people, not comments | `Theme.count` |
| Public quotes come only from published proposals and replies, without names; they are read live, so removed or deleted input drops out | `quotesFor` |
| Vote reasons are counted but never quoted in public. In the review page only people who may read vote reasons (`canReadVoteReasons`) see them | `quotesFor`, `themeWorkspace` |
| Publishing is on the public record (`theme.publish`, `theme.unpublish`); grouping and edits are in the internal audit log | `audit.ts` |

The privacy notice (version 2026-12-13.5) says that comment text and vote reasons are sent to an AI service for grouping.
