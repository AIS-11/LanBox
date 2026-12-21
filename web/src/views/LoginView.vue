<script setup>
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api.js';
import { store, setUser, initApp, toast } from '../store.js';
import Icon from '../components/Icon.vue';

const route = useRoute();
const router = useRouter();
const username = ref('');
const password = ref('');
const showPw = ref(false);
const busy = ref(false);
const error = ref('');

async function submit() {
  error.value = '';
  if (!username.value.trim() || !password.value) {
    error.value = '请输入用户名和密码';
    return;
  }
  busy.value = true;
  try {
    const res = await api('/auth/login', { method: 'POST', body: { username: username.value.trim(), password: password.value } });
    setUser(res.user);
    await initApp(true);
    toast(`欢迎回来，${res.user.displayName || res.user.username}`, 'success');
    const redirect = String(route.query.redirect || '');
    if (redirect && redirect.startsWith('/') && !redirect.startsWith('//')) router.replace(redirect);
    else router.replace(res.user.role === 'admin' ? '/admin' : '/');
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}

onMounted(() => { document.title = `登录 · ${store.settings.siteName}`; });
</script>

<template>
  <div class="login-page">
    <!-- 左侧品牌区 -->
    <aside class="login-aside">
      <div class="la-dots" aria-hidden="true"></div>
      <RouterLink to="/" class="la-brand">
        <svg viewBox="0 0 64 64" width="36" height="36" aria-hidden="true">
          <defs>
            <linearGradient id="login-logo" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#4b8dfb" />
              <stop offset="1" stop-color="#2f6fed" />
            </linearGradient>
          </defs>
          <rect width="64" height="64" rx="19" fill="url(#login-logo)" />
          <path d="M20 17h8v23h17v7H20z" fill="#fff" />
          <circle cx="45" cy="21" r="5.5" fill="#2b2f4a" opacity="0.78" />
        </svg>
        <span>
          <span class="la-name">{{ store.settings.siteName }}</span>
          <span class="la-tag mono">LAN FILE &amp; MEDIA HUB</span>
        </span>
      </RouterLink>

      <div class="la-body">
        <div class="kicker no-line">SIGN IN · 登录</div>
        <h2 class="display la-title">你的局域网，<br />值得一个更顺手的<br /><span class="accent">文件站。</span></h2>
        <ul class="la-list">
          <li>
            <span class="la-ico"><Icon name="folder" :size="17" /></span>
            <div>
              <strong>文件共享与权限</strong>
              <p>按目录控制公开、登录可见或指定成员，支持上传、分享链接与打包下载。</p>
            </div>
          </li>
          <li>
            <span class="la-ico"><Icon name="playCircle" :size="17" /></span>
            <div>
              <strong>影音在线播放</strong>
              <p>视频、音乐、图片自动归档，支持断点续播、倍速、字幕与自动连播。</p>
            </div>
          </li>
          <li>
            <span class="la-ico"><Icon name="sync" :size="17" /></span>
            <div>
              <strong>文件自动同步</strong>
              <p>单向镜像或双向同步，增量哈希比对，冲突保留副本，可定时与实时监听。</p>
            </div>
          </li>
        </ul>
      </div>

      <div class="la-foot mono tiny">LAN ONLY · 数据留在这台电脑上</div>
    </aside>

    <!-- 右侧表单 -->
    <main class="login-main">
      <RouterLink to="/" class="back-link">
        <Icon name="arrowLeft" :size="15" /> 返回首页
      </RouterLink>

      <form class="login-form" @submit.prevent="submit">
        <h1 class="display">欢迎回来</h1>
        <p class="muted" style="margin-top: 8px; font-size: 14px">登录后即可访问受保护的共享内容，管理员可进入管理后台。</p>

        <div class="field mt-24">
          <label class="label" for="login-username">用户名</label>
          <div class="input-icon">
            <Icon name="user" :size="16" />
            <input id="login-username" v-model="username" class="input" type="text" autocomplete="username" placeholder="输入用户名" autofocus />
          </div>
        </div>

        <div class="field">
          <label class="label" for="login-password">密码</label>
          <div class="input-icon pw-wrap">
            <Icon name="lock" :size="16" />
            <input id="login-password" v-model="password" class="input" :type="showPw ? 'text' : 'password'" autocomplete="current-password" placeholder="输入密码" />
            <button class="pw-toggle" type="button" :title="showPw ? '隐藏密码' : '显示密码'" @click="showPw = !showPw">
              <Icon :name="showPw ? 'eyeOff' : 'eye'" :size="16" />
            </button>
          </div>
        </div>

        <div v-if="error" class="notice danger" style="margin-bottom: 14px">
          <Icon name="alert" :size="16" />
          <span>{{ error }}</span>
        </div>

        <button class="btn btn-primary btn-lg btn-block" type="submit" :disabled="busy">
          <Icon :name="busy ? 'rotate' : 'login'" :size="17" :class="{ spin: busy }" />
          {{ busy ? '正在登录…' : '登录' }}
        </button>

        <div class="hint" style="margin-top: 16px; text-align: center">
          还没有账号？请联系管理员在「用户管理」中为你创建。
        </div>
      </form>
    </main>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(0, 1.02fr) minmax(0, 0.98fr);
  background: transparent;
}

.login-aside {
  position: relative;
  background:
    radial-gradient(600px 360px at 12% 0%, rgba(59, 130, 246, 0.22) 0%, rgba(59, 130, 246, 0) 62%),
    radial-gradient(520px 360px at 90% 100%, rgba(139, 92, 246, 0.18) 0%, rgba(139, 92, 246, 0) 60%),
    #1b202c;
  color: var(--ink);
  padding: 40px 52px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 100vh;
  border-right: 1px solid var(--line);
}
.la-dots {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(255, 255, 255, 0.07) 1.4px, transparent 1.4px);
  background-size: 24px 24px;
  mask-image: linear-gradient(160deg, rgba(0, 0, 0, 0.9), transparent 66%);
  -webkit-mask-image: linear-gradient(160deg, rgba(0, 0, 0, 0.9), transparent 66%);
  pointer-events: none;
}
.la-brand {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  align-self: flex-start;
}
.la-brand > span { display: flex; flex-direction: column; line-height: 1.2; }
.la-name { font-size: 17px; font-weight: 700; letter-spacing: -0.01em; color: #fff; }
.la-tag { font-size: 9px; letter-spacing: 0.16em; color: var(--muted); margin-top: 3px; }

.la-body {
  position: relative;
  margin: auto 0;
  padding: 36px 0;
}
.la-title {
  font-size: clamp(30px, 3.4vw, 44px);
  margin-top: 18px;
  letter-spacing: -0.02em;
}
.la-list {
  margin-top: 44px;
  display: flex;
  flex-direction: column;
  gap: 22px;
  max-width: 460px;
}
.la-list li {
  display: flex;
  gap: 14px;
  align-items: flex-start;
}
.la-ico {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.07);
  display: grid;
  place-items: center;
  color: #7caeff;
  flex: 0 0 auto;
}
.la-list strong {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.la-list p {
  margin-top: 4px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-2);
}
.la-foot {
  position: relative;
  color: var(--muted);
  letter-spacing: 0.1em;
}

.login-main {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 24px;
  min-height: 100vh;
}
.back-link {
  position: absolute;
  top: 30px;
  left: 34px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted);
  transition: color 0.15s;
}
.back-link:hover { color: var(--ink); }

.login-form {
  width: min(390px, 100%);
}
.login-form h1 { font-size: clamp(28px, 3.4vw, 38px); }
.pw-wrap .input { padding-right: 40px; }
.pw-toggle {
  position: absolute;
  right: 6px;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  color: var(--muted);
}
.pw-toggle:hover { background: var(--paper-2); color: var(--ink); }

@media (max-width: 900px) {
  .login-page { grid-template-columns: 1fr; }
  .login-aside { display: none; }
  .login-main { min-height: 100vh; background: radial-gradient(rgba(255, 255, 255, 0.05) 1.4px, transparent 1.4px) 0 0 / 24px 24px; }
  .back-link { top: 18px; left: 18px; }
}
</style>
