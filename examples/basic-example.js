const { ResilienceHttpClient } = require('../src');

/**
 * Simple example demonstrating basic usage of ResilienceHttpClient
 */

// Basic configuration with minimal resilience patterns
const client = new ResilienceHttpClient({
  baseURL: 'https://jsonplaceholder.typicode.com', // Public API for testing
  circuitBreaker: {
    failureThreshold: 3,
    timeout: 5000
  },
  retry: {
    maxAttempts: 2
  },
  timeLimiter: {
    timeoutDuration: 5000
  }
});

async function basicExample() {
  console.log('🎯 Basic ResilienceHttpClient Example');
  console.log('=====================================');

  try {
    // GET request
    console.log('\\n1. GET request:');
    const user = await client.get('/users/1');
    console.log('User:', user.data.name, user.data.email);

    // POST request
    console.log('\\n2. POST request:');
    const newPost = await client.post('/posts', {
      title: 'Test Post',
      body: 'This is a test post',
      userId: 1
    });
    console.log('Created post ID:', newPost.data.id);

    // PUT request
    console.log('\\n3. PUT request:');
    const updatedPost = await client.put('/posts/1', {
      id: 1,
      title: 'Updated Post',
      body: 'This post has been updated',
      userId: 1
    });
    console.log('Updated post title:', updatedPost.data.title);

    // DELETE request
    console.log('\\n4. DELETE request:');
    const deleteResult = await client.delete('/posts/1');
    console.log('Delete status:', deleteResult.status);

    // Show metrics
    console.log('\\n📊 Metrics:');
    const metrics = client.getMetrics();
    console.log('Total requests:', metrics.client.totalRequests);
    console.log('Successful requests:', metrics.client.successfulRequests);
    console.log('Average response time:', client.getAverageResponseTime(), 'ms');

  } catch (error) {
    console.error('Error:', error.message);
  }
}

// Run the example
if (require.main === module) {
  basicExample();
}

module.exports = { basicExample };