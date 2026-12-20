# Gridlock
Run: `npm install && npm start`, then open http://localhost:3000 (phones on the same Wi-Fi: http://YOUR-PC-IP:3000).
Deploy: any Node host (Render, Fly.io, Railway). It serves HTTPS/WSS automatically.
Make it an installable app: `npm i @capacitor/core @capacitor/cli`, then point Capacitor's `server.url` at your deployed URL and run `npx cap add ios|android`.
