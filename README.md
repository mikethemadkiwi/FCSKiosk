# VibeSSite - HTTP & HTTPS Express Server

A Node.js web server built with Express and Pug that serves content over both HTTP and HTTPS protocols.

## Features

- ✅ **Dual Protocol Support**: Runs on both HTTP and HTTPS simultaneously
- ✅ **Express.js Framework**: Fast, flexible web application framework
- ✅ **Pug Templating**: Clean, intuitive HTML templating engine
- ✅ **SSL/TLS Certificates**: Self-signed certificates for local HTTPS development
- ✅ **Multiple Routes**: Home, Info, and Secure pages
- ✅ **Professional Styling**: Modern gradient design with responsive layout
- ✅ **Error Handling**: 404 and error page templates

## Project Structure

```
vibesite/
├── server.js                 # Main server file
├── generate-certs.js         # SSL certificate generator
├── package.json              # Project dependencies
├── views/                    # Pug templates
│   ├── layout.pug           # Base layout template
│   ├── index.pug            # Home page
│   ├── info.pug             # Server info page
│   ├── secure.pug           # Secure page
│   ├── 404.pug              # 404 error page
│   └── error.pug            # Error page template
├── public/                   # Static files
│   └── styles.css           # CSS styles
└── certs/                   # SSL certificates (auto-generated)
    ├── server.key           # Private key
    └── server.crt           # Certificate
```

## Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Generate SSL Certificates
```bash
npm run generate-certs
```

### 3. Start the Server
```bash
npm start
```

### 4. Access the Server
- **HTTP**: http://localhost:3000
- **HTTPS**: https://localhost:3443

## Prerequisites

- **Node.js** (v14 or higher)
- **npm** or **yarn**
- **OpenSSL** (for certificate generation)

## Setup Instructions

### Installation

1. **Clone or navigate to project**:
   ```bash
   cd vibesite
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Generate SSL certificates** (required for HTTPS):
   ```bash
   npm run generate-certs
   ```

## Running the Server

### Production mode:
```bash
npm start
```

### Development mode (auto-reload):
```bash
npm run dev
```

## Available Routes

| Route | Description |
|-------|-------------|
| `/` | Home page with feature list |
| `/info` | Server connection information |
| `/secure` | Protocol and security status |
| `/*` (404) | Custom 404 error page |

## Accessing the Server

### HTTP (No certificate warnings)
- [http://localhost:3000](http://localhost:3000)
- [http://localhost:3000/info](http://localhost:3000/info)
- [http://localhost:3000/secure](http://localhost:3000/secure)

### HTTPS (Self-signed, may show warnings)
- [https://localhost:3443](https://localhost:3443)
- [https://localhost:3443/info](https://localhost:3443/info)
- [https://localhost:3443/secure](https://localhost:3443/secure)

**Note**: For HTTPS, your browser will show a certificate warning (expected with self-signed certs). Click "Advanced" → "Proceed" to continue.

## Configuration

### Custom Ports

```bash
HTTP_PORT=8000 HTTPS_PORT=8443 npm start
```

**Windows (PowerShell)**:
```powershell
$env:HTTP_PORT=8000; $env:HTTPS_PORT=8443; npm start
```

## Technologies Used

- **Express.js** - Web framework
- **Pug** - HTML templating
- **Node.js HTTPS** - Built-in SSL/TLS support
- **OpenSSL** - Certificate generation

## Troubleshooting

### OpenSSL Not Found
- **Windows**: Install from [OpenSSL](https://slproweb.com/products/Win32OpenSSL.html)
- **macOS**: `brew install openssl`
- **Linux**: `apt-get install openssl`

### Port Already In Use
```bash
HTTP_PORT=3001 HTTPS_PORT=3444 npm start
```

### npm install Fails
Try clearing npm cache:
```bash
npm cache clean --force
npm install
```

## Project Files

- **server.js** - Main server with HTTP/HTTPS support
- **generate-certs.js** - CLI tool to generate SSL certificates
- **views/** - Pug templates for all pages
- **public/** - Static assets
- **certs/** - SSL certificates (auto-generated)

## Extending the Project

### Add New Routes
```javascript
// In server.js
app.get('/newpage', (req, res) => {
  res.render('newpage', { title: 'New Page' });
});
```

### Create New Templates
```pug
// views/newpage.pug
extends layout

block content
  h1 New Page
  p Content here
```

## License

ISC - Feel free to use for your projects!

---

**Enjoy your VibeSSite!** 🎉
