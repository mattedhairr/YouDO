import './stories.css';

/** Their line as a pull-quote: an accent bar and their name, no quote-mark glyph. */
export default function PullQuote({ line, name }: { line: string; name: string }) {
  return (
    <blockquote className="sh-pull">
      <p>{line}</p>
      <cite>— {name}</cite>
    </blockquote>
  );
}
