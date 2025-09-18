# ResilienceNodej

A resilient HTTP client for Node.js inspired by Java's resilience4j library. This library provides essential resilience patterns to prevent cascading failures in distributed systems, plus enterprise-scale bulk job processing capabilities.

## Features

### 🔄 Resilience Patterns
- **Circuit Breaker**: Prevents cascading failures by monitoring failure rates
- **Bulkhead**: Isolates resources using concurrent call limiting
- **Rate Limiter**: Controls request rates using token bucket algorithm
- **Retry**: Configurable retry logic with multiple delay strategies
- **Time Limiter**: Enforces execution timeouts

### 🚀 HTTP Client
- **Full HTTP Support**: GET, POST, PUT, PATCH, DELETE methods
- **Node-fetch Based**: Modern fetch API implementation
- **Configurable**: Enable/disable individual resilience patterns
- **Metrics**: Comprehensive monitoring and reporting
- **JavaScript**: Pure JavaScript implementation (ES2020)

### 📦 Bulk Job Processing
- **Enterprise Scale**: Handle 1000+ items with TPS control
- **Batch Processing**: Configurable batch sizes and concurrency
- **Progress Monitoring**: Real-time progress tracking with ETA
- **Failure Handling**: Automatic retry logic for failed items
- **Resilience Integration**: Full protection using all resilience patterns

### 🎭 Mock Server
- **Testing Ready**: Built-in mock app-2 API server
- **Realistic Behavior**: Configurable delays, failure rates, and scenarios
- **Easy Development**: No external dependencies for testing


## Quick Start

```javascript

// Create client with basic resilience patterns
const client = new ResilienceHttpClient({
  baseURL: 'https://api.example.com',
  circuitBreaker: {
    failureThreshold: 5,
    timeout: 60000
  },
  retry: {
    maxAttempts: 3
  },
  timeLimiter: {
    timeoutDuration: 5000
  }
});

// Use like any HTTP client
async function example() {
  try {
    const user = await client.get('/users/1');
    const created = await client.post('/users', { name: 'John' });
    const updated = await client.put('/users/1', { name: 'Jane' });
    await client.delete('/users/1');
  } catch (error) {
    console.error('Request failed:', error.message);
  }
}
```

## Examples & Testing

### Using Mock Server (Recommended)

The library includes a comprehensive mock app-2 API server for testing and development:

```bash
# Quick demo with mock server (100 items, TPS=20)
npm run demo:bulk:mock

# Comprehensive examples with mock server (1000 items, multiple scenarios)
npm run example:bulk:mock

# Start mock server only (for manual testing)
npm run mock:start
```

### Manual Testing

```bash
# Start mock server in one terminal
npm run mock:server

# Run examples in another terminal
npm run demo:bulk        # Quick demo
npm run example:bulk     # Full examples
npm run example:basic    # Basic resilience patterns
```

### Mock Server Features

- **1000 Sample Items**: Pre-loaded for bulk testing
- **Realistic API**: RESTful endpoints with proper responses
- **Configurable Failures**: 10% failure rate, various error types
- **Variable Delays**: 50-500ms response times, 5% slow responses
- **Health Monitoring**: `/api/v1/health` and `/api/v1/metrics` endpoints

## Configuration

### Complete Configuration Example

```javascript
const client = new ResilienceHttpClient({
  baseURL: 'https://api.example.com',
  defaultHeaders: {
    'Authorization': 'Bearer token',
    'Content-Type': 'application/json'
  },
  
  // Circuit Breaker: Prevent cascading failures
  circuitBreaker: {
    failureThreshold: 5,      // Open after 5 failures
    successThreshold: 3,      // Close after 3 successes
    timeout: 60000,          // Wait 60s before retry
    monitoringPeriod: 300000 // 5-minute window
  },
  
  // Bulkhead: Limit concurrent calls
  bulkhead: {
    maxConcurrentCalls: 10,  // Max 10 parallel requests
    maxWaitTime: 5000        // Wait 5s in queue
  },
  
  // Rate Limiter: Control request rate
  rateLimiter: {
    limitForPeriod: 20,      // 20 requests
    limitRefreshPeriod: 1000, // per second
    timeoutDuration: 3000    // wait max 3s
  },
  
  // Retry: Automatic retries with backoff
  retry: {
    maxAttempts: 3,
    delayStrategy: 'EXPONENTIAL_BACKOFF',
    baseDelay: 1000,
    maxDelay: 10000,
    multiplier: 2,
    jitter: true
  },
  
  // Time Limiter: Request timeouts
  timeLimiter: {
    timeoutDuration: 10000   // 10s timeout
  }
});
```

### Individual Module Usage

```javascript
const { CircuitBreaker, Retry, Bulkhead } = require('./resilience');

// Use individual modules
const circuitBreaker = new CircuitBreaker({
  failureThreshold: 3,
  timeout: 30000
});

const result = await circuitBreaker.execute(async () => {
  // Your operation here
  return await someAsyncOperation();
});
```

## Resilience Patterns

### Circuit Breaker
Monitors failure rates and prevents calls to failing services:

```javascript
circuitBreaker: {
  failureThreshold: 5,      // Failures to trigger OPEN
  successThreshold: 3,      // Successes to close circuit
  timeout: 60000,          // Time before retry attempt
  monitoringPeriod: 300000 // Failure monitoring window
}
```

**States**: CLOSED → OPEN → HALF_OPEN → CLOSED

### Bulkhead
Limits concurrent executions to prevent resource exhaustion:

```javascript
bulkhead: {
  maxConcurrentCalls: 10,  // Maximum parallel executions
  maxWaitTime: 5000        // Queue timeout
}
```

### Rate Limiter
Controls request rates using token bucket algorithm:

```javascript
rateLimiter: {
  limitForPeriod: 20,      // Requests allowed
  limitRefreshPeriod: 1000, // Time period (ms)
  timeoutDuration: 3000    // Wait timeout
}
```

### Retry
Automatic retries with configurable strategies:

```javascript
retry: {
  maxAttempts: 3,
  delayStrategy: 'EXPONENTIAL_BACKOFF', // or 'FIXED', 'LINEAR_BACKOFF'
  baseDelay: 1000,
  maxDelay: 10000,
  multiplier: 2,
  jitter: true
}
```

### Time Limiter
Enforces execution timeouts:

```javascript
timeLimiter: {
  timeoutDuration: 10000,   // Timeout in milliseconds
  cancelRunningFuture: true // Attempt to cancel on timeout
}
```

## HTTP Methods

```javascript
// GET request
const response = await client.get('/users/1');

// POST request
const created = await client.post('/users', {
  name: 'John Doe',
  email: 'john@example.com'
});

// PUT request
const updated = await client.put('/users/1', {
  name: 'Jane Doe',
  email: 'jane@example.com'
});

// PATCH request
const patched = await client.patch('/users/1', {
  email: 'newemail@example.com'
});

// DELETE request
const deleted = await client.delete('/users/1');
```

## Metrics and Monitoring

```javascript
// Get comprehensive metrics
const metrics = client.getMetrics();

console.log('Client metrics:', metrics.client);
console.log('Circuit breaker state:', metrics.circuitBreaker?.state);
console.log('Rate limiter tokens:', metrics.rateLimiter?.availablePermissions);
console.log('Bulkhead active calls:', metrics.bulkhead?.activeCallsCount);

// Get average response time
console.log('Average response time:', client.getAverageResponseTime(), 'ms');
```

## Examples

### Basic Usage
```bash
npm run example:basic
```

### Full App-2 Integration
```bash
npm run example
```

See [examples/README.md](examples/README.md) for detailed examples.

## Bulk Job Processing

For enterprise-scale operations, use the BulkJobProcessor to handle thousands of items with TPS control:

```javascript
const { BulkJobProcessor } = require('./resiliences');

// Define your process function
async function updateItemStatus(item, httpClient) {
  const response = await httpClient.patch(`/api/v1/items/${item.id}`, {
    status: item.targetStatus,
    metadata: item.metadata
  });
  
  return {
    itemId: item.id,
    success: true,
    result: response.data
  };
}

// Configure bulk processor
const processor = new BulkJobProcessor({
  maxTPS: 10,                    // 10 transactions per second
  batchSize: 20,                 // Process 20 items in parallel
  retryFailedItems: true,        // Retry failed items
  maxRetries: 3,                 // Up to 3 retry attempts
  progressCallback: (progress) => {
    console.log(`Progress: ${progress.percentageComplete.toFixed(1)}%`);
  },
  
  resilienceConfig: {
    baseURL: 'https://api.example.com',
    circuitBreaker: { failureThreshold: 10 },
    retry: { maxAttempts: 2 },
    rateLimiter: { limitForPeriod: 15 }
  }
});

// Process 1000 items
const items = generateYourItems(1000);
const result = await processor.processBulkJob(items, updateItemStatus);

console.log(`Processed: ${result.summary.successful}/${result.summary.total}`);
console.log(`Duration: ${result.summary.totalDuration}ms`);
console.log(`Actual TPS: ${result.summary.averageTPS}`);
```

### Bulk Job Features

- **TPS Control**: Precise transaction rate limiting
- **Batch Processing**: Configurable concurrency and batch sizes
- **Progress Monitoring**: Real-time progress with ETA calculations
- **Failure Handling**: Automatic retry logic with exponential backoff
- **Comprehensive Metrics**: Detailed statistics and performance data
- **Resilience Integration**: Full protection using all resilience patterns

## Testing

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run tests with coverage
npm run test:coverage
```

## Architecture

```
src/
├── resilience/
│   ├── modules/
│   │   ├── CircuitBreaker.js
│   │   ├── Bulkhead.js
│   │   ├── RateLimiter.js
│   │   ├── Retry.js
│   │   └── TimeLimiter.js
│   ├── client/
│   │   └── ResilienceHttpClient.js
│   └── index.js
├── index.js
tests/
├── CircuitBreaker.test.js
├── Bulkhead.test.js
├── RateLimiter.test.js
└── setup.js
examples/
├── basic-example.js
├── app-2-example.js
└── README.md
```

## Requirements

- Node.js >= 14.0.0
- Uses native fetch via node-fetch
- ES2020 features

## Comparison with Java resilience4j

| Feature | ResilienceNodej | resilience4j |
|---------|------------------|---------------|
| Circuit Breaker | ✅ | ✅ |
| Bulkhead | ✅ | ✅ |
| Rate Limiter | ✅ | ✅ |
| Retry | ✅ | ✅ |
| Time Limiter | ✅ | ✅ |
| Cache | ❌ | ✅ |
| Metrics | ✅ | ✅ |
| Language | JavaScript | Java |

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the ISC License - see the [LICENSE](LICENSE) file for details.

### ISC License Summary

The ISC license is a permissive open source license that allows you to:

- ✅ **Use** the software for any purpose
- ✅ **Copy** and distribute the software
- ✅ **Modify** the software
- ✅ **Distribute modified versions**
- ✅ **Use in commercial applications**

**Requirements:**
- Include the original license and copyright notice

**Limitations:**
- The software is provided "as is" without warranty
- Authors are not liable for any damages

This is essentially equivalent to the MIT license but with simpler language.

## Key Features & Improvements

1. ✅ **JavaScript**: Pure JavaScript implementation (ES2020)
2. ✅ **node-fetch**: Modern fetch API with node-fetch
3. ✅ **Organized Structure**: All client and modules in resilience folder
4. ✅ **Comprehensive Testing**: Full unit test coverage with Jest
5. ✅ **Production Ready**: Complete examples and documentation
6. ✅ **Mock Server**: Built-in testing server for development
7. ✅ **Bulk Processing**: Enterprise-scale job processing with TPS control