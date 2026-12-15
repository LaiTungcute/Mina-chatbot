import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function hasPackageInstalled(dir, pkg) {
  return (
    existsSync(path.join(dir, 'node_modules', ...pkg.split('/'), 'package.json')) ||
    existsSync(path.join(rootDir, 'node_modules', ...pkg.split('/'), 'package.json'))
  );
}

function getMissingState() {
  const backendDir = path.join(rootDir, 'backend');
  const frontendDir = path.join(rootDir, 'frontend');

  const backendChecks = [
    'typescript',
    '@google/genai',
    'express',
    'cors',
    'helmet',
    'zod',
    '@types/node',
  ];
  const frontendChecks = [
    'typescript',
    'vite',
    'react',
    'react-dom',
    '@vitejs/plugin-react',
    '@tailwindcss/vite',
    '@types/react',
    '@types/react-dom',
  ];

  const missingBackend = backendChecks.filter((p) => !hasPackageInstalled(backendDir, p));
  const missingFrontend = frontendChecks.filter((p) => !hasPackageInstalled(frontendDir, p));

  const hasTscBin =
    existsSync(path.join(rootDir, 'node_modules', '.bin', 'tsc')) ||
    existsSync(path.join(rootDir, 'node_modules', '.bin', 'tsc.cmd')) ||
    existsSync(path.join(backendDir, 'node_modules', '.bin', 'tsc')) ||
    existsSync(path.join(backendDir, 'node_modules', '.bin', 'tsc.cmd'));

  const hasViteBin =
    existsSync(path.join(rootDir, 'node_modules', '.bin', 'vite')) ||
    existsSync(path.join(rootDir, 'node_modules', '.bin', 'vite.cmd')) ||
    existsSync(path.join(frontendDir, 'node_modules', '.bin', 'vite')) ||
    existsSync(path.join(frontendDir, 'node_modules', '.bin', 'vite.cmd'));

  return {
    ok:
      missingBackend.length === 0 &&
      missingFrontend.length === 0 &&
      hasTscBin &&
      hasViteBin,
    missingBackend,
    missingFrontend,
    hasTscBin,
    hasViteBin,
  };
}

let state = getMissingState();
if (!state.ok) {
  console.log(
    '[ensure-deps] Phát hiện thiếu dependencies cho backend/frontend. Đang chạy npm install --include=dev...',
  );
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execSync(`${npmCmd} install --include=dev --no-audit --no-fund`, {
    cwd: rootDir,
    stdio: 'inherit',
  });

  state = getMissingState();
  if (!state.ok) {
    console.error('[ensure-deps] Lỗi: Vẫn thiếu dependencies bắt buộc:', state);
    process.exit(1);
  }
}

console.log('[ensure-deps] Đầy đủ dependencies cho backend và frontend.');
