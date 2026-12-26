import type { ChatMessageDto } from '@krikbuzz/shared';
import { describe, expect, it } from 'vitest';
import { authApp, bearer, post, sharedAuthDatabase, signupFan } from '../auth/helpers.js';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import { REAL_TIME_TEST_TIMEOUT_MS } from '../timeouts.js';
import { failingProvider, fakeProvider, stalledProvider, testAi } from './fakes.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);
const URL = '/api/matches/demo/chat';
type Providers = Parameters<typeof testAi>[0];

describeDb('chat', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();

  async function setup(providers: Providers = [fakeProvider(() => '{"verdict":"allow"}')]) {
    const sent: ChatMessageDto[] = [];
    const t = await authApp(db(), { ai: testAi(providers).ai, onChat: (_m, msg) => sent.push(msg), moderationTiming: { perProviderMs: 150, totalMs: 300 } });
    const fan = await signupFan(t.app, `chat${Math.random().toString(36).slice(2, 8)}`);
    const say = (text: unknown, token: string | null = fan.token) => post(t.app, URL, { text }, token ? bearer(token) : {});
    const stored = async () => (await t.db.pool.query<{ text: string }>('SELECT text FROM chat ORDER BY id')).rows.map((r) => r.text);
    return { ...t, fan, say, sent, stored };
  }

  it('a checked message is stored, sent to the sockets and returned: 201', async () => {
    const s = await setup();
    const res = await s.say('  Great over from Hegde  ');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ message: { id: expect.any(Number), userId: s.fan.user.id, name: expect.any(String), text: 'Great over from Hegde', createdAt: expect.any(String) } });
    expect(s.sent).toEqual([res.json().message]);
    expect(await s.stored()).toContain('Great over from Hegde');
    await s.close();
  });

  it('needs a fan token: 401', async () => {
    const s = await setup();
    expect((await s.say('hello', null)).statusCode).toBe(401);
    await s.close();
  });

  it.each([
    ['English', 'you fucking idiot'],
    ['Hindi in English letters', 'chutiya umpire'],
    ['Tamil in English letters', 'dei punda'],
    ['mixed', 'bhenchod, what a shit shot'],
  ])('abuse (%s) is 422, never stored and never sent', async (_kind, text) => {
    const s = await setup();
    const res = await s.say(text);
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('MESSAGE_BLOCKED');
    expect(await s.stored()).not.toContain(text);
    expect(s.sent).toEqual([]);
    await s.close();
  });

  it('the model blocks what the list misses: 422', async () => {
    const s = await setup([fakeProvider(() => '{"verdict":"block"}')]);
    expect((await s.say('subtle nasty message')).statusCode).toBe(422);
    expect(s.sent).toEqual([]);
    await s.close();
  });

  it('5 per 10 s: the 6th is 429, and blocked attempts count too', async () => {
    const s = await setup();
    const codes = [];
    for (const text of ['one', 'two', 'fuck', 'fuck', 'five', 'six']) codes.push((await s.say(text)).statusCode);
    expect(codes).toEqual([201, 201, 422, 422, 201, 429]);
    await s.close();
  });

  it('provider outage: presets and emoji pass, other text is 503 and not stored or sent', async () => {
    const s = await setup([stalledProvider(), failingProvider()]);
    const started = Date.now();
    const res = await s.say('nice batting');
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('MODERATION_UNAVAILABLE');
    expect(Date.now() - started).toBeLessThan(2000);
    expect((await s.say('What a shot!')).statusCode).toBe(201);
    expect((await s.say('🔥👏')).statusCode).toBe(201);
    expect(s.sent.map((m) => m.text)).toEqual(['What a shot!', '🔥👏']);
    expect(await s.stored()).not.toContain('nice batting');
    await s.close();
  });

  it('AI down: abusive chat is never posted, whether the word list catches it (422) or not (503)', async () => {
    const s = await setup([stalledProvider(), failingProvider()]);
    expect((await s.say('you fucking idiot')).statusCode).toBe(422); // the list needs no AI
    expect((await s.say('you are a worthless loser, go away')).statusCode).toBe(503); // unchecked: refused
    expect(s.sent).toEqual([]);
    expect(await s.stored()).toEqual([]);
    await s.close();
  });

  it('with no AI configured, the same rule holds', async () => {
    const s = await setup([]);
    expect((await s.say('nice batting')).statusCode).toBe(503);
    expect((await s.say('Howzat!')).statusCode).toBe(201);
    await s.close();
  });

  it('rejects an empty or too long message: 400', async () => {
    const s = await setup();
    expect((await s.say('   ')).statusCode).toBe(400);
    expect((await s.say('x'.repeat(281))).statusCode).toBe(400);
    await s.close();
  });

  it('history: the last 50, oldest first, public', async () => {
    const s = await setup();
    const fans = await Promise.all([1, 2, 3].map((n) => signupFan(s.app, `hist${n}${Date.now()}`)));
    for (let i = 0; i < 12; i++) await s.say(`m${i}`, fans[i % 3]!.token);
    const res = await s.app.inject({ method: 'GET', url: URL });
    expect(res.statusCode).toBe(200);
    const texts = res.json().messages.map((m: ChatMessageDto) => m.text);
    expect(texts.slice(-12)).toEqual(Array.from({ length: 12 }, (_, i) => `m${i}`));
    expect(texts.length).toBeLessThanOrEqual(50);
    expect((await s.app.inject({ method: 'GET', url: '/api/matches/nope/chat' })).statusCode).toBe(404);
    await s.close();
  });
});
