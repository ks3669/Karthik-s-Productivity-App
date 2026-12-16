import { ArrowLeft } from 'lucide-react';

interface BackButtonProps {
  label?: string;
  variant?: 'ocean' | 'surface';
  onClick: () => void;
}

export function BackButton({
  label = 'Home',
  variant = 'ocean',
  onClick
}: BackButtonProps) {
  const className = variant === 'surface' ? 'back-link-light' : 'back-home-btn';
  return (
    <button
      type="button"
      onClick={onClick}
      data-back-target={label === 'Home' ? 'home' : 'sub'}
      className={className}
    >
      <ArrowLeft size={15} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
