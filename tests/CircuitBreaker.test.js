const { CircuitBreaker, CircuitState } = require('../src/resilience/modules/CircuitBreaker');

describe('CircuitBreaker', () => {
  let circuitBreaker;

  beforeEach(() => {
    circuitBreaker = new CircuitBreaker({
      failureThreshold: 3,
      successThreshold: 2,
      timeout: 1000
    });
  });

  afterEach(() => {
    circuitBreaker.reset();
  });

  // Helper function
  const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  describe('Constructor', () => {
    test('should create circuit breaker with default config', () => {
      const cb = new CircuitBreaker();
      expect(cb.getMetrics().state).toBe(CircuitState.CLOSED);
    });

    test('should create circuit breaker with custom config', () => {
      const cb = new CircuitBreaker({ failureThreshold: 5 });
      expect(cb.config.failureThreshold).toBe(5);
    });
  });

  describe('Execute operation', () => {
    test('should execute successful operation', async () => {
      const operation = () => Promise.resolve('success');
      const result = await circuitBreaker.execute(operation);
      expect(result).toBe('success');
      expect(circuitBreaker.getMetrics().state).toBe(CircuitState.CLOSED);
    });

    test('should handle failed operation', async () => {
      const operation = () => Promise.reject(new Error('failure'));
      
      await expect(circuitBreaker.execute(operation)).rejects.toThrow('failure');
      expect(circuitBreaker.getMetrics().failureCount).toBe(1);
    });

    test('should open circuit after failure threshold', async () => {
      const operation = () => Promise.reject(new Error('failure'));
      
      // Fail 3 times (threshold)
      for (let i = 0; i < 3; i++) {
        await expect(circuitBreaker.execute(operation)).rejects.toThrow('failure');
      }
      
      expect(circuitBreaker.getMetrics().state).toBe(CircuitState.OPEN);
      
      // Next call should be rejected immediately
      await expect(circuitBreaker.execute(operation)).rejects.toThrow('Circuit breaker is OPEN');
    });

    test('should transition to half-open after timeout', async () => {
      const failingOperation = () => Promise.reject(new Error('failure'));
      const successOperation = () => Promise.resolve('success');
      
      // Open the circuit
      for (let i = 0; i < 3; i++) {
        await expect(circuitBreaker.execute(failingOperation)).rejects.toThrow('failure');
      }
      
      expect(circuitBreaker.getMetrics().state).toBe(CircuitState.OPEN);
      
      // Wait for timeout
      await delay(1100);
      
      // Should transition to half-open and allow operation
      const result = await circuitBreaker.execute(successOperation);
      expect(result).toBe('success');
    });

    test('should close circuit after successful threshold in half-open', async () => {
      const failingOperation = () => Promise.reject(new Error('failure'));
      const successOperation = () => Promise.resolve('success');
      
      // Open the circuit
      for (let i = 0; i < 3; i++) {
        await expect(circuitBreaker.execute(failingOperation)).rejects.toThrow('failure');
      }
      
      // Wait for timeout and transition to half-open
      await delay(1100);
      
      // Execute successful operations (threshold = 2)
      await circuitBreaker.execute(successOperation);
      await circuitBreaker.execute(successOperation);
      
      expect(circuitBreaker.getMetrics().state).toBe(CircuitState.CLOSED);
    });
  });

  describe('Metrics', () => {
    test('should track failure count', async () => {
      const operation = () => Promise.reject(new Error('failure'));
      
      await expect(circuitBreaker.execute(operation)).rejects.toThrow();
      await expect(circuitBreaker.execute(operation)).rejects.toThrow();
      
      const metrics = circuitBreaker.getMetrics();
      expect(metrics.failureCount).toBe(2);
    });

    test('should track rejected count when circuit is open', async () => {
      const operation = () => Promise.reject(new Error('failure'));
      
      // Open the circuit
      for (let i = 0; i < 3; i++) {
        await expect(circuitBreaker.execute(operation)).rejects.toThrow('failure');
      }
      
      // Try more operations (should be rejected)
      await expect(circuitBreaker.execute(operation)).rejects.toThrow('Circuit breaker is OPEN');
      await expect(circuitBreaker.execute(operation)).rejects.toThrow('Circuit breaker is OPEN');
      
      const metrics = circuitBreaker.getMetrics();
      expect(metrics.rejectedCount).toBe(2);
    });
  });

  describe('Control methods', () => {
    test('should reset to initial state', async () => {
      const operation = () => Promise.reject(new Error('failure'));
      
      // Create some failures
      await expect(circuitBreaker.execute(operation)).rejects.toThrow();
      await expect(circuitBreaker.execute(operation)).rejects.toThrow();
      
      circuitBreaker.reset();
      
      const metrics = circuitBreaker.getMetrics();
      expect(metrics.state).toBe(CircuitState.CLOSED);
      expect(metrics.failureCount).toBe(0);
      expect(metrics.rejectedCount).toBe(0);
    });

    test('should force open state', () => {
      circuitBreaker.forceOpen();
      expect(circuitBreaker.getMetrics().state).toBe(CircuitState.OPEN);
    });

    test('should force close state', async () => {
      const operation = () => Promise.reject(new Error('failure'));
      
      // Open the circuit
      for (let i = 0; i < 3; i++) {
        await expect(circuitBreaker.execute(operation)).rejects.toThrow('failure');
      }
      
      circuitBreaker.forceClose();
      expect(circuitBreaker.getMetrics().state).toBe(CircuitState.CLOSED);
    });
  });

  describe('HALF_OPEN to OPEN transition', () => {
  test('should transition from HALF_OPEN to OPEN on failure', async () => {
    // Create a fresh circuit breaker to avoid interference
    const testCircuitBreaker = new CircuitBreaker({
      failureThreshold: 3,
      successThreshold: 2,
      timeout: 500 // Shorter timeout for testing
    });
    
    const failingOperation = () => Promise.reject(new Error('failure'));
    
    // First, make circuit OPEN - force it quickly
    for (let i = 0; i < 3; i++) {
      try {
        await testCircuitBreaker.execute(failingOperation);
      } catch (error) {
        // Expected to fail
      }
    }
    
    // Force the circuit to OPEN state
    testCircuitBreaker.forceOpen();
    expect(testCircuitBreaker.getMetrics().state).toBe(CircuitState.OPEN);
    
    // Wait for timeout to transition to HALF_OPEN
    await delay(600);
    
    // Check state after timeout - should allow attempt
    try {
      await testCircuitBreaker.execute(failingOperation);
    } catch (error) {
      // Expected to fail, and should now be back to OPEN
    }
    
    expect(testCircuitBreaker.getMetrics().state).toBe(CircuitState.OPEN);
  });

  test('should set nextAttemptTime when transitioning to OPEN from HALF_OPEN', async () => {
    // Create a fresh circuit breaker to avoid interference
    const testCircuitBreaker = new CircuitBreaker({
      failureThreshold: 3,
      successThreshold: 2,
      timeout: 500 // Shorter timeout for testing
    });
    
    const failingOperation = () => Promise.reject(new Error('failure'));
    
    // Force circuit to OPEN state
    testCircuitBreaker.forceOpen();
    expect(testCircuitBreaker.getMetrics().state).toBe(CircuitState.OPEN);
    
    // Wait for timeout to transition to HALF_OPEN
    await delay(600);
    
    const beforeFailure = Date.now();
    
    // Fail in HALF_OPEN state
    try {
      await testCircuitBreaker.execute(failingOperation);
    } catch (error) {
      // Expected to fail
    }
    
    expect(testCircuitBreaker.getMetrics().state).toBe(CircuitState.OPEN);
    
    // Check that nextAttemptTime was set correctly (access directly since it's not in metrics)
    expect(testCircuitBreaker.nextAttemptTime).toBeGreaterThan(beforeFailure);
    expect(testCircuitBreaker.nextAttemptTime).toBeLessThanOrEqual(beforeFailure + 500 + 100); // Allow some margin
  });
  });
});