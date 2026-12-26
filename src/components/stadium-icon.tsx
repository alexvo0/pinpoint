import type { Icon, IconProps } from "@phosphor-icons/react";

/** A stadium, which the icon set doesn't have, drawn like the rest of it: on a grid of 256, two tones or filled. */
function Stadium({ size = "1em", weight = "duotone", color = "currentColor", alt, ...rest }: IconProps) {
  const wall = "M24 120v48c0 24 46 44 104 44s104-20 104-44v-48c0 24-46 44-104 44S24 144 24 120Z";
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 256 256" fill="none" stroke={color} strokeWidth={16} strokeLinecap="round" strokeLinejoin="round" {...rest}>
      {alt && <title>{alt}</title>}
      <path d={wall} fill={color} stroke="none" opacity={weight === "fill" ? 1 : 0.2} />
      <ellipse cx="128" cy="120" rx="104" ry="44" />
      <path d="M24 120v48c0 24 46 44 104 44s104-20 104-44v-48" />
      <ellipse cx="128" cy="118" rx="60" ry="20" />
      <path d="M128 98v40" />
      {weight !== "fill" && <path d="M56 154v45M104 163v48M152 163v48M200 154v45" />}
      <path d="M56 82V36l34 13-34 13M200 82V36l-34 13 34 13" />
    </svg>
  );
}
export const StadiumIcon = Stadium as unknown as Icon;
