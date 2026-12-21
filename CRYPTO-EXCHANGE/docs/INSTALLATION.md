# CRYPTO EXCHANGE — Installation & Local Execution (Windows PowerShell)

## 1. Prerequisites
- Node.js `v20+` and npm `v10+`
- Optional: MongoDB Community Server running on `127.0.0.1:27017` or a MongoDB Atlas URI (in `NODE_ENV=development`, if local `127.0.0.1:27017` is not running and `USE_EMBEDDED_MONGODB=auto`, the server automatically boots an embedded local MongoDB Replica Set so ACID transactions work out of the box).

## 2. Install Dependencies
```powershell
cd CRYPTO-EXCHANGE\server
npm install

cd ..\client
npm install
```

## 3. Environment Variables
Copy `.env.example` to `.env` in both `server/` and `client/`:

```powershell
Copy-Item CRYPTO-EXCHANGE\server\.env.example CRYPTO-EXCHANGE\server\.env
Copy-Item CRYPTO-EXCHANGE\client\.env.example CRYPTO-EXCHANGE\client\.env
```

Review `CRYPTO-EXCHANGE\server\.env`:
- `PORT=5000`
- `MONGODB_URI=mongodb://127.0.0.1:27017/crypto_exchange` (or Atlas URI)
- `JWT_SECRET=<your_long_random_secret_at_least_16_chars>`
- `CLIENT_URL=http://localhost:5173`

## 4. Run Backend (Terminal 1)
```powershell
cd CRYPTO-EXCHANGE\server
npm run dev
```
Expected URLs:
- API: `http://localhost:5000/api`
- Health: `http://localhost:5000/api/health`

## 5. Run Frontend (Terminal 2)
```powershell
cd CRYPTO-EXCHANGE\client
npm run dev
```
Expected URL:
- Web Client: `http://localhost:5173`

## 6. Run Backend Automated Integration Tests
```powershell
cd CRYPTO-EXCHANGE\server
npm test
```
