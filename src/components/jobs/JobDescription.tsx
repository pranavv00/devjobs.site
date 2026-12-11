import { Prose } from '@/components/ui/Prose';
import { parseDescription } from './description';

/** The source's plain-text description, set as real paragraphs, sub-headings and lists. */
export function JobDescription({ text }: { text: string }) {
  const blocks = parseDescription(text);
  if (!blocks.length) {
    return (
      <Prose>
        <p>The source did not provide a description. Read the original listing for details.</p>
      </Prose>
    );
  }
  return (
    <Prose data-job-description="">
      {blocks.map((block, index) => {
        if (block.type === 'heading') return <h3 key={index}>{block.text}</h3>;
        if (block.type === 'paragraph') return <p key={index}>{block.text}</p>;
        const List = block.ordered ? 'ol' : 'ul';
        return (
          <List key={index}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{item}</li>
            ))}
          </List>
        );
      })}
    </Prose>
  );
}
