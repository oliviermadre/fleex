// Writes `dev.fleex.deck.sdPlugin/Fleex.streamDeckProfile`: a profile for a deck of five keys by three with the
// "Fleex key" action on each of the fifteen, so nobody has to drag it fifteen times. The plugin's manifest lists it
// (`Profiles`), and it can also be opened by hand (double-click: the Stream Deck app imports it).
//
// The file is a zip, in the layout the Stream Deck app exports (version 2.0): a profile folder, its manifest, one
// folder per page. Run again only when the grid or the action changes: `node scripts/make-profile.mjs`.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN = 'dev.fleex.deck', ACTION = `${PLUGIN}.key`, NAME = 'Fleex';
/** A Stream Deck of fifteen keys (MK.2, and the original before it). */
const MODEL = '20GBA9901';
const COLS = 5, ROWS = 3;
/* fixed ids: the file is the same each time it is written */
const PROFILE_ID = '5F1EE7DE-C0DE-4F1E-8E00-000000000001', PAGE_ID = '5f1ee7de-c0de-4f1e-8e00-000000000002';

/** A page's folder is its id, the sixteen bytes in base 32 (digits then letters), with a Z after. */
export function pageFolder(uuid) {
  const bytes = Buffer.from(uuid.replace(/-/g, ''), 'hex'), abc = '0123456789ABCDEFGHIJKLMNOPQRSTUV';
  let bits = 0, n = 0, out = '';
  for (const b of bytes) { bits = (bits << 8) | b; n += 8; while (n >= 5) { out += abc[(bits >>> (n - 5)) & 31]; n -= 5; } }
  if (n) out += abc[(bits << (5 - n)) & 31];
  return `${out}Z`;
}

export function profileFiles() {
  const actions = {};
  for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) {
    actions[`${col},${row}`] = { Name: 'Fleex key', Settings: {}, State: 0, States: [{ Image: '', ShowTitle: false, TitleAlignment: 'middle' }], UUID: ACTION };
  }
  const root = `${PROFILE_ID}.sdProfile`, page = `${root}/Profiles/${pageFolder(PAGE_ID)}`;
  return [
    [`${root}/`, null],
    [`${root}/manifest.json`, JSON.stringify({ Device: { Model: MODEL, UUID: '' }, InstalledByPluginUUID: PLUGIN, Name: NAME, Pages: { Current: PAGE_ID, Pages: [PAGE_ID] }, PreconfiguredName: NAME, Version: '2.0' })],
    [`${root}/Profiles/`, null],
    [`${page}/`, null],
    [`${page}/Images/`, null],
    [`${page}/manifest.json`, JSON.stringify({ Controllers: [{ Actions: actions, Type: 'Keypad' }] })],
  ];
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** A zip of the files, stored as they are (no compression: a few hundred bytes). */
export function zip(files) {
  const parts = [], central = [];
  let at = 0;
  for (const [name, text] of files) {
    const fname = Buffer.from(name, 'utf8'), data = Buffer.from(text ?? '', 'utf8'), crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(fname.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(0, 12); entry.writeUInt16LE(0x21, 14);
    entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(fname.length, 28);
    entry.writeUInt32LE(text === null ? 0x10 : 0, 38); entry.writeUInt32LE(at, 42);
    parts.push(local, fname, data); central.push(entry, fname);
    at += local.length + fname.length + data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', `${PLUGIN}.sdPlugin`, `${NAME}.streamDeckProfile`);
  fs.writeFileSync(out, zip(profileFiles()));
  console.log(`Wrote ${path.relative(process.cwd(), out)}`);
}
