const { BulkJobProcessor } = require('../src/resilience/BulkJobProcessor');

/**
 * Bulk Job Example: Processing 1000 items with TPS control and resilience
 * This example demonstrates updating status for 1000 items via mock app-2 API
 * 
 * Prerequisites:
 * 1. Start the mock server: npm run mock:server
 * 2. Run this example: node examples/bulk-job-example.js
 * 
 * Or use the combined script: npm run example:bulk:mock
 */

/**
 * Generate 1000 sample items for processing
 * Each item represents a record that needs status update
 */
function generateSampleItems(count = 1000) {
  console.log(`📝 Generating ${count} sample items...`);
  
  const items = [];
  for (let i = 1; i <= count; i++) {
    const itemId = `item_${i.toString().padStart(4, '0')}`;
    items.push({
      id: itemId,
      name: `Item-${i.toString().padStart(4, '0')}`,
      currentStatus: 'PENDING',
      targetStatus: 'PROCESSED',
      priority: Math.random() > 0.8 ? 'HIGH' : 'NORMAL',
      data: {
        value: Math.floor(Math.random() * 1000),
        category: ['A', 'B', 'C'][Math.floor(Math.random() * 3)],
        timestamp: new Date().toISOString()
      }
    });
  }
  
  console.log(`✅ Generated ${items.length} items`);
  return items;
}

/**
 * Check if mock server is available
 */
async function checkMockServer() {
  const { ResilienceHttpClient } = require('../src/resilience/client/ResilienceHttpClient');
  const client = new ResilienceHttpClient({
    baseURL: 'http://localhost:3001',
    timeout: 5000,
    enableCircuitBreaker: false,
    enableRetry: false
  });
  
  try {
    const response = await client.get('/api/v1/health');
    console.log(`✅ Mock server is healthy: ${response.status}`);
    return true;
  } catch (error) {
    console.log(`❌ Mock server check failed: ${error.message}`);
    return false;
  }
}

/**
 * Process function for updating item status via mock app-2 API
 * This function will be called for each item
 */
async function updateItemStatus(item, httpClient) {
  const mockServerUrl = 'http://localhost:3001';
  
  try {
    const updatePayload = {
      status: item.targetStatus,
      priority: item.priority,
      metadata: {
        ...item.data,
        updatedAt: new Date().toISOString(),
        processedBy: 'bulk-job-processor',
        batchId: item.batchId || 'bulk-example'
      }
    };

    // Call mock app-2 API to update item status
    const response = await httpClient.patch(`${mockServerUrl}/api/v1/items/${item.id}`, updatePayload);
    
    return {
      itemId: item.id,
      oldStatus: item.currentStatus,
      newStatus: response.data.status,
      apiResponse: response.data,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    // Add item context to error for better debugging
    error.itemId = item.id;
    error.itemName = item.name;
    throw error;
  }
}

/**
 * Progress callback to monitor job progress
 */
function onProgress(progress) {
  const percentage = progress.percentageComplete.toFixed(1);
  const currentTPS = progress.currentTPS ? progress.currentTPS.toFixed(2) : 'N/A';
  const eta = progress.estimatedTimeRemaining ? Math.ceil(progress.estimatedTimeRemaining / 1000) : 'N/A';
  
  console.log(`📈 Progress: ${percentage}% (${progress.processedItems}/${progress.totalItems}) | TPS: ${currentTPS} | ETA: ${eta}s`);
}

/**
 * Main function demonstrating different bulk job scenarios
 */
async function runBulkJobExamples() {
  console.log('🚀 Bulk Job Processor Examples');
  console.log('===============================\\n');

  // Check if mock server is running
  console.log('🔍 Checking mock server availability...');
  const isServerAvailable = await checkMockServer();
  
  if (!isServerAvailable) {
    console.log('❌ Mock server is not available!');
    console.log('');
    console.log('Please start the mock server first:');
    console.log('  npm run mock:server');
    console.log('');
    console.log('Then run this example in another terminal:');
    console.log('  node examples/bulk-job-example.js');
    console.log('');
    console.log('Or use the combined script:');
    console.log('  npm run example:bulk:mock');
    return;
  }
  
  console.log('\\n');

  // Example 1: Standard bulk job with 1000 items
  console.log('📋 Example 1: Standard Bulk Job (1000 items, TPS=10)');
  console.log('-'.repeat(50));
  
  await runStandardBulkJob();
  
  console.log('\\n' + '='.repeat(70) + '\\n');
  
  // Example 2: High-throughput bulk job
  console.log('📋 Example 2: High-Throughput Bulk Job (1000 items, TPS=25)');
  console.log('-'.repeat(50));
  
  await runHighThroughputBulkJob();
  
  console.log('\\n' + '='.repeat(70) + '\\n');
  
  // Example 3: Conservative bulk job with smaller batches
  console.log('📋 Example 3: Conservative Bulk Job (500 items, TPS=5)');
  console.log('-'.repeat(50));
  
  await runConservativeBulkJob();
}

/**
 * Example 1: Standard bulk job configuration
 */
async function runStandardBulkJob() {
  const processor = new BulkJobProcessor({
    maxTPS: 10,                    // 10 requests per second
    batchSize: 20,                 // Process 20 items in parallel
    retryFailedItems: true,        // Retry failed items
    maxRetries: 2,                 // Up to 2 retry attempts
    progressCallback: onProgress,  // Monitor progress
    
    resilienceConfig: {
      baseURL: 'http://localhost:3001',
      defaultHeaders: {
        'User-Agent': 'BulkProcessor-Standard/1.0',
        'Content-Type': 'application/json'
      },
      
      circuitBreaker: {
        failureThreshold: 15,      // More tolerant for bulk jobs
        successThreshold: 5,
        timeout: 30000
      },
      
      bulkhead: {
        maxConcurrentCalls: 25,    // Allow more concurrent calls
        maxWaitTime: 8000
      },
      
      rateLimiter: {
        limitForPeriod: 12,        // Slightly above TPS for bursts
        limitRefreshPeriod: 1000,
        timeoutDuration: 5000
      },
      
      retry: {
        maxAttempts: 2,            // Conservative retries at HTTP level
        baseDelay: 500,
        maxDelay: 3000
      },
      
      timeLimiter: {
        timeoutDuration: 6000      // 6 second timeout per request
      }
    }
  });

  const items = generateSampleItems(1000);
  
  try {
    const results = await processor.processBulkJob(items, updateItemStatus);
    
    console.log('\\n🎉 Standard bulk job completed!');
    console.log(`📊 Final Results:`);
    console.log(`   - Success Rate: ${((results.jobStats.successfulItems / results.jobStats.totalItems) * 100).toFixed(2)}%`);
    console.log(`   - Total Duration: ${((results.jobStats.endTime - results.jobStats.startTime) / 1000).toFixed(2)}s`);
    
    return results;
  } catch (error) {
    console.error('❌ Standard bulk job failed:', error.message);
    throw error;
  }
}

/**
 * Example 2: High-throughput bulk job configuration
 */
async function runHighThroughputBulkJob() {
  const processor = new BulkJobProcessor({
    maxTPS: 25,                    // 25 requests per second
    batchSize: 50,                 // Larger batches for efficiency
    retryFailedItems: true,
    maxRetries: 1,                 // Fewer retries for speed
    progressCallback: onProgress,
    
    resilienceConfig: {
      baseURL: 'http://localhost:3001',
      defaultHeaders: {
        'User-Agent': 'BulkProcessor-HighThroughput/1.0',
        'Authorization': 'Bearer high-throughput-token'
      },
      
      circuitBreaker: {
        failureThreshold: 25,      // Higher threshold for aggressive processing
        successThreshold: 10,
        timeout: 20000             // Shorter timeout for faster recovery
      },
      
      bulkhead: {
        maxConcurrentCalls: 60,    // High concurrency
        maxWaitTime: 5000
      },
      
      rateLimiter: {
        limitForPeriod: 30,        // Higher rate limit
        limitRefreshPeriod: 1000,
        timeoutDuration: 3000
      },
      
      retry: {
        maxAttempts: 1,            // No retries at HTTP level for speed
        baseDelay: 200,
        maxDelay: 1000
      },
      
      timeLimiter: {
        timeoutDuration: 4000      // Shorter timeout for speed
      }
    }
  });

  const items = generateSampleItems(1000);
  
  try {
    const results = await processor.processBulkJob(items, updateItemStatus);
    
    console.log('\\n⚡ High-throughput bulk job completed!');
    console.log(`📊 Final Results:`);
    console.log(`   - Success Rate: ${((results.jobStats.successfulItems / results.jobStats.totalItems) * 100).toFixed(2)}%`);
    console.log(`   - Total Duration: ${((results.jobStats.endTime - results.jobStats.startTime) / 1000).toFixed(2)}s`);
    
    return results;
  } catch (error) {
    console.error('❌ High-throughput bulk job failed:', error.message);
    throw error;
  }
}

/**
 * Example 3: Conservative bulk job configuration
 */
async function runConservativeBulkJob() {
  const processor = new BulkJobProcessor({
    maxTPS: 5,                     // Conservative 5 requests per second
    batchSize: 10,                 // Smaller batches
    retryFailedItems: true,
    maxRetries: 3,                 // More retries for reliability
    progressCallback: onProgress,
    
    resilienceConfig: {
      baseURL: 'http://localhost:3001',
      defaultHeaders: {
        'User-Agent': 'BulkProcessor-Conservative/1.0',
        'Authorization': 'Bearer conservative-token'
      },
      
      circuitBreaker: {
        failureThreshold: 5,       // Low threshold for protection
        successThreshold: 3,
        timeout: 60000             // Longer timeout for recovery
      },
      
      bulkhead: {
        maxConcurrentCalls: 12,    // Lower concurrency
        maxWaitTime: 15000
      },
      
      rateLimiter: {
        limitForPeriod: 7,         // Conservative rate limit
        limitRefreshPeriod: 1000,
        timeoutDuration: 8000
      },
      
      retry: {
        maxAttempts: 3,            // More retries at HTTP level
        baseDelay: 1000,
        maxDelay: 8000
      },
      
      timeLimiter: {
        timeoutDuration: 12000     // Longer timeout for reliability
      }
    }
  });

  const items = generateSampleItems(500); // Smaller dataset for conservative approach
  
  try {
    const results = await processor.processBulkJob(items, updateItemStatus);
    
    console.log('\\n🛡️ Conservative bulk job completed!');
    console.log(`📊 Final Results:`);
    console.log(`   - Success Rate: ${((results.jobStats.successfulItems / results.jobStats.totalItems) * 100).toFixed(2)}%`);
    console.log(`   - Total Duration: ${((results.jobStats.endTime - results.jobStats.startTime) / 1000).toFixed(2)}s`);
    
    return results;
  } catch (error) {
    console.error('❌ Conservative bulk job failed:', error.message);
    throw error;
  }
}

/**
 * Demonstration of custom processing function
 */
async function customProcessingExample() {
  console.log('\\n🔧 Custom Processing Function Example');
  console.log('-'.repeat(40));
  
  // Custom processing function for different API endpoint
  async function processOrderStatus(order, httpClient) {
    const updateData = {
      orderId: order.id,
      status: 'FULFILLED',
      fulfillmentDate: new Date().toISOString(),
      notes: `Bulk processed order ${order.id}`
    };

    const response = await httpClient.post('/orders/fulfill', updateData);
    return {
      orderId: order.id,
      newStatus: 'FULFILLED',
      response: response.data
    };
  }

  // Generate order items
  const orders = Array.from({ length: 100 }, (_, i) => ({
    id: `ORD-${(i + 1).toString().padStart(4, '0')}`,
    customerId: `CUST-${Math.floor(Math.random() * 1000)}`,
    amount: Math.floor(Math.random() * 10000) / 100,
    status: 'PENDING'
  }));

  const processor = new BulkJobProcessor({
    maxTPS: 8,
    batchSize: 15,
    progressCallback: (progress) => {
      console.log(`📦 Orders processed: ${progress.processedItems}/${progress.totalItems} (${progress.percentageComplete.toFixed(1)}%)`);
    }
  });

  try {
    await processor.processBulkJob(orders, processOrderStatus);
    console.log('✅ Custom processing example completed!');
  } catch (error) {
    console.error('❌ Custom processing failed:', error.message);
  }
}

// Export functions for use in other modules
module.exports = {
  generateSampleItems,
  updateItemStatus,
  onProgress,
  runStandardBulkJob,
  runHighThroughputBulkJob,
  runConservativeBulkJob,
  customProcessingExample
};

// Run examples if this file is executed directly
if (require.main === module) {
  runBulkJobExamples()
    .then(() => {
      console.log('\\n🎯 All bulk job examples completed!');
      console.log('\\nNote: If app-2 API is not running, the examples will demonstrate');
      console.log('how resilience patterns handle failures gracefully.');
    })
    .catch(error => {
      console.error('\\n💥 Bulk job examples failed:', error.message);
      process.exit(1);
    });
}