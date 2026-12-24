import { Check, Copy } from 'lucide-react';
import React, { useMemo, useState } from 'react';

function isSafeHref(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

// Lightweight zero-dependency syntax tokenizer returning React nodes (zero XSS, tiny bundle)
const KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do',
  'switch', 'case', 'break', 'continue', 'try', 'catch', 'finally', 'throw',
  'async', 'await', 'import', 'export', 'from', 'default', 'class', 'extends',
  'new', 'this', 'super', 'typeof', 'instanceof', 'in', 'of', 'type', 'interface',
  'enum', 'implements', 'public', 'private', 'protected', 'readonly', 'void',
  'null', 'undefined', 'true', 'false', 'None', 'True', 'False', 'def', 'elif',
  'except', 'with', 'as', 'lambda', 'pass', 'yield', 'and', 'or', 'not', 'is',
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'CREATE', 'TABLE', 'IF', 'NOT', 'EXISTS', 'PRIMARY', 'KEY', 'JOIN', 'ON', 'ORDER',
  'BY', 'LIMIT', 'GROUP', 'AS', 'AND', 'OR', 'select', 'from', 'where', 'sudo',
  'apt', 'curl', 'cd', 'ls', 'mkdir', 'cp', 'mv', 'rm', 'cat', 'echo', 'export',
  'systemctl', 'docker', 'npm', 'node', 'git', 'chmod', 'chown', 'grep', 'ssh',
  'fn', 'pub', 'mut', 'match', 'struct', 'impl', 'use', 'mod', 'package', 'func',
]);

function tokenizeCodeLine(line: string, lineKey: string): React.ReactNode[] {
  const tokenRegex =
    /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${lineKey}-${idx++}`;

    if (token.startsWith('//') || (token.startsWith('#') && !/^#[0-9a-fA-F]{3,8}$/.test(token))) {
      nodes.push(
        <span key={key} className="text-slate-500 dark:text-slate-400 italic">
          {token}
        </span>
      );
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) {
      nodes.push(
        <span key={key} className="text-emerald-700 dark:text-emerald-400">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      nodes.push(
        <span key={key} className="text-amber-700 dark:text-amber-300">
          {token}
        </span>
      );
    } else if (KEYWORDS.has(token)) {
      nodes.push(
        <span key={key} className="text-blue-700 dark:text-sky-400 font-medium">
          {token}
        </span>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

const CodeBlock: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  const lines = useMemo(() => code.split('\n'), [code]);

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-[#D8E0E8] dark:border-[#243041] bg-[#F1F5F9] dark:bg-[#0D131A]">
      <div className="flex items-center justify-between gap-4 border-b border-[#D8E0E8] dark:border-[#243041] bg-[#E8EEF4] dark:bg-[#121A24] px-3.5 py-2 text-xs text-[#475569] dark:text-[#8D9BAC]">
        <span className="font-mono lowercase truncate">{language || 'texto'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded px-2 py-1 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          aria-label="Copiar código"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copiado' : 'Copiar'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono text-[#0F172A] dark:text-[#E2E8F0]">
        <code>
          {lines.map((line, i) => (
            <React.Fragment key={i}>
              {tokenizeCodeLine(line, `l${i}`)}
              {i < lines.length - 1 ? '\n' : null}
            </React.Fragment>
          ))}
        </code>
      </pre>
    </div>
  );
};

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const regex =
    /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|~~[^~]+~~|\[[^\]]+\]\([^)\s]+\))/g;

  const out: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      out.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      out.push(
        <code
          key={key}
          className="rounded bg-[#E2E8F0]/80 dark:bg-[#1E293B] px-1.5 py-0.5 font-mono text-[0.86em] text-[#0F172A] dark:text-[#E2E8F0]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      out.push(
        <strong key={key} className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
          {renderInline(token.slice(2, -2), key)}
        </strong>
      );
    } else if ((token.startsWith('*') && token.endsWith('*')) || (token.startsWith('_') && token.endsWith('_'))) {
      out.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>);
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      out.push(<del key={key} className="opacity-70">{renderInline(token.slice(2, -2), key)}</del>);
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (linkMatch && isSafeHref(linkMatch[2])) {
        out.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="underline decoration-[#2563EB]/60 dark:decoration-[#60A5FA]/60 underline-offset-2 text-[#1D4ED8] dark:text-[#60A5FA] hover:opacity-80"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        out.push(token);
      }
    } else {
      out.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    out.push(text.slice(lastIndex));
  }
  return out;
}

interface MarkdownRendererProps {
  content: string;
  streaming?: boolean;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, streaming }) => {
  const blocks = useMemo(() => {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const result: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      const fenceMatch = line.match(/^```([A-Za-z0-9_+#-]*)\s*$/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || '';
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length && lines[i].startsWith('```')) i++;
        result.push(<CodeBlock key={`code-${result.length}`} language={lang} code={codeLines.join('\n')} />);
        continue;
      }

      // Blank line
      if (!line.trim()) {
        i++;
        continue;
      }

      // Horizontal rule
      if (/^(?:---+|\*\*\*+|___+)\s*$/.test(line.trim())) {
        result.push(<hr key={`hr-${result.length}`} className="my-4 border-[#DCE3EC] dark:border-[#243041]" />);
        i++;
        continue;
      }

      // Heading
      const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2];
        const cls =
          level === 1
            ? 'mt-5 mb-2 text-xl font-semibold font-display text-[#0F172A] dark:text-[#F8FAFC]'
            : level === 2
              ? 'mt-4 mb-2 text-lg font-semibold font-display text-[#0F172A] dark:text-[#F8FAFC]'
              : 'mt-3 mb-1.5 text-base font-semibold font-display text-[#0F172A] dark:text-[#F1F5F9]';
        result.push(
          <div key={`h-${result.length}`} className={cls}>
            {renderInline(text, `hi-${result.length}`)}
          </div>
        );
        i++;
        continue;
      }

      // Blockquote (subtle full surface border, no thick left bar)
      if (line.trimStart().startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trimStart().startsWith('>')) {
          quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        result.push(
          <blockquote
            key={`q-${result.length}`}
            className="my-3 rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-[#F1F5F9]/70 dark:bg-[#141C26] px-4 py-2.5 text-[14px] text-[#334155] dark:text-[#CBD5E1]"
          >
            {quoteLines.map((ql, idx) => (
              <p key={idx} className={idx > 0 ? 'mt-1.5' : ''}>
                {renderInline(ql, `qi-${result.length}-${idx}`)}
              </p>
            ))}
          </blockquote>
        );
        continue;
      }

      // Markdown table
      if (
        line.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?[\s:-]+\|[\s|:-]+\|?\s*$/.test(lines[i + 1])
      ) {
        const parseRow = (rowLine: string) =>
          rowLine
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((cell) => cell.trim());

        const headers = parseRow(line);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          rows.push(parseRow(lines[i]));
          i++;
        }
        result.push(
          <div
            key={`tbl-${result.length}`}
            className="my-3 overflow-x-auto rounded-lg border border-[#DCE3EC] dark:border-[#243041]"
          >
            <table className="w-full text-left text-[13.5px] border-collapse">
              <thead className="bg-[#EEF2F6] dark:bg-[#131B25] text-[#0F172A] dark:text-[#E2E8F0]">
                <tr>
                  {headers.map((h, ci) => (
                    <th
                      key={ci}
                      className="border-b border-[#DCE3EC] dark:border-[#243041] px-3 py-2 font-semibold whitespace-nowrap"
                    >
                      {renderInline(h, `th-${ci}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, ri) => (
                  <tr
                    key={ri}
                    className="border-b last:border-b-0 border-[#E5EBF2] dark:border-[#1E2937] hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                  >
                    {headers.map((_, ci) => (
                      <td key={ci} className="px-3 py-2 text-[#334155] dark:text-[#CBD5E1] align-top tabular-nums">
                        {renderInline(row[ci] ?? '', `td-${ri}-${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // Unordered list
      if (/^\s*[-*+]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i++;
        }
        result.push(
          <ul key={`ul-${result.length}`} className="my-2.5 ml-5 list-disc space-y-1.5 text-[15px] leading-relaxed">
            {items.map((item, idx) => (
              <li key={idx}>{renderInline(item, `uli-${result.length}-${idx}`)}</li>
            ))}
          </ul>
        );
        continue;
      }

      // Ordered list
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i++;
        }
        result.push(
          <ol key={`ol-${result.length}`} className="my-2.5 ml-5 list-decimal space-y-1.5 text-[15px] leading-relaxed">
            {items.map((item, idx) => (
              <li key={idx}>{renderInline(item, `oli-${result.length}-${idx}`)}</li>
            ))}
          </ol>
        );
        continue;
      }

      // Paragraph
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].startsWith('```') &&
        !/^#{1,4}\s+/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i]) &&
        !lines[i].trimStart().startsWith('>') &&
        !/^(?:---+|\*\*\*+|___+)\s*$/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i]);
        i++;
      }

      const isLast = i >= lines.length;
      result.push(
        <p key={`p-${result.length}`} className="my-2.5 first:mt-0 last:mb-0 text-[15px] leading-[1.68] whitespace-pre-wrap break-words">
          {renderInline(paraLines.join('\n'), `pi-${result.length}`)}
          {streaming && isLast ? <span className="stream-cursor" aria-hidden="true" /> : null}
        </p>
      );
    }

    if (streaming && result.length === 0) {
      result.push(
        <p key="cursor-only" className="my-0 text-[15px]">
          <span className="stream-cursor" aria-hidden="true" />
        </p>
      );
    }
    return result;
  }, [content, streaming]);

  return <div className="text-[#1E293B] dark:text-[#E2E8F0]">{blocks}</div>;
};
