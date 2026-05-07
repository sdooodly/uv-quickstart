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

function createBoilerplateFiles(projectDir: string): void {
  // src/main.py
  const srcDir = path.join(projectDir, 'src');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(
    path.join(srcDir, 'main.py'),
    [
      'def main():',
      '    print("Hello, wne world! :3")',
      '',
      '',
      'if __name__ == "__main__":',
      '    main()',
      '',
    ].join('\n')
  );

  // .gitignore
  fs.writeFileSync(
    path.join(projectDir, '.gitignore'),
    ['.venv/', '__pycache__/', ''].join('\n')
  );

  // .vscode/settings.json
  const vscodeDir = path.join(projectDir, '.vscode');
  fs.mkdirSync(vscodeDir, { recursive: true });

  const isWindows = process.platform === 'win32';
  const interpreterPath = isWindows
    ? path.join(projectDir, '.venv', 'Scripts', 'python.exe')
    : path.join(projectDir, '.venv', 'bin', 'python');

  const settings = {
    'python.defaultInterpreterPath': interpreterPath,
    'python.terminal.activateEnvironment': true,
  };
  fs.writeFileSync(
    path.join(vscodeDir, 'settings.json'),
    JSON.stringify(settings, null, 2) + '\n'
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

  // Initialize with uv
  const initCmd = selectedPython
    ? `uv init --python ${selectedPython}`
    : 'uv init';
  execInDir(initCmd, projectDir);

  const venvCmd = selectedPython
    ? `uv venv --python ${selectedPython}`
    : 'uv venv';
  execInDir(venvCmd, projectDir);

  // Write boilerplate files
  createBoilerplateFiles(projectDir);

  // Done
  const activateCmd = process.platform === 'win32'
    ? '.venv\\Scripts\\activate'
    : 'source .venv/bin/activate';

  console.log('\n✓ Project created successfully!');
  console.log(`\n  cd ${projectDir}`);
  console.log(`  ${activateCmd}`);
  console.log('  python src/main.py\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
