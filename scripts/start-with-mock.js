/**
 * Start Mock Server and Run Examples
 * =================================
 * 
 * This script provides a convenient way to start the mock server
 * and run examples with proper coordination.
 * 
 * Usage:
 *   node scripts/start-with-mock.js [example]
 * 
 * Examples:
 *   node scripts/start-with-mock.js demo      # Run bulk demo
 *   node scripts/start-with-mock.js example   # Run bulk example
 *   node scripts/start-with-mock.js server    # Just start server
 */

const { spawn } = require('child_process');
const { createWriteStream } = require('fs');
const path = require('path');

class MockServerManager {
    constructor() {
        this.serverProcess = null;
        this.isServerReady = false;
    }

    async startServer() {
        return new Promise((resolve, reject) => {
            console.log('🚀 Starting mock app-2 server...');
            
            const serverScript = path.join(__dirname, '..', 'examples', 'mock-app2-server.js');
            this.serverProcess = spawn('node', [serverScript], {
                stdio: ['pipe', 'pipe', 'pipe'],
                shell: true
            });

            let output = '';
            
            this.serverProcess.stdout.on('data', (data) => {
                const chunk = data.toString();
                output += chunk;
                process.stdout.write(chunk);
                
                // Check if server is ready
                if (chunk.includes('Mock App-2 API Server Started')) {
                    this.isServerReady = true;
                    resolve();
                }
            });

            this.serverProcess.stderr.on('data', (data) => {
                process.stderr.write(data);
            });

            this.serverProcess.on('error', (err) => {
                console.error('❌ Failed to start server:', err);
                reject(err);
            });

            this.serverProcess.on('exit', (code) => {
                console.log(`🛑 Mock server exited with code ${code}`);
                this.isServerReady = false;
            });

            // Timeout after 10 seconds
            setTimeout(() => {
                if (!this.isServerReady) {
                    reject(new Error('Server startup timeout'));
                }
            }, 10000);
        });
    }

    async stopServer() {
        if (this.serverProcess) {
            console.log('🛑 Stopping mock server...');
            this.serverProcess.kill('SIGTERM');
            
            return new Promise((resolve) => {
                this.serverProcess.on('exit', () => {
                    this.serverProcess = null;
                    resolve();
                });
                
                // Force kill after 5 seconds
                setTimeout(() => {
                    if (this.serverProcess) {
                        this.serverProcess.kill('SIGKILL');
                        this.serverProcess = null;
                    }
                    resolve();
                }, 5000);
            });
        }
    }

    async runExample(exampleType) {
        if (!this.isServerReady) {
            throw new Error('Server is not ready');
        }

        const examples = {
            demo: path.join(__dirname, '..', 'examples', 'bulk-demo.js'),
            example: path.join(__dirname, '..', 'examples', 'bulk-job-example.js')
        };

        const scriptPath = examples[exampleType];
        if (!scriptPath) {
            throw new Error(`Unknown example type: ${exampleType}`);
        }

        return new Promise((resolve, reject) => {
            console.log(`\n📋 Running ${exampleType}...`);
            console.log('='.repeat(50) + '\n');
            
            const exampleProcess = spawn('node', [scriptPath], {
                stdio: 'inherit',
                shell: true
            });

            exampleProcess.on('exit', (code) => {
                if (code === 0) {
                    console.log(`\n✅ ${exampleType} completed successfully`);
                    resolve();
                } else {
                    console.log(`\n❌ ${exampleType} failed with code ${code}`);
                    reject(new Error(`Example failed with code ${code}`));
                }
            });

            exampleProcess.on('error', (err) => {
                console.error(`❌ Failed to run ${exampleType}:`, err);
                reject(err);
            });
        });
    }
}

async function main() {
    const args = process.argv.slice(2);
    const command = args[0] || 'demo';
    
    const manager = new MockServerManager();
    
    // Handle graceful shutdown
    process.on('SIGINT', async () => {
        console.log('\n🛑 Received SIGINT, shutting down...');
        await manager.stopServer();
        process.exit(0);
    });

    process.on('SIGTERM', async () => {
        console.log('\n🛑 Received SIGTERM, shutting down...');
        await manager.stopServer();
        process.exit(0);
    });

    try {
        // Start the server
        await manager.startServer();
        console.log('✅ Mock server is ready!\n');
        
        if (command === 'server') {
            console.log('🎯 Server is running. Press Ctrl+C to stop.');
            // Keep the process alive
            await new Promise(() => {});
        } else {
            // Wait a moment for server to fully initialize
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            // Run the example
            await manager.runExample(command);
            
            // Stop the server
            await manager.stopServer();
            console.log('✨ Done!');
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
        await manager.stopServer();
        process.exit(1);
    }
}

if (require.main === module) {
    main().catch(console.error);
}

module.exports = MockServerManager;