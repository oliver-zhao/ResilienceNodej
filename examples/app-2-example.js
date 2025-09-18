const { ResilienceHttpClient, RetryDelayStrategy } = require('../src');

/**
 * Example: Using ResilienceHttpClient to call app-2 API
 * This example demonstrates how to configure and use all resilience patterns
 */

// Configuration for app-2 API client
const app2ClientConfig = {
  baseURL: 'http://localhost:3001', // app-2 API base URL
  defaultHeaders: {
    'User-Agent': 'ResilienceClient/1.0',
    'Accept': 'application/json'
  },
  
  // Circuit Breaker configuration
  circuitBreaker: {
    failureThreshold: 5,      // Open circuit after 5 failures
    successThreshold: 3,      // Close circuit after 3 successes in half-open
    timeout: 60000,          // Wait 60s before trying to close circuit
    monitoringPeriod: 300000 // Monitor failures over 5 minutes
  },
  
  // Bulkhead configuration
  bulkhead: {
    maxConcurrentCalls: 10,  // Max 10 concurrent requests
    maxWaitTime: 5000        // Wait max 5s in queue
  },
  
  // Rate Limiter configuration
  rateLimiter: {
    limitForPeriod: 20,      // Allow 20 requests
    limitRefreshPeriod: 1000, // Per 1 second
    timeoutDuration: 3000    // Wait max 3s for rate limit
  },
  
  // Retry configuration
  retry: {
    maxAttempts: 3,
    delayStrategy: RetryDelayStrategy.EXPONENTIAL_BACKOFF,
    baseDelay: 1000,         // Start with 1s delay
    maxDelay: 10000,         // Max 10s delay
    multiplier: 2,           // Double delay each retry
    jitter: true,            // Add random jitter
    retryOnException: (error) => {
      // Retry on network errors and 5xx status codes
      if (error.code === 'ENOTFOUND' || 
          error.code === 'ECONNREFUSED' || 
          error.code === 'ETIMEDOUT') {
        return true;
      }
      if (error.response && error.response.status >= 500) {
        return true;
      }
      return false;
    }
  },
  
  // Time Limiter configuration
  timeLimiter: {
    timeoutDuration: 10000,   // 10s timeout for each request
    cancelRunningFuture: true
  }
};

// Create the resilience HTTP client
const app2Client = new ResilienceHttpClient(app2ClientConfig);

/**
 * Example functions demonstrating different HTTP methods
 */

// GET request example
async function getUserById(userId) {
  try {
    console.log(`Fetching user ${userId} from app-2...`);
    const response = await app2Client.get(`/users/${userId}`);
    console.log('User data:', response.data);
    return response.data;
  } catch (error) {
    console.error('Failed to fetch user:', error.message);
    throw error;
  }
}

// POST request example
async function createUser(userData) {
  try {
    console.log('Creating new user in app-2...');
    const response = await app2Client.post('/users', userData);
    console.log('Created user:', response.data);
    return response.data;
  } catch (error) {
    console.error('Failed to create user:', error.message);
    throw error;
  }
}

// PUT request example
async function updateUser(userId, userData) {
  try {
    console.log(`Updating user ${userId} in app-2...`);
    const response = await app2Client.put(`/users/${userId}`, userData);
    console.log('Updated user:', response.data);
    return response.data;
  } catch (error) {
    console.error('Failed to update user:', error.message);
    throw error;
  }
}

// PATCH request example
async function patchUser(userId, partialData) {
  try {
    console.log(`Patching user ${userId} in app-2...`);
    const response = await app2Client.patch(`/users/${userId}`, partialData);
    console.log('Patched user:', response.data);
    return response.data;
  } catch (error) {
    console.error('Failed to patch user:', error.message);
    throw error;
  }
}

// DELETE request example
async function deleteUser(userId) {
  try {
    console.log(`Deleting user ${userId} from app-2...`);
    const response = await app2Client.delete(`/users/${userId}`);
    console.log('Deleted user:', response.data);
    return response.data;
  } catch (error) {
    console.error('Failed to delete user:', error.message);
    throw error;
  }
}

// Batch operations example
async function performBatchOperations() {
  try {
    console.log('\\n=== Performing batch operations ===');
    
    // Create multiple users
    const newUsers = [
      { name: 'Alice', email: 'alice@example.com' },
      { name: 'Bob', email: 'bob@example.com' },
      { name: 'Charlie', email: 'charlie@example.com' }
    ];
    
    const createPromises = newUsers.map(user => createUser(user));
    const createdUsers = await Promise.allSettled(createPromises);
    
    console.log('Batch creation results:', createdUsers);
    
    // Get metrics after operations
    const metrics = app2Client.getMetrics();
    console.log('\\n=== Client Metrics ===');
    console.log('Total requests:', metrics.client.totalRequests);
    console.log('Successful requests:', metrics.client.successfulRequests);
    console.log('Failed requests:', metrics.client.failedRequests);
    console.log('Average response time:', app2Client.getAverageResponseTime(), 'ms');
    
    if (metrics.circuitBreaker) {
      console.log('\\nCircuit Breaker state:', metrics.circuitBreaker.state);
      console.log('Circuit Breaker failures:', metrics.circuitBreaker.failureCount);
    }
    
    if (metrics.rateLimiter) {
      console.log('\\nRate Limiter available permits:', metrics.rateLimiter.availablePermissions);
      console.log('Rate Limiter waiting threads:', metrics.rateLimiter.numberOfWaitingThreads);
    }
    
    if (metrics.bulkhead) {
      console.log('\\nBulkhead available permits:', metrics.bulkhead.availablePermits);
      console.log('Bulkhead active calls:', metrics.bulkhead.activeCallsCount);
    }
    
  } catch (error) {
    console.error('Batch operations failed:', error.message);
  }
}

// Error handling and resilience demonstration
async function demonstrateResilience() {
  console.log('\\n=== Demonstrating Resilience Patterns ===');
  
  try {
    // This will likely fail if app-2 is not running
    await getUserById(999);
  } catch (error) {
    console.log('Expected failure handled by resilience patterns:', error.message);
  }
  
  // Show how the client recovers
  try {
    // Simulate a working endpoint
    console.log('\\nTrying a potentially working endpoint...');
    await app2Client.get('/health'); // Health check endpoint
  } catch (error) {
    console.log('Health check failed:', error.message);
  }
}

// Main execution function
async function main() {
  console.log('🚀 ResilienceHttpClient Example - App-2 API Integration');
  console.log('=====================================================');
  
  try {
    // Demonstrate individual operations
    console.log('\\n=== Individual Operations ===');
    
    // Note: These will fail if app-2 is not running, but that's expected
    // The resilience patterns will handle the failures gracefully
    
    await getUserById(1);
    
    await createUser({
      name: 'John Doe',
      email: 'john.doe@example.com',
      age: 30
    });
    
    await updateUser(1, {
      name: 'John Smith',
      email: 'john.smith@example.com',
      age: 31
    });
    
    await patchUser(1, { age: 32 });
    
    await deleteUser(1);
    
    // Demonstrate batch operations
    await performBatchOperations();
    
    // Demonstrate resilience patterns
    await demonstrateResilience();
    
  } catch (error) {
    console.error('Application error:', error.message);
  }
  
  console.log('\\n=== Final Metrics ===');
  const finalMetrics = app2Client.getMetrics();
  console.log(JSON.stringify(finalMetrics, null, 2));
  
  console.log('\\n✅ Example completed!');
  console.log('\\nNote: If app-2 API is not running, failures are expected and demonstrate resilience patterns.');
}

// Configuration examples for different scenarios
function getProductionConfig() {
  return {
    baseURL: 'https://api.app2.production.com',
    circuitBreaker: {
      failureThreshold: 10,
      successThreshold: 5,
      timeout: 30000
    },
    rateLimiter: {
      limitForPeriod: 100,
      limitRefreshPeriod: 1000
    },
    retry: {
      maxAttempts: 5,
      baseDelay: 2000
    }
  };
}

function getDevelopmentConfig() {
  return {
    baseURL: 'http://localhost:3001',
    circuitBreaker: {
      failureThreshold: 3,
      timeout: 10000
    },
    rateLimiter: {
      limitForPeriod: 10,
      limitRefreshPeriod: 1000
    }
  };
}

// Export functions for use in other modules
module.exports = {
  app2Client,
  getUserById,
  createUser,
  updateUser,
  patchUser,
  deleteUser,
  performBatchOperations,
  demonstrateResilience,
  getProductionConfig,
  getDevelopmentConfig
};

// Run the example if this file is executed directly
if (require.main === module) {
  main().catch(console.error);
}