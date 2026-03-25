#!/usr/bin/env node

/**
 * SSL Certificate Generation Script
 * Generates self-signed certificates for HTTPS development
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const certDir = path.join(__dirname, 'certs');
const keyFile = path.join(certDir, 'server.key');
const certFile = path.join(certDir, 'server.crt');

// Ensure cert directory exists
if (!fs.existsSync(certDir)) {
  fs.mkdirSync(certDir, { recursive: true });
}

// Check if certificates already exist
if (fs.existsSync(keyFile) && fs.existsSync(certFile)) {
  console.log('✓ SSL certificates already exist in ./certs');
  process.exit(0);
}

console.log('Generating self-signed SSL certificates...');

// Use OpenSSL to generate a self-signed certificate
const openssl = spawn('openssl', [
  'req',
  '-x509',
  '-newkey', 'rsa:2048',
  '-keyout', keyFile,
  '-out', certFile,
  '-days', '365',
  '-nodes',
  '-subj', '/CN=localhost'
], {
  stdio: 'inherit'
});

openssl.on('close', (code) => {
  if (code === 0) {
    console.log('');
    console.log('✓ SSL certificates generated successfully!');
    console.log(`  Key: ${keyFile}`);
    console.log(`  Certificate: ${certFile}`);
  } else {
    console.error('✗ Failed to generate SSL certificates');
    console.error('Make sure OpenSSL is installed on your system');
    process.exit(1);
  }
});

openssl.on('error', (error) => {
  console.error('Error:', error.message);
  console.error('Make sure OpenSSL is installed and available in PATH');
  process.exit(1);
});
