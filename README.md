# Skyhook Arena — 3D multiplayer starter

A small browser-based 3D arcade arena prototype. It uses Three.js for rendering and Socket.IO for live player state. The blaster is intentionally fictional and uses glowing arcade projectiles.

## Requirements
- Node.js 18 or newer
- Internet access for the Three.js CDN (the game renderer is loaded from jsDelivr)

## Run locally
1. Extract the ZIP.
2. Open a terminal in this folder.
3. Run `npm install`
4. Run `npm start`
5. Open `http://localhost:3000` in a browser.
6. Open the same address in another browser/device on the same network, or share your deployed server URL.
7. Enter the same room code. Choose Red or Blue. Up to 3 players can join (1v1 or 1v2).

## Controls
Desktop:
- WASD: move
- Mouse drag while holding left mouse button: look around
- Space: jump
- Shift: slide
- E: grappling-hook dash
- Enter: fire

Mobile:
- Left virtual stick: move
- JUMP / SLIDE / HOOK buttons
- Left FIRE button is enabled by default
- Controls → Show right fire button to enable the second fire button
- Drag the on-screen buttons to reposition them. Positions persist in localStorage.
- Sensitivity slider changes look sensitivity.

## Project structure
- `server.js`: Express + Socket.IO room management, movement sync, arcade projectile hit detection
- `public/js/game.js`: Three.js world, player models, camera and movement
- `public/js/sounds.js`: procedural sound effects
- `public/js/config.js`: tunable gameplay values and default control layout
- `public/js/main.js`: UI, input and networking
- `public/style.css`: responsive HUD and touch controls

## Deploy online
Deploy this folder to a Node.js host that supports persistent WebSocket connections (for example, a Node app host). GitHub Pages alone cannot run `server.js` or Socket.IO server logic. Set the host's start command to `npm start`, then share the deployed HTTPS URL. Both players must connect to the same server and room code.

## Prototype limitations / next steps
This is a playable starter, not a production game. It has simple primitive geometry, no accounts, no matchmaking, no anti-cheat, and minimal server validation. For a public release, add server-authoritative movement, rate limits, authentication, room cleanup, reconnect handling, collision-aware grappling, proper touch look controls, and a secure deployment. The current grappling hook is an arcade forward dash rather than a physics rope. A player respawns after being tagged by an opposing team's projectile.
