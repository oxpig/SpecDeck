import {fork} from 'node:child_process';

// One lazy viewer per MCP connection, shared across its links. The process owns
// no report copies and survives the requesting chat until its pages disconnect.
export function createBrowserViewer(libraryRoot) {
  let pending, child;
  return {
    open() {
      if (pending) return pending;
      const launched = fork(new URL('./browser-viewer-process.mjs', import.meta.url), [libraryRoot], {
        detached:true, windowsHide:true, stdio:['ignore','ignore','ignore','ipc'],
      });
      child = launched;
      pending = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          launched.kill(); reject(new Error('Browser viewer startup timed out; retry the link request.'));
        }, 30_000);
        const fail = error => {clearTimeout(timer); reject(error);};
        launched.once('error', fail);
        launched.once('exit', () => {
          fail(new Error('Browser viewer closed; request a new link.'));
          if (child === launched) {pending = undefined; child = undefined;}
        });
        launched.once('message', result => {
          clearTimeout(timer);
          if (result.error) {launched.kill(); reject(Object.assign(new Error(result.error), result));}
          else {launched.disconnect(); launched.unref(); resolve(result.url);}
        });
      }).catch(error => {
        if (child === launched) {pending = undefined; child = undefined;}
        throw error;
      });
      return pending;
    },
    close() {child?.kill(); child = undefined; pending = undefined;},
  };
}
