// Kompat-Wächter: web/ darf nur nutzen, was ältere TV-WebViews und Handys können.
// Untergrenze ist das, was der Start-Check in tv/index.html und phone/index.html verlangt:
// ES-Module, optional chaining, Flex-gap, inset, aspect-ratio → Chrome/WebView 88, iOS 15.
// Versionen laut MDN browser-compat-data 8.1 (Chrome = Android WebView).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');

function files(dir, ext) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p, ext));
    else if (ext.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(WEB, p).split(path.sep).join('/');

/** Kommentare entfernen, Zeilen erhalten (damit Zeilennummern stimmen). Strings bleiben stehen. */
function stripComments(src, css = false) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  let s = src.replace(/\/\*[\s\S]*?\*\//g, blank);
  if (!css) s = s.replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, pre) => pre + ' '.repeat(m.length - pre.length));
  return s;
}

function scan(list, rules, allow, css) {
  const hits = [];
  for (const f of list) {
    const name = rel(f);
    if (name.startsWith('vendor/') || name.startsWith('dev/')) continue; // Fremdcode / nur Entwicklerseiten
    const lines = stripComments(fs.readFileSync(f, 'utf8'), css).split('\n');
    lines.forEach((line, i) => {
      for (const [re, why] of rules) {
        if (!re.test(line)) continue;
        if (allow.some(([file, part]) => file === name && line.includes(part))) continue;
        hits.push(`${name}:${i + 1}  ${why}\n      ${line.trim().slice(0, 140)}`);
      }
    });
  }
  return hits;
}

const JS_RULES = [
  [/\bObject\.hasOwn\b/, 'Object.hasOwn (Chrome 93, iOS 15.4) → hasOwn aus shared/util.js'],
  [/\.at\(\s*-?\d/, '.at() (Chrome 92, iOS 15.4) → Index'],
  [/\bstructuredClone\b/, 'structuredClone (Chrome 98)'],
  [/\.findLast(Index)?\(/, 'findLast (Chrome 97)'],
  [/\.replaceAll\(/, 'replaceAll (Chrome 85) → replace(/…/g)'],
  [/\.to(Sorted|Reversed|Spliced)\(/, 'toSorted/toReversed/toSpliced (Chrome 110, iOS 16)'],
  [/\?\?=|\|\|=|&&=/, 'logische Zuweisung ??= ||= &&= (Chrome 85, iOS 14)'],
  [/\bcrypto\.randomUUID\b/, 'crypto.randomUUID (Chrome 92)'],
  [/\bObject\.groupBy\b|\bMap\.groupBy\b/, 'groupBy (Chrome 117)'],
  [/\bIntl\.Segmenter\b/, 'Intl.Segmenter (Chrome 87, Firefox 125)'],
  [/\.roundRect\(/, 'Canvas roundRect (Chrome 99, iOS 16) – nur mit Prüfung'],
  [/\bAbortSignal\.timeout\b/, 'AbortSignal.timeout (Chrome 124)'],
  [/\(\?<[=!]/, 'RegExp-Lookbehind (iOS 16.4)'],
  [/^\s*static\s*\{/, 'statischer Klassenblock (Chrome 94)'],
  [/(^|[\s{;(,])#[a-zA-Z_]\w*\s*(=|\(|;)|this\.#/, 'private Klassenfelder/-methoden (Methoden: Chrome 84, iOS 15)'],
  [/^await\s/, 'top-level await (Chrome 89)'],
];
const JS_ALLOW = [
  ['games/kork/phone.js', 'g.roundRect ? g.roundRect('], // mit Rückfall auf rect()
];

const CSS_RULES = [
  [/:has\(/, ':has() (Chrome 105, iOS 15.4) → Klasse aus dem JS'],
  [/(^|[\s;{])(rotate|translate|scale)\s*:/, 'Einzel-Transform rotate:/translate:/scale: (Chrome 104) → transform'],
  [/@container\b/, '@container (Chrome 105)'],
  [/@layer\b/, '@layer (Chrome 99)'],
  [/color-mix\(/, 'color-mix (Chrome 111) – nur in @supports'],
  [/\d(dvh|svh|lvh|dvw|svw|lvw)\b/, 'dynamische Viewport-Einheiten (Chrome 108) – nur als Zweitwert'],
  [/(^|\s)&[\s.:[]/, 'CSS-Verschachtelung (Chrome 120)'],
];
const CSS_ALLOW = [
  // Rein kosmetisch am Handy (betrifft nur iOS < 15.4): roter Rand bei falscher Eingabe, die Wackel-Animation läuft trotzdem
  ['phone/phone.css', '.field:has(input.shake)'],
  ['phone/phone.css', '.kit-input.field:has(input.shake)'],
  ['games/blei/phone.css', '.blei-note:has(textarea.shake)'],
  // Niedrige Handys: Hinweistext über „Warte auf …“ ausblenden – ohne :has steht er zusätzlich da (Fluss-Layout, nichts überlappt)
  ['phone/phone.css', '.page:has(.wait-pill)'],
  // mit Rückfall: vorher steht jeweils der Wert ohne color-mix bzw. mit vh
  ['phone/phone.css', '@supports (color: color-mix('],
  ['phone/phone.css', 'max-height: min(92vh, 92dvh)'],
];

test('kein zu neues JavaScript in web/', () => {
  const hits = scan(files(WEB, ['.js', '.mjs']), JS_RULES, JS_ALLOW, false);
  assert.deepEqual(hits, [], `\n${hits.join('\n')}`);
});

test('kein zu neues CSS in web/ (auch nicht in <style> von HTML-Seiten)', () => {
  const hits = scan(files(WEB, ['.css', '.html']), CSS_RULES, CSS_ALLOW, true);
  assert.deepEqual(hits, [], `\n${hits.join('\n')}`);
});

test('Ausnahmelisten sind nicht veraltet', () => {
  for (const [file, part] of [...JS_ALLOW, ...CSS_ALLOW]) {
    assert.ok(fs.readFileSync(path.join(WEB, file), 'utf8').includes(part), `${file}: „${part}“ gibt es nicht mehr – Ausnahme streichen`);
  }
});

test('Start-Check in beiden Seiten ist ES5 und lädt die Module selbst', () => {
  for (const page of ['tv/index.html', 'phone/index.html']) {
    const html = fs.readFileSync(path.join(WEB, page), 'utf8');
    const m = /<script id="boot-check">([\s\S]*?)<\/script>/.exec(html);
    assert.ok(m, `${page}: <script id="boot-check"> fehlt`);
    // Strings (Feature-Proben wie 'return class { x = 1; }') zählen nicht als eigener Code
    const code = stripComments(m[1]).replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
    for (const [re, what] of [[/=>/, 'Pfeilfunktion'], [/\b(let|const|class)\s/, 'let/const/class'], [/`/, 'Template-String'], [/\?\.|\?\?/, '?. / ??'], [/\.\.\.\w/, 'Spread']]) {
      assert.ok(!re.test(code), `${page}: Start-Check nutzt ${what} – muss auf alten Browsern parsen`);
    }
    assert.doesNotThrow(() => new Function(m[1]), `${page}: Start-Check ist kein gültiges Skript`);
    // main.js lädt erst der Start-Check (nur wenn alles da ist) – kein festes <script type="module"> daneben
    assert.ok(!/<script[^>]+type="module"/.test(html), `${page}: main.js nicht direkt laden, das macht der Start-Check`);
    assert.match(m[1], /var MAIN = '[^']*main\.js'/);
  }
});
