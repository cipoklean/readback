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
    opening: dana.opening,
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
  await waitBody(page, /Attempt 1 blocked/, 60000, 'Imogen attempt 1 blocked');
  await waitBody(page, /Day and month swapped/, 10000, 'Imogen pickup date reason');
  pass('Imogen attempt 1 is visibly blocked on Pickup date');
  await shotState(page, 'call-attempt-blocked');
  await waitBody(page, /Attempt 2 passed/, 60000, 'Imogen attempt 2 passed');
  pass('Imogen attempt 2 passed');

  const dashText = await waitBody(dashboard, /Imogen Hartley/, 15000, 'dashboard live call row');
  if (/Checking the read-back audio|This clip passed|Listening for the caller's answer/.test(dashText)) {
    pass('dashboard second tab updated live during the call');
  } else {
    fail('dashboard row appeared but did not show a live in-progress status');
  }

  await waitAwaiting(page);
  pass('Imogen reached awaiting reply');
  await shotState(page, 'call-awaiting-reply');
  await clickSample(page, 'right');
  await waitBody(page, /Refill placed\./, 45000, 'Imogen refill placed');
  pass('Imogen sample right reply placed the refill');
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
  if (!/Attempt 1/.test(text) || !/On file/.test(text) || !/Result/.test(text)) {
    throw new Error('Dashboard receipt does not show per-attempt field evidence');
  }
  pass('dashboard receipt shows per-field, per-attempt evidence');
  await shotState(dashboard, 'dashboard-several-calls');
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
      '--autoplay-policy=no-user-gesture-required',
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
  await shotState(page, 'call-before');

  await imogenFlow(page, dashboard);
  await marcusFlow(page);
  await danaRealMicFlow(page);
  await verifyDashboard(dashboard);

  if (pageErrors.length) throw new Error(`Browser page errors: ${pageErrors.join(' | ')}`);
  assert(failures.length === 0, 'ui-check completed without failed assertions');
  console.log(`UI-CHECK: PASS (${evidence.filter((line) => line.startsWith('PASS')).length} checks, ${Math.round((Date.now() - browserLaunchStarted) / 1000)}s)`);
} catch (error) {
  console.error(`UI-CHECK: FAIL ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
}
