/**
 * Mock App-2 API Server
 * ===================
 * 
 * This mock server simulates the app-2 API for testing the resilience library.
 * It provides realistic behavior including:
 * - Variable response times (50-500ms)
 * - Configurable failure rates (10% default)
 * - Rate limiting simulation
 * - Circuit breaker triggering scenarios
 * 
 * Usage:
 *   node examples/mock-app2-server.js
 *   Or: npm run mock:server
 * 
 * API Endpoints:
 *   GET    /api/v1/items/:id      - Get item status
 *   POST   /api/v1/items          - Create new item
 *   PUT    /api/v1/items/:id      - Update item
 *   PATCH  /api/v1/items/:id      - Partially update item
 *   DELETE /api/v1/items/:id      - Delete item
 *   GET    /api/v1/health         - Health check
 *   GET    /api/v1/metrics        - Server metrics
 */

const express = require('express');
const cors = require('cors');

class MockApp2Server {
    constructor(options = {}) {
        this.app = express();
        this.port = options.port || 3001;
        this.failureRate = options.failureRate || 0.1; // 10% failure rate
        this.minDelay = options.minDelay || 50;
        this.maxDelay = options.maxDelay || 500;
        this.slowResponseRate = options.slowResponseRate || 0.05; // 5% slow responses
        this.slowResponseDelay = options.slowResponseDelay || 2000;
        
        // In-memory storage for items
        this.items = new Map();
        this.requestCount = 0;
        this.successCount = 0;
        this.errorCount = 0;
        this.startTime = Date.now();
        
        this.setupMiddleware();
        this.setupRoutes();
        this.generateSampleData();
    }

    setupMiddleware() {
        // Enable CORS for all origins
        this.app.use(cors());
        
        // Parse JSON bodies
        this.app.use(express.json());
        
        // Request logging
        this.app.use((req, res, next) => {
            this.requestCount++;
            console.log(`📞 ${new Date().toISOString()} ${req.method} ${req.path} - Request #${this.requestCount}`);
            next();
        });
        
        // Simulate network delay
        this.app.use(async (req, res, next) => {
            const isSlowResponse = Math.random() < this.slowResponseRate;
            const delay = isSlowResponse 
                ? this.slowResponseDelay 
                : Math.floor(Math.random() * (this.maxDelay - this.minDelay)) + this.minDelay;
            
            if (isSlowResponse) {
                console.log(`🐌 Simulating slow response: ${delay}ms delay`);
            }
            
            await new Promise(resolve => setTimeout(resolve, delay));
            next();
        });
        
        // Simulate random failures
        this.app.use((req, res, next) => {
            if (Math.random() < this.failureRate) {
                this.errorCount++;
                const errorType = Math.random();
                
                if (errorType < 0.3) {
                    // 30% of errors are 500 Internal Server Error
                    console.log('❌ Simulating 500 Internal Server Error');
                    return res.status(500).json({
                        error: 'Internal Server Error',
                        message: 'Something went wrong on our end',
                        timestamp: new Date().toISOString(),
                        requestId: `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
                    });
                } else if (errorType < 0.6) {
                    // 30% of errors are 503 Service Unavailable
                    console.log('❌ Simulating 503 Service Unavailable');
                    return res.status(503).json({
                        error: 'Service Unavailable',
                        message: 'Service is temporarily unavailable. Please try again later.',
                        timestamp: new Date().toISOString(),
                        retryAfter: 30
                    });
                } else if (errorType < 0.8) {
                    // 20% of errors are 429 Too Many Requests
                    console.log('❌ Simulating 429 Too Many Requests');
                    return res.status(429).json({
                        error: 'Too Many Requests',
                        message: 'Rate limit exceeded. Please slow down.',
                        timestamp: new Date().toISOString(),
                        retryAfter: 10
                    });
                } else {
                    // 20% of errors are timeout (close connection)
                    console.log('❌ Simulating timeout (connection close)');
                    req.destroy();
                    return;
                }
            }
            
            this.successCount++;
            next();
        });
    }

    setupRoutes() {
        // Health check endpoint
        this.app.get('/api/v1/health', (req, res) => {
            res.json({
                status: 'healthy',
                timestamp: new Date().toISOString(),
                uptime: Date.now() - this.startTime,
                version: '1.0.0'
            });
        });

        // Metrics endpoint
        this.app.get('/api/v1/metrics', (req, res) => {
            const uptime = Date.now() - this.startTime;
            const totalRequests = this.successCount + this.errorCount;
            
            res.json({
                requests: {
                    total: this.requestCount,
                    successful: this.successCount,
                    failed: this.errorCount,
                    successRate: totalRequests > 0 ? (this.successCount / totalRequests * 100).toFixed(2) : 0
                },
                uptime: {
                    milliseconds: uptime,
                    seconds: Math.floor(uptime / 1000),
                    minutes: Math.floor(uptime / 60000)
                },
                items: {
                    total: this.items.size,
                    active: Array.from(this.items.values()).filter(item => item.status === 'active').length,
                    inactive: Array.from(this.items.values()).filter(item => item.status === 'inactive').length
                },
                configuration: {
                    failureRate: this.failureRate,
                    minDelay: this.minDelay,
                    maxDelay: this.maxDelay,
                    slowResponseRate: this.slowResponseRate
                },
                timestamp: new Date().toISOString()
            });
        });

        // Get item by ID
        this.app.get('/api/v1/items/:id', (req, res) => {
            const { id } = req.params;
            const item = this.items.get(id);
            
            if (!item) {
                return res.status(404).json({
                    error: 'Item not found',
                    message: `Item with ID ${id} does not exist`,
                    timestamp: new Date().toISOString()
                });
            }
            
            res.json({
                success: true,
                data: item,
                timestamp: new Date().toISOString()
            });
        });

        // Create new item
        this.app.post('/api/v1/items', (req, res) => {
            const { name, description, metadata } = req.body;
            const id = `item_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            
            const item = {
                id,
                name: name || `Item ${id}`,
                description: description || `Auto-generated item`,
                status: 'active',
                metadata: metadata || {},
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            };
            
            this.items.set(id, item);
            
            res.status(201).json({
                success: true,
                data: item,
                message: 'Item created successfully',
                timestamp: new Date().toISOString()
            });
        });

        // Update item (PUT)
        this.app.put('/api/v1/items/:id', (req, res) => {
            const { id } = req.params;
            const { name, description, status, metadata } = req.body;
            
            const existingItem = this.items.get(id);
            if (!existingItem) {
                return res.status(404).json({
                    error: 'Item not found',
                    message: `Item with ID ${id} does not exist`,
                    timestamp: new Date().toISOString()
                });
            }
            
            const updatedItem = {
                ...existingItem,
                name: name || existingItem.name,
                description: description || existingItem.description,
                status: status || existingItem.status,
                metadata: metadata || existingItem.metadata,
                updatedAt: new Date().toISOString()
            };
            
            this.items.set(id, updatedItem);
            
            res.json({
                success: true,
                data: updatedItem,
                message: 'Item updated successfully',
                timestamp: new Date().toISOString()
            });
        });

        // Partially update item (PATCH)
        this.app.patch('/api/v1/items/:id', (req, res) => {
            const { id } = req.params;
            const updates = req.body;
            
            const existingItem = this.items.get(id);
            if (!existingItem) {
                return res.status(404).json({
                    error: 'Item not found',
                    message: `Item with ID ${id} does not exist`,
                    timestamp: new Date().toISOString()
                });
            }
            
            const updatedItem = {
                ...existingItem,
                ...updates,
                id: existingItem.id, // Don't allow ID changes
                createdAt: existingItem.createdAt, // Don't allow createdAt changes
                updatedAt: new Date().toISOString()
            };
            
            this.items.set(id, updatedItem);
            
            res.json({
                success: true,
                data: updatedItem,
                message: 'Item partially updated successfully',
                timestamp: new Date().toISOString()
            });
        });

        // Delete item
        this.app.delete('/api/v1/items/:id', (req, res) => {
            const { id } = req.params;
            
            if (!this.items.has(id)) {
                return res.status(404).json({
                    error: 'Item not found',
                    message: `Item with ID ${id} does not exist`,
                    timestamp: new Date().toISOString()
                });
            }
            
            this.items.delete(id);
            
            res.json({
                success: true,
                message: 'Item deleted successfully',
                timestamp: new Date().toISOString()
            });
        });

        // Bulk update endpoint (for bulk job testing)
        this.app.post('/api/v1/items/bulk-update', (req, res) => {
            const { items = [] } = req.body;
            const results = [];
            
            for (const itemUpdate of items) {
                const { id, status, metadata } = itemUpdate;
                const existingItem = this.items.get(id);
                
                if (existingItem) {
                    const updatedItem = {
                        ...existingItem,
                        status: status || existingItem.status,
                        metadata: { ...existingItem.metadata, ...metadata },
                        updatedAt: new Date().toISOString()
                    };
                    this.items.set(id, updatedItem);
                    results.push({ id, success: true, item: updatedItem });
                } else {
                    results.push({ 
                        id, 
                        success: false, 
                        error: 'Item not found',
                        message: `Item with ID ${id} does not exist`
                    });
                }
            }
            
            res.json({
                success: true,
                data: results,
                summary: {
                    total: items.length,
                    successful: results.filter(r => r.success).length,
                    failed: results.filter(r => !r.success).length
                },
                timestamp: new Date().toISOString()
            });
        });

        // 404 handler
        this.app.use('*', (req, res) => {
            res.status(404).json({
                error: 'Not Found',
                message: `Route ${req.method} ${req.originalUrl} not found`,
                timestamp: new Date().toISOString()
            });
        });

        // Error handler
        this.app.use((err, req, res, next) => {
            console.error('❌ Server error:', err);
            res.status(500).json({
                error: 'Internal Server Error',
                message: 'An unexpected error occurred',
                timestamp: new Date().toISOString()
            });
        });
    }

    generateSampleData() {
        console.log('📊 Generating sample data...');
        
        // Generate 1000 sample items for bulk testing
        for (let i = 1; i <= 1000; i++) {
            const id = `item_${i.toString().padStart(4, '0')}`;
            const item = {
                id,
                name: `Sample Item ${i}`,
                description: `This is a sample item for testing purposes - Item #${i}`,
                status: i % 10 === 0 ? 'inactive' : 'active', // 10% inactive items
                metadata: {
                    category: ['electronics', 'clothing', 'books', 'home', 'sports'][i % 5],
                    priority: ['low', 'medium', 'high'][i % 3],
                    region: ['north', 'south', 'east', 'west'][i % 4],
                    batchId: Math.floor((i - 1) / 100) + 1 // Group in batches of 100
                },
                createdAt: new Date(Date.now() - Math.random() * 30 * 24 * 60 * 60 * 1000).toISOString(), // Random date within last 30 days
                updatedAt: new Date().toISOString()
            };
            
            this.items.set(id, item);
        }
        
        console.log(`✅ Generated ${this.items.size} sample items`);
    }

    start() {
        return new Promise((resolve) => {
            this.server = this.app.listen(this.port, () => {
                console.log('🚀 Mock App-2 API Server Started');
                console.log('================================');
                console.log(`📡 Server URL: http://localhost:${this.port}`);
                console.log(`📊 Items in database: ${this.items.size}`);
                console.log(`⚙️  Failure rate: ${(this.failureRate * 100).toFixed(1)}%`);
                console.log(`⏱️  Response delay: ${this.minDelay}-${this.maxDelay}ms`);
                console.log(`🐌 Slow response rate: ${(this.slowResponseRate * 100).toFixed(1)}%`);
                console.log('');
                console.log('📋 Available endpoints:');
                console.log('  GET    /api/v1/health           - Health check');
                console.log('  GET    /api/v1/metrics          - Server metrics');
                console.log('  GET    /api/v1/items/:id        - Get item');
                console.log('  POST   /api/v1/items            - Create item');
                console.log('  PUT    /api/v1/items/:id        - Update item');
                console.log('  PATCH  /api/v1/items/:id        - Partial update');
                console.log('  DELETE /api/v1/items/:id        - Delete item');
                console.log('  POST   /api/v1/items/bulk-update - Bulk update');
                console.log('');
                console.log('Press Ctrl+C to stop the server');
                console.log('================================');
                resolve();
            });
        });
    }

    stop() {
        return new Promise((resolve) => {
            if (this.server) {
                this.server.close(() => {
                    console.log('🛑 Mock App-2 API Server stopped');
                    resolve();
                });
            } else {
                resolve();
            }
        });
    }
}

// Start the server if this file is run directly
if (require.main === module) {
    const server = new MockApp2Server({
        port: 3001,
        failureRate: 0.1,      // 10% failure rate
        minDelay: 50,          // Minimum response delay
        maxDelay: 300,         // Maximum response delay
        slowResponseRate: 0.05, // 5% slow responses
        slowResponseDelay: 2000 // Slow response delay
    });

    server.start();

    // Graceful shutdown
    process.on('SIGINT', async () => {
        console.log('\n🛑 Received SIGINT, shutting down gracefully...');
        await server.stop();
        process.exit(0);
    });

    process.on('SIGTERM', async () => {
        console.log('\n🛑 Received SIGTERM, shutting down gracefully...');
        await server.stop();
        process.exit(0);
    });
}

module.exports = MockApp2Server;