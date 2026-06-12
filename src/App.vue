<template>
  <TooltipProvider>
    <div class="dark min-h-dvh bg-background text-foreground">
      <RouterView />
    </div>
  </TooltipProvider>
</template>

<script setup lang="ts">
import { RouterView } from 'vue-router'
import { TooltipProvider } from '@/components/ui/tooltip'
</script>
