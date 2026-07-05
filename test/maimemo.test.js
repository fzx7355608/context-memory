import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchMaimemoWords } from '../src/maimemo.js';

test('fetchMaimemoWords combines progress, today items and records', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (url.includes('get_study_progress')) return jsonResponse({ data: { progress: { finished: 1, total: 2, study_time: 120 } }, success: true, errors: [] });
    if (url.includes('get_today_items')) return jsonResponse({ data: { today_items: [{ voc_spelling: 'apple', is_new: true, is_finished: false, first_response: 'VAGUE' }] }, success: true, errors: [] });
    return jsonResponse({ data: { records: [{ voc_spelling: 'banana', last_response: 'FORGET', study_count: 1 }], count: 1 }, success: true, errors: [] });
  };

  const result = await fetchMaimemoWords({ maimemoToken: 'token' }, fakeFetch);
  assert.equal(calls.length, 3);
  assert.equal(result.progress.finished, 1);
  assert.equal(result.today[0].spelling, 'apple');
  assert.equal(result.history[0].spelling, 'banana');
});

test('fetchMaimemoWords maps unauthorized token', async () => {
  const fakeFetch = async () => jsonResponse({ success: false, errors: [] }, 401);
  await assert.rejects(
    () => fetchMaimemoWords({ maimemoToken: 'bad' }, fakeFetch),
    /Token 无效/,
  );
});

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}
