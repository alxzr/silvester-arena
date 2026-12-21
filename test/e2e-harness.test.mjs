import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { startServer } from '../e2e/harness.mjs';

test('startServer weicht auf einen anderen Port aus, wenn der erste belegt ist', async () => {
  const blocker = createServer().listen(0, '0.0.0.0');
  try {
    await once(blocker, 'listening');
    const { port } = blocker.address();
    const server = await startServer({ initialPort: port });
    try {
      assert.notEqual(new URL(server.base).port, String(port));
      assert.equal((await fetch(`${server.base}/tv/`)).status, 200);
    } finally {
      server.stop();
    }
  } finally {
    blocker.close();
  }
});
