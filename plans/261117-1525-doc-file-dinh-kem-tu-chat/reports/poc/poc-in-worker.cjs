// Runs a PoC script inside a worker with the same resourceLimits the repo uses (192 old + 32 young).
const { Worker } = require('node:worker_threads');
const [script, ...args] = process.argv.slice(2);
const w = new Worker(script, { argv: args, resourceLimits: { maxOldGenerationSizeMb: 192, maxYoungGenerationSizeMb: 32 }, stdout: false });
let peakRss = 0; const iv = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 5);
w.on('error', (e) => console.log('worker error:', e.code || '', e.message.slice(0, 100)));
w.on('exit', (c) => { clearInterval(iv); console.log('worker exit', c, 'main peak RSS MB', Math.round(peakRss / 1048576), 'main alive'); });
