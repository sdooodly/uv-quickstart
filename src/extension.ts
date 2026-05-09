import * as vscode from 'vscode';
import * as path from 'path';
import { exec } from 'child_process';

export function activate(context: vscode.ExtensionContext) {
  const disposable = vscode.commands.registerCommand(
    'uv-quickstart.createProject',
    async () => {
      // Ensure uv is available; offer to install if missing
      if (!(await isUvInstalled())) {
        const shouldInstall = await vscode.window.showInformationMessage(
          'uv is not installed. Would you like to install it now?',
          'Install',
          'Cancel'
        );
        if (shouldInstall !== 'Install') {
          return;
        }

        const installStatus = vscode.window.setStatusBarMessage(
          '$(sync~spin) Installing uv...'
        );
        try {
          await installUv();
          installStatus.dispose();
          vscode.window.setStatusBarMessage('uv installed successfully!', 5000);
        } catch (error) {
          installStatus.dispose();
          const msg = error instanceof Error ? error.message : 'Unknown error';
          const action = await vscode.window.showErrorMessage(
            `Failed to install uv: ${msg}`,
            'Open Install Page'
          );
          if (action === 'Open Install Page') {
            vscode.env.openExternal(vscode.Uri.parse('https://astral.sh/uv'));
          }
          return;
        }
      }

      // Step 1: Project name
      const projectName = await vscode.window.showInputBox({
        prompt: 'Enter the project name',
        placeHolder: 'my-python-project',
        validateInput: (value) => {
          if (!value || value.trim().length === 0) {
            return 'Project name cannot be empty';
          }
          if (/[<>:"/\\|?*]/.test(value)) {
            return 'Project name contains invalid characters';
          }
          return undefined;
        },
      });
      if (!projectName) {
        return;
      }

      // Step 2: Python version
      const pythonVersions = await getAvailablePythonVersions();
      let selectedPython: string | undefined;

      if (pythonVersions.length > 0) {
        const items = [
          { label: 'Default', description: 'Use system default Python' },
          ...pythonVersions.map((v) => ({ label: v, description: '' })),
        ];
        const picked = await vscode.window.showQuickPick(items, {
          placeHolder: 'Select a Python version for the virtual environment',
        });
        if (!picked) {
          return;
        }
        selectedPython = picked.label === 'Default' ? undefined : picked.label;
      }

      // Step 3: Parent directory
      const folderUris = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: 'Select Parent Directory',
      });
      if (!folderUris || folderUris.length === 0) {
        return;
      }

      const parentDir = folderUris[0].fsPath;
      const projectDir = path.join(parentDir, projectName);
      const projectUri = vscode.Uri.file(projectDir);

      await vscode.workspace.fs.createDirectory(projectUri);

      const statusMessage = vscode.window.setStatusBarMessage(
        '$(sync~spin) Initializing uv project...'
      );

      try {
        await runUvCommands(projectDir, selectedPython);
        await createVscodeSettings(projectUri, projectDir);

        statusMessage.dispose();
        vscode.window.setStatusBarMessage('uv project created successfully!', 5000);

        await vscode.commands.executeCommand('vscode.openFolder', projectUri, false);
      } catch (error) {
        statusMessage.dispose();
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error occurred';
        vscode.window.showErrorMessage(`Failed to create uv project: ${errorMessage}`);
      }
    }
  );

  context.subscriptions.push(disposable);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function execAsync(command: string, cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    exec(command, { cwd }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr || error.message));
      } else {
        resolve(stdout);
      }
    });
  });
}

async function isUvInstalled(): Promise<boolean> {
  try {
    await execAsync('uv --version');
    return true;
  } catch {
    return false;
  }
}

async function installUv(): Promise<void> {
  const isWindows = process.platform === 'win32';
  const command = isWindows
    ? 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"'
    : 'curl -LsSf https://astral.sh/uv/install.sh | sh';

  await execAsync(command);
}

async function getAvailablePythonVersions(): Promise<string[]> {
  try {
    const stdout = await execAsync('uv python list --only-installed');
    return stdout
      .trim()
      .split('\n')
      .map((line) => line.trim().split(/\s+/)[0])
      .filter((v) => v.length > 0);
  } catch {
    return [];
  }
}

async function runUvCommands(projectDir: string, pythonVersion?: string): Promise<void> {
  // Initialize project with the selected Python version so pyproject.toml
  // and .python-version are set correctly from the start
  const initCmd = pythonVersion
    ? `uv init --python ${pythonVersion}`
    : 'uv init';
  await execAsync(initCmd, projectDir);

  // Create venv with the same version
  const venvCmd = pythonVersion
    ? `uv venv --python ${pythonVersion}`
    : 'uv venv';
  await execAsync(venvCmd, projectDir);
}

/**
 * Creates .vscode/settings.json and .vscode/extensions.json
 * to ensure VS Code picks up the correct venv interpreter.
 *
 * We do NOT overwrite files that uv init already creates
 * (.gitignore, main.py, pyproject.toml, .python-version, README.md).
 */
async function createVscodeSettings(projectUri: vscode.Uri, projectDir: string): Promise<void> {
  const encoder = new TextEncoder();
  const vscodeDir = vscode.Uri.joinPath(projectUri, '.vscode');
  await vscode.workspace.fs.createDirectory(vscodeDir);

  // Resolve the absolute path to the venv python binary
  const isWindows = process.platform === 'win32';
  const absoluteInterpreterPath = isWindows
    ? path.join(projectDir, '.venv', 'Scripts', 'python.exe')
    : path.join(projectDir, '.venv', 'bin', 'python');

  // settings.json — point VS Code at the venv interpreter
  const settings = {
    'python.defaultInterpreterPath': absoluteInterpreterPath,
    'python.terminal.activateEnvironment': true,
    'python.analysis.autoSearchPaths': true,
  };
  await vscode.workspace.fs.writeFile(
    vscode.Uri.joinPath(vscodeDir, 'settings.json'),
    encoder.encode(JSON.stringify(settings, null, 2) + '\n')
  );

  // extensions.json — recommend the Python extension
  const extensions = {
    recommendations: ['ms-python.python'],
  };
  await vscode.workspace.fs.writeFile(
    vscode.Uri.joinPath(vscodeDir, 'extensions.json'),
    encoder.encode(JSON.stringify(extensions, null, 2) + '\n')
  );
}

export function deactivate() {}
