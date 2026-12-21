<script setup>
import { toasts, dismissToast } from '../store.js';
import Icon from './Icon.vue';

const iconFor = (type) => ({ success: 'checkCircle', error: 'xCircle', warn: 'alert' }[type] || 'info');
</script>

<template>
  <div class="toast-host" aria-live="polite">
    <TransitionGroup name="toast-item">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.type" @click="dismissToast(t.id)">
        <Icon :name="iconFor(t.type)" :size="17" style="flex: 0 0 auto; margin-top: 1px" />
        <span class="grow">{{ t.message }}</span>
      </div>
    </TransitionGroup>
  </div>
</template>
