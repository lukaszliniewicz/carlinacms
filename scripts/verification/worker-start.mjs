import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const WORKER_SCRIPT_NAME = /:(?:worker|scheduler)$/u;
const WORKER_SCRIPT_COMMAND = /^tsx (scripts\/[a-z0-9-]+\.ts)$/u;

/** The worker and scheduler scripts a generated site declares. */
export async function siteWorkerScripts(siteDirectory) {
  const { scripts = {} } = JSON.parse(
    await readFile(path.join(siteDirectory, 'package.json'), 'utf8')
  );
  return Object.entries(scripts)
    .filter(([name]) => WORKER_SCRIPT_NAME.test(name))
    .map(([name, command]) => {
      const match = WORKER_SCRIPT_COMMAND.exec(command);
      if (!match) {
        throw new Error(
          `Worker script ${name} must run "tsx scripts/<name>.ts"; found "${command}".`
        );
      }
      return match[1];
    })
    .sort();
}

// Unreferenced, so a timer that lost its race never keeps the verifier alive;
// while a worker runs, its child process handle keeps the loop going.
const pause = (milliseconds) =>
  new Promise((resolve) => {
    setTimeout(() => resolve(undefined), milliseconds).unref();
  });

const readinessPreload = new URL('./worker-ready.mjs', import.meta.url).href;

/**
 * Starts every worker script the way a production unit does, `node --import
 * tsx scripts/<name>.ts`, and checks that its module graph loads in plain
 * Node, that it accepts its configuration and that it shuts down cleanly.
 * Unit tests alias SvelteKit's virtual modules, so this is the check that
 * catches a worker importing one. A preload reports when the worker registers
 * its SIGTERM listener, which generated workers do once their graph has
 * loaded; only then does the check let it run and stop it. A worker that
 * finishes by itself must exit with 0.
 */
export async function verifyWorkerStarts({
  siteDirectory,
  environment,
  redact = (text) => text,
  loadMilliseconds = 120_000,
  settleMilliseconds = 5_000
}) {
  const scripts = await siteWorkerScripts(siteDirectory);
  if (scripts.length === 0) {
    throw new Error('The generated site declares no worker scripts.');
  }
  for (const script of scripts) {
    const child = spawn(
      process.execPath,
      ['--import', readinessPreload, '--import', 'tsx', script],
      {
        cwd: siteDirectory,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          CI: 'true',
          NODE_ENV: 'production',
          ...environment
        }
      }
    );
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    const exited = new Promise((resolve) => {
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    const ready = new Promise((resolve) => {
      let reported = '';
      child.stdio[3].on('data', (chunk) => {
        reported += chunk;
        if (reported.includes('ready\n')) resolve('ready');
      });
    });
    const loaded = await Promise.race([exited, ready, pause(loadMilliseconds)]);
    if (loaded === undefined) {
      child.kill('SIGKILL');
      await exited;
      throw new Error(
        `Worker ${script} did not finish loading within ${loadMilliseconds / 1000} seconds.\n${redact(output)}`
      );
    }
    let result =
      loaded === 'ready'
        ? await Promise.race([exited, pause(settleMilliseconds)])
        : loaded;
    const early = result !== undefined;
    if (!early) {
      child.kill('SIGTERM');
      result = await Promise.race([exited, pause(15_000)]);
      if (!result) {
        child.kill('SIGKILL');
        await exited;
        throw new Error(
          `Worker ${script} did not stop within 15 seconds of SIGTERM.\n${redact(output)}`
        );
      }
    }
    if (result.code !== 0) {
      throw new Error(
        `Worker ${script} ${early ? 'exited by itself' : 'stopped after SIGTERM'} with ${
          result.signal ? `signal ${result.signal}` : `exit code ${result.code}`
        }.\n${redact(output)}`
      );
    }
    console.log(
      `Worker ${script} ${early ? 'finished by itself' : 'started and stopped cleanly'}.`
    );
  }
  return scripts;
}
