<script setup>
import { computed } from 'vue';
import { artFor, formatBytes, mediaInitial, streamUrl, timeAgo } from '../utils.js';
import Icon from './Icon.vue';

const props = defineProps({
  item: { type: Object, required: true },
  uniform: { type: Boolean, default: false },
});
const emit = defineEmits(['open']);

const art = computed(() => artFor(props.item.name || ''));
const kindLabel = computed(() => ({ video: '视频', audio: '音乐', image: '图片' }[props.item.kind] || '媒体'));
const kindIcon = computed(() => ({ video: 'film', audio: 'music', image: 'image' }[props.item.kind] || 'file'));
const posterClass = computed(() => [`p-${props.item.kind}`, { uniform: props.uniform }]);
</script>

<template>
  <article class="mcard card card-hover" tabindex="0" role="button" @click="emit('open', item)" @keydown.enter="emit('open', item)">
    <div class="poster" :class="posterClass" :style="item.kind === 'image' ? null : { background: art.bg }">
      <template v-if="item.kind === 'image'">
        <img class="cover" :src="streamUrl(item.virtualPath)" :alt="item.name" loading="lazy" decoding="async" />
        <div class="shade"></div>
      </template>

      <template v-else-if="item.kind === 'audio'">
        <div class="disc" aria-hidden="true">
          <div class="disc-label" :style="{ background: art.light }">{{ mediaInitial(item.name) }}</div>
        </div>
        <span class="ghost-note" aria-hidden="true">
          <Icon name="music" :size="22" />
        </span>
      </template>

      <template v-else>
        <div class="ghost" aria-hidden="true">{{ mediaInitial(item.name) }}</div>
        <div class="film-strip top" aria-hidden="true"></div>
        <div class="film-strip bottom" aria-hidden="true"></div>
        <span class="ghost-note video" aria-hidden="true">
          <Icon name="film" :size="20" />
        </span>
      </template>

      <span class="kind-tag">
        <Icon :name="kindIcon" :size="12" />
        {{ kindLabel }}
      </span>
      <span v-if="item.kind !== 'image'" class="size-tag mono">{{ formatBytes(item.size) }}</span>

      <span class="hover-play" aria-hidden="true">
        <Icon :name="item.kind === 'image' ? 'search' : 'play'" :size="20" />
      </span>
    </div>

    <div class="mbody">
      <h3 class="mname" :title="item.name">{{ item.name }}</h3>
      <div class="mmeta mono">
        <span class="ellipsis">{{ item.volumeName || '媒体库' }}</span>
        <span v-if="item.size" class="dot">·</span>
        <span v-if="item.size">{{ formatBytes(item.size) }}</span>
        <span v-if="item.mtimeMs" class="dot">·</span>
        <span v-if="item.mtimeMs">{{ timeAgo(item.mtimeMs) }}</span>
      </div>
    </div>
  </article>
</template>

<style scoped>
.mcard {
  overflow: hidden;
  display: flex;
  flex-direction: column;
  cursor: pointer;
  outline: none;
  background: var(--surface);
}
.mcard:focus-visible {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.22);
}

.poster {
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: #1c1f27;
  isolation: isolate;
}
.poster.p-audio {
  aspect-ratio: 1 / 1;
  display: grid;
  place-items: center;
}
.poster.p-image {
  aspect-ratio: 4 / 3;
  background: var(--paper-2);
}
.poster.uniform {
  aspect-ratio: 16 / 10;
}

.cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.5s var(--ease);
}
.poster .shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.18) 0%, transparent 34%, transparent 62%, rgba(0, 0, 0, 0.36) 100%);
}
.mcard:hover .cover {
  transform: scale(1.045);
}

.ghost {
  position: absolute;
  right: -2%;
  bottom: -18%;
  font-family: var(--sans);
  font-size: clamp(96px, 11vw, 168px);
  font-weight: 700;
  line-height: 1;
  color: rgba(255, 255, 255, 0.12);
  user-select: none;
  transition: transform 0.5s var(--ease);
}
.mcard:hover .ghost {
  transform: translateY(-4px) rotate(-2deg);
}

.film-strip {
  position: absolute;
  left: 0;
  right: 0;
  height: 10px;
  background-image: repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.22) 0 8px, transparent 8px 18px);
  opacity: 0.9;
}
.film-strip.top { top: 10px; }
.film-strip.bottom { bottom: 10px; }

.ghost-note {
  position: absolute;
  left: 14px;
  bottom: 26px;
  color: rgba(255, 255, 255, 0.7);
}
.ghost-note.video { bottom: 26px; }

.disc {
  width: 62%;
  aspect-ratio: 1;
  border-radius: 50%;
  background:
    radial-gradient(circle at 50% 50%, transparent 0 33%, rgba(255, 255, 255, 0.07) 33.5% 34.5%, transparent 35% 45%, rgba(255, 255, 255, 0.05) 45.5% 46.5%, transparent 47% 58%, rgba(255, 255, 255, 0.04) 58.5% 59.5%, transparent 60%),
    radial-gradient(circle at 50% 50%, #18191c 0 66%, #0e0f11 67% 100%);
  box-shadow: 0 18px 36px -12px rgba(0, 0, 0, 0.65), inset 0 0 0 1px rgba(255, 255, 255, 0.14);
  display: grid;
  place-items: center;
  transition: transform 0.6s var(--ease);
}
.mcard:hover .disc {
  transform: rotate(28deg) scale(1.03);
}
.disc-label {
  width: 34%;
  aspect-ratio: 1;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-weight: 700;
  font-size: 18px;
  color: #14171a;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.2);
}

.kind-tag {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 21px;
  padding: 0 8px;
  border-radius: 5px;
  background: rgba(10, 12, 18, 0.66);
  backdrop-filter: blur(6px);
  color: #f2f4fa;
  font-size: 11px;
  font-weight: 600;
}
.poster.uniform .kind-tag { top: 8px; left: 8px; }

.size-tag {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 2;
  font-size: 10.5px;
  color: #e8ebf5;
  background: rgba(10, 12, 18, 0.6);
  padding: 2px 7px;
  border-radius: 5px;
  font-weight: 600;
  backdrop-filter: blur(6px);
}

.hover-play {
  position: absolute;
  inset: 0;
  margin: auto;
  width: 50px;
  height: 50px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(59, 130, 246, 0.94);
  color: #fff;
  box-shadow: 0 14px 30px -10px rgba(0, 0, 0, 0.7);
  opacity: 0;
  transform: scale(0.8);
  transition: opacity 0.2s, transform 0.22s var(--ease);
  z-index: 3;
}
.mcard:hover .hover-play,
.mcard:focus-visible .hover-play {
  opacity: 1;
  transform: scale(1);
}
.poster.p-image .hover-play { width: 44px; height: 44px; }

.mbody {
  padding: 12px 14px 14px;
  min-width: 0;
}
.mname {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
  min-height: 2.6em;
}
.mmeta {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 7px;
  font-size: 10.5px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
}
.mmeta .dot { opacity: 0.6; }

@media (max-width: 640px) {
  .hover-play { display: none; }
  .mname { font-size: 13px; min-height: 2.6em; }
  .mbody { padding: 10px 11px 11px; }
}
</style>
