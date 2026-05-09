#!/usr/bin/env node

import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import { execSync } from 'child_process';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer.trim()));
  });
}

function execInDir(command: string, cwd?: string): void {
  execSync(command, { cwd, stdio: 'inherit' });
}

function execQuiet(command: string): string {
  try {
    return execSync(command, { encoding: 'utf-8' }).trim();
  } catch {
    return '';
  }
}

function isUvInstalled(): boolean {
  try {
    execSync('uv --version', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function installUv(): void {
  const isWindows = process.platform === 'win32';
  const command = isWindows
    ? 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"'
    : 'curl -LsSf https://astral.sh/uv/install.sh | sh';

  console.log('Installing uv...');
  execSync(command, { stdio: 'inherit' });
  console.log('uv installed successfully.\n');
}

function getAvailablePythonVersions(): string[] {
  const output = execQuiet('uv python list --only-installed');
  if (!output) {
    return [];
  }
  return output
    .split('\n')
    .map((line) => line.trim().split(/\s+/)[0])
    .filter((v) => v.length > 0);
}

/**
 * Creates .vscode/settings.json and .vscode/extensions.json.
 * Does NOT overwrite files that uv init already creates.
 */
function createVscodeSettings(projectDir: string): void {
  const vscodeDir = path.join(projectDir, '.vscode');
  fs.mkdirSync(vscodeDir, { recursive: true });

  const isWindows = process.platform === 'win32';
  const absoluteInterpreterPath = isWindows
    ? path.join(projectDir, '.venv', 'Scripts', 'python.exe')
    : path.join(projectDir, '.venv', 'bin', 'python');

  // settings.json
  const settings = {
    'python.defaultInterpreterPath': absoluteInterpreterPath,
    'python.terminal.activateEnvironment': true,
    'python.analysis.autoSearchPaths': true,
  };
  fs.writeFileSync(
    path.join(vscodeDir, 'settings.json'),
    JSON.stringify(settings, null, 2) + '\n'
  );

  // extensions.json
  const extensions = {
    recommendations: ['ms-python.python'],
  };
  fs.writeFileSync(
    path.join(vscodeDir, 'extensions.json'),
    JSON.stringify(extensions, null, 2) + '\n'
  );
}

async function main(): Promise<void> {
  console.log('uv Quickstart — Create a new Python project\n');

  // Check uv
  if (!isUvInstalled()) {
    const answer = await ask('uv is not installed. Install it now? (y/n): ');
    if (answer.toLowerCase() === 'y') {
      installUv();
    } else {
      console.error('uv is required. Install it from https://astral.sh/uv');
      process.exit(1);
    }
  }

  // Project name
  const projectName = await ask('Project name: ');
  if (!projectName) {
    console.error('Project name cannot be empty.');
    process.exit(1);
  }

  // Parent directory
  const defaultDir = process.cwd();
  const parentDirInput = await ask(`Parent directory (default: ${defaultDir}): `);
  const parentDir = parentDirInput || defaultDir;

  if (!fs.existsSync(parentDir)) {
    console.error(`Directory does not exist: ${parentDir}`);
    process.exit(1);
  }

  // Python version selection
  const versions = getAvailablePythonVersions();
  let selectedPython: string | undefined;

  if (versions.length > 0) {
    console.log('\nAvailable Python versions:');
    console.log('  0) Default (system)');
    versions.forEach((v, i) => console.log(`  ${i + 1}) ${v}`));
    const choice = await ask('\nSelect Python version [0]: ');
    const index = parseInt(choice, 10);
    if (index > 0 && index <= versions.length) {
      selectedPython = versions[index - 1];
    }
  }

  rl.close();

  // Create project directory
  const projectDir = path.join(parentDir, projectName);
  fs.mkdirSync(projectDir, { recursive: true });
  console.log(`\nCreating project in ${projectDir}...`);

  // Initialize with uv (pass --python so pyproject.toml and .python-version are correct)
  const initCmd = selectedPython
    ? `uv init --python ${selectedPython}`
    : 'uv init';
  execInDir(initCmd, projectDir);

  // Create venv with the same version
  const venvCmd = selectedPython
    ? `uv venv --python ${selectedPython}`
    : 'uv venv';
  execInDir(venvCmd, projectDir);

  // Add VS Code settings (don't overwrite uv-generated files)
  createVscodeSettings(projectDir);

  // Show results
  const activateCmd = process.platform === 'win32'
    ? '.venv\\Scripts\\activate'
    : 'source .venv/bin/activate';

  // Read .python-version to confirm
  const pvFile = path.join(projectDir, '.python-version');
  const pythonVer = fs.existsSync(pvFile)
    ? fs.readFileSync(pvFile, 'utf-8').trim()
    : 'default';

  console.log('\n✓ Project created successfully!');
  console.log(`  Python version: ${pythonVer}`);
  console.log(`\n  cd ${projectDir}`);
  console.log(`  ${activateCmd}`);
  console.log('  python main.py\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
