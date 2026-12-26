import { spawn, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 4310);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Geçersiz PORT değeri.');
const url = `http://localhost:${port}`;

function openBrowser() {
  if (process.platform === 'win32') {
    const child = spawn('explorer.exe', [url], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => console.log(`Tarayıcıda bu adresi açın: ${url}`));
    child.unref();
  } else console.log(`Tarayıcıda bu adresi açın: ${url}`);
}

const alreadyRunning = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1500) })
  .then(response => response.ok ? response.json() : null).catch(() => null);

if (alreadyRunning?.service === 'gym-uye-portali') {
  console.log(`GYM zaten çalışıyor: ${url}`);
  openBrowser();
} else {
  const setup = spawnSync(process.execPath, [join(root, 'scripts', 'init-admin.mjs')], { cwd: root, stdio: 'inherit', windowsHide: true });
  if (setup.status !== 0) process.exit(setup.status || 1);
  const app = createApp();
  app.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `${port} başka bir uygulama tarafından kullanılıyor. Açık sunucu pencerelerini kontrol edin.` : `Sunucu başlatılamadı: ${error.code || error.name}`);
    app.close();
    process.exitCode = 1;
  });
  app.listen(port, '127.0.0.1', () => {
    console.log(`\nGYM hazır: ${url}\nYönetici bilgileri: data/admin-baslangic.txt\nBu pencere açık kaldığı sürece site çalışır. Kapatmak için Ctrl+C.\n`);
    openBrowser();
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close(() => process.exit(0)));
}
