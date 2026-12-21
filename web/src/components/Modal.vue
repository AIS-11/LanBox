<script setup>
import { onMounted, onBeforeUnmount } from 'vue';
import Icon from './Icon.vue';

const props = defineProps({
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  size: { type: String, default: '' },
  closeOnMask: { type: Boolean, default: true },
});
const emit = defineEmits(['close']);

function onKey(e) {
  if (e.key === 'Escape') emit('close');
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
    <Transition name="modal" appear>
      <div class="modal-mask" @mousedown.self="closeOnMask && emit('close')">
        <div class="modal" :class="size" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div class="grow">
              <div class="modal-title">{{ title }}</div>
              <div v-if="subtitle" class="modal-sub">{{ subtitle }}</div>
            </div>
            <button class="btn-icon" type="button" aria-label="关闭" @click="emit('close')">
              <Icon name="x" :size="18" />
            </button>
          </div>
          <div class="modal-body">
            <slot />
          </div>
          <div v-if="$slots.footer" class="modal-foot">
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
