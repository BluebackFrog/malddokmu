import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const toolsDir = fileURLToPath(new URL('.', import.meta.url));
const cache = fileURLToPath(new URL('../../.expo/local-model/', import.meta.url));
const runtime = join(cache, 'transformers-runtime');
const modelDir = join(cache, 'qwen3-onnx');
const manifest = JSON.parse(await readFile(join(toolsDir, 'model-manifest.json'), 'utf8'));

async function fileSize(path) {
  try {
    return (await stat(path)).size;
  } catch (error) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }
}

async function verified(path, file) {
  if (await fileSize(path) !== file.bytes) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex') === file.sha256;
}

async function prepareFile(file) {
  const dest = join(modelDir, file.name);
  if (await verified(dest, file)) return;
  await mkdir(dirname(dest), { recursive: true });
  const part = dest + '.part';
  const url = file.url ?? new URL(file.name, manifest.baseUrl).href;
  if (await verified(part, file)) {
    await rename(part, dest);
    return;
  }
  // An interrupted run leaves its partial download alongside the final file.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (await fileSize(part) >= file.bytes) await rm(part);
    const resume = await fileSize(part) > 0;
    console.log(`${resume ? 'Resuming' : 'Downloading'} ${file.name} (${(file.bytes / 1e6).toFixed(2)} MB)`);
    const result = spawnSync(process.platform === 'win32' ? 'curl.exe' : 'curl', [
      '--fail', '--location', '--proto', '=https', '--proto-redir', '=https', '--silent', '--show-error',
      '--connect-timeout', '30', '--max-time', '900', '--retry', '2',
      ...(resume ? ['--continue-at', '-'] : []), '--output', part, url,
    ], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (resume && result.status === 33) { // Server did not accept Range.
      await rm(part, { force: true });
      continue;
    }
    if (result.status !== 0) throw new Error(`Download interrupted for ${file.name}. Run setup again to resume.`);
    if (await verified(part, file)) {
      await rename(part, dest);
      return;
    }
    await rm(part, { force: true });
  }
  throw new Error(`SHA-256 or length mismatch for ${file.name}.`);
}

async function lockedPackages(directory) {
  const lock = JSON.parse(await readFile(join(directory, 'package-lock.json'), 'utf8'));
  // The first local prototype used the same pinned packages with a different root package name.
  delete lock.packages[''];
  return lock.packages;
}

async function prepareRuntime() {
  await mkdir(runtime, { recursive: true });
  let reuse = false;
  try {
    await access(join(runtime, 'node_modules', '.package-lock.json'));
    if (isDeepStrictEqual(await lockedPackages(runtime), await lockedPackages(toolsDir))) {
      reuse = spawnSync(process.execPath, ['-e', 'require("@huggingface/transformers")'], { cwd: runtime }).status === 0;
    }
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  for (const name of ['package.json', 'package-lock.json']) await copyFile(join(toolsDir, name), join(runtime, name));
  if (reuse) return;
  // CPU builds for supported platforms are bundled. No GPU installer or package lifecycle script is needed.
  const args = ['ci', '--ignore-scripts', '--no-audit', '--no-fund'];
  const windows = process.platform === 'win32';
  const result = spawnSync(windows ? 'cmd.exe' : 'npm', windows ? ['/d', '/c', 'npm', ...args] : args, {
    cwd: runtime, stdio: 'inherit', env: { ...process.env, NODE_USE_SYSTEM_CA: '1' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Could not install the optional CPU runtime. Run setup again to retry.');
}

async function setup() {
  const total = manifest.files.reduce((sum, f) => sum + f.bytes, 0);
  console.log(`Qwen3-0.6B int8, Apache 2.0: ${(total / 1e6).toFixed(1)} MB for model, tokenizer and license.`);
  console.log('The separate CPU runtime downloads 121.9 MB on Windows x64. Other platforms vary. Verified files are reused.');
  const owners = join(cache, 'setup-processes');
  await mkdir(owners, { recursive: true });
  const mine = join(owners, String(process.pid));
  await writeFile(mine, '');
  try {
    // Per-process markers avoid two npm installs or writers to the same resumable .part file.
    for (const name of await readdir(owners)) {
      if (name === String(process.pid) || !/^\d+$/.test(name)) continue;
      try { process.kill(Number(name), 0); } catch (error) {
        if (error.code === 'ESRCH') {
          await rm(join(owners, name), { force: true });
          continue;
        }
        throw error;
      }
      throw new Error(`Another model setup is active (PID ${name}). Retry once it finishes.`);
    }
    await prepareRuntime();
    for (const file of manifest.files) await prepareFile(file);
    console.log('Local model ready. Start it with node tools/local-model/server.mjs');
  } finally {
    await rm(mine, { force: true });
  }
}

setup().catch(error => { console.error(error.message); process.exitCode = 1; });
