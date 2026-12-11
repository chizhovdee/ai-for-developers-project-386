import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { expect, onTestFinished, test } from 'vitest';
import { getHealth } from '../packages/api-client/src/generated';

const projectRoot = path.resolve(import.meta.dirname, '..');

function waitForServer(child: ChildProcessWithoutNullStreams): Promise<string> {
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => {
    output = (output + chunk.toString()).slice(-16_384);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    output = (output + chunk.toString()).slice(-16_384);
  });

  const lines = createInterface({ input: child.stdout });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Server did not start within 10 seconds:\n${output}`));
    }, 10_000);

    function cleanup() {
      clearTimeout(timer);
      child.off('error', onError);
      child.off('exit', onExit);
      lines.close();
    }

    function onError(error: Error) {
      cleanup();
      reject(error);
    }

    function onExit(code: number | null, signal: NodeJS.Signals | null) {
      cleanup();
      reject(new Error(`Server exited before readiness (${signal ?? code}):\n${output}`));
    }

    child.once('error', onError);
    child.once('exit', onExit);
    lines.on('line', (line) => {
      const address = line.match(/"msg":"Server listening at (http:\/\/127\.0\.0\.1:\d+)"/)?.[1];

      if (address) {
        cleanup();
        resolve(address);
      }
    });
  });
}

async function stopServer(child: ChildProcessWithoutNullStreams) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const forceTimer = setTimeout(() => child.kill('SIGKILL'), 3_000);
    const timeout = setTimeout(() => {
      child.off('exit', onExit);
      reject(new Error('Server did not exit after SIGKILL'));
    }, 6_000);

    function onExit() {
      clearTimeout(forceTimer);
      clearTimeout(timeout);
      resolve();
    }

    child.once('exit', onExit);
    child.kill('SIGTERM');
  });
}

test('production monolith starts and serves the API and frontend', async () => {
  const child = spawn(process.execPath, ['apps/backend/dist/server.js'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: '0',
    },
    stdio: 'pipe',
  });
  child.stdin.end();
  onTestFinished(() => stopServer(child));

  const address = await waitForServer(child);
  const health = await getHealth({
    baseUrl: address,
    throwOnError: true,
    signal: AbortSignal.timeout(3_000),
  });

  expect(health.response.status).toBe(200);
  expect(health.data).toEqual({ status: 'ok' });

  const page = await fetch(address, { signal: AbortSignal.timeout(3_000) });
  expect(page.status).toBe(200);
  expect(page.headers.get('content-type')).toContain('text/html');
  const html = await page.text();
  expect(html).toContain('<div id="root"></div>');
  expect(html).toContain('<title>Запись на звонок</title>');

  const assets = [html.match(/src="([^"]+\.js)"/)?.[1], html.match(/href="([^"]+\.css)"/)?.[1]];

  for (const asset of assets) {
    if (!asset) {
      throw new Error('Production HTML is missing a JavaScript or CSS asset');
    }

    const response = await fetch(new URL(asset, address), {
      signal: AbortSignal.timeout(3_000),
    });
    expect(response.status).toBe(200);
    expect((await response.text()).length).toBeGreaterThan(0);
  }

  const bookingPage = await fetch(new URL('/book', address), {
    signal: AbortSignal.timeout(3_000),
  });
  expect(bookingPage.status).toBe(200);
  expect(bookingPage.headers.get('content-type')).toContain('text/html');
  expect(await bookingPage.text()).toBe(html);
});
