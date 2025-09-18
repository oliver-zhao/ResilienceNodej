# ResilienceHttpClient Examples

This directory contains example implementations demonstrating how to use the ResilienceHttpClient with various resilience patterns.

## Examples

### 1. Basic Example (`basic-example.js`)

A simple example that demonstrates basic usage of ResilienceHttpClient with minimal configuration. Uses a public API (JSONPlaceholder) for testing.

**Features demonstrated:**
- Basic HTTP methods (GET, POST, PUT, DELETE)
- Simple resilience configuration
- Metrics collection

**Run:**
```bash
npm run example:basic
# or
node examples/basic-example.js
```

### 2. App-2 Integration Example (`app-2-example.js`)

A comprehensive example showing how to integrate with an "app-2" API service with full resilience configuration.

**Features demonstrated:**
- All resilience patterns (CircuitBreaker, Bulkhead, RateLimiter, Retry, TimeLimiter)
- Advanced configuration options
- Batch operations
- Error handling and recovery
- Comprehensive metrics reporting
- Different configuration for production vs development

**Run:**
```bash
npm run example
# or
node examples/app-2-example.js
```

## Configuration Examples

### Minimal Configuration
```javascript
const client = new ResilienceHttpClient({
  baseURL: 'https://api.example.com',
  retry: { maxAttempts: 2 }
});
```

### Full Configuration
```javascript
const client = new ResilienceHttpClient({
  baseURL: 'https://api.example.com',
  defaultHeaders: {
    'Authorization': 'Bearer token',
    'Content-Type': 'application/json'
  },
  circuitBreaker: {
    failureThreshold: 5,
    successThreshold: 3,
    timeout: 60000
  },
  bulkhead: {
    maxConcurrentCalls: 10,
    maxWaitTime: 5000
  },
  rateLimiter: {
    limitForPeriod: 20,
    limitRefreshPeriod: 1000,
    timeoutDuration: 3000
  },
  retry: {
    maxAttempts: 3,
    delayStrategy: 'EXPONENTIAL_BACKOFF',
    baseDelay: 1000,
    maxDelay: 10000
  },
  timeLimiter: {
    timeoutDuration: 10000
  }
});
```

## Running Examples

Make sure you have installed dependencies:
```bash
npm install
```

### Quick Test (Basic Example)
```bash
node examples/basic-example.js
```

### Full Demo (App-2 Example)
```bash
node examples/app-2-example.js
```

**Note:** The app-2 example expects a service running on `http://localhost:3001`. If this service is not available, the example will demonstrate how resilience patterns handle failures gracefully.

## Expected Output

When running examples, you should see:
- HTTP request operations being performed
- Resilience patterns activating (retries, circuit breaker state changes, etc.)
- Metrics showing request counts, response times, and resilience pattern statistics
- Error handling when services are unavailable

## Understanding the Output

- **Circuit Breaker**: Monitor the state changes (CLOSED → OPEN → HALF_OPEN → CLOSED)
- **Rate Limiter**: Watch available permissions decrease and recover
- **Bulkhead**: See active call counts and queuing behavior
- **Retry**: Observe retry attempts with exponential backoff
- **TimeLimiter**: Notice timeout handling for slow operations

## Creating Your Own Examples

To create your own example:

1. Import the ResilienceHttpClient:
```javascript
const { ResilienceHttpClient } = require('../src');
```

2. Configure the client with your desired resilience patterns:
```javascript
const client = new ResilienceHttpClient({
  baseURL: 'your-api-url',
  // ... configure resilience patterns
});
```

3. Use the HTTP methods:
```javascript
const response = await client.get('/endpoint');
const created = await client.post('/endpoint', data);
// etc.
```

4. Monitor metrics:
```javascript
console.log(client.getMetrics());
```