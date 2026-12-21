/**
 * The app's name and public address live here only, so a rename or a new
 * domain is a change of two environment variables. "Pinpoint" is a working name.
 */
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME ?? "Pinpoint";

export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://pinpoint-one-gray.vercel.app";

export const TAGLINE = "Log once, count everywhere.";
