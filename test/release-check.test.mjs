// Release-Prüfung (scripts/release-check.mjs): reine Prüflogik mit vorgegebenen Fakten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  check, lintFacts, parseGradleVersion, parseProperties, sortVersionTags, parseSignerDigests, parseBadging, findBuildTool, sdkDir, RELEASE_CERT_SHA256,
} from '../scripts/release-check.mjs';

const good = () => ({
  packageVersion: '3.1.0',
  gradle: { versionCode: 13, versionName: '3.1.0' },
  lastTag: 'v3.0.1',
  lastTagCode: 12,
  tagExistsLocal: false,
  tagExistsRemote: false,
  keystoreProps: { storeFile: 'release.keystore', storePassword: 'x', keyAlias: 'a', keyPassword: 'x' },
  keystoreExists: true,
  apk: null,
});

test('alles passt → keine Fehler', () => {
  const r = check(good());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test('Versionen in package.json und build.gradle.kts müssen gleich sein', () => {
  const f = good();
  f.gradle.versionName = '3.0.9';
  assert.match(check(f).errors.join(), /package\.json hat 3\.1\.0.*versionName 3\.0\.9/);
});

test('versionCode muss gegenüber dem letzten Tag steigen', () => {
  const f = good();
  f.gradle.versionCode = 12;
  assert.match(check(f).errors.join(), /versionCode 12 ist nicht größer als beim letzten Release v3\.0\.1 \(12\)/);
});

test('Tag darf es noch nicht geben (lokal oder auf origin); offline nur Warnung', () => {
  const f = good();
  f.tagExistsLocal = true;
  assert.match(check(f).errors.join(), /Tag v3\.1\.0 gibt es schon/);
  const g = good();
  g.tagExistsRemote = true;
  assert.match(check(g).errors.join(), /auf origin/);
  const h = good();
  h.tagExistsRemote = null;
  assert.deepEqual(check(h).errors, []);
  assert.match(check(h).warnings.join(), /origin nicht erreichbar/);
});

test('ohne keystore.properties oder Keystore kein Release', () => {
  const f = good();
  f.keystoreProps = null;
  assert.match(check(f).errors.join(), /keystore\.properties fehlt/);
  const g = good();
  g.keystoreExists = false;
  assert.match(check(g).errors.join(), /Keystore release\.keystore .* fehlt/);
  const h = good();
  delete h.keystoreProps.keyPassword;
  assert.match(check(h).errors.join(), /es fehlt keyPassword/);
});

test('APK: Name mit Version, richtige Signatur, richtige Version', () => {
  const apk = (over) => ({ path: '/x/silvester-arena-3.1.0.apk', exists: true, apksigner: '/sdk/apksigner', digests: [RELEASE_CERT_SHA256], badging: { versionCode: 13, versionName: '3.1.0' }, ...over });
  const f = good();
  f.apk = apk();
  assert.deepEqual(check(f).errors, []);
  f.apk = apk({ path: '/x/app-release.apk' });
  assert.match(check(f).errors.join(), /enthält die Version 3\.1\.0 nicht/);
  f.apk = apk({ digests: ['ab'.repeat(32)] });
  assert.match(check(f).errors.join(), /falschen Schlüssel/);
  f.apk = apk({ badging: { versionCode: 12, versionName: '3.0.1' } });
  assert.match(check(f).errors.join(), /APK trägt 3\.0\.1 \(12\)/);
  f.apk = apk({ apksigner: null, badging: null });
  assert.match(check(f).errors.join(), /apksigner nicht gefunden/);
  f.apk = apk({ signError: 'DOES NOT VERIFY', digests: [] });
  assert.match(check(f).errors.join(), /apksigner verify ist fehlgeschlagen: DOES NOT VERIFY/);
  f.apk = apk({ exists: false });
  assert.match(check(f).errors.join(), /gibt es nicht/);
});

test('Hilfen: Gradle, Properties, Tags, apksigner/aapt2-Ausgabe', () => {
  const gradle = fs.readFileSync(new URL('../android-tv/app/build.gradle.kts', import.meta.url), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(parseGradleVersion(gradle).versionName, pkg.version, 'Repo-Stand: Versionen gleich');
  assert.ok(parseGradleVersion(gradle).versionCode > 0);
  assert.deepEqual(parseProperties('# x\nstoreFile=release.keystore\nkeyAlias = a\n\n'), { storeFile: 'release.keystore', keyAlias: 'a' });
  assert.deepEqual(sortVersionTags(['v1.2.0', 'v3.0.0', 'foo', 'v2.10.1', 'v2.9.9']), ['v3.0.0', 'v2.10.1', 'v2.9.9', 'v1.2.0']);
  assert.deepEqual(parseSignerDigests('Signer #1 certificate DN: CN=Android Debug\nSigner #1 certificate SHA-256 digest: 3EFE79dd\nSigner #1 certificate SHA-1 digest: aa'), ['3efe79dd']);
  assert.deepEqual(parseBadging("package: name='de.silvesterarena.tv' versionCode='12' versionName='3.0.1' platformBuildVersionName='15'"), { versionCode: 12, versionName: '3.0.1' });
});

test('build-tools: höchste Version mit dem Werkzeug; SDK aus ANDROID_HOME', () => {
  const files = new Set(['/sdk/build-tools/34.0.0/apksigner', '/sdk/build-tools/35.0.0/apksigner', '/sdk/build-tools/9.0.0/apksigner']);
  const fake = { readdirSync: () => ['9.0.0', '35.0.0', '34.0.0', '36.0.0-rc1'], existsSync: (p) => files.has(p) };
  assert.equal(findBuildTool('/sdk', 'apksigner', fake), '/sdk/build-tools/35.0.0/apksigner');
  assert.equal(findBuildTool('/sdk', 'aapt2', fake), null);
  assert.equal(findBuildTool(null, 'apksigner', fake), null);
  assert.equal(sdkDir({ ANDROID_HOME: '/a' }), '/a');
  assert.equal(sdkDir({ ANDROID_SDK_ROOT: '/b' }, '/gibt/es/nicht'), '/b');
  assert.equal(sdkDir({}, '/gibt/es/nicht'), null);
});

test('Lint: Funde oder fehlendes ESLint brechen ab, sauberer Lauf ist ok', () => {
  const json = JSON.stringify([{ filePath: `${process.cwd()}/web/x.js`, messages: [{ line: 3, column: 7, message: "'fo' is not defined.", ruleId: 'no-undef' }] }]);
  const lint = lintFacts(json);
  assert.equal(lint.problems, 1);
  assert.match(check({ ...good(), lint }).errors.join(), /npm run lint meldet 1 Fund.*web\/x\.js:3:7 'fo' is not defined/s);
  assert.match(check({ ...good(), lint: { error: 'Cannot find module' } }).errors.join(), /Lint ließ sich nicht starten/);
  const clean = check({ ...good(), lint: lintFacts('[{"filePath":"a.js","messages":[]}]') });
  assert.deepEqual(clean.errors, []);
  assert.match(clean.ok.join(), /lint ohne Funde/);
});
