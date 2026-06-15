<script setup lang="ts">
import { DropdownMenu } from '@/components/ui/dropdown-menu'

type DropdownMenuProps = InstanceType<typeof DropdownMenu>['$props']

interface Props extends /* @vue-ignore */ DropdownMenuProps {}

const props = defineProps<Props>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
}>()
</script>

<template>
  <DropdownMenu v-bind="props" @update:open="emit('update:open', $event)">
    <slot />
  </DropdownMenu>
</template>
