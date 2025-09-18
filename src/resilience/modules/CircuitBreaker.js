/**
 * Circuit Breaker States
 */
const CircuitState = {
  CLOSED: 'CLOSED',
  OPEN: 'OPEN',
  HALF_OPEN: 'HALF_OPEN'
};

/**
 * CircuitBreaker class implementation
 * Prevents cascading failures by tracking failure rates and opening the circuit when thresholds are exceeded
 */
class CircuitBreaker {
  /**
   * Create a CircuitBreaker instance
   * @param {Object} config - Configuration options
   * @param {number} config.failureThreshold - Number of failures before opening circuit (default: 5)
   * @param {number} config.successThreshold - Number of successes needed to close circuit from half-open (default: 3)
   * @param {number} config.timeout - Time in ms to wait before attempting to close circuit (default: 60000)
   * @param {number} config.monitoringPeriod - Time window for monitoring failures (default: 300000)
   */
  constructor(config = {}) {
    this.config = {
      failureThreshold: config.failureThreshold || 5,
      successThreshold: config.successThreshold || 3,
      timeout: config.timeout || 60000, // 60 seconds
      monitoringPeriod: config.monitoringPeriod || 300000, // 5 minutes
      ...config
    };

    this.state = CircuitState.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.rejectedCount = 0;
    this.lastFailureTime = null;
    this.nextAttemptTime = 0;
  }

  /**
   * Execute an operation with circuit breaker protection
   * @param {Function} operation - Async function to execute
   * @returns {Promise} - Result of the operation
   */
  async execute(operation) {
    if (this.state === CircuitState.OPEN) {
      if (Date.now() < this.nextAttemptTime) {
        this.rejectedCount++;
        throw new Error('Circuit breaker is OPEN');
      } else {
        this.state = CircuitState.HALF_OPEN;
        this.successCount = 0;
      }
    }

    try {
      const result = await operation();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  /**
   * Handle successful operation
   * @private
   */
  onSuccess() {
    this.failureCount = 0;
    
    if (this.state === CircuitState.HALF_OPEN) {
      this.successCount++;
      if (this.successCount >= this.config.successThreshold) {
        this.state = CircuitState.CLOSED;
        this.successCount = 0;
      }
    }
  }

  /**
   * Handle failed operation
   * @private
   */
  onFailure() {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (this.state === CircuitState.HALF_OPEN) {
      this.state = CircuitState.OPEN;
      this.nextAttemptTime = Date.now() + this.config.timeout;
    } else if (this.failureCount >= this.config.failureThreshold) {
      this.state = CircuitState.OPEN;
      this.nextAttemptTime = Date.now() + this.config.timeout;
    }
  }

  /**
   * Get circuit breaker metrics
   * @returns {Object} Current metrics
   */
  getMetrics() {
    return {
      failureCount: this.failureCount,
      successCount: this.successCount,
      rejectedCount: this.rejectedCount,
      state: this.state,
      lastFailureTime: this.lastFailureTime
    };
  }

  /**
   * Reset circuit breaker to initial state
   */
  reset() {
    this.state = CircuitState.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.rejectedCount = 0;
    this.lastFailureTime = null;
    this.nextAttemptTime = 0;
  }

  /**
   * Force circuit breaker to open state
   */
  forceOpen() {
    this.state = CircuitState.OPEN;
    this.nextAttemptTime = Date.now() + this.config.timeout;
  }

  /**
   * Force circuit breaker to closed state
   */
  forceClose() {
    this.state = CircuitState.CLOSED;
    this.failureCount = 0;
    this.nextAttemptTime = 0;
  }
}

module.exports = { CircuitBreaker, CircuitState };