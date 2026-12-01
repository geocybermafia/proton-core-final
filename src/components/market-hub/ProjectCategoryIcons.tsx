import React from 'react';

export type ProjectCategoryId =
  | 'social-accounts'
  | 'youtube-channels'
  | 'digital-projects'
  | 'project-jobs'
  | 'collaboration';

export interface ProjectIconProps {
  size?: number;
  className?: string;
}

/**
 * Clean layered geometric diamond motif matching PROTON's Project identity.
 * Used as the section header icon and fallback icon for legacy 'project' entries.
 */
export const ProjectDirectionHeaderIcon: React.FC<ProjectIconProps> = ({
  size = 20,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <path
      d="M12 3.5L20 8L12 12.5L4 8L12 3.5Z"
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M4 12L12 16.5L20 12"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M4 16L12 20.5L20 16"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Social Media Accounts (`social-accounts`)
 * Clean profile card frame with duotone identity badge and structured handle lines.
 */
export const SocialAccountIcon: React.FC<ProjectIconProps> = ({
  size = 20,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect
      x="3"
      y="4.5"
      width="18"
      height="15"
      rx="4"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <circle
      cx="9.25"
      cy="10.25"
      r="2.25"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.75"
    />
    <path
      d="M5.75 16C6.45 14.35 7.75 13.5 9.25 13.5C10.75 13.5 12.05 14.35 12.75 16"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
    />
    <line
      x1="14.75"
      y1="9.75"
      x2="18.25"
      y2="9.75"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <line
      x1="14.75"
      y1="13.5"
      x2="17.25"
      y2="13.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * YouTube Channels (`youtube-channels`)
 * Crisp widescreen player frame with a balanced duotone play triangle.
 */
export const YouTubeChannelIcon: React.FC<ProjectIconProps> = ({
  size = 20,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect
      x="2.75"
      y="5"
      width="18.5"
      height="14"
      rx="4"
      fill="currentColor"
      fillOpacity="0.1"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <polygon
      points="10.25,9 15.75,12 10.25,15"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Digital Projects & Online Businesses (`digital-projects`)
 * Minimal web platform window with modular content blocks.
 */
export const DigitalProjectIcon: React.FC<ProjectIconProps> = ({
  size = 20,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <path
      d="M3.25 7.5C3.25 5.567 4.817 4 6.75 4H17.25C19.183 4 20.75 5.567 20.75 7.5V8.75H3.25V7.5Z"
      fill="currentColor"
      fillOpacity="0.18"
    />
    <rect
      x="3.25"
      y="4"
      width="17.5"
      height="16"
      rx="3.5"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <line
      x1="3.25"
      y1="8.75"
      x2="20.75"
      y2="8.75"
      stroke="currentColor"
      strokeWidth="1.75"
    />
    <rect
      x="6.25"
      y="11.5"
      width="5.25"
      height="5.5"
      rx="1.25"
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeWidth="1.65"
    />
    <line
      x1="14"
      y1="12.5"
      x2="17.75"
      y2="12.5"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
    />
    <line
      x1="14"
      y1="15.75"
      x2="16.75"
      y2="15.75"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Jobs & Tasks (`project-jobs`)
 * Clean geometric briefcase silhouette aligned with PROTON's duotone line system.
 */
export const ProjectJobIcon: React.FC<ProjectIconProps> = ({
  size = 20,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <path
      d="M3.5 9.75C3.5 8.231 4.731 7 6.25 7H17.75C19.269 7 20.5 8.231 20.5 9.75V12H3.5V9.75Z"
      fill="currentColor"
      fillOpacity="0.16"
    />
    <rect
      x="3.5"
      y="7"
      width="17"
      height="12.75"
      rx="3"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path
      d="M9 7V5.4C9 4.627 9.627 4 10.4 4H13.6C14.373 4 15 4.627 15 5.4V7"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M3.5 12H20.5"
      stroke="currentColor"
      strokeWidth="1.75"
    />
    <rect
      x="10.75"
      y="10.75"
      width="2.5"
      height="2.5"
      rx="0.65"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.5"
    />
  </svg>
);

/**
 * Collaboration & Partnerships (`collaboration`)
 * Symmetric interlocking geometric rings representing shared venture & partnership.
 */
export const CollaborationIcon: React.FC<ProjectIconProps> = ({
  size = 20,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <circle
      cx="9.25"
      cy="12"
      r="4.75"
      fill="currentColor"
      fillOpacity="0.14"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <circle
      cx="14.75"
      cy="12"
      r="4.75"
      fill="currentColor"
      fillOpacity="0.14"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <circle cx="7.75" cy="12" r="1" fill="currentColor" />
    <circle cx="16.25" cy="12" r="1" fill="currentColor" />
  </svg>
);

export const PROJECT_CATEGORY_ICON_MAP: Record<
  ProjectCategoryId,
  React.FC<ProjectIconProps>
> = {
  'social-accounts': SocialAccountIcon,
  'youtube-channels': YouTubeChannelIcon,
  'digital-projects': DigitalProjectIcon,
  'project-jobs': ProjectJobIcon,
  collaboration: CollaborationIcon,
};

export const getProjectCategoryIcon = (
  categoryId?: string | null
): React.FC<ProjectIconProps> => {
  const key = (categoryId || '').trim().toLowerCase() as ProjectCategoryId;
  return PROJECT_CATEGORY_ICON_MAP[key] || ProjectDirectionHeaderIcon;
};
