import React from 'react';

interface JobLogoIconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

export default function JobLogoIcon({
  size = 40,
  className = '',
  style = {},
}: JobLogoIconProps) {
  return (
    <div
      style={{
        width: size,
        height: size,
        backgroundColor: '#FFFFFF',
        borderRadius: size * 0.28,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)',
        flexShrink: 0,
        ...style,
      }}
      className={className}
    >
      <svg
        width={size * 0.85}
        height={size * 0.85}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Head */}
        <circle cx="62" cy="30" r="16.5" fill="#000000" />

        {/* Torso / Body with Tie Cutout */}
        <path
          d="M44 54C44 47 48 45 54 45H70C76 45 80 47 80 54V82H44V54Z"
          fill="#000000"
        />

        {/* Necktie (White Cutout shape matching exact silhouette) */}
        <path
          d="M59 45L62 50L65 45H59ZM62 51L56.5 66L62 76L67.5 66L62 51Z"
          fill="#FFFFFF"
        />

        {/* Briefcase Handle */}
        <path
          d="M28 47C28 45.5 29.5 44 31 44H39C40.5 44 42 45.5 42 47V51H28V47Z"
          fill="#000000"
        />

        {/* Briefcase Main Body */}
        <rect x="20" y="52" width="30" height="29" rx="4" fill="#000000" />

        {/* Briefcase Flap Separation Line */}
        <line x1="20" y1="67" x2="50" y2="67" stroke="#FFFFFF" strokeWidth="2.8" />
      </svg>
    </div>
  );
}
