import { execSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { build, context } from 'esbuild';

const watch = process.argv.includes('--watch');
const production = process.argv.includes('--production');
const serverOnly = process.argv.includes('--server-only');

function git(args, fallback) {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return fallback;
  }
}

const sha = git('rev-parse --short HEAD', 'nogit');
const dirty = git('status --porcelain', '') === '' ? '' : '-dirty';

/** @type {import('esbuild').BuildOptions} */
const serverOptions = {
  entryPoints: ['src/web/server.ts'],
  outfile: 'dist/web/server.js',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  // Deliberately NO external: ['vscode'] — any accidental vscode import fails the build immediately.
  sourcemap: production ? 'external' : 'linked',
  minify: production,
  logLevel: 'info',
  define: {
    __VAC_BUILD_GIT__: JSON.stringify(`${sha}${dirty}`),
    __VAC_BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
};

if (watch) {
  const ctx = await context(serverOptions);
  await ctx.watch();
} else {
  await build(serverOptions);
  if (!serverOnly && existsSync(join('web', 'package.json'))) {
    const res = process.platform === 'win32'
      ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/v:off', '/c', 'npm run build'], { cwd: 'web', stdio: 'inherit' })
      : spawnSync('npm', ['run', 'build'], { cwd: 'web', stdio: 'inherit' });
    if (res.status !== 0) {
      process.exit(res.status ?? 1);
    }
  }
}
