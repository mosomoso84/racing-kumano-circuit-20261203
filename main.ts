// Kuma Circuit GP の提出エントリポイント（Node 22 以降、標準ライブラリのみで動く）。
// 採点器が実際に実行するのはこのファイルだけで、ゲーム本体は game/ にある。
// game/ はデスクトップのブラウザがオフラインで開く静的ファイルの束（game/index.html とその
// ES モジュール群。外部ライブラリもネットワーク要求もしない）で、このプログラムはそれを
// 差し出す役に徹する: 自分の隣にある game/ と screenshots/ を提出先ディレクトリへコピーし、
// vendor/ に自前同梱した makefun-game.ts で dossier.json（審査員が読む要約書）を書き出す。
// 提出先は grader のコンテナ内では /output。ローカルでは MAKEFUN_OUTPUT_DIR が代役を務める。
//
// ローカル実行:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// ブラウザ確認:  node serve.ts を起動して http://localhost:8080 を開く
//
// 本番のゲームは 2 周 4 台の紙吹雪サーキットレース。スクリーンショット 4 枚（screenshots/、
// ファイル名順の 1 枚目が表紙）は ?shot=<name>&seed=7 の URL だけで再現される決定性リプレイで生成する。

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

// ここ（エントリーのあるディレクトリ）と、提出先。out は /output のままでも壊れないように
// recursive で作っておく。screenshots/ は無い場合もあるので存在確認してからコピーする。
const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// 提出物は「ゲーム本体と証言画像をそのまま置いた木」が形そのもの。中身を変えず丸ごと複製する。
mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// 採点ゲート（reference/gate.json）が拒否する上限の写し。dossier.json のバイト列を決めるのは
// text_max_bytes だけで、他は「ローカルのうちに対象外を自分で弾いて報告する」ための値。
const caps: DossierCaps = {
  text_max_bytes: 163840,                     // 審査員に渡るテキスト全体の上限
  screenshots: { max: 4, max_bytes: 262144 }, // 画像は 4 枚まで、1 枚 256 KiB まで
  game_max_files: 993,                        // game/ の木は合計 993 エントリまで
  game_max_bytes: 50331648,                   // game/ のファイル合計は 48 MiB まで
  game_path_max_bytes: 1000,                  // game/ 配下の相対パスは 1000 バイトまで
};

try {
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, caps),
  );
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier は最初に引っかかった 1 件で停止してしまう。なので本番では読めないこの場で、
  // 全走査した拒否理由の一覧（どのパスがどの上限をどう超えたか）を stderr に並べて exit 1。
  console.error(refusalReport(out, 'game', caps, err));
  process.exitCode = 1;
}

// ---- 以下は dossier 拒否の診断ブロック（make.fun の game/app 両 kit で共通の役割）----

const n = (v: number): string => v.toLocaleString('en-US');

const isDirectory = (path: string): boolean => {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
};

// buildDossier と同じ順序・同じ尺度で game/ の木を舋べ、拒否理由の行を組み立てる。
// ファイルもディレクトリもシンボリックリンクも全部 1 エントリとして数え、ファイルサイズは合算する。
function gameTreeRefusals(treeDir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  const found: string[] = [];
  const capOf = (k: 'max_files' | 'max_bytes' | 'path_max_bytes'): number | undefined =>
    (caps as unknown as Record<string, number | undefined>)[`${root}_${k}`];
  const maxEntries = capOf('max_files') ?? Infinity;
  const maxTreeBytes = capOf('max_bytes') ?? Infinity;
  const maxPathBytes = capOf('path_max_bytes') ?? GAME_PATH_MAX_BYTES;

  if (!isDirectory(treeDir)) {
    return [`dossier: ${root}/ is missing or not a directory (it is a directory of static files, its index.html at its root)`];
  }

  const files: { path: string; bytes: number }[] = [];
  const directories: string[] = [];
  const longPaths: string[] = [];
  // ルート直下のディレクトリごとに、深さに関係なく何エントリ入っているか。超過の報告先として使う。
  const under = new Map<string, number>();
  let entries = 0;
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop()!;
    const shown = rel === '' ? `${root}/` : `${root}/${rel}/`;
    let dirEntries;
    try {
      dirEntries = readdirSync(rel === '' ? treeDir : join(treeDir, rel), { withFileTypes: true });
    } catch {
      found.push(`dossier: ${shown} cannot be read`);
      continue;
    }
    for (const e of dirEntries) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      const pathBytes = Buffer.byteLength(path);
      if (pathBytes > maxPathBytes) longPaths.push(`dossier cap: ${root}/${path} is a path of ${n(pathBytes)} bytes (max ${n(maxPathBytes)})`);
      entries++;
      const top = path.split('/')[0]!;
      const st = lstatSync(join(treeDir, path));
      if (st.isDirectory()) {
        directories.push(path);
        stack.push(path);
      } else if (st.isFile()) files.push({ path, bytes: st.size });
      else found.push(`dossier: ${root}/${path} is a symbolic link or special file (${root}/ holds plain files and directories only)`);
      if (rel !== '') under.set(top, (under.get(top) ?? 0) + 1);
    }
  }

  // 長いパスは最大 5 本まで並べ、残りは本数だけ示す。
  found.push(...longPaths.slice(0, 5));
  if (longPaths.length > 5) found.push(`dossier cap: ... and ${n(longPaths.length - 5)} more paths under ${root}/ over ${n(maxPathBytes)} bytes`);

  if (entries > maxEntries) {
    const most = [...under].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([top, count]) => `${root}/${top}/ (${n(count)})`);
    found.push(`dossier cap: ${root}/ has ${n(entries)} files and directories (max ${n(maxEntries)})${most.length > 0 ? `; the most in ${most.join(', ')}` : ''}`);
  }
  const total = files.reduce((sum, f) => sum + f.bytes, 0);
  if (total > maxTreeBytes) {
    const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `${root}/${f.path} (${n(f.bytes)} bytes)`);
    found.push(`dossier cap: ${root}/'s files come to ${n(total)} bytes (max ${n(maxTreeBytes)}); the largest: ${largest.join(', ')}`);
  }

  // index.html はブラウザが開くページそのもの。ルートに直置きでなければならない。
  const index = files.find((f) => f.path === 'index.html');
  if (directories.includes('index.html')) found.push(`dossier: ${root}/index.html is a directory, not the page`);
  else if (index === undefined) found.push(`dossier: ${root}/index.html is missing (the page a browser opens, at ${root}/'s root)`);
  else if (index.bytes > INDEX_HTML_MAX_BYTES) found.push(`dossier cap: ${root}/index.html is ${n(index.bytes)} bytes (max ${n(INDEX_HTML_MAX_BYTES)})`);
  return found;
}

// screenshots/ の中身検査。buildDossier と同じく「名前の始点が . でない通常ファイル」だけを
// 名前順に読み、PNG か JPEG かを先頭 8 バイトで判別する（中身のピクセルまでは見ない）。
function screenshotRefusals(shotsDir: string, caps: DossierCaps): string[] {
  const found: string[] = [];
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);

  if (!isDirectory(shotsDir)) {
    return ['dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)'];
  }

  let dirEntries;
  try {
    dirEntries = readdirSync(shotsDir, { withFileTypes: true });
  } catch {
    return ['dossier: screenshots/ cannot be read'];
  }
  const shots = dirEntries
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();

  if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
  if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${n(shots.length)} files (max ${n(maxShots)}): ${shots.join(', ')}`);

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const name of shots) {
    const path = join(shotsDir, name);
    // ファイル名は英数字と . _ - の 1〜128 文字、先頭は . と - 以外。
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
    const bytes = lstatSync(path).size;
    if (bytes > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${n(bytes)} bytes (max ${n(maxShotBytes)})`);
    const head = Buffer.alloc(8);
    const fd = openSync(path, 'r');
    try {
      readSync(fd, head, 0, 8, 0);
    } finally {
      closeSync(fd);
    }
    if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
      found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
    }
  }
  return found;
}

/**
 * buildDossier が `caps` の下で `dir` を拒否する理由を全部、1 行ずつ集める。
 * buildDossier 自身は最初に見つけた 1 件でやめてしまうので、診断用 here に全走査させる。
 * 読むのはディレクトリの並びと各スクリーンショットの先頭 8 バイトだけ。`root` は提出物のルートディレクトリ名（game か app）。
 */
function dossierRefusals(dir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  return [...gameTreeRefusals(join(dir, root), root, caps), ...screenshotRefusals(join(dir, 'screenshots'), caps)];
}

/** buildDossier が拒否したときに main.ts が stderr へ印字する文面（全拒否理由 + buildDossier の一言）。 */
function refusalReport(dir: string, root: 'game' | 'app', caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = dossierRefusals(dir, root, caps);
  } catch {
    // 走査の最中にファイルが消えたなら、下の buildDossier 自身の一言が拒否対象を指してくれる。
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
