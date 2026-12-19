import {spawn} from 'node:child_process';
import {lstat, readFile} from 'node:fs/promises';
import path from 'node:path';

import {getAgentDir, type ExtensionContext} from '@earendil-works/pi-coding-agent';

const defaultCommand = 'code --diff {original} {current}';

interface Command {
  program: string;
  args: string[];
}

// split the trusted template before substituting file paths
const parseCommand = (value: unknown): Command | undefined => {
  if (typeof value !== 'string' || value.includes('\0')) {
    return;
  }

  const token = /(?:"([^"]*)"|'([^']*)'|([^\s"']+))(?:\s+|$)/gy;
  const command = value.trim();
  const parts: string[] = [];

  while (token.lastIndex < command.length) {
    const match = token.exec(command);

    if (!match) {
      return;
    }

    parts.push(match[1] ?? match[2] ?? match[3] ?? '');
  }

  const [program, ...args] = parts;

  if (!program || !args.includes('{original}') || !args.includes('{current}')) {
    return;
  }

  return {program, args};
};

const readCommand = async (): Promise<Command | undefined> => {
  try {
    const raw = await readFile(path.join(getAgentDir(), 'ext-config.json'), 'utf8');
    const value = JSON.parse(raw)['ui-sidebar']?.diffCommand;

    return parseCommand(value === undefined ? defaultCommand : value);
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT'
      ? parseCommand(defaultCommand)
      : undefined;
  }
};

export const openDiff = async (
  ctx: ExtensionContext,
  original: string,
  current: string,
): Promise<void> => {
  const command = await readCommand();

  if (!command) {
    ctx.ui.notify(
      'ui-sidebar: Check ui-sidebar.diffCommand in ext-config.json. Expected a command with {original} and {current}.',
      'warning',
    );

    return;
  }

  const {program, args} = command;

  const argv = args.map(arg => {
    if (arg === '{original}') {
      return original;
    }

    return arg === '{current}' ? current : arg;
  });

  const failed = (): void =>
    ctx.ui.notify(
      `ui-sidebar: Cannot open diff with ${program}. Check PATH and ui-sidebar.diffCommand.`,
      'error',
    );

  try {
    const stat = await lstat(current);

    if (!stat.isFile()) {
      throw new Error('Not a file');
    }
  } catch {
    ctx.ui.notify('ui-sidebar: The current file is no longer available.', 'warning');
    return;
  }

  try {
    const child = spawn(program, argv, {stdio: 'ignore', detached: true, windowsHide: true});
    child.once('error', failed);

    child.once('exit', code => {
      if (code) {
        failed();
      }
    });

    child.unref();
  } catch {
    failed();
  }
};
