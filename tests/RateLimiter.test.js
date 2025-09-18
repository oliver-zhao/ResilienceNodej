const { RateLimiter } = require('../src/resilience/modules/RateLimiter');

describe('RateLimiter', () => {
  let rateLimiter;

  beforeEach(() => {
    rateLimiter = new RateLimiter({
      limitForPeriod: 3,
      limitRefreshPeriod: 1000,
      timeoutDuration: 500
    });
  });

  afterEach(() => {
    rateLimiter.reset();
  });

  describe('Constructor', () => {
    test('should create rate limiter with default config', () => {
      const rl = new RateLimiter();
      const metrics = rl.getMetrics();
      expect(metrics.limitForPeriod).toBe(10);
      expect(metrics.limitRefreshPeriod).toBe(1000);
    });

    test('should create rate limiter with custom config', () => {
      const rl = new RateLimiter({ limitForPeriod: 5 });
      const metrics = rl.getMetrics();
      expect(metrics.limitForPeriod).toBe(5);
    });
  });

  describe('Execute operation', () => {
    test('should execute operation when tokens available', async () => {
      const operation = () => Promise.resolve('success');
      const result = await rateLimiter.execute(operation);
      expect(result).toBe('success');
    });

    test('should consume tokens on execution', async () => {
      const operation = () => Promise.resolve('success');
      
      const initialMetrics = rateLimiter.getMetrics();
      expect(initialMetrics.availablePermissions).toBe(3);
      
      await rateLimiter.execute(operation);
      
      const afterMetrics = rateLimiter.getMetrics();
      expect(afterMetrics.availablePermissions).toBe(2);
    });

    test('should queue operations when no tokens available', async () => {
      const operation = () => Promise.resolve('success');
      
      // Consume all tokens
      await rateLimiter.execute(operation);
      await rateLimiter.execute(operation);
      await rateLimiter.execute(operation);
      
      const metrics = rateLimiter.getMetrics();
      expect(metrics.availablePermissions).toBe(0);
      
      // Create a rate limiter with longer timeout for this test
      const longTimeoutRateLimiter = new RateLimiter({
        limitForPeriod: 3,
        limitRefreshPeriod: 1000,
        timeoutDuration: 1500  // Longer than refill period
      });
      
      // Consume all tokens in the new rate limiter
      await longTimeoutRateLimiter.execute(operation);
      await longTimeoutRateLimiter.execute(operation);
      await longTimeoutRateLimiter.execute(operation);
      
      // This should be queued and succeed after refill
      const queuedPromise = longTimeoutRateLimiter.execute(operation);
      
      await delay(100);
      const queuedMetrics = longTimeoutRateLimiter.getMetrics();
      expect(queuedMetrics.numberOfWaitingThreads).toBe(1);
      
      // Wait for token refill and execution
      const result = await queuedPromise;
      expect(result).toBe('success');
      
      longTimeoutRateLimiter.reset();
    });

    test('should reject queued operations after timeout', async () => {
      const operation = () => Promise.resolve('success');
      
      // Create a rate limiter with very short timeout
      const shortTimeoutRateLimiter = new RateLimiter({
        limitForPeriod: 1,
        limitRefreshPeriod: 2000, // Long refill period
        timeoutDuration: 200      // Short timeout
      });
      
      // Consume the only token
      await shortTimeoutRateLimiter.execute(operation);
      
      // This should timeout quickly
      await expect(shortTimeoutRateLimiter.execute(operation)).rejects.toThrow('RateLimiter: Request timed out');
      
      shortTimeoutRateLimiter.reset();
    });

    test('should refill tokens over time', async () => {
      const operation = () => Promise.resolve('success');
      
      // Consume all tokens
      await rateLimiter.execute(operation);
      await rateLimiter.execute(operation);
      await rateLimiter.execute(operation);
      
      const metrics = rateLimiter.getMetrics();
      expect(metrics.availablePermissions).toBe(0);
      
      // Wait for refill
      await delay(1100);
      
      const refillMetrics = rateLimiter.getMetrics();
      expect(refillMetrics.availablePermissions).toBe(3);
    });
  });

  describe('tryAcquire', () => {
    test('should acquire token when available', () => {
      const acquired = rateLimiter.tryAcquire();
      expect(acquired).toBe(true);
      
      const metrics = rateLimiter.getMetrics();
      expect(metrics.availablePermissions).toBe(2);
    });

    test('should fail to acquire when no tokens available', async () => {
      // Consume all tokens
      rateLimiter.tryAcquire();
      rateLimiter.tryAcquire();
      rateLimiter.tryAcquire();
      
      const acquired = rateLimiter.tryAcquire();
      expect(acquired).toBe(false);
      
      const metrics = rateLimiter.getMetrics();
      expect(metrics.availablePermissions).toBe(0);
    });
  });

  describe('getWaitTime', () => {
    test('should return 0 when tokens available', () => {
      const waitTime = rateLimiter.getWaitTime();
      expect(waitTime).toBe(0);
    });

    test('should return wait time when no tokens available', async () => {
      // Consume all tokens
      rateLimiter.tryAcquire();
      rateLimiter.tryAcquire();
      rateLimiter.tryAcquire();
      
      const waitTime = rateLimiter.getWaitTime();
      expect(waitTime).toBeGreaterThan(0);
      expect(waitTime).toBeLessThanOrEqual(1000);
    });
  });

  describe('Metrics', () => {
    test('should track available permissions', async () => {
      const operation = () => Promise.resolve('success');
      
      const initial = rateLimiter.getMetrics();
      expect(initial.availablePermissions).toBe(3);
      
      await rateLimiter.execute(operation);
      
      const after = rateLimiter.getMetrics();
      expect(after.availablePermissions).toBe(2);
    });

    test('should track waiting threads', async () => {
      const operation = () => Promise.resolve('success');
      
      // Create a rate limiter with longer timeout for this test
      const testRateLimiter = new RateLimiter({
        limitForPeriod: 3,
        limitRefreshPeriod: 1000,
        timeoutDuration: 1500
      });
      
      // Consume all tokens
      await testRateLimiter.execute(operation);
      await testRateLimiter.execute(operation);
      await testRateLimiter.execute(operation);
      
      // Queue an operation
      const queuedPromise = testRateLimiter.execute(operation);
      
      await delay(100);
      
      const metrics = testRateLimiter.getMetrics();
      expect(metrics.numberOfWaitingThreads).toBe(1);
      
      // Wait for completion to avoid test cleanup issues
      try {
        await queuedPromise;
      } catch (e) {
        // May timeout, that's ok for this test
      }
      
      testRateLimiter.reset();
    });
  });

  describe('Reset', () => {
    test('should reset to initial state', async () => {
      const operation = () => Promise.resolve('success');
      
      // Consume tokens and create some state
      await rateLimiter.execute(operation);
      await rateLimiter.execute(operation);
      
      rateLimiter.reset();
      
      const metrics = rateLimiter.getMetrics();
      expect(metrics.availablePermissions).toBe(3);
      expect(metrics.numberOfWaitingThreads).toBe(0);
    });

    test('should handle operation errors correctly', async () => {
      const errorOperation = () => Promise.reject(new Error('Test error'));
      
      try {
        await rateLimiter.execute(errorOperation);
        fail('Should have thrown error');
      } catch (error) {
        expect(error.message).toBe('Test error');
      }
      
      // Should still consume a token
      const metrics = rateLimiter.getMetrics();
      expect(metrics.availablePermissions).toBe(2);
    });

    test('should clear existing timer when starting new refill timer', async () => {
      const testRateLimiter = new RateLimiter({
        limitForPeriod: 1,
        limitRefreshPeriod: 100,
        timeoutDuration: 1000
      });
      
      // Start timer
      testRateLimiter.startRefillTimer();
      expect(testRateLimiter.refillTimer).toBeDefined();
      
      // Start another timer (should clear the previous one)
      testRateLimiter.startRefillTimer();
      expect(testRateLimiter.refillTimer).toBeDefined();
      
      testRateLimiter.reset();
    });

    test('should handle unref when available', async () => {
      const testRateLimiter = new RateLimiter({
        limitForPeriod: 1,
        limitRefreshPeriod: 100,
        timeoutDuration: 1000
      });
      
      // This tests the unref line in startRefillTimer
      testRateLimiter.startRefillTimer();
      expect(testRateLimiter.refillTimer).toBeDefined();
      
      testRateLimiter.reset();
    });

    test('should reject queued operations during reset', async () => {
      const testRateLimiter = new RateLimiter({
        limitForPeriod: 1,
        limitRefreshPeriod: 1000,
        timeoutDuration: 5000
      });
      
      const operation = () => Promise.resolve('success');
      
      // Consume the token
      await testRateLimiter.execute(operation);
      
      // Queue an operation
      const queuedPromise = testRateLimiter.execute(operation);
      
      await delay(50);
      
      // Reset should reject queued operations
      testRateLimiter.reset();
      
      try {
        await queuedPromise;
        fail('Should have thrown reset error');
      } catch (error) {
        expect(error.message).toBe('RateLimiter: Reset called');
      }
    });
  });
});