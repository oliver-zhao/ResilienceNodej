/**
 * TimeLimiter class implementation
 * Enforces execution timeouts using Promise-based cancellation
 */
class TimeLimiter {
  /**
   * Create a TimeLimiter instance
   * @param {Object} config - Configuration options
   * @param {number} config.timeoutDuration - Timeout duration in ms (default: 5000)
   * @param {boolean} config.cancelRunningFuture - Whether to attempt cancellation (default: true)
   */
  constructor(config = {}) {
    this.config = {
      timeoutDuration: config.timeoutDuration || 5000, // 5 seconds
      cancelRunningFuture: config.cancelRunningFuture !== undefined ? config.cancelRunningFuture : true,
      ...config
    };

    this.metrics = {
      numberOfSuccessfulCalls: 0,
      numberOfFailedCalls: 0,
      numberOfTimeouts: 0
    };
  }

  /**
   * Execute an operation with timeout protection
   * @param {Function} operation - Async function to execute
   * @returns {Promise} - Result of the operation or timeout error
   */
  async execute(operation) {
    return new Promise(async (resolve, reject) => {
      let timeoutId;
      let isCompleted = false;
      
      // Create timeout promise
      const timeoutPromise = new Promise((_, timeoutReject) => {
        timeoutId = setTimeout(() => {
          if (!isCompleted) {
            isCompleted = true;
            this.metrics.numberOfTimeouts++;
            timeoutReject(new Error(`TimeLimiter: Operation timed out after ${this.config.timeoutDuration}ms`));
          }
        }, this.config.timeoutDuration);
      });

      // Create operation promise
      const operationPromise = new Promise(async (operationResolve, operationReject) => {
        try {
          const result = await operation();
          if (!isCompleted) {
            isCompleted = true;
            clearTimeout(timeoutId);
            this.metrics.numberOfSuccessfulCalls++;
            operationResolve(result);
          }
        } catch (error) {
          if (!isCompleted) {
            isCompleted = true;
            clearTimeout(timeoutId);
            this.metrics.numberOfFailedCalls++;
            operationReject(error);
          }
        }
      });

      try {
        // Race between operation and timeout
        const result = await Promise.race([operationPromise, timeoutPromise]);
        resolve(result);
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Execute an operation with custom timeout
   * @param {Function} operation - Async function to execute
   * @param {number} customTimeout - Custom timeout in ms
   * @returns {Promise} - Result of the operation or timeout error
   */
  async executeWithTimeout(operation, customTimeout) {
    const originalTimeout = this.config.timeoutDuration;
    this.config.timeoutDuration = customTimeout;
    
    try {
      const result = await this.execute(operation);
      return result;
    } finally {
      this.config.timeoutDuration = originalTimeout;
    }
  }

  /**
   * Execute an operation and return a result with timeout information
   * @param {Function} operation - Async function to execute
   * @returns {Promise} - Result object with success/timeout info
   */
  async executeAndReturnWithTimeout(operation) {
    const startTime = Date.now();
    
    try {
      const result = await this.execute(operation);
      const duration = Date.now() - startTime;
      
      return {
        success: true,
        result: result,
        duration: duration,
        timedOut: false
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      const isTimeout = error.message.includes('timed out');
      
      return {
        success: false,
        error: error,
        duration: duration,
        timedOut: isTimeout
      };
    }
  }

  /**
   * Get time limiter metrics
   * @returns {Object} Current metrics
   */
  getMetrics() {
    return { ...this.metrics };
  }

  /**
   * Get the configured timeout duration
   * @returns {number} Timeout duration in milliseconds
   */
  getTimeoutDuration() {
    return this.config.timeoutDuration;
  }

  /**
   * Update the timeout duration
   * @param {number} newTimeout - New timeout duration in ms
   */
  setTimeoutDuration(newTimeout) {
    this.config.timeoutDuration = newTimeout;
  }

  /**
   * Reset time limiter metrics
   */
  reset() {
    this.metrics = {
      numberOfSuccessfulCalls: 0,
      numberOfFailedCalls: 0,
      numberOfTimeouts: 0
    };
  }

  /**
   * Create a TimeLimiter with specified timeout
   * @param {number} timeoutDuration - Timeout in milliseconds
   * @returns {TimeLimiter} New TimeLimiter instance
   */
  static of(timeoutDuration) {
    return new TimeLimiter({ timeoutDuration });
  }

  /**
   * Create a TimeLimiter with default settings
   * @returns {TimeLimiter} New TimeLimiter instance
   */
  static ofDefaults() {
    return new TimeLimiter();
  }
}

module.exports = { TimeLimiter };