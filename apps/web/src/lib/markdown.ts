/**
 * Lightweight markdown-to-HTML renderer for static legal content.
 *
 * Supports: headings (h1-h6), paragraphs, bold, italic, links, flat unordered
 * (`- `) and ordered (`1. `) lists, and horizontal rules. Intentionally
 * minimal — it covers the subset of markdown used in the legal content files.
 * Nested lists are NOT supported: an indented item renders as a paragraph.
 *
 * Emits class-less semantic HTML; styling is owned by the `.mk-prose` block in
 * the marketing theme. The legal pages and the footer modal both render the
 * output inside `.marketing-theme`, so no per-element classes are needed here.
 *
 * For more complex markdown needs, consider adding `remark` + `remark-html`.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Allow root-relative, fragment, http(s), and mailto URLs only. Anything
 *  else (e.g. `javascript:`) collapses to `#`.
 *
 *  NOTE: the only caller (processInline) has ALREADY run escapeHtml over the
 *  whole text, so `url` arrives HTML-escaped. We must NOT escape again or `&`
 *  in query strings double-encodes to `&amp;amp;`. */
function sanitizeHref(url: string): string {
  const trimmed = url.trim();
  if (/^(\/|#)/.test(trimmed)) return trimmed;
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
  return '#';
}

function processInline(text: string): string {
  let result = escapeHtml(text);

  // Bold: **text** or __text__
  result = result.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  result = result.replace(/__(.+?)__/g, '<strong>$1</strong>');

  // Italic: *text* only. Single-underscore _text_ is intentionally left
  // literal (not used in the legal content and ambiguous with snake_case).
  result = result.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<em>$1</em>');

  // Links: [text](url) — href sanitized.
  result = result.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_match, label: string, url: string) => `<a href="${sanitizeHref(url)}">${label}</a>`,
  );

  return result;
}

function isBlankLine(line: string): boolean {
  return line.trim() === '';
}

function isHorizontalRule(line: string): boolean {
  const trimmed = line.trim();
  return /^-{3,}$/.test(trimmed) || /^\*{3,}$/.test(trimmed);
}

function isHeading(line: string): boolean {
  return /^#{1,6}\s/.test(line);
}

type ListType = 'ul' | 'ol';

/** A flat list item: `- text` (unordered) or `12. text` (ordered). */
function matchListItem(line: string): { type: ListType; number: number; text: string } | null {
  const bullet = line.match(/^- (.+)$/);
  if (bullet) return { type: 'ul', number: 0, text: bullet[1] ?? '' };
  const numbered = line.match(/^(\d{1,9})\. (.+)$/);
  if (numbered) return { type: 'ol', number: Number(numbered[1]), text: numbered[2] ?? '' };
  return null;
}

function isListItem(line: string): boolean {
  return matchListItem(line) !== null;
}

function isSpecialLine(line: string): boolean {
  return isBlankLine(line) || isHorizontalRule(line) || isHeading(line) || isListItem(line);
}

export function renderMarkdown(markdown: string): string {
  const lines = markdown.split('\n');
  const htmlParts: string[] = [];
  let openList: ListType | null = null;
  let i = 0;

  const closeList = () => {
    if (openList) {
      htmlParts.push(`</${openList}>`);
      openList = null;
    }
  };

  while (i < lines.length) {
    const line = lines[i] ?? '';

    if (isBlankLine(line)) {
      closeList();
      i++;
      continue;
    }

    if (isHorizontalRule(line)) {
      closeList();
      htmlParts.push('<hr />');
      i++;
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const level = (headingMatch[1] ?? '#').length;
      const text = processInline(headingMatch[2] ?? '');
      htmlParts.push(`<h${level}>${text}</h${level}>`);
      i++;
      continue;
    }

    const item = matchListItem(line);
    if (item) {
      if (openList !== item.type) {
        closeList();
        // An ordered list keeps its first number, as markdown does.
        const start = item.type === 'ol' && item.number !== 1 ? ` start="${item.number}"` : '';
        htmlParts.push(`<${item.type}${start}>`);
        openList = item.type;
      }
      htmlParts.push(`<li>${processInline(item.text)}</li>`);
      i++;
      continue;
    }

    closeList();

    const paragraphLines: string[] = [line];
    i++;
    while (i < lines.length) {
      const nextLine = lines[i] ?? '';
      if (isSpecialLine(nextLine)) {
        break;
      }
      paragraphLines.push(nextLine);
      i++;
    }

    const paragraphText = paragraphLines.map((l) => l.trim()).join(' ');
    htmlParts.push(`<p>${processInline(paragraphText)}</p>`);
  }

  closeList();

  return htmlParts.join('\n');
}
