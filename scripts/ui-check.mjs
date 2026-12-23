import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';

const cliArgs = process.argv.slice(2);
const noShots = cliArgs.includes('--no-shots');
const urlArg = cliArgs.find((arg) => arg !== '--no-shots');
const rawBase = urlArg ?? process.env.UI_URL ?? process.env.UI_CHECK_URL ?? 'http://localhost:5180/';
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
const outDir = 'ui-check/shots';
const audioDir = 'ui-check/audio';
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(audioDir, { recursive: true });

function convexUrl() {
  const env = fs.readFileSync('.env.local', 'utf8');
  const match = env.match(/^VITE_CONVEX_URL=(.*)$/m);
  if (!match) throw new Error('VITE_CONVEX_URL is missing from .env.local');
  return match[1].trim();
}

const client = new ConvexHttpClient(convexUrl());
const evidence = [];
const failures = [];
const widths = [1440, 1024, 768, 390];

function pass(message) {
  evidence.push(`PASS ${message}`);
  console.log(`PASS ${message}`);
}

function fail(message) {
  failures.push(message);
  evidence.push(`FAIL ${message}`);
  console.error(`FAIL ${message}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
  pass(message);
}

async function waitBody(page, pattern, timeout, label) {
  const regex = pattern instanceof RegExp ? pattern : new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const started = Date.now();
  let text = '';
  while (Date.now() - started < timeout) {
    text = await page.locator('body').innerText().catch(() => '');
    if (regex.test(text)) return text;
    await page.waitForTimeout(500);
  }
  throw new Error(`Timed out waiting for ${label ?? regex}; page ended with: ${text.slice(-900)}`);
}

async function waitBackendStatus(demoKey, callId, statuses, timeout = 90000) {
  const wanted = Array.isArray(statuses) ? statuses : [statuses];
  const started = Date.now();
  let call = null;
  while (Date.now() - started < timeout) {
    call = await client.query(api.calls.get, { demoKey, callId });
    if (call && wanted.includes(call.status)) return call;
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  throw new Error(`Timed out waiting for backend status ${wanted.join('/')}; last status ${call?.status ?? 'none'}`);
}

async function openDemo(key) {
  await client.mutation(api.demos.open, { key });
  const rows = await client.query(api.calls.prescriptions, { demoKey: key });
  if (!rows?.length) throw new Error('Demo prescriptions did not load');
  return rows;
}

function writeRepeatingFakeMic(mp3Path, wavPath, repetitions = 12) {
  const splits = Array.from({ length: repetitions }, (_, index) => `[s${index}]`).join('');
  const zplits = Array.from({ length: repetitions }, (_, index) => `[z${index}]`).join('');
  const sequence = Array.from({ length: repetitions }, (_, index) => `[z${index}][s${index}]`).join('');
  const filter = `[0:a]aresample=48000,aformat=sample_fmts=s16:channel_layouts=mono,volume=2.0,asplit=${repetitions}${splits};` +
    `[1:a]aformat=sample_fmts=s16:channel_layouts=mono,asplit=${repetitions}${zplits};` +
    `${sequence}concat=n=${repetitions * 2}:v=0:a=1[out]`;
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-i', mp3Path,
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=4',
    '-filter_complex', filter,
    '-map', '[out]', '-c:a', 'pcm_s16le', '-y', wavPath,
  ]);
}

async function prepareDanaFakeMic() {
  const key = crypto.randomUUID();
  const rows = await openDemo(key);
  const dana = rows.find((row) => row.name === 'Dana Whitfield');
  const callId = await client.mutation(api.gate.startCall, {
    demoKey: key,
    prescriptionId: dana._id,
    opening: "agent_draft",
  });
  await waitBackendStatus(key, callId, 'clip_ready');
  await client.mutation(api.gate.clipFinished, { callId });
  await waitBackendStatus(key, callId, 'awaiting_reply', 10000);
  const sample = await client.action(api.audio.sampleReply, { callId, say: 'right' });
  const mp3Path = path.join(audioDir, 'dana-right-sample.mp3');
  const wavPath = path.join(audioDir, 'dana-right-48k-repeat.wav');
  fs.writeFileSync(mp3Path, Buffer.from(sample.audio));
  writeRepeatingFakeMic(mp3Path, wavPath);
  pass('fake microphone WAV generated from api.audio.sampleReply right audio');
  return wavPath;
}

function parseClock(text) {
  const match = text.match(/(\d+):(\d+)/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

async function visibleClipTime(page) {
  const text = await page.locator('.clip-time').first().innerText().catch(() => '0:00 / 0:00');
  return parseClock(text.split('/')[0] ?? '0:00');
}

async function assertMobileLayout(page, name) {
  const result = await page.evaluate(() => {
    const width = window.innerWidth;
    const visible = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && style.clipPath === 'none';
    };
    const doc = document.documentElement;
    const body = document.body;
    const overflow = Math.max(doc.scrollWidth, body?.scrollWidth ?? 0) - width;
    const buttons = [...document.querySelectorAll('button')].filter(visible);
    const shortButtons = buttons
      .filter((button) => button.getBoundingClientRect().height < 43.5)
      .map((button) => `${button.textContent?.trim() || button.getAttribute('aria-label') || 'button'}:${Math.round(button.getBoundingClientRect().height)}`);
    const leaves = [...document.querySelectorAll('body *')]
      .filter((element) => element instanceof HTMLElement)
      .filter((element) => element.children.length === 0 && (element.textContent ?? '').trim().length > 0)
      .filter(visible)
      .map((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return { element, rect: range.getBoundingClientRect(), text: (element.textContent ?? '').trim().slice(0, 60) };
      })
      .filter((item) => item.rect.width > 0 && item.rect.height > 0);
    const overlaps = [];
    for (let a = 0; a < leaves.length; a++) {
      for (let b = a + 1; b < leaves.length; b++) {
        const one = leaves[a];
        const two = leaves[b];
        if (one.element.contains(two.element) || two.element.contains(one.element)) continue;
        const scopeOf = (element) => element.closest('.panel, tr, button, dl, .attempt, .turn, .dashboard-call') ?? document.body;
        if (scopeOf(one.element) !== scopeOf(two.element)) continue;
        const x = Math.min(one.rect.right, two.rect.right) - Math.max(one.rect.left, two.rect.left);
        const y = Math.min(one.rect.bottom, two.rect.bottom) - Math.max(one.rect.top, two.rect.top);
        if (x > 2 && y > 2) overlaps.push(`${one.text} / ${two.text}`);
        if (overlaps.length >= 4) break;
      }
      if (overlaps.length >= 4) break;
    }
    const spills = [...document.querySelectorAll('.panel')].flatMap((panel) => {
      const edge = panel.getBoundingClientRect();
      return [...panel.querySelectorAll('*')]
        .filter(visible)
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.right > edge.right + 0.5 || rect.left < edge.left - 0.5;
        })
        .map((element) => (element.textContent ?? '').trim().slice(0, 40));
    });
    return { overflow, shortButtons, overlaps, spills: spills.slice(0, 4) };
  });
  const problems = [];
  if (result.overflow > 1) problems.push(`${result.overflow}px horizontal overflow`);
  if (result.shortButtons.length) problems.push(`buttons under 44px: ${result.shortButtons.join(', ')}`);
  if (result.overlaps.length) problems.push(`overlapping text: ${result.overlaps.join(' | ')}`);
  if (result.spills.length) problems.push(`content outside its panel: ${result.spills.join(' | ')}`);
  if (problems.length) {
    fail(`${name} at 390px has ${problems.join('; ')}`);
    return;
  }
  pass(`${name} is clean at 390px: no horizontal overflow, buttons at least 44px, nothing overlapping or outside its panel`);
}

async function shotState(page, name) {
  if (noShots) return;
  const freeze = name === 'call-attempt-blocked';
  if (freeze) await page.context().setOffline(true);
  try {
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
    for (const width of widths) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : width === 1024 ? 768 : 900 });
      await page.waitForTimeout(100);
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
      const file = path.join(outDir, `${name}-${width}.png`);
      await page.screenshot({ path: file, fullPage: false });
      console.log(`SHOT ${file}`);
      const fullFile = path.join(outDir, `${name}-${width}-full.png`);
      await page.screenshot({ path: fullFile, fullPage: true });
      console.log(`SHOT ${fullFile}`);
      if (width === 390) await assertMobileLayout(page, name);
    }
  } finally {
    if (freeze) await page.context().setOffline(false);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(250);
  }
}

async function chooseAndStart(page, name) {
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByRole('button', { name: 'Start call' }).click();
}

async function waitAwaiting(page) {
  await waitBody(page, /Listening for the caller's answer\./, 90000, 'awaiting reply status');
}

async function clickSample(page, kind) {
  const names = {
    right: 'Play a caller with the right strength',
    wrong: 'Play a caller with the wrong strength',
    yes: 'Play a caller who just says yes',
  };
  const button = page.getByRole('button', { name: names[kind] });
  await button.waitFor({ state: 'visible', timeout: 15000 });
  const started = Date.now();
  while (!(await button.isEnabled().catch(() => false))) {
    if (Date.now() - started > 15000) throw new Error(`${names[kind]} did not become enabled`);
    await page.waitForTimeout(250);
  }
  await button.click();
}

async function imogenFlow(page, dashboard) {
  await chooseAndStart(page, 'Imogen Hartley');
  await page.locator('.check-table').waitFor({ state: 'visible', timeout: 15000 });
  const beforeFirstResult = await page.evaluate(() => ({
    attempts: document.querySelectorAll('.attempt').length,
    results: [...document.querySelectorAll('.check-table td[data-label="Result"]')].map((cell) => cell.textContent.trim()),
  }));
  if (beforeFirstResult.attempts > 0) fail('the first clip finished before its waiting state could be checked');
  else if (beforeFirstResult.results.length !== 7 || beforeFirstResult.results.some((text) => text !== 'Checking')) {
    fail(`fields should read "Checking" before the first result: ${JSON.stringify(beforeFirstResult.results)}`);
  } else pass('fields read "Checking", not "Flagged", before the first clip is judged');
  await waitBody(page, /Attempt 1 blocked/, 60000, 'Imogen attempt 1 blocked');
  await waitBody(page, /Day and month swapped/, 10000, 'Imogen pickup date reason');
  pass('Imogen attempt 1 is visibly blocked on Pickup date');
  const blockedAttemptText = await page.locator('.attempt--blocked').first().evaluate((node) => node.textContent);
  if (!blockedAttemptText?.startsWith('Attempt 1 blocked Pickup date')) throw new Error(`Blocked attempt text is run together: ${JSON.stringify(blockedAttemptText?.slice(0, 160))}`);
  pass('blocked attempt heading and field text are separated');
  await shotState(page, 'call-attempt-blocked');
  await waitBody(page, /Attempt 2 passed/, 60000, 'Imogen attempt 2 passed');
  pass('Imogen attempt 2 passed');

  await page.locator('.clip-play-button').waitFor({ state: 'visible', timeout: 5000 });
  let firstClipTime = 0;
  const progressStarted = Date.now();
  while (firstClipTime === 0 && Date.now() - progressStarted < 6000) {
    firstClipTime = await visibleClipTime(page);
    if (firstClipTime === 0) await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1300);
  const secondClipTime = await visibleClipTime(page);
  if (!(firstClipTime > 0 && secondClipTime > firstClipTime)) {
    throw new Error(`Visible clip player time did not advance during clip_ready: ${firstClipTime}s then ${secondClipTime}s`);
  }
  pass('visible clip player time advances while the verified clip plays');

  const dashText = await waitBody(dashboard, /Imogen Hartley/, 15000, 'dashboard live call row');
  if (/Checking the audio|Playing the clip|Waiting for an answer/.test(dashText)) {
    pass('dashboard second tab updated live during the call');
    const size = dashboard.viewportSize();
    await dashboard.setViewportSize({ width: 390, height: 844 });
    await dashboard.waitForTimeout(300);
    await assertMobileLayout(dashboard, 'dashboard during a call');
    if (size) await dashboard.setViewportSize(size);
  } else {
    fail('dashboard row appeared but did not show a live in-progress status');
  }

  await waitAwaiting(page);
  pass('Imogen reached awaiting reply');
  const replayWhileListening = page.locator('.clip-play-button').first();
  if (!(await replayWhileListening.isDisabled().catch(() => false))) throw new Error('Clip card play button is not disabled while awaiting a reply');
  const disabledNote = await page.locator('.clip-disabled-note').first().innerText().catch(() => '');
  if (!/Available again after the call/.test(disabledNote)) throw new Error(`Missing clip replay integrity note: ${disabledNote}`);
  pass('clip card play is disabled while awaiting a reply');
  const callFixedText = await page.locator('.check-row--fixed td[data-label="Result"]').first().evaluate((node) => node.textContent).catch(() => '');
  if (callFixedText !== 'Fixed · Attempt 1: day and month swapped') throw new Error(`Call fixed result text is wrong: ${JSON.stringify(callFixedText)}`);
  pass('Call table reads exactly "Fixed · Attempt 1: day and month swapped"');
  await shotState(page, 'call-awaiting-reply');
  await clickSample(page, 'right');
  await waitBody(page, /Refill placed\./, 45000, 'Imogen refill placed');
  pass('Imogen sample right reply placed the refill');
  if (await page.locator('.clip-play-button').first().isDisabled().catch(() => true)) throw new Error('Clip card play button is still disabled after the call ended');
  pass('clip card play is available again after the call');
  await shotState(page, 'call-placed');
}

async function marcusFlow(page) {
  await page.getByRole('button', { name: 'Start another call' }).click();
  await chooseAndStart(page, 'Marcus Bell');
  await waitAwaiting(page);
  await clickSample(page, 'wrong');
  await waitBody(page, /Sorry, I need to be sure/, 45000, 'Marcus ask-again turn');
  pass('Marcus first wrong strength was not written and caused ask-again');
  await clickSample(page, 'wrong');
  await waitBody(page, /Handed to the pharmacy team\. Nothing was written\./, 45000, 'Marcus handed over');
  await waitBody(page, /The caller gave a different strength/, 10000, 'Marcus handoff reason');
  pass('Marcus wrong strength twice handed over without writing');
  await shotState(page, 'call-handed-over');
}

async function danaRealMicFlow(page) {
  await page.getByRole('button', { name: 'Start another call' }).click();
  await chooseAndStart(page, 'Dana Whitfield');
  await waitAwaiting(page);

  const transcriptStarted = Date.now();
  let transcript = '';
  while (Date.now() - transcriptStarted < 30000) {
    transcript = await page.locator('.live-transcript').innerText().catch(() => '');
    if (/112|microgram|levothyroxine|says/i.test(transcript)) break;
    if (/Refill placed\./.test(await page.locator('body').innerText().catch(() => ''))) break;
    await page.waitForTimeout(500);
  }
  if (!/112|microgram|levothyroxine|says/i.test(transcript)) {
    throw new Error(`No live transcript appeared from the real microphone path; transcript box: ${transcript}`);
  }
  pass(`live transcript appeared from the microphone path: ${transcript.trim().split('\n').pop()}`);

  try {
    await waitBody(page, /Refill placed\./, 18000, 'Dana automatic microphone refill');
  } catch (error) {
    const finish = page.getByRole('button', { name: 'Finish answer' });
    if (await finish.isEnabled().catch(() => false)) {
      await finish.click();
      await waitBody(page, /Refill placed\./, 30000, 'Dana microphone refill after Finish answer');
    } else {
      throw error;
    }
  }
  pass('Dana real microphone reply was transcribed, accepted and refilled');
}

async function verifyDashboard(dashboard) {
  await dashboard.bringToFront();
  const text = await waitBody(dashboard, /Dana Whitfield/, 20000, 'dashboard final calls');
  for (const pattern of [/Calls\n3/, /Placed\n2/, /Handed over\n1/, /Marcus Bell/, /Imogen Hartley/]) {
    if (!pattern.test(text)) throw new Error(`Dashboard missing ${pattern}: ${text.slice(0, 1600)}`);
  }
  pass('dashboard shows three live calls with two placed and one handed over');
  const imogenRowText = await dashboard.getByRole('button', { name: /Imogen Hartley/ }).evaluate((node) => node.textContent);
  if (!imogenRowText?.includes(' hydroxyzine 25 mg ') || !imogenRowText.includes(' Placed ') || !imogenRowText.includes(' 1 clip blocked')) throw new Error(`Dashboard row text is run together: ${JSON.stringify(imogenRowText)}`);
  pass('dashboard rows keep patient, drug, status and clip-count text separated');
  if (!/Attempt 1/.test(text) || !/On file/.test(text) || !/Result/.test(text)) {
    throw new Error('Dashboard receipt does not show per-attempt field evidence');
  }
  pass('dashboard receipt shows per-field, per-attempt evidence');
  await dashboard.getByRole('button', { name: /Imogen Hartley/ }).click();
  await waitBody(dashboard, /Attempt 1: day and month swapped/, 10000, 'dashboard fixed receipt row');
  const receiptFixedText = await dashboard.locator('.check-row--fixed td[data-label="Result"]').first().evaluate((node) => node.textContent).catch(() => '');
  if (receiptFixedText !== 'Fixed · Attempt 1: day and month swapped') throw new Error(`Dashboard fixed result text is wrong: ${JSON.stringify(receiptFixedText)}`);
  pass('dashboard receipt reads exactly "Fixed · Attempt 1: day and month swapped"');
  await shotState(dashboard, 'dashboard-several-calls');
}

async function blockedPlaybackScenario(browser, mode) {
  const key = crypto.randomUUID();
  await openDemo(key);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => console.error(`BROWSER blocked-scenario pageerror ${error.message}`));
  await page.addInitScript((scenarioMode) => {
    window.__readbackAllowClipPlayback = false;
    const originalPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function play() {
      const source = this.src || this.currentSrc || '';
      if (source && !source.startsWith('blob:')) {
        if (scenarioMode === 'reject' && !window.__readbackAllowClipPlayback) {
          return Promise.reject(new DOMException('Autoplay was blocked by the test.', 'NotAllowedError'));
        }
        if (scenarioMode === 'stall') return new Promise(() => undefined);
      }
      return originalPlay.call(this);
    };
  }, mode);
  try {
    await page.goto(`${base}?demo=${key}`, { waitUntil: 'domcontentloaded' });
    await waitBody(page, /Dana Whitfield/, 20000, 'blocked scenario picker');
    await chooseAndStart(page, 'Dana Whitfield');
    await waitBody(page, /Attempt 1 passed/, 60000, 'blocked scenario passed attempt');
    const attemptStarted = Date.now();
    const button = page.getByRole('button', { name: 'Play the read-back to the caller' });
    await button.waitFor({ state: 'visible', timeout: mode === 'stall' ? 6500 : 2000 });
    const elapsed = Date.now() - attemptStarted;
    if (mode === 'stall' && elapsed > 6500) throw new Error(`Never-settling playback recovery took ${elapsed}ms`);
    const body = await page.locator('body').innerText();
    if (!body.includes('This clip passed, but the browser blocked the sound.')) throw new Error('Blocked playback status sentence is missing');
    if (body.includes('This clip passed. Playing it to the caller.')) throw new Error('Stalled automatic playback status is still visible');
    pass(mode === 'stall' ? `never-settling playback showed the recovery button in ${elapsed}ms` : 'autoplay refusal showed the large recovery button within 2s');
    if (mode === 'reject') {
      await shotState(page, 'call-sound-blocked');
      await page.evaluate(() => { window.__readbackAllowClipPlayback = true; });
      await button.click();
      await waitBody(page, /What strength is on your bottle\?/, 45000, 'question after manual clip playback');
      pass('manual recovery click played the clip and reached the caller question');
    }
  } finally {
    await page.close().catch(() => undefined);
  }
}

const browserLaunchStarted = Date.now();
let browser;
try {
  const fakeWav = await prepareDanaFakeMic();
  const key = crypto.randomUUID();
  await openDemo(key);
  browser = await chromium.launch({
    executablePath: '/home/ubuntu/bin/chromium',
    headless: true,
    args: [
      '--no-sandbox',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${fakeWav}`,
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const dashboard = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  for (const item of [page, dashboard]) {
    item.on('pageerror', (error) => pageErrors.push(error.message));
    item.on('console', (message) => {
      if (message.type() === 'error') console.error(`BROWSER console.error ${message.text()}`);
    });
  }
  const query = `?demo=${key}`;
  await page.goto(`${base}${query}`, { waitUntil: 'domcontentloaded' });
  await dashboard.goto(`${base}dashboard${query}`, { waitUntil: 'domcontentloaded' });
  await waitBody(page, /Imogen Hartley/, 20000, 'prescription picker');
  pass('call screen loaded the fictional prescriptions');
  const beforeText = await page.locator('body').innerText();
  if (/No microphone is available/.test(beforeText)) throw new Error('No-microphone message appears before the answer panel exists');
  pass('no-microphone message is absent before the answer panel exists');
  const pickerText = await page.getByRole('button', { name: /Imogen Hartley/ }).evaluate((node) => node.textContent);
  if (pickerText !== 'Imogen Hartley hydroxyzine 25 mg · UK caller RB-1001') throw new Error(`Picker row text is run together: ${JSON.stringify(pickerText)}`);
  const detailText = await page.locator('.detail-list div').first().evaluate((node) => node.textContent);
  if (!detailText?.startsWith('Patient Imogen Hartley')) throw new Error(`On-file definition text is run together: ${JSON.stringify(detailText)}`);
  if (!(await page.getByRole('radio', { name: "The agent's own wording" }).isChecked())) throw new Error("The agent's own wording is not the default");
  pass('picker rows, on-file definitions and the default wording control have correct text');
  await shotState(page, 'call-before');

  await imogenFlow(page, dashboard);
  await marcusFlow(page);
  await danaRealMicFlow(page);
  await verifyDashboard(dashboard);
  await blockedPlaybackScenario(browser, 'reject');
  await blockedPlaybackScenario(browser, 'stall');

  if (pageErrors.length) throw new Error(`Browser page errors: ${pageErrors.join(' | ')}`);
  assert(failures.length === 0, 'ui-check completed without failed assertions');
  console.log(`UI-CHECK: PASS (${evidence.filter((line) => line.startsWith('PASS')).length} checks, ${Math.round((Date.now() - browserLaunchStarted) / 1000)}s)`);
} catch (error) {
  console.error(`UI-CHECK: FAIL ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
}
