import { execFileSync } from 'node:child_process';
import { globSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

/** What Gradle brought to this computer when it last built the app: enough to run a Kotlin file without a phone. */
function kotlin() {
  const kept = path.join(homedir(), '.gradle/caches/modules-2/files-2.1');
  const newest = (group, name) =>
    globSync(`${group}/${name}/2.*/*/${name}-*.jar`, { cwd: kept })
      .concat(globSync(`${group}/${name}/1.*/*/${name}-*.jar`, { cwd: kept }))
      .filter((jar) => !/-(sources|javadoc)\.jar$/.test(jar));
  const versions = newest('org.jetbrains.kotlin', 'kotlin-compiler-embeddable');
  for (const compiler of versions) {
    const version = compiler.split('/')[2];
    const same = (name) =>
      newest('org.jetbrains.kotlin', name).find((jar) =>
        jar.includes(`/${version}/`),
      );
    const jars = [
      compiler,
      same('kotlin-stdlib'),
      same('kotlin-script-runtime'),
      same('kotlin-daemon-embeddable'),
      newest('org.jetbrains.kotlin', 'kotlin-reflect')[0],
      newest('org.jetbrains.kotlinx', 'kotlinx-coroutines-core-jvm')[0],
      newest('org.jetbrains', 'annotations')[0] ??
        globSync('org.jetbrains/annotations/*/*/*.jar', { cwd: kept })[0],
    ];
    if (jars.every(Boolean)) return jars.map((jar) => path.join(kept, jar));
  }
  return null;
}
const jars = kotlin();
/** Why the Kotlin can't be tried here; false when it can. */
export const noKotlin =
  !jars && 'needs a computer that has built the Android app';

/** Runs these files' `main`, on this computer, and gives back what it printed. */
export function runKotlin(files, main) {
  const folder = mkdtempSync(path.join(tmpdir(), 'tipme-kotlin-'));
  try {
    execFileSync('java', [
      '-cp',
      jars.join(path.delimiter),
      'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
      '-no-stdlib',
      '-no-reflect',
      '-nowarn',
      '-cp',
      jars[1],
      '-d',
      folder,
      ...files,
    ]);
    return execFileSync(
      'java',
      ['-cp', [folder, jars[1]].join(path.delimiter), main],
      { encoding: 'utf8' },
    );
  } finally {
    rmSync(folder, { recursive: true });
  }
}
