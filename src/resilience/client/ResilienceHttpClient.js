const fetch = (...args) => import('node-fetch').then(({default: fetch}) => fetch(...args));
const { CircuitBreaker } = require('../modules/CircuitBreaker');
const { Bulkhead } = require('../modules/Bulkhead');
const { RateLimiter } = require('../modules/RateLimiter');
const { Retry } = require('../modules/Retry');
const { TimeLimiter } = require('../modules/TimeLimiter');

/**
 * ResilienceHttpClient class
 * HTTP client that integrates resilience patterns for robust API calls
 */
class ResilienceHttpClient {
  /**
   * Create a ResilienceHttpClient instance
   * @param {Object} config - Configuration options
   * @param {string} config.baseURL - Base URL for all requests
   * @param {Object} config.defaultHeaders - Default headers for requests
   * @param {Object} config.circuitBreaker - CircuitBreaker configuration (null to disable)
   * @param {Object} config.bulkhead - Bulkhead configuration (null to disable)
   * @param {Object} config.rateLimiter - RateLimiter configuration (null to disable)
   * @param {Object} config.retry - Retry configuration (null to disable)
   * @param {Object} config.timeLimiter - TimeLimiter configuration (null to disable)
   */
  constructor(config = {}) {
    this.config = {
      baseURL: config.baseURL || '',
      defaultHeaders: config.defaultHeaders || {},
      ...config
    };

    // Initialize resilience modules based on configuration
    this.circuitBreaker = config.circuitBreaker ? new CircuitBreaker(config.circuitBreaker) : null;
    this.bulkhead = config.bulkhead ? new Bulkhead(config.bulkhead) : null;
    this.rateLimiter = config.rateLimiter ? new RateLimiter(config.rateLimiter) : null;
    this.retry = config.retry ? new Retry(config.retry) : null;
    this.timeLimiter = config.timeLimiter ? new TimeLimiter(config.timeLimiter) : null;

    // Request metrics
    this.metrics = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      totalResponseTime: 0
    };
  }

  /**
   * Perform GET request
   * @param {string} url - Request URL
   * @param {Object} options - Request options
   * @returns {Promise} Response data
   */
  async get(url, options = {}) {
    return this.request('GET', url, { ...options });
  }

  /**
   * Perform POST request
   * @param {string} url - Request URL
   * @param {Object} data - Request body data
   * @param {Object} options - Request options
   * @returns {Promise} Response data
   */
  async post(url, data = null, options = {}) {
    return this.request('POST', url, { ...options, body: data });
  }

  /**
   * Perform PUT request
   * @param {string} url - Request URL
   * @param {Object} data - Request body data
   * @param {Object} options - Request options
   * @returns {Promise} Response data
   */
  async put(url, data = null, options = {}) {
    return this.request('PUT', url, { ...options, body: data });
  }

  /**
   * Perform PATCH request
   * @param {string} url - Request URL
   * @param {Object} data - Request body data
   * @param {Object} options - Request options
   * @returns {Promise} Response data
   */
  async patch(url, data = null, options = {}) {
    return this.request('PATCH', url, { ...options, body: data });
  }

  /**
   * Perform DELETE request
   * @param {string} url - Request URL
   * @param {Object} options - Request options
   * @returns {Promise} Response data
   */
  async delete(url, options = {}) {
    return this.request('DELETE', url, { ...options });
  }

  /**
   * Perform HTTP request with all resilience patterns applied
   * @param {string} method - HTTP method
   * @param {string} url - Request URL
   * @param {Object} options - Request options
   * @returns {Promise} Response data
   * @private
   */
  async request(method, url, options = {}) {
    const startTime = Date.now();
    this.metrics.totalRequests++;

    try {
      // Create the base request operation
      const requestOperation = () => this.performRequest(method, url, options);

      // Apply resilience patterns in order: TimeLimiter -> Retry -> CircuitBreaker -> Bulkhead -> RateLimiter
      let operation = requestOperation;

      // Apply RateLimiter (innermost)
      if (this.rateLimiter) {
        operation = ((op) => () => this.rateLimiter.execute(op))(operation);
      }

      // Apply Bulkhead
      if (this.bulkhead) {
        operation = ((op) => () => this.bulkhead.execute(op))(operation);
      }

      // Apply CircuitBreaker
      if (this.circuitBreaker) {
        operation = ((op) => () => this.circuitBreaker.execute(op))(operation);
      }

      // Apply Retry
      if (this.retry) {
        operation = ((op) => () => this.retry.execute(op))(operation);
      }

      // Apply TimeLimiter (outermost)
      if (this.timeLimiter) {
        operation = ((op) => () => this.timeLimiter.execute(op))(operation);
      }

      // Execute the wrapped operation
      const result = await operation();
      
      // Update metrics
      this.metrics.successfulRequests++;
      this.metrics.totalResponseTime += (Date.now() - startTime);
      
      return result;
    } catch (error) {
      this.metrics.failedRequests++;
      this.metrics.totalResponseTime += (Date.now() - startTime);
      throw error;
    }
  }

  /**
   * Perform the actual HTTP request using node-fetch
   * @param {string} method - HTTP method
   * @param {string} url - Request URL
   * @param {Object} options - Request options
   * @returns {Promise} Response data
   * @private
   */
  async performRequest(method, url, options = {}) {
    // Construct full URL
    const fullUrl = this.buildUrl(url);

    // Prepare request options
    const requestOptions = {
      method: method.toUpperCase(),
      headers: {
        'Content-Type': 'application/json',
        ...this.config.defaultHeaders,
        ...options.headers
      }
    };

    // Add body for non-GET requests
    if (options.body && method.toUpperCase() !== 'GET') {
      if (typeof options.body === 'object') {
        requestOptions.body = JSON.stringify(options.body);
      } else {
        requestOptions.body = options.body;
      }
    }

    // Add query parameters for GET requests
    if (options.params && method.toUpperCase() === 'GET') {
      const queryString = new URLSearchParams(options.params).toString();
      const separator = fullUrl.includes('?') ? '&' : '?';
      url = `${fullUrl}${separator}${queryString}`;
    }

    // Perform the request
    const response = await fetch(fullUrl, requestOptions);

    // Handle response
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}: ${response.statusText}`);
      error.response = {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers
      };
      throw error;
    }

    // Parse response based on content type
    const contentType = response.headers.get('content-type');
    let data;

    if (contentType && contentType.includes('application/json')) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    return {
      data,
      status: response.status,
      statusText: response.statusText,
      headers: response.headers
    };
  }

  /**
   * Build full URL from base URL and relative path
   * @param {string} url - Relative or absolute URL
   * @returns {string} Full URL
   * @private
   */
  buildUrl(url) {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return url;
    }
    
    const baseUrl = this.config.baseURL.endsWith('/') ? this.config.baseURL.slice(0, -1) : this.config.baseURL;
    const path = url.startsWith('/') ? url : `/${url}`;
    
    return `${baseUrl}${path}`;
  }

  /**
   * Get metrics from all resilience modules and client
   * @returns {Object} Comprehensive metrics
   */
  getMetrics() {
    return {
      client: { ...this.metrics },
      circuitBreaker: this.circuitBreaker ? this.circuitBreaker.getMetrics() : null,
      bulkhead: this.bulkhead ? this.bulkhead.getMetrics() : null,
      rateLimiter: this.rateLimiter ? this.rateLimiter.getMetrics() : null,
      retry: this.retry ? this.retry.getMetrics() : null,
      timeLimiter: this.timeLimiter ? this.timeLimiter.getMetrics() : null
    };
  }

  /**
   * Get average response time
   * @returns {number} Average response time in milliseconds
   */
  getAverageResponseTime() {
    return this.metrics.totalRequests > 0 ? 
      this.metrics.totalResponseTime / this.metrics.totalRequests : 0;
  }

  /**
   * Reset all metrics and resilience module states
   */
  reset() {
    this.metrics = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      totalResponseTime: 0
    };

    if (this.circuitBreaker) this.circuitBreaker.reset();
    if (this.bulkhead) this.bulkhead.reset();
    if (this.rateLimiter) this.rateLimiter.reset();
    if (this.retry) this.retry.reset();
    if (this.timeLimiter) this.timeLimiter.reset();
  }

  /**
   * Update configuration for specific resilience module
   * @param {string} moduleName - Name of the module to update
   * @param {Object} newConfig - New configuration
   */
  updateModuleConfig(moduleName, newConfig) {
    switch (moduleName) {
      case 'circuitBreaker':
        if (this.circuitBreaker) {
          this.circuitBreaker = new CircuitBreaker(newConfig);
        }
        break;
      case 'bulkhead':
        if (this.bulkhead) {
          this.bulkhead = new Bulkhead(newConfig);
        }
        break;
      case 'rateLimiter':
        if (this.rateLimiter) {
          this.rateLimiter = new RateLimiter(newConfig);
        }
        break;
      case 'retry':
        if (this.retry) {
          this.retry = new Retry(newConfig);
        }
        break;
      case 'timeLimiter':
        if (this.timeLimiter) {
          this.timeLimiter = new TimeLimiter(newConfig);
        }
        break;
      default:
        throw new Error(`Unknown module: ${moduleName}`);
    }
  }
}

module.exports = { ResilienceHttpClient };