'use client';
import { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useSkills } from '@/shared/storage';
import { MAX_SKILLS, addSkills } from '@/shared/skills';
import { Button } from '@/components/ui/Button';
import { FieldError, TextInput } from '@/components/ui/Field';
import styles from './Matches.module.css';

/** Up to 20 skills, kept in this browser. Comma-separated input adds several at once. */
export function SkillsInput() {
  const { skills, saveSkills } = useSkills();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const id = useId();
  const full = skills.length >= MAX_SKILLS;
  function save(next: string[]) {
    setError(saveSkills(next) ? '' : 'Could not save skills. Browser storage may be disabled.');
  }
  return (
    <section className={styles.skills} aria-labelledby={`${id}-title`} data-skills-panel="">
      <div className={styles.skillsHead}>
        <h2 id={`${id}-title`} className={styles.skillsTitle}>
          Your skills
        </h2>
        <span className={styles.skillsCount}>
          {skills.length} / {MAX_SKILLS}
        </span>
      </div>
      <form
        className={styles.skillForm}
        onSubmit={(event) => {
          event.preventDefault();
          if (full || !value.trim()) return;
          const next = addSkills(skills, value);
          // Keep the text so the user can fix it rather than lose what they typed.
          if (next.error !== undefined) return setError(next.error);
          save(next.skills);
          setValue('');
        }}
      >
        <label htmlFor={id} className="sr-only">
          Add a skill
        </label>
        <TextInput
          id={id}
          value={value}
          maxLength={120}
          placeholder={full ? 'Skill limit reached' : 'e.g. React, Python, SQL'}
          onChange={(event) => setValue(event.target.value)}
          disabled={full}
          aria-describedby={`${id}-hint`}
          autoComplete="off"
        />
        <Button type="submit" variant="ink" disabled={!value.trim() || full}>
          <Plus size={16} aria-hidden="true" />
          Add skill
        </Button>
      </form>
      <p id={`${id}-hint`} className={styles.hint}>
        Separate several with commas. Known technologies match the skills detected in each listing
        (“golang” counts as Go); other words match the title and tags. It is overlap, not a
        prediction.
      </p>
      {skills.length > 0 && (
        <ul role="list" className={styles.skillList} aria-label="Saved skills">
          {skills.map((skill) => (
            <li key={skill} className={styles.skill}>
              <span>{skill}</span>
              <button
                type="button"
                aria-label={`Remove ${skill}`}
                onClick={() => save(skills.filter((s) => s !== skill))}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <FieldError>{error}</FieldError>}
    </section>
  );
}
