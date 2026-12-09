import { useState } from 'react';

export const EDITORIAL_IMAGES = {
  dashboardHero: {
    src: '/src/assets/images/editorial_dashboard_hero_1796640848193.jpg',
    alt: 'Minimalist walnut study bathed in late-afternoon sunlight through bronze-framed garden windows',
  },
  authStudio: {
    src: '/src/assets/images/editorial_auth_studio_1796640848985.jpg',
    alt: 'Warm architectural desk lamp illuminating a quiet dark oak studio and travertine shelves at dusk',
  },
  focusSanctuary: {
    src: '/src/assets/images/editorial_focus_sanctuary_1796640850963.jpg',
    alt: 'Timber and stone study alcove overlooking misty evergreen trees with a brass hourglass on an oak desk',
  },
  aiAtelier: {
    src: '/src/assets/images/editorial_ai_atelier_1796640850037.jpg',
    alt: 'Brushed brass sphere and honed dark slate prism on warm travertine stone in directional window light',
  },
  emptyDesk: {
    src: '/src/assets/images/editorial_empty_desk_1796640848946.jpg',
    alt: 'Clear walnut and travertine desk with a closed linen journal and brass pen in soft morning sunlight',
  },
  workspaceDetail: {
    src: '/src/assets/images/editorial_workspace_detail_1796640852180.jpg',
    alt: 'Sunlit curved limewash plaster architectural corner with an oak armchair and travertine side table',
  },
} as const;

export type EditorialImageKey = keyof typeof EDITORIAL_IMAGES;

interface EditorialImageProps {
  imageKey: EditorialImageKey;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  caption?: string;
  hoverZoom?: boolean;
}

export function EditorialImage({
  imageKey,
  className = '',
  imgClassName = '',
  priority = false,
  caption,
  hoverZoom = false,
}: EditorialImageProps) {
  const [failed, setFailed] = useState(false);
  const asset = EDITORIAL_IMAGES[imageKey];

  return (
    <div
      className={`relative overflow-hidden bg-[#ECE8DF] dark:bg-[#171B24] ${className}`}
    >
      {!failed ? (
        <img
          src={asset.src}
          alt={asset.alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover ${
            hoverZoom
              ? 'transition-transform duration-700 ease-out group-hover:scale-[1.03]'
              : ''
          } ${imgClassName}`}
        />
      ) : (
        <div
          aria-label={asset.alt}
          className="w-full h-full flex items-end p-5 bg-gradient-to-br from-[#ECE8DF] via-[#E4DED3] to-[#D8CFC0] dark:from-[#171B24] dark:via-[#1D2330] dark:to-[#10131A]"
        >
          <span className="text-xs text-[#77786F] dark:text-[#A7A9B1] font-editorial italic">
            {caption || 'Quiet workspace'}
          </span>
        </div>
      )}
    </div>
  );
}
