import type { Metadata } from "next";
import { StageLoader } from "@/components/stage/StageLoader";

export const metadata: Metadata = {
  title: "Valence Stage",
  description: "The big-screen view for presenting Valence: scan the code with your phone and teach from it.",
  robots: { index: false },
};

export default function StagePage() {
  return <StageLoader />;
}
