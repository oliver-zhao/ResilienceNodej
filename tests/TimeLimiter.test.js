const { TimeLimiter } = require('../src/resilience/modules/TimeLimiter');

describe('TimeLimiter', () => {
  let timeLimiter;

  beforeEach(() => {
    timeLimiter = new TimeLimiter({
      timeoutDuration: 1000,
      cancelRunningFuture: true
    });
  });

  afterEach(() => {
    timeLimiter.reset();
  });

  // Helper functions
  const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const createSlowOperation = (delayMs, result) => () => delay(delayMs).then(() => result);
  const createFailingOperation = (message) => () => Promise.reject(new Error(message));

  describe('Constructor', () => {
    test('should create TimeLimiter with default config', () => {
      const tl = new TimeLimiter();
      expect(tl.config.timeoutDuration).toBe(5000);
      expect(tl.config.cancelRunningFuture).toBe(true);
    });

    test('should create TimeLimiter with custom config', () => {
      const tl = new TimeLimiter({ 
        timeoutDuration: 2000, 
        cancelRunningFuture: false 
      });
      expect(tl.config.timeoutDuration).toBe(2000);
      expect(tl.config.cancelRunningFuture).toBe(false);
    });

    test('should handle cancelRunningFuture as false explicitly', () => {
      const tl = new TimeLimiter({ cancelRunningFuture: false });
      expect(tl.config.cancelRunningFuture).toBe(false);
    });

    test('should initialize metrics to zero', () => {
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(0);
      expect(metrics.numberOfFailedCalls).toBe(0);
      expect(metrics.numberOfTimeouts).toBe(0);
    });
  });

  describe('Execute operation', () => {
    test('should execute operation successfully within timeout', async () => {
      const operation = createSlowOperation(100, 'success');
      const result = await timeLimiter.execute(operation);
      
      expect(result).toBe('success');
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(1);
      expect(metrics.numberOfFailedCalls).toBe(0);
      expect(metrics.numberOfTimeouts).toBe(0);
    });

    test('should timeout operation that takes too long', async () => {
      const operation = createSlowOperation(1500, 'should not complete');
      
      try {
        await timeLimiter.execute(operation);
        fail('Should have thrown timeout error');
      } catch (error) {
        expect(error.message).toBe('TimeLimiter: Operation timed out after 1000ms');
      }
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(0);
      expect(metrics.numberOfFailedCalls).toBe(0);
      expect(metrics.numberOfTimeouts).toBe(1);
    });

    test('should handle operation that fails within timeout', async () => {
      const operation = createFailingOperation('Test error');
      
      try {
        await timeLimiter.execute(operation);
        fail('Should have thrown operation error');
      } catch (error) {
        expect(error.message).toBe('Test error');
      }
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(0);
      expect(metrics.numberOfFailedCalls).toBe(1);
      expect(metrics.numberOfTimeouts).toBe(0);
    });

    test('should handle fast operation that completes before timeout', async () => {
      const operation = () => Promise.resolve('immediate');
      const result = await timeLimiter.execute(operation);
      
      expect(result).toBe('immediate');
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(1);
    });

    test('should handle multiple timeouts correctly', async () => {
      const operation = createSlowOperation(1500, 'timeout');
      
      // Execute multiple operations that will timeout
      const promises = [
        timeLimiter.execute(operation),
        timeLimiter.execute(operation),
        timeLimiter.execute(operation)
      ];
      
      for (const promise of promises) {
        try {
          await promise;
          fail('Should have thrown timeout error');
        } catch (error) {
          expect(error.message).toContain('timed out');
        }
      }
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfTimeouts).toBe(3);
    });
  });

  describe('Execute with custom timeout', () => {
    test('should use custom timeout duration', async () => {
      const operation = createSlowOperation(800, 'success');
      
      // Should timeout with 500ms custom timeout
      try {
        await timeLimiter.executeWithTimeout(operation, 500);
        fail('Should have thrown timeout error');
      } catch (error) {
        expect(error.message).toBe('TimeLimiter: Operation timed out after 500ms');
      }
      
      // Should succeed with 1500ms custom timeout
      const result = await timeLimiter.executeWithTimeout(operation, 1500);
      expect(result).toBe('success');
    });

    test('should restore original timeout after custom execution', async () => {
      const originalTimeout = timeLimiter.getTimeoutDuration();
      expect(originalTimeout).toBe(1000);
      
      // Execute with custom timeout
      const operation = createSlowOperation(100, 'success');
      await timeLimiter.executeWithTimeout(operation, 2000);
      
      // Check that original timeout is restored
      expect(timeLimiter.getTimeoutDuration()).toBe(originalTimeout);
    });

    test('should restore original timeout even if operation fails', async () => {
      const originalTimeout = timeLimiter.getTimeoutDuration();
      const operation = createFailingOperation('Test error');
      
      try {
        await timeLimiter.executeWithTimeout(operation, 2000);
      } catch (error) {
        // Expected to fail
      }
      
      expect(timeLimiter.getTimeoutDuration()).toBe(originalTimeout);
    });
  });

  describe('Execute and return with timeout', () => {
    test('should return success result with timing information', async () => {
      const operation = createSlowOperation(100, 'success');
      const result = await timeLimiter.executeAndReturnWithTimeout(operation);
      
      expect(result.success).toBe(true);
      expect(result.result).toBe('success');
      expect(result.timedOut).toBe(false);
      expect(result.duration).toBeGreaterThan(90);
      expect(result.duration).toBeLessThan(200);
    });

    test('should return timeout result with timing information', async () => {
      const operation = createSlowOperation(1500, 'should not complete');
      const result = await timeLimiter.executeAndReturnWithTimeout(operation);
      
      expect(result.success).toBe(false);
      expect(result.timedOut).toBe(true);
      expect(result.error.message).toContain('timed out');
      expect(result.duration).toBeGreaterThan(990);
      expect(result.duration).toBeLessThan(1100);
    });

    test('should return failure result with timing information', async () => {
      const operation = createFailingOperation('Test error');
      const result = await timeLimiter.executeAndReturnWithTimeout(operation);
      
      expect(result.success).toBe(false);
      expect(result.timedOut).toBe(false);
      expect(result.error.message).toBe('Test error');
      expect(result.duration).toBeLessThan(50);
    });
  });

  describe('Timeout configuration', () => {
    test('should get timeout duration', () => {
      expect(timeLimiter.getTimeoutDuration()).toBe(1000);
    });

    test('should set timeout duration', () => {
      timeLimiter.setTimeoutDuration(2000);
      expect(timeLimiter.getTimeoutDuration()).toBe(2000);
    });

    test('should use updated timeout duration', async () => {
      timeLimiter.setTimeoutDuration(500);
      const operation = createSlowOperation(800, 'should timeout');
      
      try {
        await timeLimiter.execute(operation);
        fail('Should have thrown timeout error');
      } catch (error) {
        expect(error.message).toBe('TimeLimiter: Operation timed out after 500ms');
      }
    });
  });

  describe('Metrics', () => {
    test('should track successful calls', async () => {
      const operation = createSlowOperation(100, 'success');
      
      await timeLimiter.execute(operation);
      await timeLimiter.execute(operation);
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(2);
      expect(metrics.numberOfFailedCalls).toBe(0);
      expect(metrics.numberOfTimeouts).toBe(0);
    });

    test('should track failed calls', async () => {
      const operation = createFailingOperation('Error');
      
      try {
        await timeLimiter.execute(operation);
      } catch (error) {
        // Expected
      }
      
      try {
        await timeLimiter.execute(operation);
      } catch (error) {
        // Expected
      }
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(0);
      expect(metrics.numberOfFailedCalls).toBe(2);
      expect(metrics.numberOfTimeouts).toBe(0);
    });

    test('should track timeout calls', async () => {
      const operation = createSlowOperation(1500, 'timeout');
      
      try {
        await timeLimiter.execute(operation);
      } catch (error) {
        // Expected timeout
      }
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(0);
      expect(metrics.numberOfFailedCalls).toBe(0);
      expect(metrics.numberOfTimeouts).toBe(1);
    });

    test('should return copy of metrics object', () => {
      const metrics1 = timeLimiter.getMetrics();
      const metrics2 = timeLimiter.getMetrics();
      
      expect(metrics1).not.toBe(metrics2); // Different objects
      expect(metrics1).toEqual(metrics2); // Same values
    });

    test('should reset metrics', async () => {
      const operation = createSlowOperation(100, 'success');
      await timeLimiter.execute(operation);
      
      let metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(1);
      
      timeLimiter.reset();
      
      metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(0);
      expect(metrics.numberOfFailedCalls).toBe(0);
      expect(metrics.numberOfTimeouts).toBe(0);
    });
  });

  describe('Static factory methods', () => {
    test('should create TimeLimiter with specified timeout using of()', () => {
      const tl = TimeLimiter.of(3000);
      expect(tl.getTimeoutDuration()).toBe(3000);
    });

    test('should create TimeLimiter with defaults using ofDefaults()', () => {
      const tl = TimeLimiter.ofDefaults();
      expect(tl.getTimeoutDuration()).toBe(5000);
      expect(tl.config.cancelRunningFuture).toBe(true);
    });
  });

  describe('Edge cases and race conditions', () => {
    test('should handle operation completing just before timeout', async () => {
      // Operation completes in 990ms, timeout is 1000ms
      const operation = createSlowOperation(990, 'just in time');
      const result = await timeLimiter.execute(operation);
      
      expect(result).toBe('just in time');
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(1);
      expect(metrics.numberOfTimeouts).toBe(0);
    });

    test('should handle operation failing just before timeout', async () => {
      // Create operation that fails after 990ms (before 1000ms timeout)
      const operation = async () => {
        await delay(990);
        throw new Error('Failed at the last moment');
      };
      
      try {
        await timeLimiter.execute(operation);
        fail('Should have thrown operation error');
      } catch (error) {
        expect(error.message).toBe('Failed at the last moment');
      }
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfFailedCalls).toBe(1);
      expect(metrics.numberOfTimeouts).toBe(0);
    });

    test('should handle very fast operations', async () => {
      const operation = () => 'immediate';
      const result = await timeLimiter.execute(operation);
      
      expect(result).toBe('immediate');
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(1);
    });

    test('should handle zero timeout duration', async () => {
      const fastTimeLimiter = new TimeLimiter({ timeoutDuration: 0 });
      const operation = createSlowOperation(100, 'should timeout');
      
      try {
        await fastTimeLimiter.execute(operation);
        fail('Should have thrown timeout error');
      } catch (error) {
        expect(error.message).toBe('TimeLimiter: Operation timed out after 0ms');
      }
    });

    test('should handle concurrent operations', async () => {
      const operations = [
        createSlowOperation(100, 'result1'),
        createSlowOperation(200, 'result2'),
        createSlowOperation(1500, 'timeout'), // This will timeout
        createFailingOperation('error')
      ];
      
      const promises = operations.map(op => timeLimiter.execute(op).catch(e => e));
      const results = await Promise.all(promises);
      
      expect(results[0]).toBe('result1');
      expect(results[1]).toBe('result2');
      expect(results[2]).toBeInstanceOf(Error);
      expect(results[2].message).toContain('timed out');
      expect(results[3]).toBeInstanceOf(Error);
      expect(results[3].message).toBe('error');
      
      const metrics = timeLimiter.getMetrics();
      expect(metrics.numberOfSuccessfulCalls).toBe(2);
      expect(metrics.numberOfFailedCalls).toBe(1);
      expect(metrics.numberOfTimeouts).toBe(1);
    });
  });
});