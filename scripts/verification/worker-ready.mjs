// Preloaded with --import ahead of a worker script by worker-start.mjs. It
// writes one line to file descriptor 3 when the worker registers its first
// SIGTERM listener. Generated workers register it in their module body, so
// the line means their whole module graph has loaded. It changes nothing in
// the worker: it only listens to the process's own newListener event.
import { writeSync } from 'node:fs';

process.on('newListener', function reportReadiness(event) {
  if (event !== 'SIGTERM') return;
  process.removeListener('newListener', reportReadiness);
  try {
    writeSync(3, 'ready\n');
  } catch {
    // Started without the reporting pipe; nobody is waiting for the line.
  }
});
