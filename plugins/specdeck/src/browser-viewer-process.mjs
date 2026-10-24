import {ReportLibrary} from './report-library.mjs';
import {startBrowserViewer} from './browser-viewer-server.mjs';
import {errorDetails} from './errors.mjs';

try {
  const running = await startBrowserViewer(new ReportLibrary(process.argv[2]));
  process.send?.({url:running.url});
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => running.close());
} catch (error) {
  process.send?.(errorDetails(error));
  process.exitCode = 1;
}
