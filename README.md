# log-scrub-fast

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f.svg)](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)
[![rank](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/reksi77/log-scrub-fast/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)
[![reward](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/reksi77/log-scrub-fast/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)

Fastest log secret redactor for the make.fun bounty
[Fastest Log Secret Redactor: Mask PII & Keys](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f).

New to make.fun? Join here: https://make.fun/?ref=t3nmdwvx&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f

## What it does

`main.ts` (Node.js 22, standard library only) reads the single file in
`/input/<id>.in` and writes `/output/<id>.out`, applying three replacements
in the brief's order, each over the whole text:

1. API keys `(sk|pk|mfk)_` followed by 12+ key characters become `[KEY]`.
2. Email addresses become `[EMAIL]`.
3. 16-digit card numbers (four groups of four, gaps empty, `-`, or space,
   word boundary on both sides) become `[CARD]`.

Every other byte is preserved exactly: CRLF line ends, a missing final
newline, and non-ASCII text all pass through untouched.

## Why it is fast

- The text is handled as a latin1 (one byte per code unit) string. Every
  character the three patterns name is ASCII, and bytes at or above 0x80 are
  non-word characters just like the non-ASCII characters they encode, so
  matching on bytes gives byte-for-byte the same result as matching on the
  decoded UTF-8 text — without paying for UTF-8 decoding or re-encoding.
- Keys and emails are found by anchor scans (`indexOf('_')` /
  `indexOf('@')`) instead of regex passes: the email pattern tries a greedy
  local part at almost every position and is by far the slowest of the three
  passes, while the anchors are rare and `indexOf` skips to them natively.
  Key intervals act as walls for the email scan, which reproduces the
  brief's pass order exactly (a key inside an email kills the email).
- Cards keep the native regex, unrolled instead of a repeated group,
  applied to the text after keys and emails are replaced — so an email
  directly followed by a card still yields `[EMAIL][CARD]`.
- Character classes are a 256-entry flag table, so the anchor scans test a
  byte with one lookup instead of a chain of range comparisons.
- One synchronous read, one join, one regex pass, one synchronous write;
  a single `node:fs` import and no other startup work.

## License

MIT — see [LICENSE](LICENSE).
