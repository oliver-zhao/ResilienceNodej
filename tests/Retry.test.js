const { Retry, RetryDelayStrategy } = require('../src/resilience/modules/Retry');

describe('Retry', () => {
  let retry;

  beforeEach(() => {
    retry = new Retry({
      maxAttempts: 3,
      delayStrategy: RetryDelayStrategy.EXPONENTIAL_BACKOFF,
      baseDelay: 10, // Use very short delays for tests
      maxDelay: 1000,
      multiplier: 2,
      jitter: false // Disable jitter for predictable tests
    });
  });

  afterEach(() => {
    retry.reset();
  });

  // Helper functions
  const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const createSuccessfulOperation = (result = 'success') => () => Promise.resolve(result);

  describe('Constructor', () => {
    test('should create Retry with default config', () => {
      const r = new Retry();
      expect(r.config.maxAttempts).toBe(3);
      expect(r.config.delayStrategy).toBe(RetryDelayStrategy.EXPONENTIAL_BACKOFF);
      expect(r.config.baseDelay).toBe(1000);
      expect(r.config.maxDelay).toBe(30000);
      expect(r.config.multiplier).toBe(2);
      expect(r.config.jitter).toBe(true);
    });

    test('should create Retry with custom config', () => {
      const r = new Retry({
        maxAttempts: 5,
        delayStrategy: RetryDelayStrategy.FIXED,
        baseDelay: 500,
        jitter: false
      });
      expect(r.config.maxAttempts).toBe(5);
      expect(r.config.delayStrategy).toBe(RetryDelayStrategy.FIXED);
      expect(r.config.baseDelay).toBe(500);
      expect(r.config.jitter).toBe(false);
    });

    test('should handle jitter as false explicitly', () => {
      const r = new Retry({ jitter: false });
      expect(r.config.jitter).toBe(false);
    });

    test('should initialize metrics to zero', () => {
      const metrics = retry.getMetrics();
      expect(metrics.numberOfSuccessfulCallsWithoutRetryAttempt).toBe(0);
      expect(metrics.numberOfSuccessfulCallsWithRetryAttempt).toBe(0);
      expect(metrics.numberOfFailedCallsWithoutRetryAttempt).toBe(0);
      expect(metrics.numberOfFailedCallsWithRetryAttempt).toBe(0);
    });
  });

  describe('Execute operation', () => {
    test('should execute successful operation without retry', async () => {
      const operation = createSuccessfulOperation('immediate success');
      const result = await retry.execute(operation);
      
      expect(result).toBe('immediate success');
      
      const metrics = retry.getMetrics();
      expect(metrics.numberOfSuccessfulCallsWithoutRetryAttempt).toBe(1);
      expect(metrics.numberOfSuccessfulCallsWithRetryAttempt).toBe(0);
      expect(metrics.numberOfFailedCallsWithoutRetryAttempt).toBe(0);
      expect(metrics.numberOfFailedCallsWithRetryAttempt).toBe(0);
    });

    test('should retry and succeed after network failures', async () => {
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount <= 2) {
          const error = new Error(`Network error attempt ${attemptCount}`);
          error.code = 'ENOTFOUND'; // Retryable network error
          throw error;
        }
        return 'success after retries';
      };
      
      const result = await retry.execute(operation);
      
      expect(result).toBe('success after retries');
      expect(attemptCount).toBe(3);
      
      const metrics = retry.getMetrics();
      expect(metrics.numberOfSuccessfulCallsWithRetryAttempt).toBe(1);
    });

    test('should exhaust retries and throw error for retryable failures', async () => {
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        const error = new Error('Persistent network failure');
        error.code = 'ENOTFOUND'; // Retryable
        throw error;
      };
      
      try {
        await retry.execute(operation);
        fail('Should have thrown exhausted retry error');
      } catch (error) {
        expect(error.message).toContain('Retry exhausted after 3 attempts');
        expect(error.message).toContain('Persistent network failure');
      }
      
      expect(attemptCount).toBe(3);
      
      const metrics = retry.getMetrics();
      expect(metrics.numberOfFailedCallsWithRetryAttempt).toBe(1);
    });

    test('should not retry non-retryable errors', async () => {
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        throw new Error('Non-retryable error'); // No code, should not retry
      };
      
      try {
        await retry.execute(operation);
        fail('Should have thrown error');
      } catch (error) {
        expect(error.message).toBe('Non-retryable error');
      }
      
      expect(attemptCount).toBe(1); // Only one attempt
      
      const metrics = retry.getMetrics();
      expect(metrics.numberOfFailedCallsWithoutRetryAttempt).toBe(1);
    });

    test('should handle custom retryOnException logic', async () => {
      const customRetry = new Retry({
        maxAttempts: 3,
        baseDelay: 10,
        retryOnException: (error) => error.message.includes('should-retry')
      });
      
      let attemptCount = 0;
      
      // Should retry this error
      const retryableOperation = () => {
        attemptCount++;
        throw new Error('This should-retry');
      };
      
      try {
        await customRetry.execute(retryableOperation);
        fail('Should have thrown error');
      } catch (error) {
        expect(error.message).toContain('Retry exhausted');
      }
      
      expect(attemptCount).toBe(3); // Should have retried
      
      // Reset for next test
      attemptCount = 0;
      
      // Should not retry this error
      const nonRetryableOperation = () => {
        attemptCount++;
        throw new Error('This should not retry');
      };
      
      try {
        await customRetry.execute(nonRetryableOperation);
        fail('Should have thrown error');
      } catch (error) {
        expect(error.message).toContain('This should not retry');
      }
      
      expect(attemptCount).toBe(1); // Should not have retried
    });
  });

  describe('Retry on result', () => {
    test('should retry based on result value', async () => {
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        return attemptCount < 3 ? 'retry' : 'success';
      };
      
      const customRetry = new Retry({
        maxAttempts: 3,
        baseDelay: 10,
        retryOnResult: (result) => result === 'retry'
      });
      
      const result = await customRetry.execute(operation);
      expect(result).toBe('success');
      expect(attemptCount).toBe(3);
    });

    test('should exhaust retries based on result', async () => {
      const operation = () => 'always retry this';
      
      const customRetry = new Retry({
        maxAttempts: 2,
        baseDelay: 10,
        retryOnResult: (result) => result === 'always retry this'
      });
      
      try {
        await customRetry.execute(operation);
        fail('Should have thrown exhausted retry error');
      } catch (error) {
        expect(error.message).toContain('Retry exhausted after 2 attempts');
        expect(error.message).toContain('always retry this');
      }
    });
  });

  describe('Delay strategies', () => {
    test('should use fixed delay strategy', async () => {
      const fixedRetry = new Retry({
        maxAttempts: 3,
        delayStrategy: RetryDelayStrategy.FIXED,
        baseDelay: 50,
        jitter: false
      });
      
      const startTime = Date.now();
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount <= 2) {
          const error = new Error('Network error');
          error.code = 'ENOTFOUND';
          throw error;
        }
        return 'success';
      };
      
      await fixedRetry.execute(operation);
      const totalTime = Date.now() - startTime;
      
      // Should have 2 delays of 50ms each (plus execution time)
      expect(totalTime).toBeGreaterThan(90);
      expect(totalTime).toBeLessThan(200);
    });

    test('should use linear backoff delay strategy', async () => {
      const linearRetry = new Retry({
        maxAttempts: 3,
        delayStrategy: RetryDelayStrategy.LINEAR_BACKOFF,
        baseDelay: 25,
        jitter: false
      });
      
      const startTime = Date.now();
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount <= 2) {
          const error = new Error('Network error');
          error.code = 'ENOTFOUND';
          throw error;
        }
        return 'success';
      };
      
      await linearRetry.execute(operation);
      const totalTime = Date.now() - startTime;
      
      // Should have delays of 25ms (attempt 1) + 50ms (attempt 2) = 75ms
      expect(totalTime).toBeGreaterThan(65);
      expect(totalTime).toBeLessThan(150);
    });

    test('should use exponential backoff delay strategy', async () => {
      const exponentialRetry = new Retry({
        maxAttempts: 3,
        delayStrategy: RetryDelayStrategy.EXPONENTIAL_BACKOFF,
        baseDelay: 25,
        multiplier: 2,
        jitter: false
      });
      
      const startTime = Date.now();
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount <= 2) {
          const error = new Error('Network error');
          error.code = 'ENOTFOUND';
          throw error;
        }
        return 'success';
      };
      
      await exponentialRetry.execute(operation);
      const totalTime = Date.now() - startTime;
      
      // Should have delays of 25ms (attempt 1) + 50ms (attempt 2) = 75ms
      expect(totalTime).toBeGreaterThan(65);
      expect(totalTime).toBeLessThan(150);
    });

    test('should respect maxDelay limitation', async () => {
      const limitedRetry = new Retry({
        maxAttempts: 3,
        delayStrategy: RetryDelayStrategy.EXPONENTIAL_BACKOFF,
        baseDelay: 500,
        maxDelay: 50, // Cap at 50ms
        multiplier: 10,
        jitter: false
      });
      
      const startTime = Date.now();
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount <= 2) {
          const error = new Error('Network error');
          error.code = 'ENOTFOUND';
          throw error;
        }
        return 'success';
      };
      
      await limitedRetry.execute(operation);
      const totalTime = Date.now() - startTime;
      
      // Should have delays capped at 50ms each
      expect(totalTime).toBeGreaterThan(90);
      expect(totalTime).toBeLessThan(200);
    });
  });

  describe('Default retry on exception', () => {
    test('should retry on network errors', async () => {
      const networkError = new Error('Network error');
      networkError.code = 'ENOTFOUND';
      
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount < 3) {
          throw networkError;
        }
        return 'recovered';
      };
      
      const result = await retry.execute(operation);
      expect(result).toBe('recovered');
      expect(attemptCount).toBe(3);
    });

    test('should retry on connection refused', async () => {
      const connError = new Error('Connection refused');
      connError.code = 'ECONNREFUSED';
      
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount < 2) {
          throw connError;
        }
        return 'connected';
      };
      
      const result = await retry.execute(operation);
      expect(result).toBe('connected');
      expect(attemptCount).toBe(2);
    });

    test('should retry on timeout errors', async () => {
      const timeoutError = new Error('Request timeout');
      timeoutError.code = 'ETIMEDOUT';
      
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount < 2) {
          throw timeoutError;
        }
        return 'completed';
      };
      
      const result = await retry.execute(operation);
      expect(result).toBe('completed');
      expect(attemptCount).toBe(2);
    });

    test('should retry on connection reset', async () => {
      const resetError = new Error('Connection reset');
      resetError.code = 'ECONNRESET';
      
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount < 2) {
          throw resetError;
        }
        return 'reconnected';
      };
      
      const result = await retry.execute(operation);
      expect(result).toBe('reconnected');
      expect(attemptCount).toBe(2);
    });

    test('should retry on 5xx status codes', async () => {
      const serverError = new Error('Internal server error');
      serverError.response = { status: 500 };
      
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount < 2) {
          throw serverError;
        }
        return 'server recovered';
      };
      
      const result = await retry.execute(operation);
      expect(result).toBe('server recovered');
      expect(attemptCount).toBe(2);
    });

    test('should retry on timeout message', async () => {
      const timeoutError = new Error('Network request timeout occurred');
      
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        if (attemptCount < 2) {
          throw timeoutError;
        }
        return 'completed in time';
      };
      
      const result = await retry.execute(operation);
      expect(result).toBe('completed in time');
      expect(attemptCount).toBe(2);
    });

    test('should not retry on 4xx status codes', async () => {
      const clientError = new Error('Bad request');
      clientError.response = { status: 400 };
      
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        throw clientError;
      };
      
      try {
        await retry.execute(operation);
        fail('Should have thrown error');
      } catch (error) {
        expect(error.message).toBe('Bad request');
      }
      
      expect(attemptCount).toBe(1);
      const metrics = retry.getMetrics();
      expect(metrics.numberOfFailedCallsWithoutRetryAttempt).toBe(1);
    });

    test('should not retry on unknown errors', async () => {
      const unknownError = new Error('Unknown error');
      
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        throw unknownError;
      };
      
      try {
        await retry.execute(operation);
        fail('Should have thrown error');
      } catch (error) {
        expect(error.message).toBe('Unknown error');
      }
      
      expect(attemptCount).toBe(1);
      const metrics = retry.getMetrics();
      expect(metrics.numberOfFailedCallsWithoutRetryAttempt).toBe(1);
    });
  });

  describe('Metrics', () => {
    test('should track successful calls without retry', async () => {
      await retry.execute(createSuccessfulOperation());
      await retry.execute(createSuccessfulOperation());
      
      const metrics = retry.getMetrics();
      expect(metrics.numberOfSuccessfulCallsWithoutRetryAttempt).toBe(2);
      expect(metrics.numberOfSuccessfulCallsWithRetryAttempt).toBe(0);
    });

    test('should return copy of metrics object', () => {
      const metrics1 = retry.getMetrics();
      const metrics2 = retry.getMetrics();
      
      expect(metrics1).not.toBe(metrics2); // Different objects
      expect(metrics1).toEqual(metrics2); // Same values
    });

    test('should reset metrics', async () => {
      await retry.execute(createSuccessfulOperation());
      
      let metrics = retry.getMetrics();
      expect(metrics.numberOfSuccessfulCallsWithoutRetryAttempt).toBe(1);
      
      retry.reset();
      
      metrics = retry.getMetrics();
      expect(metrics.numberOfSuccessfulCallsWithoutRetryAttempt).toBe(0);
      expect(metrics.numberOfSuccessfulCallsWithRetryAttempt).toBe(0);
      expect(metrics.numberOfFailedCallsWithoutRetryAttempt).toBe(0);
      expect(metrics.numberOfFailedCallsWithRetryAttempt).toBe(0);
    });
  });

  describe('Static factory methods', () => {
    test('should create retry with defaults using ofDefaults()', () => {
      const r = Retry.ofDefaults();
      expect(r.config.maxAttempts).toBe(3);
      expect(r.config.delayStrategy).toBe(RetryDelayStrategy.EXPONENTIAL_BACKOFF);
      expect(r.config.baseDelay).toBe(1000);
    });

    test('should create exponential backoff retry using ofExponentialBackoff()', () => {
      const r = Retry.ofExponentialBackoff(5, 500);
      expect(r.config.maxAttempts).toBe(5);
      expect(r.config.delayStrategy).toBe(RetryDelayStrategy.EXPONENTIAL_BACKOFF);
      expect(r.config.baseDelay).toBe(500);
    });

    test('should use default values in ofExponentialBackoff()', () => {
      const r = Retry.ofExponentialBackoff();
      expect(r.config.maxAttempts).toBe(3);
      expect(r.config.baseDelay).toBe(1000);
    });

    test('should create fixed delay retry using ofFixedDelay()', () => {
      const r = Retry.ofFixedDelay(4, 200);
      expect(r.config.maxAttempts).toBe(4);
      expect(r.config.delayStrategy).toBe(RetryDelayStrategy.FIXED);
      expect(r.config.baseDelay).toBe(200);
    });

    test('should use default values in ofFixedDelay()', () => {
      const r = Retry.ofFixedDelay();
      expect(r.config.maxAttempts).toBe(3);
      expect(r.config.baseDelay).toBe(1000);
    });
  });

  describe('Edge cases', () => {
    test('should handle maxAttempts of 1', async () => {
      const singleRetry = new Retry({ maxAttempts: 1 });
      
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        const error = new Error('Always fails');
        error.code = 'ENOTFOUND'; // Make it retryable
        throw error;
      };
      
      try {
        await singleRetry.execute(operation);
        fail('Should have thrown error');
      } catch (error) {
        expect(error.message).toContain('Retry exhausted after 1 attempts');
      }
      
      expect(attemptCount).toBe(1);
      const metrics = singleRetry.getMetrics();
      expect(metrics.numberOfFailedCallsWithoutRetryAttempt).toBe(1);
    });

    test('should handle zero base delay', async () => {
      const fastRetry = new Retry({
        maxAttempts: 2,
        baseDelay: 0,
        jitter: false
      });
      
      const startTime = Date.now();
      let attemptCount = 0;
      const operation = () => {
        attemptCount++;
        const error = new Error('Test error');
        error.code = 'ENOTFOUND';
        throw error;
      };
      
      try {
        await fastRetry.execute(operation);
      } catch (error) {
        // Expected
      }
      const totalTime = Date.now() - startTime;
      
      expect(attemptCount).toBe(2);
      // Should complete very quickly with no delay
      expect(totalTime).toBeLessThan(50);
    });
  });
});