import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { JsonStore } from '../src/store.js';

test('public config never exposes secrets', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maimemo-context-'));
  try {
    const store = new JsonStore(join(dir, 'store.json'));
    await store.updateConfig({
      maimemoToken: 'memo-secret',
      deepseekApiKey: 'deepseek-secret',
      deepseekBaseUrl: 'https://api.deepseek.com',
    });

    const publicConfig = await store.getPublicConfig();
    assert.equal(publicConfig.maimemoToken, undefined);
    assert.equal(publicConfig.deepseekApiKey, undefined);
    assert.equal(publicConfig.maimemoTokenSet, true);
    assert.equal(publicConfig.deepseekApiKeySet, true);

    await store.updateConfig({ maimemoToken: '', deepseekApiKey: '' });
    const raw = await store.read();
    assert.equal(raw.config.maimemoToken, 'memo-secret');
    assert.equal(raw.config.deepseekApiKey, 'deepseek-secret');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
