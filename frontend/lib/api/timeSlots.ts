import publicApiClient from "@/lib/public-api-client";

export interface TimeSlotDto {
  id: string;
  dayOfWeek: number; // 0 = Monday, 6 = Sunday
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"
  courtName: string;
  maxStudents: number;
  /** Optionele leeftijdsgrenzen van het slot (op de startdatum van de reeks). */
  minAge?: number | null;
  maxAge?: number | null;
}

export async function getPublicTimeSlots(
  seriesId: string
): Promise<TimeSlotDto[]> {
  const { data } = await publicApiClient.get<TimeSlotDto[]>(
    `/public/lessonseries/${seriesId}/timeslots`
  );
  return data;
}
