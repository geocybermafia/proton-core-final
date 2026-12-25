import React from 'react';

export interface ConsciousnessNetworkIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
}

export const ConsciousnessNetworkIcon = ({
  size = 24,
  width,
  height,
  ...props
}: ConsciousnessNetworkIconProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    width={width ?? size}
    height={height ?? size}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    {/* ცენტრალური ბირთვი */}
    <circle cx="12" cy="12" r="2.5" />
    
    {/* 3 დაკავშირებული პერსონა (კვანძი) */}
    <circle cx="12" cy="5" r="2" />    {/* ზედა პერსონა */}
    <circle cx="5.5" cy="16" r="2" />  {/* ქვედა მარცხენა პერსონა */}
    <circle cx="18.5" cy="16" r="2" /> {/* ქვედა მარჯვენა პერსონა */}
    
    {/* დამაკავშირებელი სუფთა ხაზები */}
    <line x1="12" y1="7" x2="12" y2="9.5" />
    <line x1="7.2" y1="15" x2="10" y2="13.3" />
    <line x1="16.8" y1="15" x2="14" y2="13.3" />
    
    {/* ნაზი, მინიმალისტური გარე სამკუთხა ქსელის ხაზი (dashed ან თხელი) */}
    <polygon points="12,5 5.5,16 18.5,16" strokeDasharray="1 3" strokeWidth="1" opacity="0.6" />
  </svg>
);
