<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api.js';
import { store, toast } from '../store.js';
import { streamUrl, downloadUrl, formatBytes, formatDuration, artFor, mediaInitial } from '../utils.js';
import Icon from '../components/Icon.vue';

const route = useRoute();
const router = useRouter();

const path = computed(() => String(route.query.path || ''));
const detail = ref(null);
const loading = ref(true);
const error = ref('');
const videoEl = ref(null);
const stageEl = ref(null);
const listEl = ref(null);

const playing = ref(false);
const started = ref(false);
const waiting = ref(false);
const currentTime = ref(0);
const duration = ref(0);
const buffered = ref(0);
const volume = ref(Number(localStorage.getItem('lanbox_volume') ?? 1));
const muted = ref(false);
const rate = ref(Number(localStorage.getItem('lanbox_rate') || 1));
const controlsVisible = ref(true);
const speedOpen = ref(false);
const subOpen = ref(false);
const subIndex = ref(-1);
const autoNext = ref(localStorage.getItem('lanbox_autonext') !== '0');
const playlistOpen = ref(typeof window !== 'undefined' ? window.innerWidth > 960 : true);
const mediaError = ref('');
const fullscreen = ref(false);
const resumeAt = ref(null);
let hideTimer = null;
let lastSave = 0;
let autoPlayNext = false;

const rates = [0.5, 0.75, 1, 1.25, 1.5, 2];
const isVideo = computed(() => detail.value?.item.kind === 'video');
const art = computed(() => artFor(detail.value?.item.name || ''));
const playlist = computed(() => detail.value?.playlist || []);
const subtitles = computed(() => detail.value?.subtitles || []);
const currentIndex = computed(() => playlist.value.findIndex((x) => x.virtualPath === path.value));
const prevItem = computed(() => (currentIndex.value > 0 ? playlist.value[currentIndex.value - 1] : null));
const nextItem = computed(() => (currentIndex.value >= 0 && currentIndex.value < playlist.value.length - 1 ? playlist.value[currentIndex.value + 1] : null));
const pipSupported = computed(() => isVideo.value && typeof document !== 'undefined' && !!document.pictureInPictureEnabled);

const menusOpen = computed(() => speedOpen.value || subOpen.value);
const controlsShown = computed(() => !isVideo.value || !playing.value || controlsVisible.value || menusOpen.value || waiting.value || !!mediaError.value || resumeAt.value !== null);

const progressStyle = computed(() => {
  const d = duration.value || 0;
  const p = d ? Math.min(100, (currentTime.value / d) * 100) : 0;
  const b = d ? Math.max(p, Math.min(100, (buffered.value / d) * 100)) : 0;
  return {
    background: `linear-gradient(to right, #3b82f6 0%, #3b82f6 ${p}%, rgba(255,255,255,.42) ${p}%, rgba(255,255,255,.42) ${b}%, rgba(255,255,255,.16) ${b}%, rgba(255,255,255,.16) 100%)`,
  };
});
const volStyle = computed(() => {
  const p = (muted.value ? 0 : volume.value) * 100;
  return { background: `linear-gradient(to right, #f7f6ff 0%, #f7f6ff ${p}%, rgba(255,255,255,.2) ${p}%, rgba(255,255,255,.2) 100%)` };
});

/* ------------------------------ 加载 ------------------------------ */

function resetState() {
  playing.value = false;
  started.value = false;
  waiting.value = false;
  currentTime.value = 0;
  duration.value = 0;
  buffered.value = 0;
  controlsVisible.value = true;
  speedOpen.value = false;
  subOpen.value = false;
  subIndex.value = -1;
  mediaError.value = '';
  resumeAt.value = null;
}

async function loadDetail() {
  if (!path.value) {
    router.replace('/media');
    return;
  }
  loading.value = true;
  error.value = '';
  detail.value = null;
  resetState();
  try {
    const res = await api('/media/detail?path=' + encodeURIComponent(path.value));
    detail.value = res;
    subIndex.value = res.subtitles?.length && res.item.kind === 'video' ? 0 : -1;
    document.title = `${res.item.name} · ${store.settings.siteName}`;
    setupMediaSession();
    await nextTick();
    applyVolume();
    applyRate();
    applySubtitle();
    scrollActiveIntoView();
    if (autoPlayNext) {
      autoPlayNext = false;
      requestPlay();
    }
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

/* ------------------------------ 播放控制 ------------------------------ */

function requestPlay() {
  const el = videoEl.value;
  if (!el) return;
  const p = el.play();
  if (p && p.catch) p.catch(() => { playing.value = false; });
}

function togglePlay() {
  const el = videoEl.value;
  if (!el || mediaError.value) return;
  if (el.paused || el.ended) requestPlay();
  else el.pause();
  resetHideTimer();
}

function seekBy(sec) {
  const el = videoEl.value;
  if (!el || !duration.value) return;
  const t = Math.max(0, Math.min(duration.value - 0.1, el.currentTime + sec));
  el.currentTime = t;
  currentTime.value = t;
}

function onSeekInput(e) {
  const t = Number(e.target.value) || 0;
  if (videoEl.value) videoEl.value.currentTime = t;
  currentTime.value = t;
  resumeAt.value = null;
}

function onVolumeInput(e) {
  const v = Number(e.target.value);
  volume.value = v;
  muted.value = v === 0;
  applyVolume();
  localStorage.setItem('lanbox_volume', String(v));
}

function applyVolume() {
  const el = videoEl.value;
  if (!el) return;
  el.volume = Math.max(0, Math.min(1, volume.value));
  el.muted = muted.value || volume.value === 0;
}

function toggleMute() {
  const el = videoEl.value;
  if (!el) return;
  muted.value = !el.muted;
  applyVolume();
}

function applyRate() {
  if (videoEl.value) videoEl.value.playbackRate = rate.value;
}

function setRate(r) {
  rate.value = r;
  applyRate();
  localStorage.setItem('lanbox_rate', String(r));
  speedOpen.value = false;
}

function applySubtitle() {
  const el = videoEl.value;
  if (!el) return;
  const tracks = el.textTracks;
  for (let i = 0; i < tracks.length; i++) {
    tracks[i].mode = i === subIndex.value ? 'showing' : 'disabled';
  }
}

function setSub(i) {
  subIndex.value = i;
  applySubtitle();
  subOpen.value = false;
}

function toggleSpeed() {
  subOpen.value = false;
  speedOpen.value = !speedOpen.value;
}
function toggleSubMenu() {
  speedOpen.value = false;
  subOpen.value = !subOpen.value;
}

/* ------------------------------ 媒体事件 ------------------------------ */

function onLoadedMeta() {
  const el = videoEl.value;
  if (!el || !detail.value) return;
  duration.value = Number.isFinite(el.duration) ? el.duration : 0;
  waiting.value = false;
  applyRate();
  applyVolume();
  applySubtitle();
  try {
    const saved = JSON.parse(localStorage.getItem('lanbox_progress:' + path.value) || 'null');
    if (saved && saved.t > 5 && duration.value && saved.t < duration.value - 8) {
      el.currentTime = saved.t;
      currentTime.value = saved.t;
      resumeAt.value = saved.t;
      const at = saved.t;
      setTimeout(() => { if (resumeAt.value === at) resumeAt.value = null; }, 7000);
    }
  } catch { /* ignore */ }
}

function onProgress() {
  const el = videoEl.value;
  if (!el || !el.buffered || !el.buffered.length) return;
  try { buffered.value = el.buffered.end(el.buffered.length - 1); } catch { /* ignore */ }
}

function onTimeUpdate() {
  const el = videoEl.value;
  if (!el) return;
  currentTime.value = el.currentTime;
  if (Date.now() - lastSave > 2000) {
    lastSave = Date.now();
    saveProgress();
  }
  if (resumeAt.value !== null && Math.abs(el.currentTime - resumeAt.value) > 2) resumeAt.value = null;
}

function saveProgress() {
  if (!detail.value || !duration.value || !Number.isFinite(duration.value)) return;
  const el = videoEl.value;
  if (!el) return;
  const t = el.currentTime;
  const key = 'lanbox_progress:' + path.value;
  try {
    if (t > 5 && t < duration.value - 8) localStorage.setItem(key, JSON.stringify({ t, d: duration.value, at: Date.now() }));
    else localStorage.removeItem(key);
  } catch { /* ignore */ }
}

function onPlay() {
  playing.value = true;
  resetHideTimer();
}
function onPause() {
  playing.value = false;
  controlsVisible.value = true;
  if (hideTimer) clearTimeout(hideTimer);
  saveProgress();
}
function onPlaying() {
  waiting.value = false;
  started.value = true;
  playing.value = true;
}
function onEnded() {
  playing.value = false;
  controlsVisible.value = true;
  try { localStorage.removeItem('lanbox_progress:' + path.value); } catch { /* ignore */ }
  if (autoNext.value && nextItem.value) {
    autoPlayNext = true;
    router.replace({ path: '/play', query: { path: nextItem.value.virtualPath } });
  }
}
function onMediaError() {
  const code = videoEl.value?.error?.code;
  const map = {
    1: '播放被中止',
    2: '读取媒体时发生网络错误',
    3: '媒体解码失败',
    4: '当前浏览器不支持该文件的封装或编码格式（如 MKV、AVI、HEVC 等）',
  };
  mediaError.value = map[code] || '无法播放该媒体文件';
  waiting.value = false;
  playing.value = false;
}

function onVolumeChange() {
  const el = videoEl.value;
  if (!el) return;
  muted.value = el.muted;
  if (!el.muted && el.volume > 0) volume.value = el.volume;
}

/* ------------------------------ 控制栏显隐 ------------------------------ */

function resetHideTimer() {
  if (hideTimer) clearTimeout(hideTimer);
  if (!isVideo.value || !playing.value) return;
  hideTimer = setTimeout(() => {
    if (playing.value && isVideo.value && !menusOpen.value) controlsVisible.value = false;
  }, 2800);
}
function onStageMove() {
  controlsVisible.value = true;
  resetHideTimer();
}
function onStageLeave() {
  if (isVideo.value && playing.value && !menusOpen.value) controlsVisible.value = false;
}

/* ------------------------------ 全屏 / 画中画 ------------------------------ */

function toggleFullscreen() {
  const el = stageEl.value;
  if (!el) return;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else if (el.requestFullscreen) {
    el.requestFullscreen().catch(() => toast('当前浏览器不支持全屏', 'warn'));
  } else if (videoEl.value?.webkitEnterFullscreen) {
    videoEl.value.webkitEnterFullscreen();
  } else {
    toast('当前浏览器不支持全屏', 'warn');
  }
}
function onFsChange() {
  fullscreen.value = document.fullscreenElement === stageEl.value;
}

async function togglePip() {
  const el = videoEl.value;
  if (!el) return;
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await el.requestPictureInPicture();
  } catch {
    toast('无法进入画中画模式', 'warn');
  }
}

/* ------------------------------ 播放列表 ------------------------------ */

function goTrack(item) {
  if (!item || item.virtualPath === path.value) return;
  autoPlayNext = true;
  router.replace({ path: '/play', query: { path: item.virtualPath } });
}

function onTrackClick(item) {
  if (item.virtualPath === path.value) togglePlay();
  else goTrack(item);
}

function scrollActiveIntoView() {
  nextTick(() => {
    const el = listEl.value?.querySelector('.pl-item.active');
    if (el) el.scrollIntoView({ block: 'nearest' });
  });
}

function setAutoNext() {
  localStorage.setItem('lanbox_autonext', autoNext.value ? '1' : '0');
}

/* ------------------------------ 导航 / 键盘 / 媒体会话 ------------------------------ */

function goBack() {
  if (window.history.state?.back) router.back();
  else router.push('/media');
}

function closeMenus() {
  speedOpen.value = false;
  subOpen.value = false;
}

function onKeyDown(e) {
  if (!detail.value) return;
  const tag = e.target?.tagName;
  if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(tag) || e.target?.isContentEditable) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  switch (e.key) {
    case ' ':
    case 'k':
    case 'K':
      e.preventDefault();
      togglePlay();
      break;
    case 'ArrowLeft':
      e.preventDefault();
      seekBy(-5);
      break;
    case 'ArrowRight':
      e.preventDefault();
      seekBy(5);
      break;
    case 'ArrowUp':
      e.preventDefault();
      volume.value = Math.min(1, Math.round((volume.value + 0.05) * 100) / 100);
      muted.value = false;
      applyVolume();
      break;
    case 'ArrowDown':
      e.preventDefault();
      volume.value = Math.max(0, Math.round((volume.value - 0.05) * 100) / 100);
      applyVolume();
      break;
    case 'f':
    case 'F':
      if (isVideo.value) toggleFullscreen();
      break;
    case 'm':
    case 'M':
      toggleMute();
      break;
    case 'Escape':
      closeMenus();
      break;
    default:
      break;
  }
}

function setupMediaSession() {
  if (!('mediaSession' in navigator) || !detail.value) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: detail.value.item.name,
      artist: detail.value.item.volumeName || store.settings.siteName,
      album: store.settings.siteName,
    });
  } catch { /* ignore */ }
}

function setupMediaSessionHandlers() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.setActionHandler('play', () => requestPlay());
    navigator.mediaSession.setActionHandler('pause', () => videoEl.value?.pause());
    navigator.mediaSession.setActionHandler('seekbackward', () => seekBy(-10));
    navigator.mediaSession.setActionHandler('seekforward', () => seekBy(10));
    navigator.mediaSession.setActionHandler('previoustrack', () => prevItem.value && goTrack(prevItem.value));
    navigator.mediaSession.setActionHandler('nexttrack', () => nextItem.value && goTrack(nextItem.value));
    navigator.mediaSession.setActionHandler('seekto', (d) => {
      if (videoEl.value && d.seekTime != null) videoEl.value.currentTime = d.seekTime;
    });
  } catch { /* ignore */ }
}

function beforeUnload() {
  saveProgress();
}

watch(path, () => {
  closeMenus();
  loadDetail();
});

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('fullscreenchange', onFsChange);
  window.addEventListener('beforeunload', beforeUnload);
  document.addEventListener('click', closeMenus);
  setupMediaSessionHandlers();
  loadDetail();
});

onBeforeUnmount(() => {
  saveProgress();
  window.removeEventListener('keydown', onKeyDown);
  document.removeEventListener('fullscreenchange', onFsChange);
  window.removeEventListener('beforeunload', beforeUnload);
  document.removeEventListener('click', closeMenus);
  if (hideTimer) clearTimeout(hideTimer);
  document.title = store.settings.siteName || '蓝匣 LanBox';
});
</script>

<template>
  <div class="player-shell">
    <!-- 加载 -->
    <div v-if="loading" class="p-state">
      <Icon name="rotate" :size="30" class="spin" />
      <div class="p-state-text">正在加载媒体…</div>
    </div>

    <!-- 错误 -->
    <div v-else-if="error" class="p-state">
      <div class="p-state-ico"><Icon name="alert" :size="28" /></div>
      <h2>无法打开该媒体</h2>
      <p>{{ error }}</p>
      <div class="row gap-10 mt-12">
        <button class="btn btn-p-light" type="button" @click="goBack"><Icon name="arrowLeft" :size="15" /> 返回</button>
        <button class="btn btn-p-ghost" type="button" @click="loadDetail"><Icon name="refresh" :size="15" /> 重试</button>
      </div>
    </div>

    <!-- 播放器主体 -->
    <div v-else-if="detail" class="player-main" :class="{ 'with-pl': playlistOpen }">
      <section
        ref="stageEl"
        class="stage-wrap"
        :class="{ 'is-audio': !isVideo, 'controls-hidden': isVideo && !controlsShown }"
        @mousemove="onStageMove"
        @mouseleave="onStageLeave"
      >
        <!-- 顶栏 -->
        <header class="p-top" :class="{ 'is-hidden': isVideo && !controlsShown }">
          <button class="p-icon-btn" type="button" title="返回" @click="goBack">
            <Icon name="arrowLeft" :size="20" />
          </button>
          <div class="p-top-title grow">
            <div class="ellipsis name">{{ detail.item.name }}</div>
            <div class="ellipsis meta mono">{{ detail.item.volumeName }} · {{ formatBytes(detail.item.size) }}</div>
          </div>
          <a class="p-icon-btn" :href="downloadUrl(path)" title="下载原文件">
            <Icon name="download" :size="18" />
          </a>
          <button class="p-icon-btn" :class="{ on: playlistOpen }" type="button" :title="playlistOpen ? '收起播放列表' : '展开播放列表'" @click="playlistOpen = !playlistOpen">
            <Icon name="list" :size="19" />
          </button>
        </header>

        <div class="stage-body" :class="isVideo ? 'mode-video' : 'mode-audio'">
          <video
            ref="videoEl"
            class="media-el"
            :class="isVideo ? 'video-el' : 'audio-el'"
            :src="streamUrl(path)"
            playsinline
            preload="metadata"
            :poster="undefined"
            @click="isVideo && togglePlay()"
            @dblclick="isVideo && toggleFullscreen()"
            @play="onPlay"
            @pause="onPause"
            @playing="onPlaying"
            @waiting="waiting = true"
            @timeupdate="onTimeUpdate"
            @loadedmetadata="onLoadedMeta"
            @durationchange="onLoadedMeta"
            @progress="onProgress"
            @canplay="waiting = false"
            @ended="onEnded"
            @error="onMediaError"
            @volumechange="onVolumeChange"
          >
            <template v-if="isVideo">
              <track
                v-for="(s, i) in subtitles"
                :key="s.url"
                kind="subtitles"
                :src="s.url"
                :label="s.label"
                :srclang="s.lang || 'zh'"
                :default="i === 0"
              />
            </template>
          </video>

          <!-- 音频模式：唱片封面 -->
          <template v-if="!isVideo">
            <div class="audio-art" :style="{ background: art.bg }" @click="togglePlay">
              <div class="audio-disc" :class="{ spinning: playing }">
                <div class="audio-label" :style="{ background: art.light }">{{ mediaInitial(detail.item.name) }}</div>
              </div>
              <span class="audio-note" aria-hidden="true"><Icon name="music" :size="18" /></span>
              <div class="audio-eq" :class="{ on: playing }" aria-hidden="true">
                <i v-for="n in 5" :key="n" :style="{ animationDelay: `${n * 0.12}s` }"></i>
              </div>
            </div>
            <div class="audio-info">
              <div class="kicker no-line" style="color: rgba(236, 234, 255, 0.5)">{{ detail.item.volumeName }} · {{ formatBytes(detail.item.size) }}</div>
              <h1 class="audio-title">{{ detail.item.name }}</h1>
              <div class="mono tiny" style="color: rgba(236, 234, 255, 0.5)">
                第 {{ currentIndex + 1 }} / {{ playlist.length }} 首 · 本地音乐
              </div>
            </div>
          </template>

          <!-- 缓冲 / 起播 -->
          <div v-if="waiting || (playing && !started)" class="center-spin"><Icon name="rotate" :size="34" class="spin" /></div>
          <button v-else-if="isVideo && !playing && !mediaError && !started" class="big-play" type="button" aria-label="播放" @click.stop="togglePlay">
            <Icon name="play" :size="30" />
          </button>

          <!-- 续播提示 -->
          <Transition name="fade">
            <div v-if="resumeAt !== null" class="resume-tip" @click="resumeAt = null">
              <Icon name="history" :size="15" /> 已从 {{ formatDuration(resumeAt) }} 继续播放
              <Icon name="x" :size="13" />
            </div>
          </Transition>

          <!-- 播放出错 -->
          <div v-if="mediaError" class="media-error">
            <div class="me-ico"><Icon name="alert" :size="26" /></div>
            <div class="me-title">{{ isVideo ? '无法播放此视频' : '无法播放此音频' }}</div>
            <div class="me-desc">{{ mediaError }}。可以下载原文件后使用本地播放器观看。</div>
            <a class="btn btn-p-light mt-8" :href="downloadUrl(path)"><Icon name="download" :size="15" /> 下载文件</a>
          </div>

          <!-- 控制栏（视频为悬浮层，音频为内联） -->
          <div v-show="isVideo ? controlsShown : true" class="controls" :class="isVideo ? 'ctl-overlay' : 'ctl-inline'" @click.stop>
            <div class="ctl-progress">
              <span class="t mono">{{ formatDuration(currentTime) }}</span>
              <input
                class="p-range"
                type="range"
                min="0"
                :max="duration || 0"
                step="0.1"
                :value="currentTime"
                :style="progressStyle"
                aria-label="播放进度"
                :disabled="!duration"
                @input="onSeekInput"
              />
              <span class="t mono">{{ duration ? formatDuration(duration) : '--:--' }}</span>
            </div>
            <div class="ctl-row">
              <div class="ctl-left row gap-2">
                <button class="cbtn" type="button" :title="playing ? '暂停 (空格)' : '播放 (空格)'" @click="togglePlay">
                  <Icon :name="playing ? 'pause' : 'play'" :size="22" />
                </button>
                <button class="cbtn" type="button" title="后退 10 秒 (←)" @click="seekBy(-10)"><span class="cbtn-txt">−10s</span></button>
                <button class="cbtn" type="button" title="前进 10 秒 (→)" @click="seekBy(10)"><span class="cbtn-txt">+10s</span></button>
                <button v-if="prevItem" class="cbtn hide-sm" type="button" title="上一项" @click="goTrack(prevItem)">
                  <Icon name="skipBack" :size="17" />
                </button>
                <button v-if="nextItem" class="cbtn hide-sm" type="button" title="下一项" @click="goTrack(nextItem)">
                  <Icon name="skipForward" :size="17" />
                </button>
              </div>

              <div class="ctl-title ellipsis">{{ detail.item.name }}</div>

              <div class="ctl-right row gap-2">
                <div class="pop-wrap" @click.stop>
                  <button class="cbtn cbtn-txt" type="button" title="播放速度" @click="toggleSpeed">{{ rate }}x</button>
                  <Transition name="fade">
                    <div v-if="speedOpen" class="pop-menu up">
                      <button v-for="r in rates" :key="r" type="button" class="pop-item" :class="{ active: Math.abs(rate - r) < 0.01 }" @click="setRate(r)">{{ r }}x</button>
                    </div>
                  </Transition>
                </div>
                <div v-if="subtitles.length && isVideo" class="pop-wrap" @click.stop>
                  <button class="cbtn" :class="{ on: subIndex >= 0 }" type="button" title="字幕" @click="toggleSubMenu">
                    <Icon name="subtitles" :size="20" />
                  </button>
                  <Transition name="fade">
                    <div v-if="subOpen" class="pop-menu up right">
                      <button type="button" class="pop-item" :class="{ active: subIndex === -1 }" @click="setSub(-1)">关闭字幕</button>
                      <button v-for="(s, i) in subtitles" :key="s.url" type="button" class="pop-item" :class="{ active: subIndex === i }" @click="setSub(i)">{{ s.label }}</button>
                    </div>
                  </Transition>
                </div>
                <div class="vol-wrap row gap-4">
                  <button class="cbtn" type="button" :title="muted ? '取消静音 (M)' : '静音 (M)'" @click="toggleMute">
                    <Icon :name="muted || volume === 0 ? 'volumeX' : 'volume'" :size="19" />
                  </button>
                  <input class="v-range" type="range" min="0" max="1" step="0.05" :value="muted ? 0 : volume" :style="volStyle" aria-label="音量" @input="onVolumeInput" />
                </div>
                <button v-if="isVideo" class="cbtn" type="button" :title="fullscreen ? '退出全屏 (F)' : '全屏 (F)'" @click="toggleFullscreen">
                  <Icon :name="fullscreen ? 'minimize' : 'maximize'" :size="19" />
                </button>
                <button v-if="pipSupported" class="cbtn hide-sm" type="button" title="画中画" @click="togglePip">
                  <Icon name="pip" :size="19" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 播放列表 -->
      <aside class="pl-aside" :class="{ open: playlistOpen }">
        <div class="pl-head">
          <div>
            <div class="kicker no-line" style="color: rgba(236, 234, 255, 0.45)">PLAYLIST</div>
            <div class="pl-title">播放列表 <span class="mono pl-count">{{ playlist.length }}</span></div>
          </div>
          <button class="p-icon-btn" type="button" title="收起" @click="playlistOpen = false"><Icon name="x" :size="18" /></button>
        </div>
        <div class="pl-opt row between">
          <span class="tiny" style="color: rgba(236, 234, 255, 0.62)">播完自动播放下一项</span>
          <label class="switch dark">
            <input v-model="autoNext" type="checkbox" @change="setAutoNext" />
            <span class="track"></span>
          </label>
        </div>
        <div ref="listEl" class="pl-list">
          <button
            v-for="(item, i) in playlist"
            :key="item.virtualPath"
            type="button"
            class="pl-item"
            :class="{ active: item.virtualPath === path }"
            @click="onTrackClick(item)"
          >
            <span class="pl-idx mono">
              <Icon v-if="item.virtualPath === path && playing" name="volume" :size="14" />
              <template v-else>{{ String(i + 1).padStart(2, '0') }}</template>
            </span>
            <span class="pl-info">
              <span class="pl-name">{{ item.name }}</span>
              <span class="pl-meta mono">{{ formatBytes(item.size) }}</span>
            </span>
          </button>
        </div>
      </aside>
      <div v-if="playlistOpen" class="pl-backdrop" @click="playlistOpen = false"></div>
    </div>
  </div>
</template>

<style scoped>
.player-shell {
  --p-bg: #141721;
  --p-panel: #1c2130;
  --p-text: #eceff7;
  --p-muted: rgba(236, 239, 247, 0.6);
  --p-line: rgba(255, 255, 255, 0.1);
  position: fixed;
  inset: 0;
  z-index: 500;
  background: var(--p-bg);
  color: var(--p-text);
  overflow: hidden;
  font-family: var(--sans);
}

/* 状态页 */
.p-state {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  text-align: center;
  padding: 24px;
  color: var(--p-muted);
}
.p-state-text { font-size: 14px; }
.p-state-ico {
  width: 64px;
  height: 64px;
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.06);
  display: grid;
  place-items: center;
  color: #7caeff;
}
.p-state h2 { color: var(--p-text); font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }
.p-state p { max-width: 440px; font-size: 14px; line-height: 1.65; }

.btn-p-light {
  background: var(--p-text);
  border-color: var(--p-text);
  color: #2b2f4a;
}
.btn-p-light:hover { background: #fff; border-color: #fff; }
.btn-p-ghost {
  background: transparent;
  border-color: rgba(255, 255, 255, 0.22);
  color: var(--p-text);
}
.btn-p-ghost:hover { border-color: rgba(255, 255, 255, 0.6); }

/* 布局 */
.player-main {
  height: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 0;
  transition: grid-template-columns 0.28s var(--ease);
}
.player-main.with-pl {
  grid-template-columns: minmax(0, 1fr) 330px;
}
.stage-wrap {
  position: relative;
  min-width: 0;
  height: 100%;
  background: radial-gradient(120% 90% at 50% 0%, #20233c 0%, #14162a 62%);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.stage-wrap.controls-hidden { cursor: none; }

/* 顶栏 */
.p-top {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 12;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  background: linear-gradient(180deg, rgba(6, 7, 9, 0.82) 0%, rgba(6, 7, 9, 0.4) 62%, transparent 100%);
  transition: opacity 0.25s, transform 0.25s;
}
.p-top.is-hidden { opacity: 0; transform: translateY(-8px); pointer-events: none; }
.p-top-title { min-width: 0; }
.p-top-title .name { font-size: 14.5px; font-weight: 700; letter-spacing: -0.01em; }
.p-top-title .meta { font-size: 10.5px; color: var(--p-muted); margin-top: 2px; }
.p-icon-btn {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--p-text);
  background: rgba(255, 255, 255, 0.08);
  transition: background 0.15s;
  flex: 0 0 auto;
}
.p-icon-btn:hover { background: rgba(255, 255, 255, 0.2); }
.p-icon-btn.on { background: var(--p-text); color: #2b2f4a; }

/* 舞台 */
.stage-body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.stage-body.mode-video { background: #000; }
.stage-body.mode-audio {
  padding: 76px 24px 30px;
  overflow-y: auto;
  justify-content: safe center;
}
.media-el { outline: none; }
.video-el {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #000;
  cursor: pointer;
}
.audio-el {
  position: absolute;
  width: 2px;
  height: 2px;
  opacity: 0.01;
  pointer-events: none;
  left: -10px;
  bottom: 0;
}

/* 音频视觉 */
.audio-art {
  position: relative;
  width: min(300px, 62vw);
  aspect-ratio: 1;
  border-radius: 26px;
  display: grid;
  place-items: center;
  box-shadow: 0 40px 80px -30px rgba(0, 0, 0, 0.85), inset 0 0 0 1px rgba(255, 255, 255, 0.12);
  cursor: pointer;
  overflow: hidden;
  flex: 0 0 auto;
}
.audio-disc {
  width: 66%;
  aspect-ratio: 1;
  border-radius: 50%;
  background:
    radial-gradient(circle at 50% 50%, transparent 0 33%, rgba(255, 255, 255, 0.08) 33.5% 34.5%, transparent 35% 45%, rgba(255, 255, 255, 0.06) 45.5% 46.5%, transparent 47% 58%, rgba(255, 255, 255, 0.05) 58.5% 59.5%, transparent 60%),
    radial-gradient(circle at 50% 50%, #20233c 0 66%, #14162a 67% 100%);
  box-shadow: 0 24px 44px -14px rgba(0, 0, 0, 0.7), inset 0 0 0 1px rgba(255, 255, 255, 0.14);
  display: grid;
  place-items: center;
  animation: disc-spin 16s linear infinite;
  animation-play-state: paused;
}
.audio-disc.spinning { animation-play-state: running; }
.audio-label {
  width: 36%;
  aspect-ratio: 1;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-weight: 800;
  font-size: 24px;
  color: #2b2f4a;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.22);
}
.audio-note {
  position: absolute;
  top: 16px;
  left: 16px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.35);
  display: grid;
  place-items: center;
  color: rgba(255, 255, 255, 0.8);
}
.audio-eq {
  position: absolute;
  right: 18px;
  bottom: 16px;
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 20px;
}
.audio-eq i {
  width: 3px;
  height: 5px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.85);
}
.audio-eq.on i { animation: eq-bounce 0.9s ease-in-out infinite alternate; }
@keyframes eq-bounce {
  0% { height: 4px; }
  100% { height: 20px; }
}
@keyframes disc-spin {
  to { transform: rotate(360deg); }
}
.audio-info {
  margin-top: 26px;
  text-align: center;
  max-width: 660px;
}
.audio-title {
  font-size: clamp(20px, 2.6vw, 30px);
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.25;
  margin: 8px 0 10px;
  word-break: break-word;
}

/* 中央播放按钮 / 缓冲 */
.big-play {
  position: absolute;
  z-index: 5;
  width: 84px;
  height: 84px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, #60a5fa, #3b82f6);
  color: #fff;
  box-shadow: 0 20px 46px -12px rgba(0, 0, 0, 0.7);
  transition: transform 0.2s var(--ease), background 0.2s;
}
.big-play:hover { transform: scale(1.06); background: linear-gradient(135deg, #7caeff, #2f6fed); }
.big-play svg { margin-left: 4px; }
.center-spin {
  position: absolute;
  z-index: 6;
  color: rgba(236, 234, 255, 0.9);
  pointer-events: none;
}

/* 续播提示 */
.resume-tip {
  position: absolute;
  top: 72px;
  left: 18px;
  z-index: 8;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  background: rgba(12, 14, 16, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(8px);
  font-size: 12px;
  color: var(--p-text);
  cursor: pointer;
}

/* 播放错误 */
.media-error {
  position: absolute;
  inset: 0;
  z-index: 9;
  background: rgba(9, 10, 12, 0.92);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 24px;
  gap: 7px;
}
.me-ico {
  width: 58px;
  height: 58px;
  border-radius: 18px;
  background: rgba(59, 130, 246, 0.18);
  color: #7caeff;
  display: grid;
  place-items: center;
  margin-bottom: 4px;
}
.me-title { font-size: 18px; font-weight: 800; }
.me-desc { font-size: 13.5px; color: var(--p-muted); max-width: 420px; line-height: 1.6; }

/* 控制栏 */
.controls {
  z-index: 10;
  width: 100%;
  padding: 0 18px;
}
.ctl-overlay {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 34px 18px 14px;
  background: linear-gradient(0deg, rgba(5, 6, 8, 0.9) 0%, rgba(5, 6, 8, 0.55) 55%, transparent 100%);
}
.ctl-inline {
  margin-top: 24px;
  max-width: 680px;
  padding: 0;
  position: static;
}
.ctl-progress {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ctl-progress .t {
  font-size: 11px;
  color: var(--p-muted);
  min-width: 38px;
  text-align: center;
  flex: 0 0 auto;
  font-variant-numeric: tabular-nums;
}
.ctl-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  min-height: 40px;
}
.ctl-left, .ctl-right { flex: 0 0 auto; }
.ctl-left { gap: 2px; }
.ctl-right { gap: 2px; }
.ctl-title {
  flex: 1 1 auto;
  text-align: left;
  font-size: 12.5px;
  font-weight: 600;
  color: rgba(236, 234, 255, 0.72);
  padding: 0 10px;
  min-width: 0;
}
.mode-audio .ctl-title { display: none; }

.cbtn {
  height: 36px;
  min-width: 36px;
  padding: 0 8px;
  border-radius: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--p-text);
  transition: background 0.15s, color 0.15s;
  flex: 0 0 auto;
}
.cbtn:hover { background: rgba(255, 255, 255, 0.13); }
.cbtn.on { color: #7caeff; }
.cbtn-txt {
  font-size: 11.5px;
  font-weight: 700;
  font-family: var(--mono);
  letter-spacing: -0.02em;
  min-width: 40px;
}

/* 进度条 */
.p-range, .v-range {
  -webkit-appearance: none;
  appearance: none;
  height: 4px;
  border-radius: 999px;
  outline: none;
  cursor: pointer;
  margin: 0;
  transition: height 0.15s;
}
.p-range { flex: 1 1 auto; min-width: 0; }
.p-range:hover { height: 6px; }
.v-range { width: 68px; flex: 0 0 auto; }
.p-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #fff;
  border: none;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5);
  transition: transform 0.15s;
}
.p-range:hover::-webkit-slider-thumb { transform: scale(1.15); }
.p-range::-moz-range-thumb {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #fff;
  border: none;
}
.v-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #fff;
  border: none;
}
.v-range::-moz-range-thumb {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #fff;
  border: none;
}
.p-range:disabled { cursor: default; }

/* 弹出菜单 */
.pop-wrap { position: relative; }
.pop-menu {
  position: absolute;
  bottom: calc(100% + 10px);
  left: 50%;
  transform: translateX(-50%);
  min-width: 104px;
  padding: 5px;
  border-radius: 12px;
  background: rgba(27, 30, 51, 0.97);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 18px 40px -12px rgba(0, 0, 0, 0.75);
  display: flex;
  flex-direction: column;
  gap: 1px;
  z-index: 20;
}
.pop-menu.right { left: auto; right: -10px; transform: none; min-width: 150px; }
.pop-item {
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  font-size: 13px;
  color: rgba(236, 234, 255, 0.85);
  text-align: left;
  white-space: nowrap;
  transition: background 0.12s, color 0.12s;
}
.pop-item:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
.pop-item.active { color: #7caeff; font-weight: 700; }

/* 播放列表 */
.pl-aside {
  height: 100%;
  min-width: 0;
  background: var(--p-panel);
  border-left: 1px solid var(--p-line);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s;
}
.pl-aside.open { opacity: 1; pointer-events: auto; }
.pl-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 16px 16px 10px 18px;
}
.pl-title { font-size: 16px; font-weight: 800; letter-spacing: -0.01em; margin-top: 3px; }
.pl-count {
  font-size: 11px;
  font-weight: 600;
  color: var(--p-muted);
  background: rgba(255, 255, 255, 0.08);
  padding: 2px 7px;
  border-radius: 999px;
  margin-left: 4px;
  vertical-align: 2px;
}
.pl-opt {
  padding: 8px 18px 12px;
  border-bottom: 1px solid var(--p-line);
}
.switch.dark .track { background: rgba(255, 255, 255, 0.16); border-color: transparent; }
.switch.dark input:checked + .track { background: var(--accent); }
.pl-list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pl-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 10px;
  text-align: left;
  color: rgba(236, 234, 255, 0.82);
  transition: background 0.12s;
  width: 100%;
}
.pl-item:hover { background: rgba(255, 255, 255, 0.06); }
.pl-item.active { background: rgba(224, 67, 42, 0.16); color: #fff; }
.pl-idx {
  width: 26px;
  text-align: center;
  font-size: 10.5px;
  color: var(--p-muted);
  flex: 0 0 auto;
}
.pl-item.active .pl-idx { color: #7caeff; }
.pl-info { min-width: 0; display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; }
.pl-name {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pl-item.active .pl-name { color: #fff; }
.pl-meta { font-size: 10px; color: var(--p-muted); }
.pl-list::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.18); background-clip: content-box; border: 3px solid transparent; }
.pl-backdrop { display: none; }

/* 字幕：抬升到控制栏上方，并增强可读性 */
.video-el::-webkit-media-text-track-container {
  transform: translateY(-64px);
  transition: transform 0.25s var(--ease);
}
.stage-wrap.controls-hidden .video-el::-webkit-media-text-track-container {
  transform: translateY(-14px);
}
.video-el::cue {
  background: rgba(8, 9, 11, 0.72);
  color: #fff;
  font-family: var(--sans);
  font-weight: 600;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.7);
}

/* 全屏模式微调 */
.stage-wrap:fullscreen { background: #000; }
.stage-wrap:fullscreen .p-top { background: linear-gradient(180deg, rgba(0, 0, 0, 0.75) 0%, transparent 100%); }

@media (max-width: 960px) {
  .player-main, .player-main.with-pl { grid-template-columns: minmax(0, 1fr) 0; }
  .pl-aside {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(320px, 86vw);
    z-index: 40;
    transform: translateX(102%);
    transition: transform 0.28s var(--ease), opacity 0.2s;
  }
  .pl-aside.open { transform: none; box-shadow: -20px 0 60px rgba(0, 0, 0, 0.6); }
  .pl-backdrop {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 35;
    background: rgba(0, 0, 0, 0.5);
  }
}

@media (max-width: 640px) {
  .p-top { padding: 10px 10px; }
  .p-top-title .name { font-size: 13px; }
  .controls { padding: 0 10px; }
  .ctl-overlay { padding: 30px 10px 10px; }
  .ctl-title { display: none; }
  .ctl-row { gap: 2px; }
  .cbtn { padding: 0 6px; min-width: 34px; }
  .hide-sm { display: none; }
  .v-range { display: none; }
  .audio-art { width: min(230px, 58vw); border-radius: 22px; }
  .audio-title { font-size: 19px; }
  .stage-body.mode-audio { padding: 70px 16px 22px; }
  .big-play { width: 70px; height: 70px; }
  .resume-tip { top: 62px; left: 10px; }
}
</style>
