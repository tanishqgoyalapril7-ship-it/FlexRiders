import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Credits — Flex Riders",
  description: "Credits for the 3D models used on the Flex Riders website.",
};

const MODELS = [
  ["Tuk Tuk Rikshaw", "https://sketchfab.com/3d-models/tuk-tuk-rikshaw-0bdfdf97a0f248008806840f7188367c", "alnmathew"],
  ["125cc Naked Motorcycle", "https://sketchfab.com/3d-models/125cc-naked-motorcycle-c8c2a4c00c464c99969b1fc7503b14d2", "drydoctoregg"],
  ["3D person", "https://sketchfab.com/3d-models/3d-person-798ed33384a640779139afad49e02294", "leandroluca404"],
];

/** Attribution the CC BY 4.0 licence requires for the 3D models on the homepage (linked from the footer). */
export default function CreditsPage() {
  return (
    <LegalPage title="Credits">
      <p>
        The 3D auto, bike and rider on our homepage are built from these models, licensed under{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">
          Creative Commons Attribution 4.0 (CC BY 4.0)
        </a>
        :
      </p>
      <ul style={{ paddingLeft: 20, display: "grid", gap: 6 }}>
        {MODELS.map(([name, url, author]) => (
          <li key={name}>
            <a href={url} target="_blank" rel="noopener noreferrer">
              {name}
            </a>{" "}
            by {author}
          </li>
        ))}
      </ul>
      <p>Changes we made: compressed the models, added the ad panel and the clothing print, and changed the pose.</p>
    </LegalPage>
  );
}
