import {stat} from 'node:fs/promises';

import {type ExtensionAPI, type SessionInfo, SessionManager} from '@earendil-works/pi-coding-agent';

export interface Session {
  path: string;
  cwd: string;
  title: string;
  modified: number;
}

// Pi returns newest first. Keep that order for both folders and their sessions,
// without retaining the searchable transcript of every session
const groups = (entries: readonly SessionInfo[]): Map<string, Session[]> => {
  const sessions = entries.map(({path, cwd, name, firstMessage, modified}) => ({
    path,
    cwd,
    title: name || firstMessage,
    modified: modified.getTime(),
  }));

  return Map.groupBy(sessions, session => session.cwd);
};

export const discover = async (
  manager: SessionManager,
  signal: AbortSignal,
  update: (folders: Map<string, Session[]>) => void,
): Promise<void> => {
  const entries = await SessionManager.listAll(
    manager.getCustomSessionDir(),
    (loaded, total, partial) => {
      if (partial && loaded < total && !signal.aborted) {
        update(groups(partial));
      }
    },
    signal,
  );

  if (!signal.aborted) {
    update(groups(entries));
  }
};

// only command contexts can switch sessions. Register on selection, after autocomplete
// is built, and pass the selected path by closure, never as user input
export const resumer = (pi: ExtensionAPI): ((path: string) => void) => {
  let pending = false;

  return path => {
    if (pending) {
      return;
    }

    pending = true;
    const name = 'pi-ui-sidebar-resume';

    pi.registerCommand(name, {
      async handler(_, ctx) {
        if (!pending) {
          return;
        }

        try {
          const file = await stat(path, {throwIfNoEntry: false});

          if (!file?.isFile()) {
            ctx.ui.notify('ui-sidebar: Session no longer exists.', 'warning');
            return;
          }

          await ctx.switchSession(path);
        } finally {
          pending = false;
        }
      },
    });

    pi.sendUserMessage(`/${name}`, {expandPromptTemplates: true});
  };
};
