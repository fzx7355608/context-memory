import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { JsonStore } from './store.js';
import { AppError, fetchMaimemoWords } from './maimemo.js';
import {
  generateContext,
  generatePractice,
  gradePracticeAnswer,
  parseManualWords,
  selectWords,
  STYLE_LABELS,
  TOPIC_LABELS,
  translateSelection,
} from './generator.js';

const PREVIEW_CACHE_MS = 10 * 60 * 1000;
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const publicDir = join(root, 'public');
const store = new JsonStore(join(root, 'data', 'store.json'));
const port = Number.parseInt(process.env.PORT ?? '8787', 10);
let previewCache = null;

const server = createServer(async (req, res) => {
  try {
    setSecurityHeaders(res);
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    await serveStatic(url.pathname, res);
  } catch (error) {
    sendError(res, error);
  }
});

server.listen(port, () => {
  console.log(`墨墨考研语境记忆工具已启动：http://localhost:${port}`);
});

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/config') {
    sendJson(res, { config: await store.getPublicConfig(), styles: STYLE_LABELS, topics: TOPIC_LABELS });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/config') {
    const body = await readBody(req);
    previewCache = null;
    sendJson(res, { config: await store.updateConfig(body) });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/maimemo/preview') {
    const force = url.searchParams.get('force') === '1';
    const { config } = await store.read();
    const preview = await getPreviewData(config, force);
    sendJson(res, preview);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/generate') {
    const body = await readBody(req);
    const { config } = await store.read();
    const { data, words, source } = await getWordData(config, body.manualWords);
    const style = body.style || 'reading';
    const topic = body.topic || 'social';
    const topicText = body.topicText || '';
    const generated = await generateContext({ config, words, style, topic, topicText });
    const entry = await store.addHistory({
      id: randomUUID(),
      type: 'context',
      createdAt: new Date().toISOString(),
      style,
      topic,
      topicText,
      words,
      generated,
      progress: data.progress ?? null,
      source,
    });
    sendJson(res, { entry });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/practice/generate') {
    const body = await readBody(req);
    const { config } = await store.read();
    const { data, words, source } = await getWordData(config, body.manualWords);
    const topic = body.topic || 'social';
    const topicText = body.topicText || '';
    const answerMode = body.answerMode || 'partial';
    const difficulty = body.difficulty || 'postgraduate';
    const practice = await generatePractice({ config, words, topic, topicText, answerMode, difficulty });
    if (practice.challenges.length === 0) throw new AppError('AI 没有生成有效闯关题，请再试一次。', 502);
    const entry = await store.addHistory({
      id: randomUUID(),
      type: 'practice',
      createdAt: new Date().toISOString(),
      topic,
      topicText,
      answerMode,
      difficulty,
      words,
      practice,
      grades: {},
      progress: data.progress ?? null,
      source,
    });
    sendJson(res, { entry });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/practice/grade') {
    const body = await readBody(req);
    const { config } = await store.read();
    const grade = await gradePracticeAnswer({ config, challenge: body.challenge, answer: body.answer });
    sendJson(res, { grade });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/translate') {
    const body = await readBody(req);
    const { config } = await store.read();
    const result = await translateSelection({ config, text: body.text });
    sendJson(res, { result });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/history') {
    sendJson(res, { history: await store.listHistory() });
    return;
  }
  throw new AppError('没有这个接口。', 404);
}

async function getPreviewData(config, force = false) {
  const key = [
    config.maimemoToken ? config.maimemoToken.slice(-10) : '',
    config.dailyWordCount,
    config.todayRatio,
  ].join(':');
  const now = Date.now();
  if (!force && previewCache && previewCache.key === key && now - previewCache.fetchedAt < PREVIEW_CACHE_MS) {
    return {
      ...previewCache.payload,
      cached: true,
      fetchedAt: new Date(previewCache.fetchedAt).toISOString(),
      expiresAt: new Date(previewCache.fetchedAt + PREVIEW_CACHE_MS).toISOString(),
    };
  }

  const data = await fetchMaimemoWords(config);
  const payload = { ...data, selected: selectWords(data, config) };
  previewCache = { key, fetchedAt: now, payload };
  return {
    ...payload,
    cached: false,
    fetchedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PREVIEW_CACHE_MS).toISOString(),
  };
}

async function getWordData(config, manualWords) {
  const manual = parseManualWords(manualWords);
  if (manual.length > 0) {
    const data = { today: [], history: [], manual };
    return { data, words: selectWords(data, config), source: 'manual' };
  }
  const data = await getPreviewData(config, false);
  return { data, words: data.selected, source: 'maimemo' };
}

async function serveStatic(pathname, res) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const filePath = resolve(publicDir, `.${decodeURIComponent(safePath)}`);
  if (!filePath.startsWith(publicDir)) throw new AppError('不能访问这个文件。', 403);
  try {
    const content = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': contentType(filePath) });
    res.end(content);
  } catch (error) {
    if (error.code === 'ENOENT') throw new AppError('页面不存在。', 404);
    throw error;
  }
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new AppError('请求内容不是有效 JSON。', 400);
  }
}

function setSecurityHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'");
}

function sendJson(res, payload, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function sendError(res, error) {
  const status = error.status || 500;
  sendJson(res, { error: error.message || '服务出错了。' }, status);
}

function contentType(filePath) {
  const ext = extname(filePath);
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.js') return 'text/javascript; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  return 'text/html; charset=utf-8';
}
