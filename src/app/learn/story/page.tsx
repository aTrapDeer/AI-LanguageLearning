import { Suspense } from "react";
import { StoryRoute } from "@/components/story/story-route";

export const dynamic = "force-dynamic";

/** /learn/story?lang=<code>&unit=<unitId> — listen to a unit's story and answer questions about it. */
export default function StoryPage() {
  return (
    <Suspense fallback={null}>
      <StoryRoute />
    </Suspense>
  );
}
