<template><template v-for="(node, index) in nodes" :key="index"><template v-if="node.type === 'text'">{{ node.text }}</template><code v-else-if="node.type === 'code'" class="rt-inline-code">{{ node.text }}</code><div v-else-if="node.type === 'codeblock'" class="rt-codeblock"><div class="rt-codeblock-header"><span class="rt-codeblock-lang">{{ node.lang || 'code' }}</span><button type="button" class="rt-codeblock-copy" @click="copyCode(index, node.code)">{{ copiedIndex === index ? 'コピー済み' : 'コピー' }}</button></div><pre class="rt-codeblock-pre"><code>{{ node.code }}</code></pre></div><blockquote v-else-if="node.type === 'blockquote'" class="rt-quote"><RichTextRenderer :nodes="node.children" /></blockquote><span v-else-if="node.type === 'mention'" class="mention-token" :class="{ 'mention-token-self': node.isSelfMention }">{{ node.text }}</span><a v-else-if="node.type === 'link'" :href="node.url" target="_blank" rel="noopener noreferrer" class="rt-link">{{ node.label }}</a><strong v-else-if="node.type === 'bold'" class="rt-bold"><RichTextRenderer :nodes="node.children" /></strong><em v-else-if="node.type === 'italic'" class="rt-italic"><RichTextRenderer :nodes="node.children" /></em><s v-else-if="node.type === 'strike'" class="rt-strike"><RichTextRenderer :nodes="node.children" /></s><span v-else-if="node.type === 'color'" :class="`rt-color-${node.value}`"><RichTextRenderer :nodes="node.children" /></span><span v-else-if="node.type === 'bg'" class="rt-bg" :class="`rt-bg-${node.value}`"><RichTextRenderer :nodes="node.children" /></span></template></template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import type { RichNode } from '@/utils/richText';

defineOptions({
  name: 'RichTextRenderer',
});

defineProps<{
  nodes: RichNode[];
}>();

const copiedIndex = ref<number | null>(null);
let copyTimer: ReturnType<typeof setTimeout> | null = null;

async function copyCode(index: number, code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    copiedIndex.value = index;
    if (copyTimer) {
      clearTimeout(copyTimer);
    }
    copyTimer = setTimeout(() => {
      copiedIndex.value = null;
    }, 1600);
  } catch {
    // クリップボード非対応時は無視
  }
}

onBeforeUnmount(() => {
  if (copyTimer) {
    clearTimeout(copyTimer);
  }
});
</script>

<style scoped>
.mention-token {
  display: inline;
  padding: 0.08em 0.36em;
  border-radius: 6px;
  font-size: 0.94em;
  font-weight: 700;
  background: rgba(180, 120, 20, 0.14);
  color: var(--cc-sidebar-active-text);
  box-decoration-break: clone;
}

.mention-token-self {
  background: rgba(234, 88, 12, 0.15);
  color: #c2410c;
}

.rt-inline-code {
  display: inline;
  padding: 0.08em 0.36em;
  border-radius: 5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.88em;
  background: rgba(15, 23, 42, 0.09);
  border: 1px solid rgba(15, 23, 42, 0.12);
  color: inherit;
  box-decoration-break: clone;
}

.rt-quote {
  margin: 0.3rem 0;
  padding: 0.3rem 0.65rem;
  border-left: 3px solid #d97706;
  border-radius: 0 8px 8px 0;
  background: rgba(15, 23, 42, 0.055);
  color: inherit;
  opacity: 0.92;
}

.rt-codeblock {
  margin: 0.35rem 0;
  border-radius: 10px;
  overflow: hidden;
  background: #1e2433;
  color: #e2e8f0;
  border: 1px solid rgba(255, 255, 255, 0.12);
  text-align: left;
  white-space: normal;
}

.rt-codeblock-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.28rem 0.65rem;
  background: rgba(255, 255, 255, 0.06);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 0.68rem;
}

.rt-codeblock-lang {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-weight: 700;
  color: #94a3b8;
  text-transform: lowercase;
}

.rt-codeblock-copy {
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: transparent;
  color: #e2e8f0;
  font-size: 0.66rem;
  font-weight: 700;
  padding: 0.1rem 0.45rem;
  border-radius: 5px;
  cursor: pointer;
}

.rt-codeblock-copy:hover {
  background: rgba(255, 255, 255, 0.12);
}

.rt-codeblock-pre {
  margin: 0;
  padding: 0.6rem 0.75rem;
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.8rem;
  line-height: 1.5;
  white-space: pre;
}

.rt-bold {
  font-weight: 800;
}

.rt-italic {
  font-style: italic;
}

.rt-strike {
  text-decoration: line-through;
  opacity: 0.82;
}

.rt-link {
  color: #1d4ed8;
  text-decoration: underline;
  text-underline-offset: 2px;
  word-break: break-all;
}

.rt-link:hover {
  opacity: 0.8;
}

.rt-color-red {
  color: #dc2626;
}

.rt-color-blue {
  color: #2563eb;
}

.rt-color-green {
  color: #15803d;
}

.rt-color-orange {
  color: #c2410c;
}

.rt-color-purple {
  color: #7c3aed;
}

.rt-color-gray {
  color: #64748b;
}

.rt-bg {
  display: inline;
  padding: 0.04em 0.3em;
  border-radius: 5px;
  color: #1f2937;
  box-decoration-break: clone;
}

.rt-bg-yellow {
  background-color: #fef08a;
}

.rt-bg-pink {
  background-color: #fbcfe8;
}

.rt-bg-blue {
  background-color: #bae6fd;
}

.rt-bg-green {
  background-color: #bbf7d0;
}

.rt-bg-orange {
  background-color: #fed7aa;
}
</style>
