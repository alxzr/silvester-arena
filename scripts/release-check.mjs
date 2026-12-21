#!/usr/bin/env node
// Prüft vor einem Release, ob alles zusammenpasst – bricht mit klarer Meldung ab, statt ein APK zu bauen,
// das sich nicht über die installierte Version installieren lässt.
//
//   npm run release-check                                   → Versionen, Tag, Schlüssel
//   npm run release-check -- pfad/silvester-arena-3.1.0.apk → zusätzlich Name, Version und Signatur des APK
//
// Geprüft wird:
//  - package.json-Version == versionName (android-tv/app/build.gradle.kts)
//  - versionCode größer als beim letzten Versions-Tag (v*)
//  - Tag v<version> gibt es noch nicht (lokal; auf origin, wenn erreichbar)
//  - android-tv/keystore.properties und der dort genannte Keystore existieren
//  - npm run lint ohne Funde (ESLint, eslint.config.mjs)
//  - APK (optional): Dateiname enthält die Version, versionName/versionCode im APK stimmen,
//    Signatur-Fingerabdruck (SHA-256) ist der des Release-Schlüssels
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = path.join(ROOT, 'android-tv');
const GRADLE_FILE = 'android-tv/app/build.gradle.kts';

/** SHA-256 des Release-Zertifikats – alle bisherigen Releases sind damit signiert. */
export const RELEASE_CERT_SHA256 = '3efe79dd80320275b9d38fdd94dde5a76e7df787b7ab3a5d8a0d62f7abfb70e2';

/** versionCode/versionName aus build.gradle.kts. */
export function parseGradleVersion(text) {
  const code = /versionCode\s*=\s*(\d+)/.exec(text)?.[1];
  const name = /versionName\s*=\s*"([^"]+)"/.exec(text)?.[1];
  return { versionCode: code ? Number(code) : null, versionName: name ?? null };
}

/** Einfache Properties-Datei (key=value, # Kommentare). */
export function parseProperties(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('!')) continue;
    const m = /^([^=:\s]+)\s*[=:]\s*(.*)$/.exec(t);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

/** Versions-Tags (v1.2.3) absteigend sortiert. */
export function sortVersionTags(tags) {
  const parse = (t) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(t)?.slice(1).map(Number);
  return tags.filter((t) => parse(t)).sort((a, b) => {
    const x = parse(a);
    const y = parse(b);
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  });
}

/** SHA-256-Fingerabdrücke aus `apksigner verify --print-certs`. */
export function parseSignerDigests(output) {
  return [...String(output).matchAll(/certificate SHA-256 digest:\s*([0-9a-fA-F:]+)/g)].map((m) => m[1].replace(/:/g, '').toLowerCase());
}

/** versionCode/versionName aus `aapt2 dump badging`. */
export function parseBadging(output) {
  const code = /versionCode='(\d+)'/.exec(output)?.[1];
  const name = /versionName='([^']*)'/.exec(output)?.[1];
  return { versionCode: code ? Number(code) : null, versionName: name ?? null };
}

/** Höchste build-tools-Version unter <sdk>/build-tools, die ein Werkzeug enthält. */
export function findBuildTool(sdkDir, tool, fsImpl = fs) {
  if (!sdkDir) return null;
  const dir = path.join(sdkDir, 'build-tools');
  let versions = [];
  try { versions = fsImpl.readdirSync(dir); } catch { return null; }
  const num = (v) => v.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  versions.sort((a, b) => {
    const x = num(a);
    const y = num(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] ?? 0) !== (x[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
    return 0;
  });
  for (const v of versions) {
    const p = path.join(dir, v, tool);
    if (fsImpl.existsSync(p)) return p;
  }
  return null;
}

/** Android-SDK: ANDROID_HOME, ANDROID_SDK_ROOT oder sdk.dir aus android-tv/local.properties. */
export function sdkDir(env = process.env, androidDir = ANDROID) {
  if (env.ANDROID_HOME) return env.ANDROID_HOME;
  if (env.ANDROID_SDK_ROOT) return env.ANDROID_SDK_ROOT;
  try { return parseProperties(fs.readFileSync(path.join(androidDir, 'local.properties'), 'utf8'))['sdk.dir'] || null; } catch { return null; }
}

/**
 * Alle Prüfungen ohne Seiteneffekte – die Fakten kommen von außen (testbar).
 * @returns {{errors: string[], warnings: string[], ok: string[]}}
 */
export function check(f) {
  const errors = [];
  const warnings = [];
  const ok = [];
  const v = f.packageVersion;
  if (!v) errors.push('package.json: keine Version gefunden.');
  if (!f.gradle.versionName || !f.gradle.versionCode) errors.push(`${GRADLE_FILE}: versionName/versionCode nicht gefunden.`);
  if (v && f.gradle.versionName && v !== f.gradle.versionName) {
    errors.push(`Version passt nicht: package.json hat ${v}, ${GRADLE_FILE} hat versionName ${f.gradle.versionName}. Beide gleich setzen.`);
  } else if (v) ok.push(`Version ${v} in package.json und build.gradle.kts`);

  if (f.lastTag) {
    if (f.lastTagCode == null) warnings.push(`versionCode beim letzten Tag ${f.lastTag} nicht lesbar – bitte selbst prüfen.`);
    else if (!(f.gradle.versionCode > f.lastTagCode)) {
      errors.push(`versionCode ${f.gradle.versionCode} ist nicht größer als beim letzten Release ${f.lastTag} (${f.lastTagCode}). Android installiert das Update sonst nicht – versionCode erhöhen.`);
    } else ok.push(`versionCode ${f.gradle.versionCode} > ${f.lastTagCode} (${f.lastTag})`);
  } else warnings.push('Kein Versions-Tag gefunden – versionCode nicht verglichen.');

  if (v) {
    if (f.tagExistsLocal) errors.push(`Tag v${v} gibt es schon (lokal). Version erhöhen oder den Tag prüfen.`);
    else if (f.tagExistsRemote === true) errors.push(`Tag v${v} gibt es schon auf origin. Version erhöhen.`);
    else {
      if (f.tagExistsRemote == null) warnings.push(`origin nicht erreichbar – Tag v${v} nur lokal geprüft.`);
      ok.push(`Tag v${v} ist frei`);
    }
  }

  if (!f.keystoreProps) {
    errors.push('android-tv/keystore.properties fehlt – ohne Release-Schlüssel lässt sich das APK nicht über die installierte Version installieren. Datei und Keystore aus der Sicherung zurückholen.');
  } else {
    const missing = ['storeFile', 'storePassword', 'keyAlias', 'keyPassword'].filter((k) => !f.keystoreProps[k]);
    if (missing.length) errors.push(`android-tv/keystore.properties: es fehlt ${missing.join(', ')}.`);
    if (f.keystoreProps.storeFile && !f.keystoreExists) errors.push(`Keystore ${f.keystoreProps.storeFile} (aus keystore.properties, relativ zu android-tv/) fehlt.`);
    if (!missing.length && f.keystoreExists) ok.push('Release-Schlüssel vorhanden');
  }

  if (f.lint) {
    if (f.lint.error) errors.push(`Lint ließ sich nicht starten: ${f.lint.error} (npm install vergessen?)`);
    else if (f.lint.problems) errors.push(`npm run lint meldet ${f.lint.problems} Fund(e) – erst beheben:\n${f.lint.output}`);
    else ok.push('npm run lint ohne Funde');
  }

  if (f.apk) {
    const a = f.apk;
    if (!a.exists) errors.push(`APK ${a.path} gibt es nicht.`);
    else {
      if (v && !path.basename(a.path).includes(v)) errors.push(`APK-Name ${path.basename(a.path)} enthält die Version ${v} nicht (z. B. silvester-arena-${v}.apk).`);
      if (!a.apksigner) errors.push('apksigner nicht gefunden – ANDROID_HOME setzen oder sdk.dir in android-tv/local.properties eintragen.');
      else if (a.signError) errors.push(`apksigner verify ist fehlgeschlagen: ${a.signError}`);
      else if (!a.digests.length) errors.push('apksigner hat keinen Zertifikats-Fingerabdruck geliefert.');
      else if (!a.digests.includes(RELEASE_CERT_SHA256)) {
        errors.push(`APK ist mit dem falschen Schlüssel signiert (SHA-256 ${a.digests.join(', ')}). Erwartet: ${RELEASE_CERT_SHA256}. So lässt es sich nicht über die installierte Version installieren.`);
      } else ok.push('APK mit dem Release-Schlüssel signiert');
      if (a.badging) {
        if (a.badging.versionName !== f.gradle.versionName || a.badging.versionCode !== f.gradle.versionCode) {
          errors.push(`APK trägt ${a.badging.versionName} (${a.badging.versionCode}), erwartet ${f.gradle.versionName} (${f.gradle.versionCode}) – APK neu bauen.`);
        } else ok.push(`APK-Version ${a.badging.versionName} (${a.badging.versionCode})`);
      } else if (a.apksigner) warnings.push('Weder aapt2 noch apkanalyzer nutzbar – Version im APK nicht geprüft.');
    }
  }
  return { errors, warnings, ok };
}

// ---- Fakten sammeln ---------------------------------------------------------------------------

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 }).trim();
}

/** Version im APK: aapt2 (build-tools) oder, wo das nicht läuft (z. B. ARM-Rechner), apkanalyzer (cmdline-tools). */
function readApkVersion(sdk, apkPath) {
  const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
  const aapt2 = findBuildTool(sdk, 'aapt2');
  if (aapt2) {
    try { return parseBadging(run(aapt2, ['dump', 'badging', apkPath])); } catch { /* nicht ausführbar → apkanalyzer */ }
  }
  let analyzer = null;
  try {
    const dir = path.join(sdk, 'cmdline-tools');
    const found = fs.readdirSync(dir).map((v) => path.join(dir, v, 'bin', 'apkanalyzer')).filter((p) => fs.existsSync(p));
    analyzer = found.find((p) => p.includes(`${path.sep}latest${path.sep}`)) ?? found[0] ?? null;
  } catch { /* kein SDK */ }
  if (!analyzer) return null;
  try {
    const versionName = run(analyzer, ['manifest', 'version-name', apkPath]).trim().split('\n').pop();
    const versionCode = Number(run(analyzer, ['manifest', 'version-code', apkPath]).trim().split('\n').pop());
    return Number.isFinite(versionCode) ? { versionCode, versionName } : null;
  } catch { return null; }
}

export function gatherFacts(apkPath = null, env = process.env) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const gradle = parseGradleVersion(fs.readFileSync(path.join(ROOT, GRADLE_FILE), 'utf8'));
  const tags = sortVersionTags(git(['tag', '--list', 'v*']).split('\n').filter(Boolean));
  const own = `v${pkg.version}`;
  const lastTag = tags.find((t) => t !== own) ?? null;
  let lastTagCode = null;
  if (lastTag) {
    try { lastTagCode = parseGradleVersion(git(['show', `${lastTag}:${GRADLE_FILE}`])).versionCode; } catch { /* alter Pfad */ }
  }
  let tagExistsRemote = null;
  try { tagExistsRemote = git(['ls-remote', '--tags', 'origin', `refs/tags/${own}`]).length > 0; } catch { /* offline */ }

  let keystoreProps = null;
  let keystoreExists = false;
  try {
    keystoreProps = parseProperties(fs.readFileSync(path.join(ANDROID, 'keystore.properties'), 'utf8'));
    keystoreExists = !!keystoreProps.storeFile && fs.existsSync(path.resolve(ANDROID, keystoreProps.storeFile));
  } catch { /* fehlt */ }

  let lint;
  try {
    const out = execFileSync(process.execPath, [path.join(ROOT, 'node_modules', 'eslint', 'bin', 'eslint.js'), '--format', 'json', '.'],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    lint = lintFacts(out);
  } catch (e) {
    // ESLint endet mit Code 1, wenn es etwas findet – die Funde stehen trotzdem auf stdout
    try { lint = lintFacts(e.stdout); } catch { lint = { error: String(e.stderr || e.message).trim().split('\n')[0] }; }
  }

  let apk = null;
  if (apkPath) {
    const sdk = sdkDir(env);
    apk = { path: apkPath, exists: fs.existsSync(apkPath), apksigner: findBuildTool(sdk, 'apksigner'), digests: [], badging: null };
    if (apk.exists && apk.apksigner) {
      try {
        apk.digests = parseSignerDigests(execFileSync(apk.apksigner, ['verify', '--print-certs', apkPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
      } catch (e) {
        apk.signError = String(e.stderr || e.message).trim().split('\n')[0];
      }
      apk.badging = readApkVersion(sdk, apkPath);
    }
  }
  return {
    packageVersion: pkg.version, gradle, lastTag, lastTagCode,
    tagExistsLocal: tags.includes(own), tagExistsRemote, keystoreProps, keystoreExists, lint, apk,
  };
}

/** Zahl und Liste der Funde aus `eslint --format json`. */
export function lintFacts(json) {
  const results = JSON.parse(json);
  const lines = results.flatMap((r) => r.messages.map((m) => `    ${path.relative(ROOT, r.filePath)}:${m.line}:${m.column} ${m.message} (${m.ruleId ?? 'eslint'})`));
  return { problems: lines.length, output: lines.join('\n') };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const apkArg = process.argv[2] ? path.resolve(process.argv[2]) : null;
  const { errors, warnings, ok } = check(gatherFacts(apkArg));
  for (const m of ok) console.log(`  ok    ${m}`);
  for (const m of warnings) console.log(`  Achtung: ${m}`);
  for (const m of errors) console.error(`  FEHLER: ${m}`);
  if (errors.length) {
    console.error(`\nRelease-Prüfung fehlgeschlagen (${errors.length} Fehler).`);
    process.exit(1);
  }
  console.log(apkArg ? '\nRelease-Prüfung bestanden.' : '\nRelease-Prüfung bestanden (ohne APK – zum Schluss mit dem fertigen APK wiederholen).');
}
