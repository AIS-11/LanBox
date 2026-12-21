<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { streamUrl, downloadUrl, formatBytes } from '../utils.js';
import Icon from './Icon.vue';

const props = defineProps({
  items: { type: Array, required: true },
  startIndex: { type: Number, default: 0 },
});
const emit = defineEmits(['close']);

const idx = ref(Math.min(Math.max(0, props.startIndex), Math.max(0, props.items.length - 1)));
const current = computed(() => props.items[idx.value] || null);
const loaded = ref(false);

watch(idx, () => { loaded.value = false; });

function prev() {
  if (props.items.length < 2) return;
  idx.value = (idx.value - 1 + props.items.length) % props.items.length;
}
function next() {
  if (props.items.length < 2) return;
  idx.value = (idx.value + 1) % props.items.length;
}
function onKey(e) {
  if (e.key === 'Escape') emit('close');
  else if (e.key === 'ArrowLeft') prev();
  else if (e.key === 'ArrowRight') next();
}
onMounted(() => {
  window.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  document.body.style.overflow = '';
});
</script>

<template>
  <Teleport to="body">
    <div class="viewer" role="dialog" aria-modal="true" @click.self="emit('close')">
      <header class="v-top">
        <div class="row gap-10 grow" style="min-width: 0">
          <span class="tag tag-dark mono">{{ idx + 1 }} / {{ items.length }}</span>
          <span class="v-name ellipsis">{{ current?.name }}</span>
          <span v-if="current?.size" class="mono tiny" style="color: rgba(255, 255, 255, 0.55); flex: 0 0 auto">{{ formatBytes(current.size) }}</span>
        </div>
        <div class="row gap-6">
          <a v-if="current" class="v-btn" :href="downloadUrl(current.virtualPath)" title="下载原图">
            <Icon name="download" :size="18" />
          </a>
          <button class="v-btn" type="button" title="关闭 (Esc)" @click="emit('close')">
            <Icon name="x" :size="20" />
          </button>
        </div>
      </header>

      <div class="v-stage" @click.self="emit('close')">
        <button v-if="items.length > 1" class="v-nav prev" type="button" aria-label="上一张" @click="prev">
          <Icon name="arrowLeft" :size="22" />
        </button>
        <div class="v-img-wrap" @click.self="emit('close')">
          <div v-if="!loaded" class="v-loading"><Icon name="rotate" :size="22" class="spin" /></div>
          <img
            v-if="current"
            :key="current.virtualPath"
            class="v-img"
            :class="{ ready: loaded }"
            :src="streamUrl(current.virtualPath)"
            :alt="current.name"
            @load="loaded = true"
            @click.self="emit('close')"
          />
        </div>
        <button v-if="items.length > 1" class="v-nav next" type="button" aria-label="下一张" @click="next">
          <Icon name="arrowRight" :size="22" />
        </button>
      </div>

      <footer v-if="items.length > 1" class="v-strip">
        <button
          v-for="(it, i) in items"
          :key="it.virtualPath"
          type="button"
          class="v-thumb"
          :class="{ active: i === idx }"
          @click="idx = i"
        >
          <img :src="streamUrl(it.virtualPath)" alt="" loading="lazy" />
        </button>
      </footer>
    </div>
  </Teleport>
</template>

<style scoped>
.viewer {
  position: fixed;
  inset: 0;
  z-index: 950;
  background: rgba(8, 9, 11, 0.96);
  backdrop-filter: blur(6px);
  display: flex;
  flex-direction: column;
  color: #f2efe7;
  user-select: none;
}
.v-top {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  flex: 0 0 auto;
}
.v-name {
  font-size: 14px;
  font-weight: 600;
}
.v-btn {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #f2efe7;
  background: rgba(255, 255, 255, 0.08);
  transition: background 0.15s;
  flex: 0 0 auto;
}
.v-btn:hover { background: rgba(255, 255, 255, 0.2); }

.v-stage {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px 64px;
}
.v-img-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
.v-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 6px;
  box-shadow: 0 30px 80px -20px rgba(0, 0, 0, 0.8);
  opacity: 0;
  transition: opacity 0.25s;
}
.v-img.ready { opacity: 1; }
.v-loading {
  position: absolute;
  color: rgba(255, 255, 255, 0.6);
}
.v-nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 44px;
  height: 44px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.09);
  color: #fff;
  transition: background 0.15s, transform 0.15s;
  z-index: 2;
}
.v-nav:hover { background: rgba(255, 255, 255, 0.22); }
.v-nav.prev { left: 14px; }
.v-nav.next { right: 14px; }

.v-strip {
  flex: 0 0 auto;
  display: flex;
  gap: 8px;
  padding: 10px 18px 14px;
  overflow-x: auto;
  justify-content: safe center;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.v-thumb {
  width: 62px;
  height: 46px;
  border-radius: 7px;
  overflow: hidden;
  flex: 0 0 auto;
  opacity: 0.5;
  border: 2px solid transparent;
  transition: opacity 0.15s, border-color 0.15s;
}
.v-thumb:hover { opacity: 0.85; }
.v-thumb.active { opacity: 1; border-color: var(--accent); }
.v-thumb img { width: 100%; height: 100%; object-fit: cover; }

@media (max-width: 640px) {
  .v-stage { padding: 12px 8px; }
  .v-nav { width: 38px; height: 38px; background: rgba(0, 0, 0, 0.5); }
  .v-nav.prev { left: 8px; }
  .v-nav.next { right: 8px; }
}
</style>
