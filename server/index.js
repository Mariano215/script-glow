import { createApp } from './app.js';
import { loadConnections } from './connections.js';
// PORT lets a second copy run beside the installed one on its own data directory.
const port = Number(process.env.PORT) || 3001;
const connections = await loadConnections();
createApp({ connections }).listen(port, '127.0.0.1', () => console.log(`Script Glow: http://127.0.0.1:${port} · ${connections.name}`));
