import type { Viewport } from "next";
import { LandingPage } from "@/components/landing/landing-page";

// Phones colour the status bar to match the top of the page.
export const viewport: Viewport = { themeColor: "#ffda58" };

export default function Home() {
  return <LandingPage />;
}
