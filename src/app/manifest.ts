import type { MetadataRoute } from "next";

/** Web app manifest, so "Add to Home Screen" gets the tiki icon and name. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Equal Parts",
    short_name: "Equal Parts",
    description: "A home bar for friends & family: tasting log, bar inventory and recipes.",
    // Fixed identity, so changing start_url later never makes phones see a "new" app.
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // Tapping the icon while the app is already open brings that window back
    // (Chrome on Android/desktop; other browsers ignore it). "auto" is the fallback.
    launch_handler: { client_mode: ["focus-existing", "auto"] },
    background_color: "#fff7e8",
    theme_color: "#0b4f4a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
