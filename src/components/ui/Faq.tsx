import type { ReactNode } from 'react';
import styles from './Faq.module.css';

export interface FaqItem {
  question: string;
  answer: ReactNode;
}

/** Native <details> accordion: works without JavaScript and in find-in-page. */
export function Faq({ items }: { items: FaqItem[] }) {
  return (
    <div className={styles.list} data-faq="">
      {items.map((item) => (
        <details key={item.question} className={styles.item}>
          <summary className={styles.question}>
            {item.question}
            <span className={styles.sign} aria-hidden="true" />
          </summary>
          <div className={styles.answer}>
            {typeof item.answer === 'string' ? <p>{item.answer}</p> : item.answer}
          </div>
        </details>
      ))}
    </div>
  );
}
