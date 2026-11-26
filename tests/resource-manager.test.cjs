const test = require('node:test');
const assert = require('node:assert/strict');
const {
  memoryParallelCap,
  CrashBreaker,
  MEM_FREE_1_THRESHOLD,
  MEM_FREE_2_THRESHOLD,
  CRASH_WINDOW_MS,
  CRASH_LIMIT
} = require('../team-exec.cjs');

test('memoryParallelCap: no freemem function returns baseCap', () => {
  const result = memoryParallelCap(3, null, null);
  assert.equal(result, 3);
});

test('memoryParallelCap: free memory < 1.5GB returns 1', () => {
  const mockFreemem = () => 1 * 1024 * 1024 * 1024; // 1GB
  const result = memoryParallelCap(3, mockFreemem, null);
  assert.equal(result, 1);
});

test('memoryParallelCap: free memory between 1.5-3GB returns min(baseCap,2)', () => {
  const mockFreemem = () => 2 * 1024 * 1024 * 1024; // 2GB
  const result = memoryParallelCap(5, mockFreemem, null);
  assert.equal(result, 2);
});

test('memoryParallelCap: free memory between 1.5-3GB with baseCap=1 returns 1', () => {
  const mockFreemem = () => 2 * 1024 * 1024 * 1024; // 2GB
  const result = memoryParallelCap(1, mockFreemem, null);
  assert.equal(result, 1);
});

test('memoryParallelCap: free memory >= 3GB returns baseCap', () => {
  const mockFreemem = () => 4 * 1024 * 1024 * 1024; // 4GB
  const result = memoryParallelCap(3, mockFreemem, null);
  assert.equal(result, 3);
});

test('CrashBreaker: initial state not paused', () => {
  const breaker = new CrashBreaker();
  assert.equal(breaker.isPaused(), false);
});

test('CrashBreaker: single crash does not pause', () => {
  const breaker = new CrashBreaker();
  breaker.recordCrash(1000);
  assert.equal(breaker.isPaused(), false);
});

test('CrashBreaker: 3 crashes within window pauses', () => {
  const breaker = new CrashBreaker();
  breaker.recordCrash(1000);
  breaker.recordCrash(1005);
  breaker.recordCrash(1010);
  assert.equal(breaker.isPaused(), true);
});

test('CrashBreaker: crashes outside window do not accumulate', () => {
  const breaker = new CrashBreaker();
  breaker.recordCrash(1000);
  breaker.recordCrash(1005);
  // 20s later, outside 15s window
  breaker.recordCrash(21000);
  assert.equal(breaker.isPaused(), false);
});

test('CrashBreaker: cooldown unpauses after timeout', () => {
  const breaker = new CrashBreaker();
  breaker.recordCrash(1000);
  breaker.recordCrash(1005);
  breaker.recordCrash(1010);
  assert.equal(breaker.isPaused(), true);

  // Check cooldown before timeout
  const stillPaused = breaker.checkCooldown(31000);
  assert.equal(stillPaused, false);
  assert.equal(breaker.isPaused(), true); // Still paused

  // Check after cooldown expires
  const resumed = breaker.checkCooldown(35000);
  assert.equal(resumed, true);
  assert.equal(breaker.isPaused(), false); // Now unpaused
});

test('CrashBreaker: pausedUntil is set correctly', () => {
  const breaker = new CrashBreaker();
  breaker.recordCrash(1000);
  breaker.recordCrash(1005);
  breaker.recordCrash(1010);

  // pausedUntil should be around 1010 + 30000 = 31010
  assert.ok(breaker.pausedUntil >= 31000 && breaker.pausedUntil <= 31100);
});
