// log-scrub-fast — fastest log secret redactor (make.fun bounty).
//
// Reads the single file in /input/<id>.in and writes /output/<id>.out with
// three replacements applied in the brief's order:
//   1. (sk|pk|mfk)_[A-Za-z0-9_-]{12,}        -> [KEY]
//   2. [A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,} -> [EMAIL]
//   3. \b(?:\d{4}[- ]?){3}\d{4}\b             -> [CARD]
// Every other byte is preserved exactly.
//
// The text is handled as a latin1 string (one byte per code unit). Every
// character the patterns name is ASCII, and bytes >= 0x80 are non-word
// characters just like the non-ASCII characters they encode in UTF-8, so
// matching on bytes gives byte-for-byte the same result as matching on the
// decoded text, without paying for UTF-8 decoding or re-encoding.
//
// Keys and emails are found by anchor scans instead of regex passes: the
// email regex tries a greedy local part at almost every position, which is
// by far the slowest pass, while '@' and '_' anchors are rare and
// String.indexOf skips to them natively. Cards keep the native regex,
// applied to the text after keys and emails are replaced, exactly as the
// brief orders the passes.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// Character-class flags, one byte per code unit:
//   1 = letter [A-Za-z]          2 = email local [A-Za-z0-9._%+-]
//   4 = email domain [A-Za-z0-9.-]   8 = key suffix [A-Za-z0-9_-]
const FLAGS = new Uint8Array(256);
for (let c = 0; c < 256; c++) {
  const letter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  const digit = c >= 48 && c <= 57;
  const word = letter || digit || c === 95;
  if (letter) FLAGS[c] |= 1;
  if (word || c === 46 || c === 37 || c === 43 || c === 45) FLAGS[c] |= 2;
  if (letter || digit || c === 46 || c === 45) FLAGS[c] |= 4;
  if (word || c === 45) FLAGS[c] |= 8;
}

// Intervals [start, end) of every key match, in order. Scanning '_' anchors
// left to right visits candidate starts in order (a key's '_' sits 2 or 3
// chars after its start, and two candidates sharing nearby '_' positions
// cannot both have valid prefixes), and a valid key consumes its whole
// greedy suffix before the search resumes, exactly like the regex.
function findKeys(s) {
  const iv = [];
  const n = s.length;
  let i = s.indexOf('_');
  while (i >= 0) {
    let start = -1;
    if (i >= 2 && s.charCodeAt(i - 1) === 107) {
      // ...k_
      const a = s.charCodeAt(i - 2);
      if (a === 115 || a === 112) start = i - 2; // sk_ / pk_
      else if (a === 102 && i >= 3 && s.charCodeAt(i - 3) === 109) start = i - 3; // mfk_
    }
    if (start >= 0) {
      let j = i + 1;
      while (j < n && FLAGS[s.charCodeAt(j)] & 8) j++;
      if (j - i - 1 >= 12) {
        iv.push(start, j);
        i = s.indexOf('_', j);
        continue;
      }
    }
    i = s.indexOf('_', i + 1);
  }
  return iv;
}

// Intervals of every email match in the text after keys are replaced by
// [KEY]. An email can never cross a [KEY] ('[' and ']' are in neither the
// local nor the domain class), so matches are found on the original text
// with key intervals acting as walls. For each '@', the local part is the
// maximal run of local characters before it (bounded by the previous match
// end and by any key wall), and the domain part ends at the rightmost dot
// that has at least one domain character before it and two letters after
// it, followed by the greedy run of letters — the same match the regex's
// greedy-then-backtrack search settles on.
function findEmails(s, keys) {
  const iv = [];
  const n = s.length;
  let resume = 0; // search resumes here after a match, like the regex
  let ki = 0; // first key interval not yet known to end at or before '@'
  let at = s.indexOf('@');
  while (at >= 0) {
    while (ki < keys.length && keys[ki + 1] <= at) ki += 2;
    if (ki < keys.length && keys[ki] <= at && at < keys[ki + 1]) {
      at = s.indexOf('@', keys[ki + 1]); // '@' swallowed by a key
      continue;
    }
    let lo = resume;
    if (ki > 0 && keys[ki - 1] > lo) lo = keys[ki - 1]; // ']' wall
    let ls = at;
    while (ls > lo && FLAGS[s.charCodeAt(ls - 1)] & 2) ls--;
    if (ls < at) {
      const hi = ki < keys.length && keys[ki] > at ? keys[ki] : n; // '[' wall
      let de = at + 1;
      let lastDot = -1;
      while (de < hi) {
        const c = s.charCodeAt(de);
        if (!(FLAGS[c] & 4)) break;
        if (
          c === 46 &&
          de >= at + 2 &&
          de + 2 < hi &&
          FLAGS[s.charCodeAt(de + 1)] & 1 &&
          FLAGS[s.charCodeAt(de + 2)] & 1
        ) {
          lastDot = de;
        }
        de++;
      }
      if (lastDot >= 0) {
        let end = lastDot + 1;
        while (end < hi && FLAGS[s.charCodeAt(end)] & 1) end++;
        iv.push(ls, end);
        resume = end;
        at = s.indexOf('@', end);
        continue;
      }
    }
    at = s.indexOf('@', at + 1);
  }
  return iv;
}

// Apply key and email replacements together. Email intervals never overlap
// key intervals and were computed against the post-key text, so the result
// is identical to replacing keys first and emails second.
function applyKeysAndEmails(s, keys, emails) {
  if (keys.length === 0 && emails.length === 0) return s;
  const parts = [];
  let pos = 0;
  let ki = 0;
  let ei = 0;
  while (ki < keys.length || ei < emails.length) {
    let start;
    let end;
    let rep;
    if (ei >= emails.length || (ki < keys.length && keys[ki] < emails[ei])) {
      start = keys[ki];
      end = keys[ki + 1];
      rep = '[KEY]';
      ki += 2;
    } else {
      start = emails[ei];
      end = emails[ei + 1];
      rep = '[EMAIL]';
      ei += 2;
    }
    parts.push(s.slice(pos, start), rep);
    pos = end;
  }
  parts.push(s.slice(pos));
  return parts.join('');
}

const CARD = /\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g;

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const text = readFileSync(inDir + '/' + name).toString('latin1');
const keys = findKeys(text);
const emails = findEmails(text, keys);
const scrubbed = applyKeysAndEmails(text, keys, emails).replace(CARD, '[CARD]');
writeFileSync(outDir + '/' + name.replace(/\.in$/, '.out'), scrubbed, 'latin1');
