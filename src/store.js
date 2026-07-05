import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const DEFAULT_CONFIG = {
  maimemoToken: '',
  deepseekApiKey: '',
  deepseekBaseUrl: 'https://api.deepseek.com',
  deepseekModel: 'deepseek-chat',
  dailyWordCount: 20,
  todayRatio: 50,
};

const SECRET_FIELDS = new Set(['maimemoToken', 'deepseekApiKey']);

const DEFAULT_STORE = {
  config: DEFAULT_CONFIG,
  history: [],
};

export class JsonStore {
  constructor(filePath) {
    this.filePath = filePath;
  }

  async read() {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        config: { ...DEFAULT_CONFIG, ...(parsed.config ?? {}) },
        history: Array.isArray(parsed.history) ? parsed.history : [],
      };
    } catch (error) {
      if (error.code === 'ENOENT') return structuredClone(DEFAULT_STORE);
      throw error;
    }
  }

  async write(store) {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
  }

  async getPublicConfig() {
    const store = await this.read();
    return maskConfig(store.config);
  }

  async updateConfig(patch) {
    const store = await this.read();
    const merged = { ...store.config };
    for (const [key, value] of Object.entries(patch)) {
      if (SECRET_FIELDS.has(key) && String(value ?? '').trim() === '') continue;
      merged[key] = value;
    }
    store.config = normalizeConfig(merged);
    await this.write(store);
    return maskConfig(store.config);
  }

  async addHistory(entry) {
    const store = await this.read();
    store.history = [entry, ...store.history].slice(0, 100);
    await this.write(store);
    return entry;
  }

  async listHistory() {
    const store = await this.read();
    return store.history;
  }
}

export function normalizeConfig(config) {
  return {
    maimemoToken: String(config.maimemoToken ?? '').trim(),
    deepseekApiKey: String(config.deepseekApiKey ?? '').trim(),
    deepseekBaseUrl: String(config.deepseekBaseUrl ?? 'https://api.deepseek.com').trim().replace(/\/+$/, ''),
    deepseekModel: String(config.deepseekModel ?? 'deepseek-chat').trim() || 'deepseek-chat',
    dailyWordCount: clampInt(config.dailyWordCount, 4, 80, 20),
    todayRatio: clampInt(config.todayRatio, 0, 100, 50),
  };
}

export function maskConfig(config) {
  return {
    deepseekBaseUrl: config.deepseekBaseUrl,
    deepseekModel: config.deepseekModel,
    dailyWordCount: config.dailyWordCount,
    todayRatio: config.todayRatio,
    maimemoTokenSet: Boolean(config.maimemoToken),
    deepseekApiKeySet: Boolean(config.deepseekApiKey),
  };
}

function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}
