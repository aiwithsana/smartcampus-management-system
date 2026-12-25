import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface SecretPasswordInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  containerClassName?: string;
  toggleLabelPrefix?: string;
}

/**
 * Password / secret code input with an inline Show/Hide toggle and strict
 * browser / password-manager anti-save attributes so sensitive codes like
 * the Programmer Master Password are never offered for saving or autofill.
 */
export const SecretPasswordInput: React.FC<SecretPasswordInputProps> = ({
  containerClassName = '',
  className = '',
  toggleLabelPrefix = 'password',
  autoComplete = 'new-password',
  name,
  ...rest
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className={`relative flex items-center ${containerClassName}`}>
      <input
        {...rest}
        type={visible ? 'text' : 'password'}
        name={name}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        data-lpignore="true"
        data-1p-ignore="true"
        data-bwignore="true"
        data-form-type="other"
        className={`${className} pr-9`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? `Hide ${toggleLabelPrefix}` : `Show ${toggleLabelPrefix}`}
        title={visible ? `Hide ${toggleLabelPrefix}` : `Show ${toggleLabelPrefix}`}
        tabIndex={-1}
        className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus:outline-none"
      >
        {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
};
