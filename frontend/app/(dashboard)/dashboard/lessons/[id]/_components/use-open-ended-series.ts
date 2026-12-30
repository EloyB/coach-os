"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { getLessonSeriesById } from "@/lib/api/lessonSeries";

/**
 * Heeft de reeks een slot groter dan 4? Dan betekent een maximum van 4 "4 of meer" (geen persoonlijke limiet).
 * Dezelfde query als elders op de pagina, dus meestal al in de cache.
 */
export function useOpenEndedSeries(): boolean {
  const { id } = useParams<{ id: string }>();
  const { data } = useQuery({
    queryKey: ["lessonSeries", id],
    queryFn: () => getLessonSeriesById(id),
    enabled: !!id,
  });
  return data?.maxGroupSizeIsOpenEnded ?? false;
}
