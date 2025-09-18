// Test setup file
// Add any global test configuration here

// Mock node-fetch for testing
global.fetch = jest.fn();

// Helper function to create delayed promises
global.delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Helper function to create failing operations
global.createFailingOperation = (attempts = 1) => {
  let count = 0;
  return () => {
    count++;
    if (count <= attempts) {
      throw new Error(`Operation failed on attempt ${count}`);
    }
    return Promise.resolve(`Success after ${count} attempts`);
  };
};

// Helper function to create slow operations
global.createSlowOperation = (delayMs = 1000, result = 'success') => {
  return async () => {
    await delay(delayMs);
    return result;
  };
};