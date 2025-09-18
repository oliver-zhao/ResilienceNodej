const { BulkJobProcessor } = require('../src/resilience/BulkJobProcessor');

/**
 * Quick demo of bulk job processor with mock app-2 API server
 * 
 * Prerequisites:
 * 1. Start the mock server: npm run mock:server
 * 2. Run this demo: node examples/bulk-demo.js
 * 
 * Or use the combined script: npm run demo:bulk:mock
 */

// Mock process function that calls the actual mock API server
async function mockUpdateItemStatus(item, httpClient) {
  const mockServerUrl = 'http://localhost:3001';
  
  try {
    // Call the mock app-2 API to update item status
    const response = await httpClient.patch(`${mockServerUrl}/api/v1/items/${item.id}`, {
      status: item.targetStatus,
      metadata: {
        processedAt: new Date().toISOString(),
        batchId: item.batchId || 'demo-batch',
        processor: 'bulk-demo'
      }
    });
    
    return {
      itemId: item.id,
      oldStatus: item.currentStatus,
      newStatus: response.data.status,
      success: true,
      timestamp: new Date().toISOString(),
      apiResponse: response
    };
  } catch (error) {
    // Re-throw to let resilience patterns handle the error
    throw error;
  }
}

// Check if mock server is available
async function checkMockServer() {
  const { ResilienceHttpClient } = require('../src/resilience/client/ResilienceHttpClient');
  const client = new ResilienceHttpClient({
    baseURL: 'http://localhost:3001',
    timeout: 5000,
    enableCircuitBreaker: false,
    enableRetry: false
  });
  
  try {
    await client.get('/api/v1/health');
    return true;
  } catch (error) {
    return false;
  }
}

// Generate sample items
function generateItems(count) {
  return Array.from({ length: count }, (_, i) => {
    const itemId = `item_${(i + 1).toString().padStart(4, '0')}`;
    return {
      id: itemId,
      name: `Item-${(i + 1).toString().padStart(4, '0')}`,
      currentStatus: 'PENDING',
      targetStatus: 'PROCESSED',
      batchId: `demo-batch-${Math.ceil((i + 1) / 20)}` // Group in batches of 20
    };
  });
}

// Progress callback
function onProgress(progress) {
  const percentage = progress.percentageComplete.toFixed(1);
  const currentTPS = progress.currentTPS ? progress.currentTPS.toFixed(2) : 'N/A';
  const eta = progress.estimatedTimeRemaining ? `${progress.estimatedTimeRemaining}s` : 'N/A';
  console.log(`📈 Progress: ${percentage}% (${progress.processedItems}/${progress.totalItems}) | TPS: ${currentTPS} | ETA: ${eta}`);
}

async function quickDemo() {
  console.log('🚀 Quick Bulk Job Demo with Mock App-2 API');
  console.log('===========================================\\n');
  
  // Check if mock server is running
  console.log('🔍 Checking mock server availability...');
  const isServerAvailable = await checkMockServer();
  
  if (!isServerAvailable) {
    console.log('❌ Mock server is not available!');
    console.log('');
    console.log('Please start the mock server first:');
    console.log('  npm run mock:server');
    console.log('');
    console.log('Then run this demo in another terminal:');
    console.log('  node examples/bulk-demo.js');
    console.log('');
    console.log('Or use the combined script:');
    console.log('  npm run demo:bulk:mock');
    return;
  }
  
  console.log('✅ Mock server is available!\\n');
  
  // Demo with 100 items for quick execution
  const items = generateItems(100);
  
  const processor = new BulkJobProcessor({
    maxTPS: 20,                    // 20 TPS
    batchSize: 10,                 // Small batches for demo
    retryFailedItems: true,
    maxRetries: 2,
    progressCallback: onProgress,
    
    // Configure for mock server
    resilienceConfig: {
      baseURL: 'http://localhost:3001',
      circuitBreaker: { failureThreshold: 5, timeout: 30000 },
      rateLimiter: { limitForPeriod: 25, limitRefreshPeriod: 1000 },
      bulkhead: { maxConcurrentCalls: 15, maxWaitTime: 3000 },
      retry: { maxAttempts: 2, baseDelay: 500 },
      timeLimiter: { timeoutDuration: 5000 }
    }
  });
  
  console.log(`📋 Processing ${items.length} items with TPS control...\\n`);
  
  try {
    const results = await processor.processBulkJob(items, mockUpdateItemStatus);
    
    console.log('\\n🎉 Demo completed successfully!');
    console.log(`📊 Results Summary:`);
    console.log(`   - Total Items: ${results.jobStats.totalItems}`);
    console.log(`   - Successful: ${results.jobStats.successfulItems}`);
    console.log(`   - Failed: ${results.jobStats.failedItems}`);
    console.log(`   - Retried: ${results.jobStats.retriedItems}`);
    console.log(`   - Success Rate: ${((results.jobStats.successfulItems / results.jobStats.totalItems) * 100).toFixed(2)}%`);
    console.log(`   - Duration: ${((results.jobStats.endTime - results.jobStats.startTime) / 1000).toFixed(2)}s`);
    
    const actualTPS = (results.jobStats.processedItems / ((results.jobStats.endTime - results.jobStats.startTime) / 1000));
    console.log(`   - Actual TPS: ${actualTPS.toFixed(2)}`);
    
  } catch (error) {
    console.error('❌ Demo failed:', error.message);
  }
}

// Demonstration of TPS control
async function tpsControlDemo() {
  console.log('\\n⚡ TPS Control Demonstration');
  console.log('============================\\n');
  
  const items = generateItems(50);
  
  // High TPS scenario
  console.log('🚀 High TPS Scenario (TPS=30):');
  const highTpsProcessor = new BulkJobProcessor({
    maxTPS: 30,
    batchSize: 15,
    retryFailedItems: false, // Skip retries for speed demo
    progressCallback: (p) => console.log(`   ${p.percentageComplete.toFixed(0)}% - TPS: ${(p.currentTPS || 0).toFixed(1)}`)
  });
  
  const startTime = Date.now();
  await highTpsProcessor.processBulkJob(items, mockUpdateItemStatus);
  const highTpsDuration = Date.now() - startTime;
  
  console.log(`✅ High TPS completed in ${(highTpsDuration / 1000).toFixed(2)}s\\n`);
  
  // Low TPS scenario
  console.log('🐌 Conservative TPS Scenario (TPS=5):');
  const lowTpsProcessor = new BulkJobProcessor({
    maxTPS: 5,
    batchSize: 5,
    retryFailedItems: false,
    progressCallback: (p) => console.log(`   ${p.percentageComplete.toFixed(0)}% - TPS: ${(p.currentTPS || 0).toFixed(1)}`)
  });
  
  const startTime2 = Date.now();
  await lowTpsProcessor.processBulkJob(items.slice(0, 25), mockUpdateItemStatus); // Smaller set for demo
  const lowTpsDuration = Date.now() - startTime2;
  
  console.log(`✅ Conservative TPS completed in ${(lowTpsDuration / 1000).toFixed(2)}s`);
  
  console.log(`\\n📊 TPS Impact:`);
  console.log(`   - High TPS (30): ${(highTpsDuration / 1000).toFixed(2)}s for 50 items`);
  console.log(`   - Low TPS (5): ${(lowTpsDuration / 1000).toFixed(2)}s for 25 items`);
}

async function main() {
  try {
    await quickDemo();
    await tpsControlDemo();
    
    console.log('\\n🎯 Key Features Demonstrated:');
    console.log('  ✅ TPS (Transactions Per Second) Control');
    console.log('  ✅ Batch Processing with Concurrency Control');
    console.log('  ✅ Automatic Retry of Failed Items');
    console.log('  ✅ Progress Monitoring');
    console.log('  ✅ Resilience Patterns Integration');
    console.log('  ✅ Comprehensive Statistics');
    console.log('\\n💡 For production use with real app-2 API:');
    console.log('  - Configure baseURL to point to your API');
    console.log('  - Adjust TPS based on API capacity');
    console.log('  - Tune resilience parameters for your use case');
    
  } catch (error) {
    console.error('Demo failed:', error);
  }
}

if (require.main === module) {
  main();
}

module.exports = { quickDemo, tpsControlDemo, mockUpdateItemStatus };