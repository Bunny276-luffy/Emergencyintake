import React from 'react';

export type BadgeVariant =
  | 'red'
  | 'green'
  | 'blue'
  | 'amber'
  | 'purple'
  | 'gray';

interface StatusBadgeProps {
  label: string;
  variant?: BadgeVariant;
  pulse?: boolean;
  size?: 'sm' | 'md';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  label,
  variant = 'gray',
  pulse = false,
  size = 'md',
}) => {
  const getVariantStyles = (v: BadgeVariant) => {
    switch (v) {
      case 'red':
        return {
          backgroundColor: 'var(--accent-red-bg)',
          color: 'var(--accent-red)',
          borderColor: 'rgba(211, 47, 47, 0.3)',
        };
      case 'green':
        return {
          backgroundColor: 'var(--accent-green-bg)',
          color: 'var(--accent-green)',
          borderColor: 'rgba(56, 142, 60, 0.3)',
        };
      case 'blue':
        return {
          backgroundColor: 'var(--accent-blue-bg)',
          color: 'var(--accent-blue)',
          borderColor: 'rgba(25, 118, 210, 0.3)',
        };
      case 'amber':
        return {
          backgroundColor: 'var(--accent-amber-bg)',
          color: 'var(--accent-amber)',
          borderColor: 'rgba(245, 124, 0, 0.3)',
        };
      case 'purple':
        return {
          backgroundColor: 'var(--accent-purple-bg)',
          color: 'var(--accent-purple)',
          borderColor: 'rgba(123, 31, 162, 0.3)',
        };
      case 'gray':
      default:
        return {
          backgroundColor: 'var(--bg-secondary)',
          color: 'var(--text-secondary)',
          borderColor: 'var(--border-color)',
        };
    }
  };

  const styles = getVariantStyles(variant);
  const padding = size === 'sm' ? '0.15rem 0.45rem' : '0.25rem 0.65rem';
  const fontSize = size === 'sm' ? '0.65rem' : '0.75rem';

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        padding,
        fontSize,
        fontWeight: '700',
        fontFamily: 'var(--font-sans)',
        textTransform: 'uppercase',
        letterSpacing: '0.04em',
        borderRadius: 'var(--radius-sm)',
        border: `1px solid ${styles.borderColor}`,
        backgroundColor: styles.backgroundColor,
        color: styles.color,
        lineHeight: 1.2,
      }}
    >
      {pulse && (
        <span
          style={{
            width: '6px',
            height: '6px',
            borderRadius: '50%',
            backgroundColor: styles.color,
            display: 'inline-block',
          }}
        />
      )}
      {label}
    </span>
  );
};

