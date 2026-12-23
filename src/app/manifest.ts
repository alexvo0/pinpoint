import type { MetadataRoute } from "next";
import { APP_NAME, TAGLINE } from "@/lib/site";

/** What a phone needs to put the app on its home screen, with its own icon and without the bars of the browser. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", start_url: "/", scope: "/", display: "standalone",
    name: APP_NAME, short_name: APP_NAME, description: TAGLINE,
    // The dark page: phones start dark (src/lib/look.ts). This is the screen while the app opens.
    background_color: "#120E26", theme_color: "#120E26",
    icons: [
      { src: "/icons/192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/cut.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Holding the icon on Android.
    shortcuts: [
      { name: "Log something", url: "/search?log=1" },
      { name: "Explore lists", url: "/explore" },
    ],
  };
}
