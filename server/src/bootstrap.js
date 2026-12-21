import { users, settings } from './store.js';
import { hashPassword } from './auth.js';
import { randomId } from './util.js';

let createdDefaultAdmin = false;

export function bootstrap() {
  // 补齐后续版本新增的设置项
  for (const [k, v] of Object.entries(settings.defaults)) {
    if (settings.data[k] === undefined) settings.data[k] = v;
  }
  if (!users.data.items.length) {
    users.data.items.push({
      id: randomId('u_', 8),
      username: 'admin',
      displayName: '管理员',
      role: 'admin',
      passwordHash: hashPassword('admin123'),
      disabled: false,
      createdAt: Date.now(),
      lastLoginAt: null,
    });
    users.saveNow();
    createdDefaultAdmin = true;
  }
  return createdDefaultAdmin;
}

export { createdDefaultAdmin };
