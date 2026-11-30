import React, { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';

function Pre(props: any) {
  const ref = React.useRef<HTMLPreElement>(null);
  return (
    <pre ref={ref}>
      <button className="btn sm copy" onClick={() => navigator.clipboard.writeText(ref.current?.innerText.replace(/^Copier\n?/, '') ?? '')}>Copier</button>
      {props.children}
    </pre>
  );
}

export const Markdown = memo(function Markdown({ text, streaming }: { text: string; streaming?: boolean }) {
  return (
    <div className={`md ${streaming ? 'cursor' : ''}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeHighlight, { detect: !streaming, ignoreMissing: true }]]} components={{ pre: Pre, a: (p: any) => <a href={p.href} target="_blank" rel="noreferrer">{p.children}</a> }}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
