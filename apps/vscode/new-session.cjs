'use strict';

function registerNewSession(vscode, context, agents, create, open) {
  let busy = false;
  let disposed = false;
  let controller;
  const command = vscode.commands.registerCommand('gorynychUi.newSession', async () => {
    if (busy) {
      void vscode.window.showWarningMessage('A new session is already being created.');
      return;
    }
    busy = true;
    try {
      if (!vscode.workspace.isTrusted) {
        await vscode.window.showWarningMessage('Trust this workspace before creating a session.');
        return;
      }
      const available = await agents();
      if (disposed) return;
      if (!available.length) {
        await vscode.window.showWarningMessage('No agents are available.');
        return;
      }
      const agent = await vscode.window.showQuickPick(available, { placeHolder: 'Select an agent' });
      if (!agent || disposed) return;
      const folders = (vscode.workspace.workspaceFolders || [])
        .filter((folder) => folder.uri.scheme === 'file')
        .map((folder) => ({ label: folder.name, description: folder.uri.fsPath, uri: folder.uri }));
      const browse = { label: 'Browse for a folder…', browse: true };
      const choice = await vscode.window.showQuickPick([...folders, browse], {
        placeHolder: 'Select a working directory',
      });
      if (!choice || disposed) return;
      const uri = choice.browse
        ? (
            await vscode.window.showOpenDialog({
              canSelectFiles: false,
              canSelectFolders: true,
              canSelectMany: false,
              openLabel: 'Select folder',
            })
          )?.[0]
        : choice.uri;
      if (!uri || disposed) return;
      if (uri.scheme !== 'file' || !uri.fsPath) {
        await vscode.window.showErrorMessage('Select a local folder to create a session.');
        return;
      }
      const cwd = uri.fsPath;
      const confirmed = await vscode.window.showInformationMessage(
        `Create a session with ${agent} in ${cwd}?`,
        { modal: true },
        'Create Session',
      );
      if (confirmed !== 'Create Session' || disposed) return;
      if (!vscode.workspace.isTrusted) {
        await vscode.window.showWarningMessage('Trust this workspace before creating a session.');
        return;
      }
      controller = new AbortController();
      const result = await create(agent, cwd, controller.signal);
      if (!disposed)
        await open({
          agent,
          session: { sessionId: result.sessionId, cwd },
          configOptions: result.configOptions,
        });
    } catch (error) {
      if (!disposed)
        await vscode.window.showErrorMessage(
          `Failed to create or open session: ${error instanceof Error ? error.message : String(error)}`,
        );
    } finally {
      controller = undefined;
      busy = false;
    }
  });
  const disposable = {
    dispose() {
      disposed = true;
      controller?.abort();
      command.dispose();
    },
  };
  context.subscriptions.push(disposable);
  return disposable;
}

module.exports = { registerNewSession };
