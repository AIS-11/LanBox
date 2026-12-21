import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

fs.mkdirSync(DATA_DIR, { recursive: true });

export class JsonStore {
  constructor(name, defaults) {
    this.file = path.join(DATA_DIR, name);
    this.defaults = defaults;
    this.data = null;
    this._timer = null;
    this.load();
  }

  load() {
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.data = structuredClone(this.defaults);
      this.saveNow();
    }
  }

  save() {
    if (this._timer) clearTimeout(this._timer);
    this._timer = setTimeout(() => this.saveNow(), 60);
  }

  saveNow() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) {
      console.error('保存数据文件失败', this.file, e.message);
    }
  }
}

export const settings = new JsonStore('settings.json', {
  siteName: '蓝匣 LanBox',
  tagline: '局域网共享 · 影音中心 · 文件同步',
  allowGuest: true,
  hideDotFiles: true,
  maxUploadMB: 4096,
});

export const users = new JsonStore('users.json', { items: [] });
export const volumes = new JsonStore('volumes.json', { items: [] });
export const shares = new JsonStore('shares.json', { items: [] });
export const tasks = new JsonStore('sync-tasks.json', { items: [] });
export const mediaIndex = new JsonStore('media-index.json', { builtAt: null, volumes: {} });
