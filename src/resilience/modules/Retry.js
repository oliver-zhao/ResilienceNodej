/**
 * Retry delay strategies
 */
const RetryDelayStrategy = {
  FIXED: 'FIXED',
  EXPONENTIAL_BACKOFF: 'EXPONENTIAL_BACKOFF',
  LINEAR_BACKOFF: 'LINEAR_BACKOFF'
};

/**
 * Retry class implementation
 * Provides configurable retry logic with different delay strategies
 */
class Retry {
  /**
   * Create a Retry instance
   * @param {Object} config - Configuration options
   * @param {number} config.maxAttempts - Maximum number of retry attempts (default: 3)
   * @param {string} config.delayStrategy - Delay strategy to use (default: EXPONENTIAL_BACKOFF)
   * @param {number} config.baseDelay - Base delay in ms (default: 1000)
   * @param {number} config.maxDelay - Maximum delay in ms (default: 30000)
   * @param {number} config.multiplier - Multiplier for exponential backoff (default: 2)
   * @param {boolean} config.jitter - Whether to add random jitter (default: true)
   * @param {Function} config.retryOnException - Function to determine if exception should trigger retry
   * @param {Function} config.retryOnResult - Function to determine if result should trigger retry
   */
  constructor(config = {}) {
    this.config = {
      maxAttempts: config.maxAttempts || 3,
      delayStrategy: config.delayStrategy || RetryDelayStrategy.EXPONENTIAL_BACKOFF,
      baseDelay: config.baseDelay || 1000, // 1 second
      maxDelay: config.maxDelay || 30000, // 30 seconds
      multiplier: config.multiplier || 2,
      jitter: config.jitter !== undefined ? config.jitter : true,
      retryOnException: config.retryOnException || this.defaultRetryOnException,
      retryOnResult: config.retryOnResult,
      ...config
    };

    this.metrics = {
      numberOfSuccessfulCallsWithoutRetryAttempt: 0,
      numberOfSuccessfulCallsWithRetryAttempt: 0,
      numberOfFailedCallsWithoutRetryAttempt: 0,
      numberOfFailedCallsWithRetryAttempt: 0
    };
  }

  /**
   * Execute an operation with retry protection
   * @param {Function} operation - Async function to execute
   * @returns {Promise} - Result of the operation
   */
  async execute(operation) {
    let lastError;
    let attempt = 0;
    let hasRetried = false;

    while (attempt < this.config.maxAttempts) {
      try {
        const result = await operation();
        
        // Check if we should retry based on result
        if (this.config.retryOnResult && this.config.retryOnResult(result)) {
          if (attempt === this.config.maxAttempts - 1) {
            // Last attempt, record failure
            if (hasRetried) {
              this.metrics.numberOfFailedCallsWithRetryAttempt++;
            } else {
              this.metrics.numberOfFailedCallsWithoutRetryAttempt++;
            }
            throw new Error(`Retry exhausted after ${this.config.maxAttempts} attempts. Last result: ${JSON.stringify(result)}`);
          }
          
          hasRetried = true;
          attempt++;
          await this.delay(attempt);
          continue;
        }

        // Success case
        if (hasRetried) {
          this.metrics.numberOfSuccessfulCallsWithRetryAttempt++;
        } else {
          this.metrics.numberOfSuccessfulCallsWithoutRetryAttempt++;
        }
        
        return result;
      } catch (error) {
        lastError = error;
        
        // Check if we should retry based on exception
        if (!this.config.retryOnException(error)) {
          // Don't retry this exception
          if (hasRetried) {
            this.metrics.numberOfFailedCallsWithRetryAttempt++;
          } else {
            this.metrics.numberOfFailedCallsWithoutRetryAttempt++;
          }
          throw error;
        }

        if (attempt === this.config.maxAttempts - 1) {
          // Last attempt, record failure
          if (hasRetried) {
            this.metrics.numberOfFailedCallsWithRetryAttempt++;
          } else {
            this.metrics.numberOfFailedCallsWithoutRetryAttempt++;
          }
          const errorMessage = error instanceof Error ? error.message : String(error);
          throw new Error(`Retry exhausted after ${this.config.maxAttempts} attempts. Last error: ${errorMessage}`);
        }

        hasRetried = true;
        attempt++;
        await this.delay(attempt);
      }
    }

    throw lastError;
  }

  /**
   * Calculate and wait for delay before next retry
   * @param {number} attempt - Current attempt number
   * @private
   */
  async delay(attempt) {
    let delay = this.calculateDelay(attempt);
    
    if (this.config.jitter) {
      delay = this.addJitter(delay);
    }
    
    delay = Math.min(delay, this.config.maxDelay);
    
    return new Promise(resolve => setTimeout(resolve, delay));
  }

  /**
   * Calculate delay based on strategy
   * @param {number} attempt - Current attempt number
   * @returns {number} Delay in milliseconds
   * @private
   */
  calculateDelay(attempt) {
    switch (this.config.delayStrategy) {
      case RetryDelayStrategy.FIXED:
        return this.config.baseDelay;
      
      case RetryDelayStrategy.LINEAR_BACKOFF:
        return this.config.baseDelay * attempt;
      
      case RetryDelayStrategy.EXPONENTIAL_BACKOFF:
      default:
        return this.config.baseDelay * Math.pow(this.config.multiplier, attempt - 1);
    }
  }

  /**
   * Add random jitter to delay
   * @param {number} delay - Base delay
   * @returns {number} Delay with jitter
   * @private
   */
  addJitter(delay) {
    // Add random jitter between 0% and 25% of the delay
    const jitterRange = delay * 0.25;
    const jitter = Math.random() * jitterRange;
    return delay + jitter;
  }

  /**
   * Default retry logic for exceptions
   * @param {Error} error - The error to evaluate
   * @returns {boolean} Whether to retry
   * @private
   */
  defaultRetryOnException(error) {
    // Default retry logic - retry on network errors, timeouts, and 5xx status codes
    if (error.code === 'ENOTFOUND' || 
        error.code === 'ECONNREFUSED' || 
        error.code === 'ETIMEDOUT' ||
        error.code === 'ECONNRESET') {
      return true;
    }
    
    if (error.response && error.response.status >= 500) {
      return true;
    }
    
    if (error.message && error.message.includes('timeout')) {
      return true;
    }
    
    return false;
  }

  /**
   * Get retry metrics
   * @returns {Object} Current metrics
   */
  getMetrics() {
    return { ...this.metrics };
  }

  /**
   * Reset retry metrics
   */
  reset() {
    this.metrics = {
      numberOfSuccessfulCallsWithoutRetryAttempt: 0,
      numberOfSuccessfulCallsWithRetryAttempt: 0,
      numberOfFailedCallsWithoutRetryAttempt: 0,
      numberOfFailedCallsWithRetryAttempt: 0
    };
  }

  /**
   * Create retry instance with default settings
   * @returns {Retry} New retry instance
   */
  static ofDefaults() {
    return new Retry();
  }

  /**
   * Create retry instance with exponential backoff
   * @param {number} maxAttempts - Maximum attempts
   * @param {number} baseDelay - Base delay in ms
   * @returns {Retry} New retry instance
   */
  static ofExponentialBackoff(maxAttempts = 3, baseDelay = 1000) {
    return new Retry({
      maxAttempts,
      delayStrategy: RetryDelayStrategy.EXPONENTIAL_BACKOFF,
      baseDelay
    });
  }

  /**
   * Create retry instance with fixed delay
   * @param {number} maxAttempts - Maximum attempts
   * @param {number} delay - Fixed delay in ms
   * @returns {Retry} New retry instance
   */
  static ofFixedDelay(maxAttempts = 3, delay = 1000) {
    return new Retry({
      maxAttempts,
      delayStrategy: RetryDelayStrategy.FIXED,
      baseDelay: delay
    });
  }
}

module.exports = { Retry, RetryDelayStrategy };