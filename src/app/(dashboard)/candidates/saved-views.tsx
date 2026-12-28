"use client";

import SavedViews from "@/components/saved-views";

// The People page keeps its own storage key so views saved earlier still show.
export default function PeopleSavedViews() {
  return <SavedViews storageKey="sa_people_views_v1" basePath="/candidates" />;
}
