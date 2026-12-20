export type TextColorName = 'red' | 'blue' | 'green' | 'orange' | 'purple' | 'gray';
export type BgColorName = 'yellow' | 'pink' | 'blue' | 'green' | 'orange';

export const TEXT_COLOR_PRESETS: Array<{ id: TextColorName; label: string; hex: string }> = [
  { id: 'red', label: '赤', hex: '#dc2626' },
  { id: 'blue', label: '青', hex: '#2563eb' },
  { id: 'green', label: '緑', hex: '#15803d' },
  { id: 'orange', label: 'オレンジ', hex: '#c2410c' },
  { id: 'purple', label: '紫', hex: '#7c3aed' },
  { id: 'gray', label: 'グレー', hex: '#64748b' },
];

export const BG_COLOR_PRESETS: Array<{ id: BgColorName; label: string; hex: string }> = [
  { id: 'yellow', label: '黄', hex: '#fef08a' },
  { id: 'pink', label: 'ピンク', hex: '#fbcfe8' },
  { id: 'blue', label: '水色', hex: '#bae6fd' },
  { id: 'green', label: 'ミント', hex: '#bbf7d0' },
  { id: 'orange', label: 'アプリコット', hex: '#fed7aa' },
];

const VALID_TEXT_COLORS = new Set<string>(TEXT_COLOR_PRESETS.map((c) => c.id));
const VALID_BG_COLORS = new Set<string>(BG_COLOR_PRESETS.map((c) => c.id));

export type RichNode =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'codeblock'; lang: string; code: string }
  | { type: 'blockquote'; children: RichNode[] }
  | { type: 'mention'; text: string; isSelfMention: boolean }
  | { type: 'link'; label: string; url: string }
  | { type: 'bold'; children: RichNode[] }
  | { type: 'italic'; children: RichNode[] }
  | { type: 'strike'; children: RichNode[] }
  | { type: 'color'; value: TextColorName; children: RichNode[] }
  | { type: 'bg'; value: BgColorName; children: RichNode[] };

export interface RichParseContext {
  validMentionTags: Set<string>;
  myMentionTags: Set<string>;
}

const MAX_DEPTH = 4;
const FENCED_CODE_REGEX = /```([a-zA-Z0-9_+#.-]{0,20})[ \t]*\r?\n([\s\S]*?)```/g;
const TOKEN_REGEX =
  /`([^`\n]+)`|\{c:([a-z]+)\}([\s\S]*?)\{\/c\}|\{bg:([a-z]+)\}([\s\S]*?)\{\/bg\}|\*\*([^\n*][\s\S]*?[^\n*]|[^\n*])\*\*|~~([^\n~][\s\S]*?[^\n~]|[^\n~])~~|\*([^\n*][\s\S]*?[^\n*]|[^\n*])\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"'`）)」』】、。]+)|(@[a-zA-Z0-9_-]{2,20})(?=$|[\s.,!?、。」）)\]])/g;

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseInlineRichText(
  text: string,
  ctx: RichParseContext,
  depth = 0
): RichNode[] {
  if (!text) {
    return [];
  }
  if (depth >= MAX_DEPTH) {
    return [{ type: 'text', text }];
  }

  const nodes: RichNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(TOKEN_REGEX)) {
    const index = match.index ?? 0;
    const full = match[0];

    const [
      ,
      inlineCode,
      textColor,
      textColorBody,
      bgColor,
      bgColorBody,
      boldBody,
      strikeBody,
      italicBody,
      mdLinkLabel,
      mdLinkUrl,
      bareUrl,
      mentionToken,
    ] = match;

    if (inlineCode !== undefined) {
      if (index > lastIndex) {
        nodes.push({ type: 'text', text: text.slice(lastIndex, index) });
      }
      nodes.push({ type: 'code', text: inlineCode });
      lastIndex = index + full.length;
      continue;
    }

    // メンションは直前が行頭または空白、かつ実在する対象のみ
    if (mentionToken) {
      const charBefore = index > 0 ? text[index - 1] : '';
      const hasBoundary = index === 0 || /\s/.test(charBefore);
      const lower = mentionToken.toLowerCase();
      if (!hasBoundary || !ctx.validMentionTags.has(lower)) {
        continue;
      }
      if (index > lastIndex) {
        nodes.push({ type: 'text', text: text.slice(lastIndex, index) });
      }
      nodes.push({
        type: 'mention',
        text: mentionToken,
        isSelfMention: ctx.myMentionTags.has(lower),
      });
      lastIndex = index + full.length;
      continue;
    }

    if (textColor !== undefined) {
      if (!VALID_TEXT_COLORS.has(textColor)) {
        continue;
      }
      if (index > lastIndex) {
        nodes.push({ type: 'text', text: text.slice(lastIndex, index) });
      }
      nodes.push({
        type: 'color',
        value: textColor as TextColorName,
        children: parseInlineRichText(textColorBody ?? '', ctx, depth + 1),
      });
      lastIndex = index + full.length;
      continue;
    }

    if (bgColor !== undefined) {
      if (!VALID_BG_COLORS.has(bgColor)) {
        continue;
      }
      if (index > lastIndex) {
        nodes.push({ type: 'text', text: text.slice(lastIndex, index) });
      }
      nodes.push({
        type: 'bg',
        value: bgColor as BgColorName,
        children: parseInlineRichText(bgColorBody ?? '', ctx, depth + 1),
      });
      lastIndex = index + full.length;
      continue;
    }

    if (boldBody !== undefined) {
      if (index > lastIndex) {
        nodes.push({ type: 'text', text: text.slice(lastIndex, index) });
      }
      nodes.push({
        type: 'bold',
        children: parseInlineRichText(boldBody, ctx, depth + 1),
      });
      lastIndex = index + full.length;
      continue;
    }

    if (strikeBody !== undefined) {
      if (index > lastIndex) {
        nodes.push({ type: 'text', text: text.slice(lastIndex, index) });
      }
      nodes.push({
        type: 'strike',
        children: parseInlineRichText(strikeBody, ctx, depth + 1),
      });
      lastIndex = index + full.length;
      continue;
    }

    if (italicBody !== undefined) {
      if (index > lastIndex) {
        nodes.push({ type: 'text', text: text.slice(lastIndex, index) });
      }
      nodes.push({
        type: 'italic',
        children: parseInlineRichText(italicBody, ctx, depth + 1),
      });
      lastIndex = index + full.length;
      continue;
    }

    if (mdLinkLabel !== undefined && mdLinkUrl !== undefined) {
      if (!isSafeHttpUrl(mdLinkUrl)) {
        continue;
      }
      if (index > lastIndex) {
        nodes.push({ type: 'text', text: text.slice(lastIndex, index) });
      }
      nodes.push({
        type: 'link',
        label: mdLinkLabel,
        url: mdLinkUrl,
      });
      lastIndex = index + full.length;
      continue;
    }

    if (bareUrl !== undefined) {
      if (!isSafeHttpUrl(bareUrl)) {
        continue;
      }
      if (index > lastIndex) {
        nodes.push({ type: 'text', text: text.slice(lastIndex, index) });
      }
      nodes.push({
        type: 'link',
        label: bareUrl,
        url: bareUrl,
      });
      lastIndex = index + full.length;
      continue;
    }
  }

  if (lastIndex < text.length) {
    nodes.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return nodes;
}

function parseQuotesAndLines(segment: string, ctx: RichParseContext): RichNode[] {
  const normalized = segment.replace(/\r\n/g, '\n');
  if (!normalized) {
    return [];
  }

  const lines = normalized.split('\n');
  const nodes: RichNode[] = [];
  let normalBuffer: string[] = [];
  let quoteBuffer: string[] = [];

  const flushNormal = (trimTrailingEmpty: boolean) => {
    if (normalBuffer.length === 0) {
      return;
    }
    const copy = [...normalBuffer];
    if (trimTrailingEmpty && copy.length > 0 && copy[copy.length - 1] === '') {
      copy.pop();
    }
    normalBuffer = [];
    if (copy.length > 0) {
      nodes.push(...parseInlineRichText(copy.join('\n'), ctx, 0));
    }
  };

  const flushQuote = () => {
    if (quoteBuffer.length === 0) {
      return;
    }
    const joined = quoteBuffer.join('\n');
    quoteBuffer = [];
    nodes.push({
      type: 'blockquote',
      children: parseInlineRichText(joined, ctx, 1),
    });
  };

  for (const line of lines) {
    const quoteMatch = line.match(/^>[ \t]?(.*)$/);
    if (quoteMatch) {
      flushNormal(true);
      quoteBuffer.push(quoteMatch[1] ?? '');
    } else {
      flushQuote();
      normalBuffer.push(line);
    }
  }

  flushQuote();
  flushNormal(false);
  return nodes;
}

export function parseRichText(
  text: string,
  ctx: RichParseContext,
  depth = 0
): RichNode[] {
  if (!text) {
    return [];
  }
  if (depth > 0) {
    return parseInlineRichText(text, ctx, depth);
  }

  const nodes: RichNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(FENCED_CODE_REGEX)) {
    const index = match.index ?? 0;
    const full = match[0];
    const lang = (match[1] ?? '').trim();
    const rawCode = match[2] ?? '';
    const code = rawCode.endsWith('\n') ? rawCode.slice(0, -1) : rawCode;

    if (index > lastIndex) {
      let before = text.slice(lastIndex, index);
      // コードブロック直前の単独改行を取り除いて余白をきれいに保つ
      if (before.endsWith('\r\n')) {
        before = before.slice(0, -2);
      } else if (before.endsWith('\n')) {
        before = before.slice(0, -1);
      }
      if (before) {
        nodes.push(...parseQuotesAndLines(before, ctx));
      }
    }

    nodes.push({ type: 'codeblock', lang, code });
    lastIndex = index + full.length;

    // コードブロック直後の単独改行も吸収
    if (text.slice(lastIndex, lastIndex + 2) === '\r\n') {
      lastIndex += 2;
    } else if (text[lastIndex] === '\n') {
      lastIndex += 1;
    }
  }

  if (lastIndex < text.length) {
    nodes.push(...parseQuotesAndLines(text.slice(lastIndex), ctx));
  }

  return nodes;
}

export function hasSelfMentionInNodes(nodes: RichNode[]): boolean {
  for (const node of nodes) {
    if (node.type === 'mention' && node.isSelfMention) {
      return true;
    }
    if ('children' in node && hasSelfMentionInNodes(node.children)) {
      return true;
    }
  }
  return false;
}
