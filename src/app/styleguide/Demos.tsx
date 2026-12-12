'use client';
import { useState } from 'react';
import { FilterGroup } from '@/components/ui/FilterGroup';
import { Choice, Field, FieldError, Select, TextInput } from '@/components/ui/Field';
import { Search } from 'lucide-react';

/** Interactive pieces of the style guide (controlled inputs need client state). */
export function FilterDemo() {
  const [experience, setExperience] = useState('senior');
  const [salary, setSalary] = useState('1');
  return (
    <div style={{ maxWidth: '16rem' }}>
      <FilterGroup
        legend="Salary"
        name="demo-salary"
        type="checkbox"
        value={salary}
        onChange={setSalary}
        options={[{ value: '1', label: 'Salary listed', count: 2187 }]}
      />
      <FilterGroup
        legend="Experience"
        name="demo-experience"
        value={experience}
        onChange={setExperience}
        options={[
          { value: '', label: 'Any experience', count: 5754 },
          { value: 'junior', label: 'Junior / entry', count: 55 },
          { value: 'senior', label: 'Senior', count: 1980 },
          { value: 'intern', label: 'Internship', count: 0 },
        ]}
        note="Options with no results are disabled unless selected."
      />
    </div>
  );
}

export function FormDemo() {
  const [value, setValue] = useState('');
  const [checked, setChecked] = useState(true);
  return (
    <div style={{ display: 'grid', gap: '1.25rem', maxWidth: '26rem' }}>
      <Field id="sg-text" label="Text field" hint="Hints sit under the control.">
        <TextInput
          id="sg-text"
          icon={<Search size={18} />}
          placeholder="Job title, company or skill"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </Field>
      <Field id="sg-invalid" label="Field with an error" error="Enter at least two characters.">
        <TextInput id="sg-invalid" defaultValue="x" aria-invalid="true" />
      </Field>
      <Field id="sg-disabled" label="Disabled field">
        <TextInput id="sg-disabled" disabled placeholder="Skill limit reached" />
      </Field>
      <Field id="sg-select" label="Select">
        <Select id="sg-select" defaultValue="newest">
          <option value="newest">Newest first</option>
          <option value="company">Company A–Z</option>
        </Select>
      </Field>
      <Choice
        type="checkbox"
        label="Checkbox with a label"
        checked={checked}
        onChange={(event) => setChecked(event.target.checked)}
      />
      <FieldError>Could not save. Browser storage may be full or disabled.</FieldError>
    </div>
  );
}
