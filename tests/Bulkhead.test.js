const { Bulkhead } = require('../src/resilience/modules/Bulkhead');

describe('Bulkhead', () => {
  let bulkhead;

  beforeEach(() => {
    bulkhead = new Bulkhead({
      maxConcurrentCalls: 2,
      maxWaitTime: 1000
    });
  });

  afterEach(() => {
    bulkhead.reset();
  });

  describe('Constructor', () => {
    test('should create bulkhead with default config', () => {
      const bh = new Bulkhead();
      const metrics = bh.getMetrics();
      expect(metrics.maxConcurrentCalls).toBe(10);
      expect(metrics.availablePermits).toBe(10);
    });

    test('should create bulkhead with custom config', () => {
      const bh = new Bulkhead({ maxConcurrentCalls: 5 });
      const metrics = bh.getMetrics();
      expect(metrics.maxConcurrentCalls).toBe(5);
      expect(metrics.availablePermits).toBe(5);
    });
  });

  describe('Execute operation', () => {
    test('should execute operation when permits available', async () => {
      const operation = () => Promise.resolve('success');
      const result = await bulkhead.execute(operation);
      expect(result).toBe('success');
    });

    test('should limit concurrent executions', async () => {
      const slowOperation = createSlowOperation(500, 'success');
      
      // Start 2 operations (should use all permits)
      const promise1 = bulkhead.execute(slowOperation);
      const promise2 = bulkhead.execute(slowOperation);
      
      // Check that permits are exhausted
      await delay(100); // Wait a bit for operations to start
      const metrics = bulkhead.getMetrics();
      expect(metrics.availablePermits).toBe(0);
      expect(metrics.activeCallsCount).toBe(2);
      
      await Promise.all([promise1, promise2]);
    });

    test('should queue operations when no permits available', async () => {
      const slowOperation = createSlowOperation(500, 'success');
      
      // Start 2 operations (should use all permits)
      const promise1 = bulkhead.execute(slowOperation);
      const promise2 = bulkhead.execute(slowOperation);
      
      // Start third operation (should be queued)
      const promise3 = bulkhead.execute(() => Promise.resolve('queued'));
      
      await delay(100); // Wait for operations to start
      
      const metrics = bulkhead.getMetrics();
      expect(metrics.availablePermits).toBe(0);
      expect(metrics.activeCallsCount).toBe(2);
      expect(metrics.queuedCallsCount).toBe(1);
      
      await Promise.all([promise1, promise2, promise3]);
    });

    test('should reject queued operations after timeout', async () => {
      const slowOperation = createSlowOperation(1500, 'success'); // Longer than wait time
      
      // Fill all permits
      const promise1 = bulkhead.execute(slowOperation);
      const promise2 = bulkhead.execute(slowOperation);
      
      // Queue operation that should timeout
      const promise3 = bulkhead.execute(() => Promise.resolve('should timeout'));
      
      await expect(promise3).rejects.toThrow('Bulkhead: Request timed out in queue');
      
      // Cleanup
      await Promise.all([promise1, promise2]);
    });

    test('should process queue when permits become available', async () => {
      const fastOperation = () => Promise.resolve('fast');
      const queuedOperation = () => Promise.resolve('queued');
      
      // Fill permits with fast operations
      const promise1 = bulkhead.execute(fastOperation);
      const promise2 = bulkhead.execute(fastOperation);
      
      // Queue another operation
      const promise3 = bulkhead.execute(queuedOperation);
      
      const results = await Promise.all([promise1, promise2, promise3]);
      expect(results).toEqual(['fast', 'fast', 'queued']);
    });
  });

  describe('Metrics', () => {
    test('should track active calls count', async () => {
      const slowOperation = createSlowOperation(300, 'success');
      
      const promise1 = bulkhead.execute(slowOperation);
      const promise2 = bulkhead.execute(slowOperation);
      
      await delay(100);
      
      const metrics = bulkhead.getMetrics();
      expect(metrics.activeCallsCount).toBe(2);
      expect(metrics.availablePermits).toBe(0);
      
      await Promise.all([promise1, promise2]);
      
      const finalMetrics = bulkhead.getMetrics();
      expect(finalMetrics.activeCallsCount).toBe(0);
      expect(finalMetrics.availablePermits).toBe(2);
    });

    test('should track rejected calls count', async () => {
      const slowOperation = createSlowOperation(1500, 'success');
      
      // Fill permits
      const promise1 = bulkhead.execute(slowOperation);
      const promise2 = bulkhead.execute(slowOperation);
      
      // Try to queue operation that will timeout
      const promise3 = bulkhead.execute(() => Promise.resolve('timeout'));
      
      await expect(promise3).rejects.toThrow();
      
      const metrics = bulkhead.getMetrics();
      expect(metrics.rejectedCallsCount).toBe(1);
      
      await Promise.all([promise1, promise2]);
    });
  });

  describe('Reset', () => {
    test('should reset to initial state', async () => {
      const slowOperation = createSlowOperation(500, 'success');
      
      // Start operations
      const promise1 = bulkhead.execute(slowOperation);
      const promise2 = bulkhead.execute(slowOperation);
      
      await delay(100);
      
      // Reset should reject waiting operations and restore permits
      bulkhead.reset();
      
      const metrics = bulkhead.getMetrics();
      expect(metrics.activeCallsCount).toBe(0);
      expect(metrics.queuedCallsCount).toBe(0);
      expect(metrics.rejectedCallsCount).toBe(0);
      expect(metrics.availablePermits).toBe(2);
      
      // Cleanup ongoing operations
      try {
        await Promise.all([promise1, promise2]);
      } catch (e) {
        // Operations may fail due to reset
      }
    });

    test('should handle queue entry rejection during timeout', async () => {
      // Fill up concurrent slots
      const slowOperation = createSlowOperation(2000, 'success');
      const promise1 = bulkhead.execute(slowOperation);
      const promise2 = bulkhead.execute(slowOperation);
      
      // Wait for operations to start
      await delay(100);
      
      // Add operation to queue with short timeout
      const fastFailingBulkhead = new Bulkhead({
        maxConcurrentCalls: 2,
        maxWaitTime: 200
      });
      
      const promise3 = fastFailingBulkhead.execute(slowOperation);
      const promise4 = fastFailingBulkhead.execute(slowOperation);
      
      // This should be queued and timeout
      const promise5 = fastFailingBulkhead.execute(() => Promise.resolve('queued'));
      
      try {
        await promise5;
        fail('Should have thrown queue timeout error');
      } catch (error) {
        expect(error.message).toBe('Bulkhead: Request timed out in queue');
      }
      
      // Cleanup
      fastFailingBulkhead.reset();
      try {
        await Promise.all([promise1, promise2, promise3, promise4]);
      } catch (e) {
        // Operations may fail due to reset
      }
    });

    test('should handle cleanupQueue method', async () => {
      const bh = new Bulkhead({
        maxConcurrentCalls: 1,
        maxWaitTime: 100
      });
      
      // Fill up the concurrent slot
      const slowOperation = createSlowOperation(500, 'success');
      const promise1 = bh.execute(slowOperation);
      
      // Wait for operation to start
      await delay(50);
      
      // Add to queue
      const promise2 = bh.execute(() => Promise.resolve('queued'));
      
      // Wait for queue timeout
      await delay(150);
      
      // Manually trigger cleanup (this tests the cleanupQueue method)
      bh.cleanupQueue();
      
      try {
        await promise2;
        fail('Should have thrown queue timeout error');
      } catch (error) {
        expect(error.message).toBe('Bulkhead: Request timed out in queue');
      }
      
      // Cleanup
      bh.reset();
      try {
        await promise1;
      } catch (e) {
        // Operation may fail due to reset
      }
    });

    test('should handle executeOperation with error', async () => {
      const errorOperation = () => Promise.reject(new Error('Test error'));
      
      try {
        await bulkhead.execute(errorOperation);
        fail('Should have thrown error');
      } catch (error) {
        expect(error.message).toBe('Test error');
      }
      
      // Check that permit was released
      const metrics = bulkhead.getMetrics();
      expect(metrics.availablePermits).toBe(2);
    });

    test('should handle queue entry reject callback (lines 46-47)', async () => {
      // Fill up concurrent slots
      const slowOperation = createSlowOperation(1000, 'success');
      const promise1 = bulkhead.execute(slowOperation);
      const promise2 = bulkhead.execute(slowOperation);
      
      await delay(50); // Let operations start
      
      // Queue a third operation
      const promise3 = bulkhead.execute(() => Promise.resolve('queued'));
      
      await delay(50); // Let it get queued
      
      // Check that it's queued
      let metrics = bulkhead.getMetrics();
      expect(metrics.queuedCallsCount).toBe(1);
      
      // Now reset the bulkhead, which should trigger the reject callback in the queue entry
      bulkhead.reset();
      
      // The queued operation should be rejected with "Reset called" error
      try {
        await promise3;
        fail('Should have thrown reset error');
      } catch (error) {
        expect(error.message).toBe('Bulkhead: Reset called');
      }
      
      // Verify queue was cleared and count decremented
      metrics = bulkhead.getMetrics();
      expect(metrics.queuedCallsCount).toBe(0);
      
      // Cleanup ongoing operations
      try {
        await Promise.all([promise1, promise2]);
      } catch (e) {
        // Operations may fail due to reset
      }
    });

    test('should handle queue entry with various reject scenarios (lines 136-142)', async () => {
      const bh = new Bulkhead({
        maxConcurrentCalls: 1,
        maxWaitTime: 200
      });
      
      // Fill up the concurrent slot
      const slowOperation = createSlowOperation(1000, 'success');
      const promise1 = bh.execute(slowOperation);
      
      await delay(50); // Let operation start
      
      // Add multiple operations to queue
      const promise2 = bh.execute(() => Promise.resolve('queued1'));
      const promise3 = bh.execute(() => Promise.resolve('queued2'));
      
      await delay(50); // Let them get queued
      
      // Verify they are queued
      let metrics = bh.getMetrics();
      expect(metrics.queuedCallsCount).toBe(2);
      
      // Wait for queue timeout to trigger cleanup
      await delay(250); // Wait longer than maxWaitTime (200ms)
      
      // Both queued operations should fail with timeout
      try {
        await promise2;
        fail('Should have thrown timeout error');
      } catch (error) {
        expect(error.message).toBe('Bulkhead: Request timed out in queue');
      }
      
      try {
        await promise3;
        fail('Should have thrown timeout error');
      } catch (error) {
        expect(error.message).toBe('Bulkhead: Request timed out in queue');
      }
      
      // Verify queue was cleaned up and rejected count increased
      metrics = bh.getMetrics();
      expect(metrics.queuedCallsCount).toBe(0);
      expect(metrics.rejectedCallsCount).toBe(2);
      
      // Cleanup
      bh.reset();
      try {
        await promise1;
      } catch (e) {
        // Operation may fail due to reset
      }
    });

    test('should cover reset method with waiting queue (line 152)', async () => {
      // Fill up concurrent slots
      const slowOperation = createSlowOperation(1000, 'success');
      const promise1 = bulkhead.execute(slowOperation);
      const promise2 = bulkhead.execute(slowOperation);
      
      await delay(50); // Let operations start
      
      // Add operations to waiting queue
      const promise3 = bulkhead.execute(() => Promise.resolve('queued1'));
      const promise4 = bulkhead.execute(() => Promise.resolve('queued2'));
      
      await delay(50); // Let them get queued
      
      // Verify queue has entries
      let metrics = bulkhead.getMetrics();
      expect(metrics.queuedCallsCount).toBe(2);
      
      // Reset should reject all waiting requests (line 152: entry.reject)
      bulkhead.reset();
      
      // All queued operations should be rejected
      try {
        await promise3;
        fail('Should have thrown reset error');
      } catch (error) {
        expect(error.message).toBe('Bulkhead: Reset called');
      }
      
      try {
        await promise4;
        fail('Should have thrown reset error');
      } catch (error) {
        expect(error.message).toBe('Bulkhead: Reset called');
      }
      
      // Verify all state was reset
      metrics = bulkhead.getMetrics();
      expect(metrics.activeCallsCount).toBe(0);
      expect(metrics.queuedCallsCount).toBe(0);
      expect(metrics.rejectedCallsCount).toBe(0);
      expect(metrics.availablePermits).toBe(2);
      
      // Cleanup ongoing operations
      try {
        await Promise.all([promise1, promise2]);
      } catch (e) {
        // Operations may fail due to reset
      }
    });
  });
});