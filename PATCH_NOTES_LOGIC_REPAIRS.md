[PATCH_NOTES_LOGIC_REPAIRS.md](https://github.com/user-attachments/files/36023061/PATCH_NOTES_LOGIC_REPAIRS.md)
# Logic repair patch notes

## Pronouns and dialogue
- Added `js/core/pronouns.js` as the canonical pronoun resolver, with he/him, she/her, they/them, and gender-based legacy defaults.
- Default Houseguest records now include pronoun settings; older saved casts continue to resolve pronouns from their existing gender field when no explicit setting exists.
- Added a Pronouns selector to the Houseguest editor.
- Updated native social, game, and narrative pronoun helpers to read the canonical pronoun resolver rather than maintaining separate gender-only tables.
- Added pronoun data to AI participant packets and explicit pronoun/first-person requirements to the Cloudflare Worker system prompt.
- Added AI line validation that rejects obvious third-person self-reference by a speaking Houseguest.

## Alliance behavior
- Strengthened alliance-based protection so an active alliance meaningfully reduces the likelihood that a member is selected as a target, while retaining the possibility of betrayal.
- Corrected nomination betrayal bookkeeping: alliance loyalty is reduced for the HOH who chose to nominate an alliance member, rather than incorrectly reducing the nominee's alliance loyalty.
- Existing relationship penalties, grudges, conflict creation, and guilt tracking remain in place.

## Tests
- Added `tests/logic-regressions.mjs` covering pronoun resolution, AI packet pronouns, third-person self-reference rejection, and alliance protection effects.
