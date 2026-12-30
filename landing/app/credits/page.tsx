import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";
import ModelCredits from "@/components/ModelCredits";

export const metadata: Metadata = {
  title: "Credits — Flex Riders",
  description: "Credits for the 3D models used on the Flex Riders website.",
  robots: { index: false },
};

/** Kept so links in posts (flexriders.in/credits) still work; the same credits are at the end of the Terms page. */
export default function CreditsPage() {
  return (
    <LegalPage title="Credits">
      <ModelCredits />
    </LegalPage>
  );
}
