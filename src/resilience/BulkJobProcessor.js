const { ResilienceHttpClient } = require('./client/ResilienceHttpClient');
const { RetryDelayStrategy } = require('./modules/Retry');

/**
 * Bulk Job Processor
 * Handles processing of large batches of items with TPS control and resilience patterns
 */
class BulkJobProcessor {
  constructor(config = {}) {
    this.config = {
      // TPS Control
      maxTPS: config.maxTPS || 10, // Maximum transactions per second
      batchSize: config.batchSize || 50, // Number of items to process in parallel
      
      // Resilience configuration
      resilienceConfig: config.resilienceConfig || this.getDefaultResilienceConfig(),
      
      // Job configuration
      retryFailedItems: config.retryFailedItems !== false, // Retry failed items by default
      maxRetries: config.maxRetries || 2,
      progressCallback: config.progressCallback || null,
      
      ...config
    };

    // Initialize resilience HTTP client
    this.httpClient = new ResilienceHttpClient(this.config.resilienceConfig);
    
    // Job state
    this.jobStats = {
      totalItems: 0,
      processedItems: 0,
      successfulItems: 0,
      failedItems: 0,
      retriedItems: 0,
      startTime: null,
      endTime: null,
      errors: []
    };
  }

  /**
   * Get default resilience configuration optimized for bulk processing
   */
  getDefaultResilienceConfig() {
    return {
      baseURL: 'http://localhost:3001',
      defaultHeaders: {
        'User-Agent': 'BulkJobProcessor/1.0',
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      
      // Circuit Breaker - more aggressive for bulk jobs
      circuitBreaker: {
        failureThreshold: 10,     // Open after 10 failures
        successThreshold: 5,      // Close after 5 successes
        timeout: 30000,          // Wait 30s before retry
        monitoringPeriod: 60000  // 1-minute monitoring window
      },
      
      // Bulkhead - control concurrent requests
      bulkhead: {
        maxConcurrentCalls: 20,  // Max 20 concurrent requests
        maxWaitTime: 10000       // Wait max 10s in queue
      },
      
      // Rate Limiter - aligned with TPS control
      rateLimiter: {
        limitForPeriod: 15,      // Allow 15 requests (buffer above maxTPS)
        limitRefreshPeriod: 1000, // Per 1 second
        timeoutDuration: 5000    // Wait max 5s for rate limit
      },
      
      // Retry - conservative for bulk operations
      retry: {
        maxAttempts: 3,
        delayStrategy: RetryDelayStrategy.EXPONENTIAL_BACKOFF,
        baseDelay: 500,          // Start with 500ms delay
        maxDelay: 5000,          // Max 5s delay
        multiplier: 2,
        jitter: true,
        retryOnException: (error) => {
          // Retry on network errors and 5xx status codes
          if (error.code === 'ENOTFOUND' || 
              error.code === 'ECONNREFUSED' || 
              error.code === 'ETIMEDOUT' ||
              error.code === 'ECONNRESET') {
            return true;
          }
          if (error.response && error.response.status >= 500) {
            return true;
          }
          return false;
        }
      },
      
      // Time Limiter - reasonable timeout for bulk operations
      timeLimiter: {
        timeoutDuration: 8000,   // 8s timeout per request
        cancelRunningFuture: true
      }
    };
  }

  /**
   * Process a bulk job with 1000+ items
   * @param {Array} items - Array of items to process
   * @param {Function} processFunction - Function to process each item
   * @returns {Object} Job results
   */
  async processBulkJob(items, processFunction) {
    console.log(`🚀 Starting bulk job with ${items.length} items`);
    console.log(`📊 Configuration: TPS=${this.config.maxTPS}, BatchSize=${this.config.batchSize}`);
    
    this.jobStats = {
      totalItems: items.length,
      processedItems: 0,
      successfulItems: 0,
      failedItems: 0,
      retriedItems: 0,
      startTime: Date.now(),
      endTime: null,
      errors: []
    };

    const results = [];
    const failedItems = [];
    
    // Calculate batch processing timing
    const itemsPerSecond = this.config.maxTPS;
    const batchSize = Math.min(this.config.batchSize, items.length);
    const delayBetweenBatches = Math.max(1000, (batchSize / itemsPerSecond) * 1000);
    
    console.log(`⏱️  Processing in batches of ${batchSize}, delay between batches: ${delayBetweenBatches}ms`);

    // Process items in batches
    for (let i = 0; i < items.length; i += batchSize) {
      const batch = items.slice(i, i + batchSize);
      const batchNumber = Math.floor(i / batchSize) + 1;
      const totalBatches = Math.ceil(items.length / batchSize);
      
      console.log(`\\n📦 Processing batch ${batchNumber}/${totalBatches} (${batch.length} items)`);
      
      try {
        const batchResults = await this.processBatch(batch, processFunction, batchNumber);
        results.push(...batchResults);
        
        // Update statistics
        const batchSuccesses = batchResults.filter(r => r.success).length;
        const batchFailures = batchResults.filter(r => !r.success);
        
        this.jobStats.processedItems += batch.length;
        this.jobStats.successfulItems += batchSuccesses;
        this.jobStats.failedItems += batchFailures.length;
        
        // Collect failed items for retry
        failedItems.push(...batchFailures.map(r => r.item));
        
        // Progress callback
        if (this.config.progressCallback) {
          this.config.progressCallback(this.getProgress());
        }
        
        // TPS control - delay between batches (except for last batch)
        if (i + batchSize < items.length) {
          console.log(`⏳ Waiting ${delayBetweenBatches}ms before next batch (TPS control)`);
          await this.delay(delayBetweenBatches);
        }
        
      } catch (error) {
        console.error(`❌ Batch ${batchNumber} failed completely:`, error.message);
        this.jobStats.errors.push(`Batch ${batchNumber}: ${error.message}`);
        
        // Mark all items in batch as failed
        batch.forEach(item => {
          results.push({ item, success: false, error: error.message, attempt: 1 });
          failedItems.push(item);
        });
        
        this.jobStats.processedItems += batch.length;
        this.jobStats.failedItems += batch.length;
      }
    }

    // Retry failed items if configured
    if (this.config.retryFailedItems && failedItems.length > 0) {
      console.log(`\\n🔄 Retrying ${failedItems.length} failed items`);
      await this.retryFailedItems(failedItems, processFunction, results);
    }

    this.jobStats.endTime = Date.now();
    
    // Final report
    this.printJobSummary();
    this.printResilienceMetrics();
    
    return {
      jobStats: this.jobStats,
      results: results,
      resilienceMetrics: this.httpClient.getMetrics()
    };
  }

  /**
   * Process a single batch of items
   * @param {Array} batch - Batch of items to process
   * @param {Function} processFunction - Function to process each item
   * @param {number} batchNumber - Batch number for logging
   * @returns {Array} Batch results
   */
  async processBatch(batch, processFunction, batchNumber) {
    const startTime = Date.now();
    
    // Process all items in the batch concurrently
    const batchPromises = batch.map(async (item, index) => {
      try {
        const result = await processFunction(item, this.httpClient);
        return { 
          item, 
          success: true, 
          result, 
          attempt: 1,
          processingTime: Date.now() - startTime 
        };
      } catch (error) {
        return { 
          item, 
          success: false, 
          error: error.message, 
          attempt: 1,
          processingTime: Date.now() - startTime 
        };
      }
    });

    const batchResults = await Promise.allSettled(batchPromises);
    
    // Process settled results
    const processedResults = batchResults.map(result => {
      if (result.status === 'fulfilled') {
        return result.value;
      } else {
        return {
          item: null,
          success: false,
          error: result.reason.message || 'Unknown error',
          attempt: 1
        };
      }
    });

    const batchDuration = Date.now() - startTime;
    const successCount = processedResults.filter(r => r.success).length;
    const failureCount = processedResults.length - successCount;
    
    console.log(`✅ Batch ${batchNumber} completed in ${batchDuration}ms - Success: ${successCount}, Failed: ${failureCount}`);
    
    return processedResults;
  }

  /**
   * Retry failed items
   * @param {Array} failedItems - Items that failed processing
   * @param {Function} processFunction - Function to process each item
   * @param {Array} results - Results array to update
   */
  async retryFailedItems(failedItems, processFunction, results) {
    for (let attempt = 1; attempt <= this.config.maxRetries; attempt++) {
      if (failedItems.length === 0) break;
      
      console.log(`\\n🔄 Retry attempt ${attempt}/${this.config.maxRetries} for ${failedItems.length} items`);
      
      const retryResults = [];
      const stillFailingItems = [];
      
      // Process retries in smaller batches to be gentler on the API
      const retryBatchSize = Math.max(1, Math.floor(this.config.batchSize / 2));
      
      for (let i = 0; i < failedItems.length; i += retryBatchSize) {
        const retryBatch = failedItems.slice(i, i + retryBatchSize);
        
        const retryPromises = retryBatch.map(async (item) => {
          try {
            const result = await processFunction(item, this.httpClient);
            return { item, success: true, result, attempt: attempt + 1 };
          } catch (error) {
            return { item, success: false, error: error.message, attempt: attempt + 1 };
          }
        });

        const batchRetryResults = await Promise.allSettled(retryPromises);
        
        batchRetryResults.forEach(result => {
          if (result.status === 'fulfilled') {
            const itemResult = result.value;
            retryResults.push(itemResult);
            
            if (!itemResult.success) {
              stillFailingItems.push(itemResult.item);
            } else {
              // Update statistics
              this.jobStats.successfulItems++;
              this.jobStats.failedItems--;
              this.jobStats.retriedItems++;
              
              // Update results array
              const originalIndex = results.findIndex(r => r.item === itemResult.item && !r.success);
              if (originalIndex !== -1) {
                results[originalIndex] = itemResult;
              }
            }
          }
        });
        
        // Delay between retry batches
        if (i + retryBatchSize < failedItems.length) {
          await this.delay(1000); // 1 second delay between retry batches
        }
      }
      
      failedItems.length = 0;
      failedItems.push(...stillFailingItems);
      
      console.log(`📊 Retry attempt ${attempt} completed. Still failing: ${stillFailingItems.length}`);
      
      if (stillFailingItems.length === 0) {
        console.log('🎉 All retries successful!');
        break;
      }
      
      // Exponential backoff between retry attempts
      if (attempt < this.config.maxRetries) {
        const backoffDelay = Math.min(5000, 1000 * Math.pow(2, attempt));
        console.log(`⏳ Waiting ${backoffDelay}ms before next retry attempt`);
        await this.delay(backoffDelay);
      }
    }
  }

  /**
   * Get current job progress
   * @returns {Object} Progress information
   */
  getProgress() {
    const progress = {
      totalItems: this.jobStats.totalItems,
      processedItems: this.jobStats.processedItems,
      successfulItems: this.jobStats.successfulItems,
      failedItems: this.jobStats.failedItems,
      retriedItems: this.jobStats.retriedItems,
      percentageComplete: (this.jobStats.processedItems / this.jobStats.totalItems) * 100,
      elapsedTime: this.jobStats.startTime ? Date.now() - this.jobStats.startTime : 0
    };
    
    if (progress.elapsedTime > 0) {
      progress.currentTPS = (this.jobStats.processedItems / progress.elapsedTime) * 1000;
      progress.estimatedTimeRemaining = ((this.jobStats.totalItems - this.jobStats.processedItems) / progress.currentTPS) * 1000;
    }
    
    return progress;
  }

  /**
   * Print job summary
   */
  printJobSummary() {
    const duration = this.jobStats.endTime - this.jobStats.startTime;
    const actualTPS = (this.jobStats.processedItems / duration) * 1000;
    const successRate = (this.jobStats.successfulItems / this.jobStats.totalItems) * 100;
    
    console.log('\\n' + '='.repeat(60));
    console.log('📊 BULK JOB SUMMARY');
    console.log('='.repeat(60));
    console.log(`📋 Total Items: ${this.jobStats.totalItems}`);
    console.log(`✅ Successful: ${this.jobStats.successfulItems} (${successRate.toFixed(2)}%)`);
    console.log(`❌ Failed: ${this.jobStats.failedItems}`);
    console.log(`🔄 Retried: ${this.jobStats.retriedItems}`);
    console.log(`⏱️  Duration: ${(duration / 1000).toFixed(2)} seconds`);
    console.log(`🚀 Average TPS: ${actualTPS.toFixed(2)}`);
    console.log(`🎯 Target TPS: ${this.config.maxTPS}`);
    
    if (this.jobStats.errors.length > 0) {
      console.log(`\\n❌ ERRORS (${this.jobStats.errors.length}):`);
      this.jobStats.errors.forEach((error, index) => {
        console.log(`  ${index + 1}. ${error}`);
      });
    }
  }

  /**
   * Print resilience metrics
   */
  printResilienceMetrics() {
    const metrics = this.httpClient.getMetrics();
    
    console.log('\\n' + '='.repeat(60));
    console.log('🛡️  RESILIENCE METRICS');
    console.log('='.repeat(60));
    
    console.log(`📡 HTTP Client:`);
    console.log(`  - Total Requests: ${metrics.client.totalRequests}`);
    console.log(`  - Successful: ${metrics.client.successfulRequests}`);
    console.log(`  - Failed: ${metrics.client.failedRequests}`);
    console.log(`  - Avg Response Time: ${this.httpClient.getAverageResponseTime().toFixed(2)}ms`);
    
    if (metrics.circuitBreaker) {
      console.log(`\\n⚡ Circuit Breaker:`);
      console.log(`  - State: ${metrics.circuitBreaker.state}`);
      console.log(`  - Failures: ${metrics.circuitBreaker.failureCount}`);
      console.log(`  - Rejected: ${metrics.circuitBreaker.rejectedCount}`);
    }
    
    if (metrics.rateLimiter) {
      console.log(`\\n🚦 Rate Limiter:`);
      console.log(`  - Available Tokens: ${metrics.rateLimiter.availablePermissions}`);
      console.log(`  - Waiting Threads: ${metrics.rateLimiter.numberOfWaitingThreads}`);
    }
    
    if (metrics.bulkhead) {
      console.log(`\\n🚧 Bulkhead:`);
      console.log(`  - Available Permits: ${metrics.bulkhead.availablePermits}`);
      console.log(`  - Active Calls: ${metrics.bulkhead.activeCallsCount}`);
      console.log(`  - Rejected Calls: ${metrics.bulkhead.rejectedCallsCount}`);
    }
    
    if (metrics.retry) {
      console.log(`\\n🔄 Retry:`);
      console.log(`  - Success w/o Retry: ${metrics.retry.numberOfSuccessfulCallsWithoutRetryAttempt}`);
      console.log(`  - Success w/ Retry: ${metrics.retry.numberOfSuccessfulCallsWithRetryAttempt}`);
      console.log(`  - Failed w/o Retry: ${metrics.retry.numberOfFailedCallsWithoutRetryAttempt}`);
      console.log(`  - Failed w/ Retry: ${metrics.retry.numberOfFailedCallsWithRetryAttempt}`);
    }
    
    console.log('='.repeat(60));
  }

  /**
   * Delay utility function
   * @param {number} ms - Milliseconds to delay
   */
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Reset job statistics
   */
  reset() {
    this.jobStats = {
      totalItems: 0,
      processedItems: 0,
      successfulItems: 0,
      failedItems: 0,
      retriedItems: 0,
      startTime: null,
      endTime: null,
      errors: []
    };
    
    this.httpClient.reset();
  }
}

module.exports = { BulkJobProcessor };