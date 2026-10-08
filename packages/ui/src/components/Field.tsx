import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';

type ControlProps = {
  id?: string | undefined;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: boolean | 'true' | 'false' | undefined;
  required?: boolean | undefined;
};

export type FieldProps = {
  label: ReactNode;
  /** Help text shown under the label. */
  hint?: ReactNode;
  /** Error message: cause and fix in one sentence. Sets aria-invalid on the control. */
  error?: ReactNode;
  /** Marks the field Required; otherwise shows Optional when `showOptional` is set. */
  required?: boolean;
  showOptional?: boolean;
  /** Exactly one control: Input, Select or Textarea. */
  children: ReactElement<ControlProps>;
  className?: string;
  labels?: { required?: string; optional?: string; errorPrefix?: string };
};

/**
 * Label + hint + error wired to one control by id, aria-describedby and aria-invalid.
 * Works in Server Components; errors render server-side so forms post and re-render without JS.
 */
export function Field({
  label,
  hint,
  error,
  required = false,
  showOptional = false,
  children,
  className,
  labels,
}: FieldProps) {
  const autoId = useId();
  const child = Children.only(children);
  if (!isValidElement<ControlProps>(child))
    throw new Error('Field expects a single control element');
  const id = child.props.id ?? `f${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy =
    [child.props['aria-describedby'], hintId, errorId].filter(Boolean).join(' ') || undefined;
  const control = cloneElement(child, {
    id,
    'aria-describedby': describedBy,
    'aria-invalid': error ? true : child.props['aria-invalid'],
    required: required || child.props.required,
  });
  return (
    <div className={cx('pa-field', error ? 'pa-field--error' : null, className)}>
      <label className="pa-field__label" htmlFor={id}>
        {label}
        {required ? (
          <span className="pa-field__req">
            {labels?.required ?? msg('component.field.required')}
          </span>
        ) : showOptional ? (
          <span className="pa-field__opt">
            {labels?.optional ?? msg('component.field.optional')}
          </span>
        ) : null}
      </label>
      {hint ? (
        <p className="pa-field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {control}
      {error ? (
        <p className="pa-field__error" id={errorId}>
          <Icon name="alert" size={16} />
          <span className="pa-visually-hidden">
            {labels?.errorPrefix ?? msg('component.field.error')}{' '}
          </span>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export type InputProps = InputHTMLAttributes<HTMLInputElement>;
export function Input({ className, type = 'text', ...rest }: InputProps) {
  return <input type={type} className={cx('pa-input', className)} {...rest} />;
}

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;
export function Textarea({ className, rows = 4, ...rest }: TextareaProps) {
  return <textarea rows={rows} className={cx('pa-input', 'pa-textarea', className)} {...rest} />;
}

export type SelectOption = { value: string; label: string; disabled?: boolean };
export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  options?: readonly SelectOption[];
  /** First, empty option (for "Choose…" prompts). */
  placeholder?: string;
};

/** Native <select>: keyboard, screen readers and JS-off all work by default. */
export function Select({ className, options, placeholder, children, ...rest }: SelectProps) {
  return (
    <span className={cx('pa-select', className)}>
      <select className="pa-input pa-select__control" {...rest}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options?.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
        {children}
      </select>
      <Icon name="chevron-down" size={16} className="pa-select__icon" />
    </span>
  );
}

type ChoiceProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: ReactNode;
  hint?: ReactNode;
};

function Choice({
  type,
  label,
  hint,
  className,
  id,
  ...rest
}: ChoiceProps & { type: 'checkbox' | 'radio' }) {
  const autoId = useId();
  const inputId = id ?? `c${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const hintId = hint ? `${inputId}-hint` : undefined;
  return (
    <div className={cx('pa-choice', `pa-choice--${type}`, className)}>
      <input
        id={inputId}
        type={type}
        className="pa-choice__input"
        aria-describedby={hintId}
        {...rest}
      />
      <label htmlFor={inputId} className="pa-choice__label">
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="pa-choice__hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export type CheckboxProps = ChoiceProps;
export function Checkbox(props: CheckboxProps) {
  return <Choice type="checkbox" {...props} />;
}

export type RadioProps = ChoiceProps;
export function Radio(props: RadioProps) {
  return <Choice type="radio" {...props} />;
}

export type ChoiceGroupProps = {
  legend: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
  labels?: { required?: string; errorPrefix?: string };
};

/** A fieldset + legend for a group of radios or checkboxes, with a group-level error. */
export function ChoiceGroup({
  legend,
  hint,
  error,
  required = false,
  children,
  className,
  labels,
}: ChoiceGroupProps) {
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const hintId = hint ? `g${autoId}-hint` : undefined;
  const errorId = error ? `g${autoId}-error` : undefined;
  return (
    <fieldset
      className={cx('pa-field', 'pa-choice-group', error ? 'pa-field--error' : null, className)}
      aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
    >
      <legend className="pa-field__label">
        {legend}
        {required ? (
          <span className="pa-field__req">
            {labels?.required ?? msg('component.field.required')}
          </span>
        ) : null}
      </legend>
      {hint ? (
        <p className="pa-field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="pa-field__error" id={errorId}>
          <Icon name="alert" size={16} />
          <span className="pa-visually-hidden">
            {labels?.errorPrefix ?? msg('component.field.error')}{' '}
          </span>
          {error}
        </p>
      ) : null}
      <div className="pa-choice-group__options">{children}</div>
    </fieldset>
  );
}
