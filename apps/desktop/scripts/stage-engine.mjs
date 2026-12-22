/**
 * Stage apps/core-engine with its self-contained node_modules (including
 * @prisma/client + prisma CLI for first-run db push) into apps/desktop/.staged-engine
 * so electron-builder bundles a working engine in resources/core-engine.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopDir, '..', '..');
const engineDir = path.join(repoRoot, 'apps', 'core-engine');
const stageDir = path.join(desktopDir, '.staged-engine');

console.log('[stage-engine] Cleaning', stageDir);
rmSync(stageDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });

// 1. Copy core-engine sources and prisma schema
cpSync(path.join(engineDir, 'src'), path.join(stageDir, 'src'), { recursive: true });
mkdirSync(path.join(stageDir, 'prisma'), { recursive: true });
cpSync(path.join(engineDir, 'prisma', 'schema.prisma'), path.join(stageDir, 'prisma', 'schema.prisma'));

if (existsSync(path.join(engineDir, '.env'))) {
    cpSync(path.join(engineDir, '.env'), path.join(stageDir, '.env'));
}

// 2. Write standalone package.json (include prisma CLI in dependencies for first-run db push)
const enginePkg = JSON.parse(readFileSync(path.join(engineDir, 'package.json'), 'utf8'));
const stagedPkg = {
    name: enginePkg.name,
    version: enginePkg.version,
    type: enginePkg.type || 'module',
    main: enginePkg.main || './src/server.js',
    exports: enginePkg.exports,
    dependencies: {
        ...(enginePkg.dependencies || {}),
        ...(enginePkg.devDependencies?.prisma ? { prisma: enginePkg.devDependencies.prisma } : {}),
    },
};
writeFileSync(path.join(stageDir, 'package.json'), JSON.stringify(stagedPkg, null, 2) + '\n');

// 3. Install standalone production dependencies (strip parent workspace env vars)
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const cleanEnv = { ...process.env };
delete cleanEnv.npm_config_workspace;
delete cleanEnv.npm_config_workspaces;
delete cleanEnv.npm_config_allow_scripts;
delete cleanEnv.INIT_CWD;

console.log('[stage-engine] Installing production dependencies in .staged-engine...');
execFileSync(npmCmd, ['install', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts'], {
    cwd: stageDir,
    env: cleanEnv,
    stdio: 'inherit',
    shell: process.platform === 'win32',
});

// 4. Generate Prisma client for the staged engine
const prismaBin = path.join(stageDir, 'node_modules', 'prisma', 'build', 'index.js');
console.log('[stage-engine] Generating Prisma client...');
execFileSync(process.execPath, [prismaBin, 'generate', '--schema', 'prisma/schema.prisma'], {
    cwd: stageDir,
    stdio: 'inherit',
});

console.log('[stage-engine] Done.');
