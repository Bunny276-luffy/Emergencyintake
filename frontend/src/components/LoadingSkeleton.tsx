import React from 'react';

interface SkeletonProps {
  height?: string | number;
  width?: string | number;
  borderRadius?: string;
  style?: React.CSSProperties;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  height = '1.25rem',
  width = '100%',
  borderRadius = 'var(--radius-sm)',
  style,
}) => {
  return (
    <div
      style={{
        height,
        width,
        borderRadius,
        backgroundColor: 'var(--bg-secondary)',
        opacity: 0.6,
        animation: 'skeleton-pulse 1.5s ease-in-out infinite',
        ...style,
      }}
    />
  );
};

export const CardSkeleton: React.FC = () => (
  <div className="card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <Skeleton width="40%" height="1.5rem" />
      <Skeleton width="20%" height="1rem" />
    </div>
    <Skeleton width="80%" height="1rem" />
    <Skeleton width="100%" height="4rem" />
    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
      <Skeleton width="50%" height="2rem" />
      <Skeleton width="50%" height="2rem" />
    </div>
  </div>
);

