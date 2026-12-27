import type { MetadataRoute } from "next";

/**
 * Lets a reader keep Ghazette on their home screen and open it without the browser's chrome, which
 * is what most people mean by "the app". No app store, no install, nothing to update: the page they
 * already trust, one tap away.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ghazette — read the bills, shape the law",
    short_name: "Ghazette",
    description:
      "Read bills published in the Gazette, propose changes clause by clause, and see what Parliament did with your input.",
    start_url: "/?from=home-screen",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#faf7f0",
    theme_color: "#0b3d2c",
    lang: "en-GH",
    categories: ["government", "news", "education"],
    icons: [
      { src: "/icon-96.png", sizes: "96x96", type: "image/png" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-384.png", sizes: "384x384", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      // Android crops an icon to its own shape; this one carries the margin that needs.
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Bills open for input", short_name: "Bills", url: "/" },
      { name: "My notifications", short_name: "Alerts", url: "/notifications" },
    ],
  };
}
