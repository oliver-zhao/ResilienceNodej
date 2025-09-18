/**
 * RateLimiter class implementation
 * Controls the rate of requests using token bucket algorithm
 */
class RateLimiter {
  /**
   * Create a RateLimiter instance
   * @param {Object} config - Configuration options
   * @param {number} config.limitForPeriod - Number of permits per period (default: 10)
   * @param {number} config.limitRefreshPeriod - Period duration in ms (default: 1000)
   * @param {number} config.timeoutDuration - Max wait time for permit in ms (default: 5000)
   */
  constructor(config = {}) {
    this.config = {
      limitForPeriod: config.limitForPeriod || 10,
      limitRefreshPeriod: config.limitRefreshPeriod || 1000, // 1 second
      timeoutDuration: config.timeoutDuration || 5000, // 5 seconds
      ...config
    };
    
    this.tokens = this.config.limitForPeriod;
    this.lastRefillTime = Date.now();
    this.waitingQueue = [];
    this.refillTimer = null;
    
    // Start token refill timer
    this.startRefillTimer();
  }

  /**
   * Execute an operation with rate limiting protection
   * @param {Function} operation - Async function to execute
   * @returns {Promise} - Result of the operation
   */
  async execute(operation) {
    return new Promise((resolve, reject) => {
      this.refillTokens();
      
      if (this.tokens > 0) {
        // Execute immediately
        this.tokens--;
        this.executeOperation(operation, resolve, reject);
      } else {
        // Queue the request
        const queueEntry = {
          resolve: (value) => {
            this.executeOperation(operation, resolve, reject);
          },
          reject,
          timestamp: Date.now()
        };

        this.waitingQueue.push(queueEntry);

        // Set timeout for queued request
        setTimeout(() => {
          const index = this.waitingQueue.indexOf(queueEntry);
          if (index !== -1) {
            this.waitingQueue.splice(index, 1);
            reject(new Error('RateLimiter: Request timed out'));
          }
        }, this.config.timeoutDuration);
      }
    });
  }

  /**
   * Execute the actual operation
   * @param {Function} operation - The operation to execute
   * @param {Function} resolve - Promise resolve function
   * @param {Function} reject - Promise reject function
   * @private
   */
  async executeOperation(operation, resolve, reject) {
    try {
      const result = await operation();
      resolve(result);
    } catch (error) {
      reject(error);
    }
  }

  /**
   * Refill tokens based on elapsed time
   * @private
   */
  refillTokens() {
    const now = Date.now();
    const timePassed = now - this.lastRefillTime;
    
    if (timePassed >= this.config.limitRefreshPeriod) {
      const periodsElapsed = Math.floor(timePassed / this.config.limitRefreshPeriod);
      const tokensToAdd = periodsElapsed * this.config.limitForPeriod;
      
      this.tokens = Math.min(this.tokens + tokensToAdd, this.config.limitForPeriod);
      this.lastRefillTime = now;
      
      // Process waiting queue
      this.processWaitingQueue();
    }
  }

  /**
   * Process waiting queue when tokens are available
   * @private
   */
  processWaitingQueue() {
    while (this.waitingQueue.length > 0 && this.tokens > 0) {
      const queueEntry = this.waitingQueue.shift();
      if (queueEntry) {
        this.tokens--;
        queueEntry.resolve(null);
      }
    }
  }

  /**
   * Start periodic token refill timer
   * @private
   */
  startRefillTimer() {
    if (this.refillTimer) {
      clearInterval(this.refillTimer);
    }
    this.refillTimer = setInterval(() => {
      this.refillTokens();
    }, this.config.limitRefreshPeriod / 4); // Check 4 times per period for smoother operation
    
    // Prevent timer from keeping process alive in tests
    if (this.refillTimer && typeof this.refillTimer.unref === 'function') {
      this.refillTimer.unref();
    }
  }

  /**
   * Get rate limiter metrics
   * @returns {Object} Current metrics
   */
  getMetrics() {
    this.refillTokens();
    return {
      availablePermissions: this.tokens,
      numberOfWaitingThreads: this.waitingQueue.length,
      limitForPeriod: this.config.limitForPeriod,
      limitRefreshPeriod: this.config.limitRefreshPeriod
    };
  }

  /**
   * Get the wait time for the next available permit
   * @returns {number} Wait time in milliseconds
   */
  getWaitTime() {
    if (this.tokens > 0) {
      return 0;
    }
    
    const now = Date.now();
    const timeSinceLastRefill = now - this.lastRefillTime;
    const timeUntilNextRefill = this.config.limitRefreshPeriod - timeSinceLastRefill;
    
    return Math.max(0, timeUntilNextRefill);
  }

  /**
   * Try to acquire a permit immediately
   * @returns {boolean} True if permit was acquired, false otherwise
   */
  tryAcquire() {
    this.refillTokens();
    if (this.tokens > 0) {
      this.tokens--;
      return true;
    }
    return false;
  }

  /**
   * Reset rate limiter to initial state
   */
  reset() {
    // Reject all waiting requests
    this.waitingQueue.forEach(entry => {
      entry.reject(new Error('RateLimiter: Reset called'));
    });
    
    this.waitingQueue = [];
    this.tokens = this.config.limitForPeriod;
    this.lastRefillTime = Date.now();
    
    // Clear timer
    if (this.refillTimer) {
      clearInterval(this.refillTimer);
      this.refillTimer = null;
    }
  }
}

module.exports = { RateLimiter };