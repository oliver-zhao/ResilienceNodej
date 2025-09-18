// Main exports for the resilience library
const { CircuitBreaker, CircuitState } = require('./modules/CircuitBreaker');
const { Bulkhead } = require('./modules/Bulkhead');
const { RateLimiter } = require('./modules/RateLimiter');
const { Retry, RetryDelayStrategy } = require('./modules/Retry');
const { TimeLimiter } = require('./modules/TimeLimiter');
const { ResilienceHttpClient } = require('./client/ResilienceHttpClient');
const { BulkJobProcessor } = require('./BulkJobProcessor');

module.exports = {
  // Main client
  ResilienceHttpClient,
  
  // Bulk job processor
  BulkJobProcessor,
  
  // Individual modules
  CircuitBreaker,
  CircuitState,
  Bulkhead,
  RateLimiter,
  Retry,
  RetryDelayStrategy,
  TimeLimiter
};