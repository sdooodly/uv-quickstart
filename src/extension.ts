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
        await createBoilerplateFiles(projectUri, projectDir);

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
  const initCmd = pythonVersion
    ? `uv init --python ${pythonVersion}`
    : 'uv init';
  await execAsync(initCmd, projectDir);

  const venvCmd = pythonVersion
    ? `uv venv --python ${pythonVersion}`
    : 'uv venv';
  await execAsync(venvCmd, projectDir);
}

async function createBoilerplateFiles(projectUri: vscode.Uri, projectDir: string): Promise<void> {
  const encoder = new TextEncoder();

  // src/main.py
  const srcUri = vscode.Uri.joinPath(projectUri, 'src');
  await vscode.workspace.fs.createDirectory(srcUri);

  const mainPyContent = [
    'def main():',
    '    print("Hello, wne world! :3")',
    '',
    '',
    'if __name__ == "__main__":',
    '    main()',
    '',
  ].join('\n');
  await vscode.workspace.fs.writeFile(
    vscode.Uri.joinPath(srcUri, 'main.py'),
    encoder.encode(mainPyContent)
  );

  // .gitignore — don't include .python-version since uv needs it
  const gitignoreContent = ['.venv/', '__pycache__/', ''].join('\n');
  await vscode.workspace.fs.writeFile(
    vscode.Uri.joinPath(projectUri, '.gitignore'),
    encoder.encode(gitignoreContent)
  );

  // .vscode/settings.json — use absolute path to the venv python
  const vscodeDir = vscode.Uri.joinPath(projectUri, '.vscode');
  await vscode.workspace.fs.createDirectory(vscodeDir);

  const isWindows = process.platform === 'win32';
  const absoluteInterpreterPath = isWindows
    ? path.join(projectDir, '.venv', 'Scripts', 'python.exe')
    : path.join(projectDir, '.venv', 'bin', 'python');

  const settings = {
    'python.defaultInterpreterPath': absoluteInterpreterPath,
    'python.terminal.activateEnvironment': true,
  };
  const settingsContent = JSON.stringify(settings, null, 2) + '\n';
  await vscode.workspace.fs.writeFile(
    vscode.Uri.joinPath(vscodeDir, 'settings.json'),
    encoder.encode(settingsContent)
  );
}

export function deactivate() {}
