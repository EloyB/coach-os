import apiClient from "@/lib/api-client";
import type { AgeGroup } from "@/lib/slot-age";

export type AgeGroupDto = AgeGroup;

export interface AgeGroupsDto {
  /** Leeg = de organisatie gebruikt de standaardgroepen van CoachOS. */
  groups: AgeGroupDto[];
}

export async function getAgeGroups(): Promise<AgeGroupsDto> {
  const { data } = await apiClient.get<AgeGroupsDto>("/organization/age-groups");
  return data;
}

/** Vervangt de hele lijst. Een lege lijst zet de organisatie terug op de standaardgroepen. */
export async function saveAgeGroups(groups: AgeGroupDto[]): Promise<AgeGroupsDto> {
  const { data } = await apiClient.put<AgeGroupsDto>("/organization/age-groups", { groups });
  return data;
}
