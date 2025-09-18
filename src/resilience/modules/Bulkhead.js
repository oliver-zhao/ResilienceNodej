/**
 * Bulkhead class implementation
 * Isolates resources by limiting concurrent executions using semaphore pattern
 */
class Bulkhead {
  /**
   * Create a Bulkhead instance
   * @param {Object} config - Configuration options
   * @param {number} config.maxConcurrentCalls - Maximum number of concurrent calls (default: 10)
   * @param {number} config.maxWaitTime - Maximum time to wait in queue in ms (default: 5000)
   */
  constructor(config = {}) {
    this.config = {
      maxConcurrentCalls: config.maxConcurrentCalls || 10,
      maxWaitTime: config.maxWaitTime || 5000, // 5 seconds
      ...config
    };

    this.permits = this.config.maxConcurrentCalls;
    this.activeCallsCount = 0;
    this.queuedCallsCount = 0;
    this.rejectedCallsCount = 0;
    this.waitingQueue = [];
  }

  /**
   * Execute an operation with bulkhead protection
   * @param {Function} operation - Async function to execute
   * @returns {Promise} - Result of the operation
   */
  async execute(operation) {
    return new Promise((resolve, reject) => {
      if (this.permits > 0) {
        // Execute immediately
        this.acquirePermit();
        this.executeOperation(operation, resolve, reject);
      } else {
        // Queue the request
        this.queuedCallsCount++;
        const queueEntry = {
          resolve: (value) => {
            this.queuedCallsCount--;
            this.executeOperation(operation, resolve, reject);
          },
          reject: (reason) => {
            this.queuedCallsCount--;
            reject(reason);
          },
          timestamp: Date.now()
        };

        this.waitingQueue.push(queueEntry);

        // Set timeout for queued request
        setTimeout(() => {
          const index = this.waitingQueue.indexOf(queueEntry);
          if (index !== -1) {
            this.waitingQueue.splice(index, 1);
            this.queuedCallsCount--;
            this.rejectedCallsCount++;
            reject(new Error('Bulkhead: Request timed out in queue'));
          }
        }, this.config.maxWaitTime);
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
    } finally {
      this.releasePermit();
    }
  }

  /**
   * Acquire a permit for execution
   * @private
   */
  acquirePermit() {
    if (this.permits > 0) {
      this.permits--;
      this.activeCallsCount++;
    }
  }

  /**
   * Release a permit after execution
   * @private
   */
  releasePermit() {
    this.permits++;
    this.activeCallsCount--;

    // Process waiting queue
    if (this.waitingQueue.length > 0 && this.permits > 0) {
      const queueEntry = this.waitingQueue.shift();
      if (queueEntry) {
        this.acquirePermit();
        queueEntry.resolve(null);
      }
    }
  }

  /**
   * Get bulkhead metrics
   * @returns {Object} Current metrics
   */
  getMetrics() {
    return {
      availablePermits: this.permits,
      maxConcurrentCalls: this.config.maxConcurrentCalls,
      activeCallsCount: this.activeCallsCount,
      queuedCallsCount: this.queuedCallsCount,
      rejectedCallsCount: this.rejectedCallsCount
    };
  }

  /**
   * Clean up expired queue entries
   * @private
   */
  cleanupQueue() {
    const now = Date.now();
    this.waitingQueue = this.waitingQueue.filter(entry => {
      if (now - entry.timestamp > this.config.maxWaitTime) {
        this.queuedCallsCount--;
        this.rejectedCallsCount++;
        entry.reject(new Error('Bulkhead: Request timed out in queue'));
        return false;
      }
      return true;
    });
  }

  /**
   * Reset bulkhead to initial state
   */
  reset() {
    // Reject all waiting requests
    this.waitingQueue.forEach(entry => {
      entry.reject(new Error('Bulkhead: Reset called'));
    });
    
    this.waitingQueue = [];
    this.permits = this.config.maxConcurrentCalls;
    this.activeCallsCount = 0;
    this.queuedCallsCount = 0;
    this.rejectedCallsCount = 0;
  }
}

module.exports = { Bulkhead };