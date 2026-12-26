import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/database.mjs';
import { email, hashPassword } from '../server/security.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = resolve(process.env.GYM_DATA_DIR || join(root, 'data'));
const db = openDatabase(dataDir);
try {
  if (db.prepare("SELECT id FROM users WHERE role='admin'").get()) {
    console.log('Yönetici hesabı zaten var. Parola veya hesap değiştirilmedi.');
  } else {
    const adminEmail = email(process.env.GYM_ADMIN_EMAIL || 'admin@gym.local');
    if (db.prepare('SELECT id FROM users WHERE email=?').get(adminEmail)) throw new Error('Bu e-posta bir üyeye ait. GYM_ADMIN_EMAIL ile farklı bir adres seçin.');
    const secret = randomBytes(18).toString('base64url');
    const passwordHash = await hashPassword(secret);
    db.prepare('INSERT INTO users (name,email,password_hash,role,created_at) VALUES (?,?,?,?,?)')
      .run('Salon Yöneticisi', adminEmail, passwordHash, 'admin', new Date().toISOString());
    const file = join(dataDir, 'admin-baslangic.txt');
    writeFileSync(file, `GYM — İlk yönetici hesabı\n\nE-posta: ${adminEmail}\nParola: ${secret}\n\nYönetici girişi: http://localhost:${process.env.PORT || 4310}/kilit.html?mode=admin\nİlk girişten sonra yönetici panelindeki Parola değiştir bölümünü kullanın.\nBu dosya yalnızca bilgisayarınızdadır; web üzerinden sunulmaz. GitHub'a yüklemeyin.\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    console.log(`Yönetici hesabı oluşturuldu. Giriş bilgileri: ${file}`);
  }
} finally {
  db.close();
}
