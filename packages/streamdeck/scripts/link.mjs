// Puts the plugin where the Stream Deck app looks for plugins, as a link to this folder: what is edited here is what
// runs. `node scripts/link.mjs` to link, `node scripts/link.mjs --unlink` to take it away. Quit and reopen the
// Stream Deck app afterwards: it reads its plugins when it starts.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = 'dev.fleex.deck.sdPlugin';
const source = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', NAME);
const plugins = process.platform === 'win32'
  ? path.join(process.env.APPDATA ?? '', 'Elgato', 'StreamDeck', 'Plugins')
  : path.join(os.homedir(), 'Library', 'Application Support', 'com.elgato.StreamDeck', 'Plugins');
const target = path.join(plugins, NAME);

if (!fs.existsSync(plugins)) { console.error(`No Stream Deck app found (${plugins} is missing).`); process.exit(1); }

const there = fs.lstatSync(target, { throwIfNoEntry: false });
if (there && !there.isSymbolicLink()) { console.error(`${target} exists and is not a link: left as it is.`); process.exit(1); }
if (there) fs.unlinkSync(target);
if (process.argv.includes('--unlink')) { console.log(there ? `Unlinked ${target}` : 'Nothing was linked.'); process.exit(0); }

fs.symlinkSync(fs.realpathSync(source), target, process.platform === 'win32' ? 'junction' : 'dir');
console.log(`Linked ${target}\n     → ${fs.realpathSync(source)}\nQuit and reopen the Stream Deck app to load it.`);
