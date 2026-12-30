import apiClient from "@/lib/api-client";

export type TermsType = "link" | "text";

export interface PublicTermsDto {
  versionId: string;
  organizationName: string;
  type: TermsType;
  url: string | null;
  /** Gesaneerde HTML. */
  content: string | null;
}

export interface AcceptedTermsDto {
  version: number;
  type: TermsType;
  url: string | null;
  acceptedAt: string;
}

export interface TermsVersionDto {
  id: string;
  version: number;
  type: TermsType;
  url: string | null;
  content: string | null;
  createdAt: string;
}

export interface OrganizationTermsDto {
  organizationName: string;
  activeVersionId: string | null;
  /** Nieuwste eerst. */
  versions: TermsVersionDto[];
}

export interface SaveOrganizationTermsRequest {
  type: TermsType;
  url?: string;
  content?: string;
}

export async function getOrganizationTerms(): Promise<OrganizationTermsDto> {
  const { data } = await apiClient.get<OrganizationTermsDto>("/organization/terms");
  return data;
}

export async function saveOrganizationTerms(request: SaveOrganizationTermsRequest): Promise<OrganizationTermsDto> {
  const { data } = await apiClient.put<OrganizationTermsDto>("/organization/terms", request);
  return data;
}

export async function deactivateOrganizationTerms(): Promise<OrganizationTermsDto> {
  const { data } = await apiClient.delete<OrganizationTermsDto>("/organization/terms");
  return data;
}
